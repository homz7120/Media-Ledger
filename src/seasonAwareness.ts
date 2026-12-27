// Pure shared season-aware completion helpers (zero DOM/Node-only globals).

import type {
  AniListListEntryLike,
  AniListMediaNode,
  Language,
  MediaEntry,
  ReleasedSeasonResolution,
  SeasonBreakdownItem,
  SeasonEvaluation,
  TmdbDetailsLike,
  TmdbSeasonCountResult,
  TriageProposedStatus
} from "./types.ts";

const EPISODIC_TYPES = new Set(["tv", "series", "anime"]);
const ANILIST_SEASON_FORMATS = new Set(["TV", "TV_SHORT", "ONA"]);
const ANILIST_UNRELEASED_STATUSES = new Set(["NOT_YET_RELEASED", "CANCELLED"]);
const ANILIST_NON_SEASONAL_FORMATS = new Set(["MOVIE", "OVA", "SPECIAL", "MUSIC"]);

export interface SeasonAwareFields {
  mediaType?: string;
  category?: string;
  watchStatus?: string;
  proposedStatus?: string;
  remainingSeasonsStatus?: string;
  currentSeason?: number;
  season?: number;
  currentEpisode?: number;
  episode?: number;
  totalReleasedSeasons?: number;
  seasons?: number | null;
  completedSeasons?: number;
  completedSeasonNumbers?: number[];
}

type SeasonItemLike = SeasonAwareFields;

export function isEpisodicMediaType(type: unknown): boolean {
  return EPISODIC_TYPES.has(String(type || "").trim().toLowerCase());
}

export function countReleasedTmdbSeasons(
  tmdbDetails: TmdbDetailsLike | null | undefined,
  nowDate: Date | string | number = new Date()
): TmdbSeasonCountResult {
  if (!tmdbDetails || typeof tmdbDetails !== "object") {
    return { totalReleasedSeasons: 0, seasonBreakdown: [] };
  }
  const todayIso = (nowDate instanceof Date ? nowDate : new Date(nowDate)).toISOString().slice(0, 10);

  if (Array.isArray(tmdbDetails.seasons)) {
    const seasonBreakdown: SeasonBreakdownItem[] = tmdbDetails.seasons
      .filter((s) => s && Number(s.season_number) > 0)
      .sort((a, b) => Number(a.season_number) - Number(b.season_number))
      .map((s) => {
        const seasonNumber = Math.floor(Number(s.season_number));
        const episodeCount =
          s.episode_count === undefined || s.episode_count === null
            ? null
            : Math.max(0, Number(s.episode_count) || 0);
        const airDate = typeof s.air_date === "string" ? s.air_date.trim().slice(0, 10) : "";
        const hasEpisodes = episodeCount === null || episodeCount > 0;
        const hasAired = !airDate || airDate <= todayIso;
        const isReleased = Boolean(hasEpisodes && hasAired);
        return {
          seasonNumber,
          episodeCount,
          airDate,
          isReleased
        };
      });

    if (seasonBreakdown.length > 0) {
      const released = seasonBreakdown.filter((s) => s.isReleased).length;
      return { totalReleasedSeasons: released, seasonBreakdown };
    }
  }

  const n = Math.max(0, Number(tmdbDetails.number_of_seasons || tmdbDetails.seasons || 0) || 0);
  return { totalReleasedSeasons: Math.floor(n), seasonBreakdown: [] };
}

export function isReleasedAniListSeasonNode(
  node: AniListMediaNode | null | undefined,
  { isRoot = false }: { isRoot?: boolean } = {}
): boolean {
  if (!node || typeof node !== "object") return false;
  if (node.type && String(node.type).toUpperCase() !== "ANIME") return false;
  if (!isRoot && node.format && !ANILIST_SEASON_FORMATS.has(String(node.format).toUpperCase())) {
    return false;
  }
  if (node.status && ANILIST_UNRELEASED_STATUSES.has(String(node.status).toUpperCase())) {
    return false;
  }
  return true;
}

