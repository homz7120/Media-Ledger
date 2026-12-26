// Zero-password Crunchyroll / MyAnimeList / AniList / generic JSON & CSV parsers.
// Never accepts or preserves passwords, auth tokens, or credential fields.

import { enforceSeasonAwareStatus, normalizeCompletedSeasonNumbers } from "./seasonAwareness.js";
import { normalizeTitleForDedup, withExternalIds } from "./externalIds.js";

const CREDENTIAL_KEY_RE = /^(password|pass|passwd|token|auth|authkey|secret|access_token|refresh_token|cookie|session)$/i;

export function parseCSVLine(line) {
  const result = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function stripCredentialFields(obj) {
  if (!obj || typeof obj !== "object") return obj;
  const clean = {};
  for (const key of Object.keys(obj)) {
    if (CREDENTIAL_KEY_RE.test(key)) continue;
    clean[key] = obj[key];
  }
  return clean;
}

function parseSeasonNumber(rawSeason, seasonTitle = "") {
  const n = Math.floor(Number(rawSeason));
  if (Number.isFinite(n) && n > 0 && n <= 200) return n;
  const text = String(seasonTitle || "");
  const m = text.match(/(?:season|s|cour|موسم)\s*(\d{1,3})/i);
  if (m?.[1]) {
    const parsed = Number(m[1]);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 200) return parsed;
  }
  return 0;
}

function parseEpisodeNumber(rawEp, episodeTitle = "") {
  const n = Math.floor(Number(rawEp));
  if (Number.isFinite(n) && n > 0 && n <= 5000) return n;
  const text = String(episodeTitle || "");
  const m = text.match(/(?:episode|ep\.?|e|حلقة)\s*(\d{1,4})/i);
  if (m?.[1]) {
    const parsed = Number(m[1]);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 5000) return parsed;
  }
  return 0;
}

function extractYear(raw) {
  const m = String(raw || "").match(/\b(19\d{2}|20\d{2})\b/);
  return m ? m[1] : "";
}

function normalizeMalStatus(status) {
  if (typeof status === "number") {
    return { 1: "watching", 2: "completed", 3: "dropped", 4: "dropped", 6: "planned" }[status] || "watching";
  }
  const s = String(status || "").toLowerCase().replace(/[\s-]+/g, "_");
  if (s === "watching" || s === "current" || s === "repeating") return "watching";
  if (s === "completed" || s === "complete") return "completed";
  if (s === "plan_to_watch" || s === "planned" || s === "planning" || s === "watchlist") return "planned";
  if (s === "on_hold" || s === "dropped" || s === "paused") return "dropped";
  return "watching";
}

export function normalizeMalPublicListEntries(rawPayload) {
  const now = new Date().toISOString();

  // Official MAL API v2 format: { data: [ { node, list_status } ] }
  if (rawPayload && typeof rawPayload === "object" && Array.isArray(rawPayload.data)) {
    return rawPayload.data
      .map((entry) => {
        const node = entry?.node;
        const ls = entry?.list_status || {};
        if (!node?.id || !node?.title) return null;
        const malId = String(node.id);
        const currentEpisode = Math.max(0, Number(ls.num_episodes_watched || 0) || 0);
        const totalEpisodes = Math.max(0, Number(node.num_episodes || 0) || 0);
        const watchStatus = normalizeMalStatus(ls.status);
        const year = node.start_season?.year
          ? String(node.start_season.year)
          : extractYear(node.start_date);
        const genres = Array.isArray(node.genres)
          ? node.genres.map((g) => (typeof g === "string" ? g : g?.name)).filter(Boolean).slice(0, 5)
          : [];
        return withExternalIds({
          id: `mal:${malId}`,
          mal_id: malId,
          source: "mal",
          mediaType: "anime",
          category: "anime",
          title: String(node.alternative_titles?.en || node.title).trim(),
          originalTitle: String(node.title || "").trim(),
          year,
          watchStatus,
          currentSeason: 1,
          currentEpisode,
          totalEpisodes: totalEpisodes || Math.max(currentEpisode, 0),
          hasExplicitProgress: currentEpisode > 0,
          isAmbiguousWatched: watchStatus === "completed" && currentEpisode === 0,
          userScore: Number(ls.score || 0),
          poster: node.main_picture?.large || node.main_picture?.medium || "",
          genres,
          updatedAt: ls.updated_at || now
        });
      })
      .filter(Boolean);
  }

  // Public MAL load.json format: [ { anime_id, anime_title, num_watched_episodes, status, ... } ]
  const list = Array.isArray(rawPayload) ? rawPayload : [];
  return list
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const malId = entry.anime_id ?? entry.id;
      const title = String(entry.anime_title_eng || entry.anime_title || entry.title || "").trim();
      if (!malId || !title) return null;
      const currentEpisode = Math.max(0, Number(entry.num_watched_episodes || 0) || 0);
      const totalEpisodes = Math.max(0, Number(entry.anime_num_episodes || 0) || 0);
      const watchStatus = normalizeMalStatus(entry.status);
      const year = extractYear(entry.anime_start_date_string || entry.year);
      const genres = Array.isArray(entry.genres)
        ? entry.genres.map((g) => (typeof g === "string" ? g : g?.name)).filter(Boolean).slice(0, 5)
        : [];
      return withExternalIds({
        id: `mal:${malId}`,
        mal_id: String(malId),
        source: "mal",
        mediaType: "anime",
        category: "anime",
        title,
        originalTitle: String(entry.anime_title || "").trim(),
        year,
        watchStatus,
        currentSeason: 1,
        currentEpisode,
        totalEpisodes: totalEpisodes || Math.max(currentEpisode, 0),
        hasExplicitProgress: currentEpisode > 0,
        isAmbiguousWatched: watchStatus === "completed" && currentEpisode === 0,
        userScore: Number(entry.score || 0),
        poster: typeof entry.anime_image_path === "string" ? entry.anime_image_path : "",
        genres,
        updatedAt: now
      });
    })
    .filter(Boolean);
}

