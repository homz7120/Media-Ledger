import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { isLocallyBlockedAdult } from "./contentFilter.js";
import { defaultDb } from "./db.js";
import {
  defaultComicVineLimiter,
  defaultJikanLimiter,
  defaultMetadataCache,
  fetchAniListPopular,
  jikanFetch,
  normalizeJikanAnime,
  normalizeJikanManga,
  resolveExternalMetadata,
  searchComicVineVolumes
} from "./externalMetadata.js";
import {
  dedupeByExternalIds,
  extractExternalIds,
  findDuplicateEntry,
  mergeMediaRecord,
  withExternalIds
} from "../src/externalIds.js";

const DEFAULT_CATALOG_PATH = () => path.join(process.cwd(), "data", "auto-catalog.json");
const MAX_CATALOG_ITEMS = 250;
const DEFAULT_STALE_MS = 24 * 60 * 60 * 1000;
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let activeDefaultSyncPromise = null;

function normaliseTMDBLite(item, fallbackType = "tv") {
  if (!item?.id) return null;
  const mediaType = item.media_type === "movie" || fallbackType === "movie" ? "movie" : "tv";
  const id = String(item.id);
  const vote = Number(item.vote_average);
  const tmdbRating = Number.isFinite(vote) && vote > 0 ? Number(vote.toFixed(1)) : null;
  return withExternalIds({
    id: `tmdb-${mediaType}-${id}`,
    sourceId: id,
    tmdb_id: id,
    provider: "tmdb",
    mediaType,
    title: item.title || item.name || "Untitled",
    originalTitle: item.original_title || item.original_name || "",
    year: (item.release_date || item.first_air_date || "").slice(0, 4),
    date: item.release_date || item.first_air_date || null,
    overview: String(item.overview || "").trim(),
    poster: item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : "",
    backdrop: item.backdrop_path ? `https://image.tmdb.org/t/p/w1280${item.backdrop_path}` : "",
    rating: tmdbRating,
    tmdbRating,
    ratingSource: tmdbRating ? "TMDB" : "",
    voteCount: Number(item.vote_count || 0),
    genres: [],
    url: `https://www.themoviedb.org/${mediaType}/${id}`
  });
}

function normaliseTVMazeLite(show) {
  if (!show?.id || !show?.name) return null;
  const avg = Number(show.rating?.average);
  const score = Number.isFinite(avg) && avg > 0 ? Number(avg.toFixed(1)) : null;
  const imdb = show.externals?.imdb && /^tt\d{6,10}$/i.test(show.externals.imdb) ? show.externals.imdb.toLowerCase() : null;
  return withExternalIds({
    id: `tvmaze-${show.id}`,
    sourceId: String(show.id),
    ...(imdb ? { imdb_id: imdb, imdbId: imdb } : {}),
    provider: "tvmaze",
    mediaType: "tv",
    title: show.name,
    originalTitle: show.name,
    year: (show.premiered || "").slice(0, 4),
    date: show.premiered || null,
    overview: String(show.summary || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
    poster: show.image?.original || show.image?.medium || "",
    backdrop: show.image?.original || show.image?.medium || "",
    rating: score,
    ratingSource: score ? "TVmaze" : "",
    genres: Array.isArray(show.genres) ? show.genres : [],
    network: show.network?.name || show.webChannel?.name || "",
    url: show.url || `https://www.tvmaze.com/shows/${show.id}`
  });
}

export async function readAutoCatalog(filePath) {
  if (!filePath) {
    return defaultDb.readCatalog();
  }
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { version: 1, lastSyncAt: null, lastSyncStats: null, items: [] };
    }
    return {
      version: 1,
      lastSyncAt: typeof parsed.lastSyncAt === "string" ? parsed.lastSyncAt : null,
      lastSyncStats: parsed.lastSyncStats && typeof parsed.lastSyncStats === "object" ? parsed.lastSyncStats : null,
      items: Array.isArray(parsed.items) ? parsed.items : []
    };
  } catch (err) {
    if (err?.code === "ENOENT") {
      return { version: 1, lastSyncAt: null, lastSyncStats: null, items: [] };
    }
    throw err;
  }
}

