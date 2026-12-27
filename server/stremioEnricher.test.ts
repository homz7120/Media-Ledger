import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import {
  createAnimeCheckCache,
  runStremioEnrichmentPipeline,
  verifyCandidatesOnAniList
} from "./stremioEnricher.ts";
import { createMetadataCache } from "./externalMetadata.ts";
import { extractStremioWatchedItems, type StremioWatchedItem } from "./stremio.ts";
import {
  buildMediaStremioDiff,
  buildStremioStateSignature,
  commitStremioImportBatch,
  undoStremioImportBatch
} from "../src/stremioSync.ts";
import { extractExternalIds } from "../src/externalIds.ts";
import { evaluateSeasonCompletion } from "../src/seasonAwareness.ts";
import type { FetchLike, MediaEntry, StremioIgnoredState } from "../src/types.ts";

function makeItem(overrides: Partial<StremioWatchedItem> & { id: string; name: string }): StremioWatchedItem {
  return {
    type: "series",
    poster: null,
    genres: [],
    originalLanguage: "",
    watchedCount: 1,
    season: 1,
    episode: 1,
    flaggedWatched: false,
    timesWatched: 0,
    hasExplicitProgress: true,
    isAmbiguousWatched: false,
    lastWatched: "2026-12-26T10:00:00.000Z",
    lastVideoId: `${overrides.id}:1:1`,
    ...overrides
  };
}

function jsonRes(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers }
  });
}

test("extractExternalIds supports colon-delimited mal: and tmdb: Stremio IDs", () => {
  assert.equal(extractExternalIds({ id: "mal:5114" }).mal_id, "5114");
  assert.equal(extractExternalIds({ id: "tmdb:1396" }).tmdb_id, "1396");
});

test("Stage 1 pre-filtering skips unchanged library and skipped items with zero external API calls", async () => {
  const unchangedShow = makeItem({
    id: "tt0903747",
    name: "Breaking Bad",
    season: 2,
    episode: 7,
    watchedCount: 7,
    lastVideoId: "tt0903747:2:7"
  });
  const skippedAnime = makeItem({
    id: "tt2560140",
    name: "Attack on Titan",
    season: 1,
    episode: 5,
    watchedCount: 5,
    lastVideoId: "tt2560140:1:5"
  });
  const changedShow = makeItem({
    id: "tt0944947",
    name: "Game of Thrones",
    season: 1,
    episode: 4,
    watchedCount: 4,
    lastVideoId: "tt0944947:1:4"
  });
  const localAdult = makeItem({
    id: "hanime:999",
    name: "Blocked Entry",
    genres: ["Hentai"]
  });

  const existingLibrary: MediaEntry[] = [
    {
      id: "lib-bb",
      imdb_id: "tt0903747",
      title: "Breaking Bad",
      mediaType: "tv",
      watchStatus: "watching",
      currentSeason: 2,
      currentEpisode: 7,
      totalEpisodes: 62
    },
    {
      id: "lib-got",
      imdb_id: "tt0944947",
      title: "Game of Thrones",
      mediaType: "tv",
      watchStatus: "watching",
      currentSeason: 1,
      currentEpisode: 2,
      totalEpisodes: 73
    }
  ];

  // Store an enriched skipped signature (with cs/ts/st suffix) — Stage 1 compares raw prefix.
  const skippedSig = `${buildStremioStateSignature(skippedAnime).split("|cs:")[0]}|cs:1|ts:4|st:watching`;
  const ignored: StremioIgnoredState = {
    newIds: ["tt2560140"],
    updatesById: {},
    stateById: { tt2560140: skippedSig }
  };

  const calledUrls: string[] = [];
  const anilistQueries: string[] = [];
  const fetchImpl: FetchLike = async (input, init) => {
    const url = String(input);
    calledUrls.push(url);
    if (url.includes("graphql.anilist.co")) {
      const body = JSON.parse(String(init?.body || "{}")) as { variables?: Record<string, string> };
      anilistQueries.push(...Object.values(body.variables || {}));
    }
    return jsonRes({ data: { m0: null } });
  };

  const tmdbPaths: string[] = [];
  const result = await runStremioEnrichmentPipeline(
    [unchangedShow, skippedAnime, changedShow, localAdult],
    {
      existingLibrary,
      ignored,
      fetchImpl,
      animeCache: createAnimeCheckCache(),
      cache: createMetadataCache({ maxEntries: 50 }),
      hasTMDB: true,
      tmdbRequest: async (pathname) => {
        tmdbPaths.push(pathname);
        if (pathname === "/find/tt0944947") return { tv_results: [{ id: 1399 }] };
        if (pathname === "/tv/1399") {
          return {
            id: 1399,
            name: "Game of Thrones",
            first_air_date: "2011-04-17",
            external_ids: { imdb_id: "tt0944947" },
            number_of_seasons: 8
          };
        }
        return {};
      },
      enableTvmazeFallback: false
    }
  );

  assert.equal(result.stats.extractedCount, 4);
  assert.equal(result.stats.blockedLocalCount, 1);
  assert.equal(result.unchangedCount, 2);
  assert.equal(result.stats.candidatesCount, 1);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, "tt0944947");
  // Only Game of Thrones triggered AniList + TMDB calls — never Breaking Bad or Attack on Titan.
  assert.deepEqual(calledUrls, ["https://graphql.anilist.co"]);
  assert.deepEqual(anilistQueries, ["Game of Thrones"]);
  assert.deepEqual(tmdbPaths, ["/find/tt0944947", "/tv/1399"]);
});

