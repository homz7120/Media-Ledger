import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Request, Response } from "express";
import { createSessionToken } from "./cloudAuth.ts";
import { createDbAdapter, type PoolLike } from "./db.ts";
import { createJikanLimiter, createMetadataCache, resolveExternalMetadata } from "./externalMetadata.ts";
import {
  cleanInput,
  createRateLimiter,
  isSafeExternalHttpsUrl,
  sanitizeValue
} from "./security.ts";
import type { FetchLike, MediaEntry } from "../src/types.ts";

interface HttpError extends Error {
  status?: number;
}

function createMockPgPool() {
  const metadataRows = new Map<string, Record<string, unknown>>();
  const catalogRows = new Map<string, Record<string, unknown>>();
  const queries: string[] = [];
  let activeFailure: Error | null = null;

  const pool: PoolLike & { queries: string[]; setFailure: (err: Error | null) => void } = {
    queries,
    setFailure(err) {
      activeFailure = err;
    },
    async query(sql, params = []) {
      queries.push(sql);
      if (activeFailure) {
        throw activeFailure;
      }
      const norm = String(sql).replace(/\s+/g, " ").trim();
      if (norm.startsWith("CREATE TABLE") || norm.startsWith("CREATE INDEX")) {
        return { rows: [] };
      }
      if (norm.startsWith("SELECT key, payload, updated_at, expires_at FROM metadata_cache")) {
        const row = metadataRows.get(String(params[0]));
        return { rows: row ? [row] : [] };
      }
      if (norm.startsWith("INSERT INTO metadata_cache")) {
        metadataRows.set(String(params[0]), {
          key: params[0],
          payload: JSON.parse(String(params[1])),
          updated_at: params[2],
          expires_at: params[3]
        });
        return { rows: [] };
      }
      if (norm.startsWith("SELECT payload, updated_at FROM synced_catalog")) {
        const row = catalogRows.get(String(params[0]));
        return { rows: row ? [row] : [] };
      }
      if (norm.startsWith("INSERT INTO synced_catalog")) {
        catalogRows.set(String(params[0]), {
          id: params[0],
          payload: JSON.parse(String(params[1])),
          updated_at: new Date().toISOString()
        });
        return { rows: [] };
      }
      return { rows: [] };
    },
    async end() {}
  };

  return { pool, metadataRows, catalogRows };
}

