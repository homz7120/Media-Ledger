import zlib from "node:zlib";

const STREMIO_API_BASE = "https://api.strem.io/api";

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
  [key: string]: unknown;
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

/**
 * استخراج كل الأعمال التي فتحها أو شاهدها المستخدم (أفلام، مسلسلات، أنمي) من Stremio،
 * حتى لو لم يُضفها للمكتبة (temp/removed) أو شاهد جزءاً فقط من الحلقة بدون علامة صح.
 */
export function extractStremioWatchedItems(rawLibrary: unknown): StremioWatchedItem[] {
  if (!Array.isArray(rawLibrary)) return [];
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

    let watchedCount = 0;
    let lastVideoId = typeof state.video_id === "string" && state.video_id.trim() ? state.video_id.trim() : null;

    if (typeof state.watched === "string" && state.watched.trim()) {
      const parsed = parseStremioWatchedBitfield(state.watched);
      watchedCount = parsed.watchedCount;
      if (parsed.lastVideoId) lastVideoId = parsed.lastVideoId;
    }

    const flagged = Number(state.flaggedWatched) > 0 || state.flaggedWatched === true;
    const times = Number(state.timesWatched) > 0;
    const timeOffset = Number(state.timeOffset) > 0;
    const hasVideoOpened = Boolean(lastVideoId);
    const hasLastWatched = typeof state.lastWatched === "string" && Boolean(state.lastWatched.trim());
    const stateEp = Number(state.episode) > 0 ? Math.floor(Number(state.episode)) : 0;
    const stateSeason = Number(state.season) > 0 ? Math.floor(Number(state.season)) : 0;
    const { season: videoSeason, episode: videoEp } = parseSeasonEpisodeFromVideoId(lastVideoId);
    const hasBitfieldWatched = watchedCount > 0;
    const hasExplicitProgress = hasBitfieldWatched || timeOffset || stateEp > 0 || videoEp > 0;
    const isAmbiguousWatched = (flagged || times || hasLastWatched) && !hasExplicitProgress;

    const anyWatchActivity =
      watchedCount > 0 || flagged || times || timeOffset || hasVideoOpened || hasLastWatched || stateEp > 0;

    if (!anyWatchActivity) continue;

    const season = stateSeason || videoSeason || (type === "movie" ? 0 : 1);
    const episode = type === "movie" ? 0 : Math.max(videoEp, stateEp, 0);

    if (type === "movie") {
      watchedCount = Math.max(watchedCount, 1);
    } else {
      watchedCount = Math.max(watchedCount, videoEp, stateEp, hasExplicitProgress ? 1 : 0);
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
      lastVideoId
    };

    const key = dedupeKey(name) || id.toLowerCase();
    const existing = byTitle.get(key);
    if (!existing) {
      byTitle.set(key, candidate);
    } else {
      const existingTs = existing.lastWatched ? Date.parse(existing.lastWatched) || 0 : 0;
      const candTs = candidate.lastWatched ? Date.parse(candidate.lastWatched) || 0 : 0;
      const mergedHasProgress = Boolean(existing.hasExplicitProgress || candidate.hasExplicitProgress);
      byTitle.set(key, {
        ...existing,
        type: existing.type === "anime" || candidate.type === "anime" ? "anime" : existing.type,
        poster: existing.poster || candidate.poster,
        genres: existing.genres?.length ? existing.genres : candidate.genres,
        originalLanguage: existing.originalLanguage || candidate.originalLanguage,
        watchedCount: Math.max(existing.watchedCount, candidate.watchedCount),
        season: Math.max(existing.season || 0, candidate.season || 0),
        episode: Math.max(existing.episode || 0, candidate.episode || 0),
        flaggedWatched: Boolean(existing.flaggedWatched || candidate.flaggedWatched),
        timesWatched: Math.max(existing.timesWatched || 0, candidate.timesWatched || 0),
        hasExplicitProgress: mergedHasProgress,
        isAmbiguousWatched: !mergedHasProgress && Boolean(existing.isAmbiguousWatched || candidate.isAmbiguousWatched),
        lastWatched: candTs > existingTs ? candidate.lastWatched : existing.lastWatched,
        lastVideoId: candTs > existingTs ? candidate.lastVideoId : existing.lastVideoId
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

interface AnimeCheckEntry {
  isAnime: boolean;
  poster: string | null;
}

const MAX_ANIME_CHECK_CACHE = 500;
const animeCheckCache = new Map<string, AnimeCheckEntry>();

function setAnimeCheckCache(key: string, value: AnimeCheckEntry): void {
  if (animeCheckCache.size >= MAX_ANIME_CHECK_CACHE && !animeCheckCache.has(key)) {
    const oldestKey = animeCheckCache.keys().next().value;
    if (oldestKey !== undefined) animeCheckCache.delete(oldestKey);
  }
  animeCheckCache.set(key, value);
}

function normTitle(s: unknown): string {
  return String(s || "").toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, " ").trim();
}

async function checkIsAnimeOnAniList(title: string): Promise<AnimeCheckEntry> {
  const key = normTitle(title);
  if (!key) return { isAnime: false, poster: null };
  const cached = animeCheckCache.get(key);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const gql = `query ($search: String) {
      Media(search: $search, type: ANIME) {
        title { romaji english native }
        synonyms
        coverImage { large }
      }
    }`;
    const res = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: gql, variables: { search: title } }),
      signal: controller.signal
    });
    if (!res.ok) return { isAnime: false, poster: null };
    const data = (await res.json()) as {
      data?: {
        Media?: {
          title?: { romaji?: string; english?: string; native?: string };
          synonyms?: string[];
          coverImage?: { large?: string };
        };
      };
    };
    const m = data?.data?.Media;
    if (!m) {
      const out: AnimeCheckEntry = { isAnime: false, poster: null };
      setAnimeCheckCache(key, out);
      return out;
    }
    const candidates = [m.title?.english, m.title?.romaji, m.title?.native, ...(m.synonyms || [])]
      .filter((v): v is string => Boolean(v))
      .map(normTitle);
    const matched = candidates.some((c) => c === key || (key.length >= 5 && (c.includes(key) || key.includes(c))));
    const out: AnimeCheckEntry = { isAnime: matched, poster: matched ? (m.coverImage?.large || null) : null };
    setAnimeCheckCache(key, out);
    return out;
  } catch {
    return { isAnime: false, poster: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function enrichStremioAnimeTypes(items: StremioWatchedItem[]): Promise<StremioWatchedItem[]> {
  if (!Array.isArray(items) || items.length === 0) return items;
  let checked = 0;
  for (const item of items) {
    if (item.type === "anime") continue;
    const idLower = String(item.id || "").toLowerCase();
    if (idLower.startsWith("kitsu:") || idLower.startsWith("mal:") || idLower.startsWith("anilist:")) {
      item.type = "anime";
      continue;
    }
    if (checked >= 25) break;
    checked++;
    const hit = await checkIsAnimeOnAniList(item.name);
    if (hit.isAnime) {
      item.type = "anime";
      if (!item.poster && hit.poster) item.poster = hit.poster;
    }
  }
  return items;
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

export async function fetchStremioWatchedLibrary(authKey: string): Promise<StremioWatchedItem[]> {
  const result = await postStremio("datastoreGet", {
    type: "DatastoreGet",
    authKey: authKey.trim(),
    collection: "libraryItem",
    ids: [],
    all: true
  });
  return extractStremioWatchedItems(result);
}