test("Stage 2 runs strictly before Stage 3, separates anime, blocks adult AniList matches, and avoids western false positives", async () => {
  const events: string[] = [];
  const frieren = makeItem({
    id: "tt22248376",
    name: "Frieren: Beyond Journey's End",
    season: 1,
    episode: 28,
    watchedCount: 28,
    lastVideoId: "tt22248376:1:28"
  });
  const breakingBad = makeItem({
    id: "tt0903747",
    name: "Breaking Bad",
    genres: ["Crime", "Drama"],
    originalLanguage: "en",
    season: 2,
    episode: 7,
    watchedCount: 7
  });
  const monsterLookalike = makeItem({
    id: "tt1234567",
    name: "Short",
    type: "movie",
    season: 0,
    episode: 0
  });
  const adultAnime = makeItem({
    id: "tt9999999",
    name: "Explicit OVA",
    season: 1,
    episode: 1
  });

  const fetchImpl: FetchLike = async (input, init) => {
    const url = String(input);
    if (url.includes("graphql.anilist.co")) {
      events.push("anilist");
      const body = JSON.parse(String(init?.body || "{}")) as { variables?: Record<string, string> };
      const data: Record<string, unknown> = {};
      for (const [k, q] of Object.entries(body.variables || {})) {
        const alias = k.replace(/^s/, "m");
        if (q.includes("Frieren")) {
          data[alias] = {
            id: 154587,
            idMal: 52991,
            type: "ANIME",
            format: "TV",
            status: "FINISHED",
            isAdult: false,
            episodes: 28,
            seasonYear: 2023,
            averageScore: 91,
            genres: ["Adventure", "Fantasy"],
            description: "An elf mage reflects after the hero's journey.",
            tags: [],
            title: {
              english: "Frieren: Beyond Journey's End",
              romaji: "Sousou no Frieren",
              native: "葬送のフリーレン"
            },
            synonyms: [],
            coverImage: { large: "https://img.example/frieren.jpg" },
            relations: {
              edges: [
                {
                  relationType: "SEQUEL",
                  node: { id: 182255, type: "ANIME", format: "TV", status: "RELEASING" }
                }
              ]
            }
          };
        } else if (q.includes("Short")) {
          // Format mismatch (TV anime for a movie item) + title mismatch -> must NOT reclassify.
          data[alias] = {
            id: 999,
            type: "ANIME",
            format: "TV",
            status: "FINISHED",
            isAdult: false,
            title: { english: "Totally Different Show", romaji: "Chigau" },
            synonyms: []
          };
        } else if (q.includes("Explicit OVA")) {
          data[alias] = {
            id: 666666,
            type: "ANIME",
            format: "OVA",
            status: "FINISHED",
            isAdult: true,
            genres: ["Hentai"],
            title: { english: "Explicit OVA" },
            synonyms: []
          };
        } else {
          data[alias] = null;
        }
      }
      return jsonRes({ data });
    }
    if (url.includes("omdbapi.com")) {
      events.push(`omdb:${url}`);
      return jsonRes({
        Response: "True",
        imdbID: "tt0903747",
        imdbRating: "9.5",
        imdbVotes: "2,200,000",
        Plot: "A chemistry teacher turns to cooking meth."
      });
    }
    return jsonRes({}, 404);
  };

  const tmdbRequest = async (pathname: string) => {
    events.push(`tmdb:${pathname}`);
    if (pathname === "/find/tt0903747") {
      return { tv_results: [{ id: 1396 }] };
    }
    if (pathname === "/tv/1396") {
      return {
        id: 1396,
        name: "Breaking Bad",
        vote_average: 8.9,
        vote_count: 14000,
        overview: "A high school chemistry teacher...",
        first_air_date: "2008-01-20",
        original_language: "en",
        poster_path: "/bb.jpg",
        number_of_episodes: 62,
        number_of_seasons: 5,
        status: "Ended",
        genres: [{ name: "Drama" }, { name: "Crime" }],
        external_ids: { imdb_id: "tt0903747" },
        seasons: [
          { season_number: 1, episode_count: 7, air_date: "2008-01-20" },
          { season_number: 2, episode_count: 13, air_date: "2009-03-08" },
          { season_number: 3, episode_count: 13, air_date: "2010-03-21" },
          { season_number: 4, episode_count: 13, air_date: "2011-07-17" },
          { season_number: 5, episode_count: 16, air_date: "2012-07-15" }
        ]
      };
    }
    if (pathname === "/find/tt22248376") {
      return { tv_results: [{ id: 209867 }] };
    }
    if (pathname === "/tv/209867") {
      return {
        id: 209867,
        name: "Frieren: Beyond Journey's End",
        first_air_date: "2023-09-29",
        poster_path: "/frieren-tmdb.jpg",
        external_ids: { imdb_id: "tt22248376" },
        seasons: [
          { season_number: 1, episode_count: 28, air_date: "2023-09-29" },
          { season_number: 2, episode_count: 12, air_date: "2026-01-10" }
        ]
      };
    }
    return {};
  };

  const result = await runStremioEnrichmentPipeline(
    [frieren, breakingBad, monsterLookalike, adultAnime],
    {
      fetchImpl,
      animeCache: createAnimeCheckCache(),
      cache: createMetadataCache({ maxEntries: 50 }),
      hasTMDB: true,
      tmdbRequest,
      omdbApiKey: "test-omdb-key",
      enableTvmazeFallback: false
    }
  );

  // Strict ordering: every AniList call happens before any TMDB/OMDb call.
  const lastAnilistIdx = events.lastIndexOf("anilist");
  const firstStage3Idx = events.findIndex((e) => e.startsWith("tmdb:") || e.startsWith("omdb:"));
  assert.equal(lastAnilistIdx, 0);
  assert.ok(firstStage3Idx > lastAnilistIdx);

  // Adult OVA dropped cleanly.
  assert.equal(result.stats.blockedExternalCount, 1);
  assert.equal(result.blockedCount, 1);
  assert.equal(result.items.length, 3);

  // Frieren classified as anime with AniList + MAL + TMDB cross-links and TMDB primary seasons.
  const frierenOut = result.items.find((x) => x.id === "tt22248376");
  assert.ok(frierenOut);
  assert.equal(frierenOut.type, "anime");
  assert.equal(frierenOut.anilist_id, "154587");
  assert.equal(frierenOut.mal_id, "52991");
  assert.equal(frierenOut.tmdb_id, "209867");
  assert.equal(frierenOut.totalEpisodes, 28);
  assert.equal(frierenOut.totalReleasedSeasons, 2);
  assert.equal(frierenOut.seasonSource, "tmdb");
  assert.equal(frierenOut.anilistRating, 9.1);
  assert.equal(frierenOut.ratingSource, "AL");

  // Breaking Bad stayed non-anime TV (skipped AniList search due to explicit non-anime metadata).
  const bbOut = result.items.find((x) => x.id === "tt0903747");
  assert.ok(bbOut);
  assert.equal(bbOut.type, "series");
  assert.equal(bbOut.tmdb_id, "1396");
  assert.equal(bbOut.totalReleasedSeasons, 5);
  assert.equal(bbOut.seasonSource, "tmdb");
  assert.equal(bbOut.imdbRating, 9.5);
  assert.equal(bbOut.ratingSource, "IMDb");
  assert.equal(bbOut.poster, "https://image.tmdb.org/t/p/w500/bb.jpg");

  // Movie lookalike was NOT falsely classified as anime.
  const movieOut = result.items.find((x) => x.id === "tt1234567");
  assert.ok(movieOut);
  assert.equal(movieOut.type, "movie");
});

