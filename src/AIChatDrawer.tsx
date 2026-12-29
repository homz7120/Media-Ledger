import React, { useMemo, useRef, useState } from "react";
import {
  Activity,
  Bot,
  Check,
  LoaderCircle,
  Send,
  ShieldCheck,
  Sparkles,
  Terminal,
  WandSparkles,
  Wrench,
  X
} from "lucide-react";
import { buildSystemMonitorReport, parseLocalAICommand } from "./aiController.ts";
import { buildUserTasteProfile } from "./tasteProfile.ts";
import type { AIAction, CatalogMediaItem, HealthStatusLike, Language, MediaEntry } from "./types.ts";
import { useModalBehavior } from "./useModalBehavior.ts";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  actionsCount?: number;
}

interface AuditLogEntry {
  id: string;
  time: string;
  text: string;
}

interface AIChatApiResponse {
  actions?: AIAction[];
  reply?: string;
}

export interface AIChatDrawerProps {
  open: boolean;
  onClose: () => void;
  lang?: Language | string;
  library?: MediaEntry[];
  pool?: CatalogMediaItem[];
  liveRecs?: CatalogMediaItem[];
  activeNav?: string;
  searchTerm?: string;
  health?: HealthStatusLike;
  onExecuteActions?: (actions: AIAction[]) => string[];
}