export function computeSeasonCountFromAniListRelations(
  media: AniListMediaNode | null | undefined,
  mediaByIdMap: Map<string, AniListMediaNode> | null = null
): { totalReleasedSeasons: number; releasedIds: string[] } {
  if (!media || typeof media !== "object") {
    return { totalReleasedSeasons: 0, releasedIds: [] };
  }

  const queue: Array<{ node: AniListMediaNode; isRoot: boolean }> = [{ node: media, isRoot: true }];
  const visited = new Set<string>();
  const releasedSet = new Set<string>();

  while (queue.length > 0) {
    const nextItem = queue.shift();
    if (!nextItem) break;
    const { node, isRoot } = nextItem;
    if (!node || typeof node !== "object") continue;
    const idKey =
      node.id !== undefined && node.id !== null && String(node.id).trim() !== ""
        ? String(node.id).trim()
        : isRoot
          ? "__root__"
          : "";
    if (!idKey || visited.has(idKey)) continue;

    const released = isReleasedAniListSeasonNode(node, { isRoot });
    if (!released && !isRoot) {
      visited.add(idKey);
      continue;
    }

    visited.add(idKey);
    if (released) {
      releasedSet.add(idKey);
    }

    const edges = [];
    if (Array.isArray(node?.relations?.edges)) edges.push(...node.relations.edges);
    if (mediaByIdMap instanceof Map && mediaByIdMap.has(idKey)) {
      const hydrated = mediaByIdMap.get(idKey);
      if (Array.isArray(hydrated?.relations?.edges)) edges.push(...hydrated.relations.edges);
    }

    for (const edge of edges) {
      const relType = String(edge?.relationType || "").toUpperCase();
      if ((relType === "SEQUEL" || relType === "PREQUEL") && edge?.node) {
        queue.push({ node: edge.node, isRoot: false });
      }
    }
  }

  return {
    totalReleasedSeasons: releasedSet.size,
    releasedIds: [...releasedSet]
  };
}

export function resolveReleasedSeasonCount({
  tmdbDetails = null,
  tmdbSeasons = 0,
  anilistMedia = null,
  anilistSeasons = 0,
  fallbackSeasons = 0,
  nowDate = new Date()
}: {
  tmdbDetails?: TmdbDetailsLike | null;
  tmdbSeasons?: number;
  anilistMedia?: AniListMediaNode | null;
  anilistSeasons?: number;
  fallbackSeasons?: number;
  nowDate?: Date | string | number;
} = {}): ReleasedSeasonResolution {
  const fromTmdb = tmdbDetails
    ? countReleasedTmdbSeasons(tmdbDetails, nowDate).totalReleasedSeasons
    : Math.max(0, Math.floor(Number(tmdbSeasons) || 0));
  if (fromTmdb > 0) {
    return { totalReleasedSeasons: fromTmdb, seasonSource: "tmdb" };
  }

  const fromAnilist = anilistMedia
    ? computeSeasonCountFromAniListRelations(anilistMedia).totalReleasedSeasons
    : Math.max(0, Math.floor(Number(anilistSeasons) || 0));
  if (fromAnilist > 0) {
    return { totalReleasedSeasons: fromAnilist, seasonSource: "anilist" };
  }

  return {
    totalReleasedSeasons: Math.max(0, Math.floor(Number(fallbackSeasons) || 0)),
    seasonSource: ""
  };
}

export function normalizeCompletedSeasonNumbers(item: SeasonItemLike = {}): number[] {
  if (!item || typeof item !== "object" || !isEpisodicMediaType(item.mediaType || item.category || "tv")) {
    return [];
  }
  const totalReleased = Math.max(0, Math.floor(Number(item.totalReleasedSeasons || item.seasons || 0) || 0));
  const set = new Set<number>();

  if (Array.isArray(item.completedSeasonNumbers)) {
    for (const raw of item.completedSeasonNumbers) {
      const n = Math.floor(Number(raw));
      if (Number.isFinite(n) && n >= 1 && n <= 200) set.add(n);
    }
  } else if (Number(item.completedSeasons) > 0) {
    const count = Math.min(200, Math.floor(Number(item.completedSeasons)));
    for (let i = 1; i <= count; i++) set.add(i);
  } else {
    const curSeason = Math.max(0, Math.floor(Number(item.currentSeason ?? item.season ?? 0) || 0));
    const status = String(item.watchStatus || item.proposedStatus || "").toLowerCase();
    const curEp = Number(item.currentEpisode ?? item.episode ?? 0) || 0;
    if (status === "completed") {
      if (totalReleased === 1) {
        set.add(1);
      } else if (totalReleased > 1 && curSeason >= totalReleased) {
        for (let i = 1; i <= totalReleased; i++) set.add(i);
      } else if (curSeason > 1 && curSeason < totalReleased) {
        for (let i = 1; i <= curSeason; i++) set.add(i);
      }
    } else if (curSeason > 1 && (status === "watching" || curEp > 0)) {
      for (let i = 1; i < curSeason; i++) set.add(i);
    }
  }

  return [...set]
    .filter((n) => totalReleased === 0 || n <= totalReleased)
    .sort((a, b) => a - b);
}

