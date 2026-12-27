import {
  extractAnilistId,
  extractExternalIds
} from "../src/externalIds.ts";
import { cleanSynopsisText } from "../src/mediaDetails.ts";
import {
  computeSeasonCountFromAniListRelations,
  countReleasedTmdbSeasons
} from "../src/seasonAwareness.ts";
import {
  buildMediaStremioDiff,
  buildStremioStateSignature
} from "../src/stremioSync.ts";
import type {
  AniListMediaNode,
  FetchLike,
  MediaEntry,
  StremioIgnoredState,
  StremioPipelineStats,
  TmdbDetailsLike
} from "../src/types.ts";
import { isLocallyBlockedAdult } from "./contentFilter.ts";
import {
  defaultMetadataCache,
  fetchOMDbMetadata,
  pickBestTitleMatch,
  resolveExternalMetadata,
  type MetadataCache,
  type TmdbRequestFn
} from "./externalMetadata.ts";
import type { StremioWatchedItem } from "./stremio.ts";

const ANILIST_GRAPHQL_URL = "https://graphql.anilist.co";
export const MAX_ANIME_CHECK_CACHE = 500;
const DEFAULT_ANIME_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const BLOCKED_ANILIST_GENRES = new Set([
  "hentai",
  "ecchi",
  "erotica",
  "adult",
  "porn",
  "pornography",
  "xxx",
  "nsfw",
  "r18",
  "r-18",
  "rx",
  "rx - hentai",
  "doujin",
  "doujinshi",
  "eroge",
  "jav",
  "18+"
]);

const ANILIST_MOVIE_FORMATS = new Set(["MOVIE", "OVA", "SPECIAL"]);
const ANILIST_SERIES_FORMATS = new Set(["TV", "TV_SHORT", "ONA", "OVA"]);
const JAPANESE_LANGS = new Set(["ja", "jp", "jpn", "japanese"]);

export interface AniListVerificationEntry {
  isAnime: boolean;
  isAdult: boolean;
  anilist_id: string | null;
  mal_id: string | null;
  title: string;
  originalTitle: string;
  year: string;
  poster: string | null;
  genres: string[];
  totalEpisodes: number;
  totalReleasedSeasons: number;
  airingStatus: string | null;
  anilistRating: number | null;
  overview: string;
  format: string;
  cachedAt: number;
}

export interface AnimeCheckCache {
  get: (key: string, nowMs?: number) => AniListVerificationEntry | null;
  set: (key: string, entry: AniListVerificationEntry) => void;
  has: (key: string, nowMs?: number) => boolean;
  clear: () => void;
  size: () => number;
}

export function createAnimeCheckCache({
  maxEntries = MAX_ANIME_CHECK_CACHE,
  ttlMs = DEFAULT_ANIME_CACHE_TTL_MS
}: {
  maxEntries?: number;
  ttlMs?: number;
} = {}): AnimeCheckCache {
  const store = new Map<string, AniListVerificationEntry>();

  return {
    get(key: string, nowMs = Date.now()): AniListVerificationEntry | null {
      const entry = store.get(key);
      if (!entry) return null;
      if (ttlMs > 0 && nowMs - entry.cachedAt >= ttlMs) {
        store.delete(key);
        return null;
      }
      return entry;
    },
    set(key: string, entry: AniListVerificationEntry): void {
      if (maxEntries <= 0) return;
      if (store.size >= maxEntries && !store.has(key)) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) store.delete(oldestKey);
      }
      store.set(key, entry);
    },
    has(key: string, nowMs = Date.now()): boolean {
      return this.get(key, nowMs) !== null;
    },
    clear(): void {
      store.clear();
    },
    size(): number {
      return store.size;
    }
  };
}

export const animeCheckCache: AnimeCheckCache = createAnimeCheckCache();

export function clearAnimeCheckCache(): void {
  animeCheckCache.clear();
}

interface AniListTag {
  name?: string;
  isAdult?: boolean;
  rank?: number;
}

interface AniListRawMedia extends AniListMediaNode {
  synonyms?: string[];
  tags?: AniListTag[];
  coverImage?: {
    extraLarge?: string | null;
    large?: string | null;
  };
}

interface AniListBatchResponse {
  data?: Record<string, AniListRawMedia | null | undefined>;
  errors?: Array<{ message?: string }>;
}

const ANILIST_VERIFY_FIELDS = `
  id
  idMal
  type
  format
  status
  isAdult
  episodes
  seasonYear
  startDate { year }
  averageScore
  genres
  description(asHtml: false)
  tags { name isAdult rank }
  title { romaji english native }
  synonyms
  coverImage { extraLarge large }
  relations {
    edges {
      relationType(version: 2)
      node { id type format status }
    }
  }
`;

