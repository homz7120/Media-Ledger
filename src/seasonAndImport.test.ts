import test from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  applyBatchTriageAction,
  buildMediaStremioDiff,
  commitStremioImportBatch,
  undoStremioImportBatch,
  type CandidateLike
} from "./stremioSync.ts";
import {
  computeSeasonCountFromAniListRelations,
  consolidateAniListSeasonalEntries,
  countReleasedTmdbSeasons,
  enforceSeasonAwareStatus,
  evaluateSeasonCompletion,
  resolveReleasedSeasonCount
} from "./seasonAwareness.ts";
import {
  normalizeMalPublicListEntries,
  parseCrunchyrollOrPlatformFile,
  toStagingCandidates
} from "./crunchyrollImport.ts";
import {
  findCrossSourceDuplicate,
  mergeCrossSourceEntry
} from "./externalIds.ts";
import { createJikanLimiter, createMetadataCache, resolveExternalMetadata } from "../server/externalMetadata.ts";
import type { FetchLike, MediaEntry, StagedNewItem, StagedUpdateItem } from "./types.ts";

function makeUpdate(partial: Partial<StagedUpdateItem> & { libraryId: string; stremioId: string }): StagedUpdateItem {
  return {
    title: "",
    poster: null,
    category: "tv",
    year: "",
    originalLanguage: "",
    autoGuessed: false,
    guessReason: "",
    isAmbiguous: false,
    hasEpisodeProgress: true,
    needsReview: false,
    genres: [],
    season: 1,
    episode: 0,
    totalEpisodes: 0,
    completedSeasons: 0,
    completedSeasonNumbers: [],
    remainingSeasonsStatus: "watching",
    proposedStatus: "watching",
    userScore: 0,
    lastWatched: null,
    sourcePlatform: "",
    stateSignature: "",
    currentWatched: 0,
    proposedWatched: 0,
    delta: 0,
    matchedBy: "id",
    ...partial
  };
}

function makeNew(partial: Partial<StagedNewItem> & { stremioId: string }): StagedNewItem {
  return {
    title: "",
    poster: null,
    category: "tv",
    year: "",
    originalLanguage: "",
    autoGuessed: false,
    guessReason: "",
    isAmbiguous: false,
    hasEpisodeProgress: true,
    needsReview: false,
    genres: [],
    season: 1,
    episode: 0,
    watchedCount: 0,
    totalEpisodes: 0,
    completedSeasons: 0,
    completedSeasonNumbers: [],
    remainingSeasonsStatus: "watching",
    proposedStatus: "watching",
    userScore: 0,
    lastWatched: null,
    sourcePlatform: "",
    stateSignature: "",
    ...partial
  };
}

test("countReleasedTmdbSeasons excludes specials (season 0) and future/unreleased seasons", () => {
  const details = {
    number_of_seasons: 5,
    seasons: [
      { season_number: 0, episode_count: 4, air_date: "2020-01-01" },
      { season_number: 1, episode_count: 12, air_date: "2020-10-01" },
      { season_number: 2, episode_count: 12, air_date: "2022-04-01" },
      { season_number: 3, episode_count: 12, air_date: "2025-01-10" },
      { season_number: 4, episode_count: 0, air_date: "2027-06-01" }
    ]
  };
  const { totalReleasedSeasons } = countReleasedTmdbSeasons(details, new Date("2026-12-26T00:00:00Z"));
  assert.equal(totalReleasedSeasons, 3);
});

