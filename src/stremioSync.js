export const STREMIO_AUTH_KEY_STORAGE = "media_stremio_auth_key_v1";
export const STREMIO_EMAIL_STORAGE = "media_stremio_email_v1";
export const STREMIO_IGNORED_STORAGE = "media_stremio_ignored_v1";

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

export function loadStremioIgnored() {
  try {
    const raw = localStorage.getItem(STREMIO_IGNORED_STORAGE);
    if (!raw) return { newIds: [], updatesById: {} };
    const parsed = JSON.parse(raw);
    return {
      newIds: Array.isArray(parsed?.newIds) ? parsed.newIds.map(String) : [],
      updatesById: parsed?.updatesById && typeof parsed.updatesById === "object" ? parsed.updatesById : {}
    };
  } catch {
    return { newIds: [], updatesById: {} };
  }
}

export function ignoreStremioProposals(updates, newItems) {
  const cur = loadStremioIgnored();
  const newSet = new Set(cur.newIds);
  const updMap = { ...cur.updatesById };
  for (const u of updates) {
    const prev = Number(updMap[String(u.libraryId)] || 0);
    if (u.proposedWatched > prev) updMap[String(u.libraryId)] = u.proposedWatched;
  }
  for (const n of newItems) {
    if (n.stremioId) newSet.add(String(n.stremioId));
  }
  const next = { newIds: Array.from(newSet), updatesById: updMap };
  try {
    localStorage.setItem(STREMIO_IGNORED_STORAGE, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function clearStremioIgnored() {
  try {
    localStorage.removeItem(STREMIO_IGNORED_STORAGE);
  } catch {
    // ignore
  }
}

function mapStremioCategory(type) {
  const t = String(type || "").toLowerCase();
  if (t === "movie") return "movie";
  if (t === "anime") return "anime";
  return "tv";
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
 * مقارنة مكتبة Stremio (كل الأفلام والمسلسلات والأنميات المعلّمة بصح ✓) مع مكتبة Media-Ledger.
 */
export function buildMediaStremioDiff(stremioItems, library, ignored = loadStremioIgnored()) {
  const ignoredNew = new Set(ignored.newIds);
  const updates = [];
  const newItems = [];
  let unchangedCount = 0;

  for (const st of stremioItems) {
    if (!st || st.watchedCount <= 0) continue;
    const match = findMatchingLibraryItem(st, library);

    if (match) {
      const category = match.category || mapStremioCategory(st.type);
      const isMovie = category === "movie";
      const currentWatched = Math.max(0, Number(match.currentEpisode) || 0);
      const total = Math.max(0, Number(match.totalEpisodes) || Number(st.totalEpisodes) || (isMovie ? 1 : 0));
      const proposedWatched = total > 0 ? Math.min(total, st.watchedCount) : st.watchedCount;
      const ignoredUpTo = Number(ignored.updatesById[String(match.id)] || 0);
      const proposedStatus =
        isMovie || (total > 0 && proposedWatched >= total) ? "completed" : "watching";
      const statusNeedsFix = total > 0 && proposedWatched >= total && match.watchStatus !== "completed";

      if ((proposedWatched > currentWatched && proposedWatched > ignoredUpTo) || statusNeedsFix) {
        updates.push({
          libraryId: match.id,
          title: match.title,
          poster: match.poster || st.poster || null,
          category,
          genres: Array.isArray(match.genres) && match.genres.length ? match.genres : (st.genres || []),
          stremioId: st.id,
          stremioName: st.name,
          currentWatched,
          proposedWatched: Math.max(currentWatched, proposedWatched),
          delta: Math.max(0, proposedWatched - currentWatched),
          totalEpisodes: total,
          proposedStatus
        });
      } else {
        unchangedCount++;
      }
    } else if (!ignoredNew.has(String(st.id))) {
      const category = mapStremioCategory(st.type);
      const isMovie = category === "movie";
      const totalEpisodes = isMovie ? 1 : Math.max(0, Number(st.totalEpisodes) || 0);
      const proposedStatus =
        isMovie || (totalEpisodes > 0 && st.watchedCount >= totalEpisodes) ? "completed" : "watching";
      newItems.push({
        stremioId: st.id,
        title: st.name,
        poster: st.poster || null,
        category,
        genres: Array.isArray(st.genres) ? st.genres : [],
        watchedCount: st.watchedCount,
        totalEpisodes,
        proposedStatus,
        lastWatched: st.lastWatched || null
      });
    }
  }

  return { updates, newItems, unchangedCount };
}

export const STREMIO_SEEN_FP_STORAGE = "media_stremio_seen_fp_v1";

export function computeStremioDiffFingerprint(diff) {
  if (!diff) return "";
  const u = (diff.updates || [])
    .map((x) => `u:${x.libraryId}:${x.proposedWatched}`)
    .sort();
  const n = (diff.newItems || [])
    .map((x) => `n:${x.stremioId}:${x.watchedCount}`)
    .sort();
  return [...u, ...n].join("|");
}