function finalizeCrunchyrollGroup(g, idx, now) {
  const maxSeason = g.maxSeason > 0 ? g.maxSeason : 1;
  const completedSet = new Set(g.completedSeasonNumbers || []);
  for (const s of g.seenSeasons) {
    if (s > 0 && s < maxSeason) completedSet.add(s);
  }
  const completedSeasonNumbers = [...completedSet].sort((a, b) => a - b);
  const totalReleasedSeasons = Math.max(
    Number(g.totalReleasedSeasons || 0) || 0,
    maxSeason,
    completedSeasonNumbers.length
  );
  const hasExplicitProgress = g.maxEpisode > 0 || g.hasExplicitEp;
  const watchStatus = g.explicitStatus
    ? g.explicitStatus
    : hasExplicitProgress
      ? "watching"
      : g.anyWatchedFlag
        ? "watching"
        : "planned";

  const idPrefix = g.anilist_id
    ? `anilist:${g.anilist_id}`
    : g.mal_id
      ? `mal:${g.mal_id}`
      : g.tmdb_id
        ? `tmdb-tv-${g.tmdb_id}`
        : g.imdb_id
          ? `imdb:${g.imdb_id}`
          : g.externalId
            ? `crunchyroll:${g.externalId}`
            : `crunchyroll:${idx}:${normalizeTitleForDedup(g.title).replace(/\s+/g, "-")}`;

  return enforceSeasonAwareStatus(
    withExternalIds({
      id: idPrefix,
      source: "crunchyroll",
      title: g.title,
      mediaType: g.mediaType || "anime",
      category: g.mediaType || "anime",
      year: g.year || "",
      ...(g.anilist_id ? { anilist_id: String(g.anilist_id) } : {}),
      ...(g.mal_id ? { mal_id: String(g.mal_id) } : {}),
      ...(g.tmdb_id ? { tmdb_id: String(g.tmdb_id) } : {}),
      ...(g.imdb_id ? { imdb_id: String(g.imdb_id) } : {}),
      watchStatus,
      currentSeason: maxSeason,
      currentEpisode: g.maxEpisode,
      totalEpisodes: Math.max(Number(g.totalEpisodes || 0) || 0, g.maxEpisode),
      completedSeasons: completedSeasonNumbers.length,
      completedSeasonNumbers,
      ...(totalReleasedSeasons > 0 ? { totalReleasedSeasons, seasons: totalReleasedSeasons } : {}),
      hasExplicitProgress,
      isAmbiguousWatched: Boolean(g.anyWatchedFlag && !hasExplicitProgress),
      userScore: Number(g.userScore || 0),
      poster: g.poster || "",
      genres: Array.isArray(g.genres) ? g.genres.slice(0, 5) : [],
      originalLanguage: "ja",
      updatedAt: g.lastWatched || now
    })
  );
}