test("resolveReleasedSeasonCount prefers TMDB and falls back to AniList SEQUEL relations", () => {
  const anilistTree = {
    id: 1001,
    type: "ANIME",
    format: "TV",
    status: "FINISHED",
    relations: {
      edges: [
        {
          relationType: "SEQUEL",
          node: { id: 1002, type: "ANIME", format: "TV", status: "FINISHED" }
        },
        {
          relationType: "SEQUEL",
          node: { id: 1003, type: "ANIME", format: "MOVIE", status: "FINISHED" } // excluded non-seasonal
        },
        {
          relationType: "SEQUEL",
          node: { id: 1004, type: "ANIME", format: "ONA", status: "NOT_YET_RELEASED" } // excluded unreleased
        }
      ]
    }
  };
  assert.equal(computeSeasonCountFromAniListRelations(anilistTree).totalReleasedSeasons, 2);

  // TMDB takes precedence when available
  const tmdbWon = resolveReleasedSeasonCount({
    tmdbDetails: {
      seasons: [
        { season_number: 1, episode_count: 12, air_date: "2021-01-01" },
        { season_number: 2, episode_count: 12, air_date: "2023-01-01" },
        { season_number: 3, episode_count: 10, air_date: "2025-01-01" }
      ]
    },
    anilistMedia: anilistTree,
    nowDate: new Date("2026-12-26T00:00:00Z")
  });
  assert.deepEqual(tmdbWon, { totalReleasedSeasons: 3, seasonSource: "tmdb" });

  // Falls back to AniList when TMDB missing
  const alFallback = resolveReleasedSeasonCount({ tmdbDetails: null, anilistMedia: anilistTree });
  assert.deepEqual(alFallback, { totalReleasedSeasons: 2, seasonSource: "anilist" });
});

test("resolveExternalMetadata uses TMDB primary season count for anime and falls back to AniList SEQUEL", async () => {
  const cache = createMetadataCache();
  const limiter = createJikanLimiter({ minIntervalMs: 0, sleep: async () => {} });

  const jikanFetchImpl: FetchLike = async (url) => {
    const u = String(url);
    if (u.includes("api.jikan.moe")) {
      return Response.json({
        data: {
          mal_id: 9001,
          title: "Season Test Anime",
          score: 8.7,
          synopsis: "Test synopsis.",
          genres: [{ name: "Action" }]
        }
      });
    }
    if (u.includes("graphql.anilist.co")) {
      return Response.json({
        data: {
          Media: {
            id: 50001,
            idMal: 9001,
            type: "ANIME",
            format: "TV",
            status: "FINISHED",
            isAdult: false,
            title: { english: "Season Test Anime" },
            genres: ["Action"],
            relations: {
              edges: [
                { relationType: "SEQUEL", node: { id: 50002, type: "ANIME", format: "TV", status: "FINISHED" } },
                { relationType: "SEQUEL", node: { id: 50003, type: "ANIME", format: "TV", status: "RELEASING" } },
                { relationType: "SEQUEL", node: { id: 50004, type: "ANIME", format: "TV", status: "NOT_YET_RELEASED" } }
              ]
            }
          }
        }
      });
    }
    return new Response(null, { status: 404 });
  };

  // Case 1: TMDB present -> TMDB wins
  const tmdbRequest = async (pathname: string) => {
    if (pathname === "/search/tv") return { results: [{ id: 777, name: "Season Test Anime" }] };
    if (pathname === "/tv/777") {
      return {
        id: 777,
        seasons: [
          { season_number: 0, episode_count: 2, air_date: "2020-01-01" },
          { season_number: 1, episode_count: 12, air_date: "2020-05-01" },
          { season_number: 2, episode_count: 12, air_date: "2022-05-01" }
        ]
      };
    }
    return {};
  };
  const withTmdb = await resolveExternalMetadata(
    { mediaType: "anime", title: "Season Test Anime", mal_id: "9001" },
    { fetchImpl: jikanFetchImpl, tmdbRequest, hasTMDB: true, cache, limiter }
  );
  assert.equal(withTmdb.item.totalReleasedSeasons, 2);
  assert.equal(withTmdb.item.seasonSource, "tmdb");
  assert.equal(withTmdb.item.tmdb_id, "777");

  // Case 2: No TMDB -> falls back to AniList SEQUEL (3 released, ignoring NOT_YET_RELEASED S4)
  const withoutTmdb = await resolveExternalMetadata(
    { mediaType: "anime", title: "Season Test Anime", mal_id: "9001" },
    { fetchImpl: jikanFetchImpl, tmdbRequest: null, hasTMDB: false, cache: createMetadataCache(), limiter }
  );
  assert.equal(withoutTmdb.item.totalReleasedSeasons, 3);
  assert.equal(withoutTmdb.item.seasonSource, "anilist");
  assert.equal(withoutTmdb.item.anilist_id, "50001");
});

