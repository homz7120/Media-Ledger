import {
  extractReleaseYear,
  findCrossSourceDuplicate,
  mergeCrossSourceEntry,
  withExternalIds
} from "./externalIds.ts";
import {
  enforceSeasonAwareStatus,
  evaluateSeasonCompletion,
  normalizeCompletedSeasonNumbers
} from "./seasonAwareness.ts";
import type {
  AutoGuessResult,
  BatchTriagePatch,
  CommitImportBatchResult,
  GenreLike,
  ImportBatch,
  ImportMode,
  MediaEntry,
  MediaType,
  StagedItem,
  StagedNewItem,
  StagedUpdateItem,
  StagingCandidate,
  StremioDiffResult,
  StremioIgnoredState,
  StremioPipelineStats,
  UndoImportBatchResult,
  UpdatedEntrySnapshot
} from "./types.ts";

export const STREMIO_AUTH_KEY_STORAGE = "media_stremio_auth_key_v1";
export const STREMIO_EMAIL_STORAGE = "media_stremio_email_v1";
export const STREMIO_IGNORED_STORAGE = "media_stremio_ignored_v1";
export const STREMIO_LAST_BATCH_STORAGE = "media_stremio_last_batch_v1";
export const STREMIO_SEEN_FP_STORAGE = "media_stremio_seen_fp_v1";

export type CandidateLike = Partial<MediaEntry> & Partial<StagingCandidate> & {
  stremioId?: string;
  stateSignature?: string;
};
type StagedLike = Partial<Omit<StagedNewItem, "_kind">> &
  Partial<Omit<StagedUpdateItem, "_kind">> & {
    _kind?: "new" | "update";
    id?: string;
  };

function toGenreStrings(genres: GenreLike[] | undefined): string[] {
  return Array.isArray(genres)
    ? genres.map((g) => (typeof g === "string" ? g : String(g?.name || ""))).filter(Boolean)
    : [];
}

export async function stremioLogin(
  email: string,
  password: string
): Promise<{ authKey: string; email: string }> {
  try {
    const directRes = await fetch("https://api.strem.io/api/login", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ type: "Auth", email: email.trim(), password, facebook: false })
    });
    const directData = (await directRes.json().catch(() => null)) as {
      error?: { message?: string };
      result?: { authKey?: string; user?: { email?: string } };
    } | null;
    if (directData?.error) {
      throw new Error(directData.error.message || "البريد الإلكتروني أو كلمة المرور غير صحيحة في Stremio.");
    }
    const authKey = typeof directData?.result?.authKey === "string" ? directData.result.authKey.trim() : "";
    if (directRes.ok && authKey) {
      return { authKey, email: directData?.result?.user?.email || email.trim() };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg && !/failed to fetch|networkerror|load failed/i.test(msg)) {
      throw err;
    }
  }

  const res = await fetch("/api/stremio/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: email.trim(), password })
  });
  const data = (await res.json().catch(() => ({}))) as { authKey?: string; email?: string; error?: string };
  if (!res.ok) throw new Error(data?.error || "تعذر تسجيل الدخول إلى Stremio.");
  return { authKey: data.authKey || "", email: data.email || email.trim() };
}

export function toCompactLibrarySnapshot(library?: MediaEntry[]): MediaEntry[] | undefined {
  if (!Array.isArray(library)) return undefined;
  return library
    .filter((entry): entry is MediaEntry => Boolean(entry && typeof entry === "object" && entry.id))
    .slice(0, 2000)
    .map((entry) => ({
      id: entry.id,
      title: entry.title,
      ...(entry.originalTitle ? { originalTitle: entry.originalTitle } : {}),
      ...(entry.year ? { year: entry.year } : {}),
      mediaType: entry.mediaType,
      ...(entry.category ? { category: entry.category } : {}),
      ...(entry.userCorrectedType ? { userCorrectedType: true } : {}),
      ...(entry.imdb_id ? { imdb_id: entry.imdb_id } : {}),
      ...(entry.tmdb_id ? { tmdb_id: entry.tmdb_id } : {}),
      ...(entry.anilist_id ? { anilist_id: entry.anilist_id } : {}),
      ...(entry.mal_id ? { mal_id: entry.mal_id } : {}),
      ...(entry.currentSeason !== undefined ? { currentSeason: entry.currentSeason } : {}),
      ...(entry.currentEpisode !== undefined ? { currentEpisode: entry.currentEpisode } : {}),
      ...(entry.totalEpisodes !== undefined ? { totalEpisodes: entry.totalEpisodes } : {}),
      ...(Array.isArray(entry.completedSeasonNumbers)
        ? { completedSeasonNumbers: entry.completedSeasonNumbers }
        : {}),
      ...(entry.totalReleasedSeasons !== undefined
        ? { totalReleasedSeasons: entry.totalReleasedSeasons }
        : {}),
      ...(entry.seasons !== undefined ? { seasons: entry.seasons } : {}),
      ...(entry.watchStatus ? { watchStatus: entry.watchStatus } : {}),
      ...(entry.remainingSeasonsStatus
        ? { remainingSeasonsStatus: entry.remainingSeasonsStatus }
        : {}),
      ...(entry.userScore !== undefined ? { userScore: entry.userScore } : {})
    }));
}

