import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type MouseEvent } from "react";
import {
  Activity, ArrowUp, BarChart3, BookmarkPlus, BookMarked, BookOpen, Bot, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight,
  Clapperboard, Clock3, Cloud, Compass, Download, Eye, EyeOff, Film, Flame, Github, Globe, HelpCircle,
  History, Home, Info, Layers3, ListVideo, LoaderCircle, Menu, MoreVertical,
  Play, Plus, PlusCircle, RefreshCw, Search, Settings2, Sparkles, Star, ThumbsDown, ThumbsUp, Tv, X, CheckCheck, Youtube,
  CirclePlay, ExternalLink, ArrowUpRight, RotateCcw, Trash2, Upload,
  Telescope, CalendarClock, ShieldCheck, Bookmark, MonitorPlay, WandSparkles, Wrench, type LucideIcon
} from "lucide-react";
import "./styles.css";
import { useModalBehavior } from "./useModalBehavior.ts";
import AIAssistantModal from "./AIAssistantModal.tsx";
import AIChatDrawer from "./AIChatDrawer.tsx";
import CloudSaveModal from "./CloudSaveModal.tsx";
import StremioCanvasModal from "./StremioCanvasModal.tsx";
import LibraryAuditModal from "./LibraryAuditModal.tsx";
import PublicAuthGate, { type CloudAuthController } from "./PublicAuthGate.tsx";
import PlatformImportModal from "./PlatformImportModal.tsx";
import UnifiedSearchModal from "./UnifiedSearchModal.tsx";
import OnboardingTour from "./OnboardingTour.tsx";
import AnalyticsView from "./AnalyticsView.tsx";
import YouTubeView from "./YouTubeView.tsx";
import ReadingView from "./ReadingView.tsx";
import MediaNewsView from "./MediaNewsView.tsx";
import { applyLibraryFixes, auditLibrary, type LibraryAuditIssue } from "./libraryAudit.ts";
import { publicationLabel } from "./readingSources.ts";
import { getRatingBadge, getSecondaryRatingBadges, splitSynopsisAndSpoilers } from "./mediaDetails.ts";
import {
  dedupeByExternalIds,
  findCrossSourceDuplicate,
  findDuplicateEntry,
  getExternalIdKeys,
  mergeMediaRecord,
  withExternalIds
} from "./externalIds.ts";
import {
  enforceSeasonAwareStatus,
  evaluateSeasonCompletion,
  normalizeCompletedSeasonNumbers
} from "./seasonAwareness.ts";
import { toStagingCandidates } from "./crunchyrollImport.ts";
import SettingsModal, { type SyncStatusInfo } from "./SettingsModal.tsx";
import {
  buildMediaStremioDiff,
  clearLastStremioBatch,
  commitStremioImportBatch,
  computeStremioDiffFingerprint,
  fetchStremioWatched,
  loadLastStremioBatch,
  loadStremioIgnored,
  saveLastStremioBatch,
  STREMIO_AUTH_KEY_STORAGE,
  STREMIO_SEEN_FP_STORAGE,
  undoStremioImportBatch
} from "./stremioSync.ts";
import { t } from "./i18n.ts";
import { useCloudLedger } from "./cloudLedger.ts";
import { EXTENDED_CATALOG, getRecommendations, searchMediaItems } from "./recommendationsAndSearch.ts";
import { buildUserTasteProfile, rankSearchResultsForUser, rankWorthYourWatchlist } from "./tasteProfile.ts";
import type {
  AIAction,
  AuthUser,
  CatalogMediaItem,
  HealthResponse,
  ImportBatch,
  ImportMode,
  Language,
  MediaEntry,
  StagedNewItem,
  StagedUpdateItem,
  StremioDiffResult,
  UserPreferences
} from "./types.ts";

interface ProviderInfo {
  id: string;
  available: boolean;
  count: number;
  message?: string;
}

interface ClientMetadataCacheEntry {
  item: Partial<MediaEntry>;
  providersUsed: string[];
}

interface EpisodeRow {
  id: string | number;
  season: number;
  number: number;
  absoluteNumber?: number;
  name: string;
  date?: string | null;
  runtime?: number | null;
}

interface ScheduleItem extends CatalogMediaItem {
  episodeTitle?: string;
  airingAt?: number;
  time?: string;
}

interface ApiListResponse<T> {
  items?: T[];
  providers?: ProviderInfo[];
  tmdbConfigured?: boolean;
  omdbConfigured?: boolean;
  comicVineConfigured?: boolean;
  error?: string;
}

const DEMO_ITEMS: CatalogMediaItem[] = EXTENDED_CATALOG;
const clientMetadataCache = new Map<string, ClientMetadataCacheEntry>();

const safeJson = <T,>(value: string | null | undefined, fallback: T): T => {
  if (!value) return fallback;
  try { return (JSON.parse(value) as T) ?? fallback; } catch { return fallback; }
};
const mergeMedia = <T extends MediaEntry>(items: T[]): T[] =>
  dedupeByExternalIds((items || []).filter((item) => item?.id && item?.title));

const dateLabel = (
  value: string | null | undefined,
  options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }
): string => {
  if (!value) return "Date TBA";
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? "Date TBA" : date.toLocaleDateString(undefined, options);
};

async function api<T = Record<string, unknown>>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: { Accept: "application/json", ...(options.headers || {}) }
  });
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
  return payload;
}

interface PosterProps {
  item: MediaEntry | null | undefined;
  className?: string;
  onClick?: () => void;
  compact?: boolean;
  lang?: Language | string;
}

const Poster = React.memo(function Poster({ item, className = "", onClick, compact = false, lang = "en" }: PosterProps) {
  const [failed, setFailed] = useState(false);
  const title = item?.title || "Unknown title";
  const first = title.slice(0, 1).toUpperCase();
  const isAr = lang === "ar";
  const catText =
    item?.mediaType === "movie"
      ? t(lang, "formatFilm")
      : item?.mediaType === "anime"
        ? t(lang, "formatAnime")
        : item?.mediaType === "manga"
          ? (isAr ? "مانجا" : "Manga")
          : item?.mediaType === "comic"
            ? (isAr ? "كوميكس" : "Comic")
            : t(lang, "formatSeries");
  const badge = getRatingBadge(item);
  return (
    <button className={`poster ${compact ? "poster-compact" : ""} ${className}`} onClick={onClick} aria-label={`Open ${title}`} type="button">
      {!failed && item?.poster ? <img src={item.poster} alt="" width={200} height={272} loading="lazy" decoding="async" onError={() => setFailed(true)} /> : (
        <span className={`poster-fallback poster-${item?.mediaType || "tv"}`}>
          <Clapperboard size={30} strokeWidth={1.1} />
          <b>{first}</b>
          <small>{catText}</small>
        </span>
      )}
      <span className="poster-shade" />
      {badge && (
        <span className={`poster-rating ${badge.source ? `poster-rating-${badge.source.toLowerCase()}` : ""}`}>
          <Star size={11} fill="currentColor" />
          {badge.source && <b className="poster-rating-src">{badge.source}</b>}
          <span>{badge.scoreText}</span>
        </span>
      )}
    </button>
  );
});

interface MediaCardProps {
  item: CatalogMediaItem;
  libraryEntry?: MediaEntry;
  onOpen: (item: MediaEntry) => void;
  onToggleSave: (item: MediaEntry) => void;
  onQuickProgress?: (item: MediaEntry, entry: MediaEntry, delta?: number) => void;
  onInterested?: (item: MediaEntry) => void;
  onNotInterested?: (item: MediaEntry) => void;
  featured?: boolean;
  lang?: Language | string;
  recommendation?: boolean;
}

const MediaCard = React.memo(function MediaCard({
  item,
  libraryEntry,
  onOpen,
  onToggleSave,
  onQuickProgress,
  onInterested,
  onNotInterested,
  featured = false,
  lang = "en",
  recommendation = false
}: MediaCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const status = libraryEntry?.watchStatus;
  const isAr = lang === "ar";
  const resolvedLang: Language = isAr ? "ar" : "en";
  const seasonInfo = libraryEntry ? evaluateSeasonCompletion({ ...item, ...libraryEntry }, resolvedLang) : null;
  const statusText = seasonInfo?.isPartiallyCompleted
    ? (isAr ? `مكتمل حتى م${seasonInfo.completedSeasons} · م${seasonInfo.nextAvailableSeason} متاح` : `S1–S${seasonInfo.completedSeasons} • S${seasonInfo.nextAvailableSeason} Avail`)
    : status === "watching"
      ? t(lang, "statusWatching")
      : status === "completed"
        ? t(lang, "statusCompleted")
        : status === "dropped"
          ? t(lang, "statusDropped")
          : t(lang, "statusPlanned");
  const catText =
    item?.mediaType === "movie"
      ? t(lang, "formatFilm")
      : item?.mediaType === "anime"
        ? t(lang, "formatAnime")
        : item?.mediaType === "manga"
          ? (isAr ? "مانجا" : "Manga")
          : item?.mediaType === "comic"
            ? (isAr ? "كوميكس" : "Comic")
            : t(lang, "formatSeries");

  const handleContextMenu = (e: MouseEvent<HTMLElement>) => {
    if (!onInterested && !onNotInterested) return;
    e.preventDefault();
    setMenuOpen((v) => !v);
  };

  return (
    <article
      className={`media-card ${featured ? "media-card-featured" : ""} ${recommendation ? "media-card-rec" : ""}`}
      onContextMenu={handleContextMenu}
      onMouseLeave={() => { if (menuOpen) setMenuOpen(false); }}
      style={{ position: "relative" }}
    >
      <div className="media-card-art">
        <Poster item={item} onClick={() => onOpen(item)} lang={lang} />
        {recommendation && item.matchPercent && (
          <span className="rec-match-badge">
            <Sparkles size={10} /> {item.matchPercent}% {t(lang, "recMatch")}
          </span>
        )}
        <button className={`save-button ${libraryEntry ? "is-saved" : ""}`} type="button" title={libraryEntry ? "Remove from library" : "Add to library"} aria-label={libraryEntry ? `Remove ${item.title} from library` : `Add ${item.title} to library`} onClick={() => onToggleSave(item)}>
          {libraryEntry ? <Check size={16} /> : <Plus size={17} />}
        </button>
        {(onInterested || onNotInterested) && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setMenuOpen((v) => !v); }}
            aria-label={isAr ? "خيارات العمل" : "Card options"}
            title={isAr ? "مهتم / غير مهتم (أو كليك يمين)" : "Interested / Not Interested"}
            style={{
              position: "absolute",
              top: "44px",
              insetInlineEnd: "8px",
              width: "28px",
              height: "28px",
              borderRadius: "8px",
              border: "1px solid rgba(255,255,255,0.22)",
              background: "rgba(10,12,20,0.78)",
              color: "#fff",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              zIndex: 5
            }}
          >
            <MoreVertical size={14} />
          </button>
        )}
        {menuOpen && (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "absolute",
              top: "76px",
              insetInlineEnd: "8px",
              zIndex: 25,
              minWidth: "152px",
              padding: "6px",
              borderRadius: "12px",
              background: "#121625",
              border: "1px solid rgba(255,255,255,0.16)",
              boxShadow: "0 12px 32px rgba(0,0,0,0.65)",
              display: "grid",
              gap: "4px"
            }}
          >
            {onInterested && (
              <button
                type="button"
                onClick={() => { onInterested(item); setMenuOpen(false); }}
                style={{
                  display: "flex", alignItems: "center", gap: "8px", width: "100%",
                  padding: "7px 10px", borderRadius: "8px", border: "none",
                  background: "rgba(52,211,153,0.12)", color: "#6ee7b7",
                  fontSize: "0.78rem", fontWeight: 600, cursor: "pointer", textAlign: "start"
                }}
              >
                <ThumbsUp size={13} />
                <span>{isAr ? "مهتم (أضف للمكتبة)" : "Interested"}</span>
              </button>
            )}
            {onNotInterested && (
              <button
                type="button"
                onClick={() => { onNotInterested(item); setMenuOpen(false); }}
                style={{
                  display: "flex", alignItems: "center", gap: "8px", width: "100%",
                  padding: "7px 10px", borderRadius: "8px", border: "none",
                  background: "rgba(239,68,68,0.12)", color: "#fca5a5",
                  fontSize: "0.78rem", fontWeight: 600, cursor: "pointer", textAlign: "start"
                }}
              >
                <ThumbsDown size={13} />
                <span>{isAr ? "غير مهتم (إخفاء)" : "Not Interested"}</span>
              </button>
            )}
          </div>
        )}
        {status && <span className="card-status">{statusText}</span>}
      </div>
      <button type="button" className="media-card-title" onClick={() => onOpen(item)} title={item.title}>{item.title}</button>
      <div className="media-card-meta"><span>{item.year || "—"}</span><span className="meta-dot" /> <span>{catText}</span></div>
      {seasonInfo?.isPartiallyCompleted && (
        <p className="rec-reason-caption" style={{ color: "#7dd3fc", fontWeight: 600 }} title={seasonInfo.badgeText}>
          {seasonInfo.badgeText}
        </p>
      )}
      {recommendation && item.reason && (
        <p className="rec-reason-caption" title={item.reason}>{item.reason}</p>
      )}
      {libraryEntry?.watchStatus === "watching" && Number(item.episodes || libraryEntry.totalEpisodes) > 0 && (
        <div className="card-progress"><span style={{ width: `${Math.min(100, (libraryEntry.currentEpisode || 0) / Number(item.episodes || libraryEntry.totalEpisodes) * 100)}%` }} /></div>
      )}
      {libraryEntry?.watchStatus === "watching" && onQuickProgress && libraryEntry.mediaType !== "movie" && (
        <div className="card-quick-row">
          <span>
            {isAr
              ? `ح ${libraryEntry.currentEpisode || 0}${Number(item.episodes || libraryEntry.totalEpisodes) > 0 ? ` / ${Number(item.episodes || libraryEntry.totalEpisodes)}` : ""}`
              : `Ep ${libraryEntry.currentEpisode || 0}${Number(item.episodes || libraryEntry.totalEpisodes) > 0 ? ` / ${Number(item.episodes || libraryEntry.totalEpisodes)}` : ""}`}
          </span>
          <div className="card-quick-ep-actions">
            {Number(libraryEntry.currentEpisode || 0) > 0 && (
              <button
                type="button"
                className="card-quick-ep-btn card-quick-ep-undo"
                aria-label={isAr ? `إنقاص حلقة ${item.title}` : `Decrement episode for ${item.title}`}
                title={isAr ? "تراجع عن حلقة (-1)" : "Undo episode (-1)"}
                onClick={(e) => { e.stopPropagation(); onQuickProgress(item, libraryEntry, -1); }}
              >
                -1
              </button>
            )}
            <button
              type="button"
              className="card-quick-ep-btn"
              aria-label={isAr ? `زيادة حلقة ${item.title}` : `Increment episode for ${item.title}`}
              title={isAr ? "تسجيل الحلقة التالية" : "Log next episode"}
              onClick={(e) => { e.stopPropagation(); onQuickProgress(item, libraryEntry, 1); }}
            >
              +1
            </button>
          </div>
        </div>
      )}
    </article>
  );
});

interface SectionTitleProps {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  action?: string;
  onAction?: () => void;
}

function SectionTitle({ eyebrow, title, subtitle, action, onAction }: SectionTitleProps) {
  return <div className="section-title-row"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h2>{title}</h2>{subtitle && <p className="section-subtitle">{subtitle}</p>}</div>{action && <button className="text-action" type="button" onClick={onAction}>{action}<ArrowUpRight size={15} /></button>}</div>;
}

interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  text: string;
  action?: string;
  onAction?: () => void;
}

function EmptyState({ icon: Icon = Telescope, title, text, action, onAction }: EmptyStateProps) {
  return <div className="empty-state"><span className="empty-icon"><Icon size={23} /></span><h3>{title}</h3><p>{text}</p>{action && <button className="button button-primary" type="button" onClick={onAction}>{action}</button>}</div>;
}

interface DetailModalProps {
  item: MediaEntry;
  entry?: MediaEntry;
  onClose: () => void;
  onSave: (item: MediaEntry, values: Partial<MediaEntry>) => void;
  onRemove: (item: MediaEntry) => void;
  onProgress?: (item: MediaEntry, progress: number) => void;
  lang?: Language | string;
}

function DetailModal({ item, entry, onClose, onSave, onRemove, onProgress, lang = "en" }: DetailModalProps) {
  useModalBehavior(true, onClose);
  const [details, setDetails] = useState<MediaEntry>(item);
  const [episodes, setEpisodes] = useState<EpisodeRow[]>([]);
  const [episodesLoading, setEpisodesLoading] = useState(false);
  const [episodesError, setEpisodesError] = useState("");
  const [showEpisodes, setShowEpisodes] = useState(false);
  const [note, setNote] = useState(entry?.notes || "");
  const [season, setSeason] = useState(Number(entry?.currentSeason || 1) || 1);
  const [currentEpisode, setCurrentEpisode] = useState<number | string>(entry?.currentEpisode || 0);
  const [watchStatus, setWatchStatus] = useState<string>(entry?.watchStatus || "planned");
  const [mediaTypeOverride, setMediaTypeOverride] = useState<string>(entry?.mediaType || item.mediaType || "tv");
  const [typeCorrected, setTypeCorrected] = useState<boolean>(Boolean(entry?.userCorrectedType));
  const [completedSeasonNumbers, setCompletedSeasonNumbers] = useState<number[]>(() =>
    normalizeCompletedSeasonNumbers({ ...item, ...(entry || {}) })
  );
  const [remainingSeasonsStatus, setRemainingSeasonsStatus] = useState<"planned" | "watching">(
    entry?.remainingSeasonsStatus === "planned" ? "planned" : "watching"
  );
  const [userScore, setUserScore] = useState(entry?.userScore || 0);
  const [saving, setSaving] = useState(false);
  const isReading = ["manga", "comic"].includes(item.mediaType || "");
  const isAr = lang === "ar";
  const resolvedLang: Language = isAr ? "ar" : "en";
  const [plannedNextRelease, setPlannedNextRelease] = useState(entry?.plannedNextRelease || "");
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState("");
  const [retryTick, setRetryTick] = useState(0);
  const [spoilersOpen, setSpoilersOpen] = useState(false);
  const [summaryLoading, setSummaryLoading] = useState("");
  const [summaryError, setSummaryError] = useState("");
  const [generatedSummary, setGeneratedSummary] = useState({ intro: "", plot: "" });
  const [providersUsed, setProvidersUsed] = useState<string[]>([]);

  const statuses = [
    { id: "watching", label: t(lang, "statusWatching") },
    { id: "planned", label: t(lang, "statusPlanned") },
    { id: "completed", label: t(lang, "statusCompleted") },
    { id: "dropped", label: t(lang, "statusDropped") }
  ];

  useEffect(() => {
    setDetails(item);
    setEpisodes([]);
    setShowEpisodes(false);
    setEpisodesError("");
    setSpoilersOpen(false);
    setMetaError("");
    setSummaryError("");
    setGeneratedSummary({ intro: "", plot: "" });
    setProvidersUsed([]);

    const cacheKey = `${item?.id || item?.title || ""}::${lang}`;
    if (retryTick === 0 && clientMetadataCache.has(cacheKey)) {
      const cached = clientMetadataCache.get(cacheKey);
      if (cached?.item) {
        setDetails((old) => ({ ...old, ...cached.item, id: old.id, mediaType: old.mediaType }));
        setProvidersUsed(cached.providersUsed || []);
      }
      setMetaLoading(false);
      return;
    }

    const controller = new AbortController();
    setMetaLoading(true);
    const params = new URLSearchParams({
      id: String(item?.id || ""),
      mediaType: String(item?.mediaType || "tv"),
      title: String(item?.title || ""),
      originalTitle: String(item?.originalTitle || ""),
      year: String(item?.year || ""),
      provider: String(item?.provider || ""),
      sourceId: String(item?.sourceId || ""),
      mal_id: String(item?.mal_id || ""),
      anilist_id: String(item?.anilist_id || ""),
      tmdb_id: String(item?.tmdb_id || ""),
      imdb_id: String(item?.imdb_id || item?.imdbId || ""),
      comicvine_id: String(item?.comicvine_id || ""),
      lang: String(lang)
    });
    fetch(`/api/metadata?${params}`, {
      headers: { Accept: "application/json" },
      signal: controller.signal
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as { item?: Partial<MediaEntry>; providersUsed?: string[]; error?: string };
        if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
        return data;
      })
      .then((result) => {
        if (controller.signal.aborted) return;
        const incoming: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(result?.item || {})) {
          if (v === undefined) continue;
          if (k === "rating" || k === "ratingSource" || k === "trailer" || k === "malScore" || k === "imdbRating" || k === "tmdbRating") {
            incoming[k] = v;
          } else if (v !== null && v !== "") {
            if (Array.isArray(v) && v.length === 0) continue;
            incoming[k] = v;
          }
        }
        const typedIncoming = incoming as Partial<MediaEntry>;
        clientMetadataCache.set(cacheKey, { item: typedIncoming, providersUsed: result?.providersUsed || [] });
        setDetails((old) => ({ ...old, ...typedIncoming, id: old.id, mediaType: old.mediaType }));
        setProvidersUsed(result?.providersUsed || []);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setMetaError((err instanceof Error ? err.message : "") || (isAr ? "تعذر جلب البيانات الرسمية." : "Could not load official metadata."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setMetaLoading(false);
      });

    return () => controller.abort();
  }, [item?.id, lang, retryTick]);

  const requestGeneratedSummary = async (mode: "intro" | "plot" = "intro") => {
    setSummaryLoading(mode);
    setSummaryError("");
    try {
      const res = await fetch("/api/metadata/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          title: details.title,
          mediaType: details.mediaType,
          year: details.year,
          genres: details.genres,
          network: details.network,
          authors: details.authors,
          episodes: details.episodes || entry?.totalEpisodes || 0,
          mode,
          lang
        })
      });
      const data = (await res.json().catch(() => ({}))) as { summary?: string; error?: string };
      if (!res.ok || !data?.summary) throw new Error(data?.error || (isAr ? "تعذر توليد الملخص." : "Could not generate summary."));
      setGeneratedSummary((prev) => ({ ...prev, [mode]: data.summary || "" }));
    } catch (err: unknown) {
      setSummaryError((err instanceof Error ? err.message : "") || (isAr ? "تعذر توليد الملخص." : "Could not generate summary."));
    } finally {
      setSummaryLoading("");
    }
  };

  const canTrackEpisodes = ["tvmaze", "tmdb"].includes(details.provider || "") && details.mediaType === "tv";
  const loadEpisodes = async () => {
    if (!canTrackEpisodes) {
      setEpisodesError("Episode guide is available for series indexed by TVmaze or TMDB. You can still track episode progress manually.");
      setShowEpisodes(true);
      return;
    }
    setShowEpisodes(true);
    setEpisodesLoading(true);
    setEpisodesError("");
    try {
      const result = await api<ApiListResponse<EpisodeRow>>(details.provider === "tmdb"
        ? `/api/episodes/tmdb/${details.sourceId}?season=${season}`
        : `/api/episodes/tvmaze/${details.sourceId}`);
      setEpisodes(result.items || []);
    } catch (error: unknown) {
      setEpisodesError(error instanceof Error ? error.message : String(error));
      setEpisodes([]);
    } finally { setEpisodesLoading(false); }
  };

  const effectiveMediaType = mediaTypeOverride || details.mediaType || "tv";
  const isEpisodic = ["tv", "series", "anime"].includes(effectiveMediaType);
  const totalReleasedSeasons = isEpisodic
    ? Math.max(0, Number(details?.totalReleasedSeasons || details?.seasons || entry?.totalReleasedSeasons || entry?.seasons || 0) || 0)
    : 0;
  const detailSeasonEval = evaluateSeasonCompletion(
    {
      ...details,
      mediaType: effectiveMediaType,
      watchStatus,
      totalReleasedSeasons,
      completedSeasonNumbers,
      remainingSeasonsStatus
    },
    resolvedLang
  );
  const toggleSeasonDone = (sNum: number) => {
    setCompletedSeasonNumbers((prev) => {
      const next = prev.includes(sNum)
        ? prev.filter((x) => x !== sNum)
        : [...prev, sNum].sort((a, b) => a - b);
      if (totalReleasedSeasons > 0 && next.length >= totalReleasedSeasons) {
        setWatchStatus("completed");
      } else if (next.length > 0 && watchStatus === "completed") {
        setWatchStatus(remainingSeasonsStatus);
      }
      return next;
    });
  };

  const saveEntry = () => {
    setSaving(true);
    const payload = enforceSeasonAwareStatus({
      mediaType: effectiveMediaType,
      category: effectiveMediaType,
      ...(typeCorrected ? { userCorrectedType: true } : {}),
      watchStatus,
      currentSeason: isEpisodic ? Math.max(1, Number(season) || 1) : 0,
      currentEpisode: Math.max(0, Number(currentEpisode) || 0),
      userScore,
      notes: note,
      plannedNextRelease,
      ...(isEpisodic
        ? {
            completedSeasonNumbers,
            completedSeasons: completedSeasonNumbers.length,
            ...(totalReleasedSeasons > 0 ? { totalReleasedSeasons, seasons: totalReleasedSeasons } : {}),
            remainingSeasonsStatus
          }
        : {}),
      ...(isReading ? { status: details.status || "unknown" } : {}),
      totalEpisodes: details.episodes || entry?.totalEpisodes || 0
    });
    onSave({ ...details, mediaType: effectiveMediaType, category: effectiveMediaType }, payload);
    setTimeout(() => setSaving(false), 250);
  };

  const catText = isReading ? (details.mediaType === "manga" ? (isAr ? "مانجا" : "Manga") : (isAr ? "كوميكس" : "Comics")) : details?.mediaType === "movie" ? t(lang, "formatFilm") : details?.mediaType === "anime" ? t(lang, "formatAnime") : t(lang, "formatSeries");
  const primaryBadge = getRatingBadge(details);
  const secondaryBadges = getSecondaryRatingBadges(details);
  const synopsis = splitSynopsisAndSpoilers(
    { ...details, generatedIntro: generatedSummary.intro, generatedPlot: generatedSummary.plot },
    resolvedLang
  );
  const hasTrailer = Boolean(details?.trailer && (details.trailer.embedUrl || details.trailer.watchUrl));
  const PROVIDER_CREDITS: Record<string, string> = {
    jikan: "Jikan / MyAnimeList",
    "jikan-manga": "Jikan / MyAnimeList",
    tmdb: "TMDB",
    omdb: "OMDb / IMDb",
    tvmaze: "TVmaze",
    comicvine: "Comic Vine",
    openlibrary: "Open Library"
  };
  const sourceCreditLabel = providersUsed.length
    ? providersUsed.map((p) => PROVIDER_CREDITS[p] || p).join(" · ")
    : details.provider === "jikan" || details.provider === "jikan-manga"
      ? "Jikan / MyAnimeList"
      : details.provider === "tvmaze"
        ? "TVmaze"
        : details.provider === "tmdb"
          ? "TMDB"
          : details.provider === "comicvine"
            ? "Comic Vine"
            : "";

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="detail-modal" role="dialog" aria-modal="true" aria-label={details.title}>
        <button type="button" className="icon-button modal-close" aria-label="Close details" onClick={onClose}><X size={19} /></button>
        <div className="detail-backdrop" style={{ backgroundImage: details.backdrop ? `linear-gradient(90deg, #11131af2, #11131a9c), url("${details.backdrop}")` : undefined }}>
          <div className="detail-heading">
            <div className="detail-poster"><Poster item={details} lang={lang} /></div>
            <div className="detail-copy">
              <span className="pill pill-purple">{catText}</span>
              <h2>{details.title}</h2>
              {details.originalTitle && details.originalTitle !== details.title && <p className="original-title">{details.originalTitle}</p>}
              <div className="detail-meta">
                <span>{details.year || (isAr ? "سنة غير معروفة" : "Year unknown")}</span>
                {primaryBadge && (
                  <span className={`detail-rating-badge ${primaryBadge.source ? `badge-${primaryBadge.source.toLowerCase()}` : ""}`}>
                    <Star size={13} fill="currentColor" />
                    {primaryBadge.source && <b>{primaryBadge.source}</b>}
                    <span>{primaryBadge.scoreText}</span>
                  </span>
                )}
                {secondaryBadges.map((b) => (
                  <span key={b.source} className={`detail-rating-badge is-secondary badge-${b.source.toLowerCase()}`}>
                    <b>{b.source}</b>
                    <span>{b.scoreText}</span>
                  </span>
                ))}
                {details.runtime && <span>{typeof details.runtime === "number" ? `${details.runtime} min` : details.runtime}</span>}
                {(details.episodes || 0) > 0 && details.mediaType !== "movie" && (
                  <span>{details.episodes} {isReading ? (isAr ? "فصل/عدد" : "ch/issues") : (isAr ? "حلقة" : "eps")}</span>
                )}
                {metaLoading && (
                  <span className="detail-loading-pill">
                    <LoaderCircle size={12} className="spin" />
                    {isAr ? "جلب البيانات الرسمية…" : "Loading API data…"}
                  </span>
                )}
              </div>
              <div className="genre-list">{(details.genres || []).slice(0, 4).map((genre, idx) => <span key={`${typeof genre === "string" ? genre : genre.name}-${idx}`}>{typeof genre === "string" ? genre : genre.name}</span>)}</div>
              <div className="detail-synopsis-block">
                <p className="detail-overview">
                  {metaLoading && !synopsis.hasOfficialIntro
                    ? (isAr ? "جارٍ جلب النبذة الرسمية من المصدر…" : "Fetching official synopsis from provider…")
                    : synopsis.intro}
                </p>
                {!metaLoading && !synopsis.hasOfficialIntro && !synopsis.isGeneratedIntro && (
                  <button
                    type="button"
                    className="button button-secondary button-sm"
                    disabled={summaryLoading === "intro"}
                    onClick={() => requestGeneratedSummary("intro")}
                  >
                    {summaryLoading === "intro" ? <LoaderCircle size={13} className="spin" /> : <Sparkles size={13} />}
                    <span>{isAr ? "توليد نبذة مختصرة" : "Generate short summary"}</span>
                  </button>
                )}
                {summaryError && <p className="inline-error">{summaryError}</p>}
                {metaError && (
                  <div className="detail-meta-error" role="alert">
                    <span>{metaError}</span>
                    <button type="button" onClick={() => setRetryTick((x) => x + 1)}>
                      <RotateCcw size={12} /> {isAr ? "إعادة المحاولة" : "Retry"}
                    </button>
                  </div>
                )}
              </div>
              {details.url && <a className="external-link" href={details.url} target="_blank" rel="noreferrer">{isAr ? "عرض المصدر" : "View source"} <ExternalLink size={13} /></a>}
            </div>
          </div>
        </div>
        <div className="detail-body">
          <div className="detail-spoilers-section">
            <button
              type="button"
              className="spoilers-toggle-btn"
              aria-expanded={spoilersOpen}
              onClick={() => setSpoilersOpen((v) => !v)}
            >
              <span className="spoilers-toggle-main">
                {spoilersOpen ? <EyeOff size={15} /> : <Eye size={15} />}
                <span>{isAr ? "حرق الأحداث / ملخص القصة (Spoilers)" : "Spoilers / Plot Summary"}</span>
              </span>
              <span className="spoilers-toggle-hint">
                <span>{spoilersOpen ? (isAr ? "إخفاء" : "Hide") : (isAr ? "اضغط للإظهار" : "Click to reveal")}</span>
                <ChevronDown size={15} style={spoilersOpen ? { transform: "rotate(180deg)", transition: "transform .16s" } : { transition: "transform .16s" }} />
              </span>
            </button>
            {spoilersOpen && (
              <div className="spoilers-panel">
                {synopsis.hasExtendedSpoilers ? (
                  synopsis.spoilerPlot.split(/\n{2,}/).filter(Boolean).map((para, i) => (
                    <p key={i}>{para}</p>
                  ))
                ) : (
                  <>
                    {synopsis.hasOfficialIntro && synopsis.fullOverview && <p>{synopsis.fullOverview}</p>}
                    <p className="spoilers-empty-note">
                      {isAr
                        ? "لم يوفّر المصدر تفاصيل حرق إضافية تتجاوز النبذة الرسمية أعلاه."
                        : "The API did not provide extended spoiler plot details beyond the official introduction above."}
                    </p>
                    {!generatedSummary.plot && (
                      <div>
                        <button
                          type="button"
                          className="button button-secondary button-sm"
                          disabled={summaryLoading === "plot"}
                          onClick={() => requestGeneratedSummary("plot")}
                        >
                          {summaryLoading === "plot" ? <LoaderCircle size={13} className="spin" /> : <Sparkles size={13} />}
                          <span>{isAr ? "توليد ملخص للقصة" : "Generate plot overview"}</span>
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {hasTrailer && details.trailer && (
            <div className="detail-trailer-section">
              <div className="detail-trailer-head">
                <p className="eyebrow"><CirclePlay size={14} /> {isAr ? "الإعلان الرسمي (TRAILER)" : "OFFICIAL TRAILER"}</p>
                {details.trailer.watchUrl && (
                  <a className="external-link" href={details.trailer.watchUrl} target="_blank" rel="noreferrer">
                    {isAr ? "فتح على يوتيوب" : "Watch on YouTube"} <ExternalLink size={12} />
                  </a>
                )}
              </div>
              {details.trailer.embedUrl && (
                <div className="trailer-frame-wrap">
                  <iframe
                    src={details.trailer.embedUrl}
                    title={details.trailer.label || `${details.title} Trailer`}
                    loading="lazy"
                    allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                </div>
              )}
            </div>
          )}

          <div className="detail-section-heading"><div><p className="eyebrow">{isAr ? "متتبعك الشخصي" : "YOUR TRACKER"}</p><h3>{isAr ? "حافظ على تقدمك" : "Keep your place"}</h3></div><span className="muted-label">{entry ? (isAr ? "محفوظ في المكتبة" : "Saved in library") : (isAr ? "غير مضاف بعد" : "Not in library yet")}</span></div>
          <div className="tracker-grid">
            <label className="field"><span>{isAr ? "الحالة" : "Status"}</span><select value={watchStatus} onChange={(e) => setWatchStatus(e.target.value)}>{statuses.map((status) => <option value={status.id} key={status.id}>{status.label}</option>)}</select></label>
            <label className="field">
              <span>{isAr ? "النوع" : "Format"}</span>
              <select
                value={effectiveMediaType}
                onChange={(e) => {
                  setMediaTypeOverride(e.target.value);
                  setTypeCorrected(true);
                }}
              >
                <option value="anime">{isAr ? "أنمي" : "Anime"}</option>
                <option value="tv">{isAr ? "مسلسل" : "Series"}</option>
                <option value="movie">{isAr ? "فيلم" : "Movie"}</option>
                <option value="manga">{isAr ? "مانجا" : "Manga"}</option>
                <option value="comic">{isAr ? "كوميكس" : "Comics"}</option>
              </select>
            </label>
            <label className="field"><span>{isReading ? (isAr ? "الفصول المقروءة" : "Chapters read") : (isAr ? "الحلقات المشاهدة" : "Episodes watched")}</span><div className="stepper"><button type="button" aria-label="Decrease episode" onClick={() => setCurrentEpisode((v) => Math.max(0, Number(v) - 1))}><ChevronLeft size={15} /></button><input inputMode="numeric" type="number" min="0" max={details.episodes || 9999} value={currentEpisode} onChange={(e) => setCurrentEpisode(e.target.value)} /><span>{details.episodes ? `/ ${details.episodes}` : (isAr ? "غير محدد" : "total ?")}</span><button type="button" aria-label="Increase episode" onClick={() => setCurrentEpisode((v) => Math.min(details.episodes || 9999, Number(v) + 1))}><ChevronRight size={15} /></button></div></label>
            <label className="field"><span>{isAr ? "تقييمك" : "Your score"}</span><select value={userScore} onChange={(e) => setUserScore(Number(e.target.value))}><option value="0">{isAr ? "بدون تقييم" : "Not rated"}</option>{Array.from({ length: 10 }, (_, i) => <option value={i + 1} key={i + 1}>{i + 1} / 10</option>)}</select></label>
          </div>
          {isEpisodic && watchStatus === "watching" && Number(currentEpisode) <= 1 && (
            <div style={{ marginTop: "8px", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "8px", padding: "8px 10px", borderRadius: "10px", background: "rgba(56,189,248,0.08)", border: "1px solid rgba(56,189,248,0.24)", fontSize: "0.76rem" }}>
              <span>
                {isAr
                  ? "هل هذا العمل مضاف للمكتبة فقط أو لم تكمل الحلقة الأولى؟"
                  : "Was this only added to your library or stopped mid-episode 1?"}
              </span>
              <button
                type="button"
                className="button button-secondary"
                style={{ padding: "4px 10px", fontSize: "0.74rem" }}
                onClick={() => {
                  setWatchStatus("planned");
                  setCurrentEpisode(0);
                }}
              >
                {isAr ? "نقل إلى لاحقاً (0)" : "Move to Plan (0)"}
              </button>
            </div>
          )}
          {isEpisodic && (totalReleasedSeasons > 1 || completedSeasonNumbers.length > 0) && (
            <div style={{ marginTop: "10px", padding: "10px 12px", borderRadius: "12px", background: "rgba(56,189,248,0.08)", border: "1px solid rgba(56,189,248,0.28)", display: "grid", gap: "8px" }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "6px", fontSize: "0.78rem" }}>
                <b style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                  <Layers3 size={14} />
                  {isAr ? "تقدم المواسم (الوعي بالمواسم)" : "Season-Aware Progress"}
                </b>
                <span style={{ opacity: 0.78, fontSize: "0.72rem" }}>
                  {details.seasonSource === "tmdb"
                    ? "Source: TMDB"
                    : details.seasonSource === "anilist"
                      ? "Source: AniList SEQUEL"
                      : (isAr ? `${totalReleasedSeasons} مواسم` : `${totalReleasedSeasons} seasons`)}
                </span>
              </div>
              {detailSeasonEval.isPartiallyCompleted && (
                <div style={{ fontSize: "0.76rem", fontWeight: 700, color: "#7dd3fc" }}>
                  {detailSeasonEval.badgeText}
                </div>
              )}
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
                {Array.from({ length: Math.min(24, Math.max(totalReleasedSeasons, completedSeasonNumbers.length, 1)) }, (_, idx) => {
                  const sNum = idx + 1;
                  const done = completedSeasonNumbers.includes(sNum);
                  return (
                    <button
                      key={sNum}
                      type="button"
                      onClick={() => toggleSeasonDone(sNum)}
                      style={{
                        padding: "4px 10px",
                        borderRadius: "999px",
                        border: done ? "1px solid rgba(52,211,153,0.65)" : "1px solid rgba(255,255,255,0.18)",
                        background: done ? "rgba(16,185,129,0.24)" : "rgba(255,255,255,0.05)",
                        color: done ? "#6ee7b7" : "inherit",
                        fontSize: "0.74rem",
                        fontWeight: done ? 700 : 500,
                        cursor: "pointer"
                      }}
                    >
                      {isAr ? `م${sNum}` : `S${sNum}`}{done ? " ✓" : ""}
                    </button>
                  );
                })}
                {detailSeasonEval.isPartiallyCompleted && (
                  <select
                    aria-label={isAr ? "حالة المواسم المتبقية" : "Remaining seasons status"}
                    value={remainingSeasonsStatus}
                    onChange={(e) => {
                      const val = e.target.value === "planned" ? "planned" : "watching";
                      setRemainingSeasonsStatus(val);
                      if (watchStatus === "completed") setWatchStatus(val);
                    }}
                    style={{ marginInlineStart: "auto", padding: "4px 8px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.18)", background: "rgba(15,23,42,0.85)", color: "inherit", fontSize: "0.74rem" }}
                  >
                    <option value="watching">{isAr ? "المتبقي: قيد المشاهدة" : "Remaining: Watching"}</option>
                    <option value="planned">{isAr ? "المتبقي: لاحقاً" : "Remaining: Plan to Watch"}</option>
                  </select>
                )}
              </div>
            </div>
          )}
          {isReading && <div className="hub-controls"><span className={`publication-badge ${details.status || "unknown"}`}>{publicationLabel(details.status, lang)}</span><label className="field"><span>{isAr ? "موعد القراءة التالي (تحدده أنت)" : "Next reading date (your plan)"}</span><input type="date" value={plannedNextRelease} onChange={(e) => setPlannedNextRelease(e.target.value)} /></label></div>}
          <label className="field notes-field"><span>{isAr ? "ملاحظة شخصية" : "Personal note"} <small>{isAr ? "خاصة بحسابك" : "Private to this browser"}</small></span><textarea rows={2} maxLength={600} placeholder={isAr ? "أين توقفت؟ أي ملاحظة تريد تذكرها..." : "Where did you leave off? Any thoughts to remember…"} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="modal-actions"><button className="button button-primary" type="button" disabled={saving} onClick={saveEntry}><Check size={16} /> {entry ? (isAr ? "حفظ التقدم" : "Save progress") : (isAr ? "أضف لمكتبتي" : "Add to my library")}</button>{entry && <button className="button button-quiet danger-text" type="button" onClick={() => onRemove(details)}><Trash2 size={15} /> {isAr ? "حذف" : "Remove"}</button>}{effectiveMediaType === "tv" && <button className="button button-secondary" type="button" onClick={loadEpisodes}><ListVideo size={16} /> {isAr ? "دليل الحلقات" : "Episode guide"}</button>}</div>
          {showEpisodes && <div className="episodes-panel">
            <div className="episodes-panel-head"><div><p className="eyebrow">EPISODE GUIDE</p><h3>Episodes & air dates</h3></div><button className="icon-button" type="button" onClick={() => setShowEpisodes(false)} aria-label="Hide episode guide"><X size={16} /></button></div>
            {details.provider === "tmdb" && <label className="field season-select"><span>Season</span><select value={season} onChange={(e) => { setSeason(Number(e.target.value)); setEpisodes([]); }}><option value="1">Season 1</option>{Array.from({ length: Math.max(1, Number(details.seasons || 1)) - 1 }, (_, i) => <option key={i + 2} value={i + 2}>Season {i + 2}</option>)}</select><button className="button button-secondary" type="button" onClick={loadEpisodes}>Load season</button></label>}
            {episodesLoading ? <div className="inline-loading"><LoaderCircle size={17} className="spin" /> Loading episode data…</div> : episodesError ? <p className="inline-error">{episodesError}</p> : episodes.length ? <div className="episodes-list">{episodes.map((ep) => { const absNum = Number(ep.absoluteNumber || 0); return <div className="episode-row" key={ep.id}><span className="episode-number">S{String(ep.season).padStart(2, "0")} · E{String(ep.number).padStart(2, "0")}</span><div><b>{ep.name}</b><small>{ep.date ? dateLabel(ep.date) : "Air date TBA"}{ep.runtime ? ` · ${ep.runtime} min` : ""}</small></div><button className={Number(currentEpisode) >= absNum ? "episode-watched" : "episode-mark"} type="button" onClick={() => { setCurrentEpisode((v) => absNum > Number(v) ? absNum : Number(v)); onProgress?.(details, Math.max(Number(currentEpisode), absNum)); }} title="Mark watched">{Number(currentEpisode) >= absNum ? <Check size={15} /> : <Plus size={15} />}</button></div>; })}</div> : <div className="inline-loading">Open the episode guide to fetch the latest provider data.</div>}
          </div>}
          {(sourceCreditLabel || details.network) && <p className="source-credit"><Info size={13} /> {sourceCreditLabel ? `Metadata from ${sourceCreditLabel}` : "Metadata"}{details.network ? ` · ${details.network}` : ""}</p>}
        </div>
      </section>
    </div>
  );
}

function App() {
  const [lang, setLang] = useState<Language>(() => (localStorage.getItem("media-ledger-lang") === "en" ? "en" : "ar"));
  const [activeNav, setActiveNav] = useState("home");
  const [newsInitialType, setNewsInitialType] = useState("all");
  const [category, setCategory] = useState("all");
  const [items, setItems] = useState<CatalogMediaItem[]>([]);
  const [cloudUser, setCloudUser] = useState<AuthUser | null>(null);
  const { library, setLibrary, hydrated: cloudHydrated, status: ledgerStatus, retry: retryLedger } = useCloudLedger(cloudUser);
  const [query, setQuery] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [schedule, setSchedule] = useState<ScheduleItem[]>([]);
  const [scheduleDate, setScheduleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [country, setCountry] = useState("US");
  const [selected, setSelected] = useState<MediaEntry | null>(null);
  const [toast, setToast] = useState("");
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [health, setHealth] = useState<HealthResponse>({ tmdbConfigured: false, providers: {} });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [aiChatOpen, setAiChatOpen] = useState(false);
  const [recFilter, setRecFilter] = useState("all");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [sortBy, setSortBy] = useState("recent");
  const [libraryStatus, setLibraryStatus] = useState("all");
  const [libraryQuery, setLibraryQuery] = useState("");
  const [libraryType, setLibraryType] = useState("all");
  const [showProviders, setShowProviders] = useState(false);
  const [importError, setImportError] = useState("");
  const [importInfo, setImportInfo] = useState("");
  const [cloudOpen, setCloudOpen] = useState(false);
  const [stremioOpen, setStremioOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [lastAuditPrevLibrary, setLastAuditPrevLibrary] = useState<MediaEntry[] | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [unifiedSearchOpen, setUnifiedSearchOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatusInfo | null>(null);
  const [tourOpen, setTourOpen] = useState(false);
  const [stremioDiff, setStremioDiff] = useState<StremioDiffResult | null>(null);
  const [stremioLastBatch, setStremioLastBatch] = useState<ImportBatch | null>(() => loadLastStremioBatch());
  const [stagingSourceLabel, setStagingSourceLabel] = useState("");
  const [authChecked, setAuthChecked] = useState(false);
  const [cloudSupabase, setCloudSupabase] = useState(false);
  const [cloudError, setCloudError] = useState("");
  const globalSearchInputRef = useRef<HTMLInputElement | null>(null);
  const librarySearchInputRef = useRef<HTMLInputElement | null>(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const deferredLibraryQuery = useDeferredValue(libraryQuery);

  const anyModalOpen = Boolean(
    selected ||
    settingsOpen ||
    assistantOpen ||
    aiChatOpen ||
    cloudOpen ||
    importOpen ||
    stremioOpen ||
    auditOpen ||
    unifiedSearchOpen ||
    tourOpen
  );

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || anyModalOpen) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) return;
      const inputEl = activeNav === "library" && librarySearchInputRef.current
        ? librarySearchInputRef.current
        : globalSearchInputRef.current;
      if (!inputEl) return;
      event.preventDefault();
      inputEl.focus();
      inputEl.select();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeNav, anyModalOpen]);

  useEffect(() => {
    const onScroll = () => setShowBackToTop(window.scrollY > 480);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    fetch("/api/auth/config", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : {}))
      .then((d: { supabaseEnabled?: boolean }) => setCloudSupabase(Boolean(d?.supabaseEnabled)))
      .catch(() => {});
    fetch("/api/auth/me", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : { user: null }))
      .then((d: { user?: AuthUser | null }) => setCloudUser(d?.user || null))
      .catch(() => setCloudUser(null))
      .finally(() => setAuthChecked(true));
  }, []);

  useEffect(() => {
    if (cloudUser && cloudHydrated && !localStorage.getItem("media-ledger-tour-done-v1")) {
      setTourOpen(true);
    }
  }, [cloudUser, cloudHydrated]);

  const cloudAuth = useMemo<CloudAuthController>(() => ({
    user: cloudUser,
    supabaseEnabled: cloudSupabase,
    error: cloudError,
    async signInWithEmail(email: string, password: string) {
      setCloudError("");
      try {
        const res = await fetch("/api/auth/email", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password })
        });
        const data = (await res.json().catch(() => ({}))) as { user?: AuthUser | null; error?: string };
        if (!res.ok) {
          setCloudError(data?.error || "تعذر تسجيل الدخول.");
          return false;
        }
        setCloudUser(data.user || null);
        setToast(lang === "ar" ? "تم الاتصال بالحفظ السحابي" : "Connected to Cloud Save");
        return true;
      } catch {
        setCloudError("تعذر الاتصال بالخادم.");
        return false;
      }
    },
    async logout() {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});
      setCloudUser(null);
      setToast(lang === "ar" ? "تم تسجيل الخروج من الحفظ السحابي" : "Signed out of Cloud Save");
    }
  }), [cloudUser, cloudSupabase, cloudError, lang]);

  useEffect(() => {
    if (!cloudUser || !cloudHydrated) return;
    const key = localStorage.getItem(STREMIO_AUTH_KEY_STORAGE);
    if (!key) return;
    let cancelled = false;
    const ignored = loadStremioIgnored();
    const savedThreshold =
      Number(safeJson<UserPreferences>(localStorage.getItem("media-ledger-prefs-v1"), {}).completionThreshold) || 85;
    fetchStremioWatched(key, { library, ignored, completionThreshold: savedThreshold })
      .then(({ items: stremioItems, unchangedCount = 0 }) => {
        if (cancelled) return;
        const computed = buildMediaStremioDiff(stremioItems, library, ignored);
        computed.unchangedCount += unchangedCount;
        setStremioDiff(computed);
        const fp = computeStremioDiffFingerprint(computed);
        const lastSeenFp = localStorage.getItem(STREMIO_SEEN_FP_STORAGE) || "";
        // لا يفتح تلقائياً إلا إذا تغيّر أو تحدّث أحد الأعمال منذ آخر مرة
        if (fp && fp !== lastSeenFp && (computed.updates.length > 0 || computed.newItems.length > 0)) {
          setStremioOpen(true);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [cloudUser, cloudHydrated]);

  const handleApplyStremio = useCallback((
    updates: StagedUpdateItem[],
    newItems: StagedNewItem[],
    options: { mode?: ImportMode } = {}
  ) => {
    const { nextLibrary, batch } = commitStremioImportBatch(library, updates, newItems, {
      mode: options.mode || "triage"
    });
    setLibrary(nextLibrary);
    if (batch.total > 0) {
      saveLastStremioBatch(batch);
      setStremioLastBatch(batch);
    }
    const total = batch.total || ((updates?.length || 0) + (newItems?.length || 0));
    setToast(
      lang === "ar"
        ? `تم تطبيق ${total} تحديث من Stremio${options.mode === "quick" ? " (إضافة سريعة)" : ""}`
        : `Applied ${total} Stremio updates${options.mode === "quick" ? " (Quick Import)" : ""}`
    );
    setStremioDiff((prev) => {
      if (!prev) return prev;
      const nextDiff: StremioDiffResult = {
        ...prev,
        updates: prev.updates.filter((u) => !updates.some((x) => x.libraryId === u.libraryId)),
        newItems: prev.newItems.filter((n) => !newItems.some((x) => x.stremioId === n.stremioId))
      };
      const fp = computeStremioDiffFingerprint(nextDiff);
      localStorage.setItem(STREMIO_SEEN_FP_STORAGE, fp);
      return nextDiff;
    });
    return batch;
  }, [library, lang, setLibrary]);

  const handleUndoStremioBatch = useCallback(() => {
    const batch = stremioLastBatch || loadLastStremioBatch();
    if (!batch) return;
    const { nextLibrary, revertedCount } = undoStremioImportBatch(library, batch);
    setLibrary(nextLibrary);
    clearLastStremioBatch();
    setStremioLastBatch(null);
    setToast(
      lang === "ar"
        ? `تم التراجع عن آخر استيراد من Stremio (${revertedCount || batch.total} عمل)`
        : `Undid last Stremio import (${revertedCount || batch.total} items)`
    );
  }, [library, stremioLastBatch, lang, setLibrary]);

  const handleStagePlatformItems = useCallback((importedItems: MediaEntry[], platformName: string) => {
    const candidates = toStagingCandidates(importedItems, platformName || "Import");
    const staged = buildMediaStremioDiff(candidates, library, { newIds: [], updatesById: {}, stateById: {} });
    const count = staged.updates.length + staged.newItems.length;
    setStagingSourceLabel(platformName || "");
    setStremioDiff(staged);
    setStremioOpen(true);
    if (count === 0) {
      setToast(
        lang === "ar"
          ? `جميع الأعمال من ${platformName} محدّثة بالفعل في مكتبتك.`
          : `All items from ${platformName} are already up to date in your ledger.`
      );
    } else {
      setToast(
        lang === "ar"
          ? `تم إرسال ${count} عمل من ${platformName} إلى قائمة الانتظار والفرز`
          : `Staged ${count} items from ${platformName} for Quick Import or Smart Triage`
      );
    }
  }, [library, lang]);

  const handleImportPlatformItems = useCallback((importedItems: MediaEntry[], platformName: string) => {
    const candidates = toStagingCandidates(importedItems, platformName || "Import");
    const staged = buildMediaStremioDiff(candidates, library, { newIds: [], updatesById: {}, stateById: {} });
    const { nextLibrary, batch } = commitStremioImportBatch(library, staged.updates, staged.newItems, {
      mode: "quick"
    });
    setLibrary(nextLibrary);
    if (batch.total > 0) {
      saveLastStremioBatch(batch);
      setStremioLastBatch(batch);
    }
    setToast(
      lang === "ar"
        ? `تم الاستيراد من ${platformName}: +${batch.addedIds.length} جديد و${batch.updatedPrev.length} محدث`
        : `Imported from ${platformName}: +${batch.addedIds.length} new, ${batch.updatedPrev.length} updated`
    );
  }, [library, lang, setLibrary]);

  const [prefs, setPrefs] = useState<UserPreferences>(() =>
    safeJson<UserPreferences>(localStorage.getItem("media-ledger-prefs-v1"), {
      accent: "#7c5cff",
      density: "comfortable",
      movieMins: 118,
      tvMins: 45,
      animeMins: 24,
      mangaMins: 7,
      completionThreshold: 85
    })
  );
  const [notInterestedIds, setNotInterestedIds] = useState<string[]>(() =>
    safeJson<string[]>(localStorage.getItem("media_ledger_not_interested_v1"), [])
  );
  const [libraryGenre, setLibraryGenre] = useState("all");
  const [liveRecs, setLiveRecs] = useState<Array<CatalogMediaItem & { recKind?: string }>>([]);
  const [personalPremieres, setPersonalPremieres] = useState<ScheduleItem[]>([]);
  const [upcomingMode, setUpcomingMode] = useState("watching");

  const libraryAudit = useMemo(() => auditLibrary(library, lang), [library, lang]);

  const handleApplySafeAuditFixes = useCallback(() => {
    const result = applyLibraryFixes(library, "safe", { lang });
    if (result.appliedCount === 0) return;
    setLastAuditPrevLibrary(result.prevLibrary);
    setLibrary(result.nextLibrary);
    setToast(
      lang === "ar"
        ? `تم تصحيح ${result.appliedCount} مشكلة آمنة في المكتبة تلقائياً`
        : `Auto-fixed ${result.appliedCount} safe library issues`
    );
  }, [library, lang, setLibrary]);

  const handleApplySingleAuditFix = useCallback((issue: LibraryAuditIssue) => {
    const result = applyLibraryFixes(library, [issue.id], { lang });
    if (result.appliedCount === 0) return;
    setLastAuditPrevLibrary(result.prevLibrary);
    setLibrary(result.nextLibrary);
    setToast(
      lang === "ar"
        ? `تم تصحيح «${issue.title}» (${issue.fixLabel})`
        : `Fixed "${issue.title}" (${issue.fixLabel})`
    );
  }, [library, lang, setLibrary]);

  const handleUndoAuditFix = useCallback(() => {
    if (!lastAuditPrevLibrary) return;
    setLibrary(lastAuditPrevLibrary);
    setLastAuditPrevLibrary(null);
    setToast(lang === "ar" ? "تم التراجع عن آخر تصحيح للمكتبة" : "Reverted last audit fixes");
  }, [lastAuditPrevLibrary, lang, setLibrary]);

  const handleQuickProgress = useCallback((item: MediaEntry, entry: MediaEntry, delta = 1) => {
    const total = Math.max(0, Number(item.episodes || entry.totalEpisodes || entry.episodes || 0) || 0);
    const current = Math.max(0, Number(entry.currentEpisode || 0) || 0);
    const nextEp = Math.max(0, current + delta);
    const clampedEp = total > 0 ? Math.min(total, nextEp) : nextEp;
    const nextRawStatus = delta > 0 && total > 0 && clampedEp >= total ? "completed" : "watching";
    const enforced = enforceSeasonAwareStatus({
      ...entry,
      watchStatus: nextRawStatus,
      currentEpisode: clampedEp,
      totalEpisodes: total || entry.totalEpisodes,
      updatedAt: new Date().toISOString()
    });
    setLibrary((curr) =>
      curr.map((x) => (x.id === entry.id ? { ...x, ...enforced } : x))
    );
    const finished = enforced.watchStatus === "completed";
    setToast(
      lang === "ar"
        ? (finished ? `مبروك! اكتمل «${item.title}»` : `«${item.title}» ← الحلقة ${clampedEp}${total ? ` / ${total}` : ""}`)
        : (finished ? `Completed "${item.title}"!` : `"${item.title}" → Ep ${clampedEp}${total ? ` / ${total}` : ""}`)
    );
  }, [lang, setLibrary]);

  const updatePrefs = useCallback((patch: Partial<UserPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem("media-ledger-prefs-v1", JSON.stringify(next));
      return next;
    });
  }, []);

  useEffect(() => {
    if (prefs?.accent) {
      document.documentElement.style.setProperty("--accent", prefs.accent);
      document.documentElement.style.setProperty("--purple", prefs.accent);
    }
  }, [prefs?.accent]);

  const handleMarkNotInterested = useCallback((item: MediaEntry) => {
    if (!item?.id) return;
    setNotInterestedIds((prev) => {
      if (prev.includes(item.id)) return prev;
      const next = [...prev, item.id];
      localStorage.setItem("media_ledger_not_interested_v1", JSON.stringify(next));
      return next;
    });
    setToast(lang === "ar" ? `تم إخفاء "${item.title}" من التوصيات` : `Hidden "${item.title}" from recommendations`);
  }, [lang]);

  const handleResetNotInterested = useCallback(() => {
    localStorage.removeItem("media_ledger_not_interested_v1");
    setNotInterestedIds([]);
    setToast(lang === "ar" ? "تمت إعادة إظهار جميع الأعمال المخفية" : "Reset Not Interested list");
  }, [lang]);

  const userTasteProfile = useMemo(
    () => buildUserTasteProfile(library, notInterestedIds),
    [library, notInterestedIds]
  );

  useEffect(() => {
    if (!cloudUser) return;
    const excludeTitles = [
      ...library.map((x) => x.title),
      ...items.filter((x) => notInterestedIds.includes(x.id)).map((x) => x.title)
    ];
    let cancelled = false;
    fetch("/api/recommendations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lang,
        genres: userTasteProfile.topGenres.slice(0, 4),
        formats: userTasteProfile.topFormats.slice(0, 4),
        watchedTitles: userTasteProfile.favoriteTitles.slice(0, 4).map((f) => ({
          title: f.title,
          mediaType: f.mediaType
        })),
        excludeTitles
      })
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { items?: Array<CatalogMediaItem & { recKind?: string }> } | null) => {
        if (!cancelled && Array.isArray(d?.items)) setLiveRecs(d.items);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [library, cloudUser, lang]);

  useEffect(() => {
    if (!cloudUser) return;
    const watching = library.filter((x) => x.watchStatus === "watching" || x.watchStatus === "planned").slice(0, 14);
    if (!watching.length) {
      setPersonalPremieres([]);
      return;
    }
    let cancelled = false;
    fetch("/api/premieres", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ titles: watching.map((x) => ({ title: x.title, mediaType: x.mediaType })) })
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { premieres?: ScheduleItem[] } | null) => {
        if (!cancelled && Array.isArray(d?.premieres)) setPersonalPremieres(d.premieres);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [library, cloudUser]);

  useEffect(() => {
    localStorage.setItem("media-ledger-lang", lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  }, [lang]);

  useEffect(() => {
    if (cloudUser && cloudHydrated) {
      try {
        localStorage.setItem(`media-ledger-library-v2:${encodeURIComponent(cloudUser.sub)}`, JSON.stringify(library));
      } catch { /* Server sync remains available when browser storage is full. */ }
    }
  }, [library, cloudUser, cloudHydrated]);
  useEffect(() => {
    if (!cloudUser || !["saving", "save-error"].includes(ledgerStatus)) return;
    const warnUnsaved = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnUnsaved);
    return () => window.removeEventListener("beforeunload", warnUnsaved);
  }, [cloudUser, ledgerStatus]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(""), 2800); return () => clearTimeout(timer); }, [toast]);

  const navItems = useMemo(() => [
    { id: "home", label: t(lang, "navHome"), icon: Home },
    { id: "discover", label: t(lang, "navDiscover"), icon: Compass },
    { id: "library", label: t(lang, "navLibrary"), icon: Layers3 },
    { id: "analytics", label: lang === "ar" ? "الإحصاءات" : "Analytics", icon: BarChart3 },
    { id: "manga", label: lang === "ar" ? "مانجا" : "Manga", icon: BookOpen },
    { id: "comics", label: lang === "ar" ? "كوميكس" : "Comics", icon: BookMarked },
    { id: "news", label: lang === "ar" ? "الأخبار" : "News", icon: Globe },
    { id: "youtube", label: lang === "ar" ? "يوتيوب" : "YouTube", icon: Youtube },
    { id: "schedule", label: t(lang, "navSchedule"), icon: CalendarDays }
  ], [lang]);

  const categories = useMemo(() => [
    { id: "all", label: t(lang, "catAll") },
    { id: "movie", label: t(lang, "catMovie") },
    { id: "tv", label: t(lang, "catTv") },
    { id: "anime", label: t(lang, "catAnime") },
    { id: "manga", label: lang === "ar" ? "مانجا" : "Manga" },
    { id: "comic", label: lang === "ar" ? "كوميكس" : "Comics" }
  ], [lang]);

  const statuses = useMemo(() => [
    { id: "watching", label: t(lang, "statusWatching") },
    { id: "planned", label: t(lang, "statusPlanned") },
    { id: "completed", label: t(lang, "statusCompleted") },
    { id: "dropped", label: t(lang, "statusDropped") }
  ], [lang]);

  const loadDiscovery = useCallback(async (type = "all") => {
    setLoading(true);
    try {
      const result = await api<ApiListResponse<CatalogMediaItem>>(`/api/discover?type=${encodeURIComponent(type)}`);
      setItems(result.items?.length ? mergeMedia(result.items) : DEMO_ITEMS);
      setProviders(result.providers || []);
      setHealth((old) => ({
        ...old,
        tmdbConfigured: Boolean(result.tmdbConfigured),
        ...(result.omdbConfigured !== undefined ? { omdbConfigured: Boolean(result.omdbConfigured) } : {}),
        ...(result.comicVineConfigured !== undefined ? { comicVineConfigured: Boolean(result.comicVineConfigured) } : {})
      }));
    } catch {
      setItems(DEMO_ITEMS);
      setProviders([{ id: "api", available: false, count: 0, message: "API server is offline." }]);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    loadDiscovery("all");
    api<HealthResponse>("/api/health").then(setHealth).catch(() => setHealth({ tmdbConfigured: false, providers: {}, offline: true }));
  }, [loadDiscovery]);

  const executeSearch = useCallback(async (term: string, type = category) => {
    const needle = String(term || "").trim();
    if (!needle) {
      setSearchTerm("");
      await loadDiscovery(type);
      return;
    }
    setSearchLoading(true);
    setSearchTerm(needle);
    setActiveNav("discover");
    setMobileMenu(false);

    // Local matches from extended catalog + current items so search never fails
    const localMatches = searchMediaItems([...items, ...DEMO_ITEMS], needle, type);

    try {
      const result = await api<ApiListResponse<CatalogMediaItem>>(`/api/search?q=${encodeURIComponent(needle)}&type=${encodeURIComponent(type)}`);
      const combined = mergeMedia([...localMatches, ...(result.items || [])]);
      setItems(combined);
      setProviders(result.providers || []);
      if (!combined.length) {
        setToast(lang === "ar" ? "لم يتم العثور على نتائج مطابقة. جرب اسماً أقصر." : "No matches found. Try a shorter title.");
      }
    } catch {
      setItems(localMatches);
      if (!localMatches.length) {
        setToast(lang === "ar" ? "لم يتم العثور على نتائج مطابقة." : "No matching titles found.");
      }
    } finally {
      setSearchLoading(false);
    }
  }, [category, items, lang, loadDiscovery]);

  const loadSchedule = useCallback(async () => {
    setScheduleLoading(true);
    try {
      const result = await api<ApiListResponse<ScheduleItem>>(`/api/schedule?date=${scheduleDate}&country=${country}&days=7`);
      setSchedule(mergeMedia(result.items || []));
    } catch { setSchedule([]); setToast("Could not load the release calendar."); }
    finally { setScheduleLoading(false); }
  }, [scheduleDate, country]);

  // Non-destructive migration: keep manga and comics strictly separate (progress/status untouched).
  useEffect(() => {
    if (!cloudHydrated) return;
    const fix = (x: MediaEntry) => {
      const id = String(x.id || "");
      const want = /^comic:/.test(id) ? "comic" : /^(mangadex|anilist-manga|jikan-manga|mal-manga):/.test(id) ? "manga" : null;
      return want && ["manga", "comic"].includes(x.mediaType || "") && x.mediaType !== want ? want : null;
    };
    if (!library.some(fix)) return;
    setLibrary((cur) => cur.map((x) => { const w = fix(x); return w ? { ...x, mediaType: w, category: w } : x; }));
  }, [library, cloudHydrated, setLibrary]);
  useEffect(() => { if (activeNav === "schedule") loadSchedule(); }, [activeNav, loadSchedule]);

  useEffect(() => {
    if (!cloudUser) return;
    fetch("/api/sync/status", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: SyncStatusInfo | null) => { if (d) setSyncStatus(d); })
      .catch(() => {});
  }, [cloudUser]);

  const libraryById = useMemo(() => new Map(library.map((entry) => [entry.id, entry])), [library]);
  const libraryExternalIndex = useMemo(() => {
    const map = new Map<string, MediaEntry>();
    for (const entry of library) {
      for (const key of getExternalIdKeys(entry)) {
        if (!map.has(key)) map.set(key, entry);
      }
    }
    return map;
  }, [library]);

  const getLibraryEntry = useCallback((item: MediaEntry | null | undefined) => {
    if (!item) return undefined;
    const direct = libraryById.get(item.id);
    if (direct) return direct;
    for (const key of getExternalIdKeys(item)) {
      const found = libraryExternalIndex.get(key);
      if (found) return found;
    }
    return undefined;
  }, [libraryById, libraryExternalIndex]);

  const addOrUpdate = useCallback((item: MediaEntry, values: Partial<MediaEntry> = {}) => {
    const normalized = withExternalIds(item);
    setLibrary((current) => {
      const old = findCrossSourceDuplicate(current, normalized)?.match || null;
      const nowIso = new Date().toISOString();
      const base = old
        ? mergeMediaRecord(old, normalized, { preserveUserFields: true })
        : normalized;
      const next = enforceSeasonAwareStatus({
        ...base,
        ...values,
        id: old?.id || normalized.id,
        updatedAt: nowIso,
        addedAt: old?.addedAt || nowIso
      });
      const target = old ? current.filter((entry) => entry.id !== old.id) : current.filter((entry) => entry.id !== normalized.id);
      return [next, ...target];
    });
    setToast(lang === "ar" ? `تم حفظ "${item.title}" في مكتبتك` : `${item.title} saved to your library`);
  }, [lang, setLibrary]);

  const quickAdd = useCallback((item: MediaEntry) => {
    const current = findDuplicateEntry(library, item);
    if (current) {
      setLibrary((entries) => entries.filter((entry) => entry.id !== current.id));
      setToast(lang === "ar" ? `تمت إزالة "${item.title}" من مكتبتك` : `${item.title} removed from your library`);
    } else {
      addOrUpdate(item, { watchStatus: "planned", currentEpisode: 0, userScore: 0, notes: "", totalEpisodes: item.episodes || 0 });
    }
  }, [library, addOrUpdate, lang, setLibrary]);

  const handleOneClickLiveAdd = useCallback(async (rawItem: MediaEntry, watchStatus = "planned") => {
    const item = withExternalIds(rawItem);
    const totalEp = Number(item.episodes || 0) || 0;
    const currentEp = watchStatus === "completed" && totalEp > 0 ? totalEp : 0;
    addOrUpdate(item, {
      watchStatus,
      currentEpisode: currentEp,
      totalEpisodes: totalEp,
      userScore: 0,
      notes: ""
    });
    setItems((prev) => mergeMedia([item, ...prev]));
    try {
      let enrichedCandidate: MediaEntry | null = null;
      if (cloudUser?.isAdmin) {
        const res = await fetch("/api/catalog/add", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ item })
        });
        const data = (await res.json().catch(() => ({}))) as { item?: MediaEntry };
        if (res.ok && data?.item) enrichedCandidate = data.item;
      } else {
        const params = new URLSearchParams();
        if (item.id) params.set("id", String(item.id));
        if (item.mediaType) params.set("mediaType", String(item.mediaType));
        if (item.title) params.set("title", String(item.title));
        if (item.originalTitle) params.set("originalTitle", String(item.originalTitle));
        if (item.year) params.set("year", String(item.year));
        if (item.provider) params.set("provider", String(item.provider));
        if (item.sourceId) params.set("sourceId", String(item.sourceId));
        if (item.mal_id) params.set("mal_id", String(item.mal_id));
        if (item.tmdb_id) params.set("tmdb_id", String(item.tmdb_id));
        if (item.imdb_id) params.set("imdb_id", String(item.imdb_id));
        if (item.comicvine_id) params.set("comicvine_id", String(item.comicvine_id));
        params.set("lang", lang === "ar" ? "ar" : "en");
        const res = await fetch(`/api/metadata?${params.toString()}`, {
          credentials: "same-origin",
          headers: { Accept: "application/json" }
        });
        const data = (await res.json().catch(() => ({}))) as { item?: MediaEntry };
        if (res.ok && data?.item) enrichedCandidate = data.item;
      }
      if (enrichedCandidate) {
        const enriched = withExternalIds(enrichedCandidate);
        setLibrary((curr) => {
          const match = findDuplicateEntry(curr, enriched);
          if (!match) return curr;
          return curr.map((entry) =>
            entry.id === match.id
              ? mergeMediaRecord(entry, enriched, { preserveUserFields: true })
              : entry
          );
        });
        setItems((prev) => mergeMedia([enriched, ...prev]));
      }
    } catch {
      // background catalog enrichment failed silently; user's library entry is already saved
    }
  }, [addOrUpdate, setLibrary, cloudUser?.isAdmin, lang]);

  const handleSyncNow = useCallback(async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ library, includeNewReleases: true })
      });
      const result = (await res.json().catch(() => ({}))) as {
        error?: string;
        updatedLibrary?: MediaEntry[];
        catalogItems?: CatalogMediaItem[];
        syncedAt?: string;
        stats?: SyncStatusInfo["lastSyncStats"];
      };
      if (!res.ok) throw new Error(result?.error || (lang === "ar" ? "تعذرت المزامنة." : "Sync failed."));

      if (Array.isArray(result.updatedLibrary)) {
        const refreshedList = result.updatedLibrary;
        setLibrary((curr) => {
          const dedupedCurr = dedupeByExternalIds(curr, { preserveUserFields: true });
          return dedupedCurr.map((entry) => {
            const refreshed = findDuplicateEntry(refreshedList, entry);
            return refreshed ? mergeMediaRecord(entry, refreshed, { preserveUserFields: true }) : entry;
          });
        });
      }
      if (Array.isArray(result.catalogItems) && result.catalogItems.length) {
        const incomingCatalog = result.catalogItems;
        setItems((prev) => mergeMedia([...incomingCatalog, ...prev]));
      }
      clientMetadataCache.clear();
      setSyncStatus({
        lastSyncAt: result.syncedAt || new Date().toISOString(),
        lastSyncStats: result.stats || null,
        catalogCount: result.stats?.catalogCount ?? (result.catalogItems?.length || 0),
        autoSyncIntervalHours: syncStatus?.autoSyncIntervalHours ?? 12
      });
      const s = result.stats || {};
      setToast(
        lang === "ar"
          ? `تمت المزامنة: +${s.discoveredAdded || 0} جديد، ${s.ratingsUpdated || 0} تقييم، ${s.trailersFilled || 0} إعلان`
          : `Synced: +${s.discoveredAdded || 0} new, ${s.ratingsUpdated || 0} ratings, ${s.trailersFilled || 0} trailers`
      );
    } catch (err: unknown) {
      setToast((err instanceof Error ? err.message : "") || (lang === "ar" ? "تعذرت مزامنة البيانات." : "Could not sync data."));
    } finally {
      setSyncing(false);
    }
  }, [syncing, library, lang, setLibrary, syncStatus?.autoSyncIntervalHours]);

  const removeItem = (item: MediaEntry) => {
    setLibrary((current) => current.filter((entry) => entry.id !== item.id));
    setSelected(null);
    setToast(lang === "ar" ? "تم الحذف من المكتبة" : "Removed from your library");
  };

  const updateProgress = (item: MediaEntry, progress: number) => {
    const current = findDuplicateEntry(library, item);
    addOrUpdate(item, { watchStatus: current?.watchStatus || "watching", currentEpisode: progress, userScore: current?.userScore || 0, notes: current?.notes || "", totalEpisodes: item.episodes || current?.totalEpisodes || 0 });
  };

  const handleExecuteAIActions = useCallback((actions: AIAction[] = []): string[] => {
    const logs: string[] = [];
    for (const action of actions) {
      if (!action || !action.type) continue;
      if (action.type === "SET_LANGUAGE") {
        const nextLang: Language = action.lang === "en" ? "en" : "ar";
        setLang(nextLang);
        logs.push(nextLang === "ar" ? "تم تحويل لغة البرنامج إلى العربية" : "Language switched to English");
      } else if (action.type === "NAVIGATE") {
        if (["home", "discover", "library", "schedule", "manga", "comics", "reading", "news"].includes(action.view)) {
          setActiveNav(action.view === "reading" ? "manga" : action.view);
          logs.push(`Navigated to ${action.view}`);
        }
      } else if (action.type === "SEARCH") {
        setQuery(action.query || "");
        executeSearch(action.query || "", "all");
        logs.push(`Searched for "${action.query}"`);
      } else if (action.type === "REMOVE_ITEM") {
        setLibrary((curr) => curr.filter((x) => x.id !== action.itemId));
        logs.push(`Removed "${action.title || action.itemId}" from library`);
      } else if (action.type === "ADD_OR_UPDATE_ITEM" && action.item) {
        const item = action.item;
        const vals = action.values || {};
        setLibrary((curr) => {
          const old = curr.find((x) => x.id === item.id);
          const next = {
            ...item,
            ...(old || {}),
            ...vals,
            id: item.id,
            updatedAt: new Date().toISOString(),
            addedAt: old?.addedAt || new Date().toISOString()
          };
          return [next, ...curr.filter((x) => x.id !== item.id)];
        });
        logs.push(`${item.title} → ${vals.watchStatus || "updated"} (Ep ${vals.currentEpisode ?? 0})`);
      } else if (action.type === "AUTO_FIX_LIBRARY") {
        setLibrary((curr) => {
          const result = applyLibraryFixes(curr, "safe", { lang });
          if (result.appliedCount > 0) {
            setLastAuditPrevLibrary(result.prevLibrary);
          }
          return result.nextLibrary;
        });
        logs.push(lang === "ar" ? "تم إصلاح عدادات وحالات المكتبة تلقائياً" : "Auto-fixed library counters & statuses");
      }
    }
    if (logs.length > 0) {
      setToast(logs[0]);
    }
    return logs;
  }, [executeSearch, lang, setLibrary]);

  // Re-architected Search: cross-provider deduplication + exact/prefix relevance + user taste tie-breaking
  const filteredItems = useMemo(() => {
    let result = items;
    if (category !== "all") {
      result = result.filter((item) => item.mediaType === category);
    }
    if (deferredSearchTerm) {
      const smartMatches = searchMediaItems(result, deferredSearchTerm, category);
      const seen = new Set(smartMatches.map((x) => x.id));
      const extras = result.filter((x) => !seen.has(x.id));
      return rankSearchResultsForUser([...smartMatches, ...extras], deferredSearchTerm, library, notInterestedIds);
    }
    return rankSearchResultsForUser(result, "", library, notInterestedIds);
  }, [items, category, deferredSearchTerm, library, notInterestedIds]);

  const notInterestedSet = useMemo(() => new Set(notInterestedIds), [notInterestedIds]);

  const recommendations = useMemo(() => {
    const filteredLive = liveRecs.filter((item) => {
      if (recFilter === "all") return true;
      if (recFilter === "similar") return item.recKind === "similar";
      if (recFilter === "taste") return item.recKind === "taste" || item.recKind === "similar";
      if (recFilter === "top") return Number(item.rating || 0) >= 7.8 || item.recKind === "top";
      return true;
    });
    const localRecs = getRecommendations({
      library,
      pool: [...filteredLive, ...items].filter((x) => !notInterestedSet.has(x.id)),
      filterMode: recFilter,
      lang,
      limit: 12
    });
    const combined = mergeMedia([...filteredLive, ...localRecs]).filter(
      (x) => !notInterestedSet.has(x.id) && !library.some((l) => l.id === x.id || l.title?.toLowerCase() === x.title?.toLowerCase())
    );
    return combined.slice(0, 8);
  }, [library, items, liveRecs, notInterestedSet, recFilter, lang]);

  const worthYourWatchlist = useMemo(
    () =>
      rankWorthYourWatchlist({
        pool: items,
        liveRecs,
        library,
        notInterestedIds,
        lang,
        limit: 8
      }),
    [items, liveRecs, library, notInterestedIds, lang]
  );

  const dynamicLibraryGenres = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of library) {
      for (const g of item.genres || []) {
        const clean = (typeof g === "string" ? g : String(g?.name || "")).trim();
        if (clean) counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [library]);

  const sortedLibrary = useMemo(() => {
    let result = [...library];
    if (libraryStatus !== "all") result = result.filter((item) => item.watchStatus === libraryStatus);
    if (libraryType !== "all") result = result.filter((item) => item.mediaType === libraryType);
    if (libraryGenre !== "all") {
      result = result.filter((item) =>
        (item.genres || []).some((g) => (typeof g === "string" ? g : String(g?.name || "")).trim().toLowerCase() === libraryGenre.toLowerCase())
      );
    }
    if (deferredLibraryQuery.trim()) {
      result = searchMediaItems(result, deferredLibraryQuery.trim(), libraryType).filter((x) =>
        library.some((l) => l.id === x.id)
      );
    }
    result.sort((a, b) => {
      if (sortBy === "title") return a.title.localeCompare(b.title);
      if (sortBy === "rating") return Number(b.userScore || b.rating || 0) - Number(a.userScore || a.rating || 0);
      if (sortBy === "progress") return Number(b.currentEpisode || 0) - Number(a.currentEpisode || 0);
      return new Date(b.updatedAt || b.addedAt || 0).getTime() - new Date(a.updatedAt || a.addedAt || 0).getTime();
    });
    return result;
  }, [library, libraryStatus, libraryType, libraryGenre, deferredLibraryQuery, sortBy]);

  const stats = useMemo(() => ({
    total: library.length,
    watching: library.filter((item) => item.watchStatus === "watching").length,
    completed: library.filter((item) => item.watchStatus === "completed").length,
    planned: library.filter((item) => item.watchStatus === "planned").length,
    episodes: library.reduce((sum, item) => sum + Number(item.currentEpisode || 0), 0),
    movies: library.filter((item) => item.mediaType === "movie").length,
    tv: library.filter((item) => item.mediaType === "tv").length,
    anime: library.filter((item) => item.mediaType === "anime").length,
    manga: library.filter((item) => item.mediaType === "manga").length,
    comic: library.filter((item) => item.mediaType === "comic").length
  }), [library]);

  const upcoming = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const watchingTitles = new Set(
      library
        .filter((x) => x.watchStatus === "watching" || x.watchStatus === "planned")
        .map((x) => String(x.title || "").toLowerCase().trim())
    );
    const rawPool =
      upcomingMode === "all"
        ? [...personalPremieres, ...schedule]
        : [
            ...personalPremieres,
            ...schedule.filter((item) =>
              watchingTitles.has(String(item.title || "").toLowerCase().trim())
            )
          ];

    const seen = new Set<string>();
    return rawPool
      .filter((item) => {
        if (!item?.date || item.date < today) return false;
        const key = `${String(item.title || "").toLowerCase().trim()}|${item.date}|${item.episodeTitle || ""}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => {
        if (a.airingAt && b.airingAt) return a.airingAt - b.airingAt;
        return String(a.date).localeCompare(String(b.date));
      })
      .slice(0, 5);
  }, [schedule, personalPremieres, library, upcomingMode]);
  const heroItem = useMemo(() => items.find((item) => item.backdrop && item.overview) || items.find((item) => item.overview) || library[0] || DEMO_ITEMS[0], [items, library]);
  const goTo = useCallback((view: string) => {
    if (view === "news") setNewsInitialType("all");
    setActiveNav(view);
    setMobileMenu(false);
    if (view === "discover" && !searchTerm) setCategory("all");
  }, [searchTerm]);
  const handleGoDiscover = useCallback(() => goTo("discover"), [goTo]);
  const onSearch = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); executeSearch(query); };

  const exportLibrary = () => {
    const data = { schema: "media-ledger-library", version: 2, exportedAt: new Date().toISOString(), entries: library };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `media-ledger-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(url);
    setToast("Library backup exported");
  };

  const importLibrary = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    setImportError(""); setImportInfo("");
    if (!file) return;
    try {
      const parsed = safeJson<MediaEntry[] | { entries?: MediaEntry[] } | null>(await file.text(), null);
      const entries = Array.isArray(parsed) ? parsed : parsed?.entries;
      if (!Array.isArray(entries)) throw new Error("This file does not contain a Media Ledger library.");
      const valid = entries.filter((entry) => entry && typeof entry.id === "string" && typeof entry.title === "string");
      if (!valid.length && entries.length) throw new Error("No valid media entries were found.");
      setLibrary((old) => {
        const map = new Map(old.map((entry) => [entry.id, entry]));
        for (const entry of valid) map.set(entry.id, { watchStatus: "planned", currentEpisode: 0, userScore: 0, ...entry });
        return [...map.values()];
      });
      setImportInfo(`Imported ${valid.length} entries. Matching IDs were updated.`);
    } catch (error: unknown) { setImportError((error instanceof Error ? error.message : "") || "Could not import this backup."); }
  };

  const renderCardGrid = (
    data: CatalogMediaItem[],
    { featured = false, recommendation = false, isLibraryGrid = false }: { featured?: boolean; recommendation?: boolean; isLibraryGrid?: boolean } = {}
  ) => {
    const visible = isLibraryGrid ? data : data.filter((item) => !notInterestedSet.has(item.id));
    return visible.length ? (
      <div
        className={`media-grid ${featured ? "media-grid-featured" : ""}`}
        style={prefs?.density === "compact" ? { gridTemplateColumns: "repeat(auto-fill, minmax(145px, 1fr))", gap: "12px" } : undefined}
      >
        {visible.map((item) => (
          <MediaCard
            key={item.id}
            item={item}
            libraryEntry={getLibraryEntry(item)}
            onOpen={setSelected}
            onToggleSave={quickAdd}
            onQuickProgress={handleQuickProgress}
            onInterested={quickAdd}
            onNotInterested={isLibraryGrid ? undefined : handleMarkNotInterested}
            featured={featured}
            recommendation={recommendation}
            lang={lang}
          />
        ))}
      </div>
    ) : (
      <EmptyState
        icon={searchTerm ? Search : Telescope}
        title={searchTerm ? "Nothing matched that search" : "Your next favourite is out there"}
        text={searchTerm ? "Try a different title or switch the media filter." : "Try another category, or check back when the metadata providers are available."}
        action={searchTerm ? t(lang, "clearSearch") : t(lang, "browseAll")}
        onAction={() => {
          if (searchTerm) {
            setQuery("");
            executeSearch("");
          } else {
            goTo("discover");
          }
        }}
      />
    );
  };

  if (!authChecked) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#090b12", color: "#e2e8f0", gap: "10px" }}>
        <LoaderCircle size={20} className="spin" />
        <span>{lang === "ar" ? "جاري التحقق من جلستك..." : "Checking session..."}</span>
      </div>
    );
  }

  if (cloudUser && !cloudHydrated) {
    return (
      <div className="empty-state" role="status" dir={lang === "ar" ? "rtl" : "ltr"}>
        <Cloud size={28} />
        <h2>{ledgerStatus === "load-error"
          ? (lang === "ar" ? "تعذر تحميل مكتبتك" : "Could not load your library")
          : (lang === "ar" ? "جارٍ تحميل مكتبتك…" : "Loading your library…")}</h2>
        {ledgerStatus === "load-error" && <>
          <p>{lang === "ar" ? "أعد المحاولة لتحميل مكتبتك قبل إجراء أي تعديل." : "Retry loading your library before making changes."}</p>
          <button type="button" className="button button-primary" onClick={retryLedger}>{lang === "ar" ? "إعادة المحاولة" : "Retry"}</button>
        </>}
        <button type="button" className="button button-secondary" onClick={cloudAuth.logout}>{lang === "ar" ? "تسجيل الخروج" : "Sign out"}</button>
      </div>
    );
  }

  if (!cloudUser) {
    return (
      <PublicAuthGate
        auth={cloudAuth}
        lang={lang}
        onToggleLang={() => setLang((prev) => (prev === "ar" ? "en" : "ar"))}
      />
    );
  }

  return (
    <div className={`app-shell ${lang === "ar" ? "rtl-shell" : "ltr-shell"}`}>
      {mobileMenu && <button className="mobile-scrim" aria-label="Close menu" onClick={() => setMobileMenu(false)} />}
      <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
        <div className="brand-lockup">
          <div className="brand-mark"><Clapperboard size={21} /></div>
          <div className="brand-type">
            <strong>media<span>ledger</span></strong>
            <small>{t(lang, "brandSub")}</small>
          </div>
          <button className="mobile-sidebar-close icon-button" type="button" onClick={() => setMobileMenu(false)}><X size={18} /></button>
        </div>
        <div className="profile-chip">
          <div className="profile-avatar"><MonitorPlay size={18} /></div>
          <div><b>{t(lang, "collectionTitle")}</b><span>{t(lang, "collectionSub")}</span></div>
          <ChevronDown size={14} className="profile-chevron" />
        </div>
        <p className="nav-caption">{t(lang, "workspaceCap")}</p>
        <nav className="main-nav" aria-label="Main navigation">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button type="button" key={id} className={`nav-item ${activeNav === id ? "active" : ""}`} onClick={() => goTo(id)}>
              <Icon size={18} strokeWidth={1.8} />
              <span>{label}</span>
              {id === "library" && library.length > 0 && <span className="nav-count">{library.length}</span>}
            </button>
          ))}
        </nav>
        <button type="button" className="nav-item assistant-nav-item" onClick={() => { setAssistantOpen(true); setMobileMenu(false); }}>
          <Sparkles size={18} />
          <span>{t(lang, "navLibraryAI")}</span>
          <span className="nav-count">{library.length}</span>
        </button>
        <button type="button" className="nav-item ai-control-nav-item" onClick={() => { setAiChatOpen(true); setMobileMenu(false); }}>
          <Bot size={18} />
          <span>{t(lang, "navAIChat")}</span>
          <span className="nav-count ai-badge-pill">{t(lang, "aiChatBadge")}</span>
        </button>
        <p className="nav-caption nav-caption-spaced">{t(lang, "statusCap")}</p>
        <div className="status-nav">
          {statuses.map((status) => (
            <button type="button" key={status.id} onClick={() => { setLibraryStatus(status.id); goTo("library"); }} className="status-nav-item">
              <span className={`status-dot status-${status.id}`} />
              {status.label}
              <span className="status-count">{library.filter((item) => item.watchStatus === status.id).length}</span>
            </button>
          ))}
        </div>
        <div className="sidebar-bottom">
          <div className="api-health-card">
            <div className="health-heading">
              <span className={`health-dot ${health.offline ? "health-offline" : "health-online"}`} />
              <span>{health.offline ? t(lang, "apiOffline") : t(lang, "providerStatus")}</span>
              <button type="button" aria-label="Show provider status" onClick={() => setShowProviders((v) => !v)}><Info size={14} /></button>
            </div>
            <p>{health.tmdbConfigured ? t(lang, "providerConnected") : t(lang, "providerDefault")}</p>
            {showProviders && (
              <div className="provider-mini-list">
                {providers.map((provider) => (
                  <div key={provider.id}>
                    <span>{provider.id}</span>
                    <b className={provider.available ? "provider-ok" : "provider-off"}>{provider.available ? `${provider.count} titles` : "Unavailable"}</b>
                  </div>
                ))}
              </div>
            )}
          </div>
          <button className="nav-item settings-nav" type="button" onClick={() => setSettingsOpen(true)}>
            <Settings2 size={18} />
            <span>{t(lang, "settingsNav")}</span>
          </button>
          <div className="sidebar-footer">
            <div className="footer-brand"><span className="footer-mark">ML</span><span>Media Ledger <small>Version 2.2 · AI Edition</small></span></div>
            <a href="https://github.com/homz7120/Media-Ledger" target="_blank" rel="noreferrer" aria-label="GitHub repository"><Github size={16} /></a>
          </div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu-button" type="button" onClick={() => setMobileMenu(true)} aria-label="Open menu"><Menu size={20} /></button>
            <div className="breadcrumbs">
              <span>Media Ledger</span>
              <ChevronRight size={14} />
              <strong>{navItems.find((item) => item.id === activeNav)?.label || "Workspace"}</strong>
            </div>
          </div>
          <div className="topbar-actions">
            <form className="global-search" onSubmit={onSearch}>
              <Search size={17} />
              <input
                ref={globalSearchInputRef}
                value={query}
                onChange={(e) => {
                  const val = e.target.value;
                  setQuery(val);
                  if (!val.trim() && searchTerm) {
                    executeSearch("");
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    if (query || searchTerm) {
                      setQuery("");
                      executeSearch("");
                    } else {
                      e.currentTarget.blur();
                    }
                  }
                }}
                placeholder={t(lang, "searchPlaceholder")}
                aria-label="Search films, series and anime"
              />
              {(query || searchTerm) && (
                <button
                  type="button"
                  className="search-clear-btn"
                  aria-label={t(lang, "clearSearch")}
                  onClick={() => {
                    setQuery("");
                    executeSearch("");
                  }}
                >
                  <X size={13} />
                </button>
              )}
              <button type="submit" className="search-submit-kbd" aria-label="Run search">↵</button>
            </form>
            <button
              type="button"
              className="button button-secondary lang-toggle-btn"
              onClick={() => setLang((prev) => (prev === "ar" ? "en" : "ar"))}
              aria-label="Switch language / تغيير اللغة"
            >
              <Globe size={14} />
              <span>{t(lang, "langToggleLabel")}</span>
            </button>
            <button
              type="button"
              className="button button-primary ai-topbar-btn"
              onClick={() => setAiChatOpen(true)}
            >
              <Bot size={15} />
              <span>{t(lang, "aiChatButton")}</span>
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => setUnifiedSearchOpen(true)}
              aria-label={lang === "ar" ? "جلب عمل مفقود" : "Fetch missing title"}
              style={{ padding: "8px 12px", fontSize: "0.82rem", whiteSpace: "nowrap" }}
            >
              <PlusCircle size={15} />
              <span>{lang === "ar" ? "جلب عمل" : "Fetch Title"}</span>
            </button>
            {cloudUser?.isAdmin && (
              <button
                className="button button-secondary"
                type="button"
                disabled={syncing}
                onClick={handleSyncNow}
                aria-label={lang === "ar" ? "مزامنة البيانات" : "Sync / Refresh Data"}
                title={lang === "ar" ? "تحديث التقييمات والإعلانات وجلب الأعمال الجديدة" : "Refresh ratings, trailers & discover new releases"}
                style={{ padding: "8px 12px", fontSize: "0.82rem", whiteSpace: "nowrap" }}
              >
                <RefreshCw size={14} className={syncing ? "spin" : ""} />
                <span>{syncing ? (lang === "ar" ? "جارٍ التحديث…" : "Syncing…") : (lang === "ar" ? "مزامنة" : "Sync Data")}</span>
              </button>
            )}
            <button
              className="button button-secondary"
              type="button"
              onClick={() => setImportOpen(true)}
              aria-label="Import from platforms"
              style={{ padding: "8px 13px", fontSize: "0.82rem", whiteSpace: "nowrap" }}
            >
              <Upload size={15} />
              <span>{lang === "ar" ? "استيراد منصات" : "Import"}</span>
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => setStremioOpen(true)}
              aria-label="Stremio Sync"
              style={{ position: "relative", padding: "8px 13px", fontSize: "0.82rem", whiteSpace: "nowrap" }}
            >
              <Tv size={15} />
              <span>Stremio</span>
              {stremioDiff && (stremioDiff.updates.length + stremioDiff.newItems.length) > 0 && (
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#34d399", display: "inline-block" }} />
              )}
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => setCloudOpen(true)}
              aria-label="Cloud Save"
              style={{ padding: "8px 13px", fontSize: "0.82rem", whiteSpace: "nowrap", ...(cloudUser ? { borderColor: "rgba(52,211,153,0.45)", color: "#6ee7b7" } : {}) }}
            >
              <Cloud size={15} />
              <span>{lang === "ar" ? "حسابي السحابي" : "Cloud"}</span>
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => setTourOpen(true)}
              aria-label="Guided Tour"
              style={{ padding: "8px 12px", fontSize: "0.82rem", whiteSpace: "nowrap" }}
            >
              <HelpCircle size={15} />
              <span>{lang === "ar" ? "جولة" : "Tour"}</span>
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Settings"
              style={{ padding: "8px 12px", fontSize: "0.82rem", whiteSpace: "nowrap" }}
            >
              <Settings2 size={15} />
              <span>{lang === "ar" ? "الإعدادات" : "Settings"}</span>
            </button>
            <div className="topbar-avatar">ML</div>
          </div>
        </header>

        <div className="page-content">
          {activeNav === "home" && <div className="page-view">
            <div className="welcome-row">
              <div>
                <p className="eyebrow"><Sparkles size={13} /> {t(lang, "welcomeEyebrow")}</p>
                <h1>{t(lang, "welcomeTitle1")}<br /><span>{t(lang, "welcomeTitle2")}</span></h1>
                <p className="welcome-sub">{t(lang, "welcomeSub")}</p>
              </div>
              <div className="date-chip"><CalendarDays size={15} />{new Date().toLocaleDateString(lang === "ar" ? "ar-SA" : undefined, { weekday: "short", month: "short", day: "numeric" })}</div>
            </div>

            <section className="hero-banner" style={{ backgroundImage: heroItem.backdrop ? `linear-gradient(90deg, rgba(14,16,23,.98) 0%, rgba(14,16,23,.9) 38%, rgba(14,16,23,.30) 100%), url("${heroItem.backdrop}")` : undefined }}>
              <div className="hero-decoration"><span /><span /><span /></div>
              <div className="hero-copy">
                <span className="hero-tag"><Flame size={13} /> {t(lang, "heroTag")}</span>
                <p className="hero-kicker">{t(lang, "heroKicker")}</p>
                <h2>{heroItem.title}</h2>
                <p className="hero-description">{heroItem.overview}</p>
                <div className="hero-meta">
                  {(heroItem.rating || 0) > 0 && <span><Star size={14} fill="currentColor" /> {Number(heroItem.rating).toFixed(1)}</span>}
                  <span>{heroItem.year || "Discover"}</span>
                  <span>{heroItem.mediaType === "movie" ? t(lang, "formatFilm") : heroItem.mediaType === "anime" ? t(lang, "formatAnime") : t(lang, "formatSeries")}</span>
                </div>
                <div className="hero-buttons">
                  <button className="button button-primary" type="button" onClick={() => setSelected(heroItem)}><CirclePlay size={17} /> {t(lang, "exploreTitle")}</button>
                  <button className="button button-glass" type="button" onClick={() => quickAdd(heroItem)}>{getLibraryEntry(heroItem) ? <Check size={16} /> : <BookmarkPlus size={16} />}{getLibraryEntry(heroItem) ? t(lang, "inLibrary") : t(lang, "addToLibrary")}</button>
                </div>
              </div>
              <div className="hero-feature-card">
                <div className="hero-feature-icon"><Activity size={17} /></div>
                <span>{t(lang, "watchJourney")}</span>
                <b>{stats.total ? `${stats.total} ${t(lang, "titlesSaved")}` : t(lang, "startCollection")}</b>
                <small>{stats.episodes} {t(lang, "episodesLogged")}</small>
                <div className="hero-feature-bar"><span style={{ width: `${stats.total ? Math.min(100, stats.completed / stats.total * 100) : 0}%` }} /></div>
              </div>
            </section>

            <section className="stats-grid">
              <button className="stat-card" type="button" onClick={() => { setLibraryStatus("all"); goTo("library"); }}><span className="stat-icon stat-purple"><Layers3 size={18} /></span><span className="stat-label">{t(lang, "statInLibrary")}</span><strong>{stats.total}</strong><small>{t(lang, "statInLibrarySub")} <ArrowUpRight size={12} /></small></button>
              <button className="stat-card" type="button" onClick={() => { setLibraryStatus("watching"); goTo("library"); }}><span className="stat-icon stat-blue"><Play size={17} /></span><span className="stat-label">{t(lang, "statWatching")}</span><strong>{stats.watching}</strong><small>{t(lang, "statWatchingSub")} <ArrowUpRight size={12} /></small></button>
              <button className="stat-card" type="button" onClick={() => { setLibraryStatus("completed"); goTo("library"); }}><span className="stat-icon stat-green"><CheckCheck size={18} /></span><span className="stat-label">{t(lang, "statCompleted")}</span><strong>{stats.completed}</strong><small>{t(lang, "statCompletedSub")} <ArrowUpRight size={12} /></small></button>
              <button className="stat-card" type="button" onClick={() => { setLibraryStatus("planned"); goTo("library"); }}><span className="stat-icon stat-amber"><Clock3 size={18} /></span><span className="stat-label">{t(lang, "statPlanned")}</span><strong>{stats.planned}</strong><small>{t(lang, "statPlannedSub")} <ArrowUpRight size={12} /></small></button>
            </section>

            <section className="content-section recommendations-section" aria-label={t(lang, "recTitle")}>
              <div className="section-title-row rec-header-row">
                <div>
                  <p className="eyebrow"><WandSparkles size={13} /> {t(lang, "recEyebrow")}</p>
                  <h2>{t(lang, "recTitle")}</h2>
                  <p className="section-subtitle">{t(lang, "recSubtitle")}</p>
                </div>
                <div className="rec-filter-pills" role="tablist" aria-label="Recommendation filters">
                  {[
                    { id: "all", label: t(lang, "recFilterAll") },
                    { id: "taste", label: t(lang, "recFilterTaste") },
                    { id: "similar", label: t(lang, "recFilterSimilar") },
                    { id: "top", label: t(lang, "recFilterTop") }
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={recFilter === tab.id}
                      className={recFilter === tab.id ? "rec-pill active" : "rec-pill"}
                      onClick={() => setRecFilter(tab.id)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
              {renderCardGrid(recommendations, { featured: true, recommendation: true })}
            </section>

            <section className="content-section">
              <SectionTitle eyebrow={t(lang, "currentEyebrow")} title={t(lang, "currentTitle")} subtitle={t(lang, "currentSub")} action={t(lang, "viewLibrary")} onAction={() => goTo("library")} />
              {renderCardGrid(library.filter((item) => item.watchStatus === "watching").slice(0, 5))}
            </section>

            <section className="content-section discover-section">
              <SectionTitle
                eyebrow={t(lang, "worthEyebrow")}
                title={t(lang, "worthTitle")}
                subtitle={
                  userTasteProfile.topGenres.length > 0
                    ? (lang === "ar"
                        ? `مرتّبة تلقائياً حسب تصنيفاتك (${userTasteProfile.topGenres.slice(0, 3).join("، ")}) وتستبعد ما شاهدته`
                        : `Ranked for your taste (${userTasteProfile.topGenres.slice(0, 3).join(", ")}) — excludes watched titles`)
                    : t(lang, "worthSub")
                }
                action={t(lang, "exploreAll")}
                onAction={() => goTo("discover")}
              />
              {loading ? <div className="loading-row"><LoaderCircle size={18} className="spin" /> Loading…</div> : renderCardGrid(worthYourWatchlist, { featured: true, recommendation: true })}
            </section>

            <section className="bottom-dashboard-grid">
              <div className="mini-panel">
                <div className="mini-panel-heading"><div><p className="eyebrow">{t(lang, "collectionTitle")}</p><h3>{t(lang, "whatYouLove")}</h3></div><Layers3 size={18} /></div>
                {[{ id: "movie", label: t(lang, "catMovie"), value: stats.movies }, { id: "tv", label: t(lang, "catTv"), value: stats.tv }, { id: "anime", label: t(lang, "catAnime"), value: stats.anime }].map((item) => (
                  <button className="distribution-row" type="button" key={item.id} onClick={() => { setLibraryType(item.id); goTo("library"); }}>
                    <span>{item.label}</span>
                    <div className="distribution-track"><span style={{ width: `${stats.total ? item.value / stats.total * 100 : 0}%` }} /></div>
                    <b>{item.value}</b>
                  </button>
                ))}
              </div>
              <div className="mini-panel">
                <div className="mini-panel-heading">
                  <div>
                    <p className="eyebrow">DON'T MISS A PREMIERE</p>
                    <h3>{t(lang, "comingUp")}</h3>
                  </div>
                  <CalendarClock size={18} />
                </div>
                <div style={{ display: "flex", gap: "6px", marginBottom: "10px" }}>
                  <button
                    type="button"
                    className={upcomingMode === "watching" ? "rec-pill active" : "rec-pill"}
                    onClick={() => setUpcomingMode("watching")}
                  >
                    {lang === "ar" ? "الأشياء التي أتابعها" : "My Watching"}
                  </button>
                  <button
                    type="button"
                    className={upcomingMode === "all" ? "rec-pill active" : "rec-pill"}
                    onClick={() => setUpcomingMode("all")}
                  >
                    {lang === "ar" ? "الكل بشكل عام" : "All Releases"}
                  </button>
                </div>
                {upcoming.length ? upcoming.map((episode, idx) => (
                  <button className="upcoming-row" type="button" key={episode.id ? `${episode.id}-${idx}` : idx} onClick={() => { goTo("schedule"); }}>
                    <span className="upcoming-date"><b>{new Date(`${episode.date}T12:00:00`).getDate()}</b><small>{new Date(`${episode.date}T12:00:00`).toLocaleDateString(lang === "ar" ? "ar-SA" : undefined, { month: "short" })}</small></span>
                    <span className="upcoming-name"><b>{episode.title}</b><small>{episode.episodeTitle}</small></span>
                    <ChevronRight size={15} />
                  </button>
                )) : (
                  <div className="mini-empty">
                    {upcomingMode === "watching"
                      ? (lang === "ar" ? "لا توجد حلقات قريبة للأعمال التي تتابعها حالياً." : "No upcoming episodes for titles you are currently watching.")
                      : (lang === "ar" ? "افتح التقويم لعرض مواعيد الإصدارات القادمة." : "Open the calendar to see upcoming episode dates.")}
                  </div>
                )}
                <button className="text-action mini-link" type="button" onClick={() => goTo("schedule")}>{t(lang, "openCalendar")} <ArrowUpRight size={14} /></button>
              </div>
            </section>
            <footer className="page-footer"><span>Media Ledger <b>·</b> Made for stories worth remembering.</span><span>Metadata from TVmaze, Jikan and TMDB when configured.</span></footer>
          </div>}

          {activeNav === "discover" && <div className="page-view">
            <div className="page-heading-block">
              <div><p className="eyebrow"><Compass size={13} /> {t(lang, "discoverEyebrow")}</p><h1>{t(lang, "discoverTitle")}<span>.</span></h1><p className="welcome-sub">{t(lang, "discoverSub")}</p></div>
              <div className="library-header-actions">
                {cloudUser?.isAdmin && (
                  <button className="button button-secondary" type="button" disabled={syncing} onClick={handleSyncNow}><RefreshCw size={14} className={syncing ? "spin" : ""} /> {syncing ? (lang === "ar" ? "جارٍ التحديث…" : "Syncing…") : (lang === "ar" ? "مزامنة البيانات" : "Sync Data")}</button>
                )}
                <button className="button button-primary" type="button" onClick={() => setUnifiedSearchOpen(true)}><PlusCircle size={15} /> {lang === "ar" ? "بحث وإضافة مباشرة" : "Live API Lookup"}</button>
              </div>
            </div>
            <div className="discover-tools">
              <div className="category-tabs">
                {categories.map((cat) => (
                  <button type="button" key={cat.id} className={category === cat.id ? "category-tab active" : "category-tab"} onClick={() => { setCategory(cat.id); if (!searchTerm) loadDiscovery(cat.id); else executeSearch(searchTerm, cat.id); }}>{cat.label}</button>
                ))}
              </div>
              <span className="result-count">{searchTerm ? `${t(lang, "resultsFor")} “${searchTerm}”` : t(lang, "browseAll")}{!loading && !searchLoading && <b>{filteredItems.length}</b>}</span>
            </div>
            {searchTerm && (
              <div className="search-query-banner">
                <Search size={15} />
                <span>{t(lang, "showingMatches")} <b>{searchTerm}</b> ({filteredItems.length})</span>
                <button type="button" onClick={() => { setQuery(""); executeSearch(""); }}>{t(lang, "clearSearch")} <X size={13} /></button>
              </div>
            )}
            {loading || searchLoading ? <div className="loading-row"><LoaderCircle size={18} className="spin" /> {searchLoading ? "Searching…" : "Loading titles…"}</div> : renderCardGrid(filteredItems)}
            <div className="provider-disclaimer"><ShieldCheck size={14} /><span>Metadata comes from independent providers. Ratings, titles and release dates may differ by region.</span><button type="button" onClick={() => setSettingsOpen(true)}>Provider settings</button></div>
          </div>}

          {activeNav === "library" && <div className="page-view">
            <div className="page-heading-block">
              <div><p className="eyebrow"><Bookmark size={13} /> {t(lang, "libraryEyebrow")}</p><h1>{t(lang, "libraryTitle")}<span>.</span></h1><p className="welcome-sub">{t(lang, "librarySub")}</p></div>
              <div className="library-header-actions">
                <button className="button button-secondary" type="button" onClick={() => setAuditOpen(true)}>
                  <Wrench size={15} />
                  <span>{lang === "ar" ? "تصحيح المكتبة" : "Smart Audit"}</span>
                  {libraryAudit.totalIssues > 0 && <span className="audit-badge-count">{libraryAudit.totalIssues}</span>}
                </button>
                <button className="button button-secondary" type="button" onClick={() => setAssistantOpen(true)}><Sparkles size={15} /> {t(lang, "processWithAI")}</button>
                <button className="button button-secondary" type="button" onClick={exportLibrary}><Download size={15} /> {t(lang, "exportBtn")}</button>
                <button className="button button-primary" type="button" onClick={() => setUnifiedSearchOpen(true)}><Plus size={16} /> {t(lang, "addTitleBtn")}</button>
              </div>
            </div>
            <div className="library-summary-strip"><div><Layers3 size={17} /><b>{stats.total}</b><span>titles</span></div><i /><div><Film size={17} /><b>{stats.movies}</b><span>films</span></div><i /><div><Tv size={17} /><b>{stats.tv}</b><span>series</span></div><i /><div><Sparkles size={17} /><b>{stats.anime}</b><span>anime</span></div><i /><div><History size={17} /><b>{stats.episodes}</b><span>episodes logged</span></div></div>
            <div className="library-toolbar">
              <div className="library-search">
                <Search size={16} />
                <input
                  ref={librarySearchInputRef}
                  value={libraryQuery}
                  onChange={(e) => setLibraryQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      if (libraryQuery) {
                        setLibraryQuery("");
                      } else {
                        e.currentTarget.blur();
                      }
                    }
                  }}
                  placeholder={t(lang, "findInLibrary")}
                  aria-label="Find in library"
                />
              </div>
              <div className="toolbar-selects">
                <label className="sr-only" htmlFor="library-type">Media type</label>
                <select id="library-type" value={libraryType} onChange={(e) => setLibraryType(e.target.value)}>
                  <option value="all">{t(lang, "allFormats")}</option>
                  <option value="movie">{t(lang, "catMovie")}</option>
                  <option value="tv">{t(lang, "catTv")}</option>
                  <option value="anime">{t(lang, "catAnime")}</option>
                  <option value="manga">{lang === "ar" ? "مانجا" : "Manga"}</option>
                  <option value="comic">{lang === "ar" ? "كوميكس" : "Comics"}</option>
                </select>
                <label className="sr-only" htmlFor="library-sort">Sort library</label>
                <select id="library-sort" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                  <option value="recent">{t(lang, "sortRecent")}</option>
                  <option value="title">{t(lang, "sortTitle")}</option>
                  <option value="rating">{t(lang, "sortRating")}</option>
                  <option value="progress">{t(lang, "sortProgress")}</option>
                </select>
              </div>
            </div>
            <div className="library-status-tabs">
              {[{ id: "all", label: t(lang, "allTitles") }, ...statuses].map((status) => (
                <button className={libraryStatus === status.id ? "library-status-tab active" : "library-status-tab"} type="button" key={status.id} onClick={() => setLibraryStatus(status.id)}>
                  {status.label}
                  <span>{status.id === "all" ? library.length : library.filter((item) => item.watchStatus === status.id).length}</span>
                </button>
              ))}
            </div>
            {dynamicLibraryGenres.length > 0 && (
              <div style={{ display: "flex", gap: "7px", flexWrap: "wrap", marginBottom: "14px" }}>
                <button
                  type="button"
                  className={libraryGenre === "all" ? "rec-pill active" : "rec-pill"}
                  onClick={() => setLibraryGenre("all")}
                >
                  {lang === "ar" ? "كل التصنيفات" : "All Genres"}
                </button>
                {dynamicLibraryGenres.map(([genre, count]) => (
                  <button
                    key={genre}
                    type="button"
                    className={libraryGenre === genre ? "rec-pill active" : "rec-pill"}
                    onClick={() => setLibraryGenre(genre)}
                  >
                    {genre} ({count})
                  </button>
                ))}
              </div>
            )}
            {renderCardGrid(sortedLibrary, { isLibraryGrid: true })}
            {library.length === 0 && <div className="library-empty-foot"><p>Your collection starts with one title.</p><button className="text-action" type="button" onClick={() => goTo("discover")}>{t(lang, "exploreAll")} <ArrowUpRight size={14} /></button></div>}
            {library.length > 0 && <div className="library-endnote"><CheckCircleIcon /> {ledgerStatus === "saved"
              ? (lang === "ar" ? "مكتبتك محفوظة في حسابك الخاص." : "Your library is saved to your private account.")
              : (lang === "ar" ? "توجد تغييرات لم تُحفظ بعد." : "Some changes have not been saved yet.")}</div>}
          </div>}

          {activeNav === "analytics" && (
            <AnalyticsView
              library={library}
              lang={lang}
              prefs={prefs}
              onOpenItem={(item) => setSelected(item)}
              onGoDiscover={handleGoDiscover}
            />
          )}

          {activeNav === "manga" && <ReadingView type="manga" lang={lang} library={library} onOpen={setSelected} onNews={() => { setNewsInitialType("manga"); setActiveNav("news"); }} />}
          {activeNav === "comics" && <ReadingView type="comic" lang={lang} library={library} onOpen={setSelected} onNews={() => { setNewsInitialType("comic"); setActiveNav("news"); }} />}
          {activeNav === "news" && <MediaNewsView key={newsInitialType} lang={lang} library={library} initialType={newsInitialType} />}
          {activeNav === "youtube" && (
            <YouTubeView lang={lang} library={library} />
          )}

          {activeNav === "schedule" && <div className="page-view">
            <div className="page-heading-block"><div><p className="eyebrow"><CalendarClock size={13} /> {t(lang, "scheduleEyebrow")}</p><h1>{t(lang, "scheduleTitle")}<span>.</span></h1><p className="welcome-sub">{t(lang, "scheduleSub")}</p></div><span className="live-badge"><span /> LIVE DATA</span></div>
            <div className="schedule-controls">
              <div className="schedule-date-control">
                <button type="button" className="icon-button" aria-label="Previous week" onClick={() => { const d = new Date(`${scheduleDate}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 7); setScheduleDate(d.toISOString().slice(0, 10)); }}><ChevronLeft size={17} /></button>
                <label htmlFor="schedule-date"><CalendarDays size={16} /><input id="schedule-date" type="date" value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} /></label>
                <button type="button" className="icon-button" aria-label="Next week" onClick={() => { const d = new Date(`${scheduleDate}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 7); setScheduleDate(d.toISOString().slice(0, 10)); }}><ChevronRight size={17} /></button>
                <button className="button button-quiet" type="button" onClick={() => setScheduleDate(new Date().toISOString().slice(0, 10))}>{t(lang, "todayBtn")}</button>
              </div>
              <label className="country-select">
                <span>{t(lang, "scheduleRegion")}</span>
                <select value={country} onChange={(e) => setCountry(e.target.value)}>
                  <option value="US">United States</option>
                  <option value="GB">United Kingdom</option>
                  <option value="CA">Canada</option>
                  <option value="AU">Australia</option>
                  <option value="JP">Japan</option>
                  <option value="DE">Germany</option>
                  <option value="FR">France</option>
                  <option value="IN">India</option>
                  <option value="XX">All / web releases</option>
                </select>
              </label>
              <button className="button button-secondary" type="button" onClick={loadSchedule} disabled={scheduleLoading}><RotateCcw size={14} className={scheduleLoading ? "spin" : ""} /> {t(lang, "refreshBtn")}</button>
            </div>
            <div className="schedule-date-range"><div><p className="eyebrow">YOUR WEEK AT A GLANCE</p><h2>{dateLabel(scheduleDate)} <span>—</span> {dateLabel(new Date(new Date(`${scheduleDate}T12:00:00Z`).getTime() + 6 * 86400000).toISOString().slice(0, 10))}</h2></div><span>{schedule.length} episodes listed</span></div>
            {scheduleLoading ? <div className="loading-row"><LoaderCircle size={18} className="spin" /> Pulling episode schedules…</div> : schedule.length ? <div className="schedule-list">{Object.entries(schedule.reduce<Record<string, ScheduleItem[]>>((groups, episode) => { const d = episode.date || ""; if (d) (groups[d] ||= []).push(episode); return groups; }, {})).map(([date, episodes]) => <section className="schedule-day" key={date}><div className="schedule-day-heading"><div className="schedule-day-number"><b>{new Date(`${date}T12:00:00`).getDate()}</b><span>{new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" })}</span></div><div><h3>{dateLabel(date, { weekday: "long", month: "long", day: "numeric" })}</h3><p>{episodes.length} episode{episodes.length !== 1 ? "s" : ""} scheduled</p></div></div><div className="schedule-episodes">{episodes.map((episode, idx) => <button className="schedule-episode" type="button" key={episode.id ? `${episode.id}-${idx}` : idx} onClick={() => { const found = items.find((item) => item.title === episode.title); if (found) setSelected(found); else setToast(`Open “${episode.title}” in Discover for more details.`); }}><div className="schedule-thumb">{episode.poster ? <img src={episode.poster} alt="" width={38} height={48} loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : <Tv size={20} />}</div><div className="schedule-episode-copy"><b>{episode.title}</b><span>{episode.episodeTitle}</span><small>{episode.network || "Network not listed"}{episode.season && episode.episode ? ` · S${episode.season} E${episode.episode}` : ""}</small></div><span className="schedule-time">{episode.time || "Time TBA"}</span><ChevronRight size={16} /></button>)}</div></section>)}</div> : <EmptyState icon={CalendarDays} title="No scheduled episodes found" text="TVmaze may not list episodes for these dates or this region. Try another country or week." action="Refresh calendar" onAction={loadSchedule} />}
            <div className="provider-disclaimer"><Info size={14} /><span>The calendar uses TVmaze's public schedule API; broadcast times and regional availability can change.</span><a href="https://www.tvmaze.com/api" target="_blank" rel="noreferrer">TVmaze API docs <ExternalLink size={12} /></a></div>
          </div>}

          <footer className="global-footer"><span>Media Ledger <b>·</b> Your entertainment, thoughtfully organised.</span><button type="button" onClick={() => setSettingsOpen(true)}><ShieldCheck size={13} /> Privacy & data</button></footer>
        </div>
      </main>

      <button
        type="button"
        className="floating-ai-chat-fab"
        onClick={() => setAiChatOpen(true)}
        aria-label={t(lang, "navAIChat")}
      >
        <Bot size={19} />
        <span>{t(lang, "aiChatButton")}</span>
      </button>

      {showBackToTop && (
        <button
          type="button"
          className="back-to-top-btn"
          aria-label={lang === "ar" ? "العودة للأعلى" : "Back to top"}
          title={lang === "ar" ? "العودة للأعلى" : "Back to top"}
          onClick={() => {
            const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
            window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
          }}
        >
          <ArrowUp size={18} />
        </button>
      )}

      {selected && <DetailModal key={selected.id} item={selected} entry={getLibraryEntry(selected)} onClose={() => setSelected(null)} onSave={addOrUpdate} onRemove={removeItem} onProgress={updateProgress} lang={lang} />}
      {settingsOpen && (
        <SettingsModal
          lang={lang}
          setLang={setLang}
          prefs={prefs}
          onUpdatePrefs={updatePrefs}
          health={health}
          notInterestedCount={notInterestedIds.length}
          onResetNotInterested={handleResetNotInterested}
          onOpenCloud={() => setCloudOpen(true)}
          onOpenImport={() => setImportOpen(true)}
          onOpenStremio={() => setStremioOpen(true)}
          onOpenLiveSearch={() => setUnifiedSearchOpen(true)}
          syncing={syncing}
          syncStatus={syncStatus}
          onSyncNow={handleSyncNow}
          isAdmin={Boolean(cloudUser?.isAdmin)}
          onStartTour={() => setTourOpen(true)}
          exportLibrary={exportLibrary}
          importLibrary={importLibrary}
          importError={importError}
          importInfo={importInfo}
          onClearLibrary={() => { setLibrary([]); setToast(lang === "ar" ? "تم مسح المكتبة" : "Library cleared"); }}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {unifiedSearchOpen && (
        <UnifiedSearchModal
          lang={lang}
          library={library}
          health={health}
          onAddTitle={handleOneClickLiveAdd}
          onOpenDetails={(entry) => setSelected(entry)}
          onClose={() => setUnifiedSearchOpen(false)}
        />
      )}
      {assistantOpen && <AIAssistantModal library={library} fallbackItems={items.length ? items : DEMO_ITEMS} onApplyProgress={updateProgress} onClose={() => setAssistantOpen(false)} />}
      <AIChatDrawer
        open={aiChatOpen}
        onClose={() => setAiChatOpen(false)}
        lang={lang}
        library={library}
        pool={items}
        liveRecs={liveRecs}
        activeNav={activeNav}
        searchTerm={searchTerm}
        health={health}
        onExecuteActions={handleExecuteAIActions}
      />
      {cloudOpen && <CloudSaveModal auth={cloudAuth} onClose={() => setCloudOpen(false)} />}
      {importOpen && (
        <PlatformImportModal
          lang={lang}
          onStageItems={handleStagePlatformItems}
          onImportItems={handleImportPlatformItems}
          onOpenStremio={() => { setStagingSourceLabel(""); setStremioOpen(true); }}
          onOpenLiveSearch={() => setUnifiedSearchOpen(true)}
          onClose={() => setImportOpen(false)}
        />
      )}
      {tourOpen && (
        <OnboardingTour
          lang={lang}
          onClose={() => {
            localStorage.setItem("media-ledger-tour-done-v1", "1");
            setTourOpen(false);
          }}
        />
      )}
      {stremioOpen && (
        <StremioCanvasModal
          library={library}
          initialDiff={stremioDiff}
          sourceLabel={stagingSourceLabel}
          lastBatch={stremioLastBatch}
          completionThreshold={Number(prefs.completionThreshold) || 85}
          lang={lang}
          onChangeThreshold={(pct) => updatePrefs({ completionThreshold: pct })}
          onDiffUpdated={setStremioDiff}
          onApply={handleApplyStremio}
          onUndoLastBatch={handleUndoStremioBatch}
          onOpenPlatformImport={() => { setStremioOpen(false); setImportOpen(true); }}
          onClose={() => {
            if (stremioDiff) {
              localStorage.setItem(STREMIO_SEEN_FP_STORAGE, computeStremioDiffFingerprint(stremioDiff));
            }
            setStremioOpen(false);
          }}
        />
      )}
      {auditOpen && (
        <LibraryAuditModal
          report={libraryAudit}
          lang={lang}
          canUndo={Boolean(lastAuditPrevLibrary)}
          onApplySafeFixes={handleApplySafeAuditFixes}
          onApplyIssueFix={handleApplySingleAuditFix}
          onUndoLastFix={handleUndoAuditFix}
          onOpenEntry={(entryId) => {
            const found = library.find((x) => x.id === entryId);
            if (found) setSelected(found);
          }}
          onClose={() => setAuditOpen(false)}
        />
      )}
      {ledgerStatus === "save-error" && <div className="ledger-sync-error" role="alert">
        <span>{lang === "ar" ? "تعذر حفظ التغييرات. احتفظ بهذه الصفحة مفتوحة وأعد المحاولة." : "Changes could not be saved. Keep this page open and retry."}</span>
        <button type="button" className="button button-secondary" onClick={retryLedger}>{lang === "ar" ? "إعادة الحفظ" : "Retry save"}</button>
      </div>}
      {toast && <div className="toast-message"><Check size={16} />{toast}<button type="button" onClick={() => setToast("")} aria-label="Dismiss message"><X size={14} /></button></div>}
    </div>
  );
}

function CheckCircleIcon() { return <span className="inline-check-icon"><Check size={13} /></span>; }

export default App;