test("evaluateSeasonCompletion and enforceSeasonAwareStatus prevent full completion when S3 is available", () => {
  const partialItem: MediaEntry = {
    id: "tmdb-tv-42",
    mediaType: "tv",
    title: "Test Show",
    watchStatus: "completed",
    completedSeasonNumbers: [1, 2],
    completedSeasons: 2,
    totalReleasedSeasons: 3
  };
  const evalEn = evaluateSeasonCompletion(partialItem, "en");
  const evalAr = evaluateSeasonCompletion(partialItem, "ar");
  assert.equal(evalEn.isPartiallyCompleted, true);
  assert.equal(evalEn.isFullyCompleted, false);
  assert.equal(evalEn.badgeText, "Completed S1–S2 • S3 Available");
  assert.equal(evalAr.badgeText, "مكتمل حتى الموسم 2 — الموسم 3 متاح");

  const enforced = enforceSeasonAwareStatus(partialItem);
  assert.equal(enforced.watchStatus, "watching");
  assert.equal(enforced.currentSeason, 3);

  const enforcedPlanned = enforceSeasonAwareStatus({ ...partialItem, remainingSeasonsStatus: "planned" });
  assert.equal(enforcedPlanned.watchStatus, "planned");

  const fullyDone = enforceSeasonAwareStatus({
    ...partialItem,
    completedSeasonNumbers: [1, 2, 3],
    completedSeasons: 3
  });
  assert.equal(fullyDone.watchStatus, "completed");
});

test("consolidateAniListSeasonalEntries groups S1+S2 completed with S3 SEQUEL as partial completion", () => {
  const s1 = {
    listStatus: "COMPLETED",
    score: 9,
    progress: 12,
    media: {
      id: 101,
      idMal: 501,
      type: "ANIME",
      format: "TV",
      status: "FINISHED",
      title: { english: "Sample Saga" },
      episodes: 12,
      seasonYear: 2021,
      relations: {
        edges: [{ relationType: "SEQUEL", node: { id: 102, type: "ANIME", format: "TV", status: "FINISHED" } }]
      }
    }
  };
  const s2 = {
    listStatus: "COMPLETED",
    score: 10,
    progress: 12,
    media: {
      id: 102,
      idMal: 502,
      type: "ANIME",
      format: "TV",
      status: "FINISHED",
      title: { english: "Sample Saga Season 2" },
      episodes: 12,
      seasonYear: 2023,
      relations: {
        edges: [
          { relationType: "PREQUEL", node: { id: 101, type: "ANIME", format: "TV", status: "FINISHED" } },
          { relationType: "SEQUEL", node: { id: 103, type: "ANIME", format: "TV", status: "RELEASING" } }
        ]
      }
    }
  };

  const consolidated = consolidateAniListSeasonalEntries([s1, s2]);
  assert.equal(consolidated.length, 1);
  assert.equal(consolidated[0].anilist_id, "101");
  assert.equal(consolidated[0].completedSeasons, 2);
  assert.deepEqual(consolidated[0].completedSeasonNumbers, [1, 2]);
  assert.equal(consolidated[0].totalReleasedSeasons, 3);
  assert.notEqual(consolidated[0].watchStatus, "completed");
});