test("animeCheckCache serves repeat scan hits and evicts oldest entry in FIFO order", async () => {
  const cache = createAnimeCheckCache({ maxEntries: 3 });
  const now = 1_000_000;
  const stub = (title: string) => ({
    isAnime: true,
    isAdult: false,
    anilist_id: "1",
    mal_id: null,
    title,
    originalTitle: "",
    year: "",
    poster: null,
    genres: [],
    totalEpisodes: 0,
    totalReleasedSeasons: 0,
    airingStatus: null,
    anilistRating: null,
    overview: "",
    format: "TV",
    cachedAt: now
  });

  cache.set("k1", stub("One"));
  cache.set("k2", stub("Two"));
  cache.set("k3", stub("Three"));
  assert.equal(cache.size(), 3);
  cache.set("k4", stub("Four"));
  assert.equal(cache.size(), 3);
  assert.equal(cache.get("k1", now), null);
  assert.ok(cache.get("k2", now));
  assert.ok(cache.get("k4", now));

  const sharedCache = createAnimeCheckCache();
  let anilistCalls = 0;
  const fetchImpl: FetchLike = async () => {
    anilistCalls++;
    return jsonRes({
      data: {
        m0: {
          id: 16498,
          idMal: 16498,
          type: "ANIME",
          format: "TV",
          status: "FINISHED",
          isAdult: false,
          episodes: 25,
          averageScore: 85,
          genres: ["Action"],
          title: { english: "Attack on Titan", romaji: "Shingeki no Kyojin" },
          synonyms: []
        }
      }
    });
  };

  const items = [makeItem({ id: "tt2560140", name: "Attack on Titan" })];
  const first = await verifyCandidatesOnAniList(items, { fetchImpl, animeCache: sharedCache });
  assert.equal(anilistCalls, 1);
  assert.equal(first.stats.anilistCacheHits, 0);
  assert.equal(first.items[0].anilist_id, "16498");

  const second = await verifyCandidatesOnAniList(items, { fetchImpl, animeCache: sharedCache });
  assert.equal(anilistCalls, 1);
  assert.equal(second.stats.anilistCacheHits, 1);
  assert.equal(second.items[0].anilist_id, "16498");
});

