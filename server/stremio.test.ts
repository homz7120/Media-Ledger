import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import {
  extractStremioWatchedItems,
  parseSeasonEpisodeFromVideoId
} from "./stremio.ts";
import { buildMediaStremioDiff } from "../src/stremioSync.ts";
import type { StagingCandidate } from "../src/types.ts";

test("parseSeasonEpisodeFromVideoId parses season and episode from Stremio video IDs", () => {
  assert.deepEqual(parseSeasonEpisodeFromVideoId("tt0903747:3:11"), { season: 3, episode: 11 });
  assert.deepEqual(parseSeasonEpisodeFromVideoId("kitsu:45000:1:5"), { season: 1, episode: 5 });
  assert.deepEqual(parseSeasonEpisodeFromVideoId("tt0133093"), { season: 0, episode: 0 });
  assert.deepEqual(parseSeasonEpisodeFromVideoId(""), { season: 0, episode: 0 });
  assert.deepEqual(parseSeasonEpisodeFromVideoId(null), { season: 0, episode: 0 });
});

test("extractStremioWatchedItems extracts season, episode, metadata, and ambiguous flags without throwing", () => {
  const rawLibrary = [
    {
      _id: "tt0903747",
      name: "Breaking Bad",
      type: "series",
      poster: "https://example.com/bb.jpg",
      genres: ["Crime", "Drama"],
      state: {
        video_id: "tt0903747:2:7",
        lastWatched: "2026-12-25T10:00:00.000Z",
        timeOffset: 1200
      }
    },
    {
      _id: "tt1234567",
      name: "Frieren: Beyond Journey's End",
      type: "series",
      genres: ["Animation", "Fantasy"],
      originalLanguage: "ja",
      state: {
        flaggedWatched: 1,
        lastWatched: "2026-12-24T10:00:00.000Z"
      }
    },
    {
      _id: "tt0133093",
      name: "The Matrix",
      type: "movie",
      state: {
        timesWatched: 1,
        lastWatched: "2026-12-23T10:00:00.000Z"
      }
    }
  ];

  const items = extractStremioWatchedItems(rawLibrary);
  assert.equal(items.length, 3);

  const bb = items.find((i) => i.id === "tt0903747");
  assert.ok(bb);
  assert.equal(bb.season, 2);
  assert.equal(bb.episode, 7);
  assert.equal(bb.watchedCount, 7);
  assert.equal(bb.hasExplicitProgress, true);
  assert.equal(bb.isAmbiguousWatched, false);

  const frieren = items.find((i) => i.id === "tt1234567");
  assert.ok(frieren);
  assert.equal(frieren.isAmbiguousWatched, true);
  assert.equal(frieren.hasExplicitProgress, false);
  assert.equal(frieren.originalLanguage, "ja");
  assert.deepEqual(frieren.genres, ["Animation", "Fantasy"]);

  const matrix = items.find((i) => i.id === "tt0133093");
  assert.ok(matrix);
  assert.equal(matrix.type, "movie");
  assert.equal(matrix.watchedCount, 1);
  assert.equal(matrix.isAmbiguousWatched, true);
});

test("POST /api/stremio/library -> buildMediaStremioDiff full Scan Now path works end-to-end", async (t) => {
  const origFetch = globalThis.fetch;
  const { app } = await import("./index.ts");
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).startsWith(baseUrl)) return origFetch(url, init);
    return new Response(JSON.stringify({}), { status: 503 });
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

  const res = await fetch(`${baseUrl}/api/stremio/library`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rawLibrary })
  });
  assert.equal(res.status, 200);
  const data = (await res.json()) as { items: StagingCandidate[] };
  assert.equal(Array.isArray(data.items), true);
  assert.equal(data.items.length, 2);

  const diff = buildMediaStremioDiff(data.items, [], { newIds: [], updatesById: {}, stateById: {} });
  assert.equal(diff.newItems.length, 2);
  const aot = diff.newItems.find((x) => x.stremioId === "tt2560140");
  assert.ok(aot);
  assert.equal(aot.category, "anime");
  assert.equal(aot.autoGuessed, true);
  assert.equal(aot.isAmbiguous, true);

  const bb = diff.newItems.find((x) => x.stremioId === "tt0903747");
  assert.ok(bb);
  assert.equal(bb.season, 2);
  assert.equal(bb.episode, 7);
});

