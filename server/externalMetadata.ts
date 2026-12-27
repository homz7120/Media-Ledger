import {
  cleanSynopsisText,
  isPlaceholderOverview,
  normalizeYouTubeTrailer
} from "../src/mediaDetails.ts";
import { extractAnilistId, extractExternalIds } from "../src/externalIds.ts";
import {
  computeSeasonCountFromAniListRelations,
  countReleasedTmdbSeasons
} from "../src/seasonAwareness.ts";
import { defaultDb, type DbAdapter } from "./db.ts";
import type { AniListMediaNode, FetchLike, MediaEntry, TmdbDetailsLike, YouTubeTrailer } from "../src/types.ts";

const DEFAULT_UA = "MediaLedger/3.1 (https://github.com/homz7120/Media-Ledger)";

type AnyObj = Record<string, unknown>;

interface HttpError extends Error {
  status?: number;
}

interface CacheSlot {
  value: unknown;
  hasValue: boolean;
  expires: number;
  promise: Promise<unknown>;
}

export interface MetadataCache {
  getOrLoad: <T>(
    key: string,
    loader: () => Promise<T>,
    ttlMs?: number,
    options?: { preferFresh?: boolean }
  ) => Promise<T>;
  waitForRevalidations: () => Promise<void>;
  clear: () => void;
  size: () => number;
}

export type RateLimiter = <T>(task: () => Promise<T>) => Promise<T>;

export type TmdbRequestFn = (
  pathname: string,
  query?: Record<string, string | number | boolean | undefined>
) => Promise<AnyObj>;

export function createMetadataCache({
  maxEntries = 500,
  defaultTtlMs = 15 * 60 * 1000,
  swrWindowMs = 60 * 60 * 1000,
  db = null
}: {
  maxEntries?: number;
  defaultTtlMs?: number;
  swrWindowMs?: number;
  db?: Pick<DbAdapter, "getCacheEntry" | "setCacheEntry"> | null;
} = {}): MetadataCache {
  const store = new Map<string, CacheSlot>();
  const revalidating = new Map<string, Promise<void>>();

  function setL1(key: string, entry: CacheSlot): void {
    if (store.size >= maxEntries && !store.has(key)) {
      const oldestKey = store.keys().next().value;
      if (oldestKey !== undefined) store.delete(oldestKey);
    }
    store.set(key, entry);
  }

  function startBackgroundRevalidate<T>(
    key: string,
    loader: () => Promise<T>,
    ttlMs: number,
    staleCandidate: { payload: T; expiresAt: number }
  ): void {
    if (revalidating.has(key)) return;
    const bgPromise = Promise.resolve()
      .then(loader)
      .then(async (freshValue) => {
        setL1(key, {
          value: freshValue,
          hasValue: true,
          expires: Date.now() + ttlMs,
          promise: Promise.resolve(freshValue)
        });
        if (db && typeof db.setCacheEntry === "function") {
          await db.setCacheEntry(key, freshValue, ttlMs).catch(() => {});
        }
      })
      .catch(() => {
        if (staleCandidate) {
          setL1(key, {
            value: staleCandidate.payload,
            hasValue: true,
            expires: staleCandidate.expiresAt,
            promise: Promise.resolve(staleCandidate.payload)
          });
        }
      })
      .finally(() => {
        revalidating.delete(key);
      });
    revalidating.set(key, bgPromise);
  }

  return {
    async getOrLoad<T>(
      key: string,
      loader: () => Promise<T>,
      ttlMs = defaultTtlMs,
      { preferFresh = false }: { preferFresh?: boolean } = {}
    ): Promise<T> {
      const now = Date.now();
      const existing = store.get(key);

      // Fresh L1 hit (or matching in-flight load).
      if (existing) {
        if (existing.expires > now && !preferFresh) {
          return (existing.hasValue ? existing.value : existing.promise) as Promise<T> | T;
        }
        if (!existing.hasValue && existing.promise) {
          return existing.promise as Promise<T>;
        }
      }

      // L2 persistent DB lookup when L1 doesn't hold a fresh value.
      let dbEntry: { payload: T; expiresAt: number } | null = null;
      let dbExpiresMs = 0;
      if (db && typeof db.getCacheEntry === "function" && (!existing || !existing.hasValue)) {
        try {
          const loaded = await db.getCacheEntry<T>(key);
          if (loaded) {
            dbExpiresMs =
              typeof loaded.expiresAt === "number"
                ? loaded.expiresAt
                : Date.parse(String(loaded.expiresAt)) || 0;
            dbEntry = { payload: loaded.payload, expiresAt: dbExpiresMs };
            if (dbExpiresMs > now && !preferFresh) {
              setL1(key, {
                value: loaded.payload,
                hasValue: true,
                expires: dbExpiresMs,
                promise: Promise.resolve(loaded.payload)
              });
              return loaded.payload;
            }
          }
        } catch {
          dbEntry = null;
        }
      }

      const staleCandidate = existing?.hasValue
        ? { payload: existing.value as T, expiresAt: existing.expires }
        : dbEntry
          ? { payload: dbEntry.payload, expiresAt: dbExpiresMs }
          : null;

      // Soft-stale window: serve stale immediately and revalidate asynchronously.
      if (staleCandidate && !preferFresh && now - staleCandidate.expiresAt < swrWindowMs) {
        startBackgroundRevalidate(key, loader, ttlMs, staleCandidate);
        return staleCandidate.payload;
      }

      // Cold miss, hard-stale, or explicit preferFresh sync: fetch live and fall back to stale on error.
      const loadPromise = Promise.resolve().then(loader);
      setL1(key, { value: undefined, hasValue: false, expires: 0, promise: loadPromise });

      try {
        const value = await loadPromise;
        setL1(key, {
          value,
          hasValue: true,
          expires: Date.now() + ttlMs,
          promise: Promise.resolve(value)
        });
        if (db && typeof db.setCacheEntry === "function") {
          await db.setCacheEntry(key, value, ttlMs).catch(() => {});
        }
        return value;
      } catch (err) {
        if (staleCandidate) {
          setL1(key, {
            value: staleCandidate.payload,
            hasValue: true,
            expires: staleCandidate.expiresAt,
            promise: Promise.resolve(staleCandidate.payload)
          });
          return staleCandidate.payload;
        }
        store.delete(key);
        throw err;
      }
    },
    async waitForRevalidations(): Promise<void> {
      if (!revalidating.size) return;
      await Promise.allSettled([...revalidating.values()]);
    },
    clear(): void {
      store.clear();
    },
    size(): number {
      return store.size;
    }
  };
}

export function createJikanLimiter({
  minIntervalMs = 360,
  sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
}: {
  minIntervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
} = {}): RateLimiter {
  let lastStart = 0;
  let queue: Promise<unknown> = Promise.resolve();

  return function schedule<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(async () => {
      const now = Date.now();
      const elapsed = lastStart ? now - lastStart : minIntervalMs;
      const waitMs = Math.max(0, minIntervalMs - elapsed);
      if (waitMs > 0) await sleep(waitMs);
      lastStart = Date.now();
      return task();
    });
    queue = run.catch(() => {});
    return run;
  };
}

export function createComicVineLimiter({
  minIntervalMs = 1000,
  sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
}: {
  minIntervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
} = {}): RateLimiter {
  return createJikanLimiter({ minIntervalMs, sleep });
}

export const defaultMetadataCache: MetadataCache = createMetadataCache({ db: defaultDb });
export const defaultJikanLimiter: RateLimiter = createJikanLimiter();
export const defaultComicVineLimiter: RateLimiter = createComicVineLimiter();