test("parseCrunchyrollOrPlatformFile parses Crunchyroll JSON/CSV watch history and watchlist without credentials", () => {
  const crJson = JSON.stringify({
    password: "should-be-stripped",
    watch_history: [
      { series_title: "Jujutsu Kaisen", season_number: 1, episode_number: 12, fully_watched: true, year: 2020, total_seasons: 2 },
      { series_title: "Jujutsu Kaisen", season_number: 2, episode_number: 5, fully_watched: true, year: 2020 }
    ],
    watchlist: [
      { series_title: "Solo Leveling", year: 2024, status: "watchlist" }
    ]
  });
  const parsedJson = parseCrunchyrollOrPlatformFile("crunchyroll-export.json", crJson);
  assert.equal(parsedJson.platform, "Crunchyroll JSON");
  assert.equal(parsedJson.items.length, 2);

  const jjk = parsedJson.items.find((x) => x.title === "Jujutsu Kaisen");
  assert.ok(jjk);
  assert.equal(jjk.mediaType, "anime");
  assert.equal(jjk.currentSeason, 2);
  assert.equal(jjk.currentEpisode, 5);
  assert.deepEqual(jjk.completedSeasonNumbers, [1]);
  assert.equal(jjk.totalReleasedSeasons, 2);
  assert.equal("password" in jjk, false);

  const solo = parsedJson.items.find((x) => x.title === "Solo Leveling");
  assert.ok(solo);
  assert.equal(solo.watchStatus, "planned");
  assert.equal(solo.currentEpisode, 0);
  assert.equal(solo.hasExplicitProgress, false);

  const crCsv = [
    "series_title,season_number,episode_number,year,total_seasons",
    "Demon Slayer,1,26,2019,4",
    "Demon Slayer,2,11,2019,4",
    "Demon Slayer,3,6,2019,4"
  ].join("\n");
  const parsedCsv = parseCrunchyrollOrPlatformFile("crunchyroll_history.csv", crCsv);
  assert.equal(parsedCsv.platform, "Crunchyroll CSV");
  assert.equal(parsedCsv.items.length, 1);
  assert.equal(parsedCsv.items[0].currentSeason, 3);
  assert.equal(parsedCsv.items[0].currentEpisode, 6);
  assert.deepEqual(parsedCsv.items[0].completedSeasonNumbers, [1, 2]);
  assert.equal(parsedCsv.items[0].totalReleasedSeasons, 4);
});

test("normalizeMalPublicListEntries supports both MAL API v2 and public load.json formats", () => {
  const v2 = normalizeMalPublicListEntries({
    data: [
      {
        node: {
          id: 52991,
          title: "Sousou no Frieren",
          alternative_titles: { en: "Frieren: Beyond Journey's End" },
          num_episodes: 28,
          start_season: { year: 2023 },
          genres: [{ name: "Fantasy" }]
        },
        list_status: { status: "watching", score: 10, num_episodes_watched: 16 }
      }
    ]
  });
  assert.equal(v2.length, 1);
  assert.equal(v2[0].mal_id, "52991");
  assert.equal(v2[0].currentEpisode, 16);
  assert.equal(v2[0].watchStatus, "watching");

  const loadJson = normalizeMalPublicListEntries([
    {
      anime_id: 16498,
      anime_title: "Shingeki no Kyojin",
      anime_title_eng: "Attack on Titan",
      anime_num_episodes: 25,
      num_watched_episodes: 25,
      score: 9,
      status: 2,
      anime_start_date_string: "04-07-13"
    }
  ]);
  assert.equal(loadJson.length, 1);
  assert.equal(loadJson[0].mal_id, "16498");
  assert.equal(loadJson[0].title, "Attack on Titan");
  assert.equal(loadJson[0].watchStatus, "completed");
});

test("POST /api/import/mal rejects any request containing a password field", async (t) => {
  const { app } = await import("../server/index.ts");
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const port = (server.address() as AddressInfo).port;
  const res = await fetch(`http://127.0.0.1:${port}/api/import/mal`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "testuser", password: "secret" })
  });
  assert.equal(res.status, 400);
});

