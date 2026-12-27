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
