import zlib from "node:zlib";
import type { RatingSource, SeasonSource, WatchStatus } from "../src/types.ts";
import {
  animeCheckCache,
  clearAnimeCheckCache,
  runStremioEnrichmentPipeline,
  verifyCandidatesOnAniList
} from "./stremioEnricher.ts";

export { animeCheckCache, clearAnimeCheckCache, runStremioEnrichmentPipeline };

const STREMIO_API_BASE = "https://api.strem.io/api";

export const DEFAULT_COMPLETION_THRESHOLD = 0.85;

/**
 * Normalize a user watch-completion threshold (ratio 0.5..0.99 or percent 50..99)
 * into a ratio in [0.5, 0.99]. Defaults to 0.85 (85%).
 */
export function normalizeCompletionThreshold(input?: number): number {
  const num = Number(input);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_COMPLETION_THRESHOLD;
  const ratio = num > 1 ? num / 100 : num;
  if (ratio < 0.5) return 0.5;
  if (ratio > 0.99) return 0.99;
  return Number(ratio.toFixed(4));
}

export interface StremioWatchedItem {
  id: string;
  name: string;
  type: string;
  poster: string | null;
  genres: string[];
  originalLanguage: string;
  watchedCount: number;
  season: number;
  episode: number;
  flaggedWatched: boolean;
  timesWatched: number;
  hasExplicitProgress: boolean;
  isAmbiguousWatched: boolean;
  lastWatched: string | null;
  lastVideoId: string | null;
  imdb_id?: string | null;
  tmdb_id?: string | null;
  anilist_id?: string | null;
  mal_id?: string | null;
  originalTitle?: string;
  year?: string;
  totalEpisodes?: number;
  totalReleasedSeasons?: number;
  seasons?: number;
  seasonSource?: SeasonSource | string;
  airingStatus?: string | null;
  rating?: number | null;
  ratingSource?: RatingSource;
  imdbRating?: number | null;
  tmdbRating?: number | null;
  anilistRating?: number | null;
  malScore?: number | null;
  overview?: string;
  enrichmentSources?: string[];
  completionPercent?: number | null;
  inProgressEpisode?: number;
  inProgressPercent?: number | null;
  addedToLibraryOnly?: boolean;
  currentEpisodeCompleted?: boolean;
  watchStatusHint?: WatchStatus | "";
}

function countSetBits(buf: Buffer): number {
  let count = 0;
  for (let i = 0; i < buf.length; i++) {
    let b = buf[i];
    while (b > 0) {
      b &= b - 1;
      count++;
    }
  }
  return count;
}

export function parseStremioWatchedBitfield(
  watched: unknown
): { watchedCount: number; lastVideoId: string | null } {
  if (typeof watched !== "string" || !watched.trim()) {
    return { watchedCount: 0, lastVideoId: null };
  }
  const parts = watched.trim().split(":");
  if (parts.length < 3) return { watchedCount: 0, lastVideoId: null };
  const b64 = parts[parts.length - 1];
  const lastVideoId = parts.slice(0, -2).join(":") || null;
  if (!b64) return { watchedCount: 0, lastVideoId };
  try {
    const raw = Buffer.from(b64, "base64");
    if (!raw.length) return { watchedCount: 0, lastVideoId };
    let inflated: Buffer;
    try {
      inflated = zlib.inflateSync(raw);
    } catch {
      inflated = zlib.inflateRawSync(raw);
    }
    return { watchedCount: countSetBits(inflated), lastVideoId };
  } catch {
    return { watchedCount: 0, lastVideoId };
  }
}

export function parseSeasonEpisodeFromVideoId(
  videoId: unknown
): { season: number; episode: number } {
  if (typeof videoId !== "string" || !videoId.trim()) return { season: 0, episode: 0 };
  const parts = videoId.trim().split(":");
  if (parts.length >= 3) {
    const ep = Number(parts[parts.length - 1]);
    const season = Number(parts[parts.length - 2]);
    return {
      season: Number.isFinite(season) && season > 0 && season < 200 ? Math.floor(season) : 0,
      episode: Number.isFinite(ep) && ep > 0 && ep < 5000 ? Math.floor(ep) : 0
    };
  }
  return { season: 0, episode: 0 };
}

function decodeHtmlEntities(str: unknown): string {
  return String(str || "")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .trim();
}

const ADDON_GARBAGE_RE = /\b(has been moved|addon|update required|deprecated|install new|server error|not found)\b/i;