export interface FetchStremioWatchedOptions {
  library?: MediaEntry[];
  ignored?: StremioIgnoredState;
  completionThreshold?: number;
}

export interface FetchStremioWatchedResult {
  items: StagingCandidate[];
  syncedAt: string;
  unchangedCount: number;
  blockedCount: number;
  pipelineStats?: StremioPipelineStats;
}

export async function fetchStremioWatched(
  authKey: string,
  options: FetchStremioWatchedOptions = {}
): Promise<FetchStremioWatchedResult> {
  const existingLibrary = toCompactLibrarySnapshot(options.library);
  const ignored = options.ignored;
  const extraPayload = {
    ...(existingLibrary !== undefined ? { existingLibrary } : {}),
    ...(ignored !== undefined ? { ignored } : {}),
    ...(options.completionThreshold !== undefined && Number.isFinite(options.completionThreshold)
      ? { completionThreshold: options.completionThreshold }
      : {})
  };

  try {
    const directRes = await fetch("https://api.strem.io/api/datastoreGet", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({
        type: "DatastoreGet",
        authKey: authKey.trim(),
        collection: "libraryItem",
        ids: [],
        all: true
      })
    });
    const directData = (await directRes.json().catch(() => null)) as {
      error?: { message?: string };
      result?: unknown[];
    } | null;
    if (directData?.error) {
      throw new Error(directData.error.message || "انتهت جلسة Stremio أو مفتاح الجلسة غير صالح.");
    }
    if (directRes.ok && Array.isArray(directData?.result)) {
      const parseRes = await fetch("/api/stremio/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawLibrary: directData.result, ...extraPayload })
      });
      const parsed = (await parseRes.json().catch(() => ({}))) as {
        items?: StagingCandidate[];
        syncedAt?: string;
        unchangedCount?: number;
        blockedCount?: number;
        pipelineStats?: StremioPipelineStats;
      };
      if (parseRes.ok) {
        return {
          items: Array.isArray(parsed?.items) ? parsed.items : [],
          syncedAt: typeof parsed?.syncedAt === "string" ? parsed.syncedAt : new Date().toISOString(),
          unchangedCount: Math.max(0, Number(parsed?.unchangedCount) || 0),
          blockedCount: Math.max(0, Number(parsed?.blockedCount) || 0),
          ...(parsed?.pipelineStats ? { pipelineStats: parsed.pipelineStats } : {})
        };
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg && !/failed to fetch|networkerror|load failed/i.test(msg)) {
      throw err;
    }
  }

  const res = await fetch("/api/stremio/library", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ authKey: authKey.trim(), ...extraPayload })
  });
  const data = (await res.json().catch(() => ({}))) as {
    items?: StagingCandidate[];
    syncedAt?: string;
    unchangedCount?: number;
    blockedCount?: number;
    pipelineStats?: StremioPipelineStats;
    error?: string;
  };
  if (!res.ok) throw new Error(data?.error || "تعذر جلب مكتبة Stremio.");
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    syncedAt: typeof data?.syncedAt === "string" ? data.syncedAt : new Date().toISOString(),
    unchangedCount: Math.max(0, Number(data?.unchangedCount) || 0),
    blockedCount: Math.max(0, Number(data?.blockedCount) || 0),
    ...(data?.pipelineStats ? { pipelineStats: data.pipelineStats } : {})
  };
}

export function buildStremioStateSignature(item: object | null | undefined): string {
  if (!item || typeof item !== "object") return "";
  const rec = item as Record<string, unknown>;
  const id = String(rec.stremioId || rec.id || "").trim();
  const watched = Math.max(0, Number(rec.watchedCount ?? rec.proposedWatched ?? 0) || 0);
  const season = Math.max(0, Number(rec.season || 0) || 0);
  const episode = Math.max(0, Number(rec.episode || 0) || 0);
  const flagged = rec.flaggedWatched ? 1 : 0;
  const times = Math.max(0, Number(rec.timesWatched || 0) || 0);
  const lastWatched = String(rec.lastWatched || "").trim();
  const lastVideoId = String(rec.lastVideoId || "").trim();
  const cs = Math.max(0, Number(rec.completedSeasons || 0) || 0);
  const ts = Math.max(0, Number(rec.totalReleasedSeasons || 0) || 0);
  const st = String(rec.proposedStatus || "").trim();
  const ipEp = Math.max(0, Number(rec.inProgressEpisode || 0) || 0);
  const ipPct = Math.max(0, Number(rec.inProgressPercent || 0) || 0);
  const isLibOnly = rec.addedToLibraryOnly === true;
  let sig = `${id}|w:${watched}|s:${season}|e:${episode}|f:${flagged}|t:${times}|lw:${lastWatched}|v:${lastVideoId}|cs:${cs}|ts:${ts}|st:${st}`;
  if (ipEp > 0 || isLibOnly) {
    if (ipEp > 0) sig += `|ip:${ipEp}:${ipPct}`;
    if (isLibOnly) sig += "|lib:1";
  }
  return sig;
}

