import React, { useMemo } from "react";
import { Award, BarChart3, BookOpen, CheckCheck, Clock3, Film, Flame, Layers3, Sparkles, Star, Tv } from "lucide-react";
import { loadYouTubeStats } from "./YouTubeView.tsx";
import type { Language, MediaEntry, UserPreferences } from "./types.ts";

export interface AnalyticsViewProps {
  library: MediaEntry[];
  lang: Language | string;
  prefs?: UserPreferences;
  onOpenItem: (item: MediaEntry) => void;
  onGoDiscover: () => void;
}

function AnalyticsViewInner({ library, lang, prefs, onOpenItem, onGoDiscover }: AnalyticsViewProps) {
  const isAr = lang === "ar";
  const ytStats = useMemo(() => loadYouTubeStats(), []);

  const movieMins = Number(prefs?.movieMins || 118);
  const tvMins = Number(prefs?.tvMins || 45);
  const animeMins = Number(prefs?.animeMins || 24);
  const mangaMins = Number(prefs?.mangaMins || 7);

  const metrics = useMemo(() => {
    let movies = 0;
    let tv = 0;
    let anime = 0;
    let manga = 0;
    let comic = 0;
    let completed = 0;
    let watching = 0;
    let planned = 0;
    let dropped = 0;
    let episodes = 0;
    let chapters = 0;
    let totalMinutes = 0;
    let scoreSum = 0;
    let scoreCount = 0;
    const genreCounts = new Map<string, number>();
    const monthlyCounts = new Map<string, number>();

    for (const item of library) {
      const type = item.mediaType || item.category || "tv";
      if (type === "movie") movies++;
      else if (type === "anime") anime++;
      else if (type === "manga") manga++;
      else if (type === "comic") comic++;
      else tv++;

      if (item.watchStatus === "completed") completed++;
      else if (item.watchStatus === "watching") watching++;
      else if (item.watchStatus === "planned") planned++;
      else if (item.watchStatus === "dropped") dropped++;

      const units = Number(item.currentEpisode || 0);
      if (type === "manga" || type === "comic") {
        chapters += units;
        totalMinutes += units * mangaMins;
      } else {
        episodes += units;
        if (type === "movie") {
          if (item.watchStatus === "completed" || units > 0) totalMinutes += movieMins;
        } else if (type === "anime") {
          totalMinutes += units * animeMins;
        } else {
          totalMinutes += units * tvMins;
        }
      }

      const sc = Number(item.userScore || item.rating || 0);
      if (sc > 0) {
        scoreSum += sc;
        scoreCount++;
      }

      for (const g of item.genres || []) {
        const clean = (typeof g === "string" ? g : String(g?.name || "")).trim();
        if (clean) genreCounts.set(clean, (genreCounts.get(clean) || 0) + 1);
      }

      if (item.updatedAt) {
        const ym = String(item.updatedAt).slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(ym)) {
          monthlyCounts.set(ym, (monthlyCounts.get(ym) || 0) + 1);
        }
      }
    }

    const mediaHours = Math.round(totalMinutes / 60);
    const ytHours = Number(ytStats?.estHours || 0);
    const grandTotalHours = mediaHours + ytHours;
    const totalDays = (grandTotalHours / 24).toFixed(1);
    const completionRate = library.length ? Math.round((completed / library.length) * 100) : 0;
    const avgScore = scoreCount ? (scoreSum / scoreCount).toFixed(1) : "—";
    const topGenres = [...genreCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
    const recentMonths = [...monthlyCounts.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-6);
    const topRated = [...library]
      .filter((x) => Number(x.userScore || x.rating || 0) > 0)
      .sort((a, b) => Number(b.userScore || b.rating || 0) - Number(a.userScore || a.rating || 0))
      .slice(0, 6);

    const badges = [
      { id: "first", unlocked: library.length >= 1, title: isAr ? "بداية الرحلة" : "First Step", desc: isAr ? "أضفت أول عمل لمكتبتك" : "Added your first title" },
      { id: "ten", unlocked: completed >= 10, title: isAr ? "مُنجز محترف" : "Finisher", desc: isAr ? "أكملت 10 أعمال أو أكثر" : "Completed 10+ titles" },
      { id: "eps100", unlocked: episodes + chapters >= 100, title: isAr ? "ماراثون 100+" : "100+ Club", desc: isAr ? "تجاوزت 100 حلقة أو فصل" : "Logged 100+ episodes/chapters" },
      { id: "reader", unlocked: manga + comic >= 1, title: isAr ? "قارئ مانجا وكوميكس" : "Manga & Comic Reader", desc: isAr ? "أضفت مانجا أو كوميكس لمكتبتك" : "Tracked manga or comics" },
      { id: "poly", unlocked: [movies, tv, anime].filter((v) => v > 0).length >= 3, title: isAr ? "متذوق شامل" : "All-Rounder", desc: isAr ? "تشاهد أفلام ومسلسلات وأنمي" : "Movies, TV & Anime fan" }
    ];

    return {
      movies, tv, anime, manga, comic,
      completed, watching, planned, dropped,
      episodes, chapters, mediaHours, ytHours, grandTotalHours, totalDays,
      completionRate, avgScore, topGenres, recentMonths, topRated, badges
    };
  }, [library, ytStats, movieMins, tvMins, animeMins, mangaMins, isAr]);

  return (
    <div className="page-view">
      <div className="page-heading-block">
        <div>
          <p className="eyebrow"><BarChart3 size={13} /> {isAr ? "تحليلات حقيقية من مكتبتك" : "REAL-DATA WATCH ANALYTICS"}</p>
          <h1>{isAr ? "إحصاءاتك الشاملة" : "Your Real Watch Analytics"}<span>.</span></h1>
          <p className="welcome-sub">
            {isAr
              ? "إحصاءات دقيقة مبنية على بياناتك الحقيقية في الأفلام والمسلسلات والأنمي والمانجا والكوميكس ويوتيوب."
              : "Real metrics calculated directly from your Movies, TV, Anime, Manga, Comics, and YouTube logs."}
          </p>
        </div>
      </div>

      <section className="stats-grid">
        <div className="stat-card">
          <span className="stat-icon stat-purple"><Clock3 size={18} /></span>
          <span className="stat-label">{isAr ? "إجمالي ساعات الترفيه" : "Total Watch & Read Time"}</span>
          <strong>{metrics.grandTotalHours}h</strong>
          <small>
            {isAr ? `حوالي ${metrics.totalDays} يوم` : `~${metrics.totalDays} days`}
            {metrics.ytHours > 0 ? ` (+${metrics.ytHours}h YT)` : ""}
          </small>
        </div>
        <div className="stat-card">
          <span className="stat-icon stat-green"><CheckCheck size={18} /></span>
          <span className="stat-label">{isAr ? "نسبة الإكمال الفعلية" : "Completion Rate"}</span>
          <strong>{metrics.completionRate}%</strong>
          <small>{metrics.completed} / {library.length} {isAr ? "عمل مكتمل" : "completed"}</small>
        </div>
        <div className="stat-card">
          <span className="stat-icon stat-blue"><Flame size={18} /></span>
          <span className="stat-label">{isAr ? "الحلقات والفصول" : "Episodes & Chapters"}</span>
          <strong>{metrics.episodes + metrics.chapters}</strong>
          <small>{metrics.episodes} {isAr ? "حلقة" : "ep"} · {metrics.chapters} {isAr ? "فصل" : "ch"}</small>
        </div>
        <div className="stat-card">
          <span className="stat-icon stat-amber"><Star size={18} /></span>
          <span className="stat-label">{isAr ? "متوسط تقييمك" : "Average Score"}</span>
          <strong>{metrics.avgScore}</strong>
          <small>{isAr ? "من 10" : "out of 10"}</small>
        </div>
      </section>

      <section className="bottom-dashboard-grid" style={{ marginTop: "18px" }}>
        <div className="mini-panel">
          <div className="mini-panel-heading">
            <div>
              <p className="eyebrow">{isAr ? "توزيع الأنواع" : "FORMAT DISTRIBUTION"}</p>
              <h3>{isAr ? "أفلام، مسلسلات، أنمي، مانجا وكوميكس" : "All Formats"}</h3>
            </div>
            <Layers3 size={18} />
          </div>
          {[
            { id: "movie", icon: Film, label: isAr ? "أفلام" : "Movies", value: metrics.movies },
            { id: "tv", icon: Tv, label: isAr ? "مسلسلات" : "TV Series", value: metrics.tv },
            { id: "anime", icon: Sparkles, label: isAr ? "أنمي" : "Anime", value: metrics.anime },
            { id: "manga", icon: BookOpen, label: isAr ? "مانجا" : "Manga", value: metrics.manga },
            { id: "comic", icon: BookOpen, label: isAr ? "كوميكس" : "Comics", value: metrics.comic }
          ].map((row) => (
            <div className="distribution-row" key={row.id} style={{ cursor: "default" }}>
              <span style={{ display: "flex", alignItems: "center", gap: "6px" }}><row.icon size={14} /> {row.label}</span>
              <div className="distribution-track">
                <span style={{ width: `${library.length ? (row.value / library.length) * 100 : 0}%` }} />
              </div>
              <b>{row.value}</b>
            </div>
          ))}
        </div>

        <div className="mini-panel">
          <div className="mini-panel-heading">
            <div>
              <p className="eyebrow">{isAr ? "بصمة ذوقك" : "GENRE DNA"}</p>
              <h3>{isAr ? "أكثر التصنيفات الحقيقية في مكتبتك" : "Top Genres in Your Library"}</h3>
            </div>
            <Sparkles size={18} />
          </div>
          {metrics.topGenres.length > 0 ? (
            metrics.topGenres.map(([genre, count]) => (
              <div className="distribution-row" key={genre} style={{ cursor: "default" }}>
                <span>{genre}</span>
                <div className="distribution-track">
                  <span style={{ width: `${(count / metrics.topGenres[0][1]) * 100}%` }} />
                </div>
                <b>{count}</b>
              </div>
            ))
          ) : (
            <div className="mini-empty">
              {isAr ? "أضف أعمالاً لمكتبتك لتحليل تصنيفاتك المفضلة تلقائياً." : "Add titles to analyze your top genres."}
              <div style={{ marginTop: "10px" }}>
                <button type="button" className="button button-primary" onClick={onGoDiscover}>
                  {isAr ? "استكشف الأعمال" : "Discover Titles"}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {metrics.recentMonths.length > 0 && (
        <section className="mini-panel" style={{ marginTop: "18px" }}>
          <div className="mini-panel-heading">
            <div>
              <p className="eyebrow">{isAr ? "النشاط الشهري" : "MONTHLY ACTIVITY"}</p>
              <h3>{isAr ? "حجم تحديثات مكتبتك خلال الأشهر الأخيرة" : "Recent Monthly Activity"}</h3>
            </div>
            <BarChart3 size={18} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${metrics.recentMonths.length}, 1fr)`, gap: "10px", alignItems: "end", minHeight: "110px", paddingTop: "10px" }}>
            {metrics.recentMonths.map(([month, count]) => {
              const maxM = Math.max(...metrics.recentMonths.map((m) => m[1]), 1);
              const pct = Math.max(12, Math.round((count / maxM) * 100));
              return (
                <div key={month} style={{ display: "grid", gap: "6px", justifyItems: "center" }}>
                  <span style={{ fontSize: "0.76rem", fontWeight: 700 }}>{count}</span>
                  <div style={{ width: "100%", maxWidth: "44px", height: "72px", background: "rgba(255,255,255,0.06)", borderRadius: "8px", display: "flex", alignItems: "flex-end", overflow: "hidden" }}>
                    <div style={{ width: "100%", height: `${pct}%`, background: "linear-gradient(180deg, var(--accent, #7c5cff), #38bdf8)", borderRadius: "8px" }} />
                  </div>
                  <span style={{ fontSize: "0.72rem", opacity: 0.7 }}>{month}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="content-section" style={{ marginTop: "20px" }}>
        <div className="section-title-row">
          <div>
            <p className="eyebrow"><Award size={13} /> {isAr ? "الإنجازات" : "MILESTONES"}</p>
            <h2>{isAr ? "شارات المشاهدة والقراءة" : "Your Badges"}</h2>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: "12px" }}>
          {metrics.badges.map((b) => (
            <div
              key={b.id}
              style={{
                padding: "14px",
                borderRadius: "14px",
                border: b.unlocked ? "1px solid rgba(52,211,153,0.45)" : "1px solid rgba(255,255,255,0.08)",
                background: b.unlocked ? "rgba(52,211,153,0.1)" : "rgba(255,255,255,0.03)",
                opacity: b.unlocked ? 1 : 0.55
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", fontWeight: 700, marginBottom: "4px" }}>
                <Award size={16} style={{ color: b.unlocked ? "#34d399" : "inherit" }} />
                <span>{b.title}</span>
              </div>
              <div style={{ fontSize: "0.78rem", opacity: 0.8 }}>{b.desc}</div>
            </div>
          ))}
        </div>
      </section>

      {metrics.topRated.length > 0 && (
        <section className="content-section" style={{ marginTop: "20px" }}>
          <div className="section-title-row">
            <div>
              <p className="eyebrow"><Star size={13} /> {isAr ? "الأعلى تقييماً" : "HIGHEST RATED"}</p>
              <h2>{isAr ? "أفضل ما شاهدت وقرأت" : "Your Top Picks"}</h2>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: "10px" }}>
            {metrics.topRated.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onOpenItem(item)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "12px",
                  borderRadius: "12px",
                  border: "1px solid rgba(255,255,255,0.1)",
                  background: "rgba(255,255,255,0.04)",
                  color: "inherit",
                  textAlign: "start",
                  cursor: "pointer"
                }}
              >
                <span style={{ fontWeight: 600, fontSize: "0.88rem", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.title}</span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", color: "#fbbf24", fontWeight: 700, fontSize: "0.84rem", flexShrink: 0 }}>
                  <Star size={13} fill="currentColor" /> {Number(item.userScore || item.rating).toFixed(1)}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export default React.memo(AnalyticsViewInner);
