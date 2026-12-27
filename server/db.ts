import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import pg, { type PoolConfig, type QueryResult } from "pg";
import type { MediaEntry } from "../src/types.ts";

const { Pool } = pg;

const CATALOG_ROW_ID = "auto-catalog-v1";
const DEFAULT_LOCAL_MAX_CACHE = 1500;
const LOCAL_FLUSH_DELAY_MS = 150;

export type DbMode = "postgres" | "local-fallback";

export interface DbHealth {
  mode: DbMode;
  postgresConfigured: boolean;
  degraded: boolean;
}

export interface CacheRecord<T = unknown> {
  key: string;
  payload: T;
  updatedAt: number;
  expiresAt: number;
}

export interface SyncedCatalog {
  version: number;
  lastSyncAt: string | null;
  lastSyncStats: Record<string, unknown> | null;
  items: MediaEntry[];
}

export interface PoolLike {
  query: (text: string, values?: unknown[]) => Promise<Pick<QueryResult, "rows">>;
  end?: () => Promise<void>;
  on?: (event: "error", listener: (err: Error) => void) => unknown;
}

export interface DbAdapterOptions {
  databaseUrl?: string;
  pool?: PoolLike | null;
  localDir?: string | (() => string);
  maxLocalCacheEntries?: number;
}

export interface DbAdapter {
  getMode: () => DbMode;
  getHealth: () => DbHealth;
  getCacheEntry: <T = unknown>(key: string) => Promise<CacheRecord<T> | null>;
  setCacheEntry: (key: string, payload: unknown, ttlMs?: number) => Promise<boolean>;
  readCatalog: () => Promise<SyncedCatalog>;
  writeCatalog: (catalog: Partial<SyncedCatalog>) => Promise<SyncedCatalog>;
  flush: () => Promise<void>;
  close: () => Promise<void>;
}

function isErrnoException(err: unknown): err is NodeJS.ErrnoException {
  return typeof err === "object" && err !== null && "code" in err;
}

export function buildPgPoolConfig(connectionString: string): PoolConfig {
  const urlStr = String(connectionString || "").trim();
  let useSsl = false;
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    const isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";
    const sslMode = String(parsed.searchParams.get("sslmode") || process.env.PGSSLMODE || "").toLowerCase();
    if (sslMode === "disable") {
      useSsl = false;
    } else if (sslMode === "require" || sslMode === "verify-ca" || sslMode === "verify-full" || !isLocal) {
      useSsl = true;
    }
  } catch {
    useSsl = !/localhost|127\.0\.0\.1/i.test(urlStr) && process.env.PGSSLMODE !== "disable";
  }

  return {
    connectionString: urlStr,
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 8000
  };
}