test("two-step cross-source deduplication matches IDs and title+year, merges highest progress, preserves user type, and supports undo", () => {
  const ledger: MediaEntry[] = [
    {
      id: "tt-stremio-123",
      imdb_id: "tt1234567",
      title: "Frieren: Beyond Journey's End",
      year: "2023",
      mediaType: "tv",
      category: "tv",
      userCorrectedType: true,
      watchStatus: "watching",
      currentSeason: 1,
      currentEpisode: 12,
      totalEpisodes: 28,
      completedSeasonNumbers: [],
      totalReleasedSeasons: 2
    },
    {
      id: "mal:136",
      mal_id: "136",
      title: "Hunter x Hunter",
      year: "1999",
      mediaType: "anime",
      category: "anime",
      watchStatus: "completed",
      currentSeason: 1,
      currentEpisode: 62
    }
  ];

  // Step 1: exact ID match (imdb_id / tmdb_id / anilist_id)
  const idMatch = findCrossSourceDuplicate(ledger, { id: "tmdb-tv-999", imdb_id: "tt1234567", title: "Different Title", mediaType: "anime" });
  assert.equal(idMatch?.matchedBy, "id");
  assert.equal(idMatch?.match.id, "tt-stremio-123");

  // Step 2: normalized title + release year match (cross-source Stremio tv vs AniList anime)
  const titleYearMatch = findCrossSourceDuplicate(ledger, {
    id: "anilist:154587",
    anilist_id: "154587",
    title: "Frieren Beyond Journey's End (2023)",
    year: "2023",
    mediaType: "anime"
  });
  assert.equal(titleYearMatch?.matchedBy, "title+year");
  assert.equal(titleYearMatch?.match.id, "tt-stremio-123");

  // Different release year MUST NOT collide
  const diffYear = findCrossSourceDuplicate(ledger, {
    id: "anilist:11061",
    anilist_id: "11061",
    title: "Hunter x Hunter",
    year: "2011",
    mediaType: "anime"
  });
  assert.equal(diffYear, null);

  // Merge keeps highest (season, episode) progress and preserves userCorrectedType
  const mergedHigher = mergeCrossSourceEntry(ledger[0], {
    id: "anilist:154587",
    anilist_id: "154587",
    mediaType: "anime",
    category: "anime",
    currentSeason: 2,
    currentEpisode: 5,
    completedSeasonNumbers: [1],
    watchStatus: "completed",
    totalReleasedSeasons: 2
  });
  assert.equal(mergedHigher.mediaType, "tv"); // userCorrectedType preserved
  assert.equal(mergedHigher.userCorrectedType, true);
  assert.equal(mergedHigher.currentSeason, 2);
  assert.equal(mergedHigher.currentEpisode, 5);
  assert.equal(mergedHigher.anilist_id, "154587");
  assert.equal(mergedHigher.watchStatus, "watching"); // S2 still incomplete

  // End-to-end staging -> commit -> undo with cross-source duplicate
  const incomingCandidates = toStagingCandidates([
    {
      id: "anilist:154587",
      anilist_id: "154587",
      title: "Frieren: Beyond Journey's End",
      year: "2023",
      mediaType: "anime",
      currentSeason: 2,
      currentEpisode: 9,
      completedSeasonNumbers: [1],
      totalReleasedSeasons: 2,
      watchStatus: "watching"
    }
  ], "AniList Anime");

  const staged = buildMediaStremioDiff(incomingCandidates as CandidateLike[], ledger, { newIds: [], updatesById: {}, stateById: {} });
  assert.equal(staged.updates.length, 1);
  assert.equal(staged.newItems.length, 0);

  const { nextLibrary, batch } = commitStremioImportBatch(ledger, staged.updates, staged.newItems, {
    batchId: "batch-cross-1"
  });
  assert.equal(nextLibrary.length, 2);
  assert.equal(nextLibrary[0].currentSeason, 2);
  assert.equal(nextLibrary[0].currentEpisode, 9);
  assert.equal(nextLibrary[0].mediaType, "tv");

  const { nextLibrary: reverted } = undoStremioImportBatch(nextLibrary, batch);
  assert.equal(reverted[0].currentSeason, 1);
  assert.equal(reverted[0].currentEpisode, 12);
});

test("regression: enforceSeasonAwareStatus never downgrades completed movies, single-season shows, or fully completed multi-season shows", () => {
  const movie = enforceSeasonAwareStatus({
    id: "tmdb-movie-1",
    mediaType: "movie",
    watchStatus: "completed",
    currentEpisode: 1,
    totalEpisodes: 1
  });
  assert.equal(movie.watchStatus, "completed");

  const singleSeason = enforceSeasonAwareStatus<MediaEntry>({
    id: "tmdb-tv-1",
    title: "Single Season",
    mediaType: "tv",
    watchStatus: "completed",
    currentSeason: 1,
    currentEpisode: 10,
    totalReleasedSeasons: 1
  });
  assert.equal(singleSeason.watchStatus, "completed");
  assert.deepEqual(singleSeason.completedSeasonNumbers, [1]);

  // Multi-season show marked completed at final season without explicit completedSeasonNumbers array
  const multiSeasonCompleted = enforceSeasonAwareStatus<MediaEntry>({
    id: "tmdb-tv-3",
    title: "Multi Season",
    mediaType: "tv",
    watchStatus: "completed",
    currentSeason: 3,
    currentEpisode: 24,
    totalReleasedSeasons: 3
  });
  assert.equal(multiSeasonCompleted.watchStatus, "completed");
  assert.deepEqual(multiSeasonCompleted.completedSeasonNumbers, [1, 2, 3]);
});

