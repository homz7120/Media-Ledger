import React, { useEffect, useMemo, useState } from "react";
import {
  Bot,
  CalendarClock,
  Check,
  Clipboard,
  Clock3,
  Download,
  ListChecks,
  LoaderCircle,
  Play,
  Plus,
  Sparkles,
  Table2,
  Trash2,
  WandSparkles,
  X
} from "lucide-react";
import {
  ROUTINE_TEMPLATES,
  buildWatchSchedule,
  extractSlotsFromRoutineText,
  getSlotDurationMinutes
} from "./schedulePlanner.ts";
import { useModalBehavior } from "./useModalBehavior.ts";
import type {
  MediaEntry,
  RoutineTemplate,
  WatchAppointment,
  WatchScheduleResult,
  WatchSlot
} from "./types.ts";

interface SavedRoutine {
  templateId?: string;
  routineText?: string;
  slots?: WatchSlot[];
  dailyBudgetMinutes?: number;
  focusMode?: string;
  preferredType?: string;
}

interface ScheduleState extends WatchScheduleResult {
  mode: string;
  warning?: string;
  error?: string;
}

interface AssistantResult {
  mode: string;
  answer: string;
  warning?: string;
  truncated?: boolean;
  error?: string;
}

export interface AIAssistantModalProps {
  library?: MediaEntry[];
  fallbackItems?: MediaEntry[];
  initialTab?: string;
  onApplyProgress?: (item: MediaEntry, nextEpisode: number) => void;
  onClose: () => void;
}

const PRESETS = [
  {
    id: "audit",
    label: "Audit tracking",
    question:
      "Audit my personal library. Find inconsistent episode progress, missing episode totals, completed series with incomplete counters, titles with missing metadata, and entries that may need attention. Do not invent missing data."
  },
  {
    id: "table",
    label: "Progress table",
    question:
      "Create a detailed Markdown table of my library with title, format, status, watched episodes, known total, progress percentage when calculable, and any data-quality notes. Mark unknown totals as unknown."
  },
  {
    id: "next",
    label: "What next?",
    question:
      "Recommend what I should continue or watch next using only my saved library data. Prioritize currently watching and unfinished titles, explain the reasoning, and do not assume I like a title just because its external rating is high."
  },
  {
    id: "stats",
    label: "Statistics",
    question:
      "Calculate a detailed personal watch report: titles by format and status, episodes logged, measurable progress where totals are known, and any important limitations. Keep movies separate from episode counts."
  }
];

const ROUTINE_STORAGE_KEY = "media-ledger-routine-v1";

const clean = (value: unknown, max = 160): string =>
  String(value ?? "")
    .replace(/[|\r\n]+/g, " ")
    .trim()
    .slice(0, max);
const FORMAT_LABELS: Record<string, string> = { movie: "Film", tv: "TV", anime: "Anime" };
const formatLabel = (value: string | undefined): string => (value ? FORMAT_LABELS[value] : undefined) || "Unknown";
const STATUS_LABELS: Record<string, string> = {
  watching: "Watching",
  planned: "Planned",
  completed: "Completed",
  dropped: "On hold"
};
const statusLabel = (value: string | undefined): string => (value ? STATUS_LABELS[value] : undefined) || "Unsorted";
const safeNum = (value: unknown): number => (Number.isFinite(Number(value)) && Number(value) >= 0 ? Number(value) : 0);

