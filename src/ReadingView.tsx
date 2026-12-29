import React, { useEffect, useState } from "react";
import { BookOpen, ExternalLink, Search, RotateCcw, Star } from "lucide-react";
import { READING_SOURCES, PUBLICATION_LABELS, publicationLabel } from "./readingSources.ts";
import { getRatingBadge } from "./mediaDetails.ts";
import type { Language, MediaEntry } from "./types.ts";

interface ReadingCatalogItem extends MediaEntry {
  chapter?: string | number | null;
  language?: string;
  publishedAt?: string;
}

interface ReadingResponse {
  items?: ReadingCatalogItem[];
  source?: string;
}

export interface ReadingViewProps {
  type?: "manga" | "comic";
  lang: Language | string;
  library: MediaEntry[];
  onOpen: (item: MediaEntry) => void;
  onNews: () => void;
}

function ReadingViewInner({ type = "manga", lang, library, onOpen, onNews }: ReadingViewProps) {
  const isComic = type === "comic";
  const ar = lang === "ar";
  const [tab, setTab] = useState("catalog");
  const [language, setLanguage] = useState(ar && !isComic ? "ar" : "en");
  const [releaseSource, setReleaseSource] = useState(isComic ? "batcave" : "mangadex");
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<ReadingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [version, refresh] = useState(0);
  useEffect(() => {
    if (!["catalog", "releases"].includes(tab)) return;
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    const timer = setTimeout(() => {
      const url = tab === "releases" ? `/api/reading/releases?language=${language}&source=${releaseSource}` : `/api/reading?${new URLSearchParams({ type, language, status, q: query })}`;
      fetch(url, { signal: controller.signal }).then(async (r) => { if (!r.ok) throw new Error(); return (await r.json()) as ReadingResponse; })
        .then(setData).catch(() => { if (!controller.signal.aborted) setError(true); })
        .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [tab, type, language, status, query, version, releaseSource]);
  const planned = library
    .filter((x) => x.mediaType === type && Boolean(x.plannedNextRelease))
    .sort((a, b) => String(a.plannedNextRelease || "").localeCompare(String(b.plannedNextRelease || "")));
  return <section className="page-view media-hub" key={type}>
    <div className="page-heading-block"><div><p className="eyebrow"><BookOpen size={15} /> {isComic ? "COMICS" : "MANGA"}</p><h1>{ar ? (isComic ? "الكوميكس" : "المانجا") : (isComic ? "Comics" : "Manga")}<span>.</span></h1><p>{ar ? "اكتشف، تابع الإصدارات، وخطط لقراءتك." : "Discover stories, follow chapter releases, and plan your reading."}</p></div></div>
    <div className="category-tabs">{[["catalog", "اكتشاف", "Discover"], ["releases", "إصدارات وجدولي", "Releases & my schedule"], ["sources", "مواقع القراءة", "Reading sites"]].map(([id, a, e]) => <button type="button" key={id} aria-pressed={tab === id} className={`category-tab ${tab === id ? "active" : ""}`} onClick={() => setTab(id)}>{ar ? a : e}</button>)}</div>
    {tab !== "sources" && <div className="hub-controls">
      <label>{ar ? "لغة النسخة" : "Edition language"} <select disabled={tab === "releases" && releaseSource !== "mangadex"} value={language} onChange={(e) => setLanguage(e.target.value)}><option value="ar">العربية</option><option value="en">English</option></select></label>
      {tab === "releases" && <label>{ar ? "مصدر الإصدارات" : "Release source"} <select value={releaseSource} onChange={(e) => setReleaseSource(e.target.value)}>{isComic ? <option value="batcave">Batcave (EN)</option> : <><option value="mangadex">MangaDex</option><option value="3asq">عاشق / 3asq (AR)</option></>}</select></label>}
      {tab === "catalog" && <>
        <label>{ar ? "حالة النشر" : "Publication status"} <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="all">{ar ? "الكل" : "All statuses"}</option>{Object.keys(PUBLICATION_LABELS).map((id) => <option key={id} value={id}>{publicationLabel(id, lang)}</option>)}</select></label>
        <label className="hub-search"><Search size={15} /><input aria-label={ar ? "ابحث عن عنوان" : "Search reading titles"} placeholder={ar ? "ابحث عن عنوان…" : "Search titles…"} value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      </>}
      <button type="button" className="button button-secondary" onClick={() => refresh((x) => x + 1)}><RotateCcw size={14} />{ar ? "تحديث" : "Refresh"}</button>
    </div>}
    {tab === "catalog" && type === "comic" && <p className="hub-note">{ar ? "فهرس الكوميكس لا يوفر حالة النشر أو عدد الفصول؛ تظهر الحالة غير معروفة." : "The comics catalog does not provide serial publication status or chapter totals; these remain unknown."}</p>}
    {tab === "sources" ? <>
      <p className="hub-note">{ar ? "روابط مواقع القراءة. بيانات الفهرس من MangaDex وJikan وOpen Library. عاشق وBatcave يقدمان خلاصات تحديثات أيضًا؛ المواقع الأخرى روابط قراءة." : "Reader directory. Catalog metadata comes from MangaDex, Jikan, and Open Library. 3asq and Batcave also provide site-update feeds; other reader sites open as links."}</p>
      <div className="news-grid">{READING_SOURCES.filter((x) => !x.types || x.types.includes(type)).map((source) => <a key={source.url} href={source.url} target="_blank" rel="noreferrer" className="news-card source-card"><BookOpen size={22} /><h2>{source.name} <ExternalLink size={14} /></h2><span>{source.language}</span></a>)}</div>
    </> : <>
      {tab === "releases" && <section className="reading-plan"><h2>{ar ? "جدول قراءتي" : "My reading schedule"}</h2><p className="hub-note">{ar ? "تواريخ تدخلها من تفاصيل العنوان، وليست مواعيد رسمية." : "Dates you enter in title details, separate from official release dates."}</p>
        {planned.length ? planned.map((item) => <button className="reading-plan-row" key={item.id} type="button" onClick={() => onOpen(item)}><b>{item.title}</b><time>{item.plannedNextRelease}</time></button>) : <p>{ar ? "أضف تاريخًا من تفاصيل أي عنوان في مكتبتك." : "Set a date in the details of a title in your library."}</p>}
        <h2>{ar ? "الفصول وتحديثات المواقع" : "Chapters & site updates"}</h2><p className="hub-note">{ar ? "فصول أو تحديثات منشورة من المصدر المحدد، وليست توقعات لإصدارات قادمة." : "Published chapters or site updates from the selected source, rather than predicted future releases."}</p>
      </section>}
      {loading ? <p role="status">{ar ? "جارٍ التحميل…" : "Loading…"}</p> : error ? <p role="alert">{ar ? "المصدر غير متاح الآن. أعد المحاولة." : "This source is unavailable. Please retry."}</p> : <>
        {!data?.items?.length && <p className="hub-empty">{ar ? "لا توجد نتائج مطابقة لهذه اللغة والفلاتر." : "No results match this language and filters."}</p>}
        {tab === "catalog" ? <div className="reading-grid">{(data?.items || []).map((item) => {
          const badge = getRatingBadge(item);
          return <article className="reading-card" key={item.id}>
            <button type="button" className="reading-open" onClick={() => onOpen(item)}>
              <span className="reading-cover-wrap">
                {item.poster ? <img src={item.poster} alt="" width={180} height={260} loading="lazy" decoding="async" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} /> : <span className="reading-cover-placeholder"><BookOpen size={36} /></span>}
                {badge && <span className={`poster-rating ${badge.source ? `poster-rating-${badge.source.toLowerCase()}` : ""}`}><Star size={11} fill="currentColor" />{badge.source && <b className="poster-rating-src">{badge.source}</b>}<span>{badge.scoreText}</span></span>}
              </span>
              <h2>{item.title}</h2>
            </button><span className={`publication-badge ${item.status}`}>{publicationLabel(item.status, lang)}</span>
            <p>{String(item.overview || "").replace(/<[^>]*>/g, " ").slice(0, 140)}</p>
            <small>{data?.source}{item.year ? ` · ${item.year}` : ""}</small>
            {item.url && <a className="text-action" href={item.url} target="_blank" rel="noreferrer">{ar ? "المصدر" : "Source"} <ExternalLink size={12} /></a>}
          </article>;
        })}</div> : <div className="chapter-list">{(data?.items || []).map((item) => <a className="reading-plan-row" key={item.id} href={item.url} target="_blank" rel="noreferrer"><span><b>{item.title}</b><small>{item.chapter ? `${ar ? "الفصل" : "Chapter"} ${item.chapter}` : (ar ? "تحديث الموقع" : "Site update")} · {item.language}</small></span><time dateTime={item.publishedAt}>{item.publishedAt ? new Date(item.publishedAt).toLocaleString(ar ? "ar" : "en") : ""}</time><ExternalLink size={14} /></a>)}</div>}
      </>}
      <button className="button button-secondary" type="button" onClick={onNews}>{isComic ? (ar ? "أخبار الكوميكس" : "Comics news") : (ar ? "أخبار المانجا والعودة من التوقف" : "Manga news & hiatus returns")}</button>
    </>}
  </section>;
}

export default React.memo(ReadingViewInner);