function groupCrunchyrollRows(rows = []) {
  const now = new Date().toISOString();
  const groups = new Map();

  for (const rawRow of rows) {
    const row = stripCredentialFields(rawRow);
    if (!row || typeof row !== "object") continue;
    const epMeta = row.panel?.episode_metadata || row.episode_metadata || {};
    const title = String(
      row.series_title ||
      row.seriesTitle ||
      row.show_title ||
      row.anime_title ||
      epMeta.series_title ||
      row.title ||
      row.name ||
      ""
    ).trim();
    if (!title) continue;

    const anilistId = row.anilist_id || row.anilistId || "";
    const malId = row.mal_id || row.malId || "";
    const tmdbId = row.tmdb_id || row.tmdbId || "";
    const imdbId = row.imdb_id || row.imdbId || "";
    const externalId = row.crunchyroll_id || row.series_id || epMeta.series_id || "";
    const groupKey = anilistId
      ? `al:${anilistId}`
      : malId
        ? `mal:${malId}`
        : tmdbId
          ? `tmdb:${tmdbId}`
          : imdbId
            ? `imdb:${String(imdbId).toLowerCase()}`
            : normalizeTitleForDedup(title);
    if (!groupKey) continue;

    const season = parseSeasonNumber(
      row.season_number ?? row.seasonNumber ?? row.season ?? epMeta.season_number,
      row.season_title || row.seasonTitle || epMeta.season_title || ""
    );
    const episode = parseEpisodeNumber(
      row.episode_number ?? row.episodeNumber ?? row.sequence_number ?? row.episodes_watched ?? row.episode ?? row.progress ?? epMeta.episode_number,
      row.episode_title || row.episodeTitle || ""
    );
    const isRowWatched = Boolean(
      row.fully_watched ||
      row.watched === true ||
      String(row.watched || "").toLowerCase() === "true" ||
      Number(row.playhead || 0) > 0 ||
      String(row.status || row.watchStatus || "").toLowerCase() === "completed" ||
      String(row.status || row.watchStatus || "").toLowerCase() === "watching"
    );
    const rawStatus = String(row.status || row.watchStatus || "").toLowerCase();
    const explicitStatus = ["watching", "completed", "planned", "dropped"].includes(rawStatus)
      ? rawStatus
      : rawStatus.includes("plan") || rawStatus === "watchlist"
        ? "planned"
        : rawStatus.includes("complete")
          ? "completed"
          : rawStatus.includes("watch")
            ? "watching"
            : "";

    const rawType = String(row.mediaType || row.media_type || row.type || "anime").toLowerCase();
    const mediaType = ["anime", "tv", "movie"].includes(rawType) ? rawType : "anime";
    const year = extractYear(row.year || row.release_year || row.releaseYear || row.date || row.date_played || epMeta.episode_air_date);
    const poster =
      row.poster ||
      row.thumbnail ||
      row.image ||
      row.panel?.images?.poster_tall?.[0]?.[0]?.source ||
      "";
    const rawGenres = row.genres || row.genre || [];
    const genres = Array.isArray(rawGenres)
      ? rawGenres.map((x) => (typeof x === "string" ? x : x?.name)).filter(Boolean)
      : String(rawGenres || "")
          .split(/[,/|]/)
          .map((x) => x.trim())
          .filter(Boolean);
    const totalSeasons = Math.max(0, Number(row.total_seasons ?? row.totalSeasons ?? row.totalReleasedSeasons ?? row.seasons ?? 0) || 0);
    const totalEps = Math.max(0, Number(row.total_episodes ?? row.totalEpisodes ?? row.episodes ?? 0) || 0);
    const lastWatched = row.date_played || row.last_watched || row.lastWatched || row.updatedAt || "";

    let g = groups.get(groupKey);
    if (!g) {
      g = {
        title,
        mediaType,
        year,
        anilist_id: anilistId,
        mal_id: malId,
        tmdb_id: tmdbId,
        imdb_id: imdbId,
        externalId,
        poster,
        genres,
        maxSeason: 0,
        maxEpisode: 0,
        seenSeasons: new Set(),
        completedSeasonNumbers: normalizeCompletedSeasonNumbers(row),
        totalReleasedSeasons: totalSeasons,
        totalEpisodes: totalEps,
        userScore: Number(row.score || row.userScore || row.rating || 0) || 0,
        hasExplicitEp: false,
        anyWatchedFlag: false,
        explicitStatus: "",
        lastWatched
      };
      groups.set(groupKey, g);
    }

    if (season > 0) g.seenSeasons.add(season);
    if (season > g.maxSeason) {
      g.maxSeason = season;
      if (episode > 0) {
        g.maxEpisode = episode;
        g.hasExplicitEp = true;
      }
    } else if (season === g.maxSeason || (season === 0 && g.maxSeason <= 1)) {
      if (episode > g.maxEpisode) {
        g.maxEpisode = episode;
        g.hasExplicitEp = true;
      }
    }

    if (isRowWatched) g.anyWatchedFlag = true;
    if (explicitStatus) {
      if (!g.explicitStatus || (g.explicitStatus === "planned" && explicitStatus !== "planned")) {
        g.explicitStatus = explicitStatus;
      }
    }
    if (!g.year && year) g.year = year;
    if (!g.poster && poster) g.poster = poster;
    if (!g.genres.length && genres.length) g.genres = genres;
    if (!g.anilist_id && anilistId) g.anilist_id = anilistId;
    if (!g.mal_id && malId) g.mal_id = malId;
    if (!g.tmdb_id && tmdbId) g.tmdb_id = tmdbId;
    if (!g.imdb_id && imdbId) g.imdb_id = imdbId;
    if (totalSeasons > g.totalReleasedSeasons) g.totalReleasedSeasons = totalSeasons;
    if (totalEps > g.totalEpisodes) g.totalEpisodes = totalEps;
    if (lastWatched && (!g.lastWatched || lastWatched > g.lastWatched)) g.lastWatched = lastWatched;
  }

  return [...groups.values()].map((g, idx) => finalizeCrunchyrollGroup(g, idx, now));
}