test("Stage 2 handles 429 retry-once, timeout/persistent 429 fallbacks without negatively caching, and Stage 3 stays resilient", async () => {
  // 1) 429 with Retry-After: 0 then 200 succeeds on single retry.
  let attempt = 0;
  const sleeps: number[] = [];
  const retryResult = await verifyCandidatesOnAniList(
    [makeItem({ id: "tt1", name: "Cowboy Bebop" })],
    {
      animeCache: createAnimeCheckCache(),
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      fetchImpl: async () => {
        attempt++;
        if (attempt === 1) {
          return jsonRes({ error: "rate limited" }, 429, { "Retry-After": "0" });
        }
        return jsonRes({
          data: {
            m0: {
              id: 1,
              idMal: 1,
              type: "ANIME",
              format: "TV",
              status: "FINISHED",
              isAdult: false,
              episodes: 26,
              averageScore: 86,
              genres: ["Sci-Fi"],
              title: { english: "Cowboy Bebop" },
              synonyms: []
            }
          }
        });
      }
    }
  );
  assert.equal(attempt, 2);
  assert.deepEqual(sleeps, [0]);
  assert.equal(retryResult.stats.anilistRateLimited, true);
  assert.equal(retryResult.stats.anilistErrors, 0);
  assert.equal(retryResult.items[0].type, "anime");
  assert.equal(retryResult.items[0].anilist_id, "1");

  // 2) Timeout error does NOT fail scan and does NOT negatively cache transient failure.
  const transientCache = createAnimeCheckCache();
  let failMode = true;
  const fetchTimeout: FetchLike = async () => {
    if (failMode) {
      const err = new Error("Aborted");
      err.name = "TimeoutError";
      throw err;
    }
    return jsonRes({
      data: {
        m0: {
          id: 5114,
          idMal: 5114,
          type: "ANIME",
          format: "TV",
          status: "FINISHED",
          isAdult: false,
          episodes: 64,
          averageScore: 90,
          genres: ["Adventure"],
          title: { english: "Fullmetal Alchemist: Brotherhood" },
          synonyms: []
        }
      }
    });
  };

  const fmaItem = makeItem({
    id: "kitsu:3936",
    name: "Fullmetal Alchemist: Brotherhood",
    genres: ["Animation"],
    originalLanguage: "ja"
  });

  const failedRun = await runStremioEnrichmentPipeline([fmaItem], {
    fetchImpl: fetchTimeout,
    animeCache: transientCache,
    cache: createMetadataCache({ maxEntries: 50 }),
    hasTMDB: true,
    tmdbRequest: async () => {
      throw new Error("TMDB 503");
    },
    omdbApiKey: "test-key",
    enableTvmazeFallback: false
  });
  assert.equal(failedRun.stats.anilistErrors, 1);
  assert.equal(failedRun.stats.tmdbOmdbErrors, 1);
  assert.equal(failedRun.items.length, 1);
  // Local prefix heuristic still classified it as anime even when AniList & TMDB failed.
  assert.equal(failedRun.items[0].type, "anime");
  assert.equal(transientCache.size(), 0);

  // Subsequent scan succeeds because timeout was not negatively cached.
  failMode = false;
  const recoveredRun = await verifyCandidatesOnAniList([fmaItem], {
    fetchImpl: fetchTimeout,
    animeCache: transientCache
  });
  assert.equal(recoveredRun.stats.anilistErrors, 0);
  assert.equal(recoveredRun.items[0].anilist_id, "5114");
});

