import React, { useEffect, useMemo, useState } from "react";
import { ExternalLink, Newspaper, RotateCcw } from "lucide-react";
import type { Language, MediaEntry } from "./types.ts";

const TYPES: ReadonlyArray<readonly [string, string, string]> = [
  ["all", "الكل", "All media"],
  ["screen", "أفلام ومسلسلات", "Movies & series"],
  ["anime-manga", "أنمي ومانجا", "Anime & manga"],
  ["movie", "أفلام", "Movies"],
  ["tv", "مسلسلات", "Series"],
  ["manga", "مانجا", "Manga"],
  ["anime", "أنمي", "Anime"],
  ["comic", "كوميكس", "Comics"]
];

interface NewsItem {
  id: string;
  source: string;
  title: string;
  url: string;
  publishedAt: string;
  summary: string;
  types: string[];
  comeback?: boolean;
  image?: string | null;
}

interface NewsSourceStatus {
  name: string;
  available: boolean;
}

interface NewsResponse {
  items?: NewsItem[];
  sources?: NewsSourceStatus[];
}

export interface MediaNewsViewProps {
  lang: Language | string;
  library: MediaEntry[];
  initialType?: string;
}

function MediaNewsViewInner({ lang, library, initialType = "all" }: MediaNewsViewProps) {
  const ar = lang === "ar";
  const [type, setType] = useState(initialType);
  const [comeback, setComeback] = useState(false);
  const [personal, setPersonal] = useState(false);
  const [version, refresh] = useState(0);
  const [data, setData] = useState<NewsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    fetch(`/api/news?type=${type}&comeback=${comeback}`, { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        return (await r.json()) as NewsResponse;
      })
      .then(setData)
      .catch(() => { if (!controller.signal.aborted) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [type, comeback, version]);
  const items = useMemo(
    () =>
      (data?.items || []).filter(
        (item) =>
          !personal ||
          library.some((entry) =>
            [entry.title, entry.originalTitle].some(
              (title) => title && title.length > 3 && item.title.toLowerCase().includes(title.toLowerCase())
            )
          )
      ),
    [data, library, personal]
  );
  return <section className="page-view media-hub">
    <div className="page-heading-block"><div><p className="eyebrow"><Newspaper size={16} /> MEDIA WIRE</p><h1>{ar ? "الأخبار والعودة" : "News & returns"}<span>.</span></h1><p>{ar ? "آخر التقارير مع روابط المصادر، لكل أنواع الترفيه." : "The latest reporting, with original sources, across your entertainment."}</p></div></div>
    <div className="category-tabs" aria-label={ar ? "نوع الأخبار" : "News category"}>{TYPES.map(([id, arabic, english]) => <button key={id} type="button" className={`category-tab ${type === id ? "active" : ""}`} aria-pressed={type === id} onClick={() => { setType(id); if (!["all", "manga"].includes(id)) setComeback(false); }}>{ar ? arabic : english}</button>)}</div>
    <div className="hub-controls">
      <label><input type="checkbox" checked={comeback} onChange={(e) => { setComeback(e.target.checked); if (e.target.checked) setType("manga"); }} /> {ar ? "أخبار عودة المانجا من التوقف" : "Manga comeback coverage"}</label>
      <label><input type="checkbox" checked={personal} onChange={(e) => setPersonal(e.target.checked)} /> {ar ? "عناوين مكتبتي فقط" : "My library titles only"}</label>
      <button className="button button-secondary" type="button" onClick={() => refresh((x) => x + 1)}><RotateCcw size={14} />{ar ? "تحديث" : "Refresh"}</button>
    </div>
    {comeback && <p className="hub-note">{ar ? "تقارير عن العودة أو استئناف النشر؛ تحقق من الخبر الأصلي لتأكيد الموعد." : "Reporting on returns and resumed serialization. Check the original article for confirmation and dates."}</p>}
    {loading ? <p role="status">{ar ? "جارٍ تحميل الأخبار…" : "Loading news…"}</p> : error ? <p role="alert">{ar ? "تعذر تحميل الأخبار. أعد المحاولة." : "News could not load. Please retry."}</p> : <>
      {data?.sources?.some((x) => !x.available) && <p role="status" className="hub-note">{ar ? "بعض المصادر غير متاحة: " : "Some sources are unavailable: "}{data.sources.filter((x) => !x.available).map((x) => x.name).join(", ")}</p>}
      {!items.length && <p className="hub-empty">{ar ? "لا توجد أخبار مطابقة في الخلاصات الحالية. جرّب توسيع الفلاتر." : "No matching stories in the current feeds. Try broader filters."}</p>}
      <div className="news-grid">{items.map((item) => <article className="news-card" key={item.id}>
        {item.image && (
          <a href={item.url} target="_blank" rel="noreferrer" className="news-image-link" style={{ display: "block", marginBottom: "10px", borderRadius: "10px", overflow: "hidden", aspectRatio: "16 / 9", background: "rgba(255,255,255,0.04)" }}>
            <img
              src={item.image}
              alt={item.title}
              width={640}
              height={360}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={(e) => { if (e.currentTarget.parentElement) e.currentTarget.parentElement.style.display = "none"; }}
              style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
            />
          </a>
        )}
        <div className="news-meta"><span>{item.source}</span><time dateTime={item.publishedAt}>{new Date(item.publishedAt).toLocaleDateString(ar ? "ar" : "en")}</time></div>
        {item.comeback && <span className="publication-badge hiatus">{ar ? "تغطية العودة" : "Return coverage"}</span>}
        <h2><a href={item.url} target="_blank" rel="noreferrer">{item.title} <ExternalLink size={14} /></a></h2>
        <p>{item.summary}</p><small>{item.types.map((id) => TYPES.find((t) => t[0] === id)?.[ar ? 1 : 2]).join(" · ")}</small>
      </article>)}</div>
      <p className="hub-note">{ar ? "تُحدّث الخلاصات كل 10 دقائق. لغة الخبر هي لغة مصدره." : "Feeds refresh every 10 minutes. Articles retain their source language."}</p>
    </>}
  </section>;
}

export default React.memo(MediaNewsViewInner);