function isCrunchyrollJsonShape(parsed, lowerName) {
  if (lowerName.includes("crunchyroll")) return true;
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    if (
      Array.isArray(parsed.watchlist) ||
      Array.isArray(parsed.watch_history) ||
      Array.isArray(parsed.watchHistory) ||
      Array.isArray(parsed.history)
    ) {
      return true;
    }
    if (Array.isArray(parsed.data) && parsed.data.some((r) => r && (r.series_title || r.panel?.episode_metadata || r.fully_watched !== undefined))) {
      return true;
    }
  }
  if (
    Array.isArray(parsed) &&
    parsed.some(
      (r) =>
        r &&
        typeof r === "object" &&
        (r.series_title || r.seriesTitle || r.panel?.episode_metadata || r.crunchyroll_id || r.fully_watched !== undefined)
    )
  ) {
    return true;
  }
  return false;
}

export function parseCrunchyrollOrPlatformFile(filename, text) {
  const lowerName = String(filename || "").toLowerCase();
  const trimmed = String(text || "").trim();
  const now = new Date().toISOString();

  // 1. JSON (Crunchyroll Watchlist/History, Tachiyomi/Mihon, Media Ledger backup, generic array)
  if (lowerName.endsWith(".json") || trimmed.startsWith("[") || trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);

      if (isCrunchyrollJsonShape(parsed, lowerName)) {
        const rows = Array.isArray(parsed)
          ? parsed
          : [
              ...(Array.isArray(parsed.watch_history) ? parsed.watch_history : []),
              ...(Array.isArray(parsed.watchHistory) ? parsed.watchHistory : []),
              ...(Array.isArray(parsed.history) ? parsed.history : []),
              ...(Array.isArray(parsed.watchlist) ? parsed.watchlist : []),
              ...(Array.isArray(parsed.data) ? parsed.data : []),
              ...(Array.isArray(parsed.items) ? parsed.items : [])
            ];
        return { platform: "Crunchyroll JSON", items: groupCrunchyrollRows(rows) };
      }

      const isTachiyomi = Array.isArray(parsed?.backupManga);
      const arr = isTachiyomi
        ? parsed.backupManga
        : Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.library)
            ? parsed.library
            : Array.isArray(parsed?.entries)
              ? parsed.entries
              : Array.isArray(parsed?.items)
                ? parsed.items
                : [];
      const validTypes = ["movie", "tv", "anime", "manga", "comic"];
      return {
        platform: isTachiyomi ? "Tachiyomi / Mihon Manga" : "JSON",
        items: arr
          .filter((x) => x && (x.title || x.name))
          .map((rawX, idx) => {
            const x = stripCredentialFields(rawX);
            const rawType = isTachiyomi ? "manga" : (x.mediaType || x.category || "tv");
            const finalType = validTypes.includes(rawType) ? rawType : "tv";
            const readChapters = Array.isArray(x.chapters)
              ? x.chapters.filter((c) => c?.read).length
              : Number(x.currentEpisode || x.watchedEps || x.readChapters || 0);
            return enforceSeasonAwareStatus(
              withExternalIds({
                id: x.id || `import:${finalType}:${idx}:${String(x.title || x.name).toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
                title: String(x.title || x.name).trim(),
                mediaType: finalType,
                category: finalType,
                ...(x.anilist_id ? { anilist_id: String(x.anilist_id) } : {}),
                ...(x.mal_id ? { mal_id: String(x.mal_id) } : {}),
                ...(x.tmdb_id ? { tmdb_id: String(x.tmdb_id) } : {}),
                ...(x.imdb_id ? { imdb_id: String(x.imdb_id) } : {}),
                watchStatus: ["watching", "completed", "planned", "dropped"].includes(x.watchStatus)
                  ? x.watchStatus
                  : isTachiyomi ? "watching" : "completed",
                currentSeason: Math.max(1, Number(x.currentSeason || x.season || 1) || 1),
                currentEpisode: readChapters,
                totalEpisodes: Number(x.totalEpisodes || x.episodes || x.chapters?.length || readChapters || 1),
                ...(Number(x.totalReleasedSeasons || x.seasons || 0) > 0
                  ? { totalReleasedSeasons: Number(x.totalReleasedSeasons || x.seasons) }
                  : {}),
                ...(Array.isArray(x.completedSeasonNumbers) ? { completedSeasonNumbers: x.completedSeasonNumbers } : {}),
                userScore: Number(x.userScore || 0),
                poster: x.poster || x.thumbnailUrl || "",
                genres: Array.isArray(x.genres) ? x.genres : Array.isArray(x.genre) ? x.genre : [],
                year: x.year ? String(x.year) : "",
                hasExplicitProgress: readChapters > 0,
                isAmbiguousWatched: readChapters === 0 && (x.watchStatus === "completed" || x.watched === true),
                updatedAt: now
              })
            );
          })
      };
    } catch {
      // fall through
    }
  }

  // 2. MyAnimeList XML export
  if (lowerName.endsWith(".xml") || trimmed.includes("<myanimelist>")) {
    const blocks = trimmed.match(/<anime>[\s\S]*?<\/anime>/gi) || [];
    const getTag = (block, tag) => {
      const m = block.match(new RegExp(`<${tag}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${tag}>`, "i"));
      return m ? m[1].trim() : "";
    };
    const statusMap = {
      Watching: "watching",
      Completed: "completed",
      "Plan to Watch": "planned",
      "On-Hold": "dropped",
      Dropped: "dropped"
    };
    const items = blocks
      .map((b, idx) => {
        const title = getTag(b, "series_title");
        if (!title) return null;
        const malId = getTag(b, "series_animedb_id") || idx;
        const eps = Number(getTag(b, "my_watched_episodes") || 0);
        const total = Number(getTag(b, "series_episodes") || eps || 1);
        const score = Number(getTag(b, "my_score") || 0);
        const st = statusMap[getTag(b, "my_status")] || "completed";
        return withExternalIds({
          id: `mal:${malId}`,
          mal_id: String(malId),
          source: "mal",
          title,
          mediaType: "anime",
          category: "anime",
          watchStatus: st,
          currentSeason: 1,
          currentEpisode: eps,
          totalEpisodes: Math.max(total, eps, 1),
          userScore: score,
          poster: "",
          genres: [],
          hasExplicitProgress: eps > 0,
          isAmbiguousWatched: st === "completed" && eps === 0,
          updatedAt: now
        });
      })
      .filter(Boolean);
    return { platform: "MyAnimeList XML", items };
  }

  // 3. CSV (Crunchyroll, Netflix, IMDb, Letterboxd, Disney+, Prime Video, Generic)
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { platform: "CSV", items: [] };
  const headers = parseCSVLine(lines[0]).map((h) => h.toLowerCase().trim());

  // 3a. Crunchyroll CSV (Watch History or Watchlist)
  const hasSeriesTitleCol = headers.some((h) => ["series_title", "series title", "show_title", "anime_title"].includes(h));
  const hasSeasonCol = headers.some((h) => h === "season" || h === "season_number" || h === "season number");
  const hasEpisodeCol = headers.some((h) => h === "episode" || h === "episode_number" || h === "episode number" || h === "episodes_watched");
  if (lowerName.includes("crunchyroll") || hasSeriesTitleCol || (hasSeasonCol && hasEpisodeCol)) {
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCSVLine(lines[i]);
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = cols[idx] ?? "";
      });
      rows.push({
        series_title: obj.series_title || obj["series title"] || obj.show_title || obj.anime_title || obj.title || obj.name || "",
        season_number: obj.season_number || obj["season number"] || obj.season || "",
        season_title: obj.season_title || obj["season title"] || "",
        episode_number: obj.episode_number || obj["episode number"] || obj.episodes_watched || obj.episode || obj.progress || "",
        episode_title: obj.episode_title || obj["episode title"] || "",
        status: obj.status || obj.watch_status || "",
        watched: obj.watched || obj.fully_watched || "",
        date_played: obj.date_played || obj.date || obj.last_watched || "",
        year: obj.year || obj.release_year || "",
        total_seasons: obj.total_seasons || obj.seasons || "",
        total_episodes: obj.total_episodes || obj.episodes || "",
        anilist_id: obj.anilist_id || "",
        mal_id: obj.mal_id || "",
        tmdb_id: obj.tmdb_id || "",
        imdb_id: obj.imdb_id || "",
        genres: obj.genres || obj.genre || "",
        type: obj.type || obj.media_type || "anime",
        score: obj.score || obj.rating || ""
      });
    }
    return { platform: "Crunchyroll CSV", items: groupCrunchyrollRows(rows) };
  }

  // 3b. Netflix Viewing History CSV: Title,Date
  if (headers.length === 2 && headers[0] === "title" && headers[1] === "date") {
    const grouped = new Map();
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCSVLine(lines[i]);
      const rawTitle = cols[0];
      if (!rawTitle) continue;
      const parts = rawTitle.split(":").map((p) => p.trim()).filter(Boolean);
      const isSeries = parts.length >= 2 && (/season|series|part|volume|limited|chapter|episode|موسم/i.test(rawTitle) || parts.length >= 3);
      const baseTitle = isSeries ? parts[0] : rawTitle;
      const key = baseTitle.toLowerCase();
      if (!grouped.has(key)) {
        grouped.set(key, { title: baseTitle, mediaType: isSeries ? "tv" : "movie", count: 1, year: extractYear(cols[1]) });
      } else {
        const entry = grouped.get(key);
        entry.count += 1;
        if (entry.count > 1) entry.mediaType = "tv";
      }
    }
    const items = [...grouped.values()].map((g, idx) => ({
      id: `netflix:${idx}:${g.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      title: g.title,
      mediaType: g.mediaType,
      category: g.mediaType,
      year: g.year || "",
      watchStatus: g.mediaType === "movie" ? "completed" : "watching",
      currentSeason: 1,
      currentEpisode: g.count,
      totalEpisodes: g.count,
      userScore: 0,
      poster: "",
      genres: [],
      hasExplicitProgress: true,
      updatedAt: now
    }));
    return { platform: "Netflix", items };
  }

  // 3c. IMDb / Letterboxd / Disney+ / Generic CSV
  const titleIdx = headers.findIndex((h) => ["title", "name", "show", "series", "movie"].includes(h));
  const yearIdx = headers.findIndex((h) => h.includes("year"));
  const ratingIdx = headers.findIndex((h) => h.includes("your rating") || h === "rating" || h === "score");
  const typeIdx = headers.findIndex((h) => h.includes("title type") || h === "type" || h === "category");
  const epIdx = headers.findIndex((h) => h.includes("episode") || h.includes("progress") || h.includes("watched"));
  const idIdx = headers.findIndex((h) => h === "const" || h === "imdb id" || h === "id");
  const genreIdx = headers.findIndex((h) => h.includes("genre"));

  const isLetterboxd = headers.includes("letterboxd uri");
  const isImdb = headers.includes("const") || headers.includes("imdb rating");
  const platform = isImdb ? "IMDb" : isLetterboxd ? "Letterboxd" : "CSV";

  const seen = new Set();
  const items = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i]);
    const title = cols[titleIdx >= 0 ? titleIdx : 0];
    if (!title) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const rawType = typeIdx >= 0 ? (cols[typeIdx] || "").toLowerCase() : "";
    const mediaType = isLetterboxd
      ? "movie"
      : rawType.includes("anime")
        ? "anime"
        : rawType.includes("tv") || rawType.includes("series") || rawType.includes("show")
          ? "tv"
          : "movie";
    const eps = epIdx >= 0 ? Math.max(0, Number(cols[epIdx]) || 0) : 0;
    const score = ratingIdx >= 0 ? Number(cols[ratingIdx]) || 0 : 0;
    const finalScore = isLetterboxd && score > 0 && score <= 5 ? score * 2 : score;
    const genres = genreIdx >= 0 && cols[genreIdx]
      ? cols[genreIdx].split(/[,/|]/).map((g) => g.trim()).filter(Boolean).slice(0, 4)
      : [];

    items.push(
      withExternalIds({
        id: idIdx >= 0 && cols[idIdx] ? `${platform.toLowerCase()}:${cols[idIdx]}` : `csv:${i}:${key.replace(/[^a-z0-9]+/g, "-")}`,
        title,
        mediaType,
        category: mediaType,
        year: yearIdx >= 0 ? cols[yearIdx] || "" : "",
        watchStatus: "completed",
        currentSeason: 1,
        currentEpisode: mediaType === "movie" ? 1 : eps,
        totalEpisodes: mediaType === "movie" ? 1 : eps,
        userScore: finalScore,
        poster: "",
        genres,
        hasExplicitProgress: mediaType === "movie" || eps > 0,
        isAmbiguousWatched: mediaType !== "movie" && eps === 0,
        updatedAt: now
      })
    );
  }
  return { platform, items };
}

