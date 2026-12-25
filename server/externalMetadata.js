import {
  cleanSynopsisText,
  isPlaceholderOverview,
  normalizeYouTubeTrailer
} from "../src/mediaDetails.js";
import { extractExternalIds } from "../src/externalIds.js";

const DEFAULT_UA = "MediaLedger/3.0 (https://github.com/homz7120/Media-Ledger)";

export function createMetadataCache({ maxEntries = 500, defaultTtlMs = 15 * 60 * 1000 } = {}) {
  const store = new Map();

  return {
    async getOrLoad(key, loader, ttlMs = defaultTtlMs) {
      const now = Date.now();
      const existing = store.get(key);
      if (existing && existing.expires > now) {
        return existing.promise;
      }
      if (store.size >= maxEntries) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) store.delete(oldestKey);
      }
      const promise = Promise.resolve().then(loader);
      store.set(key, { expires: now + ttlMs, promise });
      try {
        const value = await promise;
        return value;
      } catch (err) {
        store.delete(key);
        throw err;
      }
    },
    clear() {
      store.clear();
    },
    size() {
      return store.size;
    }
  };
}

export function createJikanLimiter({
  minIntervalMs = 360,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
} = {}) {
  let lastStart = 0;
  let queue = Promise.resolve();

  return function schedule(task) {
    const run = queue.then(async () => {
      const now = Date.now();
      const elapsed = lastStart ? now - lastStart : minIntervalMs;
      const waitMs = Math.max(0, minIntervalMs - elapsed);
      if (waitMs > 0) await sleep(waitMs);
      lastStart = Date.now();
      return task();
    });
    queue = run.catch(() => {});
    return run;
  };
}

export function createComicVineLimiter({
  minIntervalMs = 1000,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
} = {}) {
  return createJikanLimiter({ minIntervalMs, sleep });
}

export const defaultMetadataCache = createMetadataCache();
export const defaultJikanLimiter = createJikanLimiter();
export const defaultComicVineLimiter = createComicVineLimiter();

function makeError(message, status = 502) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function fetchJson(url, { fetchImpl = globalThis.fetch, headers = {}, timeoutMs = 10000 } = {}) {
  const res = await fetchImpl(url, {
    headers: { Accept: "application/json", "User-Agent": DEFAULT_UA, ...headers },
    signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined
  });
  if (!res.ok) {
    throw makeError(`Provider HTTP ${res.status}`, res.status);
  }
  return res.json();
}

export async function jikanFetch(
  pathname,
  {
    fetchImpl = globalThis.fetch,
    cache = defaultMetadataCache,
    limiter = defaultJikanLimiter,
    ttlMs = 15 * 60 * 1000,
    retryDelayMs = 1100,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  } = {}
) {
  const normalizedPath = pathname.startsWith("/") ? pathname : `/${pathname}`;
  const cacheKey = `jikan:${normalizedPath}`;
  return cache.getOrLoad(
    cacheKey,
    () =>
      limiter(async () => {
        const url = `https://api.jikan.moe/v4${normalizedPath}`;
        const doRequest = () =>
          fetchImpl(url, {
            headers: { Accept: "application/json", "User-Agent": DEFAULT_UA },
            signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(10000) : undefined
          });
        let res = await doRequest();
        if (res.status === 429) {
          await sleep(Math.max(retryDelayMs, 1100));
          res = await doRequest();
        }
        if (!res.ok) {
          throw makeError(`Jikan HTTP ${res.status}`, res.status);
        }
        return res.json();
      }),
    ttlMs
  );
}

function mapJikanStatus(raw = "") {
  const v = String(raw || "").toLowerCase();
  if (/hiatus/.test(v)) return "hiatus";
  if (/cancel|discontinu/.test(v)) return "cancelled";
  if (/finished|complete/.test(v)) return "finished";
  if (/publishing|airing|ongoing/.test(v)) return "ongoing";
  return "unknown";
}

