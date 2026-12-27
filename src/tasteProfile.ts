/**
 * Unified User Taste Profile & Personalized Ranking Engine.
 * Drives all 4 core pillars:
 * 1. Smart Recommendations
 * 2. Worth Your Watchlist
 * 3. Personalized Search Ranking
 * 4. AI Supervisor context & suggestions
 */

import type {
  CatalogMediaItem,
  Language,
  MediaEntry,
  TasteFavoriteItem,
  TasteScoreResult,
  UserTasteProfile
} from "./types.ts";

function norm(s: unknown): string {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildUserTasteProfile(
  library: MediaEntry[] = [],
  notInterestedIds: string[] = []
): UserTasteProfile {
  const safeLib = Array.isArray(library) ? library : [];
  const genreWeights = new Map<string, number>();
  const formatWeights = new Map<string, number>();
  const watchedSet = new Set<string>();
  const dislikedSet = new Set<string>(Array.isArray(notInterestedIds) ? notInterestedIds : []);

  // Score each watched/library item by engagement (completed/high-rated > watching > planned)
  const scoredFavorites: TasteFavoriteItem[] = [];

  for (const item of safeLib) {
    if (!item?.title) continue;
    watchedSet.add(norm(item.title));
    if (item.id) watchedSet.add(String(item.id));

    const status = item.watchStatus || "planned";
    const statusWeight =
      status === "completed" ? 3.0 : status === "watching" ? 2.4 : status === "planned" ? 1.1 : 0.4;
    const score = Number(item.userScore || item.rating || 0);
    const scoreBoost = score >= 8 ? 1.6 : score >= 6.5 ? 1.15 : score > 0 && score < 5 ? 0.35 : 1.0;
    const epBoost = Math.min(1.5, 1 + Number(item.currentEpisode || 0) / 40);
    const weight = statusWeight * scoreBoost * epBoost;

    const fmt = String(item.mediaType || item.category || "tv");
    formatWeights.set(fmt, (formatWeights.get(fmt) || 0) + weight);

    for (const g of item.genres || []) {
      const clean = String(typeof g === "string" ? g : g?.name || "").trim();
      if (!clean) continue;
      genreWeights.set(clean, (genreWeights.get(clean) || 0) + weight);
    }

    if (status === "completed" || status === "watching") {
      scoredFavorites.push({
        id: item.id,
        title: item.title,
        mediaType: fmt,
        score,
        currentEpisode: Number(item.currentEpisode || 0),
        genres: item.genres || [],
        weight
      });
    }
  }

  scoredFavorites.sort((a, b) => b.weight - a.weight);

  const topGenres = [...genreWeights.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([genre, weight]) => ({ genre, weight }));

  const topFormats = [...formatWeights.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([format, weight]) => ({ format, weight }));

  return {
    totalItems: safeLib.length,
    topGenres: topGenres.slice(0, 6).map((x) => x.genre),
    genreWeights,
    topFormats: topFormats.map((x) => x.format),
    formatWeights,
    favoriteTitles: scoredFavorites.slice(0, 6),
    watchedSet,
    dislikedSet
  };
}

/**
 * Score any candidate media item against the user's real watched profile.
 */
export function scoreItemForUser(
  item: CatalogMediaItem | null | undefined,
  profile: UserTasteProfile,
  lang: Language | string = "ar"
): TasteScoreResult {
  if (!item?.title) return { score: 0, matchPercent: 75, reason: "" };
  const isAr = lang === "ar";
  const fmt = String(item.mediaType || item.category || "tv");
  let score = Number(item.rating || 0) * 6;
  const matchedGenres: string[] = [];

  const maxGenreWeight = Math.max(...[...profile.genreWeights.values()], 1);
  for (const g of item.genres || []) {
    const clean = String(typeof g === "string" ? g : g?.name || "").trim();
    const w = profile.genreWeights.get(clean) || 0;
    if (w > 0) {
      score += 22 * (w / maxGenreWeight);
      matchedGenres.push(clean);
    }
  }

  const maxFormatWeight = Math.max(...[...profile.formatWeights.values()], 1);
  const fmtWeight = profile.formatWeights.get(fmt) || 0;
  if (fmtWeight > 0) {
    score += 18 * (fmtWeight / maxFormatWeight);
  }

  if (item.poster) score += 6;
  if (item.overview) score += 4;
  if (item.matchPercent) score += (item.matchPercent - 75) * 0.9;

  const matchPercent = Math.min(99, Math.max(76, Math.round(72 + Math.min(27, score * 0.28))));
  let reason = item.reason || "";
  if (!reason) {
    if (matchedGenres.length > 0) {
      reason = isAr
        ? `يطابق اهتمامك بـ ${matchedGenres.slice(0, 2).join(" و ")}`
        : `Matches your love for ${matchedGenres.slice(0, 2).join(" & ")}`;
    } else if (fmtWeight > 0 && profile.favoriteTitles[0]) {
      reason = isAr
        ? `مقترح بناءً على متابعتك لـ ${profile.favoriteTitles[0].title}`
        : `Picked based on ${profile.favoriteTitles[0].title}`;
    } else {
      reason = isAr ? "عمل مميز بتقييم مرتفع" : "Highly rated discovery pick";
    }
  }

  return { score, matchPercent, reason };
}

/**
 * Personalize "Worth Your Watchlist" so it reflects what the user watches,
 * excludes everything already in library or marked Not Interested, and balances formats.
 */
export function rankWorthYourWatchlist({
  pool = [],
  liveRecs = [],
  library = [],
  notInterestedIds = [],
  lang = "ar",
  limit = 8
}: {
  pool?: CatalogMediaItem[];
  liveRecs?: CatalogMediaItem[];
  library?: MediaEntry[];
  notInterestedIds?: string[];
  lang?: Language | string;
  limit?: number;
}): CatalogMediaItem[] {
  const profile = buildUserTasteProfile(library, notInterestedIds);
  const seen = new Set<string>();
  const candidates: Array<CatalogMediaItem & { _tasteScore: number }> = [];

  for (const item of [...pool, ...liveRecs]) {
    if (!item?.id || !item?.title) continue;
    const key = norm(item.title);
    if (!key || seen.has(key)) continue;
    if (profile.watchedSet.has(key) || profile.watchedSet.has(String(item.id))) continue;
    if (profile.dislikedSet.has(item.id)) continue;
    seen.add(key);

    const ranked = scoreItemForUser(item, profile, lang);
    candidates.push({
      ...item,
      _tasteScore: ranked.score,
      matchPercent: item.matchPercent || ranked.matchPercent,
      reason: item.reason || ranked.reason
    });
  }

  candidates.sort((a, b) => b._tasteScore - a._tasteScore);
  return candidates.slice(0, limit);
}

/**
 * Re-rank search results so exact matches stay #1, while close matches
 * get boosted if they fit the user's preferred formats and genres.
 */
export function rankSearchResultsForUser(
  items: CatalogMediaItem[] = [],
  query = "",
  library: MediaEntry[] = [],
  notInterestedIds: string[] = []
): CatalogMediaItem[] {
  const q = norm(query);
  const profile = buildUserTasteProfile(library, notInterestedIds);
  const byTitle = new Map<string, CatalogMediaItem>();

  for (const item of items) {
    if (!item?.title) continue;
    const key = `${norm(item.title)}|${item.mediaType || "tv"}`;
    const existing = byTitle.get(key);
    if (!existing) {
      byTitle.set(key, item);
    } else {
      // Merge richest metadata across providers (poster, rating, genres, episodes)
      byTitle.set(key, {
        ...existing,
        poster: existing.poster || item.poster || "",
        backdrop: existing.backdrop || item.backdrop || "",
        rating: Math.max(Number(existing.rating || 0), Number(item.rating || 0)),
        episodes: existing.episodes || item.episodes || null,
        genres: (existing.genres?.length || 0) >= (item.genres?.length || 0) ? existing.genres : item.genres,
        overview: (existing.overview || "").length >= (item.overview || "").length ? existing.overview : item.overview
      });
    }
  }

  const deduped = [...byTitle.values()];
  return deduped
    .map((item) => {
      const t = norm(item.title);
      const orig = norm(item.originalTitle || "");
      let rel = 0;
      if (q) {
        if (t === q || orig === q) rel += 200;
        else if (t.startsWith(q) || orig.startsWith(q)) rel += 130;
        else if (t.includes(q) || orig.includes(q)) rel += 80;
        else {
          const words = q.split(" ").filter((w) => w.length >= 2);
          const hits = words.filter((w) => t.includes(w) || orig.includes(w)).length;
          rel += hits * 25;
        }
      }
      const taste = scoreItemForUser(item, profile);
      const inLibraryBonus = profile.watchedSet.has(t) ? 12 : 0;
      const posterBonus = item.poster ? 15 : 0;
      return { item, finalScore: rel + taste.score * 0.25 + inLibraryBonus + posterBonus };
    })
    .sort((a, b) => b.finalScore - a.finalScore)
    .map((x) => x.item);
}
