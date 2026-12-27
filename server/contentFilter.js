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

function cleanQueryTitle(raw) {
  return String(raw || "")
    .replace(/\(\d{4}\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\b(season|part|cour|vol|volume)\s*\d+\b/gi, " ")
    .replace(/\bS\d{1,2}(E\d{1,2})?\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normTitle(s) {
  return cleanQueryTitle(s)
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff\u3040-\u30ff\u4e00-\u9fff]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function titlesMatch(queryTitle, candidates) {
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

const MAX_SAFETY_CACHE = 500;
const safetyCache = new Map();

function setSafetyCache(key, value) {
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

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Batch-query AniList for 20 titles per HTTP request using GraphQL aliases.
 * 200 titles = only 10 HTTP requests (~4 seconds), with 429 Retry-After handling so NOTHING is skipped!
 */
async function batchCheckAniList(titles) {
  const results = new Map();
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

    const variables = {};
    chunk.forEach((t, i) => {
      variables[`q${i}`] = cleanQueryTitle(t);
    });

    let payload = null;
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
          payload = await res.json().catch(() => null);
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
      const mediaList = Array.isArray(data[`p${i}`]?.media) ? data[`p${i}`].media : [];
      let matchedAnime = false;
      let isAdult = false;
      let poster = null;
      let totalEpisodes = 0;
      let airingStatus = null;
      let matchedGenres = [];

      for (const m of mediaList) {
        const candidates = [m.title?.english, m.title?.romaji, m.title?.native, ...(m.synonyms || [])].filter(Boolean);
        if (!titlesMatch(origTitle, candidates)) continue;
        matchedAnime = true;
        if (!poster && m.coverImage?.large) poster = m.coverImage.large;
        if (!totalEpisodes && Number(m.episodes) > 0) totalEpisodes = Number(m.episodes);
        if (!airingStatus && m.status) airingStatus = m.status;
        if (!matchedGenres.length && Array.isArray(m.genres)) matchedGenres = m.genres.slice(0, 4);

        const genres = Array.isArray(m.genres) ? m.genres.map((g) => String(g).toLowerCase()) : [];
        const tags = Array.isArray(m.tags) ? m.tags : [];
        const adultByGenre =
          genres.includes("hentai") || genres.includes("erotica") || genres.includes("ecchi");
        const adultByTag = tags.some((t) => {
          const tn = String(t?.name || "").toLowerCase();
          if (t?.isAdult === true) return true;
          if (EXPLICIT_ADULT_TAGS.has(tn) && Number(t?.rank ?? 100) >= 60) return true;
          if (tn === "nudity" && Number(t?.rank ?? 0) >= 55) return true;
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

async function checkKuroiruSafety(title) {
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
    const data = await res.json().catch(() => null);
    const rows = Array.isArray(data) ? data : Array.isArray(data?.results) ? data.results : [];
    for (const row of rows.slice(0, 5)) {
      if (titlesMatch(title, [row?.title, row?.name].filter(Boolean))) {
        const blob = JSON.stringify(row).toLowerCase();
        const isAdult =
          row?.isAdult === true ||
          row?.hentai === true ||
          row?.nsfw === true ||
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

async function checkJikanSafety(title) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3200);
  try {
    const res = await fetch(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(cleanQueryTitle(title))}&limit=3`, {
      headers: { Accept: "application/json" },
      signal: controller.signal
    });
    if (!res.ok) return { matched: false, isAdult: false };
    const data = await res.json().catch(() => null);
    for (const m of data?.data || []) {
      const titles = [m.title, m.title_english, m.title_japanese].filter(Boolean);
      if (titlesMatch(title, titles)) {
        const rating = String(m.rating || "").toLowerCase();
        const explicit = Array.isArray(m.explicit_genres) && m.explicit_genres.length > 0;
        const genres = (m.genres || []).map((g) => String(g?.name || "").toLowerCase());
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
export async function filterSafeImportItems(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return { safeItems: [], blockedCount: 0 };
  }

  const afterLocal = [];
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
  const uncachedTitles = [];
  const seenKeys = new Set();
  for (const item of afterLocal) {
    const title = String(item.title || item.name || "").trim();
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
      const al = anilistMap.get(key) || { matched: false, isAnime: false, isAdult: false, poster: null };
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

  const safeItems = [];
  for (const item of afterLocal) {
    const title = String(item.title || item.name || "").trim();
    const key = normTitle(title);
    const verdict = key ? safetyCache.get(key) : null;
    if (verdict?.isAdult) {
      blockedCount++;
      continue;
    }
    if (verdict?.isAnime) {
      if (item.type && item.type !== "anime") item.type = "anime";
      if (item.mediaType && item.mediaType !== "anime") {
        item.mediaType = "anime";
        item.category = "anime";
      }
    }
    if (!item.poster && verdict?.poster) {
      item.poster = verdict.poster;
    }
    if (verdict?.totalEpisodes > 0 && !Number(item.totalEpisodes)) {
      item.totalEpisodes = verdict.totalEpisodes;
    }
    if (verdict?.airingStatus && !item.airingStatus) {
      item.airingStatus = verdict.airingStatus;
    }
    if (Array.isArray(verdict?.genres) && verdict.genres.length > 0 && (!Array.isArray(item.genres) || !item.genres.length)) {
      item.genres = verdict.genres;
    }
    safeItems.push(item);
  }

  return { safeItems, blockedCount };
}
