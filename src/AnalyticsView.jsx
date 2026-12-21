import React, { useMemo } from "react";
import { Award, BarChart3, CheckCheck, Clock3, Film, Flame, Layers3, Sparkles, Star, Tv } from "lucide-react";

export default function AnalyticsView({ library, lang, onOpenItem, onGoDiscover }) {
  const isAr = lang === "ar";

  const metrics = useMemo(() => {
    let movies = 0;
    let tv = 0;
    let anime = 0;
    let completed = 0;
    let watching = 0;
    let planned = 0;
    let episodes = 0;
    let totalMinutes = 0;
    let scoreSum = 0;
    let scoreCount = 0;
    const genreCounts = new Map();

    for (const item of library) {
      const type = item.mediaType || item.category || "tv";
      if (type === "movie") movies++;
      else if (type === "anime") anime++;
      else tv++;

      if (item.watchStatus === "completed") completed++;
      else if (item.watchStatus === "watching") watching++;
      else if (item.watchStatus === "planned") planned++;

      const ep = Number(item.currentEpisode || 0);
      episodes += ep;
      if (type === "movie") {
        if (item.watchStatus === "completed" || ep > 0) totalMinutes += 118;
      } else if (type === "anime") {
        totalMinutes += ep * 24;
      } else {
        totalMinutes += ep * 45;
      }

      const sc = Number(item.userScore || item.rating || 0);
      if (sc > 0) {
        scoreSum += sc;
        scoreCount++;
      }

      for (const g of item.genres || []) {
        const clean = String(g || "").trim();
        if (clean) genreCounts.set(clean, (genreCounts.get(clean) || 0) + 1);
      }
    }

    const totalHours = Math.round(totalMinutes / 60);
    const totalDays = (totalHours / 24).toFixed(1);
    const completionRate = library.length ? Math.round((completed / library.length) * 100) : 0;
    const avgScore = scoreCount ? (scoreSum / scoreCount).toFixed(1) : "—";
    const topGenres = [...genreCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
    const topRated = [...library]
      .filter((x) => Number(x.userScore || x.rating || 0) > 0)
      .sort((a, b) => Number(b.userScore || b.rating || 0) - Number(a.userScore || a.rating || 0))
      .slice(0, 6);

    const badges = [
      { id: "first", unlocked: library.length >= 1, title: isAr ? "بداية الرحلة" : "First Step", desc: isAr ? "أضفت أول عمل لمكتبتك" : "Added your first title" },
      { id: "ten", unlocked: completed >= 10, title: isAr ? "مُنجز محترف" : "Finisher", desc: isAr ? "أكملت 10 أعمال أو أكثر" : "Completed 10+ titles" },
      { id: "eps50", unlocked: episodes >= 50, title: isAr ? "ماراثون الحلقات" : "Binge Watcher", desc: isAr ? "شاهدت 50 حلقة أو أكثر" : "Watched 50+ episodes" },
      { id: "poly", unlocked: movies > 0 && tv > 0 && anime > 0, title: isAr ? "متذوق شامل" : "All-Rounder", desc: isAr ? "تشاهد أفلام ومسلسلات وأنمي" : "Movies, TV & Anime fan" }
    ];

    return { movies, tv, anime, completed, watching, planned, episodes, totalHours, totalDays, completionRate, avgScore, topGenres, topRated, badges };
  }, [library, isAr]);

  return (
    <div className="page-view">
      <div className="page-heading-block">
        <div>
          <p className="eyebrow"><BarChart3 size={13} /> {isAr ? "تحليلات المشاهدة" : "WATCH ANALYTICS"}</p>
          <h1>{isAr ? "إحصاءاتك الشخصية" : "Your Watch Stats"}<span>.</span></h1>
          <p className="welcome-sub">
            {isAr
              ? "ملخص شامل لوقتك في المشاهدة، توزيع المنصات، أكثر التصنيفات التي تحبها، وإنجازاتك."
              : "A complete breakdown of your watch hours, format balance, top genres, and milestones."}
          </p>
        </div>
      </div>

      <section className="stats-grid">
        <div className="stat-card">
          <span className="stat-icon stat-purple"><Clock3 size={18} /></span>
          <span className="stat-label">{isAr ? "وقت المشاهدة التقديري" : "Est. Watch Time"}</span>
          <strong>{metrics.totalHours}h</strong>
          <small>{isAr ? `حوالي ${metrics.totalDays} يوم` : `~${metrics.totalDays} days total`}</small>
        </div>
        <div className="stat-card">
          <span className="stat-icon stat-green"><CheckCheck size={18} /></span>
          <span className="stat-label">{isAr ? "نسبة الإكمال" : "Completion Rate"}</span>
          <strong>{metrics.completionRate}%</strong>
          <small>{metrics.completed} / {library.length} {isAr ? "عمل" : "titles"}</small>
        </div>
        <div className="stat-card">
          <span className="stat-icon stat-blue"><Flame size={18} /></span>
          <span className="stat-label">{isAr ? "الحلقات المسجّلة" : "Episodes Logged"}</span>
          <strong>{metrics.episodes}</strong>
          <small>{metrics.watching} {isAr ? "قيد المشاهدة حالياً" : "currently watching"}</small>
        </div>
        <div className="stat-card">
          <span className="stat-icon stat-amber"><Star size={18} /></span>
          <span className="stat-label">{isAr ? "متوسط التقييم" : "Average Score"}</span>
          <strong>{metrics.avgScore}</strong>
          <small>{isAr ? "من 10" : "out of 10"}</small>
        </div>
      </section>

      <section className="bottom-dashboard-grid" style={{ marginTop: "18px" }}>
        <div className="mini-panel">
          <div className="mini-panel-heading">
            <div>
              <p className="eyebrow">{isAr ? "توزيع المكتبة" : "FORMAT BREAKDOWN"}</p>
              <h3>{isAr ? "أفلام، مسلسلات، وأنمي" : "Movies, Series & Anime"}</h3>
            </div>
            <Layers3 size={18} />
          </div>
          {[
            { id: "movie", icon: Film, label: isAr ? "أفلام" : "Movies", value: metrics.movies },
            { id: "tv", icon: Tv, label: isAr ? "مسلسلات" : "TV Series", value: metrics.tv },
            { id: "anime", icon: Sparkles, label: isAr ? "أنمي" : "Anime", value: metrics.anime }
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
              <p className="eyebrow">{isAr ? "ذوقك المفضّل" : "YOUR TASTE DNA"}</p>
              <h3>{isAr ? "أكثر التصنيفات مشاهدة" : "Top Genres"}</h3>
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
              {isAr ? "أضف أعمالاً لمكتبتك ليتم تحليل تصنيفاتك المفضلة تلقائياً." : "Add titles to your library to analyze your favorite genres."}
              <div style={{ marginTop: "10px" }}>
                <button type="button" className="button button-primary" onClick={onGoDiscover}>
                  {isAr ? "استكشف الأعمال" : "Discover Titles"}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="content-section" style={{ marginTop: "20px" }}>
        <div className="section-title-row">
          <div>
            <p className="eyebrow"><Award size={13} /> {isAr ? "الإنجازات" : "MILESTONES"}</p>
            <h2>{isAr ? "شارات المشاهدة" : "Your Badges"}</h2>
          </div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px" }}>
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
              <h2>{isAr ? "أفضل ما شاهدت" : "Your Top Picks"}</h2>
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