export function evaluateSeasonCompletion(
  item: SeasonItemLike = {},
  lang: Language | string = "en"
): SeasonEvaluation {
  const type = item?.mediaType || item?.category || "tv";
  const rawStatus = String(item?.watchStatus || item?.proposedStatus || "planned") as TriageProposedStatus;

  if (!isEpisodicMediaType(type)) {
    return {
      isEpisodic: false,
      totalReleasedSeasons: 0,
      completedSeasons: 0,
      completedSeasonNumbers: [],
      unwatchedSeasons: [],
      nextAvailableSeason: null,
      isPartiallyCompleted: false,
      isFullyCompleted: rawStatus === "completed",
      badgeText: "",
      effectiveStatus: rawStatus
    };
  }

  const totalReleased = Math.max(0, Math.floor(Number(item.totalReleasedSeasons || item.seasons || 0) || 0));
  const completedNums = normalizeCompletedSeasonNumbers(item);
  const completedCount = completedNums.length;

  let contiguousMax = 0;
  for (let s = 1; s <= (totalReleased || (completedNums[completedNums.length - 1] || 0)); s++) {
    if (completedNums.includes(s)) contiguousMax = s;
    else break;
  }
  if (contiguousMax === 0 && completedNums.length > 0) {
    contiguousMax = completedNums[completedNums.length - 1];
  }

  const unwatched: number[] = [];
  for (let s = 1; s <= totalReleased; s++) {
    if (!completedNums.includes(s)) unwatched.push(s);
  }

  const isPartiallyCompleted = totalReleased > 1 && completedCount > 0 && completedCount < totalReleased;
  const isFullyCompleted = totalReleased > 0 ? completedCount >= totalReleased : rawStatus === "completed";

  let badgeText = "";
  if (isPartiallyCompleted && unwatched.length > 0) {
    const firstAvail = unwatched[0];
    const lastAvail = unwatched[unwatched.length - 1];
    const availRange = firstAvail === lastAvail ? String(firstAvail) : `${firstAvail}–${lastAvail}`;
    const compEn = contiguousMax <= 1 ? "S1" : `S1–S${contiguousMax}`;
    badgeText = lang === "ar"
      ? `مكتمل حتى الموسم ${contiguousMax} — الموسم ${availRange} متاح`
      : `Completed ${compEn} • S${availRange} Available`;
  }

  const fallbackRemaining: TriageProposedStatus =
    item?.remainingSeasonsStatus === "planned" ? "planned" : "watching";
  const effectiveStatus: TriageProposedStatus =
    isPartiallyCompleted && rawStatus === "completed" ? fallbackRemaining : rawStatus;

  return {
    isEpisodic: true,
    totalReleasedSeasons: totalReleased,
    completedSeasons: completedCount,
    completedSeasonNumbers: completedNums,
    unwatchedSeasons: unwatched,
    nextAvailableSeason: unwatched[0] || null,
    isPartiallyCompleted,
    isFullyCompleted,
    badgeText,
    effectiveStatus
  };
}