function cleanQueryTitle(raw: unknown): string {
  return String(raw || "")
    .replace(/\(\d{4}\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\b(season|part|cour|vol|volume)\s*\d+\b/gi, " ")
    .replace(/\bS\d{1,2}(E\d{1,2})?\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normTitle(s: unknown): string {
  return cleanQueryTitle(s)
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff\u3040-\u30ff\u4e00-\u9fff]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isAnimePrefixId(id: unknown): boolean {
  const idLower = String(id || "").toLowerCase();
  return (
    idLower.startsWith("kitsu:") ||
    idLower.startsWith("mal:") ||
    idLower.startsWith("anilist:")
  );
}

function hasExplicitNonAnimeMetadata(item: StremioWatchedItem): boolean {
  const genres = Array.isArray(item.genres)
    ? item.genres.map((g) => String(g || "").toLowerCase().trim()).filter(Boolean)
    : [];
  const hasAnimation = genres.some(
    (g) => g === "animation" || g.includes("animation") || g.includes("أنمي") || g === "anime"
  );
  const lang = String(item.originalLanguage || "").trim().toLowerCase();
  const isNonJapanese = Boolean(lang) && !JAPANESE_LANGS.has(lang);
  return genres.length > 0 && !hasAnimation && isNonJapanese;
}

function isAniListTitleMatch(queryTitle: string, media: AniListRawMedia): boolean {
  const key = normTitle(queryTitle);
  if (!key || key.length < 2) return false;
  const candidates = [
    media.title?.english,
    media.title?.romaji,
    media.title?.native,
    ...(Array.isArray(media.synonyms) ? media.synonyms : [])
  ]
    .filter((v): v is string => Boolean(v))
    .map(normTitle)
    .filter(Boolean);

  for (const c of candidates) {
    if (c === key) return true;
    const minLen = Math.min(c.length, key.length);
    const maxLen = Math.max(c.length, key.length);
    if (minLen >= 6 && (c.includes(key) || key.includes(c)) && minLen / maxLen >= 0.72) {
      return true;
    }
  }
  return false;
}

function isAniListFormatCompatible(itemType: string, format: string): boolean {
  const fmt = format.toUpperCase();
  if (!fmt) return true;
  if (itemType === "movie") {
    return ANILIST_MOVIE_FORMATS.has(fmt);
  }
  return ANILIST_SERIES_FORMATS.has(fmt);
}

function isAniListMediaAdult(media: AniListRawMedia): boolean {
  if (media.isAdult === true) return true;
  const genres = Array.isArray(media.genres) ? media.genres : [];
  for (const g of genres) {
    if (BLOCKED_ANILIST_GENRES.has(String(g || "").toLowerCase().trim())) return true;
  }
  const tags = Array.isArray(media.tags) ? media.tags : [];
  for (const tag of tags) {
    if (!tag || typeof tag !== "object") continue;
    if (tag.isAdult === true) return true;
    const name = String(tag.name || "").toLowerCase().trim();
    const rank = Number(tag.rank || 0);
    if (name && BLOCKED_ANILIST_GENRES.has(name) && rank >= 50) return true;
  }
  return false;
}

function mapAniListStatus(status: unknown): string | null {
  const s = String(status || "").toUpperCase();
  if (s === "RELEASING") return "ongoing";
  if (s === "FINISHED") return "finished";
  if (s === "HIATUS") return "hiatus";
  if (s === "CANCELLED") return "cancelled";
  return null;
}

function toNegativeAniListEntry(nowMs: number): AniListVerificationEntry {
  return {
    isAnime: false,
    isAdult: false,
    anilist_id: null,
    mal_id: null,
    title: "",
    originalTitle: "",
    year: "",
    poster: null,
    genres: [],
    totalEpisodes: 0,
    totalReleasedSeasons: 0,
    airingStatus: null,
    anilistRating: null,
    overview: "",
    format: "",
    cachedAt: nowMs
  };
}

function toAniListEntry(media: AniListRawMedia, nowMs: number): AniListVerificationEntry {
  const format = String(media.format || "").toUpperCase();
  const isAdult = isAniListMediaAdult(media);
  const anilistId =
    media.id !== undefined && media.id !== null && /^\d+$/.test(String(media.id))
      ? String(media.id)
      : null;
  const malId = Number(media.idMal) > 0 ? String(media.idMal) : null;
  const title = String(media.title?.english || media.title?.romaji || media.title?.native || "").trim();
  const originalTitle = String(media.title?.native || media.title?.romaji || "").trim();
  const yearNum = Number(media.seasonYear || media.startDate?.year || 0);
  const year = yearNum > 1900 && yearNum < 2200 ? String(yearNum) : "";
  const poster = String(media.coverImage?.extraLarge || media.coverImage?.large || "").trim() || null;
  const genres = Array.isArray(media.genres) ? media.genres.map(String).filter(Boolean) : [];
  const totalEpisodes = Number(media.episodes) > 0 ? Math.floor(Number(media.episodes)) : 0;
  const seasonInfo =
    format !== "MOVIE" && !isAdult
      ? computeSeasonCountFromAniListRelations(media)
      : { totalReleasedSeasons: 0 };
  const rawScore = Number(media.averageScore);
  const anilistRating = Number.isFinite(rawScore) && rawScore > 0 ? Number((rawScore / 10).toFixed(1)) : null;

  return {
    isAnime: true,
    isAdult,
    anilist_id: anilistId,
    mal_id: malId,
    title,
    originalTitle,
    year,
    poster,
    genres,
    totalEpisodes,
    totalReleasedSeasons: seasonInfo.totalReleasedSeasons > 0 ? seasonInfo.totalReleasedSeasons : 0,
    airingStatus: mapAniListStatus(media.status),
    anilistRating,
    overview: cleanSynopsisText(media.description || ""),
    format,
    cachedAt: nowMs
  };
}

function applyAniListEntry(item: StremioWatchedItem, entry: AniListVerificationEntry): StremioWatchedItem {
  if (!entry.isAnime) return item;
  const sources = new Set(item.enrichmentSources || []);
  sources.add("anilist");
  const next: StremioWatchedItem = {
    ...item,
    type: "anime",
    originalLanguage: item.originalLanguage || "ja",
    poster: item.poster || entry.poster,
    genres: item.genres.length > 0 ? item.genres : entry.genres,
    enrichmentSources: [...sources]
  };
  if (entry.anilist_id) next.anilist_id = entry.anilist_id;
  if (entry.mal_id) next.mal_id = entry.mal_id;
  if (!next.originalTitle && entry.originalTitle) next.originalTitle = entry.originalTitle;
  if (!next.year && entry.year) next.year = entry.year;
  if (!next.totalEpisodes && entry.totalEpisodes > 0) next.totalEpisodes = entry.totalEpisodes;
  if (entry.totalReleasedSeasons > 0) {
    next.totalReleasedSeasons = entry.totalReleasedSeasons;
    next.seasons = entry.totalReleasedSeasons;
    next.seasonSource = "anilist";
  }
  if (entry.airingStatus) next.airingStatus = entry.airingStatus;
  if (entry.anilistRating !== null) {
    next.anilistRating = entry.anilistRating;
    next.rating = entry.anilistRating;
    next.ratingSource = "AL";
  }
  if (!next.overview && entry.overview) next.overview = entry.overview;
  return next;
}

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerValue: string | null, maxRetryDelayMs: number): number {
  if (headerValue === null || headerValue.trim() === "") {
    return Math.min(1200, maxRetryDelayMs);
  }
  const parsed = Number(headerValue.trim());
  if (!Number.isFinite(parsed) || parsed < 0) {
    return Math.min(1200, maxRetryDelayMs);
  }
  if (parsed === 0) return 0;
  return Math.min(Math.max(parsed * 1000, 400), maxRetryDelayMs);
}

function createAbortSignal(timeoutMs: number): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    const err = new Error(`Request timed out after ${timeoutMs}ms`);
    err.name = "TimeoutError";
    controller.abort(err);
  }, timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => clearTimeout(timer)
  };
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error(`Operation timed out after ${timeoutMs}ms`);
        err.name = "TimeoutError";
        reject(err);
      }, timeoutMs);
    });
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export interface Stage1SelectionResult {
  candidates: StremioWatchedItem[];
  unchangedCount: number;
  blockedLocalCount: number;
}

