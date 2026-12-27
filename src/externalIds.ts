// Pure shared canonical external-ID extraction, cross-source deduplication, and merging helpers.
// Zero DOM/Node-only globals so both server/ and src/ can import directly.

import {
  enforceSeasonAwareStatus,
  isEpisodicMediaType,
  normalizeCompletedSeasonNumbers
} from "./seasonAwareness.ts";
import type {
  CrossSourceDuplicateResult,
  ExternalIds,
  MediaEntry,
  StagingCandidate
} from "./types.ts";

type MediaLike = Partial<MediaEntry> & Partial<StagingCandidate> & {
  proposedWatched?: number;
};

const DIGIT_RE = /^\d+$/;
const IMDB_RE = /^(tt\d{6,10})$/i;
const IMDB_ANY_RE = /(tt\d{6,10})/i;

const cleanDigits = (val: unknown): string | null => {
  if (val === null || val === undefined || val === "") return null;
  const s = String(val).trim();
  return DIGIT_RE.test(s) ? s : null;
};

const cleanImdb = (val: unknown): string | null => {
  if (val === null || val === undefined || val === "") return null;
  const s = String(val).trim();
  const exact = s.match(IMDB_RE);
  return exact ? exact[1].toLowerCase() : null;
};

export function extractAnilistId(item: MediaLike | null | undefined = {}): string | null {
  if (!item || typeof item !== "object") return null;
  const direct = cleanDigits(item.anilist_id ?? item.anilistId);
  if (direct) return direct;
  const idStr = String(item.id || "").trim();
  const m = idStr.match(/^anilist(?:-manga)?:(\d+)$/i);
  if (m?.[1]) return m[1];
  const prov = String(item.provider || item.source || "").toLowerCase();
  if ((prov === "anilist" || prov === "anilist-manga") && cleanDigits(item.sourceId)) {
    return cleanDigits(item.sourceId);
  }
  return null;
}

export function extractExternalIds(item: MediaLike | null | undefined = {}): ExternalIds {
  if (!item || typeof item !== "object") {
    return { mal_id: null, tmdb_id: null, imdb_id: null, comicvine_id: null };
  }
  const idStr = String(item.id || "").trim();
  const prov = String(item.provider || item.source || "").toLowerCase();
  const sourceDigits = cleanDigits(item.sourceId);

  let mal_id = cleanDigits(item.mal_id);
  if (!mal_id) {
    const m = idStr.match(/^(?:jikan|mal)[-:](\d+)$/i) || idStr.match(/^(?:jikan-manga|mal-manga):(\d+)$/i);
    if (m?.[1]) mal_id = m[1];
    else if ((prov === "jikan" || prov === "jikan-manga") && sourceDigits) mal_id = sourceDigits;
  }

  let tmdb_id = cleanDigits(item.tmdb_id);
  if (!tmdb_id) {
    const m = idStr.match(/^tmdb(?:-(?:movie|tv)-|:)(\d+)$/i);
    if (m?.[1]) tmdb_id = m[1];
    else if (prov === "tmdb" && sourceDigits) tmdb_id = sourceDigits;
  }

  let imdb_id = cleanImdb(item.imdb_id || item.imdbId);
  if (!imdb_id) {
    const m = idStr.match(IMDB_ANY_RE);
    if (m?.[1]) imdb_id = m[1].toLowerCase();
  }

  let comicvine_id = cleanDigits(item.comicvine_id);
  if (!comicvine_id) {
    const m = idStr.match(/^comicvine:(\d+)$/i);
    if (m?.[1]) comicvine_id = m[1];
    else if (prov === "comicvine" && sourceDigits) comicvine_id = sourceDigits;
  }

  return { mal_id, tmdb_id, imdb_id, comicvine_id };
}