export function enforceSeasonAwareStatus<T extends SeasonItemLike>(item: T = {} as T): T {
  if (!item || typeof item !== "object") return item;
  const evalRes = evaluateSeasonCompletion(item, "en");
  if (!evalRes.isEpisodic) return { ...item };

  const next: SeasonItemLike = { ...item };
  if (evalRes.totalReleasedSeasons > 0) {
    next.totalReleasedSeasons = evalRes.totalReleasedSeasons;
    if (!next.seasons || Number(next.seasons) < evalRes.totalReleasedSeasons) {
      next.seasons = evalRes.totalReleasedSeasons;
    }
  }
  next.completedSeasonNumbers = evalRes.completedSeasonNumbers;
  next.completedSeasons = evalRes.completedSeasons;

  if (evalRes.isPartiallyCompleted) {
    if (next.watchStatus === "completed") next.watchStatus = evalRes.effectiveStatus;
    if (next.proposedStatus === "completed") next.proposedStatus = evalRes.effectiveStatus;
    if (
      evalRes.nextAvailableSeason &&
      (!next.currentSeason || Number(next.currentSeason) <= evalRes.completedSeasons)
    ) {
      next.currentSeason = evalRes.nextAvailableSeason;
      if (next.season !== undefined) next.season = evalRes.nextAvailableSeason;
    }
  } else if (
    evalRes.isFullyCompleted &&
    evalRes.totalReleasedSeasons > 1 &&
    (item.watchStatus === "completed" || item.proposedStatus === "completed")
  ) {
    if (next.watchStatus !== undefined) next.watchStatus = "completed";
    if (next.proposedStatus !== undefined) next.proposedStatus = "completed";
  }

  return next as T;
}

const ANILIST_STATUS_MAP: Record<string, MediaEntry["watchStatus"]> = {
  CURRENT: "watching",
  REPEATING: "watching",
  COMPLETED: "completed",
  PLANNING: "planned",
  PAUSED: "dropped",
  DROPPED: "dropped"
};

function entryYearNum(media: AniListMediaNode | null | undefined): number {
  return Number(media?.seasonYear || media?.startDate?.year || 0) || 9999;
}

function buildPlainAniListItem(
  entry: AniListListEntryLike,
  media: AniListMediaNode,
  nowIso: string
): MediaEntry {
  const isManga = String(media.type || "").toUpperCase() === "MANGA";
  const genres = Array.isArray(media.genres) ? [...media.genres] : [];
  const totalUnits = isManga ? Number(media.chapters || 0) : Number(media.episodes || 0);
  const progress = Math.max(0, Number(entry.progress || 0) || 0);
  const statusRaw = String(entry.listStatus || entry.status || "").toUpperCase();
  const malId = Number(media.idMal) > 0 ? String(media.idMal) : null;
  return {
    id: isManga ? `anilist-manga:${media.id}` : `anilist:${media.id}`,
    anilist_id: String(media.id),
    ...(malId ? { mal_id: malId } : {}),
    source: isManga ? "anilist-manga" : "anilist",
    mediaType: isManga ? "manga" : "anime",
    category: isManga ? "manga" : "anime",
    isAdult: Boolean(media.isAdult),
    title: media.title?.english || media.title?.romaji || media.title?.native || "Unknown",
    originalTitle: media.title?.romaji || media.title?.native || "",
    year: media.seasonYear
      ? String(media.seasonYear)
      : media.startDate?.year
        ? String(media.startDate.year)
        : "",
    rating: media.averageScore ? Number((media.averageScore / 10).toFixed(1)) : 0,
    userScore: Number(entry.score || 0),
    poster: media.coverImage?.extraLarge || media.coverImage?.large || "",
    backdrop: media.bannerImage || media.coverImage?.extraLarge || "",
    overview: String(media.description || "").replace(/<[^>]+>/g, "").slice(0, 420),
    genres: genres.slice(0, 5),
    watchStatus: ANILIST_STATUS_MAP[statusRaw] || "watching",
    currentEpisode: progress,
    totalEpisodes: totalUnits || Math.max(progress, 1),
    updatedAt: nowIso
  };
}