export function normalizeJikanAnime(anime) {
  if (!anime) return null;
  const rawScore = Number(anime.score);
  const score = Number.isFinite(rawScore) && rawScore > 0 ? Number(rawScore.toFixed(1)) : null;
  const title = anime.title_english || anime.title || "Untitled anime";
  const image =
    anime.images?.webp?.large_image_url ||
    anime.images?.jpg?.large_image_url ||
    anime.images?.jpg?.image_url ||
    null;
  const trailer = normalizeYouTubeTrailer({
    youtubeId: anime.trailer?.youtube_id,
    embedUrl: anime.trailer?.embed_url,
    watchUrl: anime.trailer?.url,
    title: `${title} Official Trailer`
  });
  return {
    id: `jikan-${anime.mal_id}`,
    sourceId: String(anime.mal_id),
    mal_id: String(anime.mal_id),
    provider: "jikan",
    mediaType: "anime",
    title,
    originalTitle: anime.title_japanese || anime.title || "",
    year: String(anime.year || anime.aired?.prop?.from?.year || ""),
    date: anime.aired?.from || null,
    overview: cleanSynopsisText(anime.synopsis || ""),
    background: cleanSynopsisText(anime.background || ""),
    poster: image,
    backdrop: anime.trailer?.images?.maximum_image_url || null,
    rating: score,
    malScore: score,
    ratingSource: score ? "MAL" : "",
    voteCount: Number(anime.scored_by || 0),
    genres: (anime.genres || []).map((g) => g.name).filter(Boolean),
    themes: (anime.themes || []).map((t) => t.name).filter(Boolean),
    studios: (anime.studios || []).map((s) => s.name).filter(Boolean),
    url: anime.url || `https://myanimelist.net/anime/${anime.mal_id}`,
    malUrl: anime.url || `https://myanimelist.net/anime/${anime.mal_id}`,
    status: anime.status || "",
    runtime: anime.duration || "",
    season: anime.season || "",
    source: anime.source || "",
    seasons: null,
    episodes: anime.episodes ?? null,
    network: (anime.studios || []).map((s) => s.name).join(", ") || "",
    trailer
  };
}

export function normalizeJikanManga(manga) {
  if (!manga) return null;
  const rawScore = Number(manga.score);
  const score = Number.isFinite(rawScore) && rawScore > 0 ? Number(rawScore.toFixed(1)) : null;
  const title = manga.title_english || manga.title || "Untitled manga";
  const image =
    manga.images?.webp?.large_image_url ||
    manga.images?.jpg?.large_image_url ||
    manga.images?.jpg?.image_url ||
    null;
  const trailer = normalizeYouTubeTrailer({
    youtubeId: manga.trailer?.youtube_id,
    embedUrl: manga.trailer?.embed_url,
    watchUrl: manga.trailer?.url,
    title: `${title} Trailer`
  });
  const authors = (manga.authors || []).map((a) => a.name).filter(Boolean);
  return {
    id: `jikan-manga:${manga.mal_id}`,
    sourceId: String(manga.mal_id),
    mal_id: String(manga.mal_id),
    provider: "jikan-manga",
    source: "jikan-manga",
    mediaType: "manga",
    title,
    originalTitle: manga.title_japanese || manga.title || "",
    year: String(manga.published?.prop?.from?.year || ""),
    date: manga.published?.from || null,
    overview: cleanSynopsisText(manga.synopsis || ""),
    background: cleanSynopsisText(manga.background || ""),
    poster: image,
    backdrop: image,
    rating: score,
    malScore: score,
    ratingSource: score ? "MAL" : "",
    voteCount: Number(manga.scored_by || 0),
    genres: (manga.genres || []).map((g) => g.name).filter(Boolean),
    themes: (manga.themes || []).map((t) => t.name).filter(Boolean),
    authors,
    status: mapJikanStatus(manga.status),
    episodes: Number(manga.chapters || 0) || null,
    volumes: Number(manga.volumes || 0) || null,
    url: manga.url || `https://myanimelist.net/manga/${manga.mal_id}`,
    malUrl: manga.url || `https://myanimelist.net/manga/${manga.mal_id}`,
    network: authors.join(", "),
    trailer
  };
}

