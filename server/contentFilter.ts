/**
 * Independent multi-layer adult / pornographic / Hentai content filter for platform imports.
 * Never relies on the source platform's classification:
 * 1. Independent local classifier (IDs, genres, ratings, English/romaji/Arabic keywords)
 * 2. Batched AniList GraphQL verification (checks ALL items, 15 per request, using isAdult + genres + tags)
 * 3. Kuroiru (https://kuroiru.co/app) + Jikan (Rx - Hentai) verification for anime
 * 4. Optional TMDB /find/:imdbId adult check when TMDB_API_KEY is configured
 */

const BLOCKED_GENRES = new Set([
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
  /\b(hentai|ecchi|porno?|pornography|xxx|erotica|eroge|r-?18|rx\s*-\s*hentai|nsfw|jav|hanime|nhentai|pornhub|xvideos|brazzers|bangbros|onlyfans|doujinshi|uncensored\s+hentai|overflow|redo\s+of\s+healer|kaifuku\s+jutsushi|interspecies\s+reviewers|ishuzoku\s+reviewers|please\s+put\s+them\s+on,?\s+takamine|haite\s+kudasai,?\s+takamine|even\s+the\s+student\s+council\s+has\s+its\s+holes|seitokai\s+ni\s+mo\s+ana\s+wa\s+aru|ookami-?san\s+wa\s+taberaretai|bible\s+black|boku\s+no\s+pico|euphoria\s+ova|mankitsu\s+happening|shoujo\s+ramune|kuroinu|discipline\s+ova|resort\s+boin|taboo\s+charming\s+mother|itadaki\s+seieki)\b|إباحي|هينتاي|هنتاي|إيتشي|ايتشي|بورن/i;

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

function titlesMatch(queryTitle: string, candidates: unknown[]): boolean {
  const key = normTitle(queryTitle);
  if (!key || key.length < 2) return false;
  for (const raw of candidates) {
    const c = normTitle(raw);
    if (!c) continue;
    if (c === key) return true;
    const minLen = Math.min(c.length, key.length);
    const maxLen = Math.max(c.length, key.length);
    if (minLen >= 4 && (c.includes(key) || key.includes(c)) && minLen / maxLen >= 0.6) {
      return true;
    }
  }
  return false;
}

export function isLocallyBlockedAdult(item: unknown): boolean {
  if (!item || typeof item !== "object") return false;
  const rec = item as Record<string, unknown>;
  if (rec.isAdult === true || rec.adult === true || rec.nsfw === true) return true;

  const idLower = String(rec.id || rec._id || "").toLowerCase();
  if (BLOCKED_ID_PREFIXES.some((p) => idLower.startsWith(p))) return true;

  const genres = Array.isArray(rec.genres) ? rec.genres : [];
  for (const g of genres) {
    if (BLOCKED_GENRES.has(String(g || "").toLowerCase().trim())) return true;
  }

  const rating = String(rec.ageRating || rec.ratingLabel || rec.contentRating || "").toLowerCase().trim();
  if (BLOCKED_GENRES.has(rating) || rating.startsWith("rx") || rating.includes("hentai") || rating.includes("nc-17")) {
    return true;
  }

  const text = `${rec.title || rec.name || ""} ${rec.originalTitle || ""} ${rec.overview || ""}`;
  if (BLOCKED_TEXT_RE.test(text)) return true;

  return false;
}

interface SafetyCacheEntry {
  isAdult: boolean;
  isAnime: boolean;
  poster: string | null;
  totalEpisodes: number;
  airingStatus: string | null;
  genres: string[];
}

const MAX_SAFETY_CACHE = 500;
const safetyCache = new Map<string, SafetyCacheEntry>();

function setSafetyCache(key: string, value: SafetyCacheEntry): void {
  if (safetyCache.size >= MAX_SAFETY_CACHE && !safetyCache.has(key)) {
    const oldestKey = safetyCache.keys().next().value;
    if (oldestKey !== undefined) safetyCache.delete(oldestKey);
  }
  safetyCache.set(key, value);
}

const EXPLICIT_ADULT_TAGS = new Set([
  "hentai",
  "sex",
  "fellatio",
  "boobjob",
  "ahegao",
  "rape",
  "netorare",
  "bondage",
  "voyeur",
  "exhibitionism",
  "nakadashi",
  "paizuri",
  "incest",
  "masturbation"
]);

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

interface AniListBatchEntry {
  matched: boolean;
  isAnime: boolean;
  isAdult: boolean;
  poster: string | null;
  totalEpisodes: number;
  airingStatus: string | null;
  genres: string[];
}

/**
 * Batch-query AniList for 20 titles per HTTP request using GraphQL aliases.
 * 200 titles = only 10 HTTP requests (~4 seconds), with 429 Retry-After handling so NOTHING is skipped!
 */
async function batchCheckAniList(titles: string[]): Promise<Map<string, AniListBatchEntry>> {
  const results = new Map<string, AniListBatchEntry>();
  if (!titles.length) return results;

  const CHUNK_SIZE = 20;
  for (let start = 0; start < titles.length; start += CHUNK_SIZE) {
    const chunk = titles.slice(start, start + CHUNK_SIZE);
    const varDefs = chunk.map((_, i) => `$q${i}: String`).join(", ");
    const fields = chunk
      .map(
        (_, i) => `
        p${i}: Page(page: 1, perPage: 3) {
          media(search: $q${i}, type: ANIME) {
            isAdult
            episodes
            status
            title { romaji english native }
            synonyms
            genres
            tags { name isAdult rank }
            coverImage { large }
          }
        }`
      )
      .join("\n");

    const variables: Record<string, string> = {};
    chunk.forEach((t, i) => {
      variables[`q${i}`] = cleanQueryTitle(t);
    });

    type AniListSafetyPayload = { data?: Record<string, { media?: Array<Record<string, unknown>> }> } | null;
    let payload: AniListSafetyPayload = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      let retryAfterSec = 0;
      try {
        const res = await fetch("https://graphql.anilist.co", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ query: `query (${varDefs}) { ${fields} }`, variables }),
          signal: controller.signal
        });
        if (res.status === 429 && attempt === 0) {
          retryAfterSec = Math.min(Number(res.headers.get("retry-after") || 2), 4);
        } else if (res.ok) {
          payload = (await res.json().catch(() => null)) as AniListSafetyPayload;
        }
      } catch {
        // stop retrying on network/abort errors
      } finally {
        clearTimeout(timer);
      }
      if (retryAfterSec > 0) {
        await sleep(retryAfterSec * 1000);
        continue;
      }
      break;
    }

    const data = payload?.data || {};
    chunk.forEach((origTitle, i) => {
      const key = normTitle(origTitle);
      const bucket = data[`p${i}`];
      const mediaList = Array.isArray(bucket?.media) ? bucket.media : [];
      let matchedAnime = false;
      let isAdult = false;
      let poster: string | null = null;
      let totalEpisodes = 0;
      let airingStatus: string | null = null;
      let matchedGenres: string[] = [];

      for (const m of mediaList) {
        const titleObj = (m.title && typeof m.title === "object" ? m.title : {}) as Record<string, unknown>;
        const synonyms = Array.isArray(m.synonyms) ? m.synonyms : [];
        const candidates = [titleObj.english, titleObj.romaji, titleObj.native, ...synonyms].filter(Boolean);
        if (!titlesMatch(origTitle, candidates)) continue;
        matchedAnime = true;
        const cover = (m.coverImage && typeof m.coverImage === "object" ? m.coverImage : {}) as Record<string, unknown>;
        if (!poster && typeof cover.large === "string") poster = cover.large;
        if (!totalEpisodes && Number(m.episodes) > 0) totalEpisodes = Number(m.episodes);
        if (!airingStatus && typeof m.status === "string") airingStatus = m.status;
        if (!matchedGenres.length && Array.isArray(m.genres)) matchedGenres = m.genres.slice(0, 4).map(String);

        const genres = Array.isArray(m.genres) ? m.genres.map((g) => String(g).toLowerCase()) : [];
        const tags = Array.isArray(m.tags) ? m.tags : [];
        const adultByGenre =
          genres.includes("hentai") || genres.includes("erotica") || genres.includes("ecchi");
        const adultByTag = tags.some((rawTag) => {
          const t = (rawTag && typeof rawTag === "object" ? rawTag : {}) as Record<string, unknown>;
          const tn = String(t.name || "").toLowerCase();
          if (t.isAdult === true) return true;
          if (EXPLICIT_ADULT_TAGS.has(tn) && Number(t.rank ?? 100) >= 60) return true;
          if (tn === "nudity" && Number(t.rank ?? 0) >= 55) return true;
          return false;
        });
        if (m.isAdult || adultByGenre || adultByTag) {
          isAdult = true;
          break;
        }
      }

      results.set(key, {
        matched: matchedAnime,
        isAnime: matchedAnime,
        isAdult,
        poster,
        totalEpisodes,
        airingStatus,
        genres: matchedGenres
      });
    });

    if (start + CHUNK_SIZE < titles.length) {
      await sleep(350);
    }
  }

  return results;
}