function makeError(message: string, status = 502): HttpError {
  const err: HttpError = new Error(message);
  err.status = status;
  return err;
}

const asObj = (val: unknown): AnyObj =>
  val && typeof val === "object" ? (val as AnyObj) : {};

async function fetchJson(
  url: string,
  {
    fetchImpl = globalThis.fetch,
    headers = {},
    timeoutMs = 10000
  }: { fetchImpl?: FetchLike; headers?: Record<string, string>; timeoutMs?: number } = {}
): Promise<AnyObj> {
  const res = await fetchImpl(url, {
    headers: { Accept: "application/json", "User-Agent": DEFAULT_UA, ...headers },
    signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined
  });
  if (!res.ok) {
    throw makeError(`Provider HTTP ${res.status}`, res.status);
  }
  return (await res.json()) as AnyObj;
}

export async function jikanFetch(
  pathname: string,
  {
    fetchImpl = globalThis.fetch,
    cache = defaultMetadataCache,
    limiter = defaultJikanLimiter,
    ttlMs = 15 * 60 * 1000,
    retryDelayMs = 1100,
    preferFresh = false,
    sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  }: {
    fetchImpl?: FetchLike;
    cache?: MetadataCache;
    limiter?: RateLimiter;
    ttlMs?: number;
    retryDelayMs?: number;
    preferFresh?: boolean;
    sleep?: (ms: number) => Promise<void>;
  } = {}
): Promise<AnyObj> {
  const normalizedPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const cacheKey = `jikan:${normalizedPath}`;
  return cache.getOrLoad(
    cacheKey,
    () =>
      limiter(async () => {
        const url = `https://api.jikan.moe/v4${normalizedPath}`;
        const doRequest = () =>
          fetchImpl(url, {
            headers: { Accept: "application/json", "User-Agent": DEFAULT_UA },
            signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined
          });
        let res = await doRequest();
        if (res.status === 429) {
          await sleep(Math.max(retryDelayMs, 1100));
          res = await doRequest();
        }
        if (!res.ok) {
          throw makeError(`Jikan HTTP ${res.status}`, res.status);
        }
        return (await res.json()) as AnyObj;
      }),
    ttlMs,
    { preferFresh }
  );
}

function mapJikanStatus(raw: unknown = ""): string {
  const v = String(raw || "").toLowerCase();
  if (/hiatus/.test(v)) return "hiatus";
  if (/cancel|discontinu/.test(v)) return "cancelled";
  if (/finished|complete/.test(v)) return "finished";
  if (/publishing|airing|ongoing/.test(v)) return "ongoing";
  return "unknown";
}

export function normalizeJikanAnime(rawAnime: unknown): MediaEntry | null {
  if (!rawAnime || typeof rawAnime !== "object") return null;
  const anime = rawAnime as AnyObj;
  const rawScore = Number(anime.score);
  const score = Number.isFinite(rawScore) && rawScore > 0 ? Number(rawScore.toFixed(1)) : null;
  const title = String(anime.title_english || anime.title || "Untitled anime");
  const images = asObj(anime.images);
  const image =
    String(asObj(images.webp).large_image_url || asObj(images.jpg).large_image_url || asObj(images.jpg).image_url || "") ||
    null;
  const trailerObj = asObj(anime.trailer);
  const trailer = normalizeYouTubeTrailer({
    youtubeId: trailerObj.youtube_id as string | null | undefined,
    embedUrl: trailerObj.embed_url as string | null | undefined,
    watchUrl: trailerObj.url as string | null | undefined,
    title: `${title} Official Trailer`
  });
  const studios = (Array.isArray(anime.studios) ? anime.studios : [])
    .map((s) => String(asObj(s).name || ""))
    .filter(Boolean);
  const aired = asObj(anime.aired);
  const malId = String(anime.mal_id || "");
  return {
    id: `jikan-${malId}`,
    sourceId: malId,
    mal_id: malId,
    provider: "jikan",
    mediaType: "anime",
    title,
    originalTitle: String(anime.title_japanese || anime.title || ""),
    year: String(anime.year || asObj(asObj(aired.prop).from).year || ""),
    date: typeof aired.from === "string" ? aired.from : null,
    overview: cleanSynopsisText(anime.synopsis || ""),
    background: cleanSynopsisText(anime.background || ""),
    poster: image,
    backdrop: (asObj(trailerObj.images).maximum_image_url as string | undefined) || null,
    rating: score,
    malScore: score,
    ratingSource: score ? "MAL" : "",
    voteCount: Number(anime.scored_by || 0),
    genres: (Array.isArray(anime.genres) ? anime.genres : []).map((g) => String(asObj(g).name || "")).filter(Boolean),
    themes: (Array.isArray(anime.themes) ? anime.themes : []).map((t) => String(asObj(t).name || "")).filter(Boolean),
    studios,
    url: String(anime.url || `https://myanimelist.net/anime/${malId}`),
    malUrl: String(anime.url || `https://myanimelist.net/anime/${malId}`),
    status: String(anime.status || ""),
    runtime: String(anime.duration || ""),
    season: anime.season as number | undefined,
    source: String(anime.source || ""),
    seasons: null,
    episodes: (anime.episodes as number | null | undefined) ?? null,
    network: studios.join(", ") || "",
    trailer
  };
}

export function normalizeJikanManga(rawManga: unknown): MediaEntry | null {
  if (!rawManga || typeof rawManga !== "object") return null;
  const manga = rawManga as AnyObj;
  const rawScore = Number(manga.score);
  const score = Number.isFinite(rawScore) && rawScore > 0 ? Number(rawScore.toFixed(1)) : null;
  const title = String(manga.title_english || manga.title || "Untitled manga");
  const images = asObj(manga.images);
  const image =
    String(asObj(images.webp).large_image_url || asObj(images.jpg).large_image_url || asObj(images.jpg).image_url || "") ||
    null;
  const trailerObj = asObj(manga.trailer);
  const trailer = normalizeYouTubeTrailer({
    youtubeId: trailerObj.youtube_id as string | null | undefined,
    embedUrl: trailerObj.embed_url as string | null | undefined,
    watchUrl: trailerObj.url as string | null | undefined,
    title: `${title} Trailer`
  });
  const authors = (Array.isArray(manga.authors) ? manga.authors : [])
    .map((a) => String(asObj(a).name || ""))
    .filter(Boolean);
  const published = asObj(manga.published);
  const malId = String(manga.mal_id || "");
  return {
    id: `jikan-manga:${malId}`,
    sourceId: malId,
    mal_id: malId,
    provider: "jikan-manga",
    source: "jikan-manga",
    mediaType: "manga",
    title,
    originalTitle: String(manga.title_japanese || manga.title || ""),
    year: String(asObj(asObj(published.prop).from).year || ""),
    date: typeof published.from === "string" ? published.from : null,
    overview: cleanSynopsisText(manga.synopsis || ""),
    background: cleanSynopsisText(manga.background || ""),
    poster: image,
    backdrop: image,
    rating: score,
    malScore: score,
    ratingSource: score ? "MAL" : "",
    voteCount: Number(manga.scored_by || 0),
    genres: (Array.isArray(manga.genres) ? manga.genres : []).map((g) => String(asObj(g).name || "")).filter(Boolean),
    themes: (Array.isArray(manga.themes) ? manga.themes : []).map((t) => String(asObj(t).name || "")).filter(Boolean),
    authors,
    status: mapJikanStatus(manga.status),
    episodes: Number(manga.chapters || 0) || null,
    volumes: Number(manga.volumes || 0) || null,
    url: String(manga.url || `https://myanimelist.net/manga/${malId}`),
    malUrl: String(manga.url || `https://myanimelist.net/manga/${malId}`),
    network: authors.join(", "),
    trailer
  };
}