/**
 * Stage 1 — Local adult filter + diff-only pre-filter so unchanged or skipped
 * Stremio library items never trigger AniList, TMDB, or OMDb network calls.
 */
export function selectChangedStremioCandidates(
  items: StremioWatchedItem[],
  {
    existingLibrary,
    ignored
  }: {
    existingLibrary?: MediaEntry[];
    ignored?: StremioIgnoredState;
  } = {}
): Stage1SelectionResult {
  const safeItems: StremioWatchedItem[] = [];
  let blockedLocalCount = 0;

  for (const item of items || []) {
    if (!item || typeof item !== "object") continue;
    if (isLocallyBlockedAdult(item)) {
      blockedLocalCount++;
      continue;
    }
    safeItems.push(item);
  }

  // Backward compatibility: callers that do not pass existingLibrary or ignored enrich all safe items.
  if (existingLibrary === undefined && ignored === undefined) {
    return {
      candidates: safeItems,
      unchangedCount: 0,
      blockedLocalCount
    };
  }

  const ignoredStateById =
    ignored?.stateById && typeof ignored.stateById === "object" ? ignored.stateById : {};
  const remaining: StremioWatchedItem[] = [];
  let unchangedCount = 0;

  for (const item of safeItems) {
    const rawPrefix = buildStremioStateSignature(item).split("|cs:")[0];
    const seenSig = ignoredStateById[item.id];
    if (seenSig && seenSig.split("|cs:")[0] === rawPrefix) {
      unchangedCount++;
      continue;
    }
    remaining.push(item);
  }

  const preDiff = buildMediaStremioDiff(
    remaining,
    existingLibrary || [],
    ignored || { newIds: [], updatesById: {}, stateById: {} }
  );

  const changedIds = new Set<string>();
  for (const u of preDiff.updates) {
    if (u.stremioId) changedIds.add(String(u.stremioId));
  }
  for (const n of preDiff.newItems) {
    if (n.stremioId) changedIds.add(String(n.stremioId));
  }

  const candidates: StremioWatchedItem[] = [];
  for (const item of remaining) {
    if (changedIds.has(String(item.id))) {
      candidates.push(item);
    } else {
      unchangedCount++;
    }
  }

  return {
    candidates,
    unchangedCount,
    blockedLocalCount
  };
}

