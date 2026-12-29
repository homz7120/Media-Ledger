import React, { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Layers3,
  ListFilter,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Tv,
  Undo2,
  X,
  Zap
} from "lucide-react";
import {
  applyBatchTriageAction,
  buildMediaStremioDiff,
  clearStremioIgnored,
  fetchStremioWatched,
  ignoreStremioProposals,
  loadStremioIgnored,
  STREMIO_AUTH_KEY_STORAGE,
  STREMIO_EMAIL_STORAGE,
  stremioLogin
} from "./stremioSync.ts";
import {
  enforceSeasonAwareStatus,
  evaluateSeasonCompletion,
  isEpisodicMediaType
} from "./seasonAwareness.ts";
import type {
  BatchTriagePatch,
  ImportBatch,
  ImportMode,
  Language,
  MediaEntry,
  StagedNewItem,
  StagedUpdateItem,
  StremioDiffResult
} from "./types.ts";
import { useModalBehavior } from "./useModalBehavior.ts";

type HydratedUpdateItem = StagedUpdateItem & { _kind: "update"; _key: string };
type HydratedNewItem = StagedNewItem & { _kind: "new"; _key: string };
type HydratedQueueItem = HydratedUpdateItem | HydratedNewItem;

export interface StremioCanvasModalProps {
  library: MediaEntry[];
  initialDiff: StremioDiffResult | null;
  sourceLabel?: string;
  lastBatch?: ImportBatch | null;
  completionThreshold?: number;
  lang?: Language | string;
  onChangeThreshold?: (pct: number) => void;
  onDiffUpdated?: (diff: StremioDiffResult | null) => void;
  onApply: (updates: StagedUpdateItem[], newItems: StagedNewItem[], options: { mode: ImportMode }) => void;
  onUndoLastBatch?: () => void;
  onOpenPlatformImport?: () => void;
  onClose: () => void;
}

function hydrateQueueItems(diff: StremioDiffResult | null | undefined): HydratedQueueItem[] {
  if (!diff) return [];
  const upd: HydratedUpdateItem[] = (diff.updates || []).map((u) =>
    enforceSeasonAwareStatus({
      ...u,
      _kind: "update" as const,
      _key: String(u.libraryId),
      category: u.category || "tv",
      proposedStatus: u.proposedStatus || "watching",
      season: Number(u.season || (u.category === "movie" ? 0 : 1)),
      episode: Number(u.episode ?? u.proposedWatched ?? 0)
    })
  );
  const nw: HydratedNewItem[] = (diff.newItems || []).map((n) =>
    enforceSeasonAwareStatus({
      ...n,
      _kind: "new" as const,
      _key: String(n.stremioId),
      category: n.category || "tv",
      proposedStatus: n.proposedStatus || (n.isAmbiguous ? "planned" : "watching"),
      season: Number(n.season || (n.category === "movie" ? 0 : 1)),
      episode: Number(n.episode ?? n.watchedCount ?? 0)
    })
  );
  return [...upd, ...nw];
}