export function toStagingCandidates(items = [], platformName = "Import") {
  return (Array.isArray(items) ? items : [])
    .filter((item) => item && (item.title || item.name))
    .map((item) => {
      const normalized = withExternalIds(item);
      const rawType = normalized.mediaType || normalized.category || "anime";
      const season = Math.max(0, Number(normalized.currentSeason ?? normalized.season ?? (rawType === "movie" ? 0 : 1)) || 0);
      const episode = Math.max(0, Number(normalized.currentEpisode ?? normalized.episode ?? 0) || 0);
      const watchedCount = rawType === "movie" ? Math.max(1, episode || 1) : episode;
      const hasExplicitProgress =
        typeof normalized.hasExplicitProgress === "boolean"
          ? normalized.hasExplicitProgress
          : rawType === "movie" || episode > 0;
      const isAmbiguousWatched =
        typeof normalized.isAmbiguousWatched === "boolean"
          ? normalized.isAmbiguousWatched
          : normalized.watchStatus === "completed" && !hasExplicitProgress;

      return {
        id: normalized.id,
        name: normalized.title || normalized.name,
        originalTitle: normalized.originalTitle || "",
        type: rawType,
        poster: normalized.poster || null,
        genres: Array.isArray(normalized.genres) ? normalized.genres : [],
        originalLanguage: normalized.originalLanguage || (rawType === "anime" ? "ja" : ""),
        year: normalized.year || "",
        ...(normalized.anilist_id ? { anilist_id: String(normalized.anilist_id) } : {}),
        ...(normalized.mal_id ? { mal_id: String(normalized.mal_id) } : {}),
        ...(normalized.tmdb_id ? { tmdb_id: String(normalized.tmdb_id) } : {}),
        ...(normalized.imdb_id ? { imdb_id: String(normalized.imdb_id) } : {}),
        watchedCount,
        season,
        episode,
        totalEpisodes: Math.max(0, Number(normalized.totalEpisodes || normalized.episodes || 0) || 0),
        completedSeasons: Math.max(0, Number(normalized.completedSeasons || 0) || 0),
        completedSeasonNumbers: Array.isArray(normalized.completedSeasonNumbers) ? normalized.completedSeasonNumbers : undefined,
        totalReleasedSeasons: Math.max(0, Number(normalized.totalReleasedSeasons || normalized.seasons || 0) || 0),
        remainingSeasonsStatus: normalized.remainingSeasonsStatus || "watching",
        proposedStatus: normalized.watchStatus || "planned",
        userScore: Number(normalized.userScore || 0) || 0,
        hasExplicitProgress,
        isAmbiguousWatched,
        lastWatched: normalized.updatedAt || null,
        sourcePlatform: platformName
      };
    });
}
