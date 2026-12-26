import test from "node:test";
import assert from "node:assert/strict";
import {
  computeSeasonCountFromAniListRelations,
  consolidateAniListSeasonalEntries,
  countReleasedTmdbSeasons,
  enforceSeasonAwareStatus,
  evaluateSeasonCompletion,
  resolveReleasedSeasonCount
} from "./seasonAwareness.js";
import {
  normalizeMalPublicListEntries,
  parseCrunchyrollOrPlatformFile,
  toStagingCandidates
} from "./crunchyrollImport.js";
import {
  findCrossSourceDuplicate,
  mergeCrossSourceEntry
} from "./externalIds.js";
import {
  buildMediaStremioDiff,
  commitStremioImportBatch,
  undoStremioImportBatch
} from "./stremioSync.js";
import { createJikanLimiter, createMetadataCache, resolveExternalMetadata } from "../server/externalMetadata.js";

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

  const jikanFetchImpl = async (url) => {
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
  const tmdbRequest = async (pathname) => {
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
    return null;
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
  const partialItem = {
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
  assert.equal(jjk.mediaType, "anime");
  assert.equal(jjk.currentSeason, 2);
  assert.equal(jjk.currentEpisode, 5);
  assert.deepEqual(jjk.completedSeasonNumbers, [1]);
  assert.equal(jjk.totalReleasedSeasons, 2);
  assert.equal("password" in jjk, false);

  const solo = parsedJson.items.find((x) => x.title === "Solo Leveling");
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
  const { app } = await import("../server/index.js");
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });
  const port = server.address().port;
  const res = await fetch(`http://127.0.0.1:${port}/api/import/mal`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "testuser", password: "secret" })
  });
  assert.equal(res.status, 400);
});

test("two-step cross-source deduplication matches IDs and title+year, merges highest progress, preserves user type, and supports undo", () => {
  const ledger = [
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

  const staged = buildMediaStremioDiff(incomingCandidates, ledger, { newIds: [], updatesById: {}, stateById: {} });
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