interface AniListLookupSpec {
  cacheKey: string;
  lookupKind: "id" | "mal" | "search";
  anilistId?: number;
  malId?: number;
  searchQuery?: string;
  itemType: string;
}

function buildAniListLookupSpec(item: StremioWatchedItem): AniListLookupSpec | null {
  const alIdStr = extractAnilistId(item);
  if (alIdStr) {
    const num = Number(alIdStr);
    if (Number.isInteger(num) && num > 0) {
      return {
        cacheKey: `al:id:${num}`,
        lookupKind: "id",
        anilistId: num,
        itemType: item.type
      };
    }
  }

  const extIds = extractExternalIds(item);
  if (extIds.mal_id) {
    const num = Number(extIds.mal_id);
    if (Number.isInteger(num) && num > 0) {
      return {
        cacheKey: `al:mal:${num}`,
        lookupKind: "mal",
        malId: num,
        itemType: item.type
      };
    }
  }

  const cleanTitle = cleanQueryTitle(item.name);
  const key = normTitle(cleanTitle);
  if (!key || key.length < 2) return null;
  const kind = item.type === "movie" ? "movie" : "series";
  return {
    cacheKey: `al:q:${key}:${kind}`,
    lookupKind: "search",
    searchQuery: cleanTitle,
    itemType: item.type
  };
}