export function loadStremioIgnored(): StremioIgnoredState {
  try {
    const raw = localStorage.getItem(STREMIO_IGNORED_STORAGE);
    if (!raw) return { newIds: [], updatesById: {}, stateById: {} };
    const parsed = JSON.parse(raw) as Partial<StremioIgnoredState>;
    return {
      newIds: Array.isArray(parsed?.newIds) ? parsed.newIds.map(String) : [],
      updatesById: parsed?.updatesById && typeof parsed.updatesById === "object" ? parsed.updatesById : {},
      stateById: parsed?.stateById && typeof parsed.stateById === "object" ? parsed.stateById : {}
    };
  } catch {
    return { newIds: [], updatesById: {}, stateById: {} };
  }
}

export function ignoreStremioProposals(
  updates: StagedLike[] = [],
  newItems: StagedLike[] = [],
  currentIgnored: StremioIgnoredState | null = null
): StremioIgnoredState {
  const cur = currentIgnored || loadStremioIgnored();
  const newSet = new Set(Array.isArray(cur.newIds) ? cur.newIds.map(String) : []);
  const updMap: Record<string, number> = { ...(cur.updatesById || {}) };
  const stateMap: Record<string, string> = { ...(cur.stateById || {}) };

  for (const u of updates) {
    const libId = String(u.libraryId || "");
    const stId = String(u.stremioId || "");
    const prev = Number(updMap[libId] || 0);
    const propWatched = Number(u.proposedWatched || 0);
    if (propWatched > prev) updMap[libId] = propWatched;
    const sig = String(u.stateSignature || buildStremioStateSignature(u));
    if (stId && sig) stateMap[stId] = sig;
  }

  for (const n of newItems) {
    const stId = String(n.stremioId || n.id || "");
    if (!stId) continue;
    newSet.add(stId);
    const sig = String(n.stateSignature || buildStremioStateSignature(n));
    if (sig) stateMap[stId] = sig;
  }

  const next: StremioIgnoredState = { newIds: Array.from(newSet), updatesById: updMap, stateById: stateMap };
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STREMIO_IGNORED_STORAGE, JSON.stringify(next));
    }
  } catch {
    // ignore storage errors
  }
  return next;
}

export function clearStremioIgnored(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(STREMIO_IGNORED_STORAGE);
    }
  } catch {
    // ignore
  }
}

export function mapStremioCategory(type: unknown): MediaType {
  const t = String(type || "").toLowerCase();
  if (t === "movie") return "movie";
  if (t === "anime") return "anime";
  if (t === "manga") return "manga";
  if (t === "comic") return "comic";
  return "tv";
}

export function autoGuessMediaType(item: CandidateLike | null | undefined): AutoGuessResult {
  if (!item || typeof item !== "object") {
    return { category: "tv", autoGuessed: false, guessReason: "" };
  }
  const rawType = String(item.type || item.mediaType || "").toLowerCase();
  const idLower = String(item.id || item.stremioId || "").toLowerCase();
  const genres = Array.isArray(item.genres)
    ? item.genres.map((g) => String(g || "").toLowerCase().trim())
    : [];
  const lang = String(item.originalLanguage || item.original_language || item.language || item.lang || "")
    .toLowerCase()
    .trim();

  if (rawType === "anime") {
    return { category: "anime", autoGuessed: false, guessReason: "source-type" };
  }
  if (idLower.startsWith("kitsu:") || idLower.startsWith("mal:") || idLower.startsWith("anilist:")) {
    return { category: "anime", autoGuessed: true, guessReason: "anime-id" };
  }

  const isJapanese = lang === "ja" || lang === "jp" || lang === "jpn" || lang === "japanese";
  const hasAnimation = genres.some((g) => g === "animation" || g.includes("animation") || g.includes("أنمي") || g === "anime");

  if (hasAnimation && isJapanese) {
    return { category: "anime", autoGuessed: true, guessReason: "animation+ja" };
  }
  if (genres.some((g) => g === "anime")) {
    return { category: "anime", autoGuessed: true, guessReason: "anime-genre" };
  }

  return { category: mapStremioCategory(rawType), autoGuessed: false, guessReason: "" };
}

export function isAmbiguousWatchedItem(item: CandidateLike | null | undefined): boolean {
  if (!item || typeof item !== "object") return false;
  if (
    item.addedToLibraryOnly === true ||
    Number(item.inProgressEpisode || 0) > 0 ||
    Number(item.inProgressPercent || 0) > 0
  ) {
    return false;
  }
  if (item.isAmbiguousWatched === true || item.isAmbiguous === true) return true;
  if (item.hasExplicitProgress === false) return true;
  const hasEpisodeProgress =
    Number(item.episode || 0) > 0 ||
    (Boolean(item.lastVideoId) && String(item.lastVideoId).split(":").length >= 3);
  const flaggedOrChecked = Boolean(item.flaggedWatched || Number(item.timesWatched) > 0 || item.lastWatched);
  if (flaggedOrChecked && !hasEpisodeProgress && item.hasExplicitProgress !== true) {
    return true;
  }
  return false;
}

/**
 * Diff-only staging queue builder. Never mutates the library directly.
 * Uses two-step cross-source deduplication (exact IDs, then normalized title + release year)
 * and filters out unchanged or previously skipped items unless their external state changes.
 */