export async function writeAutoCatalog(catalog, filePath) {
  const normalized = {
    version: 1,
    lastSyncAt: catalog?.lastSyncAt || new Date().toISOString(),
    lastSyncStats: catalog?.lastSyncStats || null,
    items: Array.isArray(catalog?.items) ? catalog.items.slice(0, MAX_CATALOG_ITEMS) : []
  };
  if (!filePath) {
    return defaultDb.writeCatalog(normalized);
  }
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${crypto.randomUUID()}`;
  await fs.writeFile(tmp, JSON.stringify(normalized, null, 2), "utf-8");
  await fs.rename(tmp, filePath);
  return normalized;
}

export async function runBatched(items, batchSize = 2, delayMs = 180, worker, sleep = defaultSleep) {
  const results = [];
  const safeSize = Math.max(1, Number(batchSize) || 1);
  for (let i = 0; i < items.length; i += safeSize) {
    const batch = items.slice(i, i + safeSize);
    const settled = await Promise.all(batch.map((item, idx) => worker(item, i + idx)));
    results.push(...settled);
    if (i + safeSize < items.length && delayMs > 0) {
      await sleep(delayMs);
    }
  }
  return results;
}

export async function discoverPopularReleases({
  tmdbRequest = null,
  hasTMDB = false,
  comicVineApiKey = "",
  fetchImpl = globalThis.fetch,
  cache = defaultMetadataCache,
  limiter = defaultJikanLimiter,
  comicVineLimiter = defaultComicVineLimiter,
  sleep = defaultSleep
} = {}) {
  const collected = [];
  const sources = [];

  // 1. Anime (Jikan seasonal / popular airing, with AniList fallback)
  try {
    let animeRes = await jikanFetch("/seasons/now?limit=12&sfw=true", { fetchImpl, cache, limiter, sleep });
    let list = Array.isArray(animeRes?.data) ? animeRes.data : [];
    if (!list.length) {
      animeRes = await jikanFetch("/top/anime?filter=airing&limit=12", { fetchImpl, cache, limiter, sleep });
      list = Array.isArray(animeRes?.data) ? animeRes.data : [];
    }
    const items = list.map(normalizeJikanAnime).filter(Boolean).map(withExternalIds);
    collected.push(...items);
    sources.push({ id: "jikan-anime", ok: true, count: items.length });
  } catch (err) {
    sources.push({ id: "jikan-anime", ok: false, count: 0, error: err?.message });
    try {
      const alItems = (await fetchAniListPopular({ mediaType: "anime", limit: 12, fetchImpl, cache })).map(withExternalIds);
      collected.push(...alItems);
      sources.push({ id: "anilist-anime-fallback", ok: true, count: alItems.length });
    } catch (alErr) {
      sources.push({ id: "anilist-anime-fallback", ok: false, count: 0, error: alErr?.message });
    }
  }

  // 2. Manga (Jikan publishing popular, with AniList fallback)
  try {
    const mangaRes = await jikanFetch("/top/manga?filter=publishing&limit=12&sfw=true", {
      fetchImpl,
      cache,
      limiter,
      sleep
    });
    const items = (Array.isArray(mangaRes?.data) ? mangaRes.data : [])
      .map(normalizeJikanManga)
      .filter(Boolean)
      .map(withExternalIds);
    collected.push(...items);
    sources.push({ id: "jikan-manga", ok: true, count: items.length });
  } catch (err) {
    sources.push({ id: "jikan-manga", ok: false, count: 0, error: err?.message });
    try {
      const alItems = (await fetchAniListPopular({ mediaType: "manga", limit: 12, fetchImpl, cache })).map(withExternalIds);
      collected.push(...alItems);
      sources.push({ id: "anilist-manga-fallback", ok: true, count: alItems.length });
    } catch (alErr) {
      sources.push({ id: "anilist-manga-fallback", ok: false, count: 0, error: alErr?.message });
    }
  }

  // 3. Movies & TV Series (TMDB when configured, TVmaze fallback for TV)
  if (hasTMDB && typeof tmdbRequest === "function") {
    const tmdbJobs = [
      { id: "tmdb-movies-now", path: "/movie/now_playing", type: "movie" },
      { id: "tmdb-movies-trending", path: "/trending/movie/week", type: "movie" },
      { id: "tmdb-tv-airing", path: "/tv/on_the_air", type: "tv" },
      { id: "tmdb-tv-trending", path: "/trending/tv/week", type: "tv" }
    ];
    for (const job of tmdbJobs) {
      try {
        const res = await tmdbRequest(job.path, { language: "en-US", page: 1 });
        const items = (Array.isArray(res?.results) ? res.results : [])
          .slice(0, 12)
          .map((x) => normaliseTMDBLite(x, job.type))
          .filter(Boolean);
        collected.push(...items);
        sources.push({ id: job.id, ok: true, count: items.length });
      } catch (err) {
        sources.push({ id: job.id, ok: false, count: 0, error: err?.message });
      }
    }
  } else {
    try {
      const res = await fetchImpl("https://api.tvmaze.com/shows?page=0", {
        headers: { Accept: "application/json", "User-Agent": "MediaLedger/3.0" },
        signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined
      });
      if (!res.ok) throw new Error(`TVmaze HTTP ${res.status}`);
      const shows = await res.json();
      const items = (Array.isArray(shows) ? shows : [])
        .filter((s) => s?.name)
        .sort((a, b) => Number(b.rating?.average || 0) - Number(a.rating?.average || 0))
        .slice(0, 12)
        .map(normaliseTVMazeLite)
        .filter(Boolean);
      collected.push(...items);
      sources.push({ id: "tvmaze-tv", ok: true, count: items.length });
    } catch (err) {
      sources.push({ id: "tvmaze-tv", ok: false, count: 0, error: err?.message });
    }
  }

  // 4. Comics (Comic Vine when configured)
  if (comicVineApiKey) {
    try {
      const items = await searchComicVineVolumes("", {
        apiKey: comicVineApiKey,
        limit: 12,
        fetchImpl,
        cache,
        limiter: comicVineLimiter
      });
      collected.push(...items.map(withExternalIds));
      sources.push({ id: "comicvine", ok: true, count: items.length });
    } catch (err) {
      sources.push({ id: "comicvine", ok: false, count: 0, error: err?.message });
    }
  }

  const safeItems = collected.filter((item) => item && !isLocallyBlockedAdult(item));
  const items = dedupeByExternalIds(safeItems, { preserveUserFields: false });
  return { items, sources };
}

export function needsMetadataRefresh(
  item,
  { staleMs = DEFAULT_STALE_MS, hasComicVine = false, nowMs = Date.now() } = {}
) {
  if (!item || typeof item !== "object") return 0;
  let score = 0;
  const ids = extractExternalIds(item);
  const type = item.mediaType;

  if (["movie", "tv", "anime"].includes(type) && !item.trailer) score += 4;
  if (type !== "comic" && !(Number(item.rating) > 0)) score += 3;
  if ((type === "anime" || type === "manga") && !ids.mal_id) score += 2;
  if ((type === "movie" || type === "tv") && !ids.tmdb_id && !ids.imdb_id) score += 2;
  if (type === "comic" && hasComicVine && !ids.comicvine_id) score += 2;

  const last = item.lastSyncedAt ? Date.parse(item.lastSyncedAt) : NaN;
  if (!Number.isFinite(last) || nowMs - last > staleMs) score += 1;
  return score;
}

export async function refreshExistingEntries(
  entries = [],
  {
    maxItems = 12,
    batchSize = 2,
    batchDelayMs = 180,
    staleMs = DEFAULT_STALE_MS,
    preserveUserFields = true,
    tmdbRequest = null,
    hasTMDB = false,
    omdbApiKey = "",
    comicVineApiKey = "",
    fetchImpl = globalThis.fetch,
    cache = defaultMetadataCache,
    limiter = defaultJikanLimiter,
    comicVineLimiter = defaultComicVineLimiter,
    sleep = defaultSleep,
    nowIso = new Date().toISOString()
  } = {}
) {
  const inputList = Array.isArray(entries) ? entries : [];
  const deduped = dedupeByExternalIds(inputList, { preserveUserFields });
  const duplicatesMerged = Math.max(0, inputList.length - deduped.length);

  const rankedIndices = deduped
    .map((item, idx) => ({
      idx,
      priority: needsMetadataRefresh(item, {
        staleMs,
        hasComicVine: Boolean(comicVineApiKey),
        nowMs: Date.parse(nowIso) || Date.now()
      })
    }))
    .filter((x) => x.priority > 0)
    .sort((a, b) => b.priority - a.priority)
    .slice(0, Math.max(0, Number(maxItems) || 0));

  let entriesUpdated = 0;
  let ratingsUpdated = 0;
  let trailersFilled = 0;
  const next = [...deduped];

  await runBatched(
    rankedIndices,
    batchSize,
    batchDelayMs,
    async ({ idx }) => {
      const current = next[idx];
      try {
        const res = await resolveExternalMetadata(current, {
          tmdbRequest,
          hasTMDB,
          omdbApiKey,
          comicVineApiKey,
          fetchImpl,
          cache,
          limiter,
          comicVineLimiter,
          preferFresh: true
        });
        const incoming = res?.item || {};
        if (!Object.keys(incoming).length) return;

        const hadRating = Number(current.rating || 0);
        const hadTrailer = Boolean(current.trailer && (current.trailer.embedUrl || current.trailer.watchUrl));
        const merged = mergeMediaRecord(current, { ...incoming, lastSyncedAt: nowIso }, { preserveUserFields });
        next[idx] = merged;

        const newRating = Number(merged.rating || 0);
        const hasTrailerNow = Boolean(merged.trailer && (merged.trailer.embedUrl || merged.trailer.watchUrl));
        if (newRating > 0 && newRating !== hadRating) ratingsUpdated++;
        if (!hadTrailer && hasTrailerNow) trailersFilled++;
        entriesUpdated++;
      } catch {
        // leave current entry unchanged if provider errors
      }
    },
    sleep
  );

  return {
    items: next,
    stats: {
      entriesChecked: rankedIndices.length,
      entriesUpdated,
      ratingsUpdated,
      trailersFilled,
      duplicatesMerged
    }
  };
}

async function executeMediaSync(options = {}) {
  const {
    userLibrary = null,
    includeNewReleases = true,
    maxRefreshItems = 12,
    batchSize = 2,
    batchDelayMs = 180,
    catalogFilePath = undefined,
    tmdbRequest = null,
    hasTMDB = false,
    omdbApiKey = "",
    comicVineApiKey = "",
    fetchImpl = globalThis.fetch,
    cache = defaultMetadataCache,
    limiter = defaultJikanLimiter,
    comicVineLimiter = defaultComicVineLimiter,
    sleep = defaultSleep
  } = options;

  const syncedAt = new Date().toISOString();
  const catalog = await readAutoCatalog(catalogFilePath);
  const workingCatalog = dedupeByExternalIds(catalog.items || [], { preserveUserFields: false });

  let discoveredAdded = 0;
  let duplicatesSkipped = Math.max(0, (catalog.items || []).length - workingCatalog.length);
  let sources = [];

  if (includeNewReleases) {
    const discovered = await discoverPopularReleases({
      tmdbRequest,
      hasTMDB,
      comicVineApiKey,
      fetchImpl,
      cache,
      limiter,
      comicVineLimiter,
      sleep
    });
    sources = discovered.sources;

    for (const candidate of discovered.items) {
      const existing = findDuplicateEntry(workingCatalog, candidate);
      if (existing) {
        const idx = workingCatalog.indexOf(existing);
        if (idx >= 0) {
          workingCatalog[idx] = mergeMediaRecord(
            existing,
            { ...candidate, lastSyncedAt: syncedAt },
            { preserveUserFields: false }
          );
        }
        duplicatesSkipped++;
      } else {
        workingCatalog.unshift(withExternalIds({ ...candidate, lastSyncedAt: syncedAt }));
        discoveredAdded++;
      }
    }
  }

  const catalogRefreshBudget = Math.max(4, Math.floor((Number(maxRefreshItems) || 12) / 2));
  const refreshedCatalog = await refreshExistingEntries(workingCatalog, {
    maxItems: catalogRefreshBudget,
    batchSize,
    batchDelayMs,
    preserveUserFields: false,
    tmdbRequest,
    hasTMDB,
    omdbApiKey,
    comicVineApiKey,
    fetchImpl,
    cache,
    limiter,
    comicVineLimiter,
    sleep,
    nowIso: syncedAt
  });

  let updatedLibrary = null;
  let libStats = { entriesChecked: 0, entriesUpdated: 0, ratingsUpdated: 0, trailersFilled: 0, duplicatesMerged: 0 };

  if (Array.isArray(userLibrary)) {
    const refreshedLib = await refreshExistingEntries(userLibrary, {
      maxItems: Number(maxRefreshItems) || 12,
      batchSize,
      batchDelayMs,
      preserveUserFields: true,
      tmdbRequest,
      hasTMDB,
      omdbApiKey,
      comicVineApiKey,
      fetchImpl,
      cache,
      limiter,
      comicVineLimiter,
      sleep,
      nowIso: syncedAt
    });
    updatedLibrary = refreshedLib.items;
    libStats = refreshedLib.stats;
  }

  const stats = {
    discoveredAdded,
    duplicatesSkipped: duplicatesSkipped + refreshedCatalog.stats.duplicatesMerged + libStats.duplicatesMerged,
    entriesChecked: refreshedCatalog.stats.entriesChecked + libStats.entriesChecked,
    entriesUpdated: refreshedCatalog.stats.entriesUpdated + libStats.entriesUpdated,
    ratingsUpdated: refreshedCatalog.stats.ratingsUpdated + libStats.ratingsUpdated,
    trailersFilled: refreshedCatalog.stats.trailersFilled + libStats.trailersFilled,
    catalogCount: Math.min(MAX_CATALOG_ITEMS, refreshedCatalog.items.length),
    sources
  };

  const savedCatalog = await writeAutoCatalog(
    {
      version: 1,
      lastSyncAt: syncedAt,
      lastSyncStats: stats,
      items: refreshedCatalog.items.slice(0, MAX_CATALOG_ITEMS)
    },
    catalogFilePath
  );

  return {
    ok: true,
    syncedAt,
    stats,
    catalogItems: savedCatalog.items,
    updatedLibrary
  };
}

export function runMediaSync(options = {}) {
  // Serialize default-path background/on-demand runs without blocking isolated test calls.
  if (!options.catalogFilePath && !options.userLibrary) {
    if (activeDefaultSyncPromise) return activeDefaultSyncPromise;
    activeDefaultSyncPromise = executeMediaSync(options).finally(() => {
      activeDefaultSyncPromise = null;
    });
    return activeDefaultSyncPromise;
  }
  return executeMediaSync(options);
}
