export const STREMIO_AUTH_KEY_STORAGE = "media_stremio_auth_key_v1";
export const STREMIO_EMAIL_STORAGE = "media_stremio_email_v1";
export const STREMIO_IGNORED_STORAGE = "media_stremio_ignored_v1";
export const STREMIO_LAST_BATCH_STORAGE = "media_stremio_last_batch_v1";
export const STREMIO_SEEN_FP_STORAGE = "media_stremio_seen_fp_v1";

function normalizeTitle(val) {
  return String(val || "")
    .toLowerCase()
    .replace(/\(\d{4}\)/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/[^a-z0-9\u0600-\u06ff\u3040-\u30ff\u4e00-\u9fff]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function stremioLogin(email, password) {
  try {
    const directRes = await fetch("https://api.strem.io/api/login", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ type: "Auth", email: email.trim(), password, facebook: false })
    });
    const directData = await directRes.json().catch(() => null);
    if (directData?.error) {
      throw new Error(directData.error.message || "البريد الإلكتروني أو كلمة المرور غير صحيحة في Stremio.");
    }
    const authKey = typeof directData?.result?.authKey === "string" ? directData.result.authKey.trim() : "";
    if (directRes.ok && authKey) {
      return { authKey, email: directData?.result?.user?.email || email.trim() };
    }
  } catch (err) {
    if (err?.message && !/failed to fetch|networkerror|load failed/i.test(err.message)) {
      throw err;
    }
  }

  const res = await fetch("/api/stremio/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: email.trim(), password })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || "تعذر تسجيل الدخول إلى Stremio.");
  return { authKey: data.authKey, email: data.email || email.trim() };
}

export async function fetchStremioWatched(authKey) {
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
    const directData = await directRes.json().catch(() => null);
    if (directData?.error) {
      throw new Error(directData.error.message || "انتهت جلسة Stremio أو مفتاح الجلسة غير صالح.");
    }
    if (directRes.ok && Array.isArray(directData?.result)) {
      const parseRes = await fetch("/api/stremio/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawLibrary: directData.result })
      });
      const parsed = await parseRes.json().catch(() => ({}));
      if (parseRes.ok) {
        return {
          items: Array.isArray(parsed?.items) ? parsed.items : [],
          syncedAt: typeof parsed?.syncedAt === "string" ? parsed.syncedAt : new Date().toISOString()
        };
      }
    }
  } catch (err) {
    if (err?.message && !/failed to fetch|networkerror|load failed/i.test(err.message)) {
      throw err;
    }
  }

  const res = await fetch("/api/stremio/library", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ authKey: authKey.trim() })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || "تعذر جلب مكتبة Stremio.");
  return {
    items: Array.isArray(data?.items) ? data.items : [],
    syncedAt: typeof data?.syncedAt === "string" ? data.syncedAt : new Date().toISOString()
  };
}

export function buildStremioStateSignature(item) {
  if (!item || typeof item !== "object") return "";
  const id = String(item.stremioId || item.id || "").trim();
  const watched = Math.max(0, Number(item.watchedCount ?? item.proposedWatched ?? 0) || 0);
  const season = Math.max(0, Number(item.season || 0) || 0);
  const episode = Math.max(0, Number(item.episode || 0) || 0);
  const flagged = item.flaggedWatched ? 1 : 0;
  const times = Math.max(0, Number(item.timesWatched || 0) || 0);
  const lastWatched = String(item.lastWatched || "").trim();
  const lastVideoId = String(item.lastVideoId || "").trim();
  return `${id}|w:${watched}|s:${season}|e:${episode}|f:${flagged}|t:${times}|lw:${lastWatched}|v:${lastVideoId}`;
}

export function loadStremioIgnored() {
  try {
    const raw = localStorage.getItem(STREMIO_IGNORED_STORAGE);
    if (!raw) return { newIds: [], updatesById: {}, stateById: {} };
    const parsed = JSON.parse(raw);
    return {
      newIds: Array.isArray(parsed?.newIds) ? parsed.newIds.map(String) : [],
      updatesById: parsed?.updatesById && typeof parsed.updatesById === "object" ? parsed.updatesById : {},
      stateById: parsed?.stateById && typeof parsed.stateById === "object" ? parsed.stateById : {}
    };
  } catch {
    return { newIds: [], updatesById: {}, stateById: {} };
  }
}

