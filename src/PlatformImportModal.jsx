import React, { useState } from "react";
import { Check, CheckCircle2, Download, FileSpreadsheet, Loader2, RefreshCw, Sparkles, Tv, Upload, X } from "lucide-react";

const ANILIST_USER_KEY = "media_ledger_anilist_username_v1";

function parseCSVLine(line) {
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

function parseImportedFileText(filename, text) {
  const lowerName = String(filename || "").toLowerCase();
  const now = new Date().toISOString();

  // 1. JSON (Media Ledger backup, Tachiyomi/Mihon/Kotatsu Manga backup, or generic array)
  if (lowerName.endsWith(".json") || text.trim().startsWith("[") || text.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(text);
      const isTachiyomi = Array.isArray(parsed?.backupManga);
      const arr = isTachiyomi
        ? parsed.backupManga
        : Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.library)
            ? parsed.library
            : Array.isArray(parsed?.items)
              ? parsed.items
              : [];
      const validTypes = ["movie", "tv", "anime", "manga", "comic"];
      return {
        platform: isTachiyomi ? "Tachiyomi / Mihon Manga" : "JSON",
        items: arr
          .filter((x) => x && (x.title || x.name))
          .map((x, idx) => {
            const rawType = isTachiyomi ? "manga" : (x.mediaType || x.category || "tv");
            const finalType = validTypes.includes(rawType) ? rawType : "tv";
            const readChapters = Array.isArray(x.chapters)
              ? x.chapters.filter((c) => c?.read).length
              : Number(x.currentEpisode || x.watchedEps || x.readChapters || 1);
            return {
              id: x.id || `import:${finalType}:${idx}:${String(x.title || x.name).toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
              title: String(x.title || x.name).trim(),
              mediaType: finalType,
              category: finalType,
              watchStatus: ["watching", "completed", "planned", "dropped"].includes(x.watchStatus)
                ? x.watchStatus
                : isTachiyomi ? "watching" : "completed",
              currentEpisode: readChapters,
              totalEpisodes: Number(x.totalEpisodes || x.episodes || x.chapters?.length || readChapters || 1),
              userScore: Number(x.userScore || 0),
              poster: x.poster || x.thumbnailUrl || "",
              genres: Array.isArray(x.genres) ? x.genres : Array.isArray(x.genre) ? x.genre : [],
              year: x.year ? String(x.year) : "",
              updatedAt: now
            };
          })
      };
    } catch {
      // fall through
    }
  }

  // 2. MyAnimeList XML export
  if (lowerName.endsWith(".xml") || text.includes("<myanimelist>")) {
    const blocks = text.match(/<anime>[\s\S]*?<\/anime>/gi) || [];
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
        return {
          id: `mal:${malId}`,
          title,
          mediaType: "anime",
          category: "anime",
          watchStatus: st,
          currentEpisode: eps,
          totalEpisodes: Math.max(total, eps, 1),
          userScore: score,
          poster: "",
          genres: [],
          updatedAt: now
        };
      })
      .filter(Boolean);
    return { platform: "MyAnimeList XML", items };
  }

  // 3. CSV (Netflix, IMDb, Letterboxd, Disney+, Prime Video, Crunchyroll, Generic)
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return { platform: "CSV", items: [] };
  const headers = parseCSVLine(lines[0]).map((h) => h.toLowerCase());

  // 3a. Netflix Viewing History CSV: Title,Date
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
        grouped.set(key, {
          title: baseTitle,
          mediaType: isSeries ? "tv" : "movie",
          count: 1
        });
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
      watchStatus: g.mediaType === "movie" ? "completed" : "watching",
      currentEpisode: g.count,
      totalEpisodes: g.count,
      userScore: 0,
      poster: "",
      genres: [],
      updatedAt: now
    }));
    return { platform: "Netflix", items };
  }

  // 3b. IMDb / Letterboxd / Disney+ / Generic CSV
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
    const eps = epIdx >= 0 ? Math.max(1, Number(cols[epIdx]) || 1) : 1;
    const score = ratingIdx >= 0 ? Number(cols[ratingIdx]) || 0 : 0;
    const finalScore = isLetterboxd && score > 0 && score <= 5 ? score * 2 : score;
    const genres = genreIdx >= 0 && cols[genreIdx]
      ? cols[genreIdx].split(/[,/|]/).map((g) => g.trim()).filter(Boolean).slice(0, 4)
      : [];

    items.push({
      id: idIdx >= 0 && cols[idIdx] ? `${platform.toLowerCase()}:${cols[idIdx]}` : `csv:${i}:${key.replace(/[^a-z0-9]+/g, "-")}`,
      title,
      mediaType,
      category: mediaType,
      year: yearIdx >= 0 ? cols[yearIdx] || "" : "",
      watchStatus: "completed",
      currentEpisode: eps,
      totalEpisodes: eps,
      userScore: finalScore,
      poster: "",
      genres,
      updatedAt: now
    });
  }
  return { platform, items };
}

export default function PlatformImportModal({ lang, onImportItems, onOpenStremio, onOpenLiveSearch, onClose }) {
  const isAr = lang === "ar";
  const [tab, setTab] = useState("anilist");
  const [anilistUser, setAnilistUser] = useState(() => localStorage.getItem(ANILIST_USER_KEY) || "");
  const [anilistType, setAnilistType] = useState("ANIME");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);

  const handleAniListFetch = async (e) => {
    e.preventDefault();
    const u = anilistUser.trim();
    if (!u) return;
    setLoading(true);
    setError("");
    setPreview(null);
    try {
      const res = await fetch("/api/import/anilist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: u, mediaType: anilistType })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "تعذر جلب القائمة.");
      localStorage.setItem(ANILIST_USER_KEY, u);
      setPreview({
        platform: `AniList ${anilistType === "MANGA" ? "Manga" : "Anime"} (${u})`,
        items: data.items || [],
        blockedCount: Number(data.blockedCount || 0)
      });
    } catch (err) {
      setError(err?.message || "تعذر جلب قائمة AniList.");
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    setPreview(null);
    try {
      const text = await file.text();
      const parsed = parseImportedFileText(file.name, text);
      if (!parsed.items.length) {
        setError(isAr ? "لم يتم العثور على أعمال صالحة داخل الملف." : "No valid titles found in this file.");
        return;
      }
      setPreview(parsed);
    } catch {
      setError(isAr ? "تعذر قراءة الملف." : "Could not read file.");
    }
  };

  const confirmImport = () => {
    if (!preview?.items?.length) return;
    onImportItems(preview.items, preview.platform);
    onClose();
  };

  return (
    <div
      className="modal-backdrop settings-backdrop"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <section className="settings-modal" role="dialog" aria-modal="true" aria-label="Import from platforms" style={{ maxWidth: "620px" }}>
        <div className="settings-heading">
          <div>
            <p className="eyebrow"><Upload size={13} /> MULTI-PLATFORM IMPORT</p>
            <h2>{isAr ? "نقل التقدم من المنصات الأخرى" : "Import from Other Platforms"}</h2>
            <p>
              {isAr
                ? "استورد سجل مشاهداتك من Stremio، AniList، Netflix، IMDb، Letterboxd، MyAnimeList، وDisney+ أو أي ملف CSV/JSON."
                : "Bring your watch history from Stremio, AniList, Netflix, IMDb, Letterboxd, MyAnimeList, Disney+ or any CSV/JSON."}
            </p>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close"><X size={19} /></button>
        </div>

        {onOpenLiveSearch && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", marginTop: "12px", padding: "10px 12px", borderRadius: "10px", background: "rgba(124,92,255,0.12)", border: "1px solid rgba(124,92,255,0.35)" }}>
            <span style={{ fontSize: "0.8rem" }}>
              {isAr ? "تبحث عن عمل واحد مفقود؟ اجلبه مباشرة من Jikan / TMDB / Comic Vine." : "Looking for one missing title? Fetch it live from Jikan, TMDB, or Comic Vine."}
            </span>
            <button
              type="button"
              className="button button-primary button-sm"
              onClick={() => { onClose(); onOpenLiveSearch(); }}
            >
              <Sparkles size={13} />
              <span>{isAr ? "بحث وإضافة مباشرة" : "Live API Lookup"}</span>
            </button>
          </div>
        )}

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "12px", marginBottom: "16px" }}>
          <button
            type="button"
            className={`button ${tab === "anilist" ? "button-primary" : "button-secondary"}`}
            onClick={() => { setTab("anilist"); setError(""); setPreview(null); }}
          >
            <Sparkles size={14} /> AniList ({isAr ? "مباشر" : "Direct"})
          </button>
          <button
            type="button"
            className={`button ${tab === "files" ? "button-primary" : "button-secondary"}`}
            onClick={() => { setTab("files"); setError(""); setPreview(null); }}
          >
            <FileSpreadsheet size={14} /> Netflix / IMDb / Disney+ / MAL
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => { onClose(); onOpenStremio(); }}
          >
            <Tv size={14} /> Stremio ({isAr ? "مزامنة تلقائية" : "Auto Sync"})
          </button>
        </div>

        {tab === "anilist" && (
          <form onSubmit={handleAniListFetch} style={{ display: "grid", gap: "10px" }}>
            <div style={{ display: "flex", gap: "8px" }}>
              <button type="button" className={`button ${anilistType === "ANIME" ? "button-primary" : "button-secondary"}`} style={{ padding: "6px 12px", fontSize: "0.8rem" }} onClick={() => setAnilistType("ANIME")}>
                {isAr ? "قائمة الأنمي" : "Anime List"}
              </button>
              <button type="button" className={`button ${anilistType === "MANGA" ? "button-primary" : "button-secondary"}`} style={{ padding: "6px 12px", fontSize: "0.8rem" }} onClick={() => setAnilistType("MANGA")}>
                {isAr ? "قائمة المانجا والمانهوا" : "Manga & Manhwa"}
              </button>
            </div>
            <p style={{ fontSize: "0.84rem", opacity: 0.82, margin: 0 }}>
              {isAr
                ? "اكتب اسم حسابك العام في AniList وسنستورد قائمتك بضغطة زر (مع فحص واستبعاد تلقائي ومستقل لأي محتوى إباحي أو هنتاي عبر تصنيفنا وKuroiru):"
                : "Enter your public AniList username to import your list (adult/Hentai titles are automatically filtered out independently):"}
            </p>
            <div style={{ display: "flex", gap: "8px" }}>
              <input
                type="text"
                dir="ltr"
                value={anilistUser}
                onChange={(e) => setAnilistUser(e.target.value)}
                placeholder="AniList username..."
                style={{
                  flex: 1,
                  padding: "10px 12px",
                  borderRadius: "10px",
                  border: "1px solid rgba(255,255,255,0.16)",
                  background: "rgba(255,255,255,0.05)",
                  color: "inherit"
                }}
              />
              <button type="submit" className="button button-primary" disabled={loading}>
                {loading ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
                <span>{isAr ? "جلب القائمة" : "Fetch List"}</span>
              </button>
            </div>
          </form>
        )}

        {tab === "files" && (
          <div style={{ display: "grid", gap: "12px" }}>
            <div style={{ fontSize: "0.82rem", opacity: 0.84, lineHeight: 1.65, padding: "12px", borderRadius: "12px", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}>
              <b>{isAr ? "المنصات المدعومة بملف التصدير أو النسخ الاحتياطي:" : "Supported official export & backup files:"}</b>
              <ul style={{ margin: "6px 0 0", paddingInlineStart: "18px" }}>
                <li><b>{isAr ? "المانجا والكوميكس:" : "Manga & Comics:"}</b> {isAr ? "نسخ Mihon / Tachiyomi / Kotatsu (JSON)، وتصدير MangaDex / WeebCentral / Comix / BatCave / عاشق المانجا (CSV/JSON)" : "Mihon / Tachiyomi / Kotatsu JSON backups, plus MangaDex / WeebCentral / Comix / BatCave / Ashiq Al-Manga CSV/JSON"}</li>
                <li><b>Netflix:</b> {isAr ? "ملف NetflixViewingHistory.csv (يُجمّع حلقات كل مسلسل تلقائياً)" : "NetflixViewingHistory.csv (auto-groups TV episodes & movies)"}</li>
                <li><b>IMDb & Letterboxd:</b> {isAr ? "ملفات ratings.csv أو watched.csv أو watchlist.csv" : "ratings.csv, watched.csv, or watchlist.csv"}</li>
                <li><b>MyAnimeList:</b> {isAr ? "ملف التصدير XML الرسمي من إعدادات MAL" : "Official MAL XML list export"}</li>
                <li><b>Disney+ / Prime Video / Crunchyroll:</b> {isAr ? "أي ملف CSV أو JSON يحتوي أسماء الأعمال" : "Any CSV or JSON export with titles"}</li>
              </ul>
            </div>

            <label
              className="button button-primary"
              style={{ justifyContent: "center", padding: "12px", cursor: "pointer" }}
            >
              <Upload size={16} />
              <span>{isAr ? "اختر ملف التصدير (CSV / XML / JSON)" : "Choose export file (CSV / XML / JSON)"}</span>
              <input
                type="file"
                accept=".csv,.xml,.json,text/csv,application/xml,application/json"
                onChange={handleFileUpload}
                style={{ display: "none" }}
              />
            </label>
          </div>
        )}

        {error && (
          <div style={{ marginTop: "12px", padding: "10px 12px", borderRadius: "10px", background: "rgba(239,68,68,0.16)", border: "1px solid rgba(239,68,68,0.35)", color: "#fca5a5", fontSize: "0.84rem" }}>
            {error}
          </div>
        )}

        {preview && (
          <div style={{ marginTop: "14px", padding: "14px", borderRadius: "14px", background: "rgba(52,211,153,0.09)", border: "1px solid rgba(52,211,153,0.3)", display: "grid", gap: "10px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700 }}>
                <CheckCircle2 size={17} style={{ color: "#34d399" }} />
                <span>
                  {isAr
                    ? `تم اكتشاف ${preview.items.length} عمل من ${preview.platform}`
                    : `Detected ${preview.items.length} titles from ${preview.platform}`}
                </span>
              </div>
              {preview.blockedCount > 0 && (
                <span style={{ fontSize: "0.74rem", padding: "3px 8px", borderRadius: "999px", background: "rgba(245,158,11,0.18)", color: "#fcd34d" }}>
                  {isAr
                    ? `تم استبعاد ${preview.blockedCount} غير مناسب`
                    : `${preview.blockedCount} adult filtered`}
                </span>
              )}
            </div>
            <div style={{ maxHeight: "150px", overflowY: "auto", display: "grid", gap: "4px", fontSize: "0.8rem", opacity: 0.88 }}>
              {preview.items.slice(0, 12).map((item, i) => (
                <div key={item.id || i} style={{ display: "flex", justifyContent: "space-between", padding: "4px 8px", borderRadius: "6px", background: "rgba(0,0,0,0.22)" }}>
                  <span>{item.title}</span>
                  <span style={{ opacity: 0.7 }}>{item.mediaType} · {item.currentEpisode} ep</span>
                </div>
              ))}
              {preview.items.length > 12 && (
                <div style={{ fontSize: "0.75rem", opacity: 0.7, textAlign: "center" }}>
                  +{preview.items.length - 12} {isAr ? "أعمال أخرى..." : "more titles..."}
                </div>
              )}
            </div>
            <button type="button" className="button button-primary" onClick={confirmImport} style={{ justifyContent: "center" }}>
              <Check size={16} />
              <span>{isAr ? `استيراد ودمج ${preview.items.length} عمل في مكتبتي` : `Import & Merge ${preview.items.length} titles`}</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