function normMatchText(s: unknown = ""): string {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\u0600-\u06ff\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function pickBestTitleMatch<T extends object>(
  candidates: T[] = [],
  { title = "", originalTitle = "", year = "" }: { title?: string; originalTitle?: string; year?: string | number } = {}
): T | null {
  if (!Array.isArray(candidates) || !candidates.length) return null;
  const queries = [normMatchText(title), normMatchText(originalTitle)].filter(Boolean);
  if (!queries.length) return candidates[0] || null;
  const targetYear = parseInt(String(year || "").slice(0, 4), 10);

  let best: T | null = null;
  let bestScore = -1;

  for (const candObj of candidates) {
    const cand = asObj(candObj);
    const candTitles = [
      cand.title,
      cand.title_english,
      cand.title_japanese,
      cand.originalTitle,
      cand.name
    ]
      .map(normMatchText)
      .filter(Boolean);
    let score = 0;
    for (const q of queries) {
      const qTokens = q.split(" ").filter((t) => t.length >= 2);
      for (const ct of candTitles) {
        if (ct === q) score = Math.max(score, 100);
        else if (ct.startsWith(q) || q.startsWith(ct) || ct.includes(q) || q.includes(ct)) {
          score = Math.max(score, 80);
        } else if (qTokens.length) {
          const cTokens = new Set(ct.split(" ").filter((t) => t.length >= 2));
          const overlap = qTokens.filter((t) => cTokens.has(t)).length;
          if (overlap > 0) {
            const ratio = overlap / Math.max(qTokens.length, 1);
            score = Math.max(score, Math.round(ratio * 65));
          }
        }
      }
    }

    const airedYear = asObj(asObj(asObj(cand.aired).prop).from).year;
    const pubYear = asObj(asObj(asObj(cand.published).prop).from).year;
    const candYear = parseInt(
      String(cand.year || cand.release_date || cand.first_air_date || cand.start_year || airedYear || pubYear || "").slice(0, 4),
      10
    );
    if (score >= 45 && Number.isFinite(targetYear) && Number.isFinite(candYear) && Math.abs(targetYear - candYear) <= 1) {
      score += 10;
    }

    if (score > bestScore) {
      bestScore = score;
      best = candObj;
    }
  }

  return bestScore >= 45 ? best : null;
}

export function pickBestTMDBTrailer(videos: unknown[] = []): YouTubeTrailer | null {
  if (!Array.isArray(videos) || !videos.length) return null;
  const yt = videos
    .map(asObj)
    .filter((v) => String(v.site || "").toLowerCase() === "youtube" && Boolean(v.key));
  if (!yt.length) return null;

  const rank = (v: AnyObj): number => {
    const t = String(v.type || "").toLowerCase();
    const official = Boolean(v.official);
    if (t === "trailer" && official) return 4;
    if (t === "trailer") return 3;
    if (t === "teaser" && official) return 2;
    if (t === "teaser") return 1;
    return 0;
  };

  const sorted = [...yt].sort((a, b) => rank(b) - rank(a));
  const best = sorted[0];
  return normalizeYouTubeTrailer({
    youtubeId: String(best.key || ""),
    title: String(best.name || "Official Trailer")
  });
}

export interface OmdbMetadataResult {
  imdbId: string;
  imdb_id: string;
  imdbRating: number | null;
  imdbVotes: number;
  fullPlot: string;
  poster: string;
}

export async function fetchOMDbMetadata({
  imdbId = "",
  title = "",
  year = "",
  mediaType = "movie",
  apiKey = "",
  fetchImpl = globalThis.fetch,
  cache = defaultMetadataCache
}: {
  imdbId?: string;
  title?: string;
  year?: string | number;
  mediaType?: string;
  apiKey?: string;
  fetchImpl?: FetchLike;
  cache?: MetadataCache;
} = {}): Promise<OmdbMetadataResult | null> {
  const key = String(apiKey || "").trim();
  if (!key || (!imdbId && !title)) return null;
  const cleanImdb = /^tt\d{6,10}$/.test(String(imdbId || "").trim()) ? String(imdbId).trim() : "";
  const cacheKey = `omdb:${cleanImdb || `${mediaType}:${normMatchText(title)}:${year || ""}`}`;

  return cache.getOrLoad(
    cacheKey,
    async () => {
      const request = async (useYear: boolean) => {
        const url = new URL("https://www.omdbapi.com/");
        url.searchParams.set("apikey", key);
        url.searchParams.set("plot", "full");
        if (cleanImdb) {
          url.searchParams.set("i", cleanImdb);
        } else {
          url.searchParams.set("t", String(title).trim());
          url.searchParams.set("type", mediaType === "movie" ? "movie" : "series");
          if (useYear && /^\d{4}$/.test(String(year || "").slice(0, 4))) {
            url.searchParams.set("y", String(year).slice(0, 4));
          }
        }
        return fetchJson(url.href, { fetchImpl });
      };

      let data = await request(true);
      if ((!data || data.Response === "False") && !cleanImdb && year) {
        data = await request(false);
      }
      if (!data || data.Response === "False") return null;

      const rawRating = Number(data.imdbRating);
      const imdbRating = Number.isFinite(rawRating) && rawRating > 0 ? Number(rawRating.toFixed(1)) : null;
      const plot = data.Plot && data.Plot !== "N/A" ? cleanSynopsisText(data.Plot) : "";
      const votesNum = parseInt(String(data.imdbVotes || "").replace(/,/g, ""), 10);

      const resolvedImdb = data.imdbID && data.imdbID !== "N/A" ? String(data.imdbID) : cleanImdb;
      return {
        imdbId: resolvedImdb,
        imdb_id: resolvedImdb,
        imdbRating,
        imdbVotes: Number.isFinite(votesNum) && votesNum > 0 ? votesNum : 0,
        fullPlot: plot,
        poster: data.Poster && data.Poster !== "N/A" ? String(data.Poster) : ""
      };
    },
    6 * 60 * 60 * 1000
  );
}

export function normalizeComicVineVolume(rawV: unknown): MediaEntry | null {
  if (!rawV || typeof rawV !== "object") return null;
  const v = rawV as AnyObj;
  const deck = cleanSynopsisText(v.deck || "");
  const description = cleanSynopsisText(v.description || "");
  const image = asObj(v.image);
  const poster = String(image.medium_url || image.small_url || image.original_url || "");
  const backdrop = String(image.super_url || image.screen_large_url || image.original_url || poster || "");
  const issues = Number(v.count_of_issues || 0) || null;
  const idStr = String(v.id || "");
  return {
    id: `comicvine:${idStr}`,
    sourceId: idStr,
    comicvine_id: idStr,
    provider: "comicvine",
    source: "comicvine",
    mediaType: "comic",
    title: String(v.name || "Untitled comic"),
    originalTitle: String(v.name || ""),
    year: v.start_year ? String(v.start_year) : "",
    deck,
    description,
    overview: deck || description || "",
    poster,
    backdrop,
    rating: null,
    ratingSource: "",
    genres: ["Comics"],
    status: "unknown",
    episodes: issues,
    network: String(asObj(v.publisher).name || ""),
    url: String(v.site_detail_url || ""),
    trailer: null
  };
}

export async function searchComicVineVolumes(
  query = "",
  {
    apiKey = "",
    limit = 16,
    fetchImpl = globalThis.fetch,
    cache = defaultMetadataCache,
    limiter = defaultComicVineLimiter
  }: {
    apiKey?: string;
    limit?: number;
    fetchImpl?: FetchLike;
    cache?: MetadataCache;
    limiter?: RateLimiter;
  } = {}
): Promise<MediaEntry[]> {
  const key = String(apiKey || "").trim();
  if (!key) return [];
  const q = String(query || "").trim();
  const cacheKey = `comicvine:search:${normMatchText(q)}:${limit}`;
  return cache.getOrLoad(
    cacheKey,
    () =>
      limiter(async () => {
        const url = new URL("https://comicvine.gamespot.com/api/volumes/");
        url.searchParams.set("api_key", key);
        url.searchParams.set("format", "json");
        url.searchParams.set("limit", String(limit));
        url.searchParams.set(
          "field_list",
          "id,name,start_year,deck,description,image,publisher,count_of_issues,site_detail_url"
        );
        if (q) {
          url.searchParams.set("filter", `name:${q}`);
        } else {
          url.searchParams.set("sort", "count_of_issues:desc");
        }
        const data = await fetchJson(url.href, { fetchImpl });
        if (!data || data.status_code !== 1 || !Array.isArray(data.results)) return [];
        return data.results
          .map(normalizeComicVineVolume)
          .filter((x): x is MediaEntry => x !== null);
      }),
    30 * 60 * 1000
  );
}

export async function fetchComicVineVolumeById(
  volumeId: string | number,
  {
    apiKey = "",
    fetchImpl = globalThis.fetch,
    cache = defaultMetadataCache,
    limiter = defaultComicVineLimiter
  }: {
    apiKey?: string;
    fetchImpl?: FetchLike;
    cache?: MetadataCache;
    limiter?: RateLimiter;
  } = {}
): Promise<MediaEntry | null> {
  const key = String(apiKey || "").trim();
  const id = String(volumeId || "").trim();
  if (!key || !/^\d+$/.test(id)) return null;
  const cacheKey = `comicvine:vol:${id}`;
  return cache.getOrLoad(
    cacheKey,
    () =>
      limiter(async () => {
        const url = new URL(`https://comicvine.gamespot.com/api/volume/4050-${id}/`);
        url.searchParams.set("api_key", key);
        url.searchParams.set("format", "json");
        url.searchParams.set(
          "field_list",
          "id,name,start_year,deck,description,image,publisher,count_of_issues,site_detail_url"
        );
        const data = await fetchJson(url.href, { fetchImpl });
        if (!data || data.status_code !== 1 || !data.results) return null;
        return normalizeComicVineVolume(data.results);
      }),
    30 * 60 * 1000
  );
}

export async function fetchOpenLibraryWorkDescription(
  rawId: unknown,
  { fetchImpl = globalThis.fetch, cache = defaultMetadataCache }: { fetchImpl?: FetchLike; cache?: MetadataCache } = {}
): Promise<string> {
  const match = String(rawId || "").match(/OL\d+W/i);
  if (!match) return "";
  const workId = match[0].toUpperCase();
  const cacheKey = `openlib:work:${workId}`;
  return cache.getOrLoad(
    cacheKey,
    async () => {
      const data = await fetchJson(`https://openlibrary.org/works/${workId}.json`, { fetchImpl });
      const desc = typeof data?.description === "string" ? data.description : asObj(data?.description).value || "";
      return cleanSynopsisText(desc);
    },
    60 * 60 * 1000
  );
}

const ANILIST_MEDIA_FIELDS = `
  id
  idMal
  type
  format
  isAdult
  siteUrl
  title { romaji english native }
  coverImage { extraLarge large }
  bannerImage
  averageScore
  episodes
  chapters
  volumes
  duration
  seasonYear
  startDate { year }
  status
  genres
  description(asHtml: false)
  trailer { id site thumbnail }
  studios(isMain: true) { nodes { name } }
  staff(perPage: 4, sort: RELEVANCE) { edges { node { name { full } } } }
  relations {
    edges {
      relationType(version: 2)
      node {
        id
        idMal
        type
        format
        status
        episodes
        seasonYear
        startDate { year }
        title { english romaji native }
      }
    }
  }
`;

export function normalizeAniListMedia(rawM: unknown, fallbackType = "anime"): MediaEntry | null {
  if (!rawM || typeof rawM !== "object") return null;
  const m = rawM as AnyObj;
  if (m.isAdult) return null;
  const genres = Array.isArray(m.genres) ? m.genres.filter(Boolean).map(String) : [];
  if (genres.some((g) => /^(hentai|ecchi|erotica)$/i.test(String(g)))) return null;
  const isManga = m.type === "MANGA" || fallbackType === "manga";
  const score = Number(m.averageScore) > 0 ? Number((Number(m.averageScore) / 10).toFixed(1)) : null;
  const malId = Number(m.idMal) > 0 ? String(m.idMal) : null;
  const titleObj = asObj(m.title);
  const title = String(titleObj.english || titleObj.romaji || titleObj.native || (isManga ? "Untitled manga" : "Untitled anime"));
  const trailerObj = asObj(m.trailer);
  const trailer =
    trailerObj.site && String(trailerObj.site).toLowerCase() === "youtube" && trailerObj.id
      ? normalizeYouTubeTrailer({
          youtubeId: String(trailerObj.id),
          title: `${title} Official Trailer`
        })
      : null;
  const studioNodes = asObj(m.studios).nodes;
  const studios = (Array.isArray(studioNodes) ? studioNodes : [])
    .map((s) => String(asObj(s).name || ""))
    .filter(Boolean);
  const staffEdges = asObj(m.staff).edges;
  const authors = (Array.isArray(staffEdges) ? staffEdges : [])
    .map((e) => String(asObj(asObj(asObj(e).node).name).full || ""))
    .filter(Boolean);
  const statusMap: Record<string, string> = {
    RELEASING: "ongoing",
    FINISHED: "finished",
    HIATUS: "hiatus",
    CANCELLED: "cancelled"
  };
  const seasonInfo = !isManga
    ? computeSeasonCountFromAniListRelations(m as AniListMediaNode)
    : { totalReleasedSeasons: 0 };
  const cover = asObj(m.coverImage);
  const idStr = String(m.id || "");

  return {
    id: isManga ? `anilist-manga:${idStr}` : `anilist:${idStr}`,
    anilist_id: idStr,
    sourceId: idStr,
    ...(malId ? { mal_id: malId } : {}),
    provider: isManga ? "anilist-manga" : "anilist",
    source: isManga ? "anilist-manga" : "anilist",
    mediaType: isManga ? "manga" : "anime",
    title,
    originalTitle: String(titleObj.native || titleObj.romaji || ""),
    year: String(m.seasonYear || asObj(m.startDate).year || ""),
    overview: cleanSynopsisText(m.description || ""),
    poster: String(cover.extraLarge || cover.large || ""),
    backdrop: String(m.bannerImage || cover.extraLarge || ""),
    rating: score,
    anilistRating: score,
    ratingSource: score ? "AL" : "",
    genres,
    studios,
    authors,
    episodes: Number(isManga ? m.chapters : m.episodes) || null,
    volumes: isManga ? Number(m.volumes || 0) || null : null,
    ...(seasonInfo.totalReleasedSeasons > 0
      ? {
          seasons: seasonInfo.totalReleasedSeasons,
          totalReleasedSeasons: seasonInfo.totalReleasedSeasons,
          seasonSource: "anilist"
        }
      : {}),
    runtime: !isManga && m.duration ? `${String(m.duration)} min` : "",
    status: statusMap[String(m.status || "")] || "unknown",
    network: (isManga ? authors : studios).join(", "),
    url: String(m.siteUrl || (isManga ? `https://anilist.co/manga/${idStr}` : `https://anilist.co/anime/${idStr}`)),
    ...(malId ? { malUrl: `https://myanimelist.net/${isManga ? "manga" : "anime"}/${malId}` } : {}),
    trailer
  };
}

async function anilistGraphQL(
  query: string,
  variables: AnyObj,
  { fetchImpl = globalThis.fetch }: { fetchImpl?: FetchLike } = {}
): Promise<AnyObj | null> {
  const res = await fetchImpl("https://graphql.anilist.co", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": DEFAULT_UA
    },
    body: JSON.stringify({ query, variables }),
    signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined
  });
  if (!res.ok) {
    throw makeError(`AniList HTTP ${res.status}`, res.status);
  }
  const payload = (await res.json()) as { errors?: Array<{ message?: string }>; data?: AnyObj };
  if (payload?.errors?.length && !payload?.data) {
    throw makeError(payload.errors[0]?.message || "AniList GraphQL error", 502);
  }
  return payload?.data || null;
}