export function withExternalIds<T extends MediaLike>(item: T): T {
  if (!item || typeof item !== "object") return item;
  const ids = extractExternalIds(item);
  const anilist_id = extractAnilistId(item);
  const next: MediaLike = { ...item };
  if (ids.mal_id) next.mal_id = ids.mal_id;
  if (ids.tmdb_id) next.tmdb_id = ids.tmdb_id;
  if (ids.imdb_id) {
    next.imdb_id = ids.imdb_id;
    next.imdbId = ids.imdb_id;
  }
  if (ids.comicvine_id) next.comicvine_id = ids.comicvine_id;
  if (anilist_id) next.anilist_id = anilist_id;
  return next as T;
}

export function getExternalIdKeys(item: MediaLike | null | undefined): string[] {
  if (!item || typeof item !== "object") return [];
  const ids = extractExternalIds(item);
  const anilist_id = extractAnilistId(item);
  const mediaType = String(item.mediaType || item.category || "").toLowerCase();
  const keys: string[] = [];
  if (ids.imdb_id) keys.push(`imdb:${ids.imdb_id}`);
  if (ids.tmdb_id) keys.push(`tmdb:${mediaType === "movie" ? "movie" : "tv"}:${ids.tmdb_id}`);
  if (anilist_id) keys.push(`anilist:${mediaType === "manga" ? "manga" : "anime"}:${anilist_id}`);
  if (ids.mal_id) keys.push(`mal:${mediaType === "manga" ? "manga" : "anime"}:${ids.mal_id}`);
  if (ids.comicvine_id) keys.push(`comicvine:${ids.comicvine_id}`);
  if (item.id !== undefined && item.id !== null && String(item.id).trim() !== "") {
    keys.push(`id:${String(item.id).trim()}`);
  }
  return keys;
}

export function findDuplicateEntry<T extends MediaLike>(
  collection: T[] = [],
  candidate: MediaLike | null | undefined
): T | null {
  if (!Array.isArray(collection) || !candidate) return null;
  const candKeys = new Set(getExternalIdKeys(candidate));
  if (!candKeys.size) return null;
  for (const entry of collection) {
    const keys = getExternalIdKeys(entry);
    for (const key of keys) {
      if (candKeys.has(key)) return entry;
    }
  }
  return null;
}