export default function StremioCanvasModal({
  library,
  initialDiff,
  sourceLabel = "",
  lastBatch = null,
  completionThreshold = 85,
  lang = "ar",
  onChangeThreshold,
  onDiffUpdated,
  onApply,
  onUndoLastBatch,
  onOpenPlatformImport,
  onClose
}: StremioCanvasModalProps) {
  useModalBehavior(true, onClose);
  const isAr = lang === "ar";
  const [authKey, setAuthKey] = useState(() => localStorage.getItem(STREMIO_AUTH_KEY_STORAGE) || "");
  const [emailSaved, setEmailSaved] = useState(() => localStorage.getItem(STREMIO_EMAIL_STORAGE) || "");
  const [emailInput, setEmailInput] = useState("");
  const [passwordInput, setPasswordInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [diff, setDiff] = useState<StremioDiffResult | null>(initialDiff || null);
  const [queue, setQueue] = useState<HydratedQueueItem[]>(() => hydrateQueueItems(initialDiff));
  const [mode, setMode] = useState("choose"); // "choose" | "triage"
  const [searchTerm, setSearchTerm] = useState("");
  const [filter, setFilter] = useState("all"); // "all" | "needs-review" | "partial-seasons" | "no-progress" | "library-planned" | "in-progress" | "single-ep" | "updates" | "new"
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [activeSource, setActiveSource] = useState(sourceLabel);
  const [thresholdPct, setThresholdPct] = useState(() => Number(completionThreshold) || 85);

  useEffect(() => {
    setThresholdPct(Number(completionThreshold) || 85);
  }, [completionThreshold]);

  useEffect(() => {
    setActiveSource(sourceLabel);
  }, [sourceLabel]);

  useEffect(() => {
    if (initialDiff) {
      setDiff(initialDiff);
      setQueue(hydrateQueueItems(initialDiff));
    }
  }, [initialDiff]);

  const runSync = async (key: string, thresholdOverride?: number) => {
    setLoading(true);
    setError("");
    try {
      const ignored = loadStremioIgnored();
      const activeThreshold = thresholdOverride ?? thresholdPct;
      const { items, unchangedCount = 0 } = await fetchStremioWatched(key, {
        library,
        ignored,
        completionThreshold: activeThreshold
      });
      const computed = buildMediaStremioDiff(items, library, ignored);
      computed.unchangedCount += unchangedCount;
      setActiveSource("");
      setDiff(computed);
      setQueue(hydrateQueueItems(computed));
      setSelectedIds(new Set());
      onDiffUpdated?.(computed);
    } catch (err: unknown) {
      setError((err instanceof Error ? err.message : "") || (isAr ? "تعذر جلب مكتبة Stremio." : "Could not fetch Stremio library."));
    } finally {
      setLoading(false);
    }
  };

  const handleSelectThreshold = (pct: number) => {
    setThresholdPct(pct);
    onChangeThreshold?.(pct);
    if (authKey && !loading) {
      void runSync(authKey, pct);
    }
  };

  const handleLogin = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const session = await stremioLogin(emailInput.trim(), passwordInput);
      localStorage.setItem(STREMIO_AUTH_KEY_STORAGE, session.authKey);
      localStorage.setItem(STREMIO_EMAIL_STORAGE, session.email);
      setAuthKey(session.authKey);
      setEmailSaved(session.email);
      setPasswordInput("");
      await runSync(session.authKey);
    } catch (err: unknown) {
      setError((err instanceof Error ? err.message : "") || (isAr ? "فشل تسجيل الدخول إلى Stremio." : "Stremio login failed."));
      setLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(STREMIO_AUTH_KEY_STORAGE);
    localStorage.removeItem(STREMIO_EMAIL_STORAGE);
    setAuthKey("");
    setEmailSaved("");
    setDiff(null);
    setQueue([]);
    setSelectedIds(new Set());
    onDiffUpdated?.(null);
  };

  const counts = useMemo(() => {
    let needsReview = 0;
    let partialSeasons = 0;
    let noProgress = 0;
    let libraryPlanned = 0;
    let inProgress = 0;
    let singleEp = 0;
    let updatesCount = 0;
    let newCount = 0;
    let skipped = 0;
    for (const item of queue) {
      const sEval = evaluateSeasonCompletion(item, lang === "ar" ? "ar" : "en");
      if (sEval.isPartiallyCompleted) partialSeasons++;
      if (item.needsReview || item.isAmbiguous || item.autoGuessed || sEval.isPartiallyCompleted) needsReview++;
      if (!item.hasEpisodeProgress) noProgress++;
      if (item.addedToLibraryOnly) libraryPlanned++;
      if (Number(item.inProgressPercent || 0) > 0 && !item.currentEpisodeCompleted) inProgress++;
      if (item.singleEpisodeReview) singleEp++;
      if (item._kind === "update") updatesCount++;
      else newCount++;
      if (item.proposedStatus === "skip") skipped++;
    }
    return {
      total: queue.length,
      needsReview,
      partialSeasons,
      noProgress,
      libraryPlanned,
      inProgress,
      singleEp,
      updatesCount,
      newCount,
      skipped
    };
  }, [queue, lang]);

  const filteredQueue = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return queue.filter((item) => {
      const sEval = evaluateSeasonCompletion(item, lang === "ar" ? "ar" : "en");
      if (filter === "needs-review" && !(item.needsReview || item.isAmbiguous || item.autoGuessed || sEval.isPartiallyCompleted)) return false;
      if (filter === "partial-seasons" && !sEval.isPartiallyCompleted) return false;
      if (filter === "no-progress" && item.hasEpisodeProgress) return false;
      if (filter === "library-planned" && !item.addedToLibraryOnly) return false;
      if (filter === "in-progress" && !(Number(item.inProgressPercent || 0) > 0 && !item.currentEpisodeCompleted)) return false;
      if (filter === "single-ep" && !item.singleEpisodeReview) return false;
      if (filter === "updates" && item._kind !== "update") return false;
      if (filter === "new" && item._kind !== "new") return false;
      if (q) {
        const libId = item._kind === "update" ? item.libraryId : "";
        const hay = `${item.title || ""} ${item.stremioId || ""} ${libId} ${item.sourcePlatform || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [queue, filter, searchTerm, lang]);

  const updateItem = (key: string, patch: Partial<HydratedQueueItem>) => {
    setQueue((prev) =>
      prev.map((item) => {
        if (item._key !== key) return item;
        const next: HydratedQueueItem =
          item._kind === "update"
            ? { ...item, ...(patch as Partial<HydratedUpdateItem>), _kind: "update", _key: item._key }
            : { ...item, ...(patch as Partial<HydratedNewItem>), _kind: "new", _key: item._key };
        if (patch.category) {
          next.autoGuessed = false;
          if (patch.category === "movie") {
            next.totalEpisodes = 1;
            next.season = 0;
            next.episode = 0;
            next.completedSeasonNumbers = [];
            next.completedSeasons = 0;
          } else if (next.season === 0) {
            next.season = 1;
          }
        }
        if (patch.proposedStatus === "planned" || patch.proposedStatus === "watching") {
          next.remainingSeasonsStatus = patch.proposedStatus;
        }
        return enforceSeasonAwareStatus(next);
      })
    );
  };

  const toggleCompletedSeason = (item: HydratedQueueItem, seasonNum: number) => {
    const current = Array.isArray(item.completedSeasonNumbers) ? [...item.completedSeasonNumbers] : [];
    const exists = current.includes(seasonNum);
    const nextNums = exists
      ? current.filter((n) => n !== seasonNum)
      : [...current, seasonNum].sort((a, b) => a - b);
    const totalReleased = Math.max(Number(item.totalReleasedSeasons || item.seasons || 1), seasonNum);
    const nextStatus = nextNums.length >= totalReleased
      ? "completed"
      : (item.proposedStatus === "completed" ? (item.remainingSeasonsStatus || "watching") : item.proposedStatus);
    updateItem(item._key, {
      totalReleasedSeasons: totalReleased,
      seasons: totalReleased,
      completedSeasonNumbers: nextNums,
      completedSeasons: nextNums.length,
      proposedStatus: nextStatus
    });
  };

  const toggleSelect = (key: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    const allSelected = filteredQueue.length > 0 && filteredQueue.every((i) => selectedIds.has(i._key));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        for (const i of filteredQueue) next.delete(i._key);
      } else {
        for (const i of filteredQueue) next.add(i._key);
      }
      return next;
    });
  };

  const applyBatch = (patch: BatchTriagePatch) => {
    if (selectedIds.size === 0) return;
    setQueue((prev) => applyBatchTriageAction(prev, selectedIds, patch));
    setSelectedIds(new Set());
  };

  const commitQueue = (itemsToCommit: HydratedQueueItem[], importMode: ImportMode) => {
    const activeUpd = itemsToCommit.filter(
      (i): i is HydratedUpdateItem => i._kind === "update" && i.proposedStatus !== "skip"
    );
    const activeNew = itemsToCommit.filter(
      (i): i is HydratedNewItem => i._kind === "new" && i.proposedStatus !== "skip"
    );
    const skippedUpd = itemsToCommit.filter(
      (i): i is HydratedUpdateItem => i._kind === "update" && i.proposedStatus === "skip"
    );
    const skippedNew = itemsToCommit.filter(
      (i): i is HydratedNewItem => i._kind === "new" && i.proposedStatus === "skip"
    );

    if (activeUpd.length > 0 || activeNew.length > 0) {
      onApply(activeUpd, activeNew, { mode: importMode });
    }
    if (skippedUpd.length > 0 || skippedNew.length > 0) {
      ignoreStremioProposals(skippedUpd, skippedNew);
    }

    const cleared: StremioDiffResult = { unchangedCount: diff?.unchangedCount || 0, updates: [], newItems: [] };
    setDiff(cleared);
    setQueue([]);
    setSelectedIds(new Set());
    onDiffUpdated?.(cleared);
    onClose();
  };

  const handleQuickImport = () => {
    if (queue.length === 0) return;
    commitQueue(queue, "quick");
  };

  const handleTriageConfirm = () => {
    if (queue.length === 0) return;
    commitQueue(queue, "triage");
  };

  const handleDismissAll = () => {
    if (queue.length > 0) {
      ignoreStremioProposals(
        queue.filter((i): i is HydratedUpdateItem => i._kind === "update"),
        queue.filter((i): i is HydratedNewItem => i._kind === "new")
      );
      const cleared: StremioDiffResult = { unchangedCount: diff?.unchangedCount || 0, updates: [], newItems: [] };
      setDiff(cleared);
      setQueue([]);
      setSelectedIds(new Set());
      onDiffUpdated?.(cleared);
    }
    onClose();
  };

  const activeCount = counts.total - counts.skipped;
  const catLabel = (c: string) => {
    if (c === "anime") return isAr ? "أنمي" : "Anime";
    if (c === "movie") return isAr ? "فيلم" : "Movie";
    return isAr ? "مسلسل" : "Series";
  };

  return (
    <div
      className="modal-backdrop settings-backdrop"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <section
        className="settings-modal"
        style={{ maxWidth: "820px", width: "min(96vw, 820px)" }}
        role="dialog"
        aria-modal="true"
        aria-label={isAr ? "قائمة الانتظار والفرز" : "Staging & Triage Queue"}
        dir={isAr ? "rtl" : "ltr"}
      >
        <div className="settings-heading">
          <div>
            <p className="eyebrow">
              <Tv size={13} /> STAGING &amp; TRIAGE QUEUE
              {activeSource ? ` · ${activeSource}` : ""}
            </p>
            <h2>{isAr ? "مزامنة وفرز Stremio والمنصات" : "Stremio & Cross-Source Triage"}</h2>
            <p>
              {isAr
                ? "لا تُحفظ العناصر تلقائياً — تُراجع فقط الأعمال الجديدة/المتغيرة مع الوعي بالمواسم ومنع التكرار."
                : "Nothing is auto-inserted — only new/changed items are staged with season-aware completion and cross-source dedup."}
            </p>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close">
            <X size={19} />
          </button>
        </div>

        {/* Source switchers */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "8px", marginTop: "12px", padding: "10px 12px", borderRadius: "12px", background: "rgba(255,255,255,0.04)" }}>
          {authKey ? (
            <span style={{ fontSize: "0.82rem" }}>
              {isAr ? "Stremio:" : "Stremio:"} <b>{emailSaved || "Connected"}</b>
            </span>
          ) : (
            <span style={{ fontSize: "0.8rem", opacity: 0.8 }}>
              {isAr ? "اربط Stremio أو استورد من Crunchyroll / AniList / MAL" : "Connect Stremio or import safely from Crunchyroll / AniList / MAL"}
            </span>
          )}
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {onOpenPlatformImport && (
              <button type="button" className="button button-secondary" onClick={onOpenPlatformImport} style={{ fontSize: "0.76rem", padding: "6px 10px" }}>
                <ShieldCheck size={13} />
                <span>{isAr ? "Crunchyroll / AniList / MAL" : "Crunchyroll / AniList / MAL"}</span>
              </button>
            )}
            {authKey && (
              <>
                <button type="button" className="button button-secondary" disabled={loading} onClick={() => runSync(authKey)} style={{ fontSize: "0.76rem", padding: "6px 10px" }}>
                  {loading ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
                  <span>{isAr ? "فحص الآن" : "Scan Diff"}</span>
                </button>
                <button type="button" className="button button-secondary" disabled={loading} onClick={() => { clearStremioIgnored(); runSync(authKey); }} style={{ fontSize: "0.76rem", padding: "6px 10px" }}>
                  {isAr ? "إعادة ضبط المتجاهَل" : "Reset Skipped"}
                </button>
                <button type="button" className="button button-secondary" onClick={handleLogout} style={{ fontSize: "0.76rem", padding: "6px 10px" }}>
                  <LogOut size={13} /> <span>{isAr ? "فصل" : "Disconnect"}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Watch completion threshold selector */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "8px", marginTop: "8px", padding: "8px 12px", borderRadius: "10px", background: "rgba(56,189,248,0.06)", border: "1px solid rgba(56,189,248,0.18)", fontSize: "0.76rem" }}>
          <span style={{ opacity: 0.9 }}>
            {isAr
              ? "عتبة احتساب الحلقة/الفيلم كمكتمل:"
              : "Watch completion threshold:"}
          </span>
          <div style={{ display: "flex", gap: "5px", flexWrap: "wrap" }}>
            {[80, 85, 90].map((pct) => (
              <button
                key={pct}
                type="button"
                disabled={loading}
                onClick={() => handleSelectThreshold(pct)}
                className={thresholdPct === pct ? "button button-primary" : "button button-secondary"}
                style={{ padding: "3px 9px", fontSize: "0.72rem", borderRadius: "99px" }}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>

        {/* Stremio Login (only when not logged in and no staged queue from another source) */}
        {!authKey && counts.total === 0 && (
          <form onSubmit={handleLogin} style={{ display: "grid", gap: "10px", marginTop: "12px" }}>
            <input
              type="email"
              required
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder={isAr ? "البريد الإلكتروني في Stremio" : "Stremio email"}
              style={{ padding: "10px 12px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.14)", background: "rgba(0,0,0,0.25)", color: "inherit" }}
            />
            <input
              type="password"
              required
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder={isAr ? "كلمة المرور" : "Password"}
              style={{ padding: "10px 12px", borderRadius: "10px", border: "1px solid rgba(255,255,255,0.14)", background: "rgba(0,0,0,0.25)", color: "inherit" }}
            />
            <button type="submit" disabled={loading} className="button button-primary" style={{ justifyContent: "center" }}>
              {loading ? <Loader2 size={15} className="spin" /> : <Tv size={15} />}
              <span>{loading ? (isAr ? "جارٍ الاتصال والفحص..." : "Connecting & scanning...") : (isAr ? "تسجيل الدخول وفحص الجديد" : "Sign In & Scan Diff")}</span>
            </button>
          </form>
        )}

        {/* Undo Last Import banner */}
        {lastBatch && lastBatch.total > 0 && onUndoLastBatch && (
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "8px", marginTop: "10px", padding: "9px 12px", borderRadius: "10px", background: "rgba(245,158,11,0.12)", border: "1px solid rgba(245,158,11,0.32)", fontSize: "0.8rem" }}>
            <span>
              {isAr
                ? `آخر استيراد (${lastBatch.total} عمل · دفعة ${String(lastBatch.batchId).slice(-6)})`
                : `Last import (${lastBatch.total} items · batch ${String(lastBatch.batchId).slice(-6)})`}
            </span>
            <button type="button" className="button button-secondary" onClick={onUndoLastBatch} style={{ padding: "5px 10px", fontSize: "0.76rem" }}>
              <Undo2 size={13} />
              <span>{isAr ? "تراجع عن آخر استيراد" : "Undo Last Import"}</span>
            </button>
          </div>
        )}

        {error && (
          <div style={{ marginTop: "10px", padding: "10px 12px", borderRadius: "10px", background: "rgba(225,29,72,0.18)", border: "1px solid rgba(244,63,94,0.4)", fontSize: "0.8rem" }}>
            {error}
          </div>
        )}

        {/* Empty state */}
        {diff && counts.total === 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "14px", marginTop: "14px", borderRadius: "12px", background: "rgba(16,185,129,0.12)" }}>
            <CheckCircle2 size={18} />
            <span style={{ fontSize: "0.85rem" }}>
              {isAr
                ? "مكتبتك محدّثة بالكامل! لا توجد أعمال جديدة أو متغيرة للمراجعة."
                : "Your ledger is up to date! No new or changed items to review."}
            </span>
          </div>
        )}

        {/* Mode selector (Option A vs Option B) */}
        {counts.total > 0 && mode === "choose" && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "12px", marginTop: "14px" }}>
            <div style={{ padding: "14px", borderRadius: "14px", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.1)", display: "grid", gap: "10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, fontSize: "0.95rem" }}>
                <Zap size={17} style={{ color: "#f59e0b" }} />
                <span>{isAr ? "الخيار أ — الإضافة السريعة" : "Option A — Quick Import"}</span>
              </div>
              <p style={{ margin: 0, fontSize: "0.78rem", opacity: 0.85, lineHeight: 1.55 }}>
                {isAr
                  ? `استيراد سريع لجميع العناصر (${counts.total}) باستخدام التخمين التلقائي والإعدادات الافتراضية ومنع التكرار.`
                  : `Rapidly import all ${counts.total} staged items using auto-guesses, defaults, and cross-source dedup.`}
              </p>
              <div style={{ display: "flex", alignItems: "flex-start", gap: "6px", fontSize: "0.73rem", padding: "7px 9px", borderRadius: "8px", background: "rgba(245,158,11,0.12)", color: "#fcd34d" }}>
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: "1px" }} />
                <span>
                  {isAr
                    ? "تنبيه: الإضافة السريعة أقل دقة وقد تحتاج تعديل النوع أو الحلقة لاحقاً. يمكنك التراجع بضغطة واحدة."
                    : "Disclaimer: Quick Import is less accurate for ambiguous titles. You can undo the entire batch in one click."}
                </span>
              </div>
              <button type="button" className="button button-secondary" onClick={handleQuickImport} style={{ justifyContent: "center" }}>
                <Zap size={14} />
                <span>{isAr ? `استيراد سريع (${counts.total})` : `Quick Import (${counts.total})`}</span>
              </button>
            </div>

            <div style={{ padding: "14px", borderRadius: "14px", background: "rgba(124,92,255,0.1)", border: "1px solid rgba(124,92,255,0.4)", display: "grid", gap: "10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, fontSize: "0.95rem" }}>
                <ListFilter size={17} style={{ color: "#a78bfa" }} />
                <span>{isAr ? "الخيار ب — شاشة الفرز الذكية" : "Option B — Smart Triage Queue"}</span>
              </div>
              <p style={{ margin: 0, fontSize: "0.78rem", opacity: 0.85, lineHeight: 1.55 }}>
                {isAr
                  ? "مراجعة سريعة ببطاقات مريحة للجوال مع تتبّع المواسم المكتملة والمتاحة وبحث وفلاتر وتحديد متعدد."
                  : "Mobile-friendly card list with season-aware completion controls, search, filters, and multi-select batch actions."}
              </p>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", fontSize: "0.72rem" }}>
                <span style={{ padding: "3px 8px", borderRadius: "99px", background: "rgba(255,255,255,0.08)" }}>
                  {isAr ? `المجموع: ${counts.total}` : `Total: ${counts.total}`}
                </span>
                {counts.partialSeasons > 0 && (
                  <span style={{ padding: "3px 8px", borderRadius: "99px", background: "rgba(56,189,248,0.2)", color: "#7dd3fc" }}>
                    {isAr ? `مواسم جزئية: ${counts.partialSeasons}` : `Partial Seasons: ${counts.partialSeasons}`}
                  </span>
                )}
                {counts.needsReview > 0 && (
                  <span style={{ padding: "3px 8px", borderRadius: "99px", background: "rgba(245,158,11,0.2)", color: "#fcd34d" }}>
                    {isAr ? `يحتاج مراجعة: ${counts.needsReview}` : `Needs Review: ${counts.needsReview}`}
                  </span>
                )}
              </div>
              <button type="button" className="button button-primary" onClick={() => setMode("triage")} style={{ justifyContent: "center" }}>
                <ListFilter size={14} />
                <span>{isAr ? "فتح شاشة الفرز الذكية" : "Open Smart Triage"}</span>
              </button>
            </div>
          </div>
        )}

        {/* Option B: Smart Triage Card List */}
        {counts.total > 0 && mode === "triage" && (
          <div style={{ marginTop: "14px", display: "grid", gap: "10px" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
              <div style={{ flex: "1 1 180px", position: "relative" }}>
                <Search
                  size={14}
                  style={{
                    position: "absolute",
                    top: "50%",
                    transform: "translateY(-50%)",
                    ...(isAr ? { right: "10px" } : { left: "10px" }),
                    opacity: 0.6
                  }}
                />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={isAr ? "ابحث في قائمة الانتظار..." : "Search staged items..."}
                  style={{ width: "100%", padding: isAr ? "8px 30px 8px 10px" : "8px 10px 8px 30px", borderRadius: "9px", border: "1px solid rgba(255,255,255,0.14)", background: "rgba(0,0,0,0.25)", color: "inherit", fontSize: "0.82rem" }}
                />
              </div>
              <button type="button" className="button button-secondary" onClick={() => setMode("choose")} style={{ padding: "7px 10px", fontSize: "0.75rem" }}>
                {isAr ? "تبديل الوضع" : "Switch Mode"}
              </button>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {[
                { id: "all", label: isAr ? `الكل (${counts.total})` : `All (${counts.total})` },
                { id: "needs-review", label: isAr ? `يحتاج مراجعة (${counts.needsReview})` : `Needs Review (${counts.needsReview})` },
                ...(counts.partialSeasons > 0
                  ? [{ id: "partial-seasons", label: isAr ? `مواسم جزئية (${counts.partialSeasons})` : `Partial Seasons (${counts.partialSeasons})` }]
                  : []),
                ...(counts.libraryPlanned > 0
                  ? [{ id: "library-planned", label: isAr ? `في المكتبة / لاحقاً (${counts.libraryPlanned})` : `In Library · Plan (${counts.libraryPlanned})` }]
                  : []),
                ...(counts.inProgress > 0
                  ? [{ id: "in-progress", label: isAr ? `متوقف داخل حلقة (${counts.inProgress})` : `Paused Mid-Ep (${counts.inProgress})` }]
                  : []),
                ...(counts.singleEp > 0
                  ? [{ id: "single-ep", label: isAr ? `حلقة واحدة (${counts.singleEp})` : `1 Episode (${counts.singleEp})` }]
                  : []),
                { id: "no-progress", label: isAr ? `بدون تقدم حلقات (${counts.noProgress})` : `No Episode Progress (${counts.noProgress})` },
                { id: "updates", label: isAr ? `تحديثات (${counts.updatesCount})` : `Updates (${counts.updatesCount})` },
                { id: "new", label: isAr ? `جديد (${counts.newCount})` : `New (${counts.newCount})` }
              ].map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilter(chip.id)}
                  className={filter === chip.id ? "button button-primary" : "button button-secondary"}
                  style={{ padding: "5px 10px", fontSize: "0.74rem", borderRadius: "99px" }}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {/* Multi-select batch action bar */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center", padding: "8px 10px", borderRadius: "10px", background: "rgba(255,255,255,0.04)", fontSize: "0.75rem" }}>
              <button type="button" className="button button-secondary" onClick={toggleSelectAllFiltered} style={{ padding: "4px 8px", fontSize: "0.72rem" }}>
                {filteredQueue.length > 0 && filteredQueue.every((i) => selectedIds.has(i._key))
                  ? (isAr ? "إلغاء تحديد الكل" : "Clear Selection")
                  : (isAr ? `تحديد الظاهر (${filteredQueue.length})` : `Select Visible (${filteredQueue.length})`)}
              </button>
              {selectedIds.size > 0 && (
                <>
                  <span style={{ opacity: 0.8 }}>{isAr ? `المحدد: ${selectedIds.size}` : `Selected: ${selectedIds.size}`}</span>
                  <button type="button" className="button button-secondary" style={{ padding: "4px 8px", fontSize: "0.72rem" }} onClick={() => applyBatch({ category: "anime" })}>{isAr ? "→ أنمي" : "→ Anime"}</button>
                  <button type="button" className="button button-secondary" style={{ padding: "4px 8px", fontSize: "0.72rem" }} onClick={() => applyBatch({ category: "tv" })}>{isAr ? "→ مسلسل" : "→ Series"}</button>
                  <button type="button" className="button button-secondary" style={{ padding: "4px 8px", fontSize: "0.72rem" }} onClick={() => applyBatch({ category: "movie" })}>{isAr ? "→ فيلم" : "→ Movie"}</button>
                  <button type="button" className="button button-secondary" style={{ padding: "4px 8px", fontSize: "0.72rem" }} onClick={() => applyBatch({ proposedStatus: "watching" })}>{isAr ? "→ قيد المشاهدة" : "→ Watching"}</button>
                  <button type="button" className="button button-secondary" style={{ padding: "4px 8px", fontSize: "0.72rem" }} onClick={() => applyBatch({ proposedStatus: "completed" })}>{isAr ? "→ مكتمل" : "→ Completed"}</button>
                  <button type="button" className="button button-secondary" style={{ padding: "4px 8px", fontSize: "0.72rem" }} onClick={() => applyBatch({ proposedStatus: "planned" })}>{isAr ? "→ لاحقاً" : "→ Plan"}</button>
                  <button type="button" className="button button-secondary" style={{ padding: "4px 8px", fontSize: "0.72rem" }} onClick={() => applyBatch({ proposedStatus: "planned", resetProgress: true })}>{isAr ? "→ لاحقاً (0)" : "→ Plan (0)"}</button>
                  <button type="button" className="button button-secondary" style={{ padding: "4px 8px", fontSize: "0.72rem" }} onClick={() => applyBatch({ proposedStatus: "skip" })}>{isAr ? "→ تجاهل" : "→ Skip"}</button>
                </>
              )}
            </div>

            {/* Responsive card list */}
            <div style={{ maxHeight: "380px", overflowY: "auto", display: "grid", gap: "8px", paddingInlineEnd: "2px" }}>
              {filteredQueue.length === 0 ? (
                <div style={{ padding: "14px", textAlign: "center", opacity: 0.7, fontSize: "0.82rem" }}>
                  {isAr ? "لا توجد عناصر مطابقة للفلتر." : "No items match this filter."}
                </div>
              ) : (
                filteredQueue.map((item) => {
                  const isSkipped = item.proposedStatus === "skip";
                  const isAmbiguous = item.isAmbiguous || (!item.hasEpisodeProgress && !item.addedToLibraryOnly);
                  const seasonEval = evaluateSeasonCompletion(item, lang === "ar" ? "ar" : "en");
                  const episodic = isEpisodicMediaType(item.category);
                  const totalReleased = Math.max(0, Number(item.totalReleasedSeasons || item.seasons || 0) || 0);
                  const completedNums = seasonEval.completedSeasonNumbers || [];
                  const disableFullCompleted = seasonEval.isPartiallyCompleted;
                  return (
                    <div
                      key={item._key}
                      style={{
                        display: "grid",
                        gap: "8px",
                        padding: "10px",
                        borderRadius: "12px",
                        opacity: isSkipped ? 0.55 : 1,
                        background: isAmbiguous ? "rgba(245,158,11,0.08)" : "rgba(255,255,255,0.04)",
                        border: seasonEval.isPartiallyCompleted
                          ? "1px solid rgba(56,189,248,0.4)"
                          : isAmbiguous
                            ? "1px solid rgba(245,158,11,0.35)"
                            : "1px solid rgba(255,255,255,0.08)"
                      }}
                    >
                      <div style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(item._key)}
                          onChange={() => toggleSelect(item._key)}
                          style={{ marginTop: "4px" }}
                          aria-label={item.title}
                        />
                        {item.poster && (
                          <img src={item.poster} alt="" width={38} height={54} loading="lazy" decoding="async" style={{ width: "38px", height: "54px", objectFit: "cover", borderRadius: "7px", flexShrink: 0 }} />
                        )}
                        <div style={{ flex: 1, minWidth: 0, display: "grid", gap: "4px" }}>
                          <div style={{ fontWeight: 700, fontSize: "0.88rem", lineHeight: 1.3 }}>
                            {item.title}
                            {item.year ? <span style={{ opacity: 0.65, fontWeight: 400 }}> ({item.year})</span> : null}
                          </div>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "5px", fontSize: "0.7rem" }}>
                            <span style={{ padding: "2px 7px", borderRadius: "99px", background: "rgba(255,255,255,0.09)" }}>
                              {item._kind === "update" ? (isAr ? "تحديث" : "Update") : (isAr ? "جديد" : "New")} · {catLabel(item.category)}
                            </span>
                            {item.sourcePlatform && (
                              <span style={{ padding: "2px 7px", borderRadius: "99px", background: "rgba(52,211,153,0.16)", color: "#6ee7b7" }}>
                                {item.sourcePlatform}
                              </span>
                            )}
                            {item.autoGuessed && (
                              <span style={{ padding: "2px 7px", borderRadius: "99px", background: "rgba(124,92,255,0.25)", color: "#ddd6fe", display: "inline-flex", alignItems: "center", gap: "3px" }}>
                                <Sparkles size={10} /> {isAr ? "تخمين تلقائي: أنمي" : "Auto-guessed: Anime"}
                              </span>
                            )}
                            {seasonEval.isPartiallyCompleted && (
                              <span style={{ padding: "2px 8px", borderRadius: "99px", background: "rgba(56,189,248,0.2)", color: "#7dd3fc", display: "inline-flex", alignItems: "center", gap: "4px", fontWeight: 600 }}>
                                <Layers3 size={10} /> {seasonEval.badgeText}
                              </span>
                            )}
                            {item.addedToLibraryOnly && (
                              <span style={{ padding: "2px 8px", borderRadius: "99px", background: "rgba(56,189,248,0.2)", color: "#7dd3fc", fontWeight: 600 }}>
                                {isAr ? "مضاف للمكتبة · لاحقاً" : "In Library · Plan to Watch"}
                              </span>
                            )}
                            {Number(item.inProgressPercent || 0) > 0 && !item.currentEpisodeCompleted && (
                              <span style={{ padding: "2px 8px", borderRadius: "99px", background: "rgba(245,158,11,0.2)", color: "#fcd34d", fontWeight: 600 }}>
                                {item.category === "movie"
                                  ? (isAr ? `شاهدت ${item.inProgressPercent}% من الفيلم · لم يكتمل` : `Watched ${item.inProgressPercent}% of movie · incomplete`)
                                  : (isAr
                                    ? `متوقف عند ح${item.inProgressEpisode || item.episode || 1} · ${item.inProgressPercent}% (لم تُحتسب مكتملة)`
                                    : `Paused E${item.inProgressEpisode || item.episode || 1} · ${item.inProgressPercent}% (not counted)`)}
                              </span>
                            )}
                            {item.currentEpisodeCompleted && Number(item.completionPercent || 0) >= thresholdPct && (
                              <span style={{ padding: "2px 8px", borderRadius: "99px", background: "rgba(16,185,129,0.2)", color: "#6ee7b7", fontWeight: 600 }}>
                                {isAr ? `شاهدت ${item.completionPercent}% · مكتمل` : `Watched ${item.completionPercent}% · counted`}
                              </span>
                            )}
                            {item.singleEpisodeReview && (
                              <span style={{ padding: "2px 7px", borderRadius: "99px", background: "rgba(167,139,250,0.2)", color: "#ddd6fe" }}>
                                {isAr ? "حلقة واحدة — راجع إذا كانت لاحقاً" : "1 episode — confirm or move to Plan"}
                              </span>
                            )}
                            {isAmbiguous && (
                              <span style={{ padding: "2px 7px", borderRadius: "99px", background: "rgba(245,158,11,0.22)", color: "#fcd34d" }}>
                                {isAr ? "بدون تقدم حلقات · يحتاج تحديد" : "No episode progress · Needs review"}
                              </span>
                            )}
                            {item._kind === "update" && (
                              <span style={{ opacity: 0.78 }}>
                                {item.currentWatched} ← <b>{item.proposedWatched}</b>
                                {item.matchedBy === "title+year" ? (isAr ? " (دمج بالاسم+السنة)" : " (title+year match)") : ""}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Per-item Type + Status + Season/Episode controls */}
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                        <select
                          aria-label={isAr ? "النوع" : "Media Type"}
                          value={item.category}
                          onChange={(e) => updateItem(item._key, { category: e.target.value, userCorrectedType: true })}
                          style={{ padding: "6px 8px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.16)", background: "rgba(15,23,42,0.85)", color: "inherit", fontSize: "0.78rem" }}
                        >
                          <option value="anime">{isAr ? "أنمي (Anime)" : "Anime"}</option>
                          <option value="tv">{isAr ? "مسلسل (Series)" : "Series"}</option>
                          <option value="movie">{isAr ? "فيلم (Movie)" : "Movie"}</option>
                        </select>

                        <select
                          aria-label={isAr ? "الحالة" : "Status"}
                          value={item.proposedStatus}
                          onChange={(e) => updateItem(item._key, { proposedStatus: e.target.value })}
                          style={{ padding: "6px 8px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.16)", background: "rgba(15,23,42,0.85)", color: "inherit", fontSize: "0.78rem" }}
                        >
                          <option value="watching">{isAr ? "قيد المشاهدة" : "Watching"}</option>
                          <option value="completed" disabled={disableFullCompleted}>
                            {isAr
                              ? (disableFullCompleted ? "مكتمل (أكمل جميع المواسم أولاً)" : "مكتمل")
                              : (disableFullCompleted ? "Completed (finish all seasons)" : "Completed")}
                          </option>
                          <option value="planned">{isAr ? "لاحقاً" : "Plan to Watch"}</option>
                          <option value="skip">{isAr ? "تجاهل" : "Skip"}</option>
                        </select>

                        {(item.singleEpisodeReview || Number(item.inProgressPercent || 0) > 0) && (
                          <button
                            type="button"
                            className="button button-secondary"
                            style={{ padding: "4px 8px", fontSize: "0.72rem" }}
                            onClick={() =>
                              updateItem(item._key, {
                                proposedStatus: "planned",
                                remainingSeasonsStatus: "planned",
                                episode: 0,
                                isAmbiguous: false,
                                singleEpisodeReview: false,
                                ...(item._kind === "new" ? { watchedCount: 0 } : {})
                              })
                            }
                          >
                            {isAr ? "لاحقاً (0)" : "Plan (0)"}
                          </button>
                        )}

                        {item.proposedStatus === "watching" && episodic && (
                          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.75rem" }}>
                            <label style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                              <span>{isAr ? "موسم" : "S"}</span>
                              <input
                                type="number"
                                min={1}
                                max={200}
                                value={item.season || 1}
                                onChange={(e) => updateItem(item._key, { season: Math.max(1, Number(e.target.value) || 1) })}
                                style={{ width: "54px", padding: "5px 6px", borderRadius: "7px", border: "1px solid rgba(255,255,255,0.16)", background: "rgba(0,0,0,0.3)", color: "inherit", fontSize: "0.76rem" }}
                              />
                            </label>
                            <label style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                              <span>{isAr ? "حلقة" : "Ep"}</span>
                              <input
                                type="number"
                                min={0}
                                max={5000}
                                value={item.episode ?? 0}
                                onChange={(e) => updateItem(item._key, { episode: Math.max(0, Number(e.target.value) || 0) })}
                                style={{ width: "62px", padding: "5px 6px", borderRadius: "7px", border: "1px solid rgba(255,255,255,0.16)", background: "rgba(0,0,0,0.3)", color: "inherit", fontSize: "0.76rem" }}
                              />
                            </label>
                          </div>
                        )}
                      </div>

                      {/* Season-Aware controls for TV / Anime */}
                      {episodic && (
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px", paddingTop: "4px", borderTop: "1px dashed rgba(255,255,255,0.08)", fontSize: "0.72rem" }}>
                          <label style={{ display: "inline-flex", alignItems: "center", gap: "4px", opacity: 0.85 }}>
                            <span>{isAr ? "المواسم الصادرة:" : "Released S:"}</span>
                            <input
                              type="number"
                              min={1}
                              max={50}
                              value={Math.max(1, totalReleased || 1)}
                              onChange={(e) => {
                                const v = Math.min(50, Math.max(1, Number(e.target.value) || 1));
                                updateItem(item._key, { totalReleasedSeasons: v, seasons: v });
                              }}
                              style={{ width: "46px", padding: "3px 5px", borderRadius: "6px", border: "1px solid rgba(255,255,255,0.16)", background: "rgba(0,0,0,0.3)", color: "inherit", fontSize: "0.72rem" }}
                            />
                          </label>
                          {totalReleased > 1 && totalReleased <= 10 ? (
                            <div style={{ display: "flex", flexWrap: "wrap", gap: "4px", alignItems: "center" }}>
                              <span style={{ opacity: 0.72 }}>{isAr ? "المكتملة:" : "Done:"}</span>
                              {Array.from({ length: totalReleased }, (_, idx) => {
                                const sNum = idx + 1;
                                const done = completedNums.includes(sNum);
                                return (
                                  <button
                                    key={sNum}
                                    type="button"
                                    onClick={() => toggleCompletedSeason(item, sNum)}
                                    style={{
                                      padding: "2px 7px",
                                      borderRadius: "99px",
                                      border: done ? "1px solid rgba(52,211,153,0.65)" : "1px solid rgba(255,255,255,0.16)",
                                      background: done ? "rgba(16,185,129,0.22)" : "rgba(255,255,255,0.04)",
                                      color: done ? "#6ee7b7" : "inherit",
                                      cursor: "pointer",
                                      fontSize: "0.7rem",
                                      fontWeight: done ? 700 : 400
                                    }}
                                  >
                                    S{sNum}{done ? " ✓" : ""}
                                  </button>
                                );
                              })}
                            </div>
                          ) : totalReleased > 10 ? (
                            <label style={{ display: "inline-flex", alignItems: "center", gap: "4px", opacity: 0.85 }}>
                              <span>{isAr ? "المكتملة:" : "Completed S:"}</span>
                              <input
                                type="number"
                                min={0}
                                max={totalReleased}
                                value={completedNums.length}
                                onChange={(e) => {
                                  const count = Math.min(totalReleased, Math.max(0, Number(e.target.value) || 0));
                                  const nums = Array.from({ length: count }, (_, i) => i + 1);
                                  updateItem(item._key, {
                                    completedSeasonNumbers: nums,
                                    completedSeasons: nums.length
                                  });
                                }}
                                style={{ width: "48px", padding: "3px 5px", borderRadius: "6px", border: "1px solid rgba(255,255,255,0.16)", background: "rgba(0,0,0,0.3)", color: "inherit", fontSize: "0.72rem" }}
                              />
                            </label>
                          ) : null}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Footer actions */}
        {counts.total > 0 && (
          <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", marginTop: "14px", flexWrap: "wrap" }}>
            <button type="button" className="button button-secondary" onClick={handleDismissAll}>
              {isAr ? "تجاهل الكل (لا تقترحها مجدداً)" : "Skip All (Persist)"}
            </button>
            {mode === "triage" && (
              <button type="button" className="button button-primary" onClick={handleTriageConfirm}>
                <Check size={15} />
                <span>
                  {isAr
                    ? `تأكيد الفرز (${activeCount} استيراد${counts.skipped ? ` · ${counts.skipped} تجاهل` : ""})`
                    : `Confirm Triage (${activeCount} import${counts.skipped ? ` · ${counts.skipped} skip` : ""})`}
                </span>
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
