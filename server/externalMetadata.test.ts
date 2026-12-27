import test from "node:test";
import assert from "node:assert/strict";
import {
  createMetadataCache,
  createJikanLimiter,
  jikanFetch,
  resolveExternalMetadata,
  type TmdbRequestFn
} from "./externalMetadata.ts";
import type { FetchLike } from "../src/types.ts";

test("createMetadataCache deduplicates concurrent calls and caches resolved values", async () => {
  const cache = createMetadataCache();
  let calls = 0;
  const loader = async () => {
    calls++;
    return { value: 42 };
  };
  const [a, b] = await Promise.all([cache.getOrLoad("k1", loader, 5000), cache.getOrLoad("k1", loader, 5000)]);
  const c = await cache.getOrLoad("k1", loader, 5000);
  assert.equal(calls, 1);
  assert.deepEqual(a, { value: 42 });
  assert.deepEqual(b, { value: 42 });
  assert.deepEqual(c, { value: 42 });
});

test("createJikanLimiter spaces uncached requests and jikanFetch retries once on 429", async () => {
  const sleeps: number[] = [];
  const limiter = createJikanLimiter({
    minIntervalMs: 360,
    sleep: async (ms) => {
      sleeps.push(ms);
    }
  });
  const cache = createMetadataCache();
  let attempts = 0;
  const fetchImpl: FetchLike = async (url) => {
    attempts++;
    if (String(url).includes("/anime/1/full") && attempts === 1) {
      return new Response(null, { status: 429 });
    }
    return Response.json({ data: { mal_id: 1, title: "Cowboy Bebop", score: 8.8 } });
  };

  const res1 = await jikanFetch("/anime/1/full", {
    fetchImpl,
    cache,
    limiter,
    retryDelayMs: 1100,
    sleep: async (ms) => {
      sleeps.push(ms);
    }
  });
  assert.equal((res1.data as { score: number }).score, 8.8);
  assert.equal(attempts, 2);
  assert.ok(sleeps.some((ms) => ms >= 1100));

  // Cache hit performs zero extra fetches
  const res2 = await jikanFetch("/anime/1/full", { fetchImpl, cache, limiter });
  assert.equal((res2.data as { score: number }).score, 8.8);
  assert.equal(attempts, 2);

  // Second uncached key triggers limiter spacing
  await jikanFetch("/anime/2/full", { fetchImpl, cache, limiter });
  assert.equal(attempts, 3);
  assert.ok(sleeps.length >= 2);
});

test("resolveExternalMetadata fetches Anime and Manga metadata from Jikan with MAL score and trailer", async () => {
  const cache = createMetadataCache();
  const limiter = createJikanLimiter({ minIntervalMs: 0, sleep: async () => {} });
  const fetchImpl: FetchLike = async (url) => {
    const u = String(url);
    if (u.includes("/anime?q=")) {
      return Response.json({
        data: [
          {
            mal_id: 52991,
            title: "Sousou no Frieren",
            title_english: "Frieren: Beyond Journey's End",
            score: 9.3,
            synopsis: "After a ten-year quest, the party disbands.\n\nYears later, Frieren reflects on mortality.\n\n[Written by MAL Rewrite]",
            background: "Adapted from the award-winning manga.",
            trailer: {
              youtube_id: null,
              embed_url: "https://www.youtube-nocookie.com/embed/Iwr1aLEDpe4?enablejsapi=1&autoplay=1"
            },
            genres: [{ name: "Fantasy" }]
          }
        ]
      });
    }
    if (u.includes("/manga/2/full")) {
      return Response.json({
        data: {
          mal_id: 2,
          title: "Berserk",
          score: 9.5,
          synopsis: "Guts, a former mercenary now known as the Black Swordsman.",
          status: "Publishing",
          chapters: null,
          authors: [{ name: "Miura, Kentarou" }],
          genres: [{ name: "Action" }]
        }
      });
    }
    return new Response(null, { status: 404 });
  };

  const anime = await resolveExternalMetadata(
    { id: "anilist:154587", mediaType: "anime", title: "Frieren: Beyond Journey's End" },
    { fetchImpl, cache, limiter }
  );
  assert.deepEqual(anime.providersUsed, ["jikan"]);
  assert.equal(anime.item.malScore, 9.3);
  assert.equal(anime.item.ratingSource, "MAL");
  assert.equal(anime.item.trailer?.youtubeId, "Iwr1aLEDpe4");
  assert.doesNotMatch(anime.item.trailer?.embedUrl || "", /autoplay=1/);

  const manga = await resolveExternalMetadata(
    { id: "jikan-manga:2", mediaType: "manga", title: "Berserk" },
    { fetchImpl, cache, limiter }
  );
  assert.deepEqual(manga.providersUsed, ["jikan-manga"]);
  assert.equal(manga.item.malScore, 9.5);
  assert.equal(manga.item.ratingSource, "MAL");
  assert.equal(manga.item.trailer, null);
  assert.deepEqual(manga.item.authors, ["Miura, Kentarou"]);
});