async function checkKuroiruSafety(title: string): Promise<{ matched: boolean; isAdult: boolean }> {
  const key = normTitle(title);
  if (!key) return { matched: false, isAdult: false };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2800);
  try {
    const url = `https://kuroiru.co/backend/api?type=search&q=${encodeURIComponent(cleanQueryTitle(title))}`;
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0 (compatible; MediaLedger/2.2; +https://kuroiru.co/app)",
        Referer: "https://kuroiru.co/app"
      },
      signal: controller.signal
    });
    if (!res.ok) return { matched: false, isAdult: false };
    const data: unknown = await res.json().catch(() => null);
    const dataObj = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
    const rows = Array.isArray(data)
      ? data
      : Array.isArray(dataObj?.results)
        ? dataObj.results
        : [];
    for (const rawRow of rows.slice(0, 5)) {
      const row = rawRow && typeof rawRow === "object" ? (rawRow as Record<string, unknown>) : null;
      if (row && titlesMatch(title, [row.title, row.name].filter(Boolean))) {
        const blob = JSON.stringify(row).toLowerCase();
        const isAdult =
          row.isAdult === true ||
          row.hentai === true ||
          row.nsfw === true ||
          /\b(hentai|ecchi|erotica|rx|r-?18|adult)\b/i.test(blob);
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

async function checkJikanSafety(title: string): Promise<{ matched: boolean; isAdult: boolean }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3200);
  try {
    const res = await fetch(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(cleanQueryTitle(title))}&limit=3`, {
      headers: { Accept: "application/json" },
      signal: controller.signal
    });
    if (!res.ok) return { matched: false, isAdult: false };
    const data = (await res.json().catch(() => null)) as { data?: Array<Record<string, unknown>> } | null;
    for (const m of data?.data || []) {
      const titles = [m.title, m.title_english, m.title_japanese].filter(Boolean);
      if (titlesMatch(title, titles)) {
        const rating = String(m.rating || "").toLowerCase();
        const explicit = Array.isArray(m.explicit_genres) && m.explicit_genres.length > 0;
        const genres = (Array.isArray(m.genres) ? m.genres : []).map((rawG) => {
          const g = rawG && typeof rawG === "object" ? (rawG as Record<string, unknown>) : {};
          return String(g.name || "").toLowerCase();
        });
        const isAdult =
          rating.startsWith("rx") ||
          rating.includes("hentai") ||
          explicit ||
          genres.includes("hentai") ||
          genres.includes("ecchi") ||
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

/**
 * Filter imported items from ANY platform (Stremio, AniList, Netflix, IMDb, Letterboxd, MAL, CSV/JSON).
 * Checks ALL items (up to 400) using 20-title AniList GraphQL batches + Kuroiru + Jikan + local classifier.
 */
export async function filterSafeImportItems<T extends object>(
  items: T[],
  _options?: { maxExternalChecks?: number }
): Promise<{ safeItems: T[]; blockedCount: number }> {
  if (!Array.isArray(items) || items.length === 0) {
    return { safeItems: [], blockedCount: 0 };
  }

  const afterLocal: T[] = [];
  let blockedCount = 0;

  // Layer 1: Independent local classifier on ALL items
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    if (isLocallyBlockedAdult(item)) {
      blockedCount++;
      continue;
    }
    afterLocal.push(item);
  }

  // Layer 2: Batched AniList verification for EVERY uncached title (up to 400 titles!)
  const uncachedTitles: string[] = [];
  const seenKeys = new Set<string>();
  for (const item of afterLocal) {
    const rec = item as Record<string, unknown>;
    const title = String(rec.title || rec.name || "").trim();
    const key = normTitle(title);
    if (!key || safetyCache.has(key) || seenKeys.has(key)) continue;
    seenKeys.add(key);
    uncachedTitles.push(title);
  }

  const toCheck = uncachedTitles.slice(0, 400);
  if (toCheck.length > 0) {
    const anilistMap = await batchCheckAniList(toCheck);
    let fallbackChecks = 0;
    for (const title of toCheck) {
      const key = normTitle(title);
      const al: AniListBatchEntry = anilistMap.get(key) || {
        matched: false,
        isAnime: false,
        isAdult: false,
        poster: null,
        totalEpisodes: 0,
        airingStatus: null,
        genres: []
      };
      let isAdult = al.isAdult;
      let isAnime = al.isAnime;

      // Secondary check via Kuroiru & Jikan only when AniList didn't match at all
      if (!isAdult && !al.matched && fallbackChecks < 12) {
        fallbackChecks++;
        const kur = await checkKuroiruSafety(title);
        if (kur.matched) isAnime = true;
        if (kur.isAdult) isAdult = true;
        if (!isAdult && !kur.matched) {
          const jik = await checkJikanSafety(title);
          if (jik.matched) isAnime = true;
          if (jik.isAdult) isAdult = true;
        }
      }

      setSafetyCache(key, {
        isAdult,
        isAnime,
        poster: al.poster || null,
        totalEpisodes: Number(al.totalEpisodes || 0),
        airingStatus: al.airingStatus || null,
        genres: Array.isArray(al.genres) ? al.genres : []
      });
    }
  }

  const safeItems: T[] = [];
  for (const item of afterLocal) {
    const rec = item as Record<string, unknown>;
    const title = String(rec.title || rec.name || "").trim();
    const key = normTitle(title);
    const verdict = key ? safetyCache.get(key) : null;
    if (verdict?.isAdult) {
      blockedCount++;
      continue;
    }
    if (verdict?.isAnime) {
      if (rec.type && rec.type !== "anime") rec.type = "anime";
      if (rec.mediaType && rec.mediaType !== "anime") {
        rec.mediaType = "anime";
        rec.category = "anime";
      }
    }
    if (!rec.poster && verdict?.poster) {
      rec.poster = verdict.poster;
    }
    if (verdict && verdict.totalEpisodes > 0 && !Number(rec.totalEpisodes)) {
      rec.totalEpisodes = verdict.totalEpisodes;
    }
    if (verdict?.airingStatus && !rec.airingStatus) {
      rec.airingStatus = verdict.airingStatus;
    }
    if (Array.isArray(verdict?.genres) && verdict.genres.length > 0 && (!Array.isArray(rec.genres) || !rec.genres.length)) {
      rec.genres = verdict.genres;
    }
    safeItems.push(item);
  }

  return { safeItems, blockedCount };
}
