/**
 * Independent multi-layer adult / pornographic / Hentai content filter for platform imports.
 * Never relies solely on the source platform's classification:
 * 1. Independent local classifier (IDs, genres, ratings, English/romaji/Arabic keywords)
 * 2. AniList GraphQL verification (isAdult + genres + explicit tags)
 * 3. Kuroiru (https://kuroiru.co/app) backend verification for anime (with graceful 429/timeout fallback)
 * 4. Jikan / MAL fallback verification (Rx - Hentai / explicit_genres)
 */

const BLOCKED_GENRES = new Set([
  "hentai",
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

const BLOCKED_ID_PREFIXES = [
  "hanime:",
  "hentai:",
  "porn:",
  "xxx:",
  "adult:",
  "jav:",
  "nsfw:",
  "xvideos:",
  "pornhub:",
  "nhentai:"
];

const BLOCKED_TEXT_RE =
  /\b(hentai|porno?|pornography|xxx|erotica|eroge|r-?18|rx\s*-\s*hentai|nsfw|jav|hanime|nhentai|pornhub|xvideos|brazzers|bangbros|onlyfans|doujinshi|uncensored\s+hentai)\b|إباحي|هينتاي|هنتاي|بورن/i;

function normTitle(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, " ")
    .trim();
}

export function isLocallyBlockedAdult(item) {
  if (!item || typeof item !== "object") return false;
  if (item.isAdult === true || item.adult === true || item.nsfw === true) return true;

  const idLower = String(item.id || item._id || "").toLowerCase();
  if (BLOCKED_ID_PREFIXES.some((p) => idLower.startsWith(p))) return true;

  const genres = Array.isArray(item.genres) ? item.genres : [];
  for (const g of genres) {
    if (BLOCKED_GENRES.has(String(g || "").toLowerCase().trim())) return true;
  }

  const rating = String(item.ageRating || item.ratingLabel || item.contentRating || "").toLowerCase().trim();
  if (BLOCKED_GENRES.has(rating) || rating.startsWith("rx") || rating.includes("hentai") || rating.includes("nc-17")) {
    return true;
  }

  const text = `${item.title || item.name || ""} ${item.originalTitle || ""} ${item.overview || ""}`;
  if (BLOCKED_TEXT_RE.test(text)) return true;

  return false;
}

const safetyCache = new Map();

async function checkAniListSafety(title) {
  const key = normTitle(title);
  if (!key) return { matched: false, isAdult: false, isAnime: false, poster: null };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const gql = `query ($search: String) {
      Media(search: $search, type: ANIME) {
        isAdult
        title { romaji english native }
        synonyms
        genres
        tags { name isAdult }
        coverImage { large }
      }
    }`;
    const res = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: gql, variables: { search: title } }),
      signal: controller.signal
    });
    if (!res.ok) return { matched: false, isAdult: false, isAnime: false, poster: null };
    const data = await res.json().catch(() => null);
    const m = data?.data?.Media;
    if (!m) return { matched: false, isAdult: false, isAnime: false, poster: null };

    const candidates = [m.title?.english, m.title?.romaji, m.title?.native, ...(m.synonyms || [])]
      .filter(Boolean)
      .map(normTitle);
    const matched = candidates.some(
      (c) => c === key || (key.length >= 5 && (c.includes(key) || key.includes(c)))
    );
    if (!matched) return { matched: false, isAdult: false, isAnime: false, poster: null };

    const genres = Array.isArray(m.genres) ? m.genres.map((g) => String(g).toLowerCase()) : [];
    const tags = Array.isArray(m.tags) ? m.tags : [];
    const adultByGenre = genres.includes("hentai") || genres.includes("erotica");
    const adultByTag = tags.some((t) => t?.isAdult === true || String(t?.name || "").toLowerCase() === "hentai");
    return {
      matched: true,
      isAnime: true,
      isAdult: Boolean(m.isAdult || adultByGenre || adultByTag),
      poster: m.coverImage?.large || null
    };
  } catch {
    return { matched: false, isAdult: false, isAnime: false, poster: null };
  } finally {
    clearTimeout(timer);
  }
}