export function consolidateAniListSeasonalEntries(
  rawEntries: AniListListEntryLike[] = []
): MediaEntry[] {
  const nowIso = new Date().toISOString();
  const entryByMediaId = new Map<string, AniListListEntryLike>();
  const mediaById = new Map<string, AniListMediaNode>();
  const passthrough: MediaEntry[] = [];
  const seasonalIds: string[] = [];

  for (const raw of Array.isArray(rawEntries) ? rawEntries : []) {
    const m = raw?.media;
    if (!m?.id) continue;
    const idStr = String(m.id);
    if (entryByMediaId.has(idStr)) continue;
    const format = String(m.format || "").toUpperCase();
    const isManga = String(m.type || "").toUpperCase() === "MANGA";
    const isSeasonalAnime = !isManga && !ANILIST_NON_SEASONAL_FORMATS.has(format);
    if (!isSeasonalAnime) {
      passthrough.push(buildPlainAniListItem(raw, m, nowIso));
      continue;
    }
    entryByMediaId.set(idStr, raw);
    mediaById.set(idStr, m);
    seasonalIds.push(idStr);
  }

  // Build undirected adjacency across PREQUEL / SEQUEL edges among seasonal entries.
  const adj = new Map<string, Set<string>>();
  const prequelInComp = new Map<string, string>();
  const sequelInComp = new Map<string, string>();
  const addEdge = (a: string, b: string) => {
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a)?.add(b);
    adj.get(b)?.add(a);
  };

  for (const idStr of seasonalIds) {
    const m = mediaById.get(idStr);
    const edges = Array.isArray(m?.relations?.edges) ? m.relations.edges : [];
    for (const edge of edges) {
      const rel = String(edge?.relationType || "").toUpperCase();
      if (rel !== "SEQUEL" && rel !== "PREQUEL") continue;
      const target = edge?.node;
      if (!target?.id) continue;
      const targetId = String(target.id);
      if (!isReleasedAniListSeasonNode(target)) continue;
      if (entryByMediaId.has(targetId)) {
        addEdge(idStr, targetId);
        if (rel === "PREQUEL") {
          prequelInComp.set(idStr, targetId);
          sequelInComp.set(targetId, idStr);
        } else if (rel === "SEQUEL") {
          sequelInComp.set(idStr, targetId);
          prequelInComp.set(targetId, idStr);
        }
      }
    }
  }

  const visited = new Set<string>();
  const consolidated: MediaEntry[] = [];

  for (const startId of seasonalIds) {
    if (visited.has(startId)) continue;
    const compIds: string[] = [];
    const queue = [startId];
    visited.add(startId);
    while (queue.length > 0) {
      const cur = queue.shift();
      if (!cur) break;
      compIds.push(cur);
      for (const nxt of adj.get(cur) || []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }

    // Order entries prequel -> sequel, falling back to year/id order.
    let orderedIds: string[] = [];
    if (compIds.length === 1) {
      orderedIds = compIds;
    } else {
      const roots = compIds
        .filter((id) => !prequelInComp.has(id))
        .sort((a, b) => entryYearNum(mediaById.get(a)) - entryYearNum(mediaById.get(b)) || Number(a) - Number(b));
      const placed = new Set<string>();
      for (const r of roots) {
        let cur: string | undefined = r;
        while (cur && !placed.has(cur) && compIds.includes(cur)) {
          orderedIds.push(cur);
          placed.add(cur);
          cur = sequelInComp.get(cur);
        }
      }
      const leftovers = compIds
        .filter((id) => !placed.has(id))
        .sort((a, b) => entryYearNum(mediaById.get(a)) - entryYearNum(mediaById.get(b)) || Number(a) - Number(b));
      orderedIds.push(...leftovers);
    }

    const ordered = orderedIds
      .map((id) => entryByMediaId.get(id))
      .filter((entry): entry is AniListListEntryLike => Boolean(entry?.media));
    const rootEntry = ordered[0];
    const rootMedia = rootEntry?.media;
    if (!rootEntry || !rootMedia) continue;

    let totalReleasedSeasons = ordered.length;
    for (const e of ordered) {
      const relCount = computeSeasonCountFromAniListRelations(e.media, mediaById).totalReleasedSeasons;
      if (relCount > totalReleasedSeasons) totalReleasedSeasons = relCount;
    }

    const completedSeasonNumbers: number[] = [];
    let activeIdx = -1;
    let hasCurrentIncomplete = false;
    let hasPlannedIncomplete = false;
    let totalScore = 0;
    let scoreCount = 0;

    ordered.forEach((e, idx) => {
      const seasonNum = idx + 1;
      const st = String(e.listStatus || e.status || "").toUpperCase();
      const totalEp = Math.max(0, Number(e.media?.episodes || 0) || 0);
      const prog = Math.max(0, Number(e.progress || 0) || 0);
      const isDone = st === "COMPLETED" || (totalEp > 0 && prog >= totalEp);
      if (isDone) {
        completedSeasonNumbers.push(seasonNum);
      } else {
        if (st === "CURRENT" || st === "REPEATING") {
          hasCurrentIncomplete = true;
          if (activeIdx < 0) activeIdx = idx;
        } else if (st === "PLANNING") {
          hasPlannedIncomplete = true;
        }
      }
      const sc = Number(e.score || 0);
      if (sc > 0) {
        totalScore += sc;
        scoreCount++;
      }
    });

    if (activeIdx < 0) {
      const firstIncomplete = ordered.findIndex((_, idx) => !completedSeasonNumbers.includes(idx + 1));
      activeIdx = firstIncomplete >= 0 ? firstIncomplete : ordered.length - 1;
    }

    const activeEntry = ordered[activeIdx];
    const activeMedia = activeEntry.media;
    const activeRawStatus = String(activeEntry.listStatus || activeEntry.status || "").toUpperCase();
    const remainingSeasonsStatus = hasCurrentIncomplete
      ? "watching"
      : hasPlannedIncomplete
        ? "planned"
        : "watching";

    let watchStatus: MediaEntry["watchStatus"];
    if (totalReleasedSeasons > 0 && completedSeasonNumbers.length >= totalReleasedSeasons) {
      watchStatus = "completed";
    } else if (completedSeasonNumbers.length > 0 && completedSeasonNumbers.length < totalReleasedSeasons) {
      watchStatus = remainingSeasonsStatus;
    } else {
      watchStatus = ANILIST_STATUS_MAP[activeRawStatus] || "watching";
    }

    const currentSeason =
      completedSeasonNumbers.length > 0 && completedSeasonNumbers.length < totalReleasedSeasons && !hasCurrentIncomplete
        ? Math.min(totalReleasedSeasons, completedSeasonNumbers.length + 1)
        : activeIdx + 1;

    const currentEpisode =
      currentSeason > ordered.length ? 0 : Math.max(0, Number(activeEntry.progress || 0) || 0);
    const totalEpisodes =
      currentSeason > ordered.length
        ? 0
        : Math.max(Number(activeMedia?.episodes || 0) || 0, currentEpisode);

    const malId = Number(rootMedia.idMal) > 0 ? String(rootMedia.idMal) : null;
    const genres = Array.isArray(rootMedia.genres) ? [...rootMedia.genres] : [];
    const avgUserScore = scoreCount > 0 ? Number((totalScore / scoreCount).toFixed(1)) : 0;

    consolidated.push(
      enforceSeasonAwareStatus({
        id: `anilist:${rootMedia.id}`,
        anilist_id: String(rootMedia.id),
        ...(malId ? { mal_id: malId } : {}),
        source: "anilist",
        mediaType: "anime",
        category: "anime",
        isAdult: ordered.some((e) => Boolean(e.media?.isAdult)),
        title: rootMedia.title?.english || rootMedia.title?.romaji || rootMedia.title?.native || "Unknown",
        originalTitle: rootMedia.title?.romaji || rootMedia.title?.native || "",
        year: rootMedia.seasonYear
          ? String(rootMedia.seasonYear)
          : rootMedia.startDate?.year
            ? String(rootMedia.startDate.year)
            : "",
        rating: rootMedia.averageScore ? Number((rootMedia.averageScore / 10).toFixed(1)) : 0,
        userScore: avgUserScore,
        poster: rootMedia.coverImage?.extraLarge || rootMedia.coverImage?.large || "",
        backdrop: rootMedia.bannerImage || rootMedia.coverImage?.extraLarge || "",
        overview: String(rootMedia.description || "").replace(/<[^>]+>/g, "").slice(0, 420),
        genres: genres.slice(0, 5),
        watchStatus,
        remainingSeasonsStatus,
        currentSeason,
        currentEpisode,
        totalEpisodes,
        completedSeasons: completedSeasonNumbers.length,
        completedSeasonNumbers,
        totalReleasedSeasons,
        seasons: totalReleasedSeasons,
        seasonSource: "anilist",
        updatedAt: nowIso
      })
    );
  }

  return [...consolidated, ...passthrough];
}
