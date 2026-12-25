// Pure shared canonical external-ID extraction, deduplication, and merging helpers.
// Zero DOM/Node-only globals so both server/ and src/ can import directly.

const DIGIT_RE = /^\d+$/;
const IMDB_RE = /^(tt\d{6,10})$/i;
const IMDB_ANY_RE = /(tt\d{6,10})/i;

const cleanDigits = (val) => {
  if (val === null || val === undefined || val === "") return null;
  const s = String(val).trim();
  return DIGIT_RE.test(s) ? s : null;
};

const cleanImdb = (val) => {
  if (val === null || val === undefined || val === "") return null;
  const s = String(val).trim();
  const exact = s.match(IMDB_RE);
  return exact ? exact[1].toLowerCase() : null;
};

export function extractExternalIds(item = {}) {
  if (!item || typeof item !== "object") {
    return { mal_id: null, tmdb_id: null, imdb_id: null, comicvine_id: null };
  }
  const idStr = String(item.id || "").trim();
  const prov = String(item.provider || item.source || "").toLowerCase();
  const sourceDigits = cleanDigits(item.sourceId);

  let mal_id = cleanDigits(item.mal_id);
  if (!mal_id) {
    const m = idStr.match(/^(?:jikan|mal)-(\d+)$/i) || idStr.match(/^(?:jikan-manga|mal-manga):(\d+)$/i);
    if (m?.[1]) mal_id = m[1];
    else if ((prov === "jikan" || prov === "jikan-manga") && sourceDigits) mal_id = sourceDigits;
  }

  let tmdb_id = cleanDigits(item.tmdb_id);
  if (!tmdb_id) {
    const m = idStr.match(/^tmdb-(?:movie|tv)-(\d+)$/i);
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

export function withExternalIds(item) {
  if (!item || typeof item !== "object") return item;
  const ids = extractExternalIds(item);
  const next = { ...item };
  if (ids.mal_id) next.mal_id = ids.mal_id;
  if (ids.tmdb_id) next.tmdb_id = ids.tmdb_id;
  if (ids.imdb_id) {
    next.imdb_id = ids.imdb_id;
    next.imdbId = ids.imdb_id;
  }
  if (ids.comicvine_id) next.comicvine_id = ids.comicvine_id;
  return next;
}

export function getExternalIdKeys(item) {
  if (!item || typeof item !== "object") return [];
  const ids = extractExternalIds(item);
  const mediaType = String(item.mediaType || "").toLowerCase();
  const keys = [];
  if (ids.imdb_id) keys.push(`imdb:${ids.imdb_id}`);
  if (ids.tmdb_id) keys.push(`tmdb:${mediaType === "movie" ? "movie" : "tv"}:${ids.tmdb_id}`);
  if (ids.mal_id) keys.push(`mal:${mediaType === "manga" ? "manga" : "anime"}:${ids.mal_id}`);
  if (ids.comicvine_id) keys.push(`comicvine:${ids.comicvine_id}`);
  if (item.id !== undefined && item.id !== null && String(item.id).trim() !== "") {
    keys.push(`id:${String(item.id).trim()}`);
  }
  return keys;
}

export function findDuplicateEntry(collection = [], candidate) {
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

const isNonEmpty = (val) => {
  if (val === undefined || val === null || val === "") return false;
  if (Array.isArray(val)) return val.length > 0;
  return true;
};

const validScore = (val) => {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Number(n.toFixed(1)) : null;
};

const METADATA_FIELDS = [
  "ratingSource",
  "malScore",
  "imdbRating",
  "tmdbRating",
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
  "episodes",
  "volumes",
  "seasons",
  "runtime",
  "network",
  "year",
  "originalTitle",
  "lastSyncedAt"
];

export function mergeMediaRecord(existing, incoming, { preserveUserFields = true } = {}) {
  if (!existing) return withExternalIds(incoming);
  if (!incoming) return withExternalIds(existing);

  const a = withExternalIds(existing);
  const b = withExternalIds(incoming);
  const merged = {
    ...a,
    id: a.id || b.id,
    mediaType: a.mediaType || b.mediaType || "tv"
  };

  for (const idKey of ["mal_id", "tmdb_id", "imdb_id", "comicvine_id"]) {
    const val = a[idKey] || b[idKey];
    if (val) merged[idKey] = val;
  }
  if (merged.imdb_id) merged.imdbId = merged.imdb_id;

  for (const field of METADATA_FIELDS) {
    if (field === "voteCount") {
      const nextVotes = Math.max(Number(a.voteCount || 0), Number(b.voteCount || 0));
      if (nextVotes > 0) merged.voteCount = nextVotes;
      continue;
    }
    if (isNonEmpty(b[field])) {
      if (field === "overview" && isNonEmpty(a.overview) && String(b.overview).length < 40 && String(a.overview).length >= 40) {
        continue;
      }
      if (field === "poster" && isNonEmpty(a.poster) && !b.poster) {
        continue;
      }
      merged[field] = b[field];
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

  return merged;
}

export function dedupeByExternalIds(items = [], { preserveUserFields = false } = {}) {
  const result = [];
  const keyToIndex = new Map();

  for (const rawItem of Array.isArray(items) ? items : []) {
    if (!rawItem || typeof rawItem !== "object") continue;
    const item = withExternalIds(rawItem);
    const keys = getExternalIdKeys(item);
    let matchedIdx = -1;
    for (const key of keys) {
      if (keyToIndex.has(key)) {
        matchedIdx = keyToIndex.get(key);
        break;
      }
    }

    if (matchedIdx >= 0) {
      const merged = mergeMediaRecord(result[matchedIdx], item, { preserveUserFields });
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