export function buildMediaStremioDiff(
  stremioItems: CandidateLike[],
  library: MediaEntry[],
  ignored: StremioIgnoredState = loadStremioIgnored()
): StremioDiffResult {
  const ignoredNew = new Set(Array.isArray(ignored?.newIds) ? ignored.newIds.map(String) : []);
  const ignoredStateById = ignored?.stateById && typeof ignored.stateById === "object" ? ignored.stateById : {};
  const updates: StagedUpdateItem[] = [];
  const newItems: StagedNewItem[] = [];
  let unchangedCount = 0;

  for (const rawSt of stremioItems || []) {
    if (!rawSt) continue;
    const st = withExternalIds(rawSt);
    const isAmbiguous = isAmbiguousWatchedItem(st);
    const watchedCount = Math.max(0, Number(st.watchedCount) || 0);
    const isExplicitPlatformItem = Boolean(st.sourcePlatform);
    const hasSmartState =
      st.addedToLibraryOnly === true ||
      Number(st.inProgressEpisode || 0) > 0 ||
      Number(st.inProgressPercent || 0) > 0;
    if (watchedCount <= 0 && !isAmbiguous && !isExplicitPlatformItem && !hasSmartState) continue;

    const stateSignature = buildStremioStateSignature(st);
    const stId = String(st.id || "");
    const previouslySeenSig = ignoredStateById[stId] || "";
    const dup = findCrossSourceDuplicate(
      library || [],
      { ...st, title: st.name || st.title, mediaType: st.type || st.mediaType },
      { allowMissingYear: true }
    );
    const match = dup?.match || null;

    const guessed = autoGuessMediaType(st);
    const hasEpisodeProgress = Boolean(
      st.hasExplicitProgress === true ||
      Number(st.episode || 0) > 0 ||
      (st.type !== "movie" && watchedCount > 0 && !isAmbiguous)
    );
    const season = Math.max(0, Number(st.season || 0) || (guessed.category === "movie" ? 0 : 1));
    const episode = Math.max(0, Number(st.episode || 0) || (guessed.category === "movie" ? 0 : watchedCount));
    const incomingCompletedNums = normalizeCompletedSeasonNumbers({
      ...st,
      mediaType: guessed.category,
      currentSeason: season,
      currentEpisode: episode
    });
    const incomingReleasedSeasons = Math.max(0, Number(st.totalReleasedSeasons || st.seasons || 0) || 0);
    const relYear = extractReleaseYear(st);

    if (match) {
      const category = match.userCorrectedType
        ? (match.mediaType || match.category || guessed.category)
        : (match.category || match.mediaType || guessed.category);
      const isMovie = category === "movie";
      const currentWatched = Math.max(0, Number(match.currentEpisode) || 0);
      const currentSeason = Math.max(0, Number(match.currentSeason || (isMovie ? 0 : 1)) || 0);
      const total = Math.max(0, Number(match.totalEpisodes) || Number(st.totalEpisodes) || (isMovie ? 1 : 0));
      const nextSeason = isMovie ? 0 : Math.max(currentSeason, season);
      const proposedWatched = isMovie
        ? Math.max(currentWatched, 1)
        : nextSeason > currentSeason
          ? episode
          : total > 0
            ? Math.min(total, Math.max(watchedCount, isAmbiguous ? currentWatched : 0))
            : Math.max(currentWatched, watchedCount);
      const ignoredUpTo = Number(ignored?.updatesById?.[String(match.id)] || 0);

      const mergedCompletedNums = Array.from(
        new Set([...normalizeCompletedSeasonNumbers(match), ...incomingCompletedNums])
      ).sort((a, b) => a - b);
      const mergedReleasedSeasons = Math.max(
        Number(match.totalReleasedSeasons || match.seasons || 0) || 0,
        incomingReleasedSeasons
      );
      const rawStatus =
        isMovie || (total > 0 && proposedWatched >= total && mergedReleasedSeasons <= 1)
          ? "completed"
          : st.proposedStatus || (proposedWatched > 0 ? "watching" : match.watchStatus || "planned");

      const seasonEval = evaluateSeasonCompletion(
        {
          mediaType: category,
          watchStatus: rawStatus,
          totalReleasedSeasons: mergedReleasedSeasons,
          completedSeasonNumbers: mergedCompletedNums,
          remainingSeasonsStatus: st.remainingSeasonsStatus || match.remainingSeasonsStatus || "watching"
        },
        "en"
      );

      if (previouslySeenSig && previouslySeenSig === stateSignature) {
        unchangedCount++;
        continue;
      }

      const seasonProgressed =
        nextSeason > currentSeason ||
        mergedCompletedNums.length > normalizeCompletedSeasonNumbers(match).length ||
        mergedReleasedSeasons > (Number(match.totalReleasedSeasons || match.seasons || 0) || 0);
      const statusNeedsFix =
        (total > 0 && proposedWatched >= total && mergedReleasedSeasons <= 1 && match.watchStatus !== "completed") ||
        (seasonEval.isPartiallyCompleted && match.watchStatus === "completed");

      if (
        (proposedWatched > currentWatched && proposedWatched > ignoredUpTo) ||
        seasonProgressed ||
        statusNeedsFix ||
        (isAmbiguous && !previouslySeenSig)
      ) {
        const matchGenres = Array.isArray(match.genres) && match.genres.length
          ? toGenreStrings(match.genres)
          : toGenreStrings(st.genres);
        const updateItem: StagedUpdateItem = {
          libraryId: String(match.id),
          title: match.title,
          poster: match.poster || st.poster || null,
          category: String(category),
          year: String(match.year || relYear || ""),
          ...(st.imdb_id || match.imdb_id ? { imdb_id: match.imdb_id || st.imdb_id } : {}),
          ...(st.tmdb_id || match.tmdb_id ? { tmdb_id: match.tmdb_id || st.tmdb_id } : {}),
          ...(st.anilist_id || match.anilist_id ? { anilist_id: match.anilist_id || st.anilist_id } : {}),
          ...(st.mal_id || match.mal_id ? { mal_id: match.mal_id || st.mal_id } : {}),
          userCorrectedType: false,
          originalLanguage: String(st.originalLanguage || ""),
          autoGuessed: false,
          guessReason: "",
          isAmbiguous,
          hasEpisodeProgress,
          needsReview: Boolean(isAmbiguous || !hasEpisodeProgress || seasonEval.isPartiallyCompleted),
          genres: matchGenres,
          stremioId: stId,
          stremioName: st.name,
          currentWatched,
          proposedWatched: nextSeason > currentSeason ? episode : Math.max(currentWatched, proposedWatched),
          delta: nextSeason > currentSeason ? episode : Math.max(0, proposedWatched - currentWatched),
          season: nextSeason,
          episode: isMovie ? 0 : (nextSeason > currentSeason ? episode : Math.max(currentWatched, proposedWatched)),
          totalEpisodes: total,
          completedSeasons: mergedCompletedNums.length,
          completedSeasonNumbers: mergedCompletedNums,
          ...(mergedReleasedSeasons > 0 ? { totalReleasedSeasons: mergedReleasedSeasons, seasons: mergedReleasedSeasons } : {}),
          ...(st.seasonSource || match.seasonSource
            ? { seasonSource: String(st.seasonSource || match.seasonSource) }
            : {}),
          remainingSeasonsStatus: String(st.remainingSeasonsStatus || match.remainingSeasonsStatus || "watching"),
          proposedStatus: seasonEval.effectiveStatus,
          userScore: Number(st.userScore || match.userScore || 0) || 0,
          ...(st.rating !== undefined && st.rating !== null
            ? { rating: st.rating }
            : match.rating !== undefined && match.rating !== null
              ? { rating: match.rating }
              : {}),
          ...(st.ratingSource || match.ratingSource
            ? { ratingSource: String(st.ratingSource || match.ratingSource) }
            : {}),
          ...(st.imdbRating !== undefined && st.imdbRating !== null
            ? { imdbRating: st.imdbRating }
            : match.imdbRating !== undefined && match.imdbRating !== null
              ? { imdbRating: match.imdbRating }
              : {}),
          ...(st.tmdbRating !== undefined && st.tmdbRating !== null
            ? { tmdbRating: st.tmdbRating }
            : match.tmdbRating !== undefined && match.tmdbRating !== null
              ? { tmdbRating: match.tmdbRating }
              : {}),
          ...(st.anilistRating !== undefined && st.anilistRating !== null
            ? { anilistRating: st.anilistRating }
            : match.anilistRating !== undefined && match.anilistRating !== null
              ? { anilistRating: match.anilistRating }
              : {}),
          ...(st.malScore !== undefined && st.malScore !== null
            ? { malScore: st.malScore }
            : match.malScore !== undefined && match.malScore !== null
              ? { malScore: match.malScore }
              : {}),
          ...(st.overview || match.overview ? { overview: String(st.overview || match.overview) } : {}),
          ...(st.airingStatus || match.airingStatus
            ? { airingStatus: String(st.airingStatus || match.airingStatus) }
            : {}),
          ...(st.completionPercent !== undefined ? { completionPercent: st.completionPercent } : {}),
          ...(Number(st.inProgressEpisode || 0) > 0 ? { inProgressEpisode: Number(st.inProgressEpisode) } : {}),
          ...(st.inProgressPercent !== undefined ? { inProgressPercent: st.inProgressPercent } : {}),
          ...(st.addedToLibraryOnly ? { addedToLibraryOnly: true } : {}),
          ...(st.currentEpisodeCompleted ? { currentEpisodeCompleted: true } : {}),
          ...(st.watchStatusHint ? { watchStatusHint: st.watchStatusHint } : {}),
          lastWatched: st.lastWatched || null,
          sourcePlatform: String(st.sourcePlatform || ""),
          matchedBy: dup?.matchedBy || "id",
          stateSignature
        };
        updates.push(enforceSeasonAwareStatus(updateItem));
      } else {
        unchangedCount++;
      }
    } else {
      const skippedUnchanged =
        (previouslySeenSig && previouslySeenSig === stateSignature) ||
        (!previouslySeenSig && ignoredNew.has(stId));
      if (skippedUnchanged) {
        unchangedCount++;
        continue;
      }

      const category = guessed.category;
      const isMovie = category === "movie";
      const totalEpisodes = isMovie ? 1 : Math.max(0, Number(st.totalEpisodes) || 0);
      const isMovieNotCompleted =
        isMovie &&
        (st.addedToLibraryOnly === true ||
          st.watchStatusHint === "planned" ||
          st.watchStatusHint === "watching");
      const effectiveWatched = isMovie
        ? (isMovieNotCompleted ? 0 : 1)
        : (hasEpisodeProgress ? (episode || watchedCount) : 0);
      const baseStatus = st.proposedStatus
        ? String(st.proposedStatus)
        : st.watchStatusHint
          ? String(st.watchStatusHint)
          : isMovie || (totalEpisodes > 0 && effectiveWatched >= totalEpisodes && incomingReleasedSeasons <= 1)
            ? "completed"
            : isAmbiguous
              ? "planned"
              : "watching";
      const singleEpisodeReview = Boolean(
        !isMovie &&
        effectiveWatched === 1 &&
        season <= 1 &&
        !st.addedToLibraryOnly &&
        baseStatus === "watching"
      );

      const stagedItem: StagedNewItem = enforceSeasonAwareStatus({
        stremioId: stId,
        title: String(st.name || st.title || ""),
        poster: st.poster || null,
        category,
        year: relYear || "",
        ...(st.imdb_id ? { imdb_id: st.imdb_id } : {}),
        ...(st.tmdb_id ? { tmdb_id: st.tmdb_id } : {}),
        ...(st.anilist_id ? { anilist_id: st.anilist_id } : {}),
        ...(st.mal_id ? { mal_id: st.mal_id } : {}),
        originalLanguage: String(st.originalLanguage || ""),
        autoGuessed: guessed.autoGuessed,
        guessReason: guessed.guessReason,
        isAmbiguous,
        hasEpisodeProgress,
        needsReview: false,
        genres: toGenreStrings(st.genres),
        watchedCount: effectiveWatched,
        season,
        episode: isMovie ? 0 : effectiveWatched,
        totalEpisodes,
        completedSeasons: incomingCompletedNums.length,
        completedSeasonNumbers: incomingCompletedNums,
        ...(incomingReleasedSeasons > 0 ? { totalReleasedSeasons: incomingReleasedSeasons, seasons: incomingReleasedSeasons } : {}),
        ...(st.seasonSource ? { seasonSource: String(st.seasonSource) } : {}),
        remainingSeasonsStatus: String(st.remainingSeasonsStatus || "watching"),
        proposedStatus: baseStatus,
        userScore: Number(st.userScore || 0) || 0,
        ...(st.rating !== undefined && st.rating !== null ? { rating: st.rating } : {}),
        ...(st.ratingSource ? { ratingSource: String(st.ratingSource) } : {}),
        ...(st.imdbRating !== undefined && st.imdbRating !== null ? { imdbRating: st.imdbRating } : {}),
        ...(st.tmdbRating !== undefined && st.tmdbRating !== null ? { tmdbRating: st.tmdbRating } : {}),
        ...(st.anilistRating !== undefined && st.anilistRating !== null ? { anilistRating: st.anilistRating } : {}),
        ...(st.malScore !== undefined && st.malScore !== null ? { malScore: st.malScore } : {}),
        ...(st.overview ? { overview: String(st.overview) } : {}),
        ...(st.airingStatus ? { airingStatus: String(st.airingStatus) } : {}),
        ...(st.completionPercent !== undefined ? { completionPercent: st.completionPercent } : {}),
        ...(Number(st.inProgressEpisode || 0) > 0 ? { inProgressEpisode: Number(st.inProgressEpisode) } : {}),
        ...(st.inProgressPercent !== undefined ? { inProgressPercent: st.inProgressPercent } : {}),
        ...(st.addedToLibraryOnly ? { addedToLibraryOnly: true } : {}),
        ...(st.currentEpisodeCompleted ? { currentEpisodeCompleted: true } : {}),
        ...(st.watchStatusHint ? { watchStatusHint: st.watchStatusHint } : {}),
        ...(singleEpisodeReview ? { singleEpisodeReview: true } : {}),
        lastWatched: st.lastWatched || null,
        sourcePlatform: String(st.sourcePlatform || ""),
        stateSignature
      });
      const seasonEval = evaluateSeasonCompletion(stagedItem, "en");
      stagedItem.needsReview = Boolean(
        isAmbiguous ||
        guessed.autoGuessed ||
        (!hasEpisodeProgress && !st.addedToLibraryOnly) ||
        singleEpisodeReview ||
        Number(st.inProgressEpisode || 0) > 0 ||
        seasonEval.isPartiallyCompleted
      );
      newItems.push(stagedItem);
    }
  }

  return { updates, newItems, unchangedCount };
}

