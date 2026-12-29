import React, { useEffect, useState, type FormEvent } from "react";
import {
  Check,
  LoaderCircle,
  Plus,
  Search,
  Sparkles,
  Star,
  X
} from "lucide-react";
import { extractExternalIds, findDuplicateEntry } from "./externalIds.ts";
import { getRatingBadge } from "./mediaDetails.ts";
import type { HealthResponse, Language, MediaEntry } from "./types.ts";
import { useModalBehavior } from "./useModalBehavior.ts";

interface ProviderCountInfo {
  id: string;
  available: boolean;
  count: number;
}

interface CatalogSearchResponse {
  items?: MediaEntry[];
  providers?: ProviderCountInfo[];
  error?: string;
}

export interface UnifiedSearchModalProps {
  lang?: Language | string;
  library?: MediaEntry[];
  health?: HealthResponse;
  onAddTitle?: (item: MediaEntry, watchStatus: string) => void | Promise<void>;
  onOpenDetails?: (entry: MediaEntry) => void;
  onClose?: () => void;
}

const FORMAT_TABS = [
  { id: "all", ar: "الكل", en: "All" },
  { id: "movie", ar: "أفلام (TMDB)", en: "Movies (TMDB)" },
  { id: "tv", ar: "مسلسلات (TMDB)", en: "Series (TMDB)" },
  { id: "anime", ar: "أنمي (Jikan)", en: "Anime (Jikan)" },
  { id: "manga", ar: "مانجا (Jikan)", en: "Manga (Jikan)" },
  { id: "comic", ar: "كوميكس (Comic Vine)", en: "Comics (Comic Vine)" }
];

