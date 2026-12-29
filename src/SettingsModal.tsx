import React, { useState, type ChangeEvent } from "react";
import {
  Activity, ArrowUpRight, Check, Cloud, Download, EyeOff, Globe, HelpCircle,
  Palette, RefreshCw, RotateCcw, Search, Settings2, ShieldCheck, Sliders, Trash2, Tv, Upload, X
} from "lucide-react";
import type { HealthResponse, Language, UserPreferences } from "./types.ts";
import { useModalBehavior } from "./useModalBehavior.ts";

export interface SyncStatsSnapshot {
  discoveredAdded?: number;
  ratingsUpdated?: number;
  trailersFilled?: number;
  duplicatesSkipped?: number;
  catalogCount?: number;
}

export interface SyncStatusInfo {
  lastSyncAt?: string | null;
  autoSyncIntervalHours?: number;
  lastSyncStats?: SyncStatsSnapshot | null;
  catalogCount?: number;
}

export interface SettingsModalProps {
  lang: Language | string;
  setLang: (lang: Language) => void;
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
  health: HealthResponse;
  notInterestedCount: number;
  onResetNotInterested: () => void;
  onOpenCloud: () => void;
  onOpenImport: () => void;
  onOpenStremio: () => void;
  onOpenLiveSearch?: () => void;
  syncing?: boolean;
  syncStatus?: SyncStatusInfo | null;
  onSyncNow?: () => void;
  isAdmin?: boolean;
  onStartTour: () => void;
  exportLibrary: () => void;
  importLibrary: (e: ChangeEvent<HTMLInputElement>) => void | Promise<void>;
  importError: string;
  importInfo: string;
  onClearLibrary: () => void;
  onClose: () => void;
}

const ACCENT_PRESETS = [
  { id: "violet", label: "Violet", color: "#7c5cff" },
  { id: "emerald", label: "Emerald", color: "#10b981" },
  { id: "sky", label: "Ocean", color: "#0ea5e9" },
  { id: "rose", label: "Rose", color: "#f43f5e" },
  { id: "amber", label: "Gold", color: "#f59e0b" },
  { id: "cyan", label: "Cyan", color: "#06b6d4" }
];

const MINUTE_FIELDS: Array<{ key: "movieMins" | "tvMins" | "animeMins" | "mangaMins"; ar: string; en: string; fallback: number }> = [
  { key: "movieMins", ar: "متوسط مدة الفيلم", en: "Avg Movie (min)", fallback: 118 },
  { key: "tvMins", ar: "متوسط حلقة المسلسل", en: "Avg TV Episode (min)", fallback: 45 },
  { key: "animeMins", ar: "متوسط حلقة الأنمي", en: "Avg Anime Episode (min)", fallback: 24 },
  { key: "mangaMins", ar: "متوسط فصل المانجا/الكوميك", en: "Avg Manga Chapter (min)", fallback: 7 }
];