async function startTestApp() {
  const { app } = await import("./index.ts");
  return new Promise<{ server: ReturnType<typeof app.listen>; baseUrl: string }>((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${address.port}`
      });
    });
  });
}

test("security headers and /api/health expose safe metadata only", async (t) => {
  const origOmdb = process.env.OMDB_API_KEY;
  const origTmdb = process.env.TMDB_API_KEY;
  const origAllowed = process.env.ALLOWED_EMAILS;
  process.env.OMDB_API_KEY = "super-secret-omdb-value";
  process.env.TMDB_API_KEY = "super-secret-tmdb-value";
  process.env.ALLOWED_EMAILS = "admin@example.test";

  const { server, baseUrl } = await startTestApp();
  t.after(async () => {
    if (origOmdb === undefined) delete process.env.OMDB_API_KEY;
    else process.env.OMDB_API_KEY = origOmdb;
    if (origTmdb === undefined) delete process.env.TMDB_API_KEY;
    else process.env.TMDB_API_KEY = origTmdb;
    if (origAllowed === undefined) delete process.env.ALLOWED_EMAILS;
    else process.env.ALLOWED_EMAILS = origAllowed;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-powered-by"), null);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-frame-options"), "DENY");
  assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");

  const csp = res.headers.get("content-security-policy") || "";
  assert.ok(csp.includes("default-src 'self'"), "CSP should include default-src 'self'");
  assert.ok(csp.includes("https://www.youtube-nocookie.com"), "CSP should allow YouTube embeds");
  assert.ok(csp.includes("frame-ancestors 'none'"), "CSP should disallow framing");

  const rawBody = await res.text();
  assert.ok(!rawBody.includes("super-secret-omdb-value"), "OMDB secret must never leak");
  assert.ok(!rawBody.includes("super-secret-tmdb-value"), "TMDB secret must never leak");

  const health = JSON.parse(rawBody) as Record<string, unknown>;
  assert.ok(health.databaseMode === "postgres" || health.databaseMode === "local-fallback");
  assert.equal(typeof health.adminAuthConfigured, "boolean");
  assert.equal(health.adminAuthConfigured, true);
  assert.equal(typeof health.tmdbConfigured, "boolean");
  assert.equal(typeof health.omdbConfigured, "boolean");
  assert.equal(typeof health.comicVineConfigured, "boolean");
});

test("sanitizeValue, cleanInput, and isSafeExternalHttpsUrl block attacks", () => {
  const polluted = JSON.parse(
    '{"title":"Safe\\u0000Title","__proto__":{"polluted":true},"constructor":{"bad":1},"prototype":{"bad":2},"nested":{"ok":"yes","__proto__":{"x":1}}}'
  ) as unknown;
  const cleaned = sanitizeValue(polluted) as { title: string; nested: { ok: string } };
  assert.equal(cleaned.title, "SafeTitle");
  assert.equal(cleaned.nested.ok, "yes");
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned, "__proto__"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned, "constructor"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned, "prototype"), false);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);

  assert.equal(cleanInput({ bad: "obj" }, 50), "");
  assert.equal(cleanInput(["a", "b"], 50), "");
  assert.equal(cleanInput("  hello\u0000world  ", 20), "helloworld");
  assert.equal(cleanInput("abcdef", 3), "abc");

  assert.equal(isSafeExternalHttpsUrl("http://example.com"), "");
  assert.equal(isSafeExternalHttpsUrl("javascript:alert(1)"), "");
  assert.equal(isSafeExternalHttpsUrl("https://127.0.0.1/secret"), "");
  assert.equal(isSafeExternalHttpsUrl("https://localhost/admin"), "");
  assert.equal(isSafeExternalHttpsUrl("https://169.254.169.254/latest/meta-data/"), "");
  assert.equal(isSafeExternalHttpsUrl("https://10.0.0.5/internal"), "");
  assert.equal(isSafeExternalHttpsUrl("https://user:pass@example.com/path"), "");
  assert.equal(
    isSafeExternalHttpsUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
  );
});

test("ALLOWED_EMAILS restricts global mutations while keeping read endpoints open", async (t) => {
  const origAllowed = process.env.ALLOWED_EMAILS;
  const origCwd = process.cwd();
  const origFetch = globalThis.fetch;
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "media-ledger-auth-"));
  process.env.ALLOWED_EMAILS = "Admin@Example.test, owner@example.test";
  process.chdir(tmpDir);

  const { server, baseUrl } = await startTestApp();
  globalThis.fetch = (async (url: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
    const urlStr = String(url);
    if (urlStr.startsWith(baseUrl)) {
      return origFetch(url, init);
    }
    if (urlStr.includes("api.jikan.moe")) {
      return new Response(JSON.stringify({
        data: {
          mal_id: 52991,
          title: "Frieren: Beyond Journey's End",
          score: 9.3,
          synopsis: "An elf mage reflects after a ten-year quest.",
          genres: [{ name: "Fantasy" }],
          episodes: 28,
          year: 2023,
          images: { jpg: { large_image_url: "https://cdn.myanimelist.net/images/anime/frieren.jpg" } },
          trailer: { youtube_id: "Iwr1aLEDpe4", url: "https://www.youtube.com/watch?v=Iwr1aLEDpe4" }
        }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({}), { status: 503 });
  }) as typeof globalThis.fetch;

  t.after(async () => {
    globalThis.fetch = origFetch;
    process.chdir(origCwd);
    if (origAllowed === undefined) delete process.env.ALLOWED_EMAILS;
    else process.env.ALLOWED_EMAILS = origAllowed;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  const visitorToken = createSessionToken({ sub: "visitor-1", email: "visitor@example.test", name: "Visitor" });
  const adminToken = createSessionToken({ sub: "admin-1", email: "admin@example.test", name: "Admin" });
  const visitorCookie = `media_ledger_session=${encodeURIComponent(visitorToken)}`;
  const adminCookie = `media_ledger_session=${encodeURIComponent(adminToken)}`;

  // Unauthenticated calls -> 401
  const unauthSync = await fetch(`${baseUrl}/api/sync`, { method: "POST" });
  assert.equal(unauthSync.status, 401);
  const unauthAdd = await fetch(`${baseUrl}/api/catalog/add`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ item: { title: "Test", mediaType: "anime" } })
  });
  assert.equal(unauthAdd.status, 401);

  // Visitor -> 403 on mutations
  const visitorSync = await fetch(`${baseUrl}/api/sync`, {
    method: "POST",
    headers: { Cookie: visitorCookie, "Content-Type": "application/json" },
    body: JSON.stringify({ library: [] })
  });
  assert.equal(visitorSync.status, 403);

  const visitorAdd = await fetch(`${baseUrl}/api/catalog/add`, {
    method: "POST",
    headers: { Cookie: visitorCookie, "Content-Type": "application/json" },
    body: JSON.stringify({ item: { title: "Frieren", mediaType: "anime" } })
  });
  assert.equal(visitorAdd.status, 403);

  // /api/auth/me exposes isAdmin accurately
  const visitorMe = (await (await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: visitorCookie } })).json()) as { user: { isAdmin: boolean } };
  assert.equal(visitorMe.user.isAdmin, false);
  const adminMe = (await (await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: adminCookie } })).json()) as { user: { isAdmin: boolean } };
  assert.equal(adminMe.user.isAdmin, true);
  const unauthMe = (await (await fetch(`${baseUrl}/api/auth/me`)).json()) as { user: unknown };
  assert.equal(unauthMe.user, null);

  // Admin -> 200 on POST /api/catalog/add (and unsafe SSRF URL is stripped)
  const adminAdd = await fetch(`${baseUrl}/api/catalog/add`, {
    method: "POST",
    headers: { Cookie: adminCookie, "Content-Type": "application/json" },
    body: JSON.stringify({
      item: {
        title: "Frieren: Beyond Journey's End",
        mediaType: "anime",
        mal_id: "52991",
        url: "https://169.254.169.254/latest/meta-data/"
      }
    })
  });
  assert.equal(adminAdd.status, 200);
  const adminAddBody = (await adminAdd.json()) as { ok: boolean; item?: { url?: string } };
  assert.equal(adminAddBody.ok, true);
  assert.ok(!String(adminAddBody.item?.url || "").includes("169.254.169.254"));

  // Public read endpoints stay open without authentication
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const metadataRes = await fetch(`${baseUrl}/api/metadata?mediaType=anime&mal_id=52991`);
  assert.equal(metadataRes.status, 200);
});

test("createRateLimiter enforces per-IP quota and emits RateLimit headers", () => {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 3 });

  function run(ip: string) {
    const headers: Record<string, string> = {};
    let statusCode = 200;
    let body: unknown = null;
    let nextCalled = false;
    const req = { ip } as Request;
    const res = {
      setHeader(k: string, v: string) { headers[k] = v; return this; },
      status(code: number) { statusCode = code; return this; },
      json(payload: unknown) { body = payload; return this; }
    } as unknown as Response;
    limiter(req, res, () => { nextCalled = true; });
    return { headers, statusCode, body, nextCalled };
  }

  const r1 = run("198.51.100.1");
  assert.equal(r1.nextCalled, true);
  assert.equal(r1.headers["RateLimit-Remaining"], "2");

  const r2 = run("198.51.100.1");
  assert.equal(r2.nextCalled, true);
  assert.equal(r2.headers["RateLimit-Remaining"], "1");

  const r3 = run("198.51.100.1");
  assert.equal(r3.nextCalled, true);
  assert.equal(r3.headers["RateLimit-Remaining"], "0");

  const r4 = run("198.51.100.1");
  assert.equal(r4.nextCalled, false);
  assert.equal(r4.statusCode, 429);
  assert.ok(Number(r4.headers["Retry-After"]) >= 1);

  const otherIp = run("198.51.100.2");
  assert.equal(otherIp.nextCalled, true);
  assert.equal(otherIp.headers["RateLimit-Remaining"], "2");
});

test("db adapter persists metadata_cache and synced_catalog in Postgres mode and serves stale on error", async (t) => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "media-ledger-pg-"));
  t.after(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  const { pool, metadataRows } = createMockPgPool();
  const db = createDbAdapter({ pool, localDir: tmpDir });
  assert.equal(db.getMode(), "postgres");

  // Write via first cache instance, read via second cache instance
  const cache1 = createMetadataCache({ db });
  const loaded = await cache1.getOrLoad("jikan:/anime/52991/full", async () => ({
    data: { mal_id: 52991, title: "Frieren", score: 9.3 }
  }), 5000);
  assert.equal(loaded.data.score, 9.3);

  const catalogPayload = {
    version: 1,
    lastSyncAt: "2026-12-25T12:00:00.000Z",
    lastSyncStats: { discoveredAdded: 2 },
    items: [{ id: "jikan-52991", title: "Frieren", mediaType: "anime" }] as MediaEntry[]
  };
  await db.writeCatalog(catalogPayload);

  const cache2 = createMetadataCache({ db });
  // Simulate expired row in Postgres DB
  const existing = metadataRows.get("jikan:/anime/52991/full");
  metadataRows.set("jikan:/anime/52991/full", {
    ...existing,
    expires_at: new Date(Date.now() - 10 * 60 * 60 * 1000).toISOString()
  });

  const staleServed = await cache2.getOrLoad<{ data: { mal_id: number; title: string; score: number } }>(
    "jikan:/anime/52991/full",
    async () => {
      const err: HttpError = new Error("Jikan 429");
      err.status = 429;
      throw err;
    },
    5000
  );
  assert.equal(staleServed.data.title, "Frieren");
  assert.equal(staleServed.data.score, 9.3);

  const storedCatalog = await db.readCatalog();
  assert.equal(storedCatalog.items.length, 1);
  assert.equal(storedCatalog.items[0].id, "jikan-52991");

  // Soft-stale SWR: entry expired 5 min ago (within 60 min swrWindowMs) returns stale immediately
  // and refreshes the DB row asynchronously in the background.
  const swrCache = createMetadataCache({ db });
  const preSwr = metadataRows.get("jikan:/anime/52991/full");
  metadataRows.set("jikan:/anime/52991/full", {
    ...preSwr,
    expires_at: new Date(Date.now() - 5 * 60 * 1000).toISOString()
  });
  const swrValue = await swrCache.getOrLoad(
    "jikan:/anime/52991/full",
    async () => ({ data: { mal_id: 52991, title: "Frieren", score: 9.5 } }),
    60_000
  );
  assert.equal(swrValue.data.score, 9.3);
  await swrCache.waitForRevalidations();
  const afterSwr = await db.getCacheEntry<{ data: { score: number } }>("jikan:/anime/52991/full");
  assert.equal(afterSwr?.payload.data.score, 9.5);

  // Runtime Postgres error degrades gracefully to local fallback
  pool.setFailure(new Error("connection reset"));
  await db.setCacheEntry("fallback:key", { ok: true }, 60_000);
  assert.equal(db.getMode(), "local-fallback");
  assert.equal(db.getHealth().degraded, true);
  await db.flush();

  const fallbackRead = await db.getCacheEntry("fallback:key");
  assert.deepEqual(fallbackRead?.payload, { ok: true });

  // Clearing outage restores Postgres mode on next query
  pool.setFailure(null);
  const recovered = await db.getCacheEntry<{ data: { score: number } }>("jikan:/anime/52991/full");
  assert.equal(db.getMode(), "postgres");
  assert.equal(db.getHealth().degraded, false);
  assert.equal(recovered?.payload.data.score, 9.5);
});

test("db adapter local-fallback mode persists metadata_cache and synced_catalog across instances", async (t) => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "media-ledger-local-"));
  t.after(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  const db1 = createDbAdapter({ databaseUrl: "", localDir: tmpDir });
  assert.equal(db1.getMode(), "local-fallback");

  const cache1 = createMetadataCache({ db: db1 });
  await cache1.getOrLoad("k:one", async () => ({ score: 8.8 }), 60_000);
  await db1.flush();
  await db1.writeCatalog({
    version: 1,
    lastSyncAt: "2026-12-25T10:00:00.000Z",
    lastSyncStats: null,
    items: [{ id: "tmdb-movie-1", title: "Dune", mediaType: "movie" }]
  });

  const db2 = createDbAdapter({ databaseUrl: "", localDir: tmpDir });
  const cache2 = createMetadataCache({ db: db2 });
  const value = await cache2.getOrLoad("k:one", async () => {
    throw new Error("Should read from persisted local cache");
  }, 60_000);
  assert.deepEqual(value, { score: 8.8 });

  const catalog = await db2.readCatalog();
  assert.equal(catalog.items[0].title, "Dune");
});

test("resolveExternalMetadata falls back to AniList GraphQL for anime and manga when Jikan returns 429", async (t) => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "media-ledger-al-"));
  t.after(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  const db = createDbAdapter({ databaseUrl: "", localDir: tmpDir });
  const cache = createMetadataCache({ db });
  const limiter = createJikanLimiter({ minIntervalMs: 0, sleep: async () => {} });

  const mockFetch: FetchLike = async (url) => {
    const urlStr = String(url);
    if (urlStr.includes("api.jikan.moe")) {
      return new Response(JSON.stringify({ message: "Too Many Requests" }), { status: 429 });
    }
    if (urlStr.includes("graphql.anilist.co")) {
      return new Response(JSON.stringify({
        data: {
          Page: {
            media: [
              {
                id: 154587,
                idMal: 52991,
                type: "ANIME",
                isAdult: false,
                title: { english: "Frieren: Beyond Journey's End", romaji: "Sousou no Frieren" },
                description: "<p>After defeating the Demon King, Frieren begins a new journey.</p>",
                averageScore: 91,
                seasonYear: 2023,
                genres: ["Adventure", "Fantasy"],
                episodes: 28,
                duration: 24,
                status: "FINISHED",
                studios: { nodes: [{ name: "Madhouse" }] },
                coverImage: { extraLarge: "https://s4.anilist.co/file/frieren.jpg" },
                bannerImage: "https://s4.anilist.co/file/frieren-banner.jpg",
                trailer: { site: "youtube", id: "Iwr1aLEDpe4" },
                siteUrl: "https://anilist.co/anime/154587"
              }
            ]
          }
        }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({}), { status: 404 });
  };

  const animeRes = await resolveExternalMetadata(
    { mediaType: "anime", title: "Frieren: Beyond Journey's End", year: "2023" },
    { fetchImpl: mockFetch, cache, limiter }
  );
  assert.ok(animeRes.providersUsed.includes("anilist"));
  assert.equal(animeRes.item.rating, 9.1);
  assert.equal(animeRes.item.ratingSource, "AL");
  assert.equal(animeRes.item.mal_id, "52991");
  assert.ok(animeRes.item.overview?.includes("Demon King"));
  assert.equal(animeRes.item.trailer?.youtubeId, "Iwr1aLEDpe4");

  const mangaFetch: FetchLike = async (url) => {
    const urlStr = String(url);
    if (urlStr.includes("api.jikan.moe")) {
      return new Response(JSON.stringify({ message: "Too Many Requests" }), { status: 429 });
    }
    if (urlStr.includes("graphql.anilist.co")) {
      return new Response(JSON.stringify({
        data: {
          Page: {
            media: [
              {
                id: 118586,
                idMal: 126287,
                type: "MANGA",
                isAdult: false,
                title: { english: "Frieren: Beyond Journey's End", romaji: "Sousou no Frieren" },
                description: "<p>A poignant fantasy manga about memory and time.</p>",
                averageScore: 91,
                startDate: { year: 2020 },
                genres: ["Adventure", "Drama", "Fantasy"],
                chapters: 130,
                volumes: 13,
                status: "RELEASING",
                staff: { edges: [{ node: { name: { full: "Kanehito Yamada" } } }] },
                coverImage: { extraLarge: "https://s4.anilist.co/file/frieren-manga.jpg" },
                trailer: null,
                siteUrl: "https://anilist.co/manga/118586"
              }
            ]
          }
        }
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({}), { status: 404 });
  };

  const mangaRes = await resolveExternalMetadata(
    { mediaType: "manga", title: "Frieren: Beyond Journey's End", year: "2020" },
    { fetchImpl: mangaFetch, cache, limiter }
  );
  assert.ok(mangaRes.providersUsed.includes("anilist-manga"));
  assert.equal(mangaRes.item.rating, 9.1);
  assert.equal(mangaRes.item.ratingSource, "AL");
  assert.equal(mangaRes.item.mal_id, "126287");
  assert.ok(mangaRes.item.overview?.includes("memory and time"));
});