function dedupeKey(name: unknown): string {
  return String(name || "")
    .toLowerCase()
    .replace(/\(\d{4}\)/g, " ")
    .replace(/[^a-z0-9\u0600-\u06ff\u3040-\u30ff\u4e00-\u9fff]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export interface ExtractStremioOptions {
  completionThreshold?: number;
}

/**
 * استخراج كل الأعمال التي فتحها أو شاهدها المستخدم (أفلام، مسلسلات، أنمي) من Stremio،
 * بما فيها المضافة للمكتبة بدون مشاهدة (لاحقاً)، مع تطبيق عتبة إكمال الحلقة/الفيلم (افتراضياً 85%).
 */
export function extractStremioWatchedItems(
  rawLibrary: unknown,
  options: ExtractStremioOptions = {}
): StremioWatchedItem[] {
  if (!Array.isArray(rawLibrary)) return [];
  const threshold = normalizeCompletionThreshold(options.completionThreshold);
  const thresholdPct = Math.round(threshold * 100);
  const byTitle = new Map<string, StremioWatchedItem>();

  for (const rawEntry of rawLibrary) {
    if (!rawEntry || typeof rawEntry !== "object") continue;
    const entry = rawEntry as Record<string, unknown>;
    const name = decodeHtmlEntities(typeof entry.name === "string" ? entry.name.trim() : "");
    const id = typeof entry._id === "string" ? entry._id.trim() : "";
    if (!name || !id) continue;
    if (ADDON_GARBAGE_RE.test(name)) continue;

    const type = typeof entry.type === "string" ? entry.type.toLowerCase() : "series";
    const state = entry.state && typeof entry.state === "object"
      ? (entry.state as Record<string, unknown>)
      : {};

    let bitfieldCount = 0;
    let lastVideoId = typeof state.video_id === "string" && state.video_id.trim() ? state.video_id.trim() : null;

    if (typeof state.watched === "string" && state.watched.trim()) {
      const parsed = parseStremioWatchedBitfield(state.watched);
      bitfieldCount = parsed.watchedCount;
      if (parsed.lastVideoId) lastVideoId = parsed.lastVideoId;
    }

    const flagged = Number(state.flaggedWatched) > 0 || state.flaggedWatched === true;
    const times = Number(state.timesWatched) > 0;
    const rawTimeOffset = Math.max(0, Number(state.timeOffset) || 0);
    const rawDuration = Math.max(0, Number(state.duration) || 0);
    const timeOffset = rawTimeOffset > 0;
    const completionPercent =
      rawDuration > 0 && rawTimeOffset > 0
        ? Math.min(100, Math.round((rawTimeOffset / rawDuration) * 100))
        : null;
    const inStremioLibrary = entry.removed !== true && entry.temp !== true;

    const hasVideoOpened = Boolean(lastVideoId);
    const hasLastWatched = typeof state.lastWatched === "string" && Boolean(state.lastWatched.trim());
    const stateEp = Number(state.episode) > 0 ? Math.floor(Number(state.episode)) : 0;
    const stateSeason = Number(state.season) > 0 ? Math.floor(Number(state.season)) : 0;
    const { season: videoSeason, episode: videoEp } = parseSeasonEpisodeFromVideoId(lastVideoId);
    const hasBitfieldWatched = bitfieldCount > 0;
    let hasExplicitProgress = hasBitfieldWatched || timeOffset || stateEp > 0 || videoEp > 0;
    let isAmbiguousWatched = (flagged || times || hasLastWatched) && !hasExplicitProgress;

    const anyWatchActivity =
      bitfieldCount > 0 || flagged || times || timeOffset || hasVideoOpened || hasLastWatched || stateEp > 0;

    let season = stateSeason || videoSeason || (type === "movie" ? 0 : 1);
    let episode = type === "movie" ? 0 : Math.max(videoEp, stateEp, 0);
    let watchedCount = bitfieldCount;
    let addedToLibraryOnly = false;
    let currentEpisodeCompleted = false;
    let inProgressEpisode = 0;
    let inProgressPercent: number | null = null;
    let watchStatusHint: WatchStatus | "" = "";

    if (!anyWatchActivity) {
      if (!inStremioLibrary) continue;
      addedToLibraryOnly = true;
      watchedCount = 0;
      season = type === "movie" ? 0 : 1;
      episode = 0;
      hasExplicitProgress = false;
      isAmbiguousWatched = false;
      watchStatusHint = "planned";
    } else if (type === "movie") {
      season = 0;
      episode = 0;
      if (flagged || times || hasBitfieldWatched) {
        watchedCount = Math.max(bitfieldCount, 1);
        currentEpisodeCompleted = true;
        watchStatusHint = "completed";
      } else if (completionPercent !== null) {
        if (completionPercent >= thresholdPct) {
          watchedCount = 1;
          currentEpisodeCompleted = true;
          watchStatusHint = "completed";
          hasExplicitProgress = true;
          isAmbiguousWatched = false;
          inProgressPercent = null;
        } else if (completionPercent >= 10) {
          watchedCount = 0;
          currentEpisodeCompleted = false;
          watchStatusHint = "watching";
          hasExplicitProgress = true;
          isAmbiguousWatched = false;
          inProgressPercent = completionPercent;
        } else {
          watchedCount = 0;
          currentEpisodeCompleted = false;
          watchStatusHint = "planned";
          hasExplicitProgress = false;
          isAmbiguousWatched = false;
          inProgressPercent = completionPercent;
          addedToLibraryOnly = inStremioLibrary;
        }
      } else {
        watchedCount = Math.max(bitfieldCount, 1);
      }
    } else {
      if (completionPercent !== null && videoEp > 0) {
        if (completionPercent >= thresholdPct) {
          episode = Math.max(videoEp, stateEp);
          watchedCount = Math.max(bitfieldCount, episode);
          currentEpisodeCompleted = true;
          inProgressEpisode = 0;
          inProgressPercent = null;
          watchStatusHint = "watching";
          hasExplicitProgress = true;
          isAmbiguousWatched = false;
        } else {
          const completedPriorEp = Math.max(0, videoEp - 1);
          episode = Math.max(completedPriorEp, stateEp > 0 && stateEp < videoEp ? stateEp : 0);
          watchedCount = Math.max(bitfieldCount, episode);
          currentEpisodeCompleted = false;
          inProgressEpisode = videoEp;
          inProgressPercent = completionPercent;
          if (watchedCount === 0 && episode === 0) {
            watchStatusHint = completionPercent < 15 ? "planned" : "watching";
            hasExplicitProgress = completionPercent >= 15;
            isAmbiguousWatched = false;
          } else {
            watchStatusHint = "watching";
            hasExplicitProgress = true;
            isAmbiguousWatched = false;
          }
        }
      } else {
        watchedCount = Math.max(bitfieldCount, videoEp, stateEp, hasExplicitProgress ? 1 : 0);
      }
    }

    const meta = entry.meta && typeof entry.meta === "object"
      ? (entry.meta as Record<string, unknown>)
      : {};
    const rawGenres = Array.isArray(entry.genres)
      ? entry.genres
      : Array.isArray(entry.genre)
        ? entry.genre
        : Array.isArray(meta.genres)
          ? meta.genres
          : [];
    const genres = rawGenres.map((g) => String(g || "").trim()).filter(Boolean);
    const originalLanguage = String(
      entry.originalLanguage || entry.original_language || entry.language || entry.lang || meta.originalLanguage || ""
    ).trim().toLowerCase();

    const candidate: StremioWatchedItem = {
      id,
      name,
      type,
      poster: typeof entry.poster === "string" && entry.poster.trim() ? entry.poster.trim() : null,
      genres,
      originalLanguage,
      watchedCount,
      season,
      episode,
      flaggedWatched: flagged,
      timesWatched: Number(state.timesWatched) || 0,
      hasExplicitProgress,
      isAmbiguousWatched,
      lastWatched: hasLastWatched ? (state.lastWatched as string) : null,
      lastVideoId,
      ...(completionPercent !== null ? { completionPercent } : {}),
      ...(inProgressEpisode > 0 ? { inProgressEpisode } : {}),
      ...(inProgressPercent !== null ? { inProgressPercent } : {}),
      ...(addedToLibraryOnly ? { addedToLibraryOnly: true } : {}),
      ...(completionPercent !== null || currentEpisodeCompleted ? { currentEpisodeCompleted } : {}),
      ...(watchStatusHint ? { watchStatusHint } : {})
    };

    const key = dedupeKey(name) || id.toLowerCase();
    const existing = byTitle.get(key);
    if (!existing) {
      byTitle.set(key, candidate);
    } else {
      const existingTs = existing.lastWatched ? Date.parse(existing.lastWatched) || 0 : 0;
      const candTs = candidate.lastWatched ? Date.parse(candidate.lastWatched) || 0 : 0;
      const newer = candTs > existingTs ? candidate : existing;
      const mergedHasProgress = Boolean(existing.hasExplicitProgress || candidate.hasExplicitProgress);
      const mergedWatched = Math.max(existing.watchedCount, candidate.watchedCount);
      const mergedEp = Math.max(existing.episode || 0, candidate.episode || 0);
      const mergedLibOnly = Boolean(
        existing.addedToLibraryOnly && candidate.addedToLibraryOnly && mergedWatched === 0 && mergedEp === 0
      );
      byTitle.set(key, {
        ...existing,
        type: existing.type === "anime" || candidate.type === "anime" ? "anime" : existing.type,
        poster: existing.poster || candidate.poster,
        genres: existing.genres?.length ? existing.genres : candidate.genres,
        originalLanguage: existing.originalLanguage || candidate.originalLanguage,
        watchedCount: mergedWatched,
        season: Math.max(existing.season || 0, candidate.season || 0),
        episode: mergedEp,
        flaggedWatched: Boolean(existing.flaggedWatched || candidate.flaggedWatched),
        timesWatched: Math.max(existing.timesWatched || 0, candidate.timesWatched || 0),
        hasExplicitProgress: mergedHasProgress,
        isAmbiguousWatched: !mergedHasProgress && !mergedLibOnly && Boolean(existing.isAmbiguousWatched || candidate.isAmbiguousWatched),
        lastWatched: newer.lastWatched,
        lastVideoId: newer.lastVideoId,
        ...(newer.completionPercent !== undefined ? { completionPercent: newer.completionPercent } : {}),
        ...(newer.inProgressEpisode !== undefined ? { inProgressEpisode: newer.inProgressEpisode } : {}),
        ...(newer.inProgressPercent !== undefined ? { inProgressPercent: newer.inProgressPercent } : {}),
        ...(mergedLibOnly ? { addedToLibraryOnly: true } : { addedToLibraryOnly: undefined }),
        ...(existing.currentEpisodeCompleted || candidate.currentEpisodeCompleted
          ? { currentEpisodeCompleted: true }
          : {}),
        ...(newer.watchStatusHint ? { watchStatusHint: newer.watchStatusHint } : {})
      });
    }
  }

  const results = [...byTitle.values()];
  results.sort((a, b) => {
    const ta = a.lastWatched ? Date.parse(a.lastWatched) || 0 : 0;
    const tb = b.lastWatched ? Date.parse(b.lastWatched) || 0 : 0;
    return tb - ta;
  });

  return results;
}

export async function enrichStremioAnimeTypes(items: StremioWatchedItem[]): Promise<StremioWatchedItem[]> {
  if (!Array.isArray(items) || items.length === 0) return items;
  const { items: verified } = await verifyCandidatesOnAniList(items, { maxAniListItems: 25 });
  return verified;
}

async function postStremio(endpoint: string, payload: Record<string, unknown>): Promise<Record<string, unknown> | unknown[] | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`${STREMIO_API_BASE}/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const data = (await res.json().catch(() => null)) as {
      error?: { message?: string };
      result?: Record<string, unknown> | unknown[];
    } | null;
    if (!res.ok) throw new Error(data?.error?.message || `Stremio HTTP ${res.status}`);
    if (data?.error) throw new Error(data.error.message || "Stremio auth error");
    return data?.result;
  } finally {
    clearTimeout(timer);
  }
}

export async function loginStremio(
  email: string,
  password: string
): Promise<{ authKey: string; email: string }> {
  const result = (await postStremio("login", {
    type: "Auth",
    email: email.trim(),
    password,
    facebook: false
  })) as { authKey?: string; user?: { email?: string } } | undefined;
  const authKey = typeof result?.authKey === "string" ? result.authKey.trim() : "";
  if (!authKey) throw new Error("لم يُرجع Stremio مفتاح جلسة صالح.");
  return { authKey, email: result?.user?.email || email.trim() };
}

export async function fetchStremioWatchedLibrary(
  authKey: string,
  options: ExtractStremioOptions = {}
): Promise<StremioWatchedItem[]> {
  const result = await postStremio("datastoreGet", {
    type: "DatastoreGet",
    authKey: authKey.trim(),
    collection: "libraryItem",
    ids: [],
    all: true
  });
  return extractStremioWatchedItems(result, options);
}
