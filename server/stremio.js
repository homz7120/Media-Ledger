import zlib from "node:zlib";

const STREMIO_API_BASE = "https://api.strem.io/api";

function countSetBits(buf) {
  let count = 0;
  for (let i = 0; i < buf.length; i++) {
    let b = buf[i];
    while (b > 0) {
      b &= b - 1;
      count++;
    }
  }
  return count;
}

export function parseStremioWatchedBitfield(watched) {
  if (typeof watched !== "string" || !watched.trim()) {
    return { watchedCount: 0, lastVideoId: null };
  }
  const parts = watched.trim().split(":");
  if (parts.length < 3) return { watchedCount: 0, lastVideoId: null };
  const b64 = parts[parts.length - 1];
  const lastVideoId = parts.slice(0, -2).join(":") || null;
  if (!b64) return { watchedCount: 0, lastVideoId };
  try {
    const raw = Buffer.from(b64, "base64");
    if (!raw.length) return { watchedCount: 0, lastVideoId };
    let inflated;
    try {
      inflated = zlib.inflateSync(raw);
    } catch {
      inflated = zlib.inflateRawSync(raw);
    }
    return { watchedCount: countSetBits(inflated), lastVideoId };
  } catch {
    return { watchedCount: 0, lastVideoId };
  }
}

/**
 * استخراج كل الأعمال المعلّمة بـ صح ✓ (أفلام، مسلسلات، أنمي) من مكتبة Stremio الخام.
 */
export function extractStremioWatchedItems(rawLibrary) {
  if (!Array.isArray(rawLibrary)) return [];
  const results = [];

  for (const entry of rawLibrary) {
    if (!entry || typeof entry !== "object") continue;
    if (entry.removed === true) continue;
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    const id = typeof entry._id === "string" ? entry._id.trim() : "";
    if (!name || !id) continue;

    const type = typeof entry.type === "string" ? entry.type.toLowerCase() : "series";
    const state = entry.state && typeof entry.state === "object" ? entry.state : {};

    let watchedCount = 0;
    let lastVideoId = typeof state.video_id === "string" ? state.video_id : null;

    if (typeof state.watched === "string" && state.watched.trim()) {
      const parsed = parseStremioWatchedBitfield(state.watched);
      watchedCount = parsed.watchedCount;
      if (parsed.lastVideoId) lastVideoId = parsed.lastVideoId;
    }

    if (watchedCount === 0) {
      const flagged = Number(state.flaggedWatched) > 0 || state.flaggedWatched === true;
      const times = Number(state.timesWatched) > 0;
      if (flagged || times) watchedCount = 1;
    }

    if (watchedCount <= 0) continue;

    results.push({
      id,
      name,
      type,
      poster: typeof entry.poster === "string" && entry.poster.trim() ? entry.poster.trim() : null,
      watchedCount,
      lastWatched: typeof state.lastWatched === "string" ? state.lastWatched : null,
      lastVideoId
    });
  }

  results.sort((a, b) => {
    const ta = a.lastWatched ? Date.parse(a.lastWatched) || 0 : 0;
    const tb = b.lastWatched ? Date.parse(b.lastWatched) || 0 : 0;
    return tb - ta;
  });

  return results;
}

async function postStremio(endpoint, payload) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`${STREMIO_API_BASE}/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error?.message || `Stremio HTTP ${res.status}`);
    if (data?.error) throw new Error(data.error.message || "Stremio auth error");
    return data?.result;
  } finally {
    clearTimeout(timer);
  }
}

export async function loginStremio(email, password) {
  const result = await postStremio("login", {
    type: "Auth",
    email: email.trim(),
    password,
    facebook: false
  });
  const authKey = typeof result?.authKey === "string" ? result.authKey.trim() : "";
  if (!authKey) throw new Error("لم يُرجع Stremio مفتاح جلسة صالح.");
  return { authKey, email: result?.user?.email || email.trim() };
}

export async function fetchStremioWatchedLibrary(authKey) {
  const result = await postStremio("datastoreGet", {
    type: "DatastoreGet",
    authKey: authKey.trim(),
    collection: "libraryItem",
    ids: [],
    all: true
  });
  return extractStremioWatchedItems(result);
}