export default function SettingsModal({
  lang,
  setLang,
  prefs,
  onUpdatePrefs,
  health,
  notInterestedCount,
  onResetNotInterested,
  onOpenCloud,
  onOpenImport,
  onOpenStremio,
  onOpenLiveSearch,
  syncing = false,
  syncStatus = null,
  onSyncNow,
  isAdmin = false,
  onStartTour,
  exportLibrary,
  importLibrary,
  importError,
  importInfo,
  onClearLibrary,
  onClose
}: SettingsModalProps) {
  useModalBehavior(true, onClose);
  const isAr = lang === "ar";
  const [tab, setTab] = useState("appearance");
  const [confirmClear, setConfirmClear] = useState(false);

  return (
    <div
      className="modal-backdrop settings-backdrop"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <section className="settings-modal" role="dialog" aria-modal="true" aria-label="Power Settings" style={{ maxWidth: "660px" }}>
        <div className="settings-heading">
          <div>
            <p className="eyebrow"><Settings2 size={13} /> POWER SETTINGS</p>
            <h2>{isAr ? "الإعدادات والتحكم الكامل" : "Settings & Customization"}</h2>
            <p>{isAr ? "خصّص المظهر، معايير الإحصاءات، التوصيات، والبيانات بحرية كاملة." : "Customize appearance, analytics calibration, recommendations, and data."}</p>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close settings"><X size={19} /></button>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "12px", marginBottom: "16px" }}>
          {[
            { id: "appearance", icon: Palette, label: isAr ? "المظهر واللغة" : "Appearance" },
            { id: "preferences", icon: Sliders, label: isAr ? "التخصيص والإحصاءات" : "Preferences" },
            { id: "providers", icon: Activity, label: isAr ? "المنصات والمصادر" : "Providers" },
            { id: "data", icon: ShieldCheck, label: isAr ? "البيانات والخصوصية" : "Data & Backup" }
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              className={`button ${tab === t.id ? "button-primary" : "button-secondary"}`}
              onClick={() => setTab(t.id)}
              style={{ padding: "7px 12px", fontSize: "0.82rem" }}
            >
              <t.icon size={14} />
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {tab === "appearance" && (
          <div style={{ display: "grid", gap: "16px" }}>
            <div className="settings-group" style={{ margin: 0 }}>
              <h3><Globe size={16} /> {isAr ? "اللغة والاتجاه" : "Language & Direction"}</h3>
              <div className="settings-button-row">
                <button type="button" className={`button ${lang === "ar" ? "button-primary" : "button-secondary"}`} onClick={() => setLang("ar")}>العربية (RTL)</button>
                <button type="button" className={`button ${lang === "en" ? "button-primary" : "button-secondary"}`} onClick={() => setLang("en")}>English (LTR)</button>
              </div>
            </div>

            <div className="settings-group" style={{ margin: 0 }}>
              <h3><Palette size={16} /> {isAr ? "اللون الرئيسي للتطبيق" : "Accent Color"}</h3>
              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                {ACCENT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onUpdatePrefs({ accent: preset.color })}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "7px",
                      padding: "8px 12px",
                      borderRadius: "10px",
                      border: prefs.accent === preset.color ? `2px solid ${preset.color}` : "1px solid rgba(255,255,255,0.14)",
                      background: "rgba(255,255,255,0.05)",
                      color: "inherit",
                      cursor: "pointer",
                      fontSize: "0.82rem"
                    }}
                  >
                    <span style={{ width: "14px", height: "14px", borderRadius: "50%", background: preset.color }} />
                    <span>{preset.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="settings-group" style={{ margin: 0 }}>
              <h3><Sliders size={16} /> {isAr ? "كثافة عرض البطاقات" : "Card Density"}</h3>
              <div className="settings-button-row">
                <button
                  type="button"
                  className={`button ${prefs.density !== "compact" ? "button-primary" : "button-secondary"}`}
                  onClick={() => onUpdatePrefs({ density: "comfortable" })}
                >
                  {isAr ? "مريح (افتراضي)" : "Comfortable"}
                </button>
                <button
                  type="button"
                  className={`button ${prefs.density === "compact" ? "button-primary" : "button-secondary"}`}
                  onClick={() => onUpdatePrefs({ density: "compact" })}
                >
                  {isAr ? "مضغوط (أعمال أكثر)" : "Compact"}
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === "preferences" && (
          <div style={{ display: "grid", gap: "16px" }}>
            <div className="settings-group" style={{ margin: 0 }}>
              <h3><Sliders size={16} /> {isAr ? "معايرة حساب ساعات المشاهدة والقراءة (بالدقائق)" : "Watch & Read Time Calibration (minutes)"}</h3>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                {MINUTE_FIELDS.map((field) => (
                  <label key={field.key} style={{ display: "grid", gap: "4px", fontSize: "0.8rem" }}>
                    <span style={{ opacity: 0.8 }}>{isAr ? field.ar : field.en}</span>
                    <input
                      type="number"
                      min={1}
                      max={300}
                      value={prefs[field.key] ?? field.fallback}
                      onChange={(e) => onUpdatePrefs({ [field.key]: Math.max(1, Number(e.target.value) || field.fallback) })}
                      style={{
                        padding: "8px 10px",
                        borderRadius: "8px",
                        border: "1px solid rgba(255,255,255,0.16)",
                        background: "rgba(255,255,255,0.05)",
                        color: "inherit"
                      }}
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="settings-group" style={{ margin: 0 }}>
              <h3><Sliders size={16} /> {isAr ? "عتبة احتساب مشاهدة الحلقة/الفيلم (Stremio)" : "Stremio Watch Completion Threshold"}</h3>
              <p className="settings-body" style={{ marginBottom: "8px" }}>
                {isAr
                  ? "إذا شاهدت أقل من هذه النسبة من الحلقة أو الفيلم فلن تُحتسب كمكتملة ولن تُضاف إلى تقدمك."
                  : "Episodes or movies watched below this percentage are not counted as watched."}
              </p>
              <div className="settings-button-row" style={{ flexWrap: "wrap" }}>
                {[75, 80, 85, 90].map((pct) => {
                  const activePct = Number(prefs.completionThreshold) || 85;
                  return (
                    <button
                      key={pct}
                      type="button"
                      className={`button ${activePct === pct ? "button-primary" : "button-secondary"}`}
                      onClick={() => onUpdatePrefs({ completionThreshold: pct })}
                    >
                      {pct}%{pct === 85 ? (isAr ? " (افتراضي)" : " (Default)") : ""}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="settings-group" style={{ margin: 0 }}>
              <h3><EyeOff size={16} /> {isAr ? "الأعمال المخفية (غير مهتم)" : "Hidden Titles (Not Interested)"}</h3>
              <p className="settings-body">
                {isAr
                  ? `قمت بإخفاء ${notInterestedCount} عمل من التوصيات. يمكنك إعادة إظهارها جميعاً في أي وقت.`
                  : `You have hidden ${notInterestedCount} titles from recommendations.`}
              </p>
              <button
                type="button"
                className="button button-secondary"
                disabled={notInterestedCount === 0}
                onClick={onResetNotInterested}
              >
                <RotateCcw size={14} />
                <span>{isAr ? "إعادة إظهار جميع الأعمال المخفية" : "Reset Not Interested List"}</span>
              </button>
            </div>

            <div className="settings-group" style={{ margin: 0 }}>
              <h3><HelpCircle size={16} /> {isAr ? "الجولة التعريفية" : "Guided Tour"}</h3>
              <button type="button" className="button button-secondary" onClick={() => { onClose(); onStartTour(); }}>
                <HelpCircle size={14} />
                <span>{isAr ? "إعادة تشغيل الجولة التعريفية" : "Replay Guided Tour"}</span>
              </button>
            </div>
          </div>
        )}

        {tab === "providers" && (
          <div className="settings-group" style={{ margin: 0 }}>
            <h3><Activity size={16} /> {isAr ? "المنصات ومصادر البيانات المربوطة" : "Connected Metadata & Reader Providers"}</h3>
            {[
              { code: "DB", name: isAr ? "قاعدة البيانات والذاكرة المؤقتة" : "Database & Cache Layer", desc: isAr ? "تخزين التقييمات والإعلانات والكتالوج المزامن (مع stale-while-revalidate)" : "Persistent cache & synced catalog (with stale-while-revalidate)", active: health.databaseMode === "postgres", badge: health.databaseMode === "postgres" ? (isAr ? "Database: PostgreSQL" : "Database: PostgreSQL") : (isAr ? "Database: Local Fallback" : "Database: Local Fallback") },
              { code: "JK", name: "Jikan (MyAnimeList)", desc: isAr ? "أنمي ومانجا: تقييم MAL، نبذة، وإعلانات (بديل تلقائي: AniList GraphQL)" : "Anime & Manga: MAL score, synopsis & trailers (auto fallback: AniList GraphQL)", active: true, badge: isAr ? "مجاني · نشط" : "Free · Active" },
              { code: "TM", name: "TMDB", desc: isAr ? "أفلام ومسلسلات: نبذة، تقييم وإعلانات يوتيوب" : "Movies & TV: overview, score & YouTube trailers", active: Boolean(health.tmdbConfigured), badge: health.tmdbConfigured ? (isAr ? "متصل" : "Connected") : "TMDB_API_KEY" },
              { code: "OM", name: "OMDb (IMDb)", desc: isAr ? "تقييم IMDb الدقيق وملخص القصة الكامل (اختياري)" : "Exact IMDb rating & full plot (optional)", active: Boolean(health.omdbConfigured), badge: health.omdbConfigured ? (isAr ? "متصل" : "Connected") : "OMDB_API_KEY" },
              { code: "CV", name: "Comic Vine", desc: isAr ? "مقدمات وأوصاف الكوميكس الرسمية (اختياري)" : "Official comics intros & descriptions (optional)", active: Boolean(health.comicVineConfigured), badge: health.comicVineConfigured ? (isAr ? "متصل" : "Connected") : "COMICVINE_API_KEY" },
              { code: "AL", name: "AniList GraphQL", desc: isAr ? "أنمي ومانجا، بث الحلقات، وبديل تلقائي عند تعطل Jikan" : "Anime, Manga, live airing & automatic fallback for Jikan", active: true, badge: isAr ? "نشط · بديل تلقائي" : "Active · Fallback" },
              { code: "MD", name: "MangaDex / WeebCentral / Comix / عاشق المانجا", desc: isAr ? "بحث وروابط قراءة المانجا والمانهوا" : "Manga & Manhwa search + reader links", active: true, badge: isAr ? "نشط" : "Active" },
              { code: "BC", name: "Open Library & BatCave", desc: isAr ? "فهرس الكوميكس وروابط القراءة" : "Comics fallback catalog & reader links", active: true, badge: isAr ? "نشط" : "Active" },
              { code: "IM", name: "IMDb & TVmaze", desc: isAr ? "أفلام ومسلسلات وجداول العرض" : "Movies, TV & Schedules", active: true, badge: isAr ? "نشط" : "Active" }
            ].map((p) => (
              <div className="settings-provider" key={p.name}>
                <div className="provider-logo provider-tvmaze">{p.code}</div>
                <div><b>{p.name}</b><p>{p.desc}</p></div>
                <span className="connection-status" style={!p.active ? { opacity: 0.65 } : undefined}>
                  <span style={!p.active ? { background: "#94a3b8" } : undefined} /> {p.badge}
                </span>
              </div>
            ))}
            <div className="sync-status-card">
              <div className="sync-status-head">
                <b>{isAr ? "المزامنة والتحديث التلقائي للبيانات" : "Automatic Sync & Metadata Refresh"}</b>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                  {onOpenLiveSearch && (
                    <button
                      type="button"
                      className="button button-secondary button-sm"
                      onClick={() => { onClose(); onOpenLiveSearch(); }}
                    >
                      <Search size={13} />
                      <span>{isAr ? "جلب عمل مفقود" : "Live Lookup"}</span>
                    </button>
                  )}
                  {onSyncNow && (
                    <button
                      type="button"
                      className="button button-primary button-sm"
                      disabled={syncing || !isAdmin}
                      title={!isAdmin ? (isAr ? "متاح للمشرفين فقط (ALLOWED_EMAILS)" : "Admin only (ALLOWED_EMAILS)") : undefined}
                      onClick={onSyncNow}
                    >
                      <RefreshCw size={13} className={syncing ? "spin" : ""} />
                      <span>{syncing ? (isAr ? "جارٍ المزامنة…" : "Syncing…") : (isAr ? "مزامنة / تحديث البيانات" : "Sync / Refresh Data")}</span>
                    </button>
                  )}
                </div>
              </div>
              {!isAdmin && (
                <p className="sync-status-meta" style={{ margin: 0, opacity: 0.85 }}>
                  {isAr
                    ? "مزامنة الكتالوج العام متاحة للمشرفين فقط (ALLOWED_EMAILS). يمكنك البحث وإضافة الأعمال لمكتبتك الشخصية بشكل طبيعي."
                    : "Global catalog sync is restricted to admins (ALLOWED_EMAILS). You can still search and add titles to your personal library."}
                </p>
              )}
              <p className="sync-status-meta" style={{ margin: 0 }}>
                {syncStatus?.lastSyncAt
                  ? `${isAr ? "آخر مزامنة:" : "Last synced:"} ${new Date(syncStatus.lastSyncAt).toLocaleString(isAr ? "ar" : "en")}`
                  : (isAr ? "لم تتم مزامنة الكتالوج التلقائي بعد." : "Auto-catalog has not been synced yet.")}
                {(syncStatus?.autoSyncIntervalHours || 0) > 0
                  ? ` · ${isAr ? `تلقائي كل ${syncStatus?.autoSyncIntervalHours} ساعة` : `Auto every ${syncStatus?.autoSyncIntervalHours}h`}`
                  : ""}
              </p>
              {syncStatus?.lastSyncStats && (
                <div className="sync-stats-row">
                  <span className="sync-stat-pill">+{syncStatus.lastSyncStats.discoveredAdded || 0} {isAr ? "جديد" : "new"}</span>
                  <span className="sync-stat-pill">{syncStatus.lastSyncStats.ratingsUpdated || 0} {isAr ? "تقييم محدّث" : "ratings"}</span>
                  <span className="sync-stat-pill">{syncStatus.lastSyncStats.trailersFilled || 0} {isAr ? "إعلان مضاف" : "trailers"}</span>
                  <span className="sync-stat-pill">{syncStatus.lastSyncStats.duplicatesSkipped || 0} {isAr ? "مكرر تم تخطيه" : "dupes skipped"}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "data" && (
          <div style={{ display: "grid", gap: "14px" }}>
            <div className="settings-group" style={{ margin: 0 }}>
              <h3><ShieldCheck size={16} /> {isAr ? "النسخ الاحتياطي والربط" : "Backup & Integrations"}</h3>
              <div className="settings-button-row" style={{ flexWrap: "wrap" }}>
                <button className="button button-secondary" type="button" onClick={() => { onClose(); onOpenCloud(); }}><Cloud size={15} /> {isAr ? "الحفظ السحابي" : "Cloud Save"}</button>
                <button className="button button-secondary" type="button" onClick={() => { onClose(); onOpenImport(); }}><Upload size={15} /> {isAr ? "استيراد المنصات" : "Platform Import"}</button>
                <button className="button button-secondary" type="button" onClick={() => { onClose(); onOpenStremio(); }}><Tv size={15} /> Stremio</button>
                <button className="button button-secondary" type="button" onClick={exportLibrary}><Download size={15} /> {isAr ? "تصدير JSON" : "Export JSON"}</button>
                <label className="button button-secondary import-button"><Upload size={15} /> {isAr ? "استيراد JSON" : "Import JSON"}<input type="file" accept=".json,application/json" onChange={importLibrary} /></label>
              </div>
              {importError && <p className="inline-error">{importError}</p>}
              {importInfo && <p className="inline-success"><Check size={14} /> {importInfo}</p>}
            </div>

            <div className="settings-group" style={{ margin: 0 }}>
              {confirmClear ? (
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontSize: "0.82rem", color: "#fca5a5" }}>{isAr ? "هل أنت متأكد من مسح كامل المكتبة؟" : "Erase all saved items?"}</span>
                  <button className="button button-quiet danger-text" type="button" onClick={() => { onClearLibrary(); setConfirmClear(false); }}>{isAr ? "نعم، امسح" : "Yes, clear"}</button>
                  <button className="button button-quiet" type="button" onClick={() => setConfirmClear(false)}>{isAr ? "إلغاء" : "Cancel"}</button>
                </div>
              ) : (
                <button className="clear-data-button" type="button" onClick={() => setConfirmClear(true)}>
                  <Trash2 size={14} /> {isAr ? "مسح مكتبتي بالكامل" : "Clear my library"}
                </button>
              )}
            </div>
          </div>
        )}

        <div className="settings-bottom">
          <span>Media Ledger v3.0 · All-in-One Edition</span>
          <a href="https://github.com/homz7120/Media-Ledger" target="_blank" rel="noreferrer">
            GitHub <ArrowUpRight size={13} />
          </a>
        </div>
      </section>
    </div>
  );
}