export async function fetchAniListFallback({
  mediaType = "anime",
  malId = "",
  anilistId = "",
  title = "",
  originalTitle = "",
  year = "",
  fetchImpl = globalThis.fetch,
  cache = defaultMetadataCache,
  preferFresh = false
}: {
  mediaType?: string;
  malId?: string | null;
  anilistId?: string | null;
  title?: string;
  originalTitle?: string;
  year?: string | number;
  fetchImpl?: FetchLike;
  cache?: MetadataCache;
  preferFresh?: boolean;
} = {}): Promise<MediaEntry | null> {
  const isManga = mediaType === "manga";
  const gqlType = isManga ? "MANGA" : "ANIME";
  const cleanAlId = /^\d+$/.test(String(anilistId || "").trim()) ? String(anilistId).trim() : "";
  const cleanMalId = /^\d+$/.test(String(malId || "").trim()) ? String(malId).trim() : "";
  const searchTitle = String(title || originalTitle || "").trim();
  if (!cleanAlId && !cleanMalId && !searchTitle) return null;

  const cacheKey = `anilist:fb:${gqlType}:${cleanAlId || cleanMalId || normMatchText(searchTitle)}:${year || ""}`;
  return cache.getOrLoad(
    cacheKey,
    async () => {
      let media: unknown = null;
      if (cleanAlId) {
        const data = await anilistGraphQL(
          `query ($id: Int, $type: MediaType) { Media(id: $id, type: $type, isAdult: false) { ${ANILIST_MEDIA_FIELDS} } }`,
          { id: Number(cleanAlId), type: gqlType },
          { fetchImpl }
        );
        media = data?.Media || null;
      } else if (cleanMalId) {
        const data = await anilistGraphQL(
          `query ($idMal: Int, $type: MediaType) { Media(idMal: $idMal, type: $type, isAdult: false) { ${ANILIST_MEDIA_FIELDS} } }`,
          { idMal: Number(cleanMalId), type: gqlType },
          { fetchImpl }
        );
        media = data?.Media || null;
      } else {
        const data = await anilistGraphQL(
          `query ($search: String, $type: MediaType) {
            Page(page: 1, perPage: 6) {
              media(search: $search, type: $type, isAdult: false, sort: POPULARITY_DESC) {
                ${ANILIST_MEDIA_FIELDS}
              }
            }
          }`,
          { search: searchTitle, type: gqlType },
          { fetchImpl }
        );
        const pageMedia = asObj(data?.Page).media;
        const list = Array.isArray(pageMedia) ? pageMedia : [];
        const normalizedCandidates = list
          .map((m) => normalizeAniListMedia(m, mediaType))
          .filter((x): x is MediaEntry => x !== null);
        return pickBestTitleMatch(normalizedCandidates, { title, originalTitle, year });
      }
      return normalizeAniListMedia(media, mediaType);
    },
    20 * 60 * 1000,
    { preferFresh }
  );
}