test("Stage 3 respects bounded concurrency and Stage 4 integrates seamlessly with Smart Triage, dedup, season awareness, and Undo", async () => {
  let active = 0;
  let maxActive = 0;

  const items = Array.from({ length: 6 }, (_, i) =>
    makeItem({
      id: `tt100000${i}`,
      name: `Show ${i}`,
      genres: ["Drama"],
      originalLanguage: "en",
      season: 1,
      episode: 10,
      watchedCount: 10,
      lastVideoId: `tt100000${i}:1:10`
    })
  );

  const pipeline = await runStremioEnrichmentPipeline(items, {
    fetchImpl: async () => jsonRes({ data: {} }),
    animeCache: createAnimeCheckCache(),
    cache: createMetadataCache({ maxEntries: 50 }),
    hasTMDB: true,
    tmdbConcurrency: 2,
    enableTvmazeFallback: false,
    tmdbRequest: async (pathname) => {
      active++;
      if (active > maxActive) maxActive = active;
      await new Promise((r) => setTimeout(r, 15));
      try {
        if (pathname.startsWith("/find/")) {
          const idx = pathname.slice(-1);
          return { tv_results: [{ id: 500 + Number(idx) }] };
        }
        const idNum = Number(pathname.replace("/tv/", ""));
        return {
          id: idNum,
          name: `Show ${idNum - 500}`,
          vote_average: 8.4,
          first_air_date: "2024-01-01",
          original_language: "en",
          poster_path: `/show${idNum}.jpg`,
          number_of_episodes: 10,
          external_ids: { imdb_id: `tt100000${idNum - 500}` },
          seasons: [
            { season_number: 1, episode_count: 10, air_date: "2024-01-01" },
            { season_number: 2, episode_count: 10, air_date: "2025-01-01" }
          ]
        };
      } finally {
        active--;
      }
    }
  });

  assert.ok(maxActive <= 2, `Expected max concurrency <= 2, got ${maxActive}`);
  assert.equal(pipeline.stats.tmdbOmdbEnrichedCount, 6);

  // Feed Show 0 + Show 1 (with existing Show 0 matched by tmdb_id) into Smart Triage.
  const existingLibrary: MediaEntry[] = [
    {
      id: "existing-show-0",
      tmdb_id: "500",
      title: "Show 0",
      mediaType: "tv",
      watchStatus: "watching",
      currentSeason: 1,
      currentEpisode: 4,
      totalEpisodes: 10
    }
  ];

  const diff = buildMediaStremioDiff(pipeline.items.slice(0, 2), existingLibrary, {
    newIds: [],
    updatesById: {},
    stateById: {}
  });
  assert.equal(diff.updates.length, 1);
  assert.equal(diff.updates[0].libraryId, "existing-show-0");
  assert.equal(diff.updates[0].matchedBy, "id");
  assert.equal(diff.updates[0].totalReleasedSeasons, 2);
  assert.equal(diff.updates[0].seasonSource, "tmdb");
  assert.equal(diff.updates[0].tmdbRating, 8.4);

  const seasonEval = evaluateSeasonCompletion(diff.updates[0], "en");
  assert.equal(seasonEval.totalReleasedSeasons, 2);

  assert.equal(diff.newItems.length, 1);
  assert.equal(diff.newItems[0].tmdb_id, "501");
  assert.equal(diff.newItems[0].seasonSource, "tmdb");
  assert.equal(diff.newItems[0].rating, 8.4);

  const committed = commitStremioImportBatch(existingLibrary, diff.updates, diff.newItems, {
    batchId: "batch-stage4",
    mode: "triage"
  });
  const added = committed.nextLibrary.find((x) => x.id === "tt1000001");
  assert.ok(added);
  assert.equal(added.seasonSource, "tmdb");
  assert.equal(added.rating, 8.4);
  assert.equal(added.tmdbRating, 8.4);
  assert.equal(added.ratingSource, "TMDB");
  assert.equal(added.totalReleasedSeasons, 2);

  const undone = undoStremioImportBatch(committed.nextLibrary, committed.batch);
  assert.equal(undone.nextLibrary.length, 1);
  assert.equal(undone.nextLibrary[0].currentEpisode, 4);
});