export function ignoreStremioProposals(updates = [], newItems = [], currentIgnored = null) {
  const cur = currentIgnored || loadStremioIgnored();
  const newSet = new Set(Array.isArray(cur.newIds) ? cur.newIds.map(String) : []);
  const updMap = { ...(cur.updatesById || {}) };
  const stateMap = { ...(cur.stateById || {}) };

  for (const u of updates) {
    const libId = String(u.libraryId || "");
    const stId = String(u.stremioId || "");
    const prev = Number(updMap[libId] || 0);
    if (u.proposedWatched > prev) updMap[libId] = u.proposedWatched;
    const sig = u.stateSignature || buildStremioStateSignature(u);
    if (stId && sig) stateMap[stId] = sig;
  }

  for (const n of newItems) {
    const stId = String(n.stremioId || n.id || "");
    if (!stId) continue;
    newSet.add(stId);
    const sig = n.stateSignature || buildStremioStateSignature(n);
    if (sig) stateMap[stId] = sig;
  }

  const next = { newIds: Array.from(newSet), updatesById: updMap, stateById: stateMap };
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STREMIO_IGNORED_STORAGE, JSON.stringify(next));
    }
  } catch {
    // ignore storage errors
  }
  return next;
}

export function clearStremioIgnored() {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(STREMIO_IGNORED_STORAGE);
    }
  } catch {
    // ignore
  }
}

export function mapStremioCategory(type) {
  const t = String(type || "").toLowerCase();
  if (t === "movie") return "movie";
  if (t === "anime") return "anime";
  return "tv";
}