export async function searchAniListCatalog(
  query: string,
  {
    mediaType = "anime",
    limit = 10,
    fetchImpl = globalThis.fetch,
    cache = defaultMetadataCache
  }: { mediaType?: string; limit?: number; fetchImpl?: FetchLike; cache?: MetadataCache } = {}
): Promise<MediaEntry[]> {
  const q = String(query || "").trim();
  if (!q) return [];
  const gqlType = mediaType === "manga" ? "MANGA" : "ANIME";
  const cacheKey = `anilist:search:${gqlType}:${normMatchText(q)}:${limit}`;
  return cache.getOrLoad(
    cacheKey,
    async () => {
      const data = await anilistGraphQL(
        `query ($search: String, $type: MediaType, $perPage: Int) {
          Page(page: 1, perPage: $perPage) {
            media(search: $search, type: $type, isAdult: false, genre_not_in: ["Hentai", "Ecchi", "Erotica"], sort: POPULARITY_DESC) {
              ${ANILIST_MEDIA_FIELDS}
            }
          }
        }`,
        { search: q, type: gqlType, perPage: limit },
        { fetchImpl }
      );
      const pageMedia = asObj(data?.Page).media;
      return (Array.isArray(pageMedia) ? pageMedia : [])
        .map((m) => normalizeAniListMedia(m, mediaType))
        .filter((x): x is MediaEntry => x !== null);
    },
    15 * 60 * 1000
  );
}

export async function fetchAniListPopular({
  mediaType = "anime",
  limit = 12,
  fetchImpl = globalThis.fetch,
  cache = defaultMetadataCache
}: { mediaType?: string; limit?: number; fetchImpl?: FetchLike; cache?: MetadataCache } = {}): Promise<MediaEntry[]> {
  const gqlType = mediaType === "manga" ? "MANGA" : "ANIME";
  const cacheKey = `anilist:popular:${gqlType}:${limit}`;
  return cache.getOrLoad(
    cacheKey,
    async () => {
      const data = await anilistGraphQL(
        `query ($type: MediaType, $perPage: Int) {
          Page(page: 1, perPage: $perPage) {
            media(type: $type, isAdult: false, genre_not_in: ["Hentai", "Ecchi", "Erotica"], sort: TRENDING_DESC) {
              ${ANILIST_MEDIA_FIELDS}
            }
          }
        }`,
        { type: gqlType, perPage: limit },
        { fetchImpl }
      );
      const pageMedia = asObj(data?.Page).media;
      return (Array.isArray(pageMedia) ? pageMedia : [])
        .map((m) => normalizeAniListMedia(m, mediaType))
        .filter((x): x is MediaEntry => x !== null);
    },
    20 * 60 * 1000
  );
}

export interface ResolveMetadataInput {
  id?: string;
  mediaType?: string;
  title?: string;
  originalTitle?: string;
  year?: string | number;
  provider?: string;
  sourceId?: string | number;
  mal_id?: string | null;
  anilist_id?: string | null;
  tmdb_id?: string | null;
  imdb_id?: string | null;
  imdbId?: string | null;
  comicvine_id?: string | null;
  lang?: string;
}

export interface ExternalMetadataOptions {
  tmdbRequest?: TmdbRequestFn | null;
  hasTMDB?: boolean;
  omdbApiKey?: string;
  comicVineApiKey?: string;
  fetchImpl?: FetchLike;
  cache?: MetadataCache;
  limiter?: RateLimiter;
  comicVineLimiter?: RateLimiter;
  preferFresh?: boolean;
}