export interface AniListStageOptions {
  fetchImpl?: FetchLike;
  animeCache?: AnimeCheckCache;
  chunkSize?: number;
  maxAniListItems?: number;
  timeoutMs?: number;
  maxRetryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface AniListStageResult {
  items: StremioWatchedItem[];
  blockedCount: number;
  animeFormatById: Map<string, string>;
  stats: {
    anilistCheckedCount: number;
    anilistCacheHits: number;
    anilistMatchedCount: number;
    anilistErrors: number;
    anilistRateLimited: boolean;
  };
}

/**
 * Stage 2 — Batched AniList GraphQL verification with bounded FIFO caching,
 * strict title/format matching, adult content blocking, and 429/timeout resilience.
 */
export async function verifyCandidatesOnAniList(
  candidates: StremioWatchedItem[],
  {
    fetchImpl = globalThis.fetch,
    animeCache = animeCheckCache,
    chunkSize = 15,
    maxAniListItems = 45,
    timeoutMs = 8000,
    maxRetryDelayMs = 2500,
    sleep = defaultSleep,
    now = () => Date.now()
  }: AniListStageOptions = {}
): Promise<AniListStageResult> {
  const cloned = (candidates || []).map((item) => ({ ...item }));
  const animeFormatById = new Map<string, string>();
  const resolvedByIndex = new Map<number, AniListVerificationEntry>();
  const uncachedByKey = new Map<string, { spec: AniListLookupSpec; indices: number[] }>();

  let anilistCacheHits = 0;
  let anilistCheckedCount = 0;
  let anilistMatchedCount = 0;
  let anilistErrors = 0;
  let anilistRateLimited = false;

  const limit = Math.max(0, Math.min(cloned.length, maxAniListItems));
  for (let i = 0; i < cloned.length; i++) {
    const item = cloned[i];
    // Preserve local anime ID prefix classification even if AniList fails or cap is reached.
    if (isAnimePrefixId(item.id) && item.type !== "anime") {
      item.type = "anime";
    }
    if (i >= limit) continue;

    // Skip search lookups for explicitly non-anime western metadata.
    const spec = buildAniListLookupSpec(item);
    if (!spec) continue;
    if (spec.lookupKind === "search" && hasExplicitNonAnimeMetadata(item)) {
      continue;
    }

    const cached = animeCache.get(spec.cacheKey, now());
    if (cached) {
      anilistCacheHits++;
      resolvedByIndex.set(i, cached);
      continue;
    }

    const bucket = uncachedByKey.get(spec.cacheKey);
    if (bucket) {
      bucket.indices.push(i);
    } else {
      uncachedByKey.set(spec.cacheKey, { spec, indices: [i] });
    }
  }

  const uniqueLookups = [...uncachedByKey.values()];
  const size = Math.max(1, Math.min(chunkSize, 25));

  for (let offset = 0; offset < uniqueLookups.length; offset += size) {
    const chunk = uniqueLookups.slice(offset, offset + size);
    const varDefs: string[] = [];
    const fields: string[] = [];
    const variables: Record<string, string> = {};

    chunk.forEach(({ spec }, idx) => {
      const alias = `m${idx}`;
      if (spec.lookupKind === "id" && spec.anilistId) {
        fields.push(`${alias}: Media(id: ${spec.anilistId}, type: ANIME) { ${ANILIST_VERIFY_FIELDS} }`);
      } else if (spec.lookupKind === "mal" && spec.malId) {
        fields.push(`${alias}: Media(idMal: ${spec.malId}, type: ANIME) { ${ANILIST_VERIFY_FIELDS} }`);
      } else if (spec.searchQuery) {
        varDefs.push(`$s${idx}: String`);
        variables[`s${idx}`] = spec.searchQuery;
        fields.push(`${alias}: Media(search: $s${idx}, type: ANIME) { ${ANILIST_VERIFY_FIELDS} }`);
      }
    });

    if (fields.length === 0) continue;
    const query = varDefs.length > 0
      ? `query (${varDefs.join(", ")}) { ${fields.join("\n")} }`
      : `query { ${fields.join("\n")} }`;

    anilistCheckedCount += chunk.length;

    const executeChunkRequest = async (): Promise<Response> => {
      const { signal, cleanup } = createAbortSignal(timeoutMs);
      try {
        return await fetchImpl(ANILIST_GRAPHQL_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ query, variables }),
          signal
        });
      } finally {
        cleanup();
      }
    };

    let response: Response | null = null;
    try {
      response = await executeChunkRequest();
      if (response.status === 429) {
        anilistRateLimited = true;
        const delayMs = parseRetryAfterMs(response.headers.get("retry-after"), maxRetryDelayMs);
        await sleep(delayMs);
        response = await executeChunkRequest();
        if (response.status === 429) {
          anilistErrors++;
          break;
        }
      }
    } catch {
      anilistErrors++;
      continue;
    }

    if (!response || !response.ok) {
      anilistErrors++;
      continue;
    }

    let payload: AniListBatchResponse | null = null;
    try {
      payload = (await response.json()) as AniListBatchResponse;
    } catch {
      anilistErrors++;
      continue;
    }

    if (!payload?.data) {
      anilistErrors++;
      continue;
    }

    const ts = now();
    chunk.forEach(({ spec, indices }, idx) => {
      const alias = `m${idx}`;
      const media = payload?.data?.[alias] ?? null;
      let entry: AniListVerificationEntry;

      if (!media) {
        entry = toNegativeAniListEntry(ts);
      } else if (spec.lookupKind === "id" || spec.lookupKind === "mal") {
        entry = toAniListEntry(media, ts);
      } else {
        const titleOk = isAniListTitleMatch(spec.searchQuery || "", media);
        const formatOk = isAniListFormatCompatible(spec.itemType, String(media.format || ""));
        entry = titleOk && formatOk ? toAniListEntry(media, ts) : toNegativeAniListEntry(ts);
      }

      animeCache.set(spec.cacheKey, entry);
      for (const itemIdx of indices) {
        resolvedByIndex.set(itemIdx, entry);
      }
    });
  }

  const safeItems: StremioWatchedItem[] = [];
  let blockedCount = 0;

  for (let i = 0; i < cloned.length; i++) {
    let item = cloned[i];
    const entry = resolvedByIndex.get(i);
    if (entry?.isAnime) {
      if (entry.isAdult) {
        blockedCount++;
        continue;
      }
      anilistMatchedCount++;
      item = applyAniListEntry(item, entry);
      if (entry.format) animeFormatById.set(item.id, entry.format);
    }
    safeItems.push(item);
  }

  return {
    items: safeItems,
    blockedCount,
    animeFormatById,
    stats: {
      anilistCheckedCount,
      anilistCacheHits,
      anilistMatchedCount,
      anilistErrors,
      anilistRateLimited
    }
  };
}

export interface TmdbOmdbStageOptions {
  tmdbRequest?: TmdbRequestFn | null;
  hasTMDB?: boolean;
  omdbApiKey?: string;
  fetchImpl?: FetchLike;
  cache?: MetadataCache;
  concurrency?: number;
  maxEnrichItems?: number;
  itemTimeoutMs?: number;
  budgetMs?: number;
  enableTvmazeFallback?: boolean;
  animeFormatById?: Map<string, string>;
  now?: () => number;
}

export interface TmdbOmdbStageResult {
  items: StremioWatchedItem[];
  blockedCount: number;
  stats: {
    tmdbOmdbCheckedCount: number;
    tmdbOmdbEnrichedCount: number;
    tmdbOmdbErrors: number;
    budgetExhausted: boolean;
  };
}

function normMatchKey(value: unknown): string {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, " ")
    .trim();
}

