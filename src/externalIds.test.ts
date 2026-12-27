import test from "node:test";
import assert from "node:assert/strict";
import {
  extractExternalIds,
  withExternalIds,
  getExternalIdKeys,
  findDuplicateEntry,
  mergeMediaRecord,
  dedupeByExternalIds
} from "./externalIds.ts";
import type { MediaEntry } from "./types.ts";

test("extractExternalIds and withExternalIds parse MAL, TMDB, IMDb, and Comic Vine IDs", () => {
  assert.deepEqual(extractExternalIds({ id: "jikan-52991", mediaType: "anime" }), {
    mal_id: "52991",
    tmdb_id: null,
    imdb_id: null,
    comicvine_id: null
  });
  assert.deepEqual(extractExternalIds({ id: "jikan-manga:2", mediaType: "manga" }), {
    mal_id: "2",
    tmdb_id: null,
    imdb_id: null,
    comicvine_id: null
  });
  assert.deepEqual(extractExternalIds({ id: "tmdb-movie-693134", mediaType: "movie" }), {
    mal_id: null,
    tmdb_id: "693134",
    imdb_id: null,
    comicvine_id: null
  });
  assert.deepEqual(extractExternalIds({ id: "imdb:tt15239678", mediaType: "movie" }), {
    mal_id: null,
    tmdb_id: null,
    imdb_id: "tt15239678",
    comicvine_id: null
  });
  assert.deepEqual(extractExternalIds({ id: "comicvine:1234", mediaType: "comic" }), {
    mal_id: null,
    tmdb_id: null,
    imdb_id: null,
    comicvine_id: "1234"
  });

  const enriched = withExternalIds<MediaEntry>({ id: "imdb:TT15239678", mediaType: "movie", title: "Dune: Part Two" });
  assert.equal(enriched.imdb_id, "tt15239678");
  assert.equal(enriched.imdbId, "tt15239678");
});

test("namespace isolation keeps anime/manga mal_id and movie/tv tmdb_id separate while matching shared imdb_id", () => {
  const anime: MediaEntry = { id: "jikan-1", mediaType: "anime", mal_id: "1", title: "Cowboy Bebop Anime" };
  const manga: MediaEntry = { id: "jikan-manga:1", mediaType: "manga", mal_id: "1", title: "Monster Manga" };
  assert.equal(findDuplicateEntry([anime], manga), null);

  const movie: MediaEntry = { id: "tmdb-movie-100", mediaType: "movie", tmdb_id: "100", title: "Lock, Stock" };
  const tv: MediaEntry = { id: "tmdb-tv-100", mediaType: "tv", tmdb_id: "100", title: "I Am Not an Animal" };
  assert.equal(findDuplicateEntry([movie], tv), null);

  // Shared IMDb ID deduplicates across IMDb suggestion and TMDB movie records
  const imdbEntry: MediaEntry = { id: "imdb:tt15239678", mediaType: "movie", title: "Dune: Part Two", rating: 8.5, imdbRating: 8.5, ratingSource: "IMDb" };
  const tmdbEntry: MediaEntry = { id: "tmdb-movie-693134", mediaType: "movie", imdb_id: "tt15239678", title: "Dune: Part Two", rating: 8.2, tmdbRating: 8.2, ratingSource: "TMDB" };
  assert.equal(findDuplicateEntry([imdbEntry], tmdbEntry), imdbEntry);
  assert.ok(getExternalIdKeys(tmdbEntry).includes("imdb:tt15239678"));
});

test("dedupeByExternalIds and mergeMediaRecord merge metadata while preserving user tracking fields", () => {
  const existing: MediaEntry = {
    id: "jikan-52991",
    mediaType: "anime",
    mal_id: "52991",
    title: "Frieren",
    rating: 8.9,
    malScore: 8.9,
    watchStatus: "watching",
    currentEpisode: 12,
    totalEpisodes: 28,
    userScore: 10,
    notes: "Favorite show",
    plannedNextRelease: "2026-12-30"
  };
  const incoming: MediaEntry = {
    id: "anilist:154587",
    mediaType: "anime",
    mal_id: "52991",
    title: "Frieren: Beyond Journey's End",
    rating: 9.3,
    malScore: 9.3,
    ratingSource: "MAL",
    trailer: { youtubeId: "Iwr1aLEDpe4", embedUrl: "https://www.youtube-nocookie.com/embed/Iwr1aLEDpe4?rel=0", watchUrl: "https://www.youtube.com/watch?v=Iwr1aLEDpe4", label: "Trailer" }
  };

  const merged = mergeMediaRecord(existing, incoming, { preserveUserFields: true });
  assert.equal(merged.id, "jikan-52991");
  assert.equal(merged.watchStatus, "watching");
  assert.equal(merged.currentEpisode, 12);
  assert.equal(merged.userScore, 10);
  assert.equal(merged.notes, "Favorite show");
  assert.equal(merged.plannedNextRelease, "2026-12-30");
  assert.equal(merged.rating, 9.3);
  assert.equal(merged.malScore, 9.3);
  assert.equal(merged.ratingSource, "MAL");
  assert.equal(merged.trailer?.youtubeId, "Iwr1aLEDpe4");

  const deduped = dedupeByExternalIds([existing, incoming], { preserveUserFields: true });
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].watchStatus, "watching");
  assert.equal(deduped[0].currentEpisode, 12);
  assert.equal(deduped[0].rating, 9.3);
});