function loadSavedRoutine(): SavedRoutine | null {
  try {
    const raw = localStorage.getItem(ROUTINE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as SavedRoutine;
  } catch {
    return null;
  }
}

function makeLocalReport(question: string, entries: MediaEntry[]): string {
  const list = Array.isArray(entries) ? entries : [];
  const watching = list.filter((x) => x.watchStatus === "watching");
  const planned = list.filter((x) => x.watchStatus === "planned");
  const completed = list.filter((x) => x.watchStatus === "completed");
  const films = list.filter((x) => x.mediaType === "movie");
  const episodic = list.filter((x) => x.mediaType !== "movie");
  const logged = episodic.reduce((sum, x) => sum + safeNum(x.currentEpisode), 0);
  const known = episodic.filter((x) => safeNum(x.totalEpisodes) > 0);
  const knownTotal = known.reduce((sum, x) => sum + safeNum(x.totalEpisodes), 0);
  const flags: Array<{ title: string; notes: string[] }> = [];
  const rows = list.slice(0, 80).map((item) => {
    const watched = safeNum(item.currentEpisode);
    const total = safeNum(item.totalEpisodes);
    const pct = total > 0 ? Math.min(100, Math.round((watched / total) * 100)) : null;
    const notes: string[] = [];
    if (item.mediaType !== "movie" && total === 0) notes.push("total unknown");
    if (total > 0 && watched > total) notes.push("watched exceeds total");
    if (item.watchStatus === "completed" && item.mediaType !== "movie" && total > 0 && watched < total)
      notes.push("completed status below total");
    if (item.watchStatus === "watching" && total > 0 && watched >= total && total > 0)
      notes.push("counter complete; review status");
    if (!item.year) notes.push("year missing");
    if (notes.length) flags.push({ title: item.title, notes });
    return `| ${clean(item.title, 70) || "Untitled"} | ${formatLabel(item.mediaType)} | ${statusLabel(item.watchStatus)} | ${watched} / ${total > 0 ? total : "unknown"} | ${pct === null ? "—" : `${pct}%`} | ${notes.join("; ") || "—"} |`;
  });
  const counts = (type: string) => list.filter((x) => x.mediaType === type).length;
  const lines = [
    "# Media Ledger — local library review",
    "",
    "> Local audit based only on saved data. It does not verify episode counts against live sources and does not use a generative AI model.",
    "",
    "## Summary",
    `- **Saved titles:** ${list.length} (${films.length} films, ${counts("tv")} TV shows, ${counts("anime")} anime)`,
    `- **Status:** ${watching.length} watching · ${planned.length} planned · ${completed.length} completed · ${list.filter((x) => x.watchStatus === "dropped").length} on hold`,
    `- **Episodes logged:** ${logged}`,
    `- **Titles with known episode totals:** ${known.length} of ${episodic.length} episodic titles; ${knownTotal} known episodes across those titles`,
    `- **Items flagged for review:** ${flags.length}`,
    "",
    "## Library table",
    "| Title | Format | Status | Watched / total | Progress | Review notes |",
    "|---|---|---|---:|---:|---|",
    ...(rows.length ? rows : ["| Your library is empty | — | — | — | — | Add titles to start tracking |"]),
    list.length > 80 ? "" : null,
    list.length > 80 ? `_Showing the first 80 of ${list.length} titles. Filter/export the library for a complete report._` : null,
    "",
    "## Review notes",
    ...(flags.length
      ? flags.slice(0, 30).map((x) => `- **${clean(x.title)}:** ${x.notes.join(", ")}.`)
      : ["- No basic counter inconsistencies detected in the saved data. Missing episode totals may still need checking."]),
    "",
    `## Requested task\n${clean(question, 500) || "General library review"}`
  ].filter((x): x is string => x !== null);
  return lines.join("\n");
}

export default function AIAssistantModal({
  library = [],
  fallbackItems = [],
  initialTab = "schedule",
  onApplyProgress,
  onClose
}: AIAssistantModalProps) {
  useModalBehavior(true, onClose);
  const savedRoutine = useMemo(() => loadSavedRoutine(), []);
  const defaultTemplate = ROUTINE_TEMPLATES[0];

  const [activeTab, setActiveTab] = useState(initialTab === "analysis" ? "analysis" : "schedule");

  // Schedule Planner state
  const [selectedTemplateId, setSelectedTemplateId] = useState(savedRoutine?.templateId || defaultTemplate.id);
  const [routineText, setRoutineText] = useState(
    savedRoutine?.routineText ||
      "أستيقظ 07:00 صباحاً، الدوام من 08:30 إلى 17:00، استراحة الغداء 13:00-13:30، ووقت الفراغ المسائي للمشاهدة من 20:30 إلى 22:30."
  );
  const [slots, setSlots] = useState<WatchSlot[]>(
    Array.isArray(savedRoutine?.slots) && savedRoutine.slots.length > 0
      ? savedRoutine.slots
      : defaultTemplate.slots
  );
  const [dailyBudgetMinutes, setDailyBudgetMinutes] = useState(
    savedRoutine?.dailyBudgetMinutes || defaultTemplate.dailyBudgetMinutes
  );
  const [focusMode, setFocusMode] = useState(savedRoutine?.focusMode || "balanced");
  const [preferredType, setPreferredType] = useState(savedRoutine?.preferredType || "all");
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleError, setScheduleError] = useState("");
  const [loggedIds, setLoggedIds] = useState<Record<string, boolean>>({});

  const effectiveMedia = useMemo<MediaEntry[]>(() => {
    if (library.length > 0) return library;
    return fallbackItems.slice(0, 8).map((item, idx) => ({
      ...item,
      watchStatus: idx < 3 ? "watching" : "planned",
      currentEpisode: idx === 0 ? 4 : idx === 1 ? 2 : 0,
      totalEpisodes: item.episodes || (item.mediaType === "movie" ? 1 : 12)
    }));
  }, [library, fallbackItems]);

  const initialSchedule = useMemo(
    () =>
      buildWatchSchedule({
        library: effectiveMedia,
        routineText,
        slots,
        dailyBudgetMinutes,
        focusMode,
        preferredTypes: [preferredType]
      }),
    []
  );

  const [scheduleResult, setScheduleResult] = useState<ScheduleState>({
    mode: "local",
    ...initialSchedule
  });

  // Library Audit state
  const [question, setQuestion] = useState(PRESETS[0].question);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AssistantResult | null>(null);
  const [error, setError] = useState("");
  const [activePreset, setActivePreset] = useState("audit");
  const [copied, setCopied] = useState(false);

  const summary = useMemo(
    () => ({
      total: library.length,
      watching: library.filter((x) => x.watchStatus === "watching").length,
      missingTotals: library.filter((x) => x.mediaType !== "movie" && safeNum(x.totalEpisodes) === 0).length
    }),
    [library]
  );

  useEffect(() => {
    try {
      localStorage.setItem(
        ROUTINE_STORAGE_KEY,
        JSON.stringify({
          templateId: selectedTemplateId,
          routineText,
          slots,
          dailyBudgetMinutes,
          focusMode,
          preferredType
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [selectedTemplateId, routineText, slots, dailyBudgetMinutes, focusMode, preferredType]);

  const applyTemplate = (template: RoutineTemplate) => {
    setSelectedTemplateId(template.id);
    setRoutineText(template.routineText);
    setSlots(template.slots);
    setDailyBudgetMinutes(template.dailyBudgetMinutes);
    const nextPlan = buildWatchSchedule({
      library: effectiveMedia,
      routineText: template.routineText,
      slots: template.slots,
      dailyBudgetMinutes: template.dailyBudgetMinutes,
      focusMode,
      preferredTypes: [preferredType]
    });
    setScheduleResult({ mode: "local", ...nextPlan });
  };

  const updateSlot = (index: number, field: keyof WatchSlot, value: string) => {
    setSlots((prev) => prev.map((slot, idx) => (idx === index ? { ...slot, [field]: value } : slot)));
  };

  const addSlot = () => {
    if (slots.length >= 6) return;
    setSlots((prev) => [
      ...prev,
      {
        id: `slot-${Date.now()}`,
        label: `Watch Window ${prev.length + 1} · فترة ${prev.length + 1}`,
        startTime: "21:00",
        endTime: "22:00",
        mood: "focused"
      }
    ]);
  };

  const removeSlot = (index: number) => {
    if (slots.length <= 1) return;
    setSlots((prev) => prev.filter((_, idx) => idx !== index));
  };

  const parseRoutineTimes = () => {
    const parsed = extractSlotsFromRoutineText(routineText, []);
    if (parsed.length > 0) {
      setSlots(parsed);
    }
  };

  const serializeMediaForApi = (list: MediaEntry[]) =>
    list.slice(0, 100).map((item) => ({
      id: clean(item.id, 100),
      title: clean(item.title, 160),
      mediaType: clean(item.mediaType, 20),
      year: clean(item.year, 12),
      watchStatus: clean(item.watchStatus, 20),
      currentEpisode: safeNum(item.currentEpisode),
      totalEpisodes: safeNum(item.totalEpisodes || item.episodes),
      runtime: safeNum(item.runtime) || null,
      userScore: safeNum(item.userScore),
      externalRating: safeNum(item.rating),
      genres: Array.isArray(item.genres) ? item.genres.slice(0, 8).map((x) => clean(x, 40)) : [],
      updatedAt: clean(item.updatedAt, 40)
    }));

  const generateSchedule = async () => {
    setScheduleBusy(true);
    setScheduleError("");
    setCopied(false);
    setLoggedIds({});

    const localPlan = buildWatchSchedule({
      library: effectiveMedia,
      routineText,
      slots,
      dailyBudgetMinutes,
      focusMode,
      preferredTypes: [preferredType]
    });
    setScheduleResult({ mode: "local", ...localPlan });

    try {
      const response = await fetch("/api/assistant/schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          routineText: routineText.trim(),
          slots,
          dailyBudgetMinutes,
          focusMode,
          preferredTypes: [preferredType],
          media: serializeMediaForApi(effectiveMedia)
        })
      });
      const payload = (await response.json().catch(() => ({}))) as Partial<ScheduleState>;
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
      setScheduleResult({
        mode: payload.mode || "local",
        ...localPlan,
        ...payload,
        appointments:
          Array.isArray(payload.appointments) && payload.appointments.length > 0
            ? payload.appointments
            : localPlan.appointments,
        markdown: payload.markdown || localPlan.markdown
      });
    } catch (err: unknown) {
      setScheduleResult({
        mode: "local",
        ...localPlan,
        warning: "Generated locally using your routine windows and library data."
      });
      setScheduleError(err instanceof Error ? err.message : "");
    } finally {
      setScheduleBusy(false);
    }
  };

  const handleLogAppointment = (appt: WatchAppointment) => {
    if (!onApplyProgress) return;
    const found =
      library.find((item) => item.id === appt.itemId || item.title === appt.title) ||
      effectiveMedia.find((item) => item.id === appt.itemId || item.title === appt.title);
    if (!found) return;
    onApplyProgress(found, appt.nextEpisodeValue || appt.toEpisode || 1);
    setLoggedIds((prev) => ({ ...prev, [appt.id || `${appt.itemId}-${appt.startTime}`]: true }));
  };

  const run = async () => {
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      const media = serializeMediaForApi(library);
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ question: question.trim(), media, totalCount: library.length })
      });
      const payload = (await response.json().catch(() => ({}))) as Partial<AssistantResult>;
      if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
      setResult({
        mode: payload.mode || "local",
        ...payload,
        answer: payload.answer || makeLocalReport(question, library)
      });
    } catch (err: unknown) {
      setResult({
        mode: "local",
        answer: makeLocalReport(question, library),
        warning: "The assistant endpoint is unavailable, so this report was generated locally in your browser."
      });
      setError(
        (err instanceof Error ? err.message : "") ||
          "The assistant could not be reached; showing local analysis instead."
      );
    } finally {
      setBusy(false);
    }
  };

  const activeMarkdown = activeTab === "schedule" ? scheduleResult?.markdown : result?.answer;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(activeMarkdown || "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Clipboard access was blocked by the browser. Select the report text and copy it manually.");
    }
  };

  const download = () => {
    if (!activeMarkdown) return;
    const blob = new Blob([activeMarkdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `media-ledger-${activeTab}-${new Date().toISOString().slice(0, 10)}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="modal-backdrop assistant-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="assistant-modal" role="dialog" aria-modal="true" aria-labelledby="assistant-title">
        <header className="assistant-heading">
          <div className="assistant-mark">
            <WandSparkles size={20} />
          </div>
          <div className="assistant-heading-copy">
            <p className="eyebrow">
              <Sparkles size={12} /> PERSONAL LIBRARY AI · الذكاء الاصطناعي للمكتبة
            </p>
            <h2 id="assistant-title">
              Library intelligence<span>.</span>
            </h2>
            <p>
              Build a personalized daily watching schedule from your routine, or audit your library progress.
            </p>
          </div>
          <button
            className="icon-button"
            type="button"
            onClick={onClose}
            aria-label="Close library assistant"
          >
            <X size={19} />
          </button>
        </header>

        <div className="assistant-mode-tabs" role="tablist" aria-label="Library AI modes">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "schedule"}
            className={activeTab === "schedule" ? "assistant-mode-tab active" : "assistant-mode-tab"}
            onClick={() => setActiveTab("schedule")}
          >
            <CalendarClock size={16} />
            <div>
              <b>Smart Watch Schedule · جدولة المواعيد والروتين</b>
              <small>What to watch, how many episodes & when based on your daily routine</small>
            </div>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "analysis"}
            className={activeTab === "analysis" ? "assistant-mode-tab active" : "assistant-mode-tab"}
            onClick={() => setActiveTab("analysis")}
          >
            <Table2 size={16} />
            <div>
              <b>Library Audit & Reports · فحص وتحليل المكتبة</b>
              <small>Audit counters, progress tables & completion statistics</small>
            </div>
          </button>
        </div>

        <div className="assistant-summary">
          <div>
            <span>Saved titles · الأعمال المحفوظة</span>
            <b>{summary.total}</b>
          </div>
          <div>
            <span>Watching now · قيد المشاهدة</span>
            <b>{summary.watching}</b>
          </div>
          <div>
            <span>Daily watch target · الهدف اليومي</span>
            <b>{dailyBudgetMinutes} min</b>
          </div>
        </div>

        {activeTab === "schedule" ? (
          <div className="schedule-planner-panel">
            <div className="planner-top-grid">
              <div className="planner-section">
                <div className="planner-section-head">
                  <label className="assistant-question-label" htmlFor="routine-text-input">
                    1. Your Daily Routine · جدولك وروتينك اليومي
                  </label>
                  <button
                    type="button"
                    className="text-action"
                    onClick={parseRoutineTimes}
                    title="Extract time ranges like 13:00-13:30 from your text"
                  >
                    Extract times · استخراج الأوقات
                  </button>
                </div>
                <div className="routine-templates" aria-label="Routine templates">
                  {ROUTINE_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      className={
                        selectedTemplateId === tpl.id
                          ? "assistant-preset active"
                          : "assistant-preset"
                      }
                      onClick={() => applyTemplate(tpl)}
                    >
                      <Clock3 size={13} />
                      <span>{tpl.label}</span>
                    </button>
                  ))}
                </div>
                <textarea
                  id="routine-text-input"
                  className="assistant-question routine-textarea"
                  rows={2}
                  maxLength={1000}
                  value={routineText}
                  onChange={(e) => {
                    setRoutineText(e.target.value);
                    setSelectedTemplateId("custom");
                  }}
                  placeholder="اكتب جدولك وروتينك اليومي هنا (مثال: دوامي من 8 صباحاً إلى 4 عصراً، وقت فراغي من 20:30 إلى 22:30)..."
                />
              </div>

              <div className="planner-section">
                <div className="planner-section-head">
                  <span className="assistant-question-label">
                    2. Watch Windows · أوقات الفراغ المتاحة
                  </span>
                  <button
                    type="button"
                    className="button button-secondary button-sm"
                    onClick={addSlot}
                    disabled={slots.length >= 6}
                  >
                    <Plus size={14} /> Add window · إضافة وقت
                  </button>
                </div>
                <div className="routine-slots-list">
                  {slots.map((slot, index) => {
                    const dur = getSlotDurationMinutes(slot.startTime, slot.endTime);
                    return (
                      <div className="routine-slot-row" key={slot.id || index}>
                        <input
                          type="text"
                          className="slot-label-input"
                          aria-label={`Window ${index + 1} label`}
                          value={slot.label}
                          onChange={(e) => updateSlot(index, "label", e.target.value)}
                          placeholder="Slot name (e.g. Evening)"
                        />
                        <div className="slot-time-inputs">
                          <label>
                            <span className="sr-only">Start time</span>
                            <input
                              type="time"
                              aria-label={`Window ${index + 1} start time`}
                              value={slot.startTime}
                              onChange={(e) => updateSlot(index, "startTime", e.target.value)}
                            />
                          </label>
                          <span>→</span>
                          <label>
                            <span className="sr-only">End time</span>
                            <input
                              type="time"
                              aria-label={`Window ${index + 1} end time`}
                              value={slot.endTime}
                              onChange={(e) => updateSlot(index, "endTime", e.target.value)}
                            />
                          </label>
                        </div>
                        <span className="slot-duration-badge">{dur}m</span>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`Remove window ${index + 1}`}
                          disabled={slots.length <= 1}
                          onClick={() => removeSlot(index)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="planner-controls-bar">
              <div className="planner-controls-grid">
                <label className="field">
                  <span>Daily Watch Budget · كم دقيقة يومياً؟</span>
                  <select
                    value={dailyBudgetMinutes}
                    onChange={(e) => setDailyBudgetMinutes(Number(e.target.value))}
                  >
                    <option value={30}>30 min / day (Light · خفيف)</option>
                    <option value={45}>45 min / day (1 Episode · حلقة)</option>
                    <option value={60}>60 min / day (1 Hour · ساعة)</option>
                    <option value={90}>90 min / day (1h 30m · ساعة ونصف)</option>
                    <option value={105}>105 min / day (1h 45m · ساعة و45 د)</option>
                    <option value={120}>120 min / day (2 Hours · ساعتان)</option>
                    <option value={150}>150 min / day (2h 30m · ساعتان ونصف)</option>
                    <option value={180}>180 min / day (Marathon · 3 ساعات)</option>
                  </select>
                </label>

                <label className="field">
                  <span>Watch Strategy · أسلوب المتابعة</span>
                  <select value={focusMode} onChange={(e) => setFocusMode(e.target.value)}>
                    <option value="balanced">Variety Mix · تنويع الأعمال حسب الوقت</option>
                    <option value="single">Single Title Focus · التركيز على عمل واحد</option>
                  </select>
                </label>

                <label className="field">
                  <span>Format Priority · نوع الأعمال</span>
                  <select value={preferredType} onChange={(e) => setPreferredType(e.target.value)}>
                    <option value="all">All Formats · كل الأنواع</option>
                    <option value="anime">Anime Only · أنمي فقط</option>
                    <option value="tv">TV Series Only · مسلسلات فقط</option>
                    <option value="movie">Movies Only · أفلام فقط</option>
                  </select>
                </label>
              </div>
              <button
                className="button button-primary assistant-run"
                type="button"
                disabled={scheduleBusy}
                onClick={generateSchedule}
              >
                {scheduleBusy ? <LoaderCircle size={16} className="spin" /> : <CalendarClock size={16} />}
                {scheduleBusy
                  ? "Building… · جاري الجدولة"
                  : "Build Watch Schedule · تحديد المواعيد"}
              </button>
            </div>

            {scheduleError && <p className="assistant-inline-error">{scheduleError}</p>}

            {scheduleResult && (
              <section className="assistant-output" aria-label="Generated Watch Schedule">
                <div className="assistant-output-heading">
                  <div>
                    <span
                      className={
                        scheduleResult.mode === "gemini" ? "assistant-mode ai-mode" : "assistant-mode"
                      }
                    >
                      {scheduleResult.mode === "gemini" ? "Gemini AI Planner" : "Smart Routine Planner"}
                    </span>
                    <h3>
                      Your Daily Watch Appointments · مواعيد المشاهدة المقترحة (
                      {scheduleResult.totalScheduledMinutes || 0} min)
                    </h3>
                  </div>
                  <div className="assistant-output-actions">
                    <button className="button button-secondary" type="button" onClick={copy}>
                      <Clipboard size={14} />
                      {copied ? "Copied" : "Copy"}
                    </button>
                    <button className="button button-secondary" type="button" onClick={download}>
                      <Download size={14} />
                      Export .md
                    </button>
                  </div>
                </div>

                {scheduleResult.warning && <p className="assistant-warning">{scheduleResult.warning}</p>}

                {Array.isArray(scheduleResult.appointments) && scheduleResult.appointments.length > 0 ? (
                  <div className="appointments-grid">
                    {scheduleResult.appointments.map((appt, idx) => {
                      const key = appt.id || `${appt.itemId}-${appt.startTime}-${idx}`;
                      const isLogged = Boolean(loggedIds[key]);
                      return (
                        <article className="appointment-card" key={key}>
                          <div className="appointment-top">
                            <span className="appointment-time">
                              <Clock3 size={13} /> {appt.startTime} – {appt.endTime} ({appt.durationMinutes}m)
                            </span>
                            <span className="appointment-slot-tag">{appt.slotLabel}</span>
                          </div>
                          <div className="appointment-main">
                            <div>
                              <span className="pill">{formatLabel(appt.mediaType)}</span>
                              <h4>{appt.title}</h4>
                            </div>
                            {onApplyProgress && (
                              <button
                                type="button"
                                aria-label={`Log Ep ${appt.toEpisode || 1} for ${appt.title}`}
                                className={
                                  isLogged
                                    ? "button button-secondary button-sm is-logged"
                                    : "button button-primary button-sm"
                                }
                                onClick={() => handleLogAppointment(appt)}
                                disabled={isLogged}
                              >
                                {isLogged ? <Check size={14} /> : <Play size={13} />}
                                {isLogged
                                  ? "Logged · تم التسجيل"
                                  : `Log Ep ${appt.toEpisode || 1} · تسجيل`}
                              </button>
                            )}
                          </div>
                          <div className="appointment-amount">
                            <ListChecks size={14} />
                            <strong>{appt.amountLabel}</strong>
                          </div>
                          <p className="appointment-reason">{appt.reason}</p>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <p className="assistant-warning">
                    No active titles matched your filters. Try switching Format Priority to &ldquo;All Formats&rdquo; or add titles to your library.
                  </p>
                )}

                <pre className="assistant-result">{scheduleResult.markdown}</pre>
              </section>
            )}
          </div>
        ) : (
          <div>
            <div className="assistant-presets" aria-label="Library analysis tasks">
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={
                    activePreset === preset.id ? "assistant-preset active" : "assistant-preset"
                  }
                  onClick={() => {
                    setActivePreset(preset.id);
                    setQuestion(preset.question);
                    setError("");
                  }}
                >
                  {preset.id === "table" ? (
                    <Table2 size={15} />
                  ) : preset.id === "audit" ? (
                    <Check size={15} />
                  ) : (
                    <Sparkles size={15} />
                  )}
                  {preset.label}
                </button>
              ))}
            </div>

            <label className="assistant-question-label" htmlFor="assistant-question">
              What should I process?
            </label>
            <textarea
              id="assistant-question"
              className="assistant-question"
              value={question}
              onChange={(event) => {
                setQuestion(event.target.value);
                setActivePreset("");
              }}
              rows={4}
              maxLength={1200}
              placeholder="Ask for a detailed table, a progress audit, or a recommendation…"
            />
            <div className="assistant-actions">
              <span className="assistant-privacy">
                Your private notes are not sent. Only basic title/progress fields are shared with the server.
              </span>
              <button
                className="button button-primary assistant-run"
                type="button"
                disabled={busy || !question.trim()}
                onClick={run}
              >
                {busy ? <LoaderCircle size={16} className="spin" /> : <Bot size={16} />}
                {busy ? "Processing…" : "Process library"}
              </button>
            </div>

            {error && <p className="assistant-inline-error">{error}</p>}
            {result && (
              <section className="assistant-output">
                <div className="assistant-output-heading">
                  <div>
                    <span
                      className={
                        result.mode === "gemini" ? "assistant-mode ai-mode" : "assistant-mode"
                      }
                    >
                      {result.mode === "gemini" ? "Gemini AI" : "Local audit"}
                    </span>
                    <h3>Your report</h3>
                  </div>
                  <div className="assistant-output-actions">
                    <button className="button button-secondary" type="button" onClick={copy}>
                      <Clipboard size={14} />
                      {copied ? "Copied" : "Copy"}
                    </button>
                    <button className="button button-secondary" type="button" onClick={download}>
                      <Download size={14} />
                      Export .md
                    </button>
                  </div>
                </div>
                {result.warning && <p className="assistant-warning">{result.warning}</p>}
                {result.truncated && (
                  <p className="assistant-warning">
                    Only the first 100 saved titles were sent for analysis.
                  </p>
                )}
                <pre className="assistant-result">{result.answer}</pre>
              </section>
            )}
          </div>
        )}

        <footer className="assistant-footer">
          <span>
            <ShieldCheckIconFallback /> Private-by-default review
          </span>
          <span>
            Results are guidance; verify external episode counts before changing your records.
          </span>
        </footer>
      </section>
    </div>
  );
}

function ShieldCheckIconFallback() {
  return (
    <span className="assistant-privacy-dot" aria-hidden="true">
      ✓
    </span>
  );
}