function mergeResolvedNonAnime(
  item: StremioWatchedItem,
  resolved: Partial<MediaEntry>,
  providersUsed: string[]
): StremioWatchedItem {
  const sources = new Set(item.enrichmentSources || []);
  for (const p of providersUsed) {
    if (p) sources.add(p);
  }
  const next: StremioWatchedItem = {
    ...item,
    enrichmentSources: [...sources]
  };
  if (resolved.imdb_id) next.imdb_id = resolved.imdb_id;
  if (resolved.tmdb_id) next.tmdb_id = resolved.tmdb_id;
  if (!next.poster && resolved.poster) next.poster = resolved.poster;
  if (!next.year && resolved.year) next.year = resolved.year;
  if (!next.originalLanguage && resolved.originalLanguage) {
    next.originalLanguage = resolved.originalLanguage;
  }
  if (next.genres.length === 0 && Array.isArray(resolved.genres) && resolved.genres.length > 0) {
    next.genres = resolved.genres
      .map((g) => (typeof g === "string" ? g : String(g?.name || "")))
      .filter(Boolean);
  }
  if (!next.totalEpisodes && Number(resolved.episodes || 0) > 0) {
    next.totalEpisodes = Number(resolved.episodes);
  }
  if (Number(resolved.totalReleasedSeasons || 0) > 0) {
    next.totalReleasedSeasons = Number(resolved.totalReleasedSeasons);
    next.seasons = Number(resolved.totalReleasedSeasons);
    next.seasonSource = resolved.seasonSource || "tmdb";
  } else if (!next.seasons && Number(resolved.seasons || 0) > 0) {
    next.seasons = Number(resolved.seasons);
  }
  if (resolved.imdbRating) next.imdbRating = resolved.imdbRating;
  if (resolved.tmdbRating) next.tmdbRating = resolved.tmdbRating;
  if (resolved.rating) {
    next.rating = resolved.rating;
    if (resolved.ratingSource) next.ratingSource = resolved.ratingSource;
  }
  if (!next.overview && resolved.overview) next.overview = resolved.overview;
  if (!next.airingStatus && resolved.status) next.airingStatus = resolved.status;
  return next;
}

async function crossLinkAnimeWithTmdbOmdb(
  item: StremioWatchedItem,
  {
    tmdbRequest,
    hasTMDB,
    omdbApiKey,
    fetchImpl,
    cache,
    animeFormat
  }: {
    tmdbRequest?: TmdbRequestFn | null;
    hasTMDB?: boolean;
    omdbApiKey?: string;
    fetchImpl: FetchLike;
    cache: MetadataCache;
    animeFormat?: string;
  }
): Promise<{ item: StremioWatchedItem; blocked: boolean; enriched: boolean }> {
  const isMovie = animeFormat === "MOVIE";
  const tmdbType = isMovie ? "movie" : "tv";
  const extIds = extractExternalIds(item);
  let tmdbId = extIds.tmdb_id || "";
  let imdbId = extIds.imdb_id || "";
  const next: StremioWatchedItem = { ...item };
  let enriched = false;
  const sources = new Set(item.enrichmentSources || []);

  if (hasTMDB && typeof tmdbRequest === "function") {
    if (!tmdbId && imdbId) {
      const found = await cache.getOrLoad(
        `tmdb:find:${imdbId}`,
        () => tmdbRequest(`/find/${imdbId}`, { external_source: "imdb_id" }),
        30 * 60 * 1000
      );
      const arr = (isMovie ? found?.movie_results : found?.tv_results) as Record<string, unknown>[] | undefined;
      if (arr?.[0]?.id) tmdbId = String(arr[0].id);
    }

    if (!tmdbId && item.name) {
      const searchKey = isMovie
        ? `tmdb:search:movie:${normMatchKey(item.name)}:${item.year || ""}`
        : `tmdb:anime-seasons:search:${normMatchKey(item.name)}:${item.year || ""}`;
      const searchRes = await cache.getOrLoad(
        searchKey,
        () =>
          tmdbRequest(`/search/${tmdbType}`, {
            query: item.name,
            include_adult: false,
            language: "en-US",
            ...(item.year && /^\d{4}$/.test(item.year.slice(0, 4))
              ? { [isMovie ? "year" : "first_air_date_year"]: item.year.slice(0, 4) }
              : {})
          }),
        30 * 60 * 1000
      );
      const results = (Array.isArray(searchRes?.results) ? searchRes.results : []) as Record<string, unknown>[];
      const match = pickBestTitleMatch(results, {
        title: item.name,
        originalTitle: item.originalTitle || "",
        year: item.year || ""
      });
      if (match?.id) tmdbId = String(match.id);
    }

    if (tmdbId) {
      const detailKey = isMovie ? `tmdb:detail:movie:${tmdbId}` : `tmdb:detail:tv:${tmdbId}`;
      const tmdbDetails = await cache.getOrLoad(
        detailKey,
        () =>
          tmdbRequest(`/${tmdbType}/${tmdbId}`, {
            language: "en-US",
            append_to_response: "external_ids"
          }),
        30 * 60 * 1000
      );
      if (tmdbDetails && typeof tmdbDetails === "object") {
        if (tmdbDetails.adult === true) {
          return { item: next, blocked: true, enriched: false };
        }
        next.tmdb_id = String(tmdbId);
        const extObj = tmdbDetails.external_ids && typeof tmdbDetails.external_ids === "object"
          ? (tmdbDetails.external_ids as Record<string, unknown>)
          : {};
        const extImdb = typeof extObj.imdb_id === "string" ? extObj.imdb_id.trim().toLowerCase() : "";
        if (!imdbId && extImdb) imdbId = extImdb;
        if (imdbId && !next.imdb_id) next.imdb_id = imdbId;

        if (!next.poster && typeof tmdbDetails.poster_path === "string" && tmdbDetails.poster_path) {
          next.poster = `https://image.tmdb.org/t/p/w500${tmdbDetails.poster_path}`;
        }
        const releaseYear = String(tmdbDetails.release_date || tmdbDetails.first_air_date || "").slice(0, 4);
        if (!next.year && /^\d{4}$/.test(releaseYear)) next.year = releaseYear;

        if (!isMovie) {
          const { totalReleasedSeasons } = countReleasedTmdbSeasons(tmdbDetails as TmdbDetailsLike);
          if (totalReleasedSeasons > 0) {
            next.totalReleasedSeasons = totalReleasedSeasons;
            next.seasons = totalReleasedSeasons;
            next.seasonSource = "tmdb";
          }
        }
        sources.add("tmdb");
        enriched = true;
      }
    }
  }

  if (omdbApiKey && imdbId && !next.imdbRating) {
    const omdb = await fetchOMDbMetadata({
      imdbId,
      title: next.name,
      year: next.year || "",
      mediaType: isMovie ? "movie" : "tv",
      apiKey: omdbApiKey,
      fetchImpl,
      cache
    });
    if (omdb) {
      if (omdb.imdb_id && !next.imdb_id) next.imdb_id = omdb.imdb_id.toLowerCase();
      if (omdb.imdbRating) next.imdbRating = omdb.imdbRating;
      if (!next.poster && omdb.poster) next.poster = omdb.poster;
      sources.add("omdb");
      enriched = true;
    }
  }

  if (sources.size > 0) next.enrichmentSources = [...sources];
  return { item: next, blocked: false, enriched };
}