async function checkKuroiruSafety(title) {
  const key = normTitle(title);
  if (!key) return { matched: false, isAdult: false };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const url = `https://kuroiru.co/backend/api?type=search&q=${encodeURIComponent(title)}`;
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0 (compatible; MediaLedger/2.2; +https://kuroiru.co/app)",
        Referer: "https://kuroiru.co/app"
      },
      signal: controller.signal
    });
    if (!res.ok) return { matched: false, isAdult: false };
    const data = await res.json().catch(() => null);
    const rows = Array.isArray(data) ? data : Array.isArray(data?.results) ? data.results : [];
    for (const row of rows.slice(0, 5)) {
      const rowTitle = normTitle(row?.title || row?.name || "");
      if (!rowTitle) continue;
      if (rowTitle === key || (key.length >= 5 && (rowTitle.includes(key) || key.includes(rowTitle)))) {
        const blob = JSON.stringify(row).toLowerCase();
        const isAdult =
          row?.isAdult === true ||
          row?.hentai === true ||
          row?.nsfw === true ||
          /\b(hentai|erotica|rx|r-?18|adult)\b/i.test(blob);
        return { matched: true, isAdult };
      }
    }
    return { matched: false, isAdult: false };
  } catch {
    return { matched: false, isAdult: false };
  } finally {
    clearTimeout(timer);
  }
}

async function checkJikanSafety(title) {
  const key = normTitle(title);
  if (!key) return { matched: false, isAdult: false };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(title)}&limit=3`, {
      headers: { Accept: "application/json" },
      signal: controller.signal
    });
    if (!res.ok) return { matched: false, isAdult: false };
    const data = await res.json().catch(() => null);
    for (const m of data?.data || []) {
      const titles = [m.title, m.title_english, m.title_japanese].filter(Boolean).map(normTitle);
      if (titles.some((t) => t === key || (key.length >= 5 && (t.includes(key) || key.includes(t))))) {
        const rating = String(m.rating || "").toLowerCase();
        const explicit = Array.isArray(m.explicit_genres) && m.explicit_genres.length > 0;
        const genres = (m.genres || []).map((g) => String(g?.name || "").toLowerCase());
        const isAdult =
          rating.startsWith("rx") ||
          rating.includes("hentai") ||
          explicit ||
          genres.includes("hentai") ||
          genres.includes("erotica");
        return { matched: true, isAdult };
      }
    }
    return { matched: false, isAdult: false };
  } catch {
    return { matched: false, isAdult: false };
  } finally {
    clearTimeout(timer);
  }
}

export async function inspectTitleSafety(title) {
  const key = normTitle(title);
  if (!key) return { isAdult: false, isAnime: false, poster: null };
  if (safetyCache.has(key)) return safetyCache.get(key);

  const [anilist, kuroiru] = await Promise.all([
    checkAniListSafety(title),
    checkKuroiruSafety(title)
  ]);

  let isAdult = Boolean(anilist.isAdult || kuroiru.isAdult);
  let isAnime = Boolean(anilist.isAnime || kuroiru.matched);

  // If neither AniList nor Kuroiru matched, check Jikan for potential Hentai/Rx anime
  if (!isAdult && !anilist.matched && !kuroiru.matched) {
    const jikan = await checkJikanSafety(title);
    if (jikan.matched) {
      isAnime = true;
      if (jikan.isAdult) isAdult = true;
    }
  }

  const result = { isAdult, isAnime, poster: anilist.poster || null };
  safetyCache.set(key, result);
  return result;
}

/**
 * Filter imported items from any platform (Stremio, AniList, Netflix, IMDb, Letterboxd, MAL, CSV/JSON).
 * Returns { safeItems, blockedCount }.
 */
export async function filterSafeImportItems(items, { maxExternalChecks = 35 } = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    return { safeItems: [], blockedCount: 0 };
  }

  const safeItems = [];
  let blockedCount = 0;
  let externalChecks = 0;

  for (const item of items) {
    if (!item || typeof item !== "object") continue;

    // Layer 1: Independent local classifier (always runs on every item)
    if (isLocallyBlockedAdult(item)) {
      blockedCount++;
      continue;
    }

    // Layer 2: External verification via AniList + Kuroiru + Jikan
    const title = String(item.title || item.name || "").trim();
    if (title && externalChecks < maxExternalChecks) {
      externalChecks++;
      const verdict = await inspectTitleSafety(title);
      if (verdict.isAdult) {
        blockedCount++;
        continue;
      }
      if (verdict.isAnime && item.type && item.type !== "anime") {
        item.type = "anime";
      }
      if (verdict.isAnime && item.mediaType && item.mediaType !== "anime") {
        item.mediaType = "anime";
        item.category = "anime";
      }
      if (!item.poster && verdict.poster) {
        item.poster = verdict.poster;
      }
    }

    safeItems.push(item);
  }

  return { safeItems, blockedCount };
}