export default function UnifiedSearchModal({
  lang = "ar",
  library = [],
  health = {},
  onAddTitle,
  onOpenDetails,
  onClose
}: UnifiedSearchModalProps) {
  useModalBehavior(true, () => onClose?.());
  const isAr = lang === "ar";
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [watchStatus, setWatchStatus] = useState("planned");
  const [results, setResults] = useState<MediaEntry[]>([]);
  const [providers, setProviders] = useState<ProviderCountInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [addingIds, setAddingIds] = useState<Record<string, boolean>>({});
  const [hasSearched, setHasSearched] = useState(false);

  const runSearch = (needle: string, targetType: string, signal?: AbortSignal) => {
    const trimmed = String(needle || "").trim();
    if (!trimmed) {
      setResults([]);
      setProviders([]);
      setLoading(false);
      setError("");
      setHasSearched(false);
      return;
    }
    setLoading(true);
    setError("");
    setHasSearched(true);
    const params = new URLSearchParams({ q: trimmed, type: targetType });
    fetch(`/api/catalog/search?${params}`, {
      headers: { Accept: "application/json" },
      signal
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as CatalogSearchResponse;
        if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
        return data;
      })
      .then((data) => {
        if (signal?.aborted) return;
        setResults(Array.isArray(data?.items) ? data.items : []);
        setProviders(Array.isArray(data?.providers) ? data.providers : []);
      })
      .catch((err: unknown) => {
        if (signal?.aborted) return;
        setError(
          (err instanceof Error ? err.message : "") ||
            (isAr ? "تعذر الاتصال بمزوّدي البحث." : "Could not reach live API providers.")
        );
      })
      .finally(() => {
        if (!signal?.aborted) setLoading(false);
      });
  };

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      runSearch(query, type, controller.signal);
    }, 380);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, type]);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    runSearch(query, type);
  };

  const handleAdd = async (item: MediaEntry) => {
    const key = String(item?.id || item?.title || "");
    setAddingIds((prev) => ({ ...prev, [key]: true }));
    try {
      await onAddTitle?.(item, watchStatus);
    } finally {
      setAddingIds((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const formatLabel = (mediaType: string | undefined) => {
    if (mediaType === "movie") return isAr ? "فيلم" : "Movie";
    if (mediaType === "tv") return isAr ? "مسلسل" : "Series";
    if (mediaType === "anime") return isAr ? "أنمي" : "Anime";
    if (mediaType === "manga") return isAr ? "مانجا" : "Manga";
    if (mediaType === "comic") return isAr ? "كوميكس" : "Comic";
    return mediaType || "";
  };

  const renderExternalIdChips = (item: MediaEntry) => {
    const ids = extractExternalIds(item);
    const chips: string[] = [];
    if (ids.mal_id) chips.push(`MAL #${ids.mal_id}`);
    if (ids.tmdb_id) chips.push(`TMDB #${ids.tmdb_id}`);
    if (ids.imdb_id) chips.push(`IMDb ${ids.imdb_id}`);
    if (ids.comicvine_id) chips.push(`CV #${ids.comicvine_id}`);
    return chips;
  };

  return (
    <div
      className="modal-backdrop assistant-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <section
        className="assistant-modal unified-search-modal"
        role="dialog"
        aria-modal="true"
        aria-label={isAr ? "بحث وإضافة مباشرة من الـ APIs" : "Unified Live Search & Add"}
        dir={isAr ? "rtl" : "ltr"}
      >
        <div className="assistant-heading">
          <div className="assistant-mark">
            <Sparkles size={20} />
          </div>
          <div className="assistant-heading-copy">
            <p className="eyebrow">LIVE CATALOG LOOKUP · JIKAN · TMDB · COMIC VINE</p>
            <h2>
              {isAr ? "جلب وإضافة عمل مفقود" : "Fetch & Add Missing Titles"}
              <span>.</span>
            </h2>
            <p>
              {isAr
                ? "ابحث مباشرة في Jikan وTMDB وComic Vine وأضف أي عمل بنقرة واحدة مع منع التكرار بالمعرّفات الخارجية."
                : "Search Jikan, TMDB, and Comic Vine live and add any missing title with one click — deduplicated by external IDs."}
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label={isAr ? "إغلاق" : "Close"}
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </div>

        <div className="unified-provider-strip">
          <span className="ext-provider-pill is-on">Jikan / MAL</span>
          <span className={`ext-provider-pill ${health.tmdbConfigured ? "is-on" : ""}`}>
            TMDB {health.tmdbConfigured ? "✓" : isAr ? "(احتياطي IMDb/TVmaze)" : "(IMDb/TVmaze fallback)"}
          </span>
          <span className={`ext-provider-pill ${health.omdbConfigured ? "is-on" : ""}`}>
            OMDb {health.omdbConfigured ? "✓" : isAr ? "(اختياري)" : "(optional)"}
          </span>
          <span className={`ext-provider-pill ${health.comicVineConfigured ? "is-on" : ""}`}>
            Comic Vine {health.comicVineConfigured ? "✓" : isAr ? "(احتياطي Open Library)" : "(Open Library fallback)"}
          </span>
        </div>

        <form className="unified-search-bar" onSubmit={handleSubmit}>
          <div className="unified-search-input-wrap">
            <Search size={16} />
            <input
              type="search"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                isAr
                  ? "اكتب اسم فيلم، مسلسل، أنمي، مانجا أو كوميكس…"
                  : "Type a movie, series, anime, manga, or comic title…"
              }
            />
            {query && (
              <button
                type="button"
                className="search-clear-btn"
                aria-label={isAr ? "مسح" : "Clear"}
                onClick={() => setQuery("")}
              >
                <X size={13} />
              </button>
            )}
          </div>
          <label className="unified-status-select">
            <span>{isAr ? "الحالة عند الإضافة" : "Add as"}</span>
            <select value={watchStatus} onChange={(e) => setWatchStatus(e.target.value)}>
              <option value="planned">{isAr ? "أخطط لمتابعته" : "Planned"}</option>
              <option value="watching">{isAr ? "أتابعه حالياً" : "Watching"}</option>
              <option value="completed">{isAr ? "مكتمل" : "Completed"}</option>
            </select>
          </label>
          <button type="submit" className="button button-primary" disabled={loading || !query.trim()}>
            {loading ? <LoaderCircle size={15} className="spin" /> : <Search size={15} />}
            <span>{isAr ? "بحث" : "Search"}</span>
          </button>
        </form>

        <div className="category-tabs unified-format-tabs">
          {FORMAT_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`category-tab ${type === tab.id ? "active" : ""}`}
              onClick={() => setType(tab.id)}
            >
              {isAr ? tab.ar : tab.en}
            </button>
          ))}
        </div>

        {error && <p className="inline-error" role="alert">{error}</p>}

        <div className="unified-results-list">
          {loading && (
            <div className="inline-loading">
              <LoaderCircle size={17} className="spin" />
              <span>{isAr ? "جارٍ البحث المباشر في المزوّدين…" : "Searching live providers…"}</span>
            </div>
          )}

          {!loading && !hasSearched && (
            <div className="unified-empty-hint">
              <Search size={24} />
              <p>
                {isAr
                  ? "ابدأ بكتابة اسم العمل للبحث المباشر في قواعد البيانات المجانية وإضافته بنقرة واحدة."
                  : "Start typing a title to query free live metadata APIs and add it with one click."}
              </p>
            </div>
          )}

          {!loading && hasSearched && results.length === 0 && !error && (
            <div className="unified-empty-hint">
              <p>{isAr ? "لم يتم العثور على نتائج مطابقة. جرّب اسماً إنجليزياً أو أقصر." : "No matching results found. Try a shorter or English title."}</p>
            </div>
          )}

          {!loading &&
            results.map((item) => {
              const existing = findDuplicateEntry(library, item);
              const badge = getRatingBadge(item);
              const idChips = renderExternalIdChips(item);
              const adding = Boolean(addingIds[String(item?.id || item?.title || "")]);
              return (
                <article className="unified-result-row" key={item.id}>
                  <div className="unified-result-poster">
                    {item.poster ? (
                      <img src={item.poster} alt="" width={54} height={78} loading="lazy" decoding="async" />
                    ) : (
                      <span>{(item.title || "?").slice(0, 1).toUpperCase()}</span>
                    )}
                  </div>
                  <div className="unified-result-copy">
                    <div className="unified-result-head">
                      <h3>{item.title}</h3>
                      <span className="pill pill-purple">{formatLabel(item.mediaType)}</span>
                      {item.year && <small className="unified-year">{item.year}</small>}
                      {badge && (
                        <span className={`detail-rating-badge ${badge.source ? `badge-${badge.source.toLowerCase()}` : ""}`}>
                          <Star size={11} fill="currentColor" />
                          {badge.source && <b>{badge.source}</b>}
                          <span>{badge.scoreText}</span>
                        </span>
                      )}
                    </div>
                    {idChips.length > 0 && (
                      <div className="unified-id-row">
                        {idChips.map((chip) => (
                          <span className="ext-id-chip" key={chip}>{chip}</span>
                        ))}
                      </div>
                    )}
                    {item.overview && (
                      <p className="unified-result-overview">
                        {String(item.overview).replace(/<[^>]*>/g, " ").slice(0, 170)}
                      </p>
                    )}
                  </div>
                  <div className="unified-result-actions">
                    {existing ? (
                      <>
                        <span className="unified-in-library-pill">
                          <Check size={13} />
                          {isAr ? "في المكتبة" : "In Library"}
                        </span>
                        <button
                          type="button"
                          className="button button-secondary button-sm"
                          onClick={() => {
                            onOpenDetails?.(existing);
                            onClose?.();
                          }}
                        >
                          {isAr ? "التفاصيل" : "Details"}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="button button-primary button-sm"
                        disabled={adding}
                        onClick={() => handleAdd(item)}
                      >
                        {adding ? <LoaderCircle size={13} className="spin" /> : <Plus size={14} />}
                        <span>{isAr ? "إضافة فورية" : "Add Title"}</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
        </div>

        {providers.length > 0 && (
          <div className="assistant-footer">
            <span>
              {providers
                .map((p) => `${p.id}: ${p.available ? p.count : "off"}`)
                .join(" · ")}
            </span>
            <span>{isAr ? "يتم دمج العناصر المكررة بالمعرّفات الخارجية تلقائياً" : "Duplicates merged automatically by external IDs"}</span>
          </div>
        )}
      </section>
    </div>
  );
}