export interface ResolvedMetadataResult {
  item: Partial<MediaEntry> & { tagline?: string };
  providersUsed: string[];
}

export async function resolveExternalMetadata(
  {
    id = "",
    mediaType = "tv",
    title = "",
    originalTitle = "",
    year = "",
    provider = "",
    sourceId = "",
    mal_id: inputMalId = "",
    anilist_id: inputAnilistId = "",
    tmdb_id: inputTmdbId = "",
    imdb_id: inputImdbId = "",
    imdbId: inputImdbIdAlt = "",
    comicvine_id: inputComicVineId = "",
    lang = "en"
  }: ResolveMetadataInput = {},
  {
    tmdbRequest = null,
    hasTMDB = false,
    omdbApiKey = "",
    comicVineApiKey = "",
    fetchImpl = globalThis.fetch,
    cache = defaultMetadataCache,
    limiter = defaultJikanLimiter,
    comicVineLimiter = defaultComicVineLimiter,
    preferFresh = false
  }: ExternalMetadataOptions = {}
): Promise<ResolvedMetadataResult> {
  const providersUsed: string[] = [];
  const enriched: Partial<MediaEntry> & { tagline?: string } = {};
  const idStr = String(id || "");
  const anilistId = extractAnilistId({ id, provider, sourceId, anilist_id: inputAnilistId }) || "";
  const knownIds = extractExternalIds({
    id,
    provider,
    sourceId,
    mediaType,
    mal_id: inputMalId,
    tmdb_id: inputTmdbId,
    imdb_id: inputImdbId || inputImdbIdAlt,
    comicvine_id: inputComicVineId
  });

  if (mediaType === "anime") {
    let animeNorm: MediaEntry | null = null;
    try {
      let animeData: AnyObj | null = null;
      if (knownIds.mal_id) {
        const res = await jikanFetch(`/anime/${knownIds.mal_id}/full`, { fetchImpl, cache, limiter, preferFresh });
        animeData = (res?.data as AnyObj | null) || null;
      } else {
        const firstQuery = String(originalTitle || title || "").trim();
        if (firstQuery) {
          let res = await jikanFetch(`/anime?q=${encodeURIComponent(firstQuery)}&limit=6&sfw=true`, {
            fetchImpl,
            cache,
            limiter,
            preferFresh
          });
          let list = Array.isArray(res?.data) ? (res.data as AnyObj[]) : [];
          if (!list.length && originalTitle && title && originalTitle !== title) {
            res = await jikanFetch(`/anime?q=${encodeURIComponent(title)}&limit=6&sfw=true`, {
              fetchImpl,
              cache,
              limiter,
              preferFresh
            });
            list = Array.isArray(res?.data) ? (res.data as AnyObj[]) : [];
          }
          animeData = pickBestTitleMatch(list, { title, originalTitle, year });
        }
      }
      if (animeData) {
        animeNorm = normalizeJikanAnime(animeData);
        if (animeNorm) providersUsed.push("jikan");
      }
    } catch {
      animeNorm = null;
    }

    if (!animeNorm) {
      try {
        const alFallback = await fetchAniListFallback({
          mediaType: "anime",
          malId: knownIds.mal_id,
          anilistId,
          title,
          originalTitle,
          year,
          fetchImpl,
          cache,
          preferFresh
        });
        if (alFallback) {
          animeNorm = alFallback;
          providersUsed.push("anilist");
        }
      } catch {
        // leave empty if AniList also unavailable
      }
    }

    if (animeNorm) {
      Object.assign(enriched, {
        ...(animeNorm.mal_id ? { mal_id: animeNorm.mal_id } : {}),
        rating: animeNorm.rating,
        ...(animeNorm.malScore ? { malScore: animeNorm.malScore } : {}),
        ...(animeNorm.anilistRating ? { anilistRating: animeNorm.anilistRating } : {}),
        ratingSource: animeNorm.ratingSource,
        ...(animeNorm.voteCount ? { voteCount: animeNorm.voteCount } : {}),
        overview: animeNorm.overview,
        ...(animeNorm.background ? { background: animeNorm.background } : {}),
        trailer: animeNorm.trailer,
        ...(animeNorm.malUrl ? { malUrl: animeNorm.malUrl } : {}),
        url: animeNorm.url,
        genres: animeNorm.genres,
        ...(animeNorm.themes ? { themes: animeNorm.themes } : {}),
        studios: animeNorm.studios,
        episodes: animeNorm.episodes,
        runtime: animeNorm.runtime,
        ...(animeNorm.season ? { season: animeNorm.season } : {}),
        ...(animeNorm.source ? { source: animeNorm.source } : {}),
        status: animeNorm.status,
        network: animeNorm.network,
        poster: animeNorm.poster,
        backdrop: animeNorm.backdrop,
        ...(animeNorm.anilist_id ? { anilist_id: animeNorm.anilist_id } : {})
      });
    }
    if (anilistId && !enriched.anilist_id) {
      enriched.anilist_id = anilistId;
    }

    // Season-aware completion: TMDB is primary source of truth; AniList SEQUEL relations are fallback.
    if (hasTMDB && typeof tmdbRequest === "function") {
      try {
        let tmdbTvId = knownIds.tmdb_id || "";
        const lookupImdbId = knownIds.imdb_id || "";
        if (!tmdbTvId && lookupImdbId) {
          const found = await cache.getOrLoad(
            `tmdb:find:${lookupImdbId}`,
            () => tmdbRequest(`/find/${lookupImdbId}`, { external_source: "imdb_id" }),
            30 * 60 * 1000
          );
          const tvResults = Array.isArray(found?.tv_results) ? found.tv_results : [];
          const firstTv = asObj(tvResults[0]);
          if (firstTv.id) tmdbTvId = String(firstTv.id);
        }
        const searchTitle = String(title || animeNorm?.title || "").trim();
        if (!tmdbTvId && searchTitle) {
          const searchRes = await cache.getOrLoad(
            `tmdb:anime-seasons:search:${normMatchText(searchTitle)}:${year || ""}`,
            () =>
              tmdbRequest("/search/tv", {
                query: searchTitle,
                include_adult: false,
                language: "en-US",
                ...(year && /^\d{4}$/.test(String(year).slice(0, 4))
                  ? { first_air_date_year: String(year).slice(0, 4) }
                  : {})
              }),
            30 * 60 * 1000
          );
          const match = pickBestTitleMatch(
            (Array.isArray(searchRes?.results) ? searchRes.results : []) as AnyObj[],
            {
              title: searchTitle,
              originalTitle: originalTitle || animeNorm?.originalTitle || "",
              year
            }
          );
          if (match?.id) tmdbTvId = String(match.id);
        }
        if (tmdbTvId) {
          const tmdbTv = await cache.getOrLoad(
            `tmdb:anime-seasons:tv:${tmdbTvId}`,
            () => tmdbRequest(`/tv/${tmdbTvId}`, { language: "en-US" }),
            30 * 60 * 1000
          );
          const { totalReleasedSeasons } = countReleasedTmdbSeasons(tmdbTv as TmdbDetailsLike);
          if (totalReleasedSeasons > 0) {
            enriched.tmdb_id = String(tmdbTvId);
            enriched.totalReleasedSeasons = totalReleasedSeasons;
            enriched.seasons = totalReleasedSeasons;
            enriched.seasonSource = "tmdb";
          }
          const extImdb = asObj(tmdbTv?.external_ids).imdb_id;
          if (extImdb && !enriched.imdb_id) {
            enriched.imdb_id = String(extImdb).toLowerCase();
            enriched.imdbId = enriched.imdb_id;
          }
        }
      } catch {
        // fall through to AniList SEQUEL fallback
      }
    }

    if (!enriched.totalReleasedSeasons) {
      if (Number(animeNorm?.totalReleasedSeasons || 0) > 0) {
        enriched.totalReleasedSeasons = Number(animeNorm?.totalReleasedSeasons);
        enriched.seasons = Number(animeNorm?.totalReleasedSeasons);
        enriched.seasonSource = "anilist";
      } else {
        try {
          const alSeasons = await fetchAniListFallback({
            mediaType: "anime",
            malId: enriched.mal_id || knownIds.mal_id,
            anilistId: enriched.anilist_id || anilistId,
            title,
            originalTitle,
            year,
            fetchImpl,
            cache,
            preferFresh
          });
          if (alSeasons?.anilist_id && !enriched.anilist_id) {
            enriched.anilist_id = alSeasons.anilist_id;
          }
          if (Number(alSeasons?.totalReleasedSeasons || 0) > 0) {
            enriched.totalReleasedSeasons = Number(alSeasons?.totalReleasedSeasons);
            enriched.seasons = Number(alSeasons?.totalReleasedSeasons);
            enriched.seasonSource = "anilist";
          }
        } catch {
          // leave season count unset if AniList unavailable
        }
      }
    }

    return { item: enriched, providersUsed };
  }

  if (mediaType === "manga") {
    let mangaNorm: MediaEntry | null = null;
    try {
      let mangaData: AnyObj | null = null;
      if (knownIds.mal_id) {
        const res = await jikanFetch(`/manga/${knownIds.mal_id}/full`, { fetchImpl, cache, limiter, preferFresh });
        mangaData = (res?.data as AnyObj | null) || null;
      } else {
        const q = String(title || originalTitle || "").trim();
        if (q) {
          const res = await jikanFetch(`/manga?q=${encodeURIComponent(q)}&limit=6&sfw=true`, {
            fetchImpl,
            cache,
            limiter,
            preferFresh
          });
          mangaData = pickBestTitleMatch(
            (Array.isArray(res?.data) ? res.data : []) as AnyObj[],
            { title, originalTitle, year }
          );
        }
      }
      if (mangaData) {
        mangaNorm = normalizeJikanManga(mangaData);
        if (mangaNorm) providersUsed.push("jikan-manga");
      }
    } catch {
      mangaNorm = null;
    }

    if (!mangaNorm) {
      try {
        const alFallback = await fetchAniListFallback({
          mediaType: "manga",
          malId: knownIds.mal_id,
          anilistId,
          title,
          originalTitle,
          year,
          fetchImpl,
          cache,
          preferFresh
        });
        if (alFallback) {
          mangaNorm = alFallback;
          providersUsed.push("anilist-manga");
        }
      } catch {
        // leave empty if AniList also unavailable
      }
    }

    if (mangaNorm) {
      Object.assign(enriched, {
        ...(mangaNorm.mal_id ? { mal_id: mangaNorm.mal_id } : {}),
        rating: mangaNorm.rating,
        ...(mangaNorm.malScore ? { malScore: mangaNorm.malScore } : {}),
        ...(mangaNorm.anilistRating ? { anilistRating: mangaNorm.anilistRating } : {}),
        ratingSource: mangaNorm.ratingSource,
        ...(mangaNorm.voteCount ? { voteCount: mangaNorm.voteCount } : {}),
        overview: mangaNorm.overview,
        ...(mangaNorm.background ? { background: mangaNorm.background } : {}),
        trailer: mangaNorm.trailer,
        authors: mangaNorm.authors,
        ...(mangaNorm.malUrl ? { malUrl: mangaNorm.malUrl } : {}),
        url: mangaNorm.url,
        episodes: mangaNorm.episodes,
        volumes: mangaNorm.volumes,
        status: mangaNorm.status,
        genres: mangaNorm.genres,
        ...(mangaNorm.themes ? { themes: mangaNorm.themes } : {}),
        network: mangaNorm.network,
        poster: mangaNorm.poster
      });
    }
    return { item: enriched, providersUsed };
  }

  if (mediaType === "movie" || mediaType === "tv") {
    const tmdbType = mediaType === "movie" ? "movie" : "tv";
    let tmdbId = knownIds.tmdb_id || "";
    let imdbId = knownIds.imdb_id || "";
    let tmdbDetails: AnyObj | null = null;
    let tvmazeRating: number | null = null;

    if (hasTMDB && typeof tmdbRequest === "function") {
      try {
        if (!tmdbId && imdbId) {
          const found = await cache.getOrLoad(
            `tmdb:find:${imdbId}`,
            () => tmdbRequest(`/find/${imdbId}`, { external_source: "imdb_id" }),
            30 * 60 * 1000
          );
          const arr = (tmdbType === "movie" ? found?.movie_results : found?.tv_results) as AnyObj[] | undefined;
          if (arr?.[0]?.id) tmdbId = String(arr[0].id);
        }
        if (!tmdbId && title) {
          const searchRes = await cache.getOrLoad(
            `tmdb:search:${tmdbType}:${normMatchText(title)}:${year || ""}`,
            () =>
              tmdbRequest(`/search/${tmdbType}`, {
                query: title,
                include_adult: false,
                language: "en-US",
                ...(year && /^\d{4}$/.test(String(year).slice(0, 4))
                  ? { [tmdbType === "movie" ? "year" : "first_air_date_year"]: String(year).slice(0, 4) }
                  : {})
              }),
            30 * 60 * 1000
          );
          const match = pickBestTitleMatch(
            (Array.isArray(searchRes?.results) ? searchRes.results : []) as AnyObj[],
            { title, originalTitle, year }
          );
          if (match?.id) tmdbId = String(match.id);
        }
        if (tmdbId) {
          tmdbDetails = await cache.getOrLoad(
            `tmdb:detail:${tmdbType}:${tmdbId}`,
            () =>
              tmdbRequest(`/${tmdbType}/${tmdbId}`, {
                language: "en-US",
                append_to_response: "videos,external_ids,translations"
              }),
            30 * 60 * 1000
          );
        }
      } catch {
        tmdbDetails = null;
      }
    }

    if (tmdbDetails) {
      providersUsed.push("tmdb");
      const rawVote = Number(tmdbDetails.vote_average);
      const tmdbRating = Number.isFinite(rawVote) && rawVote > 0 ? Number(rawVote.toFixed(1)) : null;
      const transList = asObj(tmdbDetails.translations).translations;
      const arEntry = Array.isArray(transList)
        ? transList.find((tr) => asObj(tr).iso_639_1 === "ar")
        : undefined;
      const arOverview =
        lang === "ar"
          ? cleanSynopsisText(asObj(asObj(arEntry).data).overview || "")
          : "";
      const enOverview = cleanSynopsisText(tmdbDetails.overview || "");
      const chosenOverview = arOverview || enOverview;
      const extImdb = asObj(tmdbDetails.external_ids).imdb_id;
      if (extImdb) imdbId = String(extImdb);
      else if (tmdbDetails.imdb_id) imdbId = String(tmdbDetails.imdb_id);

      const videos = asObj(tmdbDetails.videos).results;
      const epRunTime = Array.isArray(tmdbDetails.episode_run_time) ? tmdbDetails.episode_run_time[0] : undefined;
      const releaseYear = String(tmdbDetails.release_date || tmdbDetails.first_air_date || "").slice(0, 4);
      const origLang = tmdbDetails.original_language
        ? String(tmdbDetails.original_language).trim().toLowerCase()
        : "";

      Object.assign(enriched, {
        tmdb_id: String(tmdbId),
        tmdbRating,
        rating: tmdbRating,
        ratingSource: tmdbRating ? "TMDB" : "",
        voteCount: Number(tmdbDetails.vote_count || 0),
        overview: chosenOverview,
        shortIntro: chosenOverview,
        tagline: String(tmdbDetails.tagline || ""),
        trailer: pickBestTMDBTrailer(Array.isArray(videos) ? videos : []),
        imdbId,
        ...(imdbId ? { imdb_id: String(imdbId).toLowerCase() } : {}),
        ...(releaseYear && /^\d{4}$/.test(releaseYear) ? { year: releaseYear } : {}),
        ...(origLang ? { originalLanguage: origLang } : {}),
        ...(tmdbDetails.adult === true ? { isAdult: true } : {}),
        poster: tmdbDetails.poster_path ? `https://image.tmdb.org/t/p/w500${String(tmdbDetails.poster_path)}` : undefined,
        backdrop: tmdbDetails.backdrop_path ? `https://image.tmdb.org/t/p/w1280${String(tmdbDetails.backdrop_path)}` : undefined,
        genres: Array.isArray(tmdbDetails.genres)
          ? tmdbDetails.genres.map((g) => String(asObj(g).name || "")).filter(Boolean)
          : undefined,
        runtime: (tmdbDetails.runtime as number | string | undefined) || (epRunTime as number | undefined) || undefined,
        ...(() => {
          if (mediaType !== "tv") return { seasons: (tmdbDetails.number_of_seasons as number | undefined) || undefined };
          const { totalReleasedSeasons } = countReleasedTmdbSeasons(tmdbDetails as TmdbDetailsLike);
          return {
            seasons: totalReleasedSeasons || (tmdbDetails.number_of_seasons as number | undefined) || undefined,
            ...(totalReleasedSeasons > 0
              ? { totalReleasedSeasons, seasonSource: "tmdb" }
              : {})
          };
        })(),
        episodes: (tmdbDetails.number_of_episodes as number | undefined) || undefined,
        network: Array.isArray(tmdbDetails.networks)
          ? tmdbDetails.networks.map((n) => String(asObj(n).name || "")).join(", ") || undefined
          : undefined,
        url: `https://www.themoviedb.org/${tmdbType}/${tmdbId}`,
        status: (tmdbDetails.status as string | undefined) || undefined
      });
    }

    if (mediaType === "tv" && !tmdbDetails) {
      try {
        const show = await cache.getOrLoad(
          provider === "tvmaze" && /^\d+$/.test(String(sourceId))
            ? `tvmaze:show:${sourceId}`
            : `tvmaze:search:${normMatchText(title)}`,
          () =>
            provider === "tvmaze" && /^\d+$/.test(String(sourceId))
              ? fetchJson(`https://api.tvmaze.com/shows/${sourceId}`, { fetchImpl })
              : title
                ? fetchJson(`https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(title)}`, { fetchImpl })
                : Promise.resolve(null),
          30 * 60 * 1000
        );
        if (show) {
          providersUsed.push("tvmaze");
          const rawTvScore = Number(asObj(show.rating).average);
          tvmazeRating = Number.isFinite(rawTvScore) && rawTvScore > 0 ? Number(rawTvScore.toFixed(1)) : null;
          const externalsImdb = asObj(show.externals).imdb;
          if (!imdbId && externalsImdb) imdbId = String(externalsImdb);
          if (imdbId) {
            enriched.imdbId = imdbId;
            enriched.imdb_id = String(imdbId).toLowerCase();
          }
          const summary = cleanSynopsisText(show.summary || "");
          if (summary) enriched.overview = summary;
          if (tvmazeRating) {
            enriched.rating = tvmazeRating;
            enriched.ratingSource = "TVmaze";
          }
          const img = asObj(show.image);
          if (img.original || img.medium) {
            enriched.poster = String(img.original || img.medium);
          }
          if (Array.isArray(show.genres) && show.genres.length) enriched.genres = show.genres.map(String);
          const netName = asObj(show.network).name || asObj(show.webChannel).name;
          if (netName) {
            enriched.network = String(netName);
          }
          if (typeof show.url === "string") enriched.url = show.url;
        }
      } catch {
        // ignore TVmaze error
      }
    }

    if (omdbApiKey) {
      try {
        const omdb = await fetchOMDbMetadata({
          imdbId,
          title,
          year,
          mediaType,
          apiKey: omdbApiKey,
          fetchImpl,
          cache
        });
        if (omdb) {
          providersUsed.push("omdb");
          if (omdb.imdbId) {
            enriched.imdbId = omdb.imdbId;
            enriched.imdb_id = String(omdb.imdbId).toLowerCase();
          }
          if (omdb.imdbRating) {
            enriched.imdbRating = omdb.imdbRating;
            enriched.rating = omdb.imdbRating;
            enriched.ratingSource = "IMDb";
          }
          if (omdb.imdbVotes) enriched.voteCount = omdb.imdbVotes;
          if (omdb.fullPlot) {
            enriched.fullPlot = omdb.fullPlot;
            if (!enriched.overview) enriched.overview = omdb.fullPlot;
          }
          if (!enriched.poster && omdb.poster) enriched.poster = omdb.poster;
        }
      } catch {
        // ignore OMDb error
      }
    }

    return { item: enriched, providersUsed };
  }

  if (mediaType === "comic") {
    let foundComicVine: MediaEntry | null = null;

    if (comicVineApiKey) {
      try {
        if (knownIds.comicvine_id) {
          foundComicVine = await fetchComicVineVolumeById(knownIds.comicvine_id, {
            apiKey: comicVineApiKey,
            fetchImpl,
            cache,
            limiter: comicVineLimiter
          });
        } else if (title) {
          const results = await searchComicVineVolumes(title, {
            apiKey: comicVineApiKey,
            limit: 8,
            fetchImpl,
            cache,
            limiter: comicVineLimiter
          });
          foundComicVine = pickBestTitleMatch(results, { title, originalTitle, year });
        }
      } catch {
        foundComicVine = null;
      }
    }

    if (foundComicVine) {
      providersUsed.push("comicvine");
      Object.assign(enriched, {
        comicvine_id: foundComicVine.comicvine_id,
        deck: foundComicVine.deck,
        description: foundComicVine.description,
        overview: foundComicVine.deck || foundComicVine.description || "",
        poster: foundComicVine.poster || undefined,
        backdrop: foundComicVine.backdrop || undefined,
        network: foundComicVine.network || undefined,
        episodes: foundComicVine.episodes || undefined,
        url: foundComicVine.url || undefined,
        rating: null,
        ratingSource: "",
        trailer: null
      });
    } else if (/OL\d+W/i.test(idStr)) {
      try {
        const desc = await fetchOpenLibraryWorkDescription(idStr, { fetchImpl, cache });
        if (desc && !isPlaceholderOverview(desc)) {
          providersUsed.push("openlibrary");
          enriched.overview = desc;
          enriched.description = desc;
        }
      } catch {
        // ignore Open Library work fetch error
      }
      if (!("rating" in enriched)) {
        enriched.rating = null;
        enriched.ratingSource = "";
      }
      enriched.trailer = null;
    } else {
      enriched.rating = null;
      enriched.ratingSource = "";
      enriched.trailer = null;
    }

    return { item: enriched, providersUsed };
  }

  return { item: enriched, providersUsed };
}