function emptyCatalog(): SyncedCatalog {
  return { version: 1, lastSyncAt: null, lastSyncStats: null, items: [] };
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${crypto.randomUUID()}`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf-8");
  await fs.rename(tmp, filePath);
}

export function createDbAdapter({
  databaseUrl = undefined,
  pool: injectedPool = null,
  localDir = () => path.join(process.cwd(), "data"),
  maxLocalCacheEntries = DEFAULT_LOCAL_MAX_CACHE
}: DbAdapterOptions = {}): DbAdapter {
  const hasExplicitUrl = databaseUrl !== undefined;
  const resolveUrl = () => (hasExplicitUrl ? String(databaseUrl || "").trim() : String(process.env.DATABASE_URL || "").trim());
  const resolveDir = () => (typeof localDir === "function" ? localDir() : String(localDir));
  const getCacheFilePath = () => path.join(resolveDir(), "metadata-cache.json");
  const getCatalogFilePath = () => path.join(resolveDir(), "auto-catalog.json");

  let activePool: PoolLike | null = injectedPool;
  let schemaPromise: Promise<void> | null = null;
  let degraded = false;
  let warnedDegraded = false;

  // Local fallback cache state (hydrated lazily per resolved directory).
  let hydratedCacheDir: string | null = null;
  let localCacheMap = new Map<string, { payload: unknown; updatedAt: number; expiresAt: number }>();
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let flushPromise: Promise<void> | null = null;

  const isPostgresConfigured = () => Boolean(injectedPool || activePool || resolveUrl());

  function markDegraded(err: unknown): void {
    degraded = true;
    if (!warnedDegraded) {
      warnedDegraded = true;
      const msg = err instanceof Error ? err.message : "connection error";
      console.warn("[Media Ledger DB] PostgreSQL unavailable, using local fallback:", msg);
    }
  }

  function getPool(): PoolLike | null {
    if (activePool) return activePool;
    const url = resolveUrl();
    if (!url) return null;
    const pool = new Pool(buildPgPoolConfig(url));
    pool.on("error", (err) => {
      markDegraded(err);
    });
    activePool = pool;
    return activePool;
  }

  async function ensureSchema(pool: PoolLike): Promise<void> {
    if (!schemaPromise) {
      schemaPromise = (async () => {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS metadata_cache (
            key TEXT PRIMARY KEY,
            payload JSONB NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            expires_at TIMESTAMPTZ NOT NULL
          );
        `);
        await pool.query(`
          CREATE INDEX IF NOT EXISTS idx_metadata_cache_expires_at ON metadata_cache (expires_at);
        `);
        await pool.query(`
          CREATE TABLE IF NOT EXISTS synced_catalog (
            id TEXT PRIMARY KEY,
            payload JSONB NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
        `);
      })().catch((err) => {
        schemaPromise = null;
        throw err;
      });
    }
    return schemaPromise;
  }

  async function hydrateLocalCache(): Promise<void> {
    const dir = resolveDir();
    if (hydratedCacheDir === dir) return;
    localCacheMap = new Map();
    hydratedCacheDir = dir;
    try {
      const raw = await fs.readFile(getCacheFilePath(), "utf-8");
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === "object") {
        const entries: Array<Record<string, unknown>> = Array.isArray(parsed.entries)
          ? (parsed.entries as Array<Record<string, unknown>>)
          : Object.entries(parsed).map(([k, v]) => ({
              key: k,
              ...(v && typeof v === "object" ? (v as Record<string, unknown>) : {})
            }));
        for (const entry of entries) {
          if (!entry?.key || typeof entry.key !== "string") continue;
          const expiresAt = Number(entry.expiresAt);
          const updatedAt = Number(entry.updatedAt) || Date.now();
          if (Number.isFinite(expiresAt) && "payload" in entry) {
            localCacheMap.set(entry.key, {
              payload: entry.payload,
              updatedAt,
              expiresAt
            });
          }
        }
      }
    } catch (err) {
      if (!isErrnoException(err) || err.code !== "ENOENT") {
        // Corrupted local cache file should not break API requests.
        localCacheMap = new Map();
      }
    }
  }

  function trimLocalCache(): void {
    if (localCacheMap.size <= maxLocalCacheEntries) return;
    const sorted = [...localCacheMap.entries()].sort((a, b) => (a[1].updatedAt || 0) - (b[1].updatedAt || 0));
    const toRemove = sorted.length - maxLocalCacheEntries;
    for (let i = 0; i < toRemove; i++) {
      localCacheMap.delete(sorted[i][0]);
    }
  }

  async function flush(): Promise<void> {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (flushPromise) return flushPromise;
    if (hydratedCacheDir === null) return;
    const targetPath = getCacheFilePath();
    trimLocalCache();
    const entries = [...localCacheMap.entries()].map(([key, val]) => ({
      key,
      payload: val.payload,
      updatedAt: val.updatedAt,
      expiresAt: val.expiresAt
    }));
    flushPromise = atomicWriteJson(targetPath, { version: 1, entries })
      .catch(() => {})
      .finally(() => {
        flushPromise = null;
      });
    return flushPromise;
  }

  function scheduleFlush(): void {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      void flush();
    }, LOCAL_FLUSH_DELAY_MS);
    flushTimer.unref?.();
  }

  function getMode(): DbMode {
    return isPostgresConfigured() && !degraded ? "postgres" : "local-fallback";
  }

  function getHealth(): DbHealth {
    const postgresConfigured = isPostgresConfigured();
    return {
      mode: postgresConfigured && !degraded ? "postgres" : "local-fallback",
      postgresConfigured,
      degraded: Boolean(degraded)
    };
  }

  async function getCacheEntry<T = unknown>(key: string): Promise<CacheRecord<T> | null> {
    const cleanKey = String(key || "").trim();
    if (!cleanKey) return null;

    if (isPostgresConfigured()) {
      const pool = getPool();
      if (pool) {
        try {
          await ensureSchema(pool);
          const result = await pool.query(
            "SELECT key, payload, updated_at, expires_at FROM metadata_cache WHERE key = $1 LIMIT 1",
            [cleanKey]
          );
          degraded = false;
          const row = result?.rows?.[0] as Record<string, unknown> | undefined;
          if (!row) return null;
          const payload = (typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload) as T;
          const updatedAt = row.updated_at instanceof Date ? row.updated_at.getTime() : Date.parse(String(row.updated_at)) || Date.now();
          const expiresAt = row.expires_at instanceof Date ? row.expires_at.getTime() : Date.parse(String(row.expires_at)) || 0;
          // Return even if expired so stale-while-revalidate and stale-on-error can serve it.
          return { key: String(row.key), payload, updatedAt, expiresAt };
        } catch (err) {
          markDegraded(err);
        }
      }
    }

    await hydrateLocalCache();
    const entry = localCacheMap.get(cleanKey);
    if (!entry) return null;
    return { key: cleanKey, payload: entry.payload as T, updatedAt: entry.updatedAt, expiresAt: entry.expiresAt };
  }

  async function setCacheEntry(key: string, payload: unknown, ttlMs = 15 * 60 * 1000): Promise<boolean> {
    const cleanKey = String(key || "").trim();
    if (!cleanKey || payload === undefined) return false;
    const nowMs = Date.now();
    const expiresMs = nowMs + Math.max(1000, Number(ttlMs) || 60_000);

    if (isPostgresConfigured()) {
      const pool = getPool();
      if (pool) {
        try {
          await ensureSchema(pool);
          await pool.query(
            `INSERT INTO metadata_cache (key, payload, updated_at, expires_at)
             VALUES ($1, $2::jsonb, $3, $4)
             ON CONFLICT (key) DO UPDATE SET
               payload = EXCLUDED.payload,
               updated_at = EXCLUDED.updated_at,
               expires_at = EXCLUDED.expires_at`,
            [cleanKey, JSON.stringify(payload), new Date(nowMs).toISOString(), new Date(expiresMs).toISOString()]
          );
          degraded = false;
          return true;
        } catch (err) {
          markDegraded(err);
        }
      }
    }

    await hydrateLocalCache();
    localCacheMap.set(cleanKey, { payload, updatedAt: nowMs, expiresAt: expiresMs });
    trimLocalCache();
    scheduleFlush();
    return true;
  }

  async function readCatalog(): Promise<SyncedCatalog> {
    if (isPostgresConfigured()) {
      const pool = getPool();
      if (pool) {
        try {
          await ensureSchema(pool);
          const result = await pool.query(
            "SELECT payload, updated_at FROM synced_catalog WHERE id = $1 LIMIT 1",
            [CATALOG_ROW_ID]
          );
          degraded = false;
          const row = result?.rows?.[0] as Record<string, unknown> | undefined;
          if (!row?.payload) return emptyCatalog();
          const parsed = (typeof row.payload === "string" ? JSON.parse(row.payload) : row.payload) as Record<string, unknown>;
          if (!parsed || typeof parsed !== "object") return emptyCatalog();
          return {
            version: 1,
            lastSyncAt: typeof parsed.lastSyncAt === "string" ? parsed.lastSyncAt : null,
            lastSyncStats:
              parsed.lastSyncStats && typeof parsed.lastSyncStats === "object"
                ? (parsed.lastSyncStats as Record<string, unknown>)
                : null,
            items: Array.isArray(parsed.items) ? (parsed.items as MediaEntry[]) : []
          };
        } catch (err) {
          markDegraded(err);
        }
      }
    }

    try {
      const raw = await fs.readFile(getCatalogFilePath(), "utf-8");
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object") return emptyCatalog();
      return {
        version: 1,
        lastSyncAt: typeof parsed.lastSyncAt === "string" ? parsed.lastSyncAt : null,
        lastSyncStats:
          parsed.lastSyncStats && typeof parsed.lastSyncStats === "object"
            ? (parsed.lastSyncStats as Record<string, unknown>)
            : null,
        items: Array.isArray(parsed.items) ? (parsed.items as MediaEntry[]) : []
      };
    } catch (err) {
      if (isErrnoException(err) && err.code === "ENOENT") return emptyCatalog();
      throw err;
    }
  }

  async function writeCatalog(catalog: Partial<SyncedCatalog>): Promise<SyncedCatalog> {
    const normalized: SyncedCatalog = {
      version: 1,
      lastSyncAt: catalog?.lastSyncAt || new Date().toISOString(),
      lastSyncStats: catalog?.lastSyncStats || null,
      items: Array.isArray(catalog?.items) ? catalog.items : []
    };

    if (isPostgresConfigured()) {
      const pool = getPool();
      if (pool) {
        try {
          await ensureSchema(pool);
          await pool.query(
            `INSERT INTO synced_catalog (id, payload, updated_at)
             VALUES ($1, $2::jsonb, NOW())
             ON CONFLICT (id) DO UPDATE SET
               payload = EXCLUDED.payload,
               updated_at = EXCLUDED.updated_at`,
            [CATALOG_ROW_ID, JSON.stringify(normalized)]
          );
          degraded = false;
          return normalized;
        } catch (err) {
          markDegraded(err);
        }
      }
    }

    await atomicWriteJson(getCatalogFilePath(), normalized);
    return normalized;
  }

  async function close(): Promise<void> {
    await flush();
    if (activePool && activePool !== injectedPool && typeof activePool.end === "function") {
      await activePool.end().catch(() => {});
      activePool = null;
    }
    schemaPromise = null;
  }

  return {
    getMode,
    getHealth,
    getCacheEntry,
    setCacheEntry,
    readCatalog,
    writeCatalog,
    flush,
    close
  };
}

export const defaultDb: DbAdapter = createDbAdapter();