test("POST /api/stremio/library accepts existingLibrary + ignored and returns unchangedCount and pipelineStats", async (t) => {
  const origFetch = globalThis.fetch;
  const { app } = await import("./index.ts");
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).startsWith(baseUrl)) return origFetch(url, init);
    return jsonRes({}, 503);
  }) as typeof globalThis.fetch;
  t.after(async () => {
    globalThis.fetch = origFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const rawLibrary = [
    {
      _id: "tt0903747",
      name: "Breaking Bad",
      type: "series",
      state: {
        video_id: "tt0903747:2:7",
        lastWatched: "2026-12-25T10:00:00.000Z",
        timeOffset: 600
      }
    },
    {
      _id: "tt2560140",
      name: "Attack on Titan",
      type: "series",
      genres: ["Animation", "Action"],
      originalLanguage: "ja",
      state: {
        flaggedWatched: 1,
        lastWatched: "2026-12-24T10:00:00.000Z"
      }
    }
  ];

  // Confirm helper extracts 2 items and pass Breaking Bad as already up to date.
  assert.equal(extractStremioWatchedItems(rawLibrary).length, 2);

  const res = await fetch(`${baseUrl}/api/stremio/library`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      rawLibrary,
      existingLibrary: [
        {
          id: "lib-bb",
          imdb_id: "tt0903747",
          title: "Breaking Bad",
          mediaType: "tv",
          watchStatus: "watching",
          currentSeason: 2,
          currentEpisode: 7,
          totalEpisodes: 62
        }
      ],
      ignored: { newIds: [], updatesById: {}, stateById: {} }
    })
  });

  assert.equal(res.status, 200);
  const data = (await res.json()) as {
    items: StremioWatchedItem[];
    unchangedCount: number;
    blockedCount: number;
    pipelineStats: { extractedCount: number; preFilteredUnchangedCount: number; candidatesCount: number };
  };
  assert.equal(data.unchangedCount, 1);
  assert.equal(data.items.length, 1);
  assert.equal(data.items[0].id, "tt2560140");
  assert.equal(data.pipelineStats.extractedCount, 2);
  assert.equal(data.pipelineStats.preFilteredUnchangedCount, 1);
  assert.equal(data.pipelineStats.candidatesCount, 1);
});
