import React, { useState, type ChangeEvent, type FormEvent } from "react";
import {
  CheckCircle2,
  FileSpreadsheet,
  ListFilter,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Tv,
  Upload,
  X
} from "lucide-react";
import { parseCrunchyrollOrPlatformFile } from "./crunchyrollImport.ts";
import type { Language, MediaEntry } from "./types.ts";
import { useModalBehavior } from "./useModalBehavior.ts";

const ANILIST_USER_KEY = "media_ledger_anilist_username_v1";
const MAL_USER_KEY = "media_ledger_mal_username_v1";

interface ImportPreview {
  platform: string;
  items: MediaEntry[];
  blockedCount?: number;
}

interface ImportApiResponse {
  items?: MediaEntry[];
  blockedCount?: number;
  error?: string;
}

export interface PlatformImportModalProps {
  lang: Language | string;
  onStageItems?: (items: MediaEntry[], platform: string) => void;
  onImportItems?: (items: MediaEntry[], platform: string) => void;
  onOpenStremio?: () => void;
  onOpenLiveSearch?: () => void;
  onClose: () => void;
}

export default function PlatformImportModal({
  lang,
  onStageItems,
  onImportItems,
  onOpenStremio,
  onOpenLiveSearch,
  onClose
}: PlatformImportModalProps) {
  useModalBehavior(true, onClose);
  const isAr = lang === "ar";
  const [tab, setTab] = useState("crunchyroll"); // "crunchyroll" | "anilist" | "files"
  const [syncProvider, setSyncProvider] = useState("anilist"); // "anilist" | "mal"
  const [anilistUser, setAnilistUser] = useState(() => localStorage.getItem(ANILIST_USER_KEY) || "");
  const [malUser, setMalUser] = useState(() => localStorage.getItem(MAL_USER_KEY) || "");
  const [anilistType, setAnilistType] = useState("ANIME");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);

  const handleAniListFetch = async (e: FormEvent<HTMLFormElement> | null, overrideType: string | null = null) => {
    e?.preventDefault?.();
    const u = anilistUser.trim();
    if (!u) return;
    const reqType = overrideType || anilistType;
    setLoading(true);
    setError("");
    setPreview(null);
    try {
      const res = await fetch("/api/import/anilist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: u, mediaType: reqType })
      });
      const data = (await res.json().catch(() => ({}))) as ImportApiResponse;
      if (!res.ok) throw new Error(data.error || (isAr ? "تعذر جلب القائمة." : "Could not fetch AniList."));
      localStorage.setItem(ANILIST_USER_KEY, u);
      setPreview({
        platform: `AniList ${reqType === "MANGA" ? "Manga" : "Anime"} (${u})`,
        items: data.items || [],
        blockedCount: Number(data.blockedCount || 0)
      });
    } catch (err: unknown) {
      setError((err instanceof Error ? err.message : "") || (isAr ? "تعذر جلب قائمة AniList." : "Could not fetch AniList."));
    } finally {
      setLoading(false);
    }
  };

  const handleMalFetch = async (e: FormEvent<HTMLFormElement>) => {
    e?.preventDefault?.();
    const u = malUser.trim();
    if (!u) return;
    setLoading(true);
    setError("");
    setPreview(null);
    try {
      const res = await fetch("/api/import/mal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: u })
      });
      const data = (await res.json().catch(() => ({}))) as ImportApiResponse;
      if (!res.ok) throw new Error(data.error || (isAr ? "تعذر جلب قائمة MyAnimeList." : "Could not fetch MyAnimeList."));
      localStorage.setItem(MAL_USER_KEY, u);
      setPreview({
        platform: `MyAnimeList (${u})`,
        items: data.items || [],
        blockedCount: Number(data.blockedCount || 0)
      });
    } catch (err: unknown) {
      setError((err instanceof Error ? err.message : "") || (isAr ? "تعذر جلب قائمة MyAnimeList." : "Could not fetch MyAnimeList."));
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setPreview(null);
    try {
      const text = await file.text();
      const parsed = parseCrunchyrollOrPlatformFile(file.name, text);
      if (!parsed.items.length) {
        setError(isAr ? "لم يتم العثور على أعمال صالحة داخل الملف." : "No valid titles found in this file.");
        return;
      }
      setPreview(parsed);
    } catch {
      setError(isAr ? "تعذر قراءة الملف." : "Could not read file.");
    }
  };

  const sendToStagingQueue = () => {
    if (!preview?.items?.length) return;
    if (onStageItems) {
      onStageItems(preview.items, preview.platform);
    } else if (onImportItems) {
      onImportItems(preview.items, preview.platform);
    }
    onClose();
  };

  return (
    <div
      className="modal-backdrop settings-backdrop"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <section
        className="settings-modal"
        role="dialog"
        aria-modal="true"
        aria-label={isAr ? "استيراد آمن من المنصات" : "Safe Multi-Platform Import"}
        style={{ maxWidth: "660px", width: "min(96vw, 660px)" }}
        dir={isAr ? "rtl" : "ltr"}
      >
        <div className="settings-heading">
          <div>
            <p className="eyebrow"><Upload size={13} /> SAFE MULTI-PLATFORM IMPORT</p>
            <h2>{isAr ? "استيراد آمن إلى قائمة الانتظار والفرز" : "Safe Import to Staging Queue"}</h2>
            <p>
              {isAr
                ? "جميع الواردات تدخل أولاً إلى قائمة المراجعة (إضافة سريعة أو فرز ذكي) مع دمج تلقائي ومنع التكرار."
                : "All imports land in the Staging Queue (Quick Import or Smart Triage) with automatic cross-source deduplication."}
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
            className={`button ${tab === "crunchyroll" ? "button-primary" : "button-secondary"}`}
            onClick={() => { setTab("crunchyroll"); setError(""); setPreview(null); }}
          >
            <ShieldCheck size={14} /> Crunchyroll ({isAr ? "بدون كلمة مرور" : "Zero Password"})
          </button>
          <button
            type="button"
            className={`button ${tab === "anilist" ? "button-primary" : "button-secondary"}`}
            onClick={() => { setTab("anilist"); setError(""); setPreview(null); }}
          >
            <Sparkles size={14} /> AniList ({isAr ? "أنمي ومانجا" : "Anime & Manga"})
          </button>
          <button
            type="button"
            className={`button ${tab === "files" ? "button-primary" : "button-secondary"}`}
            onClick={() => { setTab("files"); setError(""); setPreview(null); }}
          >
            <FileSpreadsheet size={14} /> Netflix / IMDb / MAL / CSV
          </button>
          {onOpenStremio && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => { onClose(); onOpenStremio(); }}
            >
              <Tv size={14} /> Stremio
            </button>
          )}
        </div>

        {tab === "crunchyroll" && (
          <div style={{ display: "grid", gap: "12px" }}>
            <div style={{ display: "flex", alignItems: "flex-start", gap: "8px", padding: "10px 12px", borderRadius: "10px", background: "rgba(16,185,129,0.1)", border: "1px solid rgba(16,185,129,0.32)", fontSize: "0.79rem", lineHeight: 1.55 }}>
              <ShieldCheck size={16} style={{ color: "#34d399", flexShrink: 0, marginTop: "2px" }} />
              <span>
                {isAr
                  ? "لا نطلب كلمة مرور Crunchyroll أو نرسلها أبداً. اختر أحد المسارين الآمنين أدناه لإرسال أعمالك إلى قائمة الانتظار والفرز:"
                  : "Zero password handling: we never ask for or transmit Crunchyroll credentials. Use either safe path below to stage your titles:"}
              </span>
            </div>

            {/* Path 1: AniList / MyAnimeList Public Username Sync */}
            <div style={{ padding: "12px", borderRadius: "12px", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.1)", display: "grid", gap: "10px" }}>
              <b style={{ fontSize: "0.86rem" }}>
                {isAr
                  ? "المسار 1 — مزامنة AniList / MyAnimeList بالاسم العام (مثالي لمستخدمي Crunchyroll + MAL-Sync)"
                  : "Path 1 — Public AniList / MyAnimeList Sync (Ideal for Crunchyroll + MAL-Sync)"}
              </b>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={`button ${syncProvider === "anilist" ? "button-primary" : "button-secondary"}`}
                  style={{ padding: "5px 11px", fontSize: "0.78rem" }}
                  onClick={() => { setSyncProvider("anilist"); setError(""); setPreview(null); }}
                >
                  AniList
                </button>
                <button
                  type="button"
                  className={`button ${syncProvider === "mal" ? "button-primary" : "button-secondary"}`}
                  style={{ padding: "5px 11px", fontSize: "0.78rem" }}
                  onClick={() => { setSyncProvider("mal"); setError(""); setPreview(null); }}
                >
                  MyAnimeList
                </button>
              </div>
              <form
                onSubmit={syncProvider === "anilist" ? (e) => handleAniListFetch(e, "ANIME") : handleMalFetch}
                style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}
              >
                <input
                  type="text"
                  dir="ltr"
                  value={syncProvider === "anilist" ? anilistUser : malUser}
                  onChange={(e) => syncProvider === "anilist" ? setAnilistUser(e.target.value) : setMalUser(e.target.value)}
                  placeholder={syncProvider === "anilist" ? "Public AniList username..." : "Public MyAnimeList username..."}
                  style={{
                    flex: "1 1 200px",
                    padding: "9px 12px",
                    borderRadius: "10px",
                    border: "1px solid rgba(255,255,255,0.16)",
                    background: "rgba(255,255,255,0.05)",
                    color: "inherit"
                  }}
                />
                <button type="submit" className="button button-primary" disabled={loading}>
                  {loading ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
                  <span>{isAr ? "جلب إلى الفرز" : "Fetch to Queue"}</span>
                </button>
              </form>
            </div>

            {/* Path 2: JSON / CSV File Upload (client-side only) */}
            <div style={{ padding: "12px", borderRadius: "12px", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.1)", display: "grid", gap: "10px" }}>
              <b style={{ fontSize: "0.86rem" }}>
                {isAr
                  ? "المسار 2 — رفع ملف JSON أو CSV من Crunchyroll (معالجة محلية على جهازك)"
                  : "Path 2 — Upload Crunchyroll Watchlist / History JSON or CSV (Client-Side)"}
              </b>
              <p style={{ margin: 0, fontSize: "0.78rem", opacity: 0.8 }}>
                {isAr
                  ? "ارفع ملف تصدير Watchlist أو Watch History بصيغة JSON أو CSV — تُجمّع المواسم والحلقات محلياً دون إرسال بيانات دخول."
                  : "Upload an exported Crunchyroll Watchlist or Watch History JSON/CSV file — seasons and episodes are grouped locally in your browser."}
              </p>
              <label className="button button-secondary" style={{ justifyContent: "center", padding: "10px 12px", cursor: "pointer" }}>
                <Upload size={15} />
                <span>{isAr ? "اختيار ملف Crunchyroll (JSON / CSV)" : "Choose Crunchyroll JSON / CSV File"}</span>
                <input
                  type="file"
                  accept=".json,.csv,application/json,text/csv"
                  onChange={handleFileUpload}
                  style={{ display: "none" }}
                />
              </label>
            </div>
          </div>
        )}

        {tab === "anilist" && (
          <form onSubmit={(e) => handleAniListFetch(e, anilistType)} style={{ display: "grid", gap: "10px" }}>
            <div style={{ display: "flex", gap: "8px" }}>
              <button type="button" className={`button ${anilistType === "ANIME" ? "button-primary" : "button-secondary"}`} style={{ padding: "6px 12px", fontSize: "0.8rem" }} onClick={() => setAnilistType("ANIME")}>
                {isAr ? "قائمة الأنمي (مع المواسم)" : "Anime List (Season-Aware)"}
              </button>
              <button type="button" className={`button ${anilistType === "MANGA" ? "button-primary" : "button-secondary"}`} style={{ padding: "6px 12px", fontSize: "0.8rem" }} onClick={() => setAnilistType("MANGA")}>
                {isAr ? "قائمة المانجا والمانهوا" : "Manga & Manhwa"}
              </button>
            </div>
            <p style={{ fontSize: "0.84rem", opacity: 0.82, margin: 0 }}>
              {isAr
                ? "اكتب اسم حسابك العام في AniList وسنجمع الأجزاء المرتبطة (SEQUEL) بوعي للمواسم ونحولها إلى قائمة الفرز."
                : "Enter your public AniList username. Related SEQUEL seasons are grouped cleanly before entering the Staging Queue."}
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
                <li><b>Crunchyroll:</b> {isAr ? "ملفات Watchlist / Watch History (JSON أو CSV) مع تجميع المواسم والحلقات" : "Watchlist / Watch History JSON or CSV with season & episode grouping"}</li>
                <li><b>{isAr ? "المانجا والكوميكس:" : "Manga & Comics:"}</b> {isAr ? "نسخ Mihon / Tachiyomi / Kotatsu (JSON)" : "Mihon / Tachiyomi / Kotatsu JSON backups"}</li>
                <li><b>Netflix:</b> {isAr ? "ملف NetflixViewingHistory.csv (يُجمّع حلقات كل مسلسل تلقائياً)" : "NetflixViewingHistory.csv (auto-groups TV episodes & movies)"}</li>
                <li><b>IMDb & Letterboxd:</b> {isAr ? "ملفات ratings.csv أو watched.csv أو watchlist.csv" : "ratings.csv, watched.csv, or watchlist.csv"}</li>
                <li><b>MyAnimeList:</b> {isAr ? "ملف التصدير XML الرسمي من إعدادات MAL" : "Official MAL XML list export"}</li>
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
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700 }}>
                <CheckCircle2 size={17} style={{ color: "#34d399" }} />
                <span>
                  {isAr
                    ? `تم اكتشاف ${preview.items.length} عمل من ${preview.platform}`
                    : `Detected ${preview.items.length} titles from ${preview.platform}`}
                </span>
              </div>
              {(preview.blockedCount || 0) > 0 && (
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
                  <span style={{ opacity: 0.7 }}>
                    {item.mediaType}
                    {(item.totalReleasedSeasons || 0) > 1 ? ` · S${item.completedSeasons || 0}/${item.totalReleasedSeasons}` : ""}
                    {(item.currentEpisode || 0) > 0 ? ` · Ep ${item.currentEpisode}` : ""}
                  </span>
                </div>
              ))}
              {preview.items.length > 12 && (
                <div style={{ fontSize: "0.75rem", opacity: 0.7, textAlign: "center" }}>
                  +{preview.items.length - 12} {isAr ? "أعمال أخرى..." : "more titles..."}
                </div>
              )}
            </div>
            <button type="button" className="button button-primary" onClick={sendToStagingQueue} style={{ justifyContent: "center" }}>
              <ListFilter size={15} />
              <span>
                {isAr
                  ? `إرسال ${preview.items.length} عمل إلى قائمة الانتظار والفرز`
                  : `Send ${preview.items.length} items to Staging & Triage Queue`}
              </span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