export function autoGuessMediaType(item) {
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

export function isAmbiguousWatchedItem(item) {
  if (!item || typeof item !== "object") return false;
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

function findMatchingLibraryItem(stremio, library) {
  const target = normalizeTitle(stremio.name);
  if (!target || target.length < 2) return null;

  for (const item of library) {
    if (item.id && String(item.id) === String(stremio.id)) return item;
    const t = normalizeTitle(item.title || item.name);
    if (t && t === target) return item;
  }
  if (target.length >= 5) {
    for (const item of library) {
      const t = normalizeTitle(item.title || item.name);
      if (!t || t.length < 5) continue;
      if (t.includes(target) || target.includes(t)) {
        const ratio = Math.min(t.length, target.length) / Math.max(t.length, target.length);
        if (ratio >= 0.7) return item;
      }
    }
  }
  return null;
}

/**
 * Diff-only staging queue builder. Never mutates the library directly.
 * Filters out unchanged items and previously skipped/reviewed external IDs
 * unless their external state signature has changed.
 */
export function buildMediaStremioDiff(stremioItems, library, ignored = loadStremioIgnored()) {
  const ignoredNew = new Set(Array.isArray(ignored?.newIds) ? ignored.newIds.map(String) : []);
  const ignoredStateById = ignored?.stateById && typeof ignored.stateById === "object" ? ignored.stateById : {};
  const updates = [];
  const newItems = [];
  let unchangedCount = 0;

  for (const st of stremioItems || []) {
    if (!st) continue;
    const isAmbiguous = isAmbiguousWatchedItem(st);
    const watchedCount = Math.max(0, Number(st.watchedCount) || 0);
    if (watchedCount <= 0 && !isAmbiguous) continue;

    const stateSignature = buildStremioStateSignature(st);
    const stId = String(st.id || "");
    const previouslySeenSig = ignoredStateById[stId] || "";
    const match = findMatchingLibraryItem(st, library || []);

    const guessed = autoGuessMediaType(st);
    const hasEpisodeProgress = Boolean(
      st.hasExplicitProgress === true ||
      Number(st.episode || 0) > 0 ||
      (st.type !== "movie" && watchedCount > 0 && !isAmbiguous)
    );
    const season = Math.max(0, Number(st.season || 0) || (guessed.category === "movie" ? 0 : 1));
    const episode = Math.max(0, Number(st.episode || 0) || (guessed.category === "movie" ? 0 : watchedCount));

    if (match) {
      const category = match.category || guessed.category;
      const isMovie = category === "movie";
      const currentWatched = Math.max(0, Number(match.currentEpisode) || 0);
      const total = Math.max(0, Number(match.totalEpisodes) || Number(st.totalEpisodes) || (isMovie ? 1 : 0));
      const proposedWatched = total > 0 ? Math.min(total, Math.max(watchedCount, isAmbiguous ? currentWatched : 0)) : watchedCount;
      const ignoredUpTo = Number(ignored?.updatesById?.[String(match.id)] || 0);
      const proposedStatus =
        isMovie || (total > 0 && proposedWatched >= total) ? "completed" : "watching";
      const statusNeedsFix = total > 0 && proposedWatched >= total && match.watchStatus !== "completed";

      if (previouslySeenSig && previouslySeenSig === stateSignature) {
        unchangedCount++;
        continue;
      }

      if ((proposedWatched > currentWatched && proposedWatched > ignoredUpTo) || statusNeedsFix || (isAmbiguous && !previouslySeenSig)) {
        updates.push({
          libraryId: match.id,
          title: match.title,
          poster: match.poster || st.poster || null,
          category,
          originalLanguage: st.originalLanguage || "",
          autoGuessed: false,
          guessReason: "",
          isAmbiguous,
          hasEpisodeProgress,
          needsReview: Boolean(isAmbiguous || !hasEpisodeProgress),
          genres: Array.isArray(match.genres) && match.genres.length ? match.genres : (st.genres || []),
          stremioId: st.id,
          stremioName: st.name,
          currentWatched,
          proposedWatched: Math.max(currentWatched, proposedWatched),
          delta: Math.max(0, proposedWatched - currentWatched),
          season,
          episode,
          totalEpisodes: total,
          proposedStatus,
          lastWatched: st.lastWatched || null,
          stateSignature
        });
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
      const effectiveWatched = isMovie ? 1 : (hasEpisodeProgress ? watchedCount : 0);
      const proposedStatus =
        isMovie || (totalEpisodes > 0 && effectiveWatched >= totalEpisodes)
          ? "completed"
          : isAmbiguous
            ? "planned"
            : "watching";

      newItems.push({
        stremioId: st.id,
        title: st.name,
        poster: st.poster || null,
        category,
        originalLanguage: st.originalLanguage || "",
        autoGuessed: guessed.autoGuessed,
        guessReason: guessed.guessReason,
        isAmbiguous,
        hasEpisodeProgress,
        needsReview: Boolean(isAmbiguous || guessed.autoGuessed || !hasEpisodeProgress),
        genres: Array.isArray(st.genres) ? st.genres : [],
        watchedCount: effectiveWatched,
        season,
        episode: isMovie ? 0 : effectiveWatched,
        totalEpisodes,
        proposedStatus,
        lastWatched: st.lastWatched || null,
        stateSignature
      });
    }
  }

  return { updates, newItems, unchangedCount };
}

/**
 * Pure helper for Smart Triage multi-select batch actions.
 */
export function applyBatchTriageAction(items = [], selectedIds = new Set(), patch = {}) {
  const sel = selectedIds instanceof Set ? selectedIds : new Set(selectedIds || []);
  return items.map((item) => {
    const key = String(item.stremioId || item.libraryId || "");
    if (!sel.has(key)) return item;
    const next = { ...item };
    if (patch.category && ["anime", "tv", "movie"].includes(patch.category)) {
      next.category = patch.category;
      next.autoGuessed = false;
      if (patch.category === "movie") {
        next.totalEpisodes = 1;
        next.season = 0;
        next.episode = 0;
      }
    }
    if (patch.proposedStatus && ["watching", "completed", "planned", "skip"].includes(patch.proposedStatus)) {
      next.proposedStatus = patch.proposedStatus;
    }
    return next;
  });
}

/**
 * Pure import batch committer that tags every added/updated entry with a batchId
 * and returns a reversible undo snapshot.
 */
export function commitStremioImportBatch(library = [], updates = [], newItems = [], options = {}) {
  const now = options.now || new Date().toISOString();
  const batchId =
    options.batchId ||
    `stremio-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const addedIds = [];
  const updatedPrev = [];
  const activeUpdates = (updates || []).filter((u) => u && u.proposedStatus !== "skip");
  const activeNew = (newItems || []).filter((n) => n && n.proposedStatus !== "skip");

  const next = (library || []).map((entry) => {
    const u = activeUpdates.find((x) => x.libraryId === entry.id);
    if (!u) return entry;
    updatedPrev.push({ id: entry.id, prevEntry: { ...entry } });
    const nextCategory = u.category || entry.category || entry.mediaType || "tv";
    const nextEp = Number(u.episode ?? u.proposedWatched ?? u.proposedEpisode ?? entry.currentEpisode ?? 0);
    const nextSeason = Number(u.season ?? entry.currentSeason ?? 0);
    const nextTotal = Math.max(Number(entry.totalEpisodes || 0), Number(u.totalEpisodes || 0), nextEp);
    return {
      ...entry,
      category: nextCategory,
      mediaType: nextCategory,
      currentEpisode: nextEp,
      ...(nextSeason > 0 ? { currentSeason: nextSeason } : {}),
      totalEpisodes: nextTotal,
      genres: Array.isArray(entry.genres) && entry.genres.length ? entry.genres : (u.genres || []),
      watchStatus: u.proposedStatus || (nextTotal > 0 && nextEp >= nextTotal ? "completed" : entry.watchStatus),
      importBatchId: batchId,
      updatedAt: now
    };
  });

  for (const n of activeNew) {
    if (next.some((x) => x.id === n.stremioId)) continue;
    const category = n.category || "tv";
    const isMovie = category === "movie";
    const watchedEp = isMovie
      ? 1
      : Math.max(0, Number(n.episode ?? n.watchedCount ?? n.currentEpisode ?? 0));
    const totalEp = isMovie ? 1 : Math.max(Number(n.totalEpisodes || 0), watchedEp);
    const season = isMovie ? 0 : Math.max(1, Number(n.season || 1));
    const autoStatus =
      isMovie || (Number(n.totalEpisodes) > 0 && watchedEp >= Number(n.totalEpisodes))
        ? "completed"
        : "watching";
    addedIds.push(n.stremioId);
    next.unshift({
      id: n.stremioId,
      title: n.title,
      mediaType: category,
      category,
      genres: Array.isArray(n.genres) ? n.genres : [],
      poster: n.poster || "",
      watchStatus: n.proposedStatus || n.watchStatus || autoStatus,
      currentEpisode: watchedEp,
      ...(season > 0 ? { currentSeason: season } : {}),
      totalEpisodes: totalEp,
      userScore: 0,
      importBatchId: batchId,
      updatedAt: now
    });
  }

  const batch = {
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
export function undoStremioImportBatch(library = [], batch = null) {
  if (!batch || !batch.batchId) return { nextLibrary: library, revertedCount: 0 };
  const addedSet = new Set((batch.addedIds || []).map(String));
  const prevMap = new Map(
    (batch.updatedPrev || []).map((rec) => [String(rec.id), rec.prevEntry])
  );

  let revertedCount = 0;
  const nextLibrary = [];
  for (const entry of library || []) {
    const idStr = String(entry.id || "");
    if (addedSet.has(idStr) && (!entry.importBatchId || entry.importBatchId === batch.batchId)) {
      revertedCount++;
      continue;
    }
    if (prevMap.has(idStr)) {
      revertedCount++;
      nextLibrary.push({ ...prevMap.get(idStr) });
      continue;
    }
    nextLibrary.push(entry);
  }
  return { nextLibrary, revertedCount };
}

export function loadLastStremioBatch() {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(STREMIO_LAST_BATCH_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && parsed.batchId ? parsed : null;
  } catch {
    return null;
  }
}

export function saveLastStremioBatch(batch) {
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

export function clearLastStremioBatch() {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(STREMIO_LAST_BATCH_STORAGE);
  } catch {
    // ignore
  }
}

export function computeStremioDiffFingerprint(diff) {
  if (!diff) return "";
  const u = (diff.updates || [])
    .map((x) => `u:${x.libraryId}:${x.proposedWatched}:${x.stateSignature || ""}`)
    .sort();
  const n = (diff.newItems || [])
    .map((x) => `n:${x.stremioId}:${x.watchedCount}:${x.stateSignature || ""}`)
    .sort();
  return [...u, ...n].join("|");
}
