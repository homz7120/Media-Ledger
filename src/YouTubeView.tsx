import React, { useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { BarChart3, Clock3, Compass, ExternalLink, Flame, Play, Sparkles, Trash2, Upload, Youtube } from "lucide-react";
import type { Language, MediaEntry } from "./types.ts";

export const YOUTUBE_DATA_STORAGE = "media_ledger_youtube_stats_v1";

interface TopicRule {
  id: string;
  labelAr: string;
  labelEn: string;
  re: RegExp;
}

interface YouTubeHistoryEntry {
  title: string;
  channel: string;
  url: string;
  time: string;
}

interface YouTubeCountItem {
  name: string;
  count: number;
}

interface YouTubeTopicItem {
  id: string;
  count: number;
}

export interface YouTubeStats {
  importedAt: string;
  totalVideos: number;
  estHours: number;
  peakHour: number;
  topChannels: YouTubeCountItem[];
  topTopics: YouTubeTopicItem[];
  recent: YouTubeHistoryEntry[];
}

interface RawTakeoutItem {
  title?: string;
  titleUrl?: string;
  subtitles?: Array<{ name?: string }>;
  time?: string;
}

const TOPIC_RULES: TopicRule[] = [
  { id: "anime", labelAr: "أنمي ومانجا", labelEn: "Anime & Manga", re: /\b(anime|manga|manhwa|one piece|naruto|jujutsu|bleach|demon slayer|crunchyroll|amv|ost|أنمي|مانجا|مانهوا)\b/i },
  { id: "gaming", labelAr: "ألعاب وبثوث", labelEn: "Gaming", re: /\b(gameplay|walkthrough|minecraft|elden ring|fortnite|valorant|ps5|xbox|nintendo|speedrun|boss|gaming|قيم|ألعاب|ماينكرافت|فيفا|بث)\b/i },
  { id: "tech", labelAr: "تقنية وبرمجة", labelEn: "Tech & Coding", re: /\b(iphone|android|review|coding|programming|ai|chatgpt|gemini|linux|pc build|gpu|tech|تقنية|برمجة|مراجعة|ذكاء اصطناعي)\b/i },
  { id: "movies", labelAr: "أفلام ومسلسلات", labelEn: "Movies & TV", re: /\b(trailer|recap|movie|film|series|netflix|ending explained|cinema|ملخص فيلم|فيلم|مسلسل|مراجعة فيلم)\b/i },
  { id: "education", labelAr: "تعليم وثقافة", labelEn: "Education & Docs", re: /\b(documentary|history|science|explained|tutorial|course|how to|physics|وثائقي|شرح|تاريخ|علم|تعلم|دورة)\b/i },
  { id: "podcast", labelAr: "بودكاست وحوارات", labelEn: "Podcasts & Talks", re: /\b(podcast|interview|episode|talk|بودكاست|فنجان|ثمانية|مقابلة|حوار|قصة)\b/i },
  { id: "music", labelAr: "موسيقى وصوتيات", labelEn: "Music", re: /\b(official video|lyrics|music|album|ost|cover|remix|أغنية|موسيقى|شيلة)\b/i },
  { id: "sports", labelAr: "رياضة وكرة قدم", labelEn: "Sports", re: /\b(football|soccer|highlights|goals|ufc|nba|match|أهداف|ملخص مباراة|دوري|كرة القدم)\b/i }
];

function classifyVideoTopic(title: string, channel: string): string {
  const blob = `${title || ""} ${channel || ""}`;
  for (const rule of TOPIC_RULES) {
    if (rule.re.test(blob)) return rule.id;
  }
  return "general";
}

function parseYouTubeTakeout(text: string): YouTubeStats {
  const trimmed = text.trim();
  let entries: YouTubeHistoryEntry[] = [];

  if (trimmed.startsWith("[")) {
    const raw = JSON.parse(trimmed) as RawTakeoutItem[];
    entries = raw
      .filter((x) => x && (x.titleUrl || x.title))
      .map((x) => ({
        title: String(x.title || "").replace(/^Watched\s+/i, "").replace(/^شاهدت\s+/i, "").trim(),
        channel: x.subtitles?.[0]?.name || "",
        url: x.titleUrl || "",
        time: x.time || ""
      }));
  } else {
    // Support Google Takeout watch-history.html
    const matches = [...trimmed.matchAll(/<a href="(https:\/\/www\.youtube\.com\/watch\?v=[^"]+)">([^<]+)<\/a>/gi)];
    entries = matches.map((m) => ({
      title: m[2].trim(),
      channel: "",
      url: m[1],
      time: ""
    }));
  }

  const totalVideos = entries.length;
  const estHours = Math.round((totalVideos * 11) / 60); // realistic ~11 min avg per YouTube video
  const channelCounts = new Map<string, number>();
  const topicCounts = new Map<string, number>();
  const hourBuckets = new Array<number>(24).fill(0);

  for (const e of entries) {
    if (e.channel) channelCounts.set(e.channel, (channelCounts.get(e.channel) || 0) + 1);
    const topic = classifyVideoTopic(e.title, e.channel);
    topicCounts.set(topic, (topicCounts.get(topic) || 0) + 1);
    if (e.time) {
      const d = new Date(e.time);
      if (!Number.isNaN(d.getTime())) hourBuckets[d.getHours()]++;
    }
  }

  const topChannels = [...channelCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, count]) => ({ name, count }));

  const topTopics = [...topicCounts.entries()]
    .filter(([id]) => id !== "general")
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([id, count]) => ({ id, count }));

  let peakHour = 21;
  let maxH = -1;
  hourBuckets.forEach((v, h) => {
    if (v > maxH) {
      maxH = v;
      peakHour = h;
    }
  });

  return {
    importedAt: new Date().toISOString(),
    totalVideos,
    estHours,
    peakHour,
    topChannels,
    topTopics,
    recent: entries.slice(0, 12)
  };
}