/**
 * Pure helper for Smart Triage multi-select batch actions.
 */
export function applyBatchTriageAction<T extends StagedItem>(
  items: T[] = [],
  selectedIds: Set<string> | string[] = new Set(),
  patch: BatchTriagePatch = {}
): T[] {
  const sel = selectedIds instanceof Set ? selectedIds : new Set(selectedIds || []);
  return items.map((item) => {
    const rec = item as StagedLike;
    const key = String(
      rec._key ||
      (rec._kind === "update" ? rec.libraryId : rec.stremioId) ||
      rec.stremioId ||
      rec.libraryId ||
      ""
    );
    if (!sel.has(key)) return item;
    const next: StagedLike = { ...item };
    if (patch.category && ["anime", "tv", "movie"].includes(patch.category)) {
      next.category = patch.category;
      next.autoGuessed = false;
      next.userCorrectedType = true;
      if (patch.category === "movie") {
        next.totalEpisodes = 1;
        next.season = 0;
        next.episode = 0;
        next.completedSeasonNumbers = [];
        next.completedSeasons = 0;
      }
    }
    if (patch.proposedStatus && ["watching", "completed", "planned", "skip"].includes(patch.proposedStatus)) {
      next.proposedStatus = patch.proposedStatus;
      if (patch.proposedStatus === "planned" || patch.proposedStatus === "watching") {
        next.remainingSeasonsStatus = patch.proposedStatus;
      }
      if (patch.proposedStatus === "planned" && patch.resetProgress === true) {
        next.episode = 0;
        next.watchedCount = 0;
        next.completedSeasonNumbers = [];
        next.completedSeasons = 0;
        next.isAmbiguous = false;
        next.singleEpisodeReview = false;
      }
    }
    return enforceSeasonAwareStatus(next) as T;
  });
}