test("regression: findCrossSourceDuplicate avoids same-provider ID collisions and mergeCrossSourceEntry handles higher-season watching and triage re-edits", () => {
  const movies: MediaEntry[] = [
    { id: "imdb:tt1111111", imdb_id: "tt1111111", title: "Home", year: "2015", mediaType: "movie" }
  ];
  // Different imdb_id with same title+year must NOT collide
  assert.equal(
    findCrossSourceDuplicate(movies, { id: "imdb:tt2222222", imdb_id: "tt2222222", title: "Home", year: "2015", mediaType: "movie" }),
    null
  );
  // Different tmdb_id with same title+year must NOT collide
  const tvList: MediaEntry[] = [{ id: "tmdb-tv-100", tmdb_id: "100", title: "Revenge", year: "2020", mediaType: "tv" }];
  assert.equal(
    findCrossSourceDuplicate(tvList, { id: "tmdb-tv-200", tmdb_id: "200", title: "Revenge", year: "2020", mediaType: "tv" }),
    null
  );

  // Stale lower-season completed (without totalReleasedSeasons) must NOT override active higher-season watching
  const mergedActive = mergeCrossSourceEntry(
    { id: "anilist:50", title: "", mediaType: "anime", watchStatus: "completed", currentSeason: 1, currentEpisode: 12 },
    { id: "tt9999999", title: "", mediaType: "tv", watchStatus: "watching", currentSeason: 2, currentEpisode: 5, completedSeasonNumbers: [1] }
  );
  assert.equal(mergedActive.currentSeason, 2);
  assert.equal(mergedActive.currentEpisode, 5);
  assert.equal(mergedActive.watchStatus, "watching");

  // Explicit Triage re-correction (incoming.userCorrectedType = true) updates type cleanly
  const reEdited = mergeCrossSourceEntry(
    { id: "tt100", title: "", mediaType: "tv", category: "tv", userCorrectedType: true, currentSeason: 1, currentEpisode: 3 },
    { id: "tt100", title: "", mediaType: "anime", category: "anime", userCorrectedType: true, currentSeason: 1, currentEpisode: 4 }
  );
  assert.equal(reEdited.mediaType, "anime");
  assert.equal(reEdited.userCorrectedType, true);
});