export function normalizeTitleForDedup(val: unknown = ""): string {
  return String(val || "")
    .replace(/\((?:19|20)\d{2}\)/g, " ")
    .replace(/\[(?:19|20)\d{2}\]/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff\u3040-\u30ff\u4e00-\u9fff]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractReleaseYear(item: MediaLike | null | undefined = {}): string {
  if (!item || typeof item !== "object") return "";
  const candidates = [
    item.year,
    item.releaseYear,
    item.seasonYear,
    item.startDate?.year
  ];
  for (const c of candidates) {
    const m = String(c || "").match(/\b(19\d{2}|20\d{2})\b/);
    if (m) return m[1];
  }
  const titleMatch = String(item.title || item.name || "").match(/\(((?:19|20)\d{2})\)/);
  return titleMatch ? titleMatch[1] : "";
}

function areTypesCompatibleForCrossDedup(typeA: unknown = "", typeB: unknown = ""): boolean {
  const norm = (t: unknown) => {
    const s = String(t || "").toLowerCase().trim();
    return s === "series" ? "tv" : s;
  };
  const a = norm(typeA);
  const b = norm(typeB);
  if (!a || !b) return true;
  if (a === b) return true;
  if (a === "manga" || b === "manga" || a === "comic" || b === "comic") return false;
  if ((a === "anime" && b === "tv") || (a === "tv" && b === "anime")) return true;
  return false;
}

function hasConflictingExternalIds(entry: MediaLike, candidate: MediaLike): boolean {
  const aIds = extractExternalIds(entry);
  const bIds = extractExternalIds(candidate);
  const aAl = extractAnilistId(entry);
  const bAl = extractAnilistId(candidate);
  if (aIds.imdb_id && bIds.imdb_id && aIds.imdb_id !== bIds.imdb_id) return true;
  if (aIds.tmdb_id && bIds.tmdb_id && aIds.tmdb_id !== bIds.tmdb_id) return true;
  if (aAl && bAl && aAl !== bAl) return true;
  if (aIds.mal_id && bIds.mal_id && aIds.mal_id !== bIds.mal_id) return true;
  if (aIds.comicvine_id && bIds.comicvine_id && aIds.comicvine_id !== bIds.comicvine_id) return true;
  return false;
}

/**
 * Two-step cross-source duplicate detection:
 * 1. Exact ID match (imdb_id, tmdb_id, anilist_id, mal_id, comicvine_id, id)
 * 2. Normalized title + release year match (e.g. Stremio vs. AniList)
 */
export function findCrossSourceDuplicate<T extends MediaLike>(
  collection: T[] = [],
  candidate: MediaLike | null | undefined,
  { allowMissingYear = false }: { allowMissingYear?: boolean } = {}
): CrossSourceDuplicateResult<T> | null {
  if (!Array.isArray(collection) || !candidate) return null;

  const idMatch = findDuplicateEntry(collection, candidate);
  if (idMatch) {
    return { match: idMatch, index: collection.indexOf(idMatch), matchedBy: "id" };
  }

  const candTitles = new Set(
    [candidate.title, candidate.name, candidate.originalTitle]
      .map(normalizeTitleForDedup)
      .filter((s) => s.length >= 2)
  );
  if (!candTitles.size) return null;

  const candYear = extractReleaseYear(candidate);
  const candType = String(candidate.mediaType || candidate.category || "").toLowerCase();

  // Pass 1: strict normalized title + exact 4-digit release year
  if (candYear) {
    for (let i = 0; i < collection.length; i++) {
      const entry = collection[i];
      if (!entry || !areTypesCompatibleForCrossDedup(entry.mediaType || entry.category, candType)) continue;
      if (hasConflictingExternalIds(entry, candidate)) continue;
      const entryYear = extractReleaseYear(entry);
      if (entryYear !== candYear) continue;
      const entryTitles = [entry.title, entry.name, entry.originalTitle]
        .map(normalizeTitleForDedup)
        .filter((s) => s.length >= 2);
      if (entryTitles.some((t) => candTitles.has(t))) {
        return { match: entry, index: i, matchedBy: "title+year" };
      }
    }
  }

  // Pass 2: optional title-only match when at least one side has no release year
  if (allowMissingYear) {
    for (let i = 0; i < collection.length; i++) {
      const entry = collection[i];
      if (!entry || !areTypesCompatibleForCrossDedup(entry.mediaType || entry.category, candType)) continue;
      if (hasConflictingExternalIds(entry, candidate)) continue;
      const entryYear = extractReleaseYear(entry);
      if (candYear && entryYear && candYear !== entryYear) continue;
      const entryTitles = [entry.title, entry.name, entry.originalTitle]
        .map(normalizeTitleForDedup)
        .filter((s) => s.length >= 4);
      if (entryTitles.some((t) => candTitles.has(t))) {
        return { match: entry, index: i, matchedBy: "title" };
      }
    }
  }

  return null;
}

const isNonEmpty = (val: unknown): boolean => {
  if (val === undefined || val === null || val === "") return false;
  if (Array.isArray(val)) return val.length > 0;
  return true;
};

const validScore = (val: unknown): number | null => {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Number(n.toFixed(1)) : null;
};

const METADATA_FIELDS = [
  "ratingSource",
  "malScore",
  "imdbRating",
  "tmdbRating",
  "anilistRating",
  "voteCount",
  "trailer",
  "overview",
  "shortIntro",
  "fullPlot",
  "deck",
  "description",
  "background",
  "poster",
  "backdrop",
  "genres",
  "themes",
  "studios",
  "authors",
  "url",
  "malUrl",
  "status",
  "airingStatus",
  "episodes",
  "volumes",
  "seasons",
  "totalReleasedSeasons",
  "seasonSource",
  "runtime",
  "network",
  "year",
  "originalTitle",
  "lastSyncedAt"
] as const;

export function mergeMediaRecord<T extends MediaLike = MediaEntry>(
  existing: MediaLike | null | undefined,
  incoming: MediaLike | null | undefined,
  { preserveUserFields = true }: { preserveUserFields?: boolean } = {}
): T {
  if (!existing) return withExternalIds(incoming || {}) as T;
  if (!incoming) return withExternalIds(existing) as T;

  const a = withExternalIds(existing);
  const b = withExternalIds(incoming);
  const merged: MediaLike = {
    ...a,
    id: a.id || b.id,
    mediaType: a.mediaType || b.mediaType || "tv"
  };

  for (const idKey of ["mal_id", "tmdb_id", "imdb_id", "comicvine_id", "anilist_id"] as const) {
    const val = a[idKey] || b[idKey];
    if (val) merged[idKey] = val;
  }
  if (merged.imdb_id) merged.imdbId = merged.imdb_id;

  const bRec = b as Record<string, unknown>;
  const mergedRec = merged as Record<string, unknown>;

  for (const field of METADATA_FIELDS) {
    if (field === "voteCount") {
      const nextVotes = Math.max(Number(a.voteCount || 0), Number(b.voteCount || 0));
      if (nextVotes > 0) merged.voteCount = nextVotes;
      continue;
    }
    if (isNonEmpty(bRec[field])) {
      if (
        field === "overview" &&
        isNonEmpty(a.overview) &&
        String(b.overview).length < 40 &&
        String(a.overview).length >= 40
      ) {
        continue;
      }
      if (field === "poster" && isNonEmpty(a.poster) && !b.poster) {
        continue;
      }
      mergedRec[field] = bRec[field];
    }
  }

  // Canonical rating priority: IMDb for movie/tv, MAL for anime/manga, else positive rating.
  const mediaType = merged.mediaType;
  const imdb = validScore(merged.imdbRating);
  const tmdb = validScore(merged.tmdbRating);
  const mal = validScore(merged.malScore);
  const bRating = validScore(b.rating);
  const aRating = validScore(a.rating);

  if (mediaType === "movie" || mediaType === "tv") {
    if (imdb !== null) {
      merged.rating = imdb;
      merged.ratingSource = "IMDb";
    } else if (tmdb !== null) {
      merged.rating = tmdb;
      merged.ratingSource = "TMDB";
    } else if (bRating !== null) {
      merged.rating = bRating;
      if (isNonEmpty(b.ratingSource)) merged.ratingSource = b.ratingSource;
    } else if (aRating !== null) {
      merged.rating = aRating;
    }
  } else if (mediaType === "anime" || mediaType === "manga") {
    if (mal !== null) {
      merged.rating = mal;
      merged.ratingSource = "MAL";
    } else if (bRating !== null) {
      merged.rating = bRating;
      if (isNonEmpty(b.ratingSource)) merged.ratingSource = b.ratingSource;
    } else if (aRating !== null) {
      merged.rating = aRating;
    }
  } else {
    if (bRating !== null) merged.rating = bRating;
    else if (aRating !== null) merged.rating = aRating;
  }

  if (preserveUserFields) {
    if (a.watchStatus !== undefined) merged.watchStatus = a.watchStatus;
    if (a.currentEpisode !== undefined) merged.currentEpisode = a.currentEpisode;
    if (a.userScore !== undefined) merged.userScore = a.userScore;
    if (a.notes !== undefined) merged.notes = a.notes;
    if (a.plannedNextRelease !== undefined) merged.plannedNextRelease = a.plannedNextRelease;
    if (a.addedAt !== undefined) merged.addedAt = a.addedAt;
    const existingTotal = Number(a.totalEpisodes || 0);
    const incomingTotal = Number(b.episodes || b.totalEpisodes || 0);
    merged.totalEpisodes = existingTotal > 0 ? Math.max(existingTotal, incomingTotal) : (incomingTotal || 0);
  }

  return merged as T;
}

export function compareWatchProgress(a: MediaLike = {}, b: MediaLike = {}): number {
  const type = a.mediaType || a.category || b.mediaType || b.category || "tv";
  if (!isEpisodicMediaType(type)) {
    const epA = Math.max(0, Number(a.currentEpisode ?? a.episode ?? a.watchedCount ?? a.proposedWatched ?? 0) || 0);
    const epB = Math.max(0, Number(b.currentEpisode ?? b.episode ?? b.watchedCount ?? b.proposedWatched ?? 0) || 0);
    return epA - epB;
  }

  const compA = normalizeCompletedSeasonNumbers(a).length;
  const compB = normalizeCompletedSeasonNumbers(b).length;
  const sA = Math.max(1, Number(a.currentSeason ?? a.season ?? (compA > 0 ? compA : 1)) || 1);
  const sB = Math.max(1, Number(b.currentSeason ?? b.season ?? (compB > 0 ? compB : 1)) || 1);
  const eA = Math.max(0, Number(a.currentEpisode ?? a.episode ?? a.watchedCount ?? a.proposedWatched ?? 0) || 0);
  const eB = Math.max(0, Number(b.currentEpisode ?? b.episode ?? b.watchedCount ?? b.proposedWatched ?? 0) || 0);

  const effectiveSA = Math.max(sA, compA);
  const effectiveSB = Math.max(sB, compB);
  if (effectiveSA !== effectiveSB) return effectiveSA - effectiveSB;
  if (sA !== sB) return sA - sB;
  if (eA !== eB) return eA - eB;
  return compA - compB;
}

/**
 * Merges a cross-source duplicate into an existing ledger entry:
 * - Preserves highest watched (season, episode) progress
 * - Unions completed seasons & keeps max totalReleasedSeasons
 * - Preserves user-corrected media type (userCorrectedType)
 * - Enforces season-aware partial completion status
 */
export function mergeCrossSourceEntry<T extends MediaLike = MediaEntry>(
  existing: MediaLike | null | undefined,
  incoming: MediaLike | null | undefined,
  { now = new Date().toISOString() }: { now?: string } = {}
): T {
  if (!existing) return enforceSeasonAwareStatus(withExternalIds(incoming || {})) as T;
  if (!incoming) return enforceSeasonAwareStatus(withExternalIds(existing)) as T;

  const base = mergeMediaRecord<MediaLike>(existing, incoming, { preserveUserFields: true });

  let resolvedType: string;
  let userCorrectedType = false;
  if (incoming.userCorrectedType) {
    resolvedType = String(incoming.category || incoming.mediaType || existing.mediaType || "tv");
    userCorrectedType = true;
  } else if (existing.userCorrectedType) {
    resolvedType = String(existing.mediaType || existing.category || "tv");
    userCorrectedType = true;
  } else {
    resolvedType = String(existing.mediaType || existing.category || incoming.category || incoming.mediaType || "tv");
  }

  const isEpisodic = isEpisodicMediaType(resolvedType);
  const completedUnion = Array.from(
    new Set([
      ...normalizeCompletedSeasonNumbers(existing),
      ...normalizeCompletedSeasonNumbers(incoming)
    ])
  ).sort((a, b) => a - b);

  const totalReleasedSeasons = Math.max(
    Number(existing.totalReleasedSeasons || existing.seasons || 0) || 0,
    Number(incoming.totalReleasedSeasons || incoming.seasons || 0) || 0
  );

  const sExist = Math.max(1, Number(existing.currentSeason ?? existing.season ?? 1) || 1);
  const sIn = Math.max(1, Number(incoming.currentSeason ?? incoming.season ?? 1) || 1);
  const epExist = Math.max(0, Number(existing.currentEpisode ?? existing.episode ?? 0) || 0);
  const epIn = Math.max(
    0,
    Number(incoming.currentEpisode ?? incoming.episode ?? incoming.proposedWatched ?? incoming.watchedCount ?? 0) || 0
  );

  let currentSeason = sExist;
  let currentEpisode = epExist;
  if (!isEpisodic) {
    currentSeason = 0;
    currentEpisode = Math.max(epExist, epIn);
  } else if (sIn > sExist) {
    currentSeason = sIn;
    currentEpisode = epIn;
  } else if (sExist > sIn) {
    currentSeason = sExist;
    currentEpisode = epExist;
  } else {
    currentSeason = sExist;
    currentEpisode = Math.max(epExist, epIn);
  }

  const totalEpisodes = Math.max(
    Number(existing.totalEpisodes || 0) || 0,
    Number(incoming.totalEpisodes || incoming.episodes || 0) || 0,
    currentEpisode
  );

  const statusA = String(existing.watchStatus || "").toLowerCase();
  const statusB = String(incoming.watchStatus || incoming.proposedStatus || "").toLowerCase();
  let mergedStatus = "planned";
  if (isEpisodic && sIn > sExist && statusB === "watching") {
    mergedStatus = "watching";
  } else if (isEpisodic && sExist > sIn && statusA === "watching") {
    mergedStatus = "watching";
  } else if (statusA === "completed" || statusB === "completed") {
    mergedStatus = "completed";
  } else if (statusA === "watching" || statusB === "watching" || currentEpisode > 0) {
    mergedStatus = "watching";
  } else if (statusA || statusB) {
    mergedStatus = statusA || statusB;
  }

  const remainingSeasonsStatus =
    existing.remainingSeasonsStatus === "planned" || incoming.remainingSeasonsStatus === "planned"
      ? (statusA === "watching" || statusB === "watching" ? "watching" : "planned")
      : (existing.remainingSeasonsStatus || incoming.remainingSeasonsStatus || "watching");

  return enforceSeasonAwareStatus({
    ...base,
    mediaType: resolvedType,
    category: resolvedType,
    ...(userCorrectedType ? { userCorrectedType: true } : {}),
    year: existing.year || incoming.year || extractReleaseYear(existing) || extractReleaseYear(incoming) || "",
    poster: existing.poster || incoming.poster || "",
    genres: Array.isArray(existing.genres) && existing.genres.length ? existing.genres : (incoming.genres || []),
    userScore: Number(existing.userScore || 0) || Number(incoming.userScore || 0),
    watchStatus: mergedStatus,
    remainingSeasonsStatus,
    ...(isEpisodic ? { currentSeason } : {}),
    currentEpisode,
    totalEpisodes,
    ...(completedUnion.length > 0 ? { completedSeasonNumbers: completedUnion, completedSeasons: completedUnion.length } : {}),
    ...(totalReleasedSeasons > 0 ? { totalReleasedSeasons, seasons: totalReleasedSeasons } : {}),
    updatedAt: now
  }) as T;
}

export function dedupeByExternalIds<T extends MediaLike>(
  items: T[] = [],
  { preserveUserFields = false }: { preserveUserFields?: boolean } = {}
): T[] {
  const result: T[] = [];
  const keyToIndex = new Map<string, number>();

  for (const rawItem of Array.isArray(items) ? items : []) {
    if (!rawItem || typeof rawItem !== "object") continue;
    const item = withExternalIds(rawItem);
    const keys = getExternalIdKeys(item);
    let matchedIdx = -1;
    for (const key of keys) {
      if (keyToIndex.has(key)) {
        matchedIdx = keyToIndex.get(key) ?? -1;
        break;
      }
    }

    if (matchedIdx >= 0) {
      const merged = mergeMediaRecord<T>(result[matchedIdx], item, { preserveUserFields });
      result[matchedIdx] = merged;
      for (const k of getExternalIdKeys(merged)) {
        keyToIndex.set(k, matchedIdx);
      }
    } else {
      const idx = result.length;
      result.push(item);
      for (const k of keys) {
        keyToIndex.set(k, idx);
      }
    }
  }

  return result;
}