export default function AIChatDrawer({
  open,
  onClose,
  lang = "ar",
  library = [],
  pool = [],
  liveRecs = [],
  activeNav = "home",
  searchTerm = "",
  health = {},
  onExecuteActions
}: AIChatDrawerProps) {
  useModalBehavior(open, onClose);
  const isAr = lang === "ar";
  const resolvedLang: Language = isAr ? "ar" : "en";
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionLog, setActionLog] = useState<AuditLogEntry[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: "welcome",
      role: "assistant",
      text:
        lang === "ar"
          ? "مرحباً بك في **المساعد الذكي الشخصي**. أقرأ مكتبتك وكل ما شاهدته لأقترح عليك ما يناسب ذوقك، وأحلّل تصنيفاتك، وأعدّل الحلقات والمكتبة مباشرة. جرّب أحد الأزرار السريعة أو اسألني أي شيء!"
          : "Welcome to your **Personalized AI Supervisor**. I analyze your real watch history and library to recommend titles tailored to your taste, inspect your profile, and update episodes directly.",
      actionsCount: 0
    }
  ]);

  const listRef = useRef<HTMLDivElement | null>(null);

  const tasteProfile = useMemo(() => buildUserTasteProfile(library), [library]);

  const monitor = useMemo(
    () =>
      buildSystemMonitorReport({
        library,
        activeNav,
        lang: resolvedLang,
        searchTerm,
        health
      }),
    [library, activeNav, resolvedLang, searchTerm, health]
  );

  const quickCommands = useMemo(() => {
    const watching = library.filter((x) => x.watchStatus === "watching").slice(0, 2);
    if (isAr) {
      return [
        { id: "suggest", label: "🎯 اقترح لي عملاً يشبه ما شاهدته", prompt: "اقترح لي شي أشوفه الليلة بناءً على ذوقي" },
        { id: "taste", label: "🧠 حلل ذوقي في المشاهدة", prompt: "حلل ذوقي في المشاهدة وأقوى تصنيفاتي" },
        ...watching.map((w, i) => ({
          id: `ep-${i}`,
          label: `+1 ${w.mediaType === "manga" || w.mediaType === "comic" ? "فصل" : "حلقة"} لـ ${w.title}`,
          prompt: `زد حلقة لـ ${w.title}`
        })),
        { id: "rec3", label: "+ أضف أفضل 3 توصيات لذوقي", prompt: "أضف أفضل 3 توصيات إلى مكتبتي" },
        { id: "autofix", label: "🔧 فحص وإصلاح أخطاء المكتبة", prompt: "أصلح أخطاء المكتبة تلقائياً" }
      ];
    }
    return [
      { id: "suggest", label: "🎯 Recommend something for my taste", prompt: "What should I watch tonight based on what I watched?" },
      { id: "taste", label: "🧠 Analyze my watch taste", prompt: "Analyze my taste profile and top genres" },
      ...watching.map((w, i) => ({
        id: `ep-${i}`,
        label: `+1 ${w.mediaType === "manga" || w.mediaType === "comic" ? "Ch" : "Ep"} to ${w.title}`,
        prompt: `Add 1 episode to ${w.title}`
      })),
      { id: "rec3", label: "+ Add top 3 picks to watchlist", prompt: "Add top 3 recommendations to my library" },
      { id: "autofix", label: "🔧 Auto-fix library counters", prompt: "Auto-fix library counters and totals" }
    ];
  }, [library, isAr]);

  if (!open) return null;

  const sendPrompt = async (rawPrompt?: string) => {
    const promptText = String(rawPrompt ?? input).trim();
    if (!promptText || busy) return;
    if (!rawPrompt) setInput("");

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: "user", text: promptText };
    setMessages((prev) => [...prev, userMsg]);
    setBusy(true);

    // 1. Run local deterministic command parser first so modifications always work immediately
    const localPlan = parseLocalAICommand(promptText, {
      library,
      pool,
      liveRecs,
      lang: resolvedLang,
      activeNav,
      searchTerm,
      health
    });

    let executedActions: AIAction[] = localPlan.actions || [];
    let replyText = localPlan.reply;

    try {
      const response = await fetch("/api/ai-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          message: promptText,
          lang,
          activeNav,
          tasteProfile: {
            topGenres: tasteProfile.topGenres,
            topFormats: tasteProfile.topFormats,
            favoriteTitles: tasteProfile.favoriteTitles.map((f) => ({
              title: f.title,
              mediaType: f.mediaType,
              score: f.score
            }))
          },
          library: library.slice(0, 80).map((x) => ({
            id: x.id,
            title: x.title,
            mediaType: x.mediaType,
            watchStatus: x.watchStatus,
            genres: x.genres || [],
            currentEpisode: x.currentEpisode || 0,
            totalEpisodes: x.totalEpisodes || x.episodes || 0,
            userScore: x.userScore || 0
          }))
        })
      });
      if (response.ok) {
        const data = (await response.json()) as AIChatApiResponse;
        if (Array.isArray(data.actions) && data.actions.length > 0 && executedActions.length === 0) {
          executedActions = data.actions;
        }
        if (data.reply && executedActions.length === 0) {
          replyText = data.reply;
        }
      }
    } catch {
      // Fallback to localPlan which is already computed
    }

    if (executedActions.length > 0 && onExecuteActions) {
      const descriptions = onExecuteActions(executedActions);
      setActionLog((prev) => [
        ...descriptions.map((desc, idx) => ({
          id: `act-${Date.now()}-${idx}`,
          time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
          text: desc
        })),
        ...prev.slice(0, 14)
      ]);
    }

    setMessages((prev) => [
      ...prev,
      {
        id: `a-${Date.now()}`,
        role: "assistant",
        text: replyText,
        actionsCount: executedActions.length
      }
    ]);
    setBusy(false);

    setTimeout(() => {
      if (listRef.current) {
        listRef.current.scrollTop = listRef.current.scrollHeight;
      }
    }, 40);
  };

  return (
    <div
      className="modal-backdrop ai-chat-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        className="ai-chat-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-chat-title"
      >
        <header className="ai-chat-header">
          <div className="assistant-mark">
            <Bot size={20} />
          </div>
          <div className="ai-chat-title-block">
            <div className="ai-chat-badges">
              <span className="eyebrow">
                <Sparkles size={11} /> {isAr ? "صلاحيات كاملة · مراقبة وتعديل" : "FULL ACCESS · MONITOR & MODIFY"}
              </span>
              <span className="ai-permission-pill">
                <ShieldCheck size={11} /> {isAr ? "مفعّل" : "ACTIVE"}
              </span>
            </div>
            <h2 id="ai-chat-title">
              {isAr ? "المساعد الذكي الشامل (AI Supervisor)" : "AI Control & Monitor Chat"}
            </h2>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label={isAr ? "إغلاق المساعد الذكي" : "Close AI Chat"}
          >
            <X size={18} />
          </button>
        </header>

        <section className="ai-monitor-strip" aria-label="Live System Monitor">
          <div className="ai-monitor-item">
            <span>{isAr ? "صحة النظام" : "System Health"}</span>
            <strong className="monitor-ok">
              <Activity size={13} /> {monitor.healthScore}%
            </strong>
          </div>
          <div className="ai-monitor-item">
            <span>{isAr ? "المكتبة" : "Library"}</span>
            <strong>
              {monitor.totalTitles} ({monitor.watchingCount} {isAr ? "تتابعها" : "watching"})
            </strong>
          </div>
          <div className="ai-monitor-item">
            <span>{isAr ? "الحلقات" : "Episodes"}</span>
            <strong>{monitor.episodesLogged}</strong>
          </div>
          <div className="ai-monitor-item">
            <span>{isAr ? "الصفحة الحالية" : "Active View"}</span>
            <strong>{monitor.activeNav.toUpperCase()}</strong>
          </div>
        </section>

        {monitor.anomaliesCount > 0 && (
          <div className="ai-anomaly-banner">
            <span>
              <Wrench size={14} />{" "}
              {isAr
                ? `تم رصد ${monitor.anomaliesCount} ملاحظة في عدادات الحلقات قابلة للإصلاح`
                : `${monitor.anomaliesCount} library counter issue(s) detected`}
            </span>
            <button
              type="button"
              className="button button-primary button-sm"
              onClick={() => sendPrompt(isAr ? "أصلح أخطاء المكتبة تلقائياً" : "Auto-fix library counters")}
            >
              {isAr ? "إصلاح فوري" : "Auto-Fix Now"}
            </button>
          </div>
        )}

        <div className="ai-quick-commands" aria-label="Quick AI Modification Commands">
          {quickCommands.map((cmd) => (
            <button
              key={cmd.id}
              type="button"
              className="ai-quick-chip"
              onClick={() => sendPrompt(cmd.prompt)}
            >
              <WandSparkles size={12} />
              <span>{cmd.label}</span>
            </button>
          ))}
        </div>

        <div className="ai-chat-messages" ref={listRef} aria-live="polite">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`ai-chat-bubble ${msg.role === "user" ? "ai-bubble-user" : "ai-bubble-assistant"}`}
            >
              <div className="ai-bubble-meta">
                <b>{msg.role === "user" ? (isAr ? "أنت" : "You") : "Media Ledger AI"}</b>
                {(msg.actionsCount || 0) > 0 && (
                  <span className="ai-action-executed-badge">
                    <Check size={11} />{" "}
                    {isAr
                      ? `تم تنفيذ ${msg.actionsCount} تعديل`
                      : `${msg.actionsCount} action(s) applied`}
                  </span>
                )}
              </div>
              <div className="ai-bubble-text">{msg.text}</div>
            </div>
          ))}
        </div>

        {actionLog.length > 0 && (
          <div className="ai-audit-log" aria-label="Executed modifications log">
            <div className="ai-audit-head">
              <Terminal size={12} />
              <span>{isAr ? "سجل التعديلات المنفذة مباشرة:" : "Live Modifications Executed:"}</span>
            </div>
            <div className="ai-audit-items">
              {actionLog.slice(0, 3).map((entry) => (
                <div key={entry.id} className="ai-audit-row">
                  <small>{entry.time}</small>
                  <span>{entry.text}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        <form
          className="ai-chat-input-bar"
          onSubmit={(e) => {
            e.preventDefault();
            sendPrompt();
          }}
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              isAr
                ? "اكتب أمراً للتعديل أو المراقبة (مثال: زد حلقة لـ Severance، أضف توصيات، ابحث عن Dune)…"
                : "Type a command to modify or inspect (e.g., Add 1 ep to Severance, Add recommendations)…"
            }
            aria-label={isAr ? "رسالة المساعد الذكي" : "AI Supervisor message"}
          />
          <button
            type="submit"
            className="button button-primary"
            disabled={busy || !input.trim()}
            aria-label={isAr ? "إرسال الأمر" : "Send command"}
          >
            {busy ? <LoaderCircle size={15} className="spin" /> : <Send size={15} />}
            <span>{isAr ? "تنفيذ" : "Run"}</span>
          </button>
        </form>
      </aside>
    </div>
  );
}
