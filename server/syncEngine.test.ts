import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { runMediaSync, readAutoCatalog } from "./syncEngine.ts";
import {
  createMetadataCache,
  createJikanLimiter,
  createComicVineLimiter,
  type TmdbRequestFn
} from "./externalMetadata.ts";
import type { FetchLike, MediaEntry } from "../src/types.ts";

function makeTempCatalogPath(dir: string): string {
  return path.join(dir, "auto-catalog.json");
}

test("runMediaSync discovers across providers, filters adult content, writes auto-catalog, and skips duplicates on second run", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "media-ledger-sync-"));
  const catalogFilePath = makeTempCatalogPath(tmpDir);
  const sleepCalls: number[] = [];
  const sleep = async (ms: number) => { sleepCalls.push(ms); };
  const cache = createMetadataCache();
  const limiter = createJikanLimiter({ minIntervalMs: 0, sleep });
  const comicVineLimiter = createComicVineLimiter({ minIntervalMs: 0, sleep });

  const fetchImpl: FetchLike = async (url) => {
    const u = String(url);
    if (u.includes("/seasons/now")) {
      return Response.json({
        data: [
          {
            mal_id: 52991,
            title: "Frieren: Beyond Journey's End",
            score: 9.3,
            synopsis: "Elf mage reflects on mortality after a ten-year quest.",
            genres: [{ name: "Fantasy" }],
            trailer: { youtube_id: "Iwr1aLEDpe4" }
          },
          {
            mal_id: 99999,
            title: "Blocked Adult Title",
            score: 5.0,
            genres: [{ name: "Hentai" }]
          }
        ]
      });
    }
    if (u.includes("/top/manga")) {
      return Response.json({
        data: [
          {
            mal_id: 2,
            title: "Berserk",
            score: 9.5,
            synopsis: "Guts the Black Swordsman.",
            genres: [{ name: "Action" }],
            authors: [{ name: "Kentarou Miura" }]
          }
        ]
      });
    }
    if (u.includes("comicvine.gamespot.com/api/volumes/")) {
      return Response.json({
        status_code: 1,
        results: [
          {
            id: 4050,
            name: "Watchmen",
            start_year: "1986",
            deck: "Who watches the watchmen?",
            publisher: { name: "DC Comics" },
            count_of_issues: 12
          }
        ]
      });
    }
    if (u.includes("comicvine.gamespot.com/api/volume/4050-4050/")) {
      return Response.json({
        status_code: 1,
        results: {
          id: 4050,
          name: "Watchmen",
          start_year: "1986",
          deck: "Who watches the watchmen?",
          description: "<p>Full plot.</p>",
          publisher: { name: "DC Comics" },
          count_of_issues: 12
        }
      });
    }
    return new Response(null, { status: 404 });
  };

  const tmdbRequest: TmdbRequestFn = async (pathname) => {
    if (pathname === "/movie/now_playing" || pathname === "/trending/movie/week") {
      return {
        results: [
          { id: 693134, title: "Dune: Part Two", vote_average: 8.3, release_date: "2024-02-27", overview: "Paul unites with the Fremen." }
        ]
      };
    }
    if (pathname === "/tv/on_the_air" || pathname === "/trending/tv/week") {
      return {
        results: [
          { id: 95396, name: "Severance", vote_average: 8.7, first_air_date: "2022-02-18", overview: "Office workers split memories." }
        ]
      };
    }
    if (pathname === "/movie/693134") {
      return {
        id: 693134,
        vote_average: 8.4,
        external_ids: { imdb_id: "tt15239678" },
        videos: { results: [{ site: "YouTube", type: "Trailer", official: true, key: "Way9Dexny3w" }] }
      };
    }
    if (pathname === "/tv/95396") {
      return {
        id: 95396,
        vote_average: 8.7,
        external_ids: { imdb_id: "tt11280740" },
        videos: { results: [{ site: "YouTube", type: "Trailer", official: true, key: "xEQP4VVuyrY" }] }
      };
    }
    return {};
  };

  try {
    const first = await runMediaSync({
      catalogFilePath,
      includeNewReleases: true,
      maxRefreshItems: 8,
      batchSize: 1,
      batchDelayMs: 10,
      tmdbRequest,
      hasTMDB: true,
      comicVineApiKey: "cv-key",
      fetchImpl,
      cache,
      limiter,
      comicVineLimiter,
      sleep
    });

    assert.equal(first.ok, true);
    assert.equal(first.stats.discoveredAdded, 5); // Anime + Manga + Movie + TV + Comic (Hentai filtered out)
    assert.ok(!first.catalogItems.some((x) => /Blocked Adult Title/i.test(x.title)));
    assert.ok(first.catalogItems.some((x) => x.mal_id === "52991" && x.mediaType === "anime"));
    assert.ok(first.catalogItems.some((x) => x.mal_id === "2" && x.mediaType === "manga"));
    assert.ok(first.catalogItems.some((x) => x.tmdb_id === "693134" && x.mediaType === "movie"));
    assert.ok(first.catalogItems.some((x) => x.tmdb_id === "95396" && x.mediaType === "tv"));
    assert.ok(first.catalogItems.some((x) => x.comicvine_id === "4050" && x.mediaType === "comic"));
    assert.ok(sleepCalls.length >= 1);

    const saved = await readAutoCatalog(catalogFilePath);
    assert.equal(saved.items.length, 5);

    // Second run must skip duplicates using external IDs
    const second = await runMediaSync({
      catalogFilePath,
      includeNewReleases: true,
      maxRefreshItems: 8,
      batchSize: 2,
      batchDelayMs: 10,
      tmdbRequest,
      hasTMDB: true,
      comicVineApiKey: "cv-key",
      fetchImpl,
      cache,
      limiter,
      comicVineLimiter,
      sleep
    });
    assert.equal(second.stats.discoveredAdded, 0);
    assert.ok(second.stats.duplicatesSkipped >= 5);
    assert.equal(second.catalogItems.length, 5);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test("runMediaSync refreshes userLibrary ratings, trailers, and external IDs while preserving user progress and merging dupes", async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "media-ledger-sync-lib-"));
  const catalogFilePath = makeTempCatalogPath(tmpDir);
  const sleepCalls: number[] = [];
  const sleep = async (ms: number) => { sleepCalls.push(ms); };
  const cache = createMetadataCache();
  const limiter = createJikanLimiter({ minIntervalMs: 0, sleep });
  const comicVineLimiter = createComicVineLimiter({ minIntervalMs: 0, sleep });

  const fetchImpl: FetchLike = async (url) => {
    const u = String(url);
    if (u.includes("/anime/52991/full")) {
      return Response.json({
        data: {
          mal_id: 52991,
          title: "Frieren: Beyond Journey's End",
          score: 9.4,
          synopsis: "Updated synopsis.",
          trailer: { youtube_id: "Iwr1aLEDpe4" },
          genres: [{ name: "Fantasy" }]
        }
      });
    }
    if (u.includes("omdbapi.com") && u.includes("tt15239678")) {
      return Response.json({
        Response: "True",
        imdbID: "tt15239678",
        imdbRating: "8.6",
        Plot: "Full plot."
      });
    }
    return new Response(null, { status: 404 });
  };

  const tmdbRequest: TmdbRequestFn = async (pathname) => {
    if (pathname === "/movie/693134") {
      return {
        id: 693134,
        vote_average: 8.3,
        external_ids: { imdb_id: "tt15239678" },
        videos: { results: [{ site: "YouTube", type: "Trailer", official: true, key: "Way9Dexny3w" }] }
      };
    }
    return {};
  };

  const userLibrary: MediaEntry[] = [
    {
      id: "jikan-52991",
      mediaType: "anime",
      mal_id: "52991",
      title: "Frieren",
      rating: 8.9,
      watchStatus: "watching",
      currentEpisode: 14,
      userScore: 10,
      notes: "Keep this note"
    },
    // Duplicate of same anime via mal_id
    {
      id: "anilist:154587",
      mediaType: "anime",
      mal_id: "52991",
      title: "Frieren: Beyond Journey's End",
      rating: 8.8
    },
    {
      id: "tmdb-movie-693134",
      mediaType: "movie",
      tmdb_id: "693134",
      title: "Dune: Part Two",
      rating: 8.0,
      watchStatus: "completed",
      currentEpisode: 1,
      userScore: 9
    }
  ];

  try {
    const res = await runMediaSync({
      catalogFilePath,
      userLibrary,
      includeNewReleases: false,
      maxRefreshItems: 6,
      batchSize: 1,
      batchDelayMs: 15,
      tmdbRequest,
      hasTMDB: true,
      omdbApiKey: "test-omdb",
      fetchImpl,
      cache,
      limiter,
      comicVineLimiter,
      sleep
    });

    assert.ok(res.updatedLibrary);
    assert.equal(res.updatedLibrary.length, 2); // Duplicate anime merged
    assert.ok(res.stats.duplicatesSkipped >= 1);
    assert.equal(res.stats.ratingsUpdated, 2);
    assert.equal(res.stats.trailersFilled, 2);
    assert.ok(sleepCalls.length >= 1);

    const frieren = res.updatedLibrary.find((x) => x.mal_id === "52991");
    assert.ok(frieren);
    assert.equal(frieren.rating, 9.4);
    assert.equal(frieren.trailer?.youtubeId, "Iwr1aLEDpe4");
    assert.equal(frieren.watchStatus, "watching");
    assert.equal(frieren.currentEpisode, 14);
    assert.equal(frieren.userScore, 10);
    assert.equal(frieren.notes, "Keep this note");

    const dune = res.updatedLibrary.find((x) => x.tmdb_id === "693134");
    assert.ok(dune);
    assert.equal(dune.imdb_id, "tt15239678");
    assert.equal(dune.imdbRating, 8.6);
    assert.equal(dune.rating, 8.6);
    assert.equal(dune.ratingSource, "IMDb");
    assert.equal(dune.trailer?.youtubeId, "Way9Dexny3w");
    assert.equal(dune.watchStatus, "completed");
    assert.equal(dune.userScore, 9);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