export function loadYouTubeStats(): YouTubeStats | null {
  try {
    return JSON.parse(localStorage.getItem(YOUTUBE_DATA_STORAGE) || "null") as YouTubeStats | null;
  } catch {
    return null;
  }
}

export interface YouTubeViewProps {
  lang: Language | string;
  library: MediaEntry[];
}

function YouTubeViewInner({ lang, library }: YouTubeViewProps) {
  const isAr = lang === "ar";
  const [ytStats, setYtStats] = useState<YouTubeStats | null>(() => loadYouTubeStats());
  const [channelInput, setChannelInput] = useState("");
  const [error, setError] = useState("");

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    try {
      const text = await file.text();
      const parsed = parseYouTubeTakeout(text);
      if (!parsed.totalVideos) {
        setError(isAr ? "لم يتم العثور على مقاطع في الملف. تأكد من اختيار watch-history.json أو watch-history.html من Google Takeout." : "No watch history entries found in file.");
        return;
      }
      localStorage.setItem(YOUTUBE_DATA_STORAGE, JSON.stringify(parsed));
      setYtStats(parsed);
    } catch {
      setError(isAr ? "تعذر تحليل ملف سجل يوتيوب." : "Could not parse YouTube history file.");
    }
  };

  const handleQuickChannelAdd = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const name = channelInput.trim();
    if (!name) return;
    const base: YouTubeStats = ytStats || {
      importedAt: new Date().toISOString(),
      totalVideos: 0,
      estHours: 0,
      peakHour: 21,
      topChannels: [],
      topTopics: [],
      recent: []
    };
    const exists = base.topChannels.some((c) => c.name.toLowerCase() === name.toLowerCase());
    if (!exists) {
      const next: YouTubeStats = {
        ...base,
        topChannels: [{ name, count: 1 }, ...base.topChannels].slice(0, 12)
      };
      localStorage.setItem(YOUTUBE_DATA_STORAGE, JSON.stringify(next));
      setYtStats(next);
    }
    setChannelInput("");
  };

  const handleClear = () => {
    localStorage.removeItem(YOUTUBE_DATA_STORAGE);
    setYtStats(null);
  };

  // Smart YouTube video suggestions combining YouTube direction + Media Ledger library
  const suggestions = useMemo(() => {
    const picks: Array<{ title: string; reason: string; url: string }> = [];
    const topicLookup: Record<string, TopicRule> = Object.fromEntries(TOPIC_RULES.map((r) => [r.id, r]));

    for (const t of (ytStats?.topTopics || []).slice(0, 3)) {
      const rule = topicLookup[t.id];
      if (!rule) continue;
      const q = isAr ? `${rule.labelAr} أفضل مقاطع 2026` : `best ${rule.labelEn} videos 2026`;
      picks.push({
        title: isAr ? `مقاطع مقترحة في: ${rule.labelAr}` : `Top picks in ${rule.labelEn}`,
        reason: isAr ? `بناءً على ${t.count} مقطع شاهدته في هذا التوجه` : `Based on ${t.count} videos you watched`,
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
      });
    }

    for (const ch of (ytStats?.topChannels || []).slice(0, 3)) {
      picks.push({
        title: isAr ? `أحدث مقاطع قناة ${ch.name}` : `Latest from ${ch.name}`,
        reason: isAr ? `من أكثر قنواتك مشاهدة (${ch.count} مقطع)` : `One of your top channels (${ch.count} videos)`,
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(ch.name)}`
      });
    }

    for (const item of (library || []).filter((x) => x.watchStatus === "watching").slice(0, 3)) {
      const q = `${item.title} analysis review`;
      picks.push({
        title: isAr ? `تحليل ومراجعة: ${item.title}` : `Analysis & breakdown: ${item.title}`,
        reason: isAr ? "مرتبط بعمل تتابعه حالياً في مكتبتك" : "Related to a title you're currently watching",
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
      });
    }

    return picks.slice(0, 8);
  }, [ytStats, library, isAr]);

  const topicLookup: Record<string, TopicRule> = Object.fromEntries(TOPIC_RULES.map((r) => [r.id, r]));

  return (
    <div className="page-view">
      <div className="page-heading-block">
        <div>
          <p className="eyebrow" style={{ color: "#f87171" }}><Youtube size={14} /> YOUTUBE INSIGHTS</p>
          <h1>{isAr ? "مساحة يوتيوب والتحليلات" : "YouTube Hub & Watch Insights"}<span>.</span></h1>
          <p className="welcome-sub">
            {isAr
              ? "تبويب مستقل لتحليل ساعات مشاهدتك على يوتيوب، ومعرفة توجه المحتوى الذي تتابعه، واقتراح مقاطع تناسب ذوقك."
              : "A dedicated space to analyze your YouTube watch hours, content direction, top channels, and tailored video suggestions."}
          </p>
        </div>
        {ytStats && (
          <button type="button" className="button button-secondary" onClick={handleClear}>
            <Trash2 size={15} />
            <span>{isAr ? "فصل البيانات" : "Clear Data"}</span>
          </button>
        )}
      </div>

      <section className="mini-panel" style={{ marginBottom: "18px" }}>
        <div className="mini-panel-heading">
          <div>
            <p className="eyebrow">{isAr ? "ربط سجل يوتيوب" : "CONNECT YOUTUBE HISTORY"}</p>
            <h3>{isAr ? "ارفع سجل مشاهدتك أو أضف قنواتك المفضلة" : "Import Google Takeout History or Add Favorite Channels"}</h3>
          </div>
          <Youtube size={20} style={{ color: "#ef4444" }} />
        </div>
        <p style={{ fontSize: "0.84rem", opacity: 0.82, lineHeight: 1.6, margin: "0 0 12px" }}>
          {isAr
            ? "للحصول على ساعات المشاهدة الحقيقية وتوجهك الدقيق: حمّل ملف watch-history.json (أو HTML) من takeout.google.com → YouTube ثم ارفعه هنا (يُحفظ على جهازك بخصوصية تامة 100%)."
            : "For real watch hours and content direction: export watch-history.json (or HTML) from takeout.google.com → YouTube and drop it here (processed 100% privately in your browser)."}
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "center" }}>
          <label className="button button-primary" style={{ cursor: "pointer" }}>
            <Upload size={15} />
            <span>{isAr ? "رفع سجل يوتيوب (JSON / HTML)" : "Upload YouTube History (JSON / HTML)"}</span>
            <input type="file" accept=".json,.html,application/json,text/html" onChange={handleUpload} style={{ display: "none" }} />
          </label>
          <form onSubmit={handleQuickChannelAdd} style={{ display: "flex", gap: "8px", flex: 1, minWidth: "220px" }}>
            <input
              type="text"
              value={channelInput}
              onChange={(e) => setChannelInput(e.target.value)}
              placeholder={isAr ? "أو أضف اسم قناة تتابعها..." : "Or add a favorite channel name..."}
              style={{
                flex: 1,
                padding: "9px 12px",
                borderRadius: "10px",
                border: "1px solid rgba(255,255,255,0.14)",
                background: "rgba(255,255,255,0.05)",
                color: "inherit"
              }}
            />
            <button type="submit" className="button button-secondary">
              <span>{isAr ? "إضافة قناة" : "Add Channel"}</span>
            </button>
          </form>
        </div>
        {error && <p className="inline-error" style={{ marginTop: "10px" }}>{error}</p>}
      </section>

      {ytStats && (
        <>
          <section className="stats-grid" style={{ marginBottom: "18px" }}>
            <div className="stat-card">
              <span className="stat-icon stat-purple"><Clock3 size={18} /></span>
              <span className="stat-label">{isAr ? "ساعات يوتيوب التقديرية" : "Est. YouTube Hours"}</span>
              <strong>{ytStats.estHours}h</strong>
              <small>{isAr ? `حوالي ${(ytStats.estHours / 24).toFixed(1)} يوم` : `~${(ytStats.estHours / 24).toFixed(1)} days`}</small>
            </div>
            <div className="stat-card">
              <span className="stat-icon stat-blue"><Play size={17} /></span>
              <span className="stat-label">{isAr ? "المقاطع المشاهدة" : "Videos Watched"}</span>
              <strong>{ytStats.totalVideos.toLocaleString()}</strong>
              <small>{isAr ? "من سجل المشاهدة" : "from watch history"}</small>
            </div>
            <div className="stat-card">
              <span className="stat-icon stat-amber"><Flame size={18} /></span>
              <span className="stat-label">{isAr ? "وقت الذروة" : "Peak Watch Hour"}</span>
              <strong>{String(ytStats.peakHour).padStart(2, "0")}:00</strong>
              <small>{isAr ? "أكثر ساعة تشاهد فيها" : "most active hour"}</small>
            </div>
            <div className="stat-card">
              <span className="stat-icon stat-green"><BarChart3 size={18} /></span>
              <span className="stat-label">{isAr ? "أبرز توجه لك" : "Top Direction"}</span>
              <strong style={{ fontSize: "1.1rem" }}>
                {ytStats.topTopics?.[0]
                  ? (isAr ? topicLookup[ytStats.topTopics[0].id]?.labelAr : topicLookup[ytStats.topTopics[0].id]?.labelEn)
                  : (isAr ? "متنوع" : "Diverse")}
              </strong>
              <small>{isAr ? "تحليل المحتوى التلقائي" : "auto-classified"}</small>
            </div>
          </section>

          <section className="bottom-dashboard-grid" style={{ marginBottom: "20px" }}>
            <div className="mini-panel">
              <div className="mini-panel-heading">
                <div>
                  <p className="eyebrow">{isAr ? "المحتوى الذي تتوجه له" : "CONTENT DIRECTION"}</p>
                  <h3>{isAr ? "توزيع اهتماماتك على يوتيوب" : "Your YouTube Interests"}</h3>
                </div>
                <Compass size={18} />
              </div>
              {ytStats.topTopics?.length ? (
                ytStats.topTopics.map((t) => {
                  const rule = topicLookup[t.id];
                  return (
                    <div className="distribution-row" key={t.id} style={{ cursor: "default" }}>
                      <span>{isAr ? rule?.labelAr || t.id : rule?.labelEn || t.id}</span>
                      <div className="distribution-track">
                        <span style={{ width: `${(t.count / ytStats.topTopics[0].count) * 100}%` }} />
                      </div>
                      <b>{t.count}</b>
                    </div>
                  );
                })
              ) : (
                <div className="mini-empty">{isAr ? "ارفع ملف السجل لتحليل توجهاتك." : "Upload watch history to detect topics."}</div>
              )}
            </div>

            <div className="mini-panel">
              <div className="mini-panel-heading">
                <div>
                  <p className="eyebrow">{isAr ? "القنوات المفضلة" : "TOP CHANNELS"}</p>
                  <h3>{isAr ? "أكثر القنوات مشاهدة" : "Most Watched Channels"}</h3>
                </div>
                <Youtube size={18} />
              </div>
              {ytStats.topChannels?.length ? (
                ytStats.topChannels.slice(0, 7).map((ch) => (
                  <div className="distribution-row" key={ch.name} style={{ cursor: "default" }}>
                    <span>{ch.name}</span>
                    <div className="distribution-track">
                      <span style={{ width: `${(ch.count / ytStats.topChannels[0].count) * 100}%` }} />
                    </div>
                    <b>{ch.count}</b>
                  </div>
                ))
              ) : (
                <div className="mini-empty">{isAr ? "لم تُسجّل قنوات بعد." : "No channels yet."}</div>
              )}
            </div>
          </section>
        </>
      )}

      <section className="content-section">
        <div className="section-title-row">
          <div>
            <p className="eyebrow"><Sparkles size={13} /> {isAr ? "مقاطع مقترحة لك" : "SUGGESTED FOR YOU"}</p>
            <h2>{isAr ? "اقتراحات يوتيوب حسب ذوقك ومكتبتك" : "Recommended YouTube Topics & Videos"}</h2>
          </div>
        </div>
        {suggestions.length > 0 ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: "12px" }}>
            {suggestions.map((s, idx) => (
              <a
                key={idx}
                href={s.url}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: "grid",
                  gap: "6px",
                  padding: "14px",
                  borderRadius: "14px",
                  border: "1px solid rgba(255,255,255,0.1)",
                  background: "rgba(255,255,255,0.04)",
                  color: "inherit",
                  textDecoration: "none"
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", fontWeight: 700, fontSize: "0.9rem" }}>
                  <span>{s.title}</span>
                  <ExternalLink size={14} style={{ opacity: 0.7, flexShrink: 0 }} />
                </div>
                <span style={{ fontSize: "0.78rem", opacity: 0.75 }}>{s.reason}</span>
              </a>
            ))}
          </div>
        ) : (
          <div className="mini-empty">
            {isAr
              ? "ارفع سجل يوتيوب أو أضف أعمالاً لمكتبتك لتظهر لك اقتراحات مقاطع مخصصة هنا."
              : "Upload your YouTube history or add titles to your library to unlock personalized video suggestions."}
          </div>
        )}
      </section>
    </div>
  );
}

export default React.memo(YouTubeViewInner);