test("regression: applyBatchTriageAction matches cross-source updates by _key and undo reverts multi-source merges cleanly", () => {
  const queue = [
    makeUpdate({ _kind: "update", _key: "tt-ledger-1", libraryId: "tt-ledger-1", stremioId: "anilist:555", category: "tv", proposedStatus: "watching" })
  ];
  const updated = applyBatchTriageAction(queue, new Set(["tt-ledger-1"]), { category: "anime" });
  assert.equal(updated[0].category, "anime");
  assert.equal(updated[0].userCorrectedType, true);

  // Single batch merging existing entry with Stremio update + AniList duplicate, plus brand-new cross-source pair
  const initial: MediaEntry[] = [
    {
      id: "tt-ledger-1",
      imdb_id: "tt7654321",
      title: "Vinland Saga",
      year: "2019",
      mediaType: "tv",
      category: "tv",
      watchStatus: "watching",
      currentSeason: 1,
      currentEpisode: 10,
      completedSeasonNumbers: [],
      genres: ["Action"]
    }
  ];
  const { nextLibrary, batch } = commitStremioImportBatch(
    initial,
    [
      makeUpdate({
        libraryId: "tt-ledger-1",
        stremioId: "tt7654321",
        category: "tv",
        season: 1,
        episode: 24,
        proposedWatched: 24,
        proposedStatus: "watching"
      })
    ],
    [
      makeNew({
        stremioId: "anilist:101348",
        anilist_id: "101348",
        title: "Vinland Saga",
        year: "2019",
        category: "anime",
        season: 2,
        episode: 7,
        completedSeasonNumbers: [1],
        totalReleasedSeasons: 2,
        proposedStatus: "watching"
      }),
      makeNew({
        stremioId: "tt-brand-new",
        title: "Solo Leveling",
        year: "2024",
        category: "anime",
        season: 1,
        episode: 4,
        proposedStatus: "watching"
      }),
      makeNew({
        stremioId: "anilist:151807",
        anilist_id: "151807",
        title: "Solo Leveling",
        year: "2024",
        category: "anime",
        season: 1,
        episode: 9,
        proposedStatus: "watching"
      })
    ],
    { batchId: "batch-multi-source" }
  );

  assert.equal(nextLibrary.length, 2);
  const vinland = nextLibrary.find((x) => x.id === "tt-ledger-1");
  assert.ok(vinland);
  assert.equal(vinland.currentSeason, 2);
  assert.equal(vinland.currentEpisode, 7);
  assert.equal(vinland.anilist_id, "101348");
  const solo = nextLibrary.find((x) => x.id === "tt-brand-new");
  assert.ok(solo);
  assert.equal(solo.currentEpisode, 9);
  assert.equal(solo.anilist_id, "151807");

  const { nextLibrary: reverted, revertedCount } = undoStremioImportBatch(nextLibrary, batch);
  assert.equal(revertedCount, 2);
  assert.equal(reverted.length, 1);
  assert.equal(reverted[0].id, "tt-ledger-1");
  assert.equal(reverted[0].currentSeason, 1);
  assert.equal(reverted[0].currentEpisode, 10);
  assert.equal(reverted[0].anilist_id, undefined);
});

test("regression: parseCrunchyrollOrPlatformFile preserves title on MyAnimeList XML exports", () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<myanimelist>
  <anime>
    <series_animedb_id>52991</series_animedb_id>
    <series_title><![CDATA[Sousou no Frieren]]></series_title>
    <series_episodes>28</series_episodes>
    <my_watched_episodes>14</my_watched_episodes>
    <my_score>9</my_score>
    <my_status>Watching</my_status>
  </anime>
</myanimelist>`;
  const parsed = parseCrunchyrollOrPlatformFile("animelist.xml", xml);
  assert.equal(parsed.platform, "MyAnimeList XML");
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].title, "Sousou no Frieren");
  assert.equal(toStagingCandidates(parsed.items, parsed.platform).length, 1);
});

test("regression: /api/import/mal and /api/import/anilist handle upstream 429 and MAL HTTP 200 error payloads", async (t) => {
  const origFetch = globalThis.fetch;
  const { app } = await import("../server/index.ts");
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  globalThis.fetch = (async (url: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith(baseUrl)) return origFetch(url, init);
    if (u.includes("graphql.anilist.co")) {
      return new Response(JSON.stringify({ errors: [{ message: "Too Many Requests." }] }), {
        status: 429,
        headers: { "Content-Type": "application/json", "Retry-After": "30" }
      });
    }
    if (u.includes("myanimelist.net") && u.includes("rate_limited_user")) {
      return new Response(JSON.stringify({ error: "rate_limit" }), {
        status: 429,
        headers: { "Content-Type": "application/json", "Retry-After": "45" }
      });
    }
    if (u.includes("myanimelist.net") && u.includes("private_user")) {
      return new Response(JSON.stringify({ errors: [{ message: "This list is private" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    return new Response(null, { status: 404 });
  }) as typeof globalThis.fetch;

  t.after(async () => {
    globalThis.fetch = origFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const al429 = await fetch(`${baseUrl}/api/import/anilist`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "testuser", mediaType: "ANIME" })
  });
  assert.equal(al429.status, 429);
  assert.equal(al429.headers.get("retry-after"), "30");

  const mal429 = await fetch(`${baseUrl}/api/import/mal`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "rate_limited_user" })
  });
  assert.equal(mal429.status, 429);
  assert.equal(mal429.headers.get("retry-after"), "45");

  const malPrivate200 = await fetch(`${baseUrl}/api/import/mal`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "private_user" })
  });
  assert.equal(malPrivate200.status, 403);
});