/**
 * Stage 3 — Bounded-concurrency TMDB / OMDb enrichment strictly after Stage 2.
 * Preserves Stage 1 progress and Stage 2 AniList anime classifications while filling
 * cross-links, posters, ratings, and TMDB primary season counts.
 */
export async function enrichCandidatesWithTmdbOmdb(
  candidates: StremioWatchedItem[],
  {
    tmdbRequest = null,
    hasTMDB = false,
    omdbApiKey = "",
    fetchImpl = globalThis.fetch,
    cache = defaultMetadataCache,
    concurrency = 4,
    maxEnrichItems = 30,
    itemTimeoutMs = 5000,
    budgetMs = 12_000,
    enableTvmazeFallback = true,
    animeFormatById = new Map<string, string>(),
    now = () => Date.now()
  }: TmdbOmdbStageOptions = {}
): Promise<TmdbOmdbStageResult> {
  const results = (candidates || []).map((item) => ({ ...item }));
  const blockedIndices = new Set<number>();

  let tmdbOmdbCheckedCount = 0;
  let tmdbOmdbEnrichedCount = 0;
  let tmdbOmdbErrors = 0;
  let budgetExhausted = false;

  const canEnrichNonAnime = Boolean(hasTMDB || omdbApiKey || enableTvmazeFallback);
  const canEnrichAnime = Boolean((hasTMDB && typeof tmdbRequest === "function") || omdbApiKey);

  if (results.length === 0 || maxEnrichItems <= 0 || (!canEnrichNonAnime && !canEnrichAnime)) {
    return {
      items: results,
      blockedCount: 0,
      stats: {
        tmdbOmdbCheckedCount,
        tmdbOmdbEnrichedCount,
        tmdbOmdbErrors,
        budgetExhausted
      }
    };
  }

  const targetIndices: number[] = [];
  for (let i = 0; i < results.length && targetIndices.length < maxEnrichItems; i++) {
    const item = results[i];
    if (item.type === "anime") {
      if (canEnrichAnime) targetIndices.push(i);
    } else if (canEnrichNonAnime) {
      targetIndices.push(i);
    }
  }

  if (targetIndices.length === 0) {
    return {
      items: results,
      blockedCount: 0,
      stats: {
        tmdbOmdbCheckedCount,
        tmdbOmdbEnrichedCount,
        tmdbOmdbErrors,
        budgetExhausted
      }
    };
  }

  const startMs = now();
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, targetIndices.length));

  const runWorker = async (): Promise<void> => {
    while (cursor < targetIndices.length) {
      if (now() - startMs >= budgetMs) {
        budgetExhausted = true;
        return;
      }
      const idx = targetIndices[cursor++];
      const item = results[idx];
      tmdbOmdbCheckedCount++;

      try {
        if (item.type === "anime") {
          const outcome = await withTimeout(
            crossLinkAnimeWithTmdbOmdb(item, {
              tmdbRequest,
              hasTMDB,
              omdbApiKey,
              fetchImpl,
              cache,
              animeFormat: animeFormatById.get(item.id)
            }),
            itemTimeoutMs
          );
          if (outcome.blocked) {
            blockedIndices.add(idx);
          } else {
            results[idx] = outcome.item;
            if (outcome.enriched) tmdbOmdbEnrichedCount++;
          }
        } else {
          const extIds = extractExternalIds(item);
          const resolved = await withTimeout(
            resolveExternalMetadata(
              {
                id: item.id,
                title: item.name,
                originalTitle: item.originalTitle || "",
                year: item.year || "",
                mediaType: item.type === "movie" ? "movie" : "tv",
                imdb_id: extIds.imdb_id,
                tmdb_id: extIds.tmdb_id
              },
              {
                tmdbRequest,
                hasTMDB,
                omdbApiKey,
                fetchImpl,
                cache
              }
            ),
            itemTimeoutMs
          );
          if (resolved.item.isAdult === true) {
            blockedIndices.add(idx);
          } else {
            results[idx] = mergeResolvedNonAnime(item, resolved.item, resolved.providersUsed);
            if (resolved.providersUsed.length > 0) tmdbOmdbEnrichedCount++;
          }
        }
      } catch {
        tmdbOmdbErrors++;
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

  const safeItems = results.filter((_, idx) => !blockedIndices.has(idx));
  return {
    items: safeItems,
    blockedCount: blockedIndices.size,
    stats: {
      tmdbOmdbCheckedCount,
      tmdbOmdbEnrichedCount,
      tmdbOmdbErrors,
      budgetExhausted
    }
  };
}

export interface StremioPipelineOptions {
  existingLibrary?: MediaEntry[];
  ignored?: StremioIgnoredState;
  tmdbRequest?: TmdbRequestFn | null;
  hasTMDB?: boolean;
  omdbApiKey?: string;
  fetchImpl?: FetchLike;
  cache?: MetadataCache;
  animeCache?: AnimeCheckCache;
  anilistChunkSize?: number;
  maxAniListItems?: number;
  anilistTimeoutMs?: number;
  anilistMaxRetryDelayMs?: number;
  tmdbConcurrency?: number;
  maxEnrichItems?: number;
  tmdbItemTimeoutMs?: number;
  tmdbBudgetMs?: number;
  enableTvmazeFallback?: boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export interface StremioPipelineResult {
  items: StremioWatchedItem[];
  blockedCount: number;
  unchangedCount: number;
  stats: StremioPipelineStats;
}

/**
 * 4-Stage Stremio "Scan Now" Enrichment Pipeline:
 * 1. Stage 1 — Local adult filter + diff-only pre-filter (zero API calls for unchanged items).
 * 2. Stage 2 — Batched AniList GraphQL verification + bounded FIFO cache + adult filtering.
 * 3. Stage 3 — Bounded-concurrency TMDB / OMDb cross-link & season enrichment.
 * 4. Stage 4 — Return enriched candidates cleanly aligned for Smart Triage & dedup.
 */
export async function runStremioEnrichmentPipeline(
  rawItems: StremioWatchedItem[],
  options: StremioPipelineOptions = {}
): Promise<StremioPipelineResult> {
  const extractedCount = Array.isArray(rawItems) ? rawItems.length : 0;

  // Stage 1 — Local adult filter + diff-only pre-filter.
  const stage1 = selectChangedStremioCandidates(rawItems || [], {
    existingLibrary: options.existingLibrary,
    ignored: options.ignored
  });

  // Stage 2 — Batched AniList verification first (cached + 429/timeout resilient).
  const stage2 = await verifyCandidatesOnAniList(stage1.candidates, {
    fetchImpl: options.fetchImpl,
    animeCache: options.animeCache,
    chunkSize: options.anilistChunkSize,
    maxAniListItems: options.maxAniListItems,
    timeoutMs: options.anilistTimeoutMs,
    maxRetryDelayMs: options.anilistMaxRetryDelayMs,
    sleep: options.sleep,
    now: options.now
  });

  // Stage 3 — Bounded-concurrency TMDB / OMDb enrichment strictly after Stage 2.
  const stage3 = await enrichCandidatesWithTmdbOmdb(stage2.items, {
    tmdbRequest: options.tmdbRequest,
    hasTMDB: options.hasTMDB,
    omdbApiKey: options.omdbApiKey,
    fetchImpl: options.fetchImpl,
    cache: options.cache,
    concurrency: options.tmdbConcurrency,
    maxEnrichItems: options.maxEnrichItems,
    itemTimeoutMs: options.tmdbItemTimeoutMs,
    budgetMs: options.tmdbBudgetMs,
    enableTvmazeFallback: options.enableTvmazeFallback,
    animeFormatById: stage2.animeFormatById,
    now: options.now
  });

  const blockedExternalCount = stage2.blockedCount + stage3.blockedCount;

  return {
    items: stage3.items,
    blockedCount: stage1.blockedLocalCount + blockedExternalCount,
    unchangedCount: stage1.unchangedCount,
    stats: {
      extractedCount,
      preFilteredUnchangedCount: stage1.unchangedCount,
      blockedLocalCount: stage1.blockedLocalCount,
      blockedExternalCount,
      candidatesCount: stage1.candidates.length,
      ...stage2.stats,
      ...stage3.stats
    }
  };
}