test("extractStremioWatchedItems classifies library-only items as planned and applies completionThreshold to episodes and movies", () => {
  const rawLibrary = [
    {
      _id: "tt-lib-only",
      name: "Planned Anime",
      type: "series",
      removed: false,
      temp: false,
      state: {}
    },
    {
      _id: "tt-removed-empty",
      name: "Removed Empty",
      type: "series",
      removed: true,
      temp: false,
      state: {}
    },
    {
      _id: "tt-ep-90",
      name: "Watched Ninety",
      type: "series",
      state: {
        video_id: "tt-ep-90:1:3",
        timeOffset: 900,
        duration: 1000,
        lastWatched: "2026-12-26T10:00:00.000Z"
      }
    },
    {
      _id: "tt-ep-40",
      name: "Paused Forty",
      type: "series",
      state: {
        video_id: "tt-ep-40:1:3",
        timeOffset: 400,
        duration: 1000,
        lastWatched: "2026-12-26T09:00:00.000Z"
      }
    },
    {
      _id: "tt-ep1-8",
      name: "Barely Started",
      type: "series",
      state: {
        video_id: "tt-ep1-8:1:1",
        timeOffset: 80,
        duration: 1000,
        lastWatched: "2026-12-26T08:00:00.000Z"
      }
    },
    {
      _id: "tt-movie-50",
      name: "Half Movie",
      type: "movie",
      state: {
        timeOffset: 500,
        duration: 1000,
        lastWatched: "2026-12-26T07:00:00.000Z"
      }
    },
    {
      _id: "tt-movie-88",
      name: "Finished Movie",
      type: "movie",
      state: {
        timeOffset: 880,
        duration: 1000,
        lastWatched: "2026-12-26T06:00:00.000Z"
      }
    },
    {
      _id: "tt-movie-5",
      name: "Peeked Movie",
      type: "movie",
      state: {
        timeOffset: 50,
        duration: 1000,
        lastWatched: "2026-12-26T05:00:00.000Z"
      }
    }
  ];

  const items = extractStremioWatchedItems(rawLibrary, { completionThreshold: 85 });
  assert.equal(items.some((i) => i.id === "tt-removed-empty"), false);

  const libOnly = items.find((i) => i.id === "tt-lib-only");
  assert.ok(libOnly);
  assert.equal(libOnly.addedToLibraryOnly, true);
  assert.equal(libOnly.watchStatusHint, "planned");
  assert.equal(libOnly.watchedCount, 0);
  assert.equal(libOnly.isAmbiguousWatched, false);

  const ep90 = items.find((i) => i.id === "tt-ep-90");
  assert.ok(ep90);
  assert.equal(ep90.episode, 3);
  assert.equal(ep90.watchedCount, 3);
  assert.equal(ep90.currentEpisodeCompleted, true);

  const ep40 = items.find((i) => i.id === "tt-ep-40");
  assert.ok(ep40);
  assert.equal(ep40.episode, 2);
  assert.equal(ep40.inProgressEpisode, 3);
  assert.equal(ep40.inProgressPercent, 40);
  assert.equal(ep40.currentEpisodeCompleted, false);

  const ep1Low = items.find((i) => i.id === "tt-ep1-8");
  assert.ok(ep1Low);
  assert.equal(ep1Low.episode, 0);
  assert.equal(ep1Low.watchedCount, 0);
  assert.equal(ep1Low.watchStatusHint, "planned");

  const movie50 = items.find((i) => i.id === "tt-movie-50");
  assert.ok(movie50);
  assert.equal(movie50.watchStatusHint, "watching");
  assert.equal(movie50.watchedCount, 0);

  const movie88 = items.find((i) => i.id === "tt-movie-88");
  assert.ok(movie88);
  assert.equal(movie88.watchStatusHint, "completed");
  assert.equal(movie88.watchedCount, 1);

  const movie5 = items.find((i) => i.id === "tt-movie-5");
  assert.ok(movie5);
  assert.equal(movie5.watchStatusHint, "planned");
  assert.equal(movie5.watchedCount, 0);

  // Custom threshold flips an 85%-watched episode between counted (80%) and uncounted (90%).
  const borderRaw = [
    {
      _id: "tt-border",
      name: "Borderline Show",
      type: "series",
      state: {
        video_id: "tt-border:1:4",
        timeOffset: 850,
        duration: 1000,
        lastWatched: "2026-12-26T10:00:00.000Z"
      }
    }
  ];
  const at80 = extractStremioWatchedItems(borderRaw, { completionThreshold: 80 })[0];
  assert.equal(at80.episode, 4);
  assert.equal(at80.currentEpisodeCompleted, true);

  const at90 = extractStremioWatchedItems(borderRaw, { completionThreshold: 90 })[0];
  assert.equal(at90.episode, 3);
  assert.equal(at90.inProgressEpisode, 4);
  assert.equal(at90.currentEpisodeCompleted, false);
});