/**
 * Pure import batch committer that runs two-step cross-source deduplication,
 * merges duplicates keeping highest watched season/episode progress and user-corrected type,
 * enforces season-aware partial completion, tags every entry with batchId, and returns
 * a reversible undo snapshot.
 */
export function commitStremioImportBatch(
  library: MediaEntry[] = [],
  updates: StagedLike[] = [],
  newItems: StagedLike[] = [],
  options: { now?: string; batchId?: string; mode?: ImportMode | string } = {}
): CommitImportBatchResult {
  const now = options.now || new Date().toISOString();
  const batchId =
    options.batchId ||
    `stremio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const addedIds: string[] = [];
  const addedIdSet = new Set<string>();
  const updatedPrevMap = new Map<string, UpdatedEntrySnapshot>();
  const activeUpdates = (updates || []).filter((u) => u && u.proposedStatus !== "skip");
  const activeNew = (newItems || []).filter((n) => n && n.proposedStatus !== "skip");

  const next = [...(library || [])];

  const recordPrevOnce = (entry: MediaEntry) => {
    const idStr = String(entry.id || "");
    if (!idStr || addedIdSet.has(idStr) || updatedPrevMap.has(idStr)) return;
    updatedPrevMap.set(idStr, {
      id: entry.id,
      prevEntry: {
        ...entry,
        ...(Array.isArray(entry.genres) ? { genres: [...entry.genres] } : {}),
        ...(Array.isArray(entry.completedSeasonNumbers)
          ? { completedSeasonNumbers: [...entry.completedSeasonNumbers] }
          : {})
      }
    });
  };

  for (const u of activeUpdates) {
    const idx = next.findIndex((entry) => entry.id === u.libraryId);
    if (idx < 0) continue;
    const existing = next[idx];
    recordPrevOnce(existing);
    const merged = mergeCrossSourceEntry<MediaEntry>(
      existing,
      {
        ...u,
        id: u.libraryId,
        mediaType: u.category || existing.mediaType || existing.category || "tv",
        currentSeason: u.season ?? existing.currentSeason,
        currentEpisode: u.episode ?? u.proposedWatched ?? u.proposedEpisode ?? existing.currentEpisode,
        watchStatus: u.proposedStatus || existing.watchStatus
      },
      { now }
    );
    next[idx] = { ...merged, importBatchId: batchId };
  }

  for (const n of activeNew) {
    const category = String(n.category || n.mediaType || "tv");
    const isMovie = category === "movie";
    const resolvedNewStatus = String(
      n.proposedStatus || n.watchStatus || (isMovie ? "completed" : "watching")
    );
    const candidate = withExternalIds({
      ...n,
      id: String(n.stremioId || n.id || ""),
      title: String(n.title || ""),
      mediaType: category,
      category,
      year: String(n.year || extractReleaseYear(n) || ""),
      currentSeason: isMovie ? 0 : Math.max(1, Number(n.season || n.currentSeason || 1)),
      currentEpisode: isMovie
        ? (resolvedNewStatus === "completed" ? 1 : 0)
        : Math.max(0, Number(n.episode ?? n.watchedCount ?? n.currentEpisode ?? 0)),
      watchStatus: resolvedNewStatus
    });

    const dup = findCrossSourceDuplicate(next, candidate);
    if (dup?.match) {
      recordPrevOnce(dup.match);
      const merged = mergeCrossSourceEntry<MediaEntry>(dup.match, candidate, { now });
      next[dup.index] = { ...merged, importBatchId: batchId };
      continue;
    }

    const watchedEp = isMovie
      ? (resolvedNewStatus === "completed" ? 1 : 0)
      : Math.max(0, Number(candidate.currentEpisode || 0));
    const totalEp = isMovie ? 1 : Math.max(Number(n.totalEpisodes || 0), watchedEp);
    const season = isMovie ? 0 : Math.max(1, Number(candidate.currentSeason || 1));
    const autoStatus =
      isMovie || (Number(n.totalEpisodes) > 0 && watchedEp >= Number(n.totalEpisodes) && Number(n.totalReleasedSeasons || 0) <= 1)
        ? "completed"
        : "watching";

    const newEntry = enforceSeasonAwareStatus(
      withExternalIds<MediaEntry>({
        id: candidate.id,
        ...(candidate.imdb_id ? { imdb_id: candidate.imdb_id } : {}),
        ...(candidate.tmdb_id ? { tmdb_id: candidate.tmdb_id } : {}),
        ...(candidate.anilist_id ? { anilist_id: candidate.anilist_id } : {}),
        ...(candidate.mal_id ? { mal_id: candidate.mal_id } : {}),
        title: candidate.title,
        year: candidate.year || "",
        mediaType: category,
        category,
        ...(n.userCorrectedType ? { userCorrectedType: true } : {}),
        genres: Array.isArray(n.genres) ? n.genres : [],
        poster: n.poster || "",
        watchStatus: String(n.proposedStatus || n.watchStatus || autoStatus),
        remainingSeasonsStatus: String(n.remainingSeasonsStatus || "watching"),
        currentEpisode: watchedEp,
        ...(season > 0 ? { currentSeason: season } : {}),
        totalEpisodes: totalEp,
        ...(Array.isArray(n.completedSeasonNumbers) ? { completedSeasonNumbers: n.completedSeasonNumbers } : {}),
        ...(Number(n.completedSeasons || 0) > 0 ? { completedSeasons: Number(n.completedSeasons) } : {}),
        ...(Number(n.totalReleasedSeasons || n.seasons || 0) > 0
          ? { totalReleasedSeasons: Number(n.totalReleasedSeasons || n.seasons), seasons: Number(n.totalReleasedSeasons || n.seasons) }
          : {}),
        ...(n.seasonSource ? { seasonSource: String(n.seasonSource) } : {}),
        ...(n.rating !== undefined && n.rating !== null ? { rating: n.rating } : {}),
        ...(n.ratingSource ? { ratingSource: String(n.ratingSource) } : {}),
        ...(n.imdbRating !== undefined && n.imdbRating !== null ? { imdbRating: n.imdbRating } : {}),
        ...(n.tmdbRating !== undefined && n.tmdbRating !== null ? { tmdbRating: n.tmdbRating } : {}),
        ...(n.anilistRating !== undefined && n.anilistRating !== null ? { anilistRating: n.anilistRating } : {}),
        ...(n.malScore !== undefined && n.malScore !== null ? { malScore: n.malScore } : {}),
        ...(n.overview ? { overview: String(n.overview) } : {}),
        ...(n.airingStatus ? { airingStatus: String(n.airingStatus) } : {}),
        userScore: Number(n.userScore || 0) || 0,
        importBatchId: batchId,
        updatedAt: now
      })
    );

    addedIds.push(newEntry.id);
    addedIdSet.add(String(newEntry.id));
    next.unshift(newEntry);
  }

  const updatedPrev = [...updatedPrevMap.values()];
  const batch: ImportBatch = {
    batchId,
    timestamp: now,
    mode: options.mode || "triage",
    addedIds,
    updatedPrev,
    total: addedIds.length + updatedPrev.length
  };

  return { nextLibrary: next, batch };
}

/**
 * Cleanly reverts the entire last Stremio import batch.
 */
export function undoStremioImportBatch(
  library: MediaEntry[] = [],
  batch: ImportBatch | null = null
): UndoImportBatchResult {
  if (!batch || !batch.batchId) return { nextLibrary: library, revertedCount: 0 };
  const addedSet = new Set((batch.addedIds || []).map(String));
  const prevMap = new Map(
    (batch.updatedPrev || []).map((rec) => [String(rec.id), rec.prevEntry])
  );

  let revertedCount = 0;
  const nextLibrary: MediaEntry[] = [];
  for (const entry of library || []) {
    const idStr = String(entry.id || "");
    if (addedSet.has(idStr) && (!entry.importBatchId || entry.importBatchId === batch.batchId)) {
      revertedCount++;
      continue;
    }
    const prev = prevMap.get(idStr);
    if (prev) {
      revertedCount++;
      nextLibrary.push({ ...prev });
      continue;
    }
    nextLibrary.push(entry);
  }
  return { nextLibrary, revertedCount };
}

export function loadLastStremioBatch(): ImportBatch | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(STREMIO_LAST_BATCH_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ImportBatch | null;
    return parsed && typeof parsed === "object" && parsed.batchId ? parsed : null;
  } catch {
    return null;
  }
}

export function saveLastStremioBatch(batch: ImportBatch | null): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (!batch || !batch.batchId) {
      localStorage.removeItem(STREMIO_LAST_BATCH_STORAGE);
      return;
    }
    localStorage.setItem(STREMIO_LAST_BATCH_STORAGE, JSON.stringify(batch));
  } catch {
    // ignore storage errors
  }
}

export function clearLastStremioBatch(): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(STREMIO_LAST_BATCH_STORAGE);
  } catch {
    // ignore
  }
}

export function computeStremioDiffFingerprint(diff: StremioDiffResult | null | undefined): string {
  if (!diff) return "";
  const u = (diff.updates || [])
    .map((x) => `u:${x.libraryId}:${x.proposedWatched}:${x.stateSignature || ""}`)
    .sort();
  const n = (diff.newItems || [])
    .map((x) => `n:${x.stremioId}:${x.watchedCount}:${x.stateSignature || ""}`)
    .sort();
  return [...u, ...n].join("|");
}