test("resolveExternalMetadata merges TMDB overview/trailer with OMDb IMDb rating and handles N/A", async () => {
  const cache = createMetadataCache();
  const tmdbRequest: TmdbRequestFn = async (pathname) => {
    if (pathname === "/movie/693134") {
      return {
        id: 693134,
        vote_average: 8.2,
        vote_count: 5000,
        overview: "Paul Atreides unites with Chani and the Fremen.",
        external_ids: { imdb_id: "tt15239678" },
        videos: {
          results: [
            { site: "YouTube", type: "Teaser", official: true, key: "TEASERKEY11", name: "Teaser" },
            { site: "YouTube", type: "Trailer", official: true, key: "Way9Dexny3w", name: "Official Trailer" }
          ]
        },
        genres: [{ name: "Sci-Fi" }]
      };
    }
    return {};
  };
  const fetchImpl: FetchLike = async (url) => {
    if (String(url).includes("omdbapi.com") && String(url).includes("tt15239678")) {
      return Response.json({
        Response: "True",
        imdbID: "tt15239678",
        imdbRating: "8.5",
        imdbVotes: "540,000",
        Plot: "Extended official plot for Dune Part Two spanning revenge and prophecy."
      });
    }
    return Response.json({ Response: "True", imdbRating: "N/A", Plot: "N/A" });
  };

  const movie = await resolveExternalMetadata(
    { id: "tmdb-movie-693134", mediaType: "movie", title: "Dune: Part Two" },
    { tmdbRequest, hasTMDB: true, omdbApiKey: "test-key", fetchImpl, cache }
  );
  assert.deepEqual(movie.providersUsed, ["tmdb", "omdb"]);
  assert.equal(movie.item.imdbRating, 8.5);
  assert.equal(movie.item.tmdbRating, 8.2);
  assert.equal(movie.item.rating, 8.5);
  assert.equal(movie.item.ratingSource, "IMDb");
  assert.equal(movie.item.trailer?.youtubeId, "Way9Dexny3w");
  assert.match(movie.item.fullPlot || "", /Extended official plot/);
});

test("resolveExternalMetadata uses Comic Vine with User-Agent and keeps rating null cleanly", async () => {
  const cache = createMetadataCache();
  let seenUA = "";
  const fetchImpl: FetchLike = async (url, opts) => {
    const headers = (opts?.headers || {}) as Record<string, string>;
    seenUA = headers["User-Agent"] || "";
    if (String(url).includes("comicvine.gamespot.com")) {
      return Response.json({
        status_code: 1,
        results: [
          {
            id: 1234,
            name: "Watchmen",
            start_year: "1986",
            deck: "Who watches the watchmen?",
            description: "<p>Extended story details with spoilers.</p>",
            publisher: { name: "DC Comics" },
            count_of_issues: 12,
            site_detail_url: "https://comicvine.gamespot.com/watchmen/4050-1234/"
          }
        ]
      });
    }
    if (String(url).includes("openlibrary.org/works/OL12345W.json")) {
      return Response.json({
        description: { value: "A classic comic collected from Open Library work records." }
      });
    }
    return new Response(null, { status: 404 });
  };

  const cv = await resolveExternalMetadata(
    { id: "comic:watchmen", mediaType: "comic", title: "Watchmen" },
    { comicVineApiKey: "cv-key", fetchImpl, cache }
  );
  assert.match(seenUA, /MediaLedger/);
  assert.deepEqual(cv.providersUsed, ["comicvine"]);
  assert.equal(cv.item.rating, null);
  assert.equal(cv.item.ratingSource, "");
  assert.equal(cv.item.trailer, null);
  assert.equal(cv.item.deck, "Who watches the watchmen?");

  const ol = await resolveExternalMetadata(
    { id: "comic:_works_OL12345W", mediaType: "comic", title: "Fallback Comic" },
    { comicVineApiKey: "", fetchImpl, cache }
  );
  assert.deepEqual(ol.providersUsed, ["openlibrary"]);
  assert.equal(ol.item.rating, null);
  assert.match(ol.item.overview || "", /Open Library work records/);
});