function normMatchText(s = "") {
  return String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\u0600-\u06ff\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function pickBestTitleMatch(candidates = [], { title = "", originalTitle = "", year = "" } = {}) {
  if (!Array.isArray(candidates) || !candidates.length) return null;
  const queries = [normMatchText(title), normMatchText(originalTitle)].filter(Boolean);
  if (!queries.length) return candidates[0] || null;
  const targetYear = parseInt(String(year || "").slice(0, 4), 10);

  let best = null;
  let bestScore = -1;

  for (const cand of candidates) {
    const candTitles = [
      cand.title,
      cand.title_english,
      cand.title_japanese,
      cand.originalTitle,
      cand.name
    ]
      .map(normMatchText)
      .filter(Boolean);
    let score = 0;
    for (const q of queries) {
      const qTokens = q.split(" ").filter((t) => t.length >= 2);
      for (const ct of candTitles) {
        if (ct === q) score = Math.max(score, 100);
        else if (ct.startsWith(q) || q.startsWith(ct) || ct.includes(q) || q.includes(ct)) {
          score = Math.max(score, 80);
        } else if (qTokens.length) {
          const cTokens = new Set(ct.split(" ").filter((t) => t.length >= 2));
          const overlap = qTokens.filter((t) => cTokens.has(t)).length;
          if (overlap > 0) {
            const ratio = overlap / Math.max(qTokens.length, 1);
            score = Math.max(score, Math.round(ratio * 65));
          }
        }
      }
    }

    const candYear = parseInt(
      String(cand.year || cand.release_date || cand.first_air_date || cand.start_year || cand.aired?.prop?.from?.year || cand.published?.prop?.from?.year || "").slice(0, 4),
      10
    );
    if (score >= 45 && Number.isFinite(targetYear) && Number.isFinite(candYear) && Math.abs(targetYear - candYear) <= 1) {
      score += 10;
    }

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return bestScore >= 45 ? best : null;
}

export function pickBestTMDBTrailer(videos = []) {
  if (!Array.isArray(videos) || !videos.length) return null;
  const yt = videos.filter((v) => v && String(v.site || "").toLowerCase() === "youtube" && v.key);
  if (!yt.length) return null;

  const rank = (v) => {
    const t = String(v.type || "").toLowerCase();
    const official = Boolean(v.official);
    if (t === "trailer" && official) return 4;
    if (t === "trailer") return 3;
    if (t === "teaser" && official) return 2;
    if (t === "teaser") return 1;
    return 0;
  };

  const sorted = [...yt].sort((a, b) => rank(b) - rank(a));
  const best = sorted[0];
  return normalizeYouTubeTrailer({
    youtubeId: best.key,
    title: best.name || "Official Trailer"
  });
}

export async function fetchOMDbMetadata({
  imdbId = "",
  title = "",
  year = "",
  mediaType = "movie",
  apiKey = "",
  fetchImpl = globalThis.fetch,
  cache = defaultMetadataCache
} = {}) {
  const key = String(apiKey || "").trim();
  if (!key || (!imdbId && !title)) return null;
  const cleanImdb = /^tt\d{6,10}$/.test(String(imdbId || "").trim()) ? String(imdbId).trim() : "";
  const cacheKey = `omdb:${cleanImdb || `${mediaType}:${normMatchText(title)}:${year || ""}`}`;

  return cache.getOrLoad(
    cacheKey,
    async () => {
      const request = async (useYear) => {
        const url = new URL("https://www.omdbapi.com/");
        url.searchParams.set("apikey", key);
        url.searchParams.set("plot", "full");
        if (cleanImdb) {
          url.searchParams.set("i", cleanImdb);
        } else {
          url.searchParams.set("t", String(title).trim());
          url.searchParams.set("type", mediaType === "movie" ? "movie" : "series");
          if (useYear && /^\d{4}$/.test(String(year || "").slice(0, 4))) {
            url.searchParams.set("y", String(year).slice(0, 4));
          }
        }
        return fetchJson(url.href, { fetchImpl });
      };

      let data = await request(true);
      if ((!data || data.Response === "False") && !cleanImdb && year) {
        data = await request(false);
      }
      if (!data || data.Response === "False") return null;

      const rawRating = Number(data.imdbRating);
      const imdbRating = Number.isFinite(rawRating) && rawRating > 0 ? Number(rawRating.toFixed(1)) : null;
      const plot = data.Plot && data.Plot !== "N/A" ? cleanSynopsisText(data.Plot) : "";
      const votesNum = parseInt(String(data.imdbVotes || "").replace(/,/g, ""), 10);

      const resolvedImdb = data.imdbID && data.imdbID !== "N/A" ? data.imdbID : cleanImdb;
      return {
        imdbId: resolvedImdb,
        imdb_id: resolvedImdb,
        imdbRating,
        imdbVotes: Number.isFinite(votesNum) && votesNum > 0 ? votesNum : 0,
        fullPlot: plot,
        poster: data.Poster && data.Poster !== "N/A" ? data.Poster : ""
      };
    },
    6 * 60 * 60 * 1000
  );
}

export function normalizeComicVineVolume(v) {
  if (!v) return null;
  const deck = cleanSynopsisText(v.deck || "");
  const description = cleanSynopsisText(v.description || "");
  const poster = v.image?.medium_url || v.image?.small_url || v.image?.original_url || "";
  const backdrop = v.image?.super_url || v.image?.screen_large_url || v.image?.original_url || poster || "";
  const issues = Number(v.count_of_issues || 0) || null;
  return {
    id: `comicvine:${v.id}`,
    sourceId: String(v.id),
    comicvine_id: String(v.id),
    provider: "comicvine",
    source: "comicvine",
    mediaType: "comic",
    title: v.name || "Untitled comic",
    originalTitle: v.name || "",
    year: v.start_year ? String(v.start_year) : "",
    deck,
    description,
    overview: deck || description || "",
    poster,
    backdrop,
    rating: null,
    ratingSource: "",
    genres: ["Comics"],
    status: "unknown",
    episodes: issues,
    network: v.publisher?.name || "",
    url: v.site_detail_url || "",
    trailer: null
  };
}

export async function searchComicVineVolumes(
  query = "",
  {
    apiKey = "",
    limit = 16,
    fetchImpl = globalThis.fetch,
    cache = defaultMetadataCache,
    limiter = defaultComicVineLimiter
  } = {}
) {
  const key = String(apiKey || "").trim();
  if (!key) return [];
  const q = String(query || "").trim();
  const cacheKey = `comicvine:search:${normMatchText(q)}:${limit}`;
  return cache.getOrLoad(
    cacheKey,
    () =>
      limiter(async () => {
        const url = new URL("https://comicvine.gamespot.com/api/volumes/");
        url.searchParams.set("api_key", key);
        url.searchParams.set("format", "json");
        url.searchParams.set("limit", String(limit));
        url.searchParams.set(
          "field_list",
          "id,name,start_year,deck,description,image,publisher,count_of_issues,site_detail_url"
        );
        if (q) {
          url.searchParams.set("filter", `name:${q}`);
        } else {
          url.searchParams.set("sort", "count_of_issues:desc");
        }
        const data = await fetchJson(url.href, { fetchImpl });
        if (!data || data.status_code !== 1 || !Array.isArray(data.results)) return [];
        return data.results.map(normalizeComicVineVolume).filter(Boolean);
      }),
    30 * 60 * 1000
  );
}

export async function fetchComicVineVolumeById(
  volumeId,
  {
    apiKey = "",
    fetchImpl = globalThis.fetch,
    cache = defaultMetadataCache,
    limiter = defaultComicVineLimiter
  } = {}
) {
  const key = String(apiKey || "").trim();
  const id = String(volumeId || "").trim();
  if (!key || !/^\d+$/.test(id)) return null;
  const cacheKey = `comicvine:vol:${id}`;
  return cache.getOrLoad(
    cacheKey,
    () =>
      limiter(async () => {
        const url = new URL(`https://comicvine.gamespot.com/api/volume/4050-${id}/`);
        url.searchParams.set("api_key", key);
        url.searchParams.set("format", "json");
        url.searchParams.set(
          "field_list",
          "id,name,start_year,deck,description,image,publisher,count_of_issues,site_detail_url"
        );
        const data = await fetchJson(url.href, { fetchImpl });
        if (!data || data.status_code !== 1 || !data.results) return null;
        return normalizeComicVineVolume(data.results);
      }),
    30 * 60 * 1000
  );
}

export async function fetchOpenLibraryWorkDescription(
  rawId,
  { fetchImpl = globalThis.fetch, cache = defaultMetadataCache } = {}
) {
  const match = String(rawId || "").match(/OL\d+W/i);
  if (!match) return "";
  const workId = match[0].toUpperCase();
  const cacheKey = `openlib:work:${workId}`;
  return cache.getOrLoad(
    cacheKey,
    async () => {
      const data = await fetchJson(`https://openlibrary.org/works/${workId}.json`, { fetchImpl });
      const desc = typeof data?.description === "string" ? data.description : data?.description?.value || "";
      return cleanSynopsisText(desc);
    },
    60 * 60 * 1000
  );
}

export async function resolveExternalMetadata(
  {
    id = "",
    mediaType = "tv",
    title = "",
    originalTitle = "",
    year = "",
    provider = "",
    sourceId = "",
    mal_id: inputMalId = "",
    tmdb_id: inputTmdbId = "",
    imdb_id: inputImdbId = "",
    imdbId: inputImdbIdAlt = "",
    comicvine_id: inputComicVineId = "",
    lang = "en"
  } = {},
  {
    tmdbRequest = null,
    hasTMDB = false,
    omdbApiKey = "",
    comicVineApiKey = "",
    fetchImpl = globalThis.fetch,
    cache = defaultMetadataCache,
    limiter = defaultJikanLimiter,
    comicVineLimiter = defaultComicVineLimiter
  } = {}
) {
  const providersUsed = [];
  const enriched = {};
  const idStr = String(id || "");
  const knownIds = extractExternalIds({
    id,
    provider,
    sourceId,
    mediaType,
    mal_id: inputMalId,
    tmdb_id: inputTmdbId,
    imdb_id: inputImdbId || inputImdbIdAlt,
    comicvine_id: inputComicVineId
  });

  if (mediaType === "anime") {
    try {
      let animeData = null;
      if (knownIds.mal_id) {
        const res = await jikanFetch(`/anime/${knownIds.mal_id}/full`, { fetchImpl, cache, limiter });
        animeData = res?.data || null;
      } else {
        const firstQuery = String(originalTitle || title || "").trim();
        if (firstQuery) {
          let res = await jikanFetch(`/anime?q=${encodeURIComponent(firstQuery)}&limit=6&sfw=true`, {
            fetchImpl,
            cache,
            limiter
          });
          let list = Array.isArray(res?.data) ? res.data : [];
          if (!list.length && originalTitle && title && originalTitle !== title) {
            res = await jikanFetch(`/anime?q=${encodeURIComponent(title)}&limit=6&sfw=true`, {
              fetchImpl,
              cache,
              limiter
            });
            list = Array.isArray(res?.data) ? res.data : [];
          }
          animeData = pickBestTitleMatch(list, { title, originalTitle, year });
        }
      }
      if (animeData) {
        const norm = normalizeJikanAnime(animeData);
        if (norm) {
          providersUsed.push("jikan");
          Object.assign(enriched, {
            mal_id: norm.mal_id,
            rating: norm.rating,
            malScore: norm.malScore,
            ratingSource: norm.ratingSource,
            voteCount: norm.voteCount,
            overview: norm.overview,
            background: norm.background,
            trailer: norm.trailer,
            malUrl: norm.malUrl,
            url: norm.url,
            genres: norm.genres,
            themes: norm.themes,
            studios: norm.studios,
            episodes: norm.episodes,
            runtime: norm.runtime,
            season: norm.season,
            source: norm.source,
            status: norm.status,
            network: norm.network,
            poster: norm.poster,
            backdrop: norm.backdrop
          });
        }
      }
    } catch {
      // swallow so UI can keep existing data
    }
    return { item: enriched, providersUsed };
  }

  if (mediaType === "manga") {
    try {
      let mangaData = null;
      if (knownIds.mal_id) {
        const res = await jikanFetch(`/manga/${knownIds.mal_id}/full`, { fetchImpl, cache, limiter });
        mangaData = res?.data || null;
      } else {
        const q = String(title || originalTitle || "").trim();
        if (q) {
          const res = await jikanFetch(`/manga?q=${encodeURIComponent(q)}&limit=6&sfw=true`, {
            fetchImpl,
            cache,
            limiter
          });
          mangaData = pickBestTitleMatch(res?.data || [], { title, originalTitle, year });
        }
      }
      if (mangaData) {
        const norm = normalizeJikanManga(mangaData);
        if (norm) {
          providersUsed.push("jikan-manga");
          Object.assign(enriched, {
            mal_id: norm.mal_id,
            rating: norm.rating,
            malScore: norm.malScore,
            ratingSource: norm.ratingSource,
            voteCount: norm.voteCount,
            overview: norm.overview,
            background: norm.background,
            trailer: norm.trailer,
            authors: norm.authors,
            malUrl: norm.malUrl,
            url: norm.url,
            episodes: norm.episodes,
            volumes: norm.volumes,
            status: norm.status,
            genres: norm.genres,
            themes: norm.themes,
            network: norm.network,
            poster: norm.poster
          });
        }
      }
    } catch {
      // keep existing metadata if Jikan is unreachable
    }
    return { item: enriched, providersUsed };
  }

  if (mediaType === "movie" || mediaType === "tv") {
    const tmdbType = mediaType === "movie" ? "movie" : "tv";
    let tmdbId = knownIds.tmdb_id || "";
    let imdbId = knownIds.imdb_id || "";
    let tmdbDetails = null;
    let tvmazeRating = null;

    if (hasTMDB && typeof tmdbRequest === "function") {
      try {
        if (!tmdbId && imdbId) {
          const found = await cache.getOrLoad(
            `tmdb:find:${imdbId}`,
            () => tmdbRequest(`/find/${imdbId}`, { external_source: "imdb_id" }),
            30 * 60 * 1000
          );
          const arr = tmdbType === "movie" ? found?.movie_results : found?.tv_results;
          if (arr?.[0]?.id) tmdbId = String(arr[0].id);
        }
        if (!tmdbId && title) {
          const searchRes = await cache.getOrLoad(
            `tmdb:search:${tmdbType}:${normMatchText(title)}:${year || ""}`,
            () =>
              tmdbRequest(`/search/${tmdbType}`, {
                query: title,
                include_adult: false,
                language: "en-US",
                ...(year && /^\d{4}$/.test(String(year).slice(0, 4))
                  ? { [tmdbType === "movie" ? "year" : "first_air_date_year"]: String(year).slice(0, 4) }
                  : {})
              }),
            30 * 60 * 1000
          );
          const match = pickBestTitleMatch(searchRes?.results || [], { title, originalTitle, year });
          if (match?.id) tmdbId = String(match.id);
        }
        if (tmdbId) {
          tmdbDetails = await cache.getOrLoad(
            `tmdb:detail:${tmdbType}:${tmdbId}`,
            () =>
              tmdbRequest(`/${tmdbType}/${tmdbId}`, {
                language: "en-US",
                append_to_response: "videos,external_ids,translations"
              }),
            30 * 60 * 1000
          );
        }
      } catch {
        tmdbDetails = null;
      }
    }

    if (tmdbDetails) {
      providersUsed.push("tmdb");
      const rawVote = Number(tmdbDetails.vote_average);
      const tmdbRating = Number.isFinite(rawVote) && rawVote > 0 ? Number(rawVote.toFixed(1)) : null;
      const arOverview =
        lang === "ar"
          ? cleanSynopsisText(
              (tmdbDetails.translations?.translations || []).find((tr) => tr.iso_639_1 === "ar")?.data?.overview || ""
            )
          : "";
      const enOverview = cleanSynopsisText(tmdbDetails.overview || "");
      const chosenOverview = arOverview || enOverview;
      if (tmdbDetails.external_ids?.imdb_id) imdbId = tmdbDetails.external_ids.imdb_id;
      else if (tmdbDetails.imdb_id) imdbId = tmdbDetails.imdb_id;

      Object.assign(enriched, {
        tmdb_id: String(tmdbId),
        tmdbRating,
        rating: tmdbRating,
        ratingSource: tmdbRating ? "TMDB" : "",
        voteCount: Number(tmdbDetails.vote_count || 0),
        overview: chosenOverview,
        shortIntro: chosenOverview,
        tagline: tmdbDetails.tagline || "",
        trailer: pickBestTMDBTrailer(tmdbDetails.videos?.results || []),
        imdbId,
        ...(imdbId ? { imdb_id: String(imdbId).toLowerCase() } : {}),
        poster: tmdbDetails.poster_path ? `https://image.tmdb.org/t/p/w500${tmdbDetails.poster_path}` : undefined,
        backdrop: tmdbDetails.backdrop_path ? `https://image.tmdb.org/t/p/w1280${tmdbDetails.backdrop_path}` : undefined,
        genres: Array.isArray(tmdbDetails.genres) ? tmdbDetails.genres.map((g) => g.name).filter(Boolean) : undefined,
        runtime: tmdbDetails.runtime || tmdbDetails.episode_run_time?.[0] || undefined,
        seasons: tmdbDetails.number_of_seasons || undefined,
        episodes: tmdbDetails.number_of_episodes || undefined,
        network: (tmdbDetails.networks || []).map((n) => n.name).join(", ") || undefined,
        url: `https://www.themoviedb.org/${tmdbType}/${tmdbId}`,
        status: tmdbDetails.status || undefined
      });
    }

    if (mediaType === "tv" && !tmdbDetails) {
      try {
        const show = await cache.getOrLoad(
          provider === "tvmaze" && /^\d+$/.test(String(sourceId))
            ? `tvmaze:show:${sourceId}`
            : `tvmaze:search:${normMatchText(title)}`,
          () =>
            provider === "tvmaze" && /^\d+$/.test(String(sourceId))
              ? fetchJson(`https://api.tvmaze.com/shows/${sourceId}`, { fetchImpl })
              : title
                ? fetchJson(`https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(title)}`, { fetchImpl })
                : Promise.resolve(null),
          30 * 60 * 1000
        );
        if (show) {
          providersUsed.push("tvmaze");
          const rawTvScore = Number(show.rating?.average);
          tvmazeRating = Number.isFinite(rawTvScore) && rawTvScore > 0 ? Number(rawTvScore.toFixed(1)) : null;
          if (!imdbId && show.externals?.imdb) imdbId = show.externals.imdb;
          if (imdbId) {
            enriched.imdbId = imdbId;
            enriched.imdb_id = String(imdbId).toLowerCase();
          }
          const summary = cleanSynopsisText(show.summary || "");
          if (summary) enriched.overview = summary;
          if (tvmazeRating) {
            enriched.rating = tvmazeRating;
            enriched.ratingSource = "TVmaze";
          }
          if (show.image?.original || show.image?.medium) {
            enriched.poster = show.image.original || show.image.medium;
          }
          if (show.genres?.length) enriched.genres = show.genres;
          if (show.network?.name || show.webChannel?.name) {
            enriched.network = show.network?.name || show.webChannel?.name;
          }
          if (show.url) enriched.url = show.url;
        }
      } catch {
        // ignore TVmaze error
      }
    }

    if (omdbApiKey) {
      try {
        const omdb = await fetchOMDbMetadata({
          imdbId,
          title,
          year,
          mediaType,
          apiKey: omdbApiKey,
          fetchImpl,
          cache
        });
        if (omdb) {
          providersUsed.push("omdb");
          if (omdb.imdbId) {
            enriched.imdbId = omdb.imdbId;
            enriched.imdb_id = String(omdb.imdbId).toLowerCase();
          }
          if (omdb.imdbRating) {
            enriched.imdbRating = omdb.imdbRating;
            enriched.rating = omdb.imdbRating;
            enriched.ratingSource = "IMDb";
          }
          if (omdb.imdbVotes) enriched.voteCount = omdb.imdbVotes;
          if (omdb.fullPlot) {
            enriched.fullPlot = omdb.fullPlot;
            if (!enriched.overview) enriched.overview = omdb.fullPlot;
          }
          if (!enriched.poster && omdb.poster) enriched.poster = omdb.poster;
        }
      } catch {
        // ignore OMDb error
      }
    }

    return { item: enriched, providersUsed };
  }

  if (mediaType === "comic") {
    let foundComicVine = null;

    if (comicVineApiKey) {
      try {
        if (knownIds.comicvine_id) {
          foundComicVine = await fetchComicVineVolumeById(knownIds.comicvine_id, {
            apiKey: comicVineApiKey,
            fetchImpl,
            cache,
            limiter: comicVineLimiter
          });
        } else if (title) {
          const results = await searchComicVineVolumes(title, {
            apiKey: comicVineApiKey,
            limit: 8,
            fetchImpl,
            cache,
            limiter: comicVineLimiter
          });
          foundComicVine = pickBestTitleMatch(results, { title, originalTitle, year });
        }
      } catch {
        foundComicVine = null;
      }
    }

    if (foundComicVine) {
      providersUsed.push("comicvine");
      Object.assign(enriched, {
        comicvine_id: foundComicVine.comicvine_id,
        deck: foundComicVine.deck,
        description: foundComicVine.description,
        overview: foundComicVine.deck || foundComicVine.description || "",
        poster: foundComicVine.poster || undefined,
        backdrop: foundComicVine.backdrop || undefined,
        network: foundComicVine.network || undefined,
        episodes: foundComicVine.episodes || undefined,
        url: foundComicVine.url || undefined,
        rating: null,
        ratingSource: "",
        trailer: null
      });
    } else if (/OL\d+W/i.test(idStr)) {
      try {
        const desc = await fetchOpenLibraryWorkDescription(idStr, { fetchImpl, cache });
        if (desc && !isPlaceholderOverview(desc)) {
          providersUsed.push("openlibrary");
          enriched.overview = desc;
          enriched.description = desc;
        }
      } catch {
        // ignore Open Library work fetch error
      }
      if (!("rating" in enriched)) {
        enriched.rating = null;
        enriched.ratingSource = "";
      }
      enriched.trailer = null;
    } else {
      enriched.rating = null;
      enriched.ratingSource = "";
      enriched.trailer = null;
    }

    return { item: enriched, providersUsed };
  }

  return { item: enriched, providersUsed };
}
