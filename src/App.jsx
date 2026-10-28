import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, BookmarkPlus, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight,
  CircleHelp, Clapperboard, Clock3, Compass, Download, Film, Flame, Github, Heart,
  History, Home, Info, Layers3, ListVideo, LoaderCircle, Menu, Moon, MoreHorizontal,
  Play, Plus, Search, Settings2, SlidersHorizontal, Sparkles, Star, Tv, X, CheckCheck,
  CirclePlay, ExternalLink, ArrowUpRight, Eye, EyeOff, RotateCcw, Trash2, Upload,
  PanelLeftClose, PanelLeftOpen, Telescope, BookOpen, CalendarClock, ListFilter,
  ShieldCheck, Radio, TrendingUp, Bookmark, ChevronUp, ListChecks, MonitorPlay
} from "lucide-react";
import "./styles.css";
import AIAssistantModal from "./AIAssistantModal.jsx";

const DEMO_ITEMS = [
  { id: "demo-1", provider: "demo", sourceId: "1", mediaType: "tv", title: "The Last of Us", year: "2023", date: "2023-01-15", overview: "A hardened survivor and a teenage girl cross a dangerous, post-apocalyptic United States in a story about trust, loss, and what it means to survive.", poster: "https://image.tmdb.org/t/p/w500/uKvVjHNqB5VmOrdxqAt2F7J78ED.jpg", backdrop: "https://image.tmdb.org/t/p/w1280/9n2tJBplPbgR2ca05hS5CKXwP2c.jpg", rating: 8.4, genres: ["Drama", "Sci-Fi"], status: "Ended", seasons: 2, episodes: 16, network: "HBO" },
  { id: "demo-2", provider: "demo", sourceId: "2", mediaType: "movie", title: "Dune: Part Two", year: "2024", date: "2024-02-27", overview: "Paul Atreides unites with Chani and the Fremen while seeking revenge against the conspirators who destroyed his family.", poster: "https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg", backdrop: "https://image.tmdb.org/t/p/w1280/xOMo8BRK7PfcJv9JCnx7s5hj0PX.jpg", rating: 8.2, genres: ["Sci-Fi", "Adventure"], status: "Released", network: "Warner Bros." },
  { id: "demo-3", provider: "demo", sourceId: "3", mediaType: "anime", title: "Frieren: Beyond Journey's End", year: "2023", date: "2023-09-29", overview: "An elf mage begins a journey to understand the short lives of the people she once travelled beside.", poster: "https://cdn.myanimelist.net/images/anime/1015/138006l.jpg", rating: 9.3, genres: ["Adventure", "Fantasy"], status: "Finished Airing", episodes: 28, network: "Madhouse" },
  { id: "demo-4", provider: "demo", sourceId: "4", mediaType: "tv", title: "Severance", year: "2022", date: "2022-02-18", overview: "Office workers undergo a procedure that splits their memories between work and personal lives. The line between the two begins to blur.", poster: "https://image.tmdb.org/t/p/w500/lFf6LLrQjYldcZItzOkGmMMigP7.jpg", rating: 8.7, genres: ["Mystery", "Drama"], status: "Returning Series", seasons: 2, episodes: 19, network: "Apple TV+" },
  { id: "demo-5", provider: "demo", sourceId: "5", mediaType: "movie", title: "Interstellar", year: "2014", date: "2014-11-05", overview: "A team of explorers travels beyond this galaxy to discover whether mankind has a future among the stars.", poster: "https://image.tmdb.org/t/p/w500/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg", rating: 8.7, genres: ["Sci-Fi", "Drama"], status: "Released", network: "Paramount Pictures" },
  { id: "demo-6", provider: "demo", sourceId: "6", mediaType: "anime", title: "Vinland Saga", year: "2019", date: "2019-07-08", overview: "A young warrior grows up in a world shaped by Viking raids, revenge, and the search for a land without war.", poster: "https://cdn.myanimelist.net/images/anime/1500/103005l.jpg", rating: 8.8, genres: ["Action", "Historical"], status: "Finished Airing", episodes: 48, network: "MAPPA" },
  { id: "demo-7", provider: "demo", sourceId: "7", mediaType: "tv", title: "Arcane", year: "2021", date: "2021-11-06", overview: "Two sisters find themselves on opposing sides of a conflict between the shining city of Piltover and its dangerous undercity.", poster: "https://image.tmdb.org/t/p/w500/fqldf2t8ztc9aiwn3k6mlX3tvRT.jpg", rating: 9.0, genres: ["Animation", "Action"], status: "Ended", seasons: 2, episodes: 18, network: "Netflix" },
  { id: "demo-8", provider: "demo", sourceId: "8", mediaType: "movie", title: "Spider-Man: Across the Spider-Verse", year: "2023", date: "2023-06-02", overview: "Miles Morales journeys across the multiverse and encounters a team of Spider-People protecting its existence.", poster: "https://image.tmdb.org/t/p/w500/8Vt6mWEReuy4Of61Lnj5Xj704m8.jpg", rating: 8.4, genres: ["Animation", "Action"], status: "Released", network: "Sony Pictures" },
  { id: "demo-9", provider: "demo", sourceId: "9", mediaType: "anime", title: "Solo Leveling", year: "2024", date: "2024-01-07", overview: "The world's weakest hunter discovers a mysterious system that lets him grow stronger without limits.", poster: "https://cdn.myanimelist.net/images/anime/1801/142390l.jpg", rating: 8.2, genres: ["Action", "Fantasy"], status: "Finished Airing", episodes: 25, network: "A-1 Pictures" },
  { id: "demo-10", provider: "demo", sourceId: "10", mediaType: "tv", title: "Shōgun", year: "2024", date: "2024-02-27", overview: "A shipwrecked English sailor becomes entangled in the political struggles of feudal Japan.", poster: "https://image.tmdb.org/t/p/w500/7O4iVfOMQmdCSxhOg1WnzG1AgYT.jpg", rating: 8.6, genres: ["Drama", "Historical"], status: "Ended", seasons: 1, episodes: 10, network: "FX" },
  { id: "demo-11", provider: "demo", sourceId: "11", mediaType: "movie", title: "The Batman", year: "2022", date: "2022-03-01", overview: "Batman investigates a series of murders that expose corruption in Gotham City.", poster: "https://image.tmdb.org/t/p/w500/74xTEgt7R36Fpooo50r9T25onhq.jpg", rating: 7.8, genres: ["Crime", "Mystery"], status: "Released", network: "Warner Bros." },
  { id: "demo-12", provider: "demo", sourceId: "12", mediaType: "anime", title: "Attack on Titan", year: "2013", date: "2013-04-07", overview: "Humanity fights for survival behind enormous walls as the truth about the Titans slowly unfolds.", poster: "https://cdn.myanimelist.net/images/anime/10/47347l.jpg", rating: 9.1, genres: ["Action", "Drama"], status: "Finished Airing", episodes: 87, network: "MAPPA" }
];

const NAV = [
  { id: "home", label: "Overview", icon: Home },
  { id: "discover", label: "Discover", icon: Compass },
  { id: "library", label: "My library", icon: Layers3 },
  { id: "schedule", label: "Release calendar", icon: CalendarDays }
];

const CATEGORIES = [
  { id: "all", label: "Everything" },
  { id: "movie", label: "Movies" },
  { id: "tv", label: "TV shows" },
  { id: "anime", label: "Anime" }
];
const STATUSES = [
  { id: "watching", label: "Watching" },
  { id: "planned", label: "Want to watch" },
  { id: "completed", label: "Completed" },
  { id: "dropped", label: "On hold" }
];

const statusLabel = (value) => STATUSES.find((s) => s.id === value)?.label || "Want to watch";
const categoryLabel = (value) => ({ movie: "Film", tv: "Series", anime: "Anime" })[value] || "Series";
const dateLabel = (value, options = { month: "short", day: "numeric", year: "numeric" }) => {
  if (!value) return "Date TBA";
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? "Date TBA" : date.toLocaleDateString(undefined, options);
};
const safeJson = (value, fallback) => {
  try { return JSON.parse(value) ?? fallback; } catch { return fallback; }
};
const mergeMedia = (items) => {
  const byKey = new Map();
  for (const item of items || []) {
    if (!item?.id || !item?.title) continue;
    if (!byKey.has(item.id)) byKey.set(item.id, item);
  }
  return [...byKey.values()];
};

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { Accept: "application/json", ...(options.headers || {}) }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
  return payload;
}

function Poster({ item, className = "", onClick, compact = false }) {
  const [failed, setFailed] = useState(false);
  const title = item?.title || "Unknown title";
  const first = title.slice(0, 1).toUpperCase();
  return (
    <button className={`poster ${compact ? "poster-compact" : ""} ${className}`} onClick={onClick} aria-label={`Open ${title}`} type="button">
      {!failed && item?.poster ? <img src={item.poster} alt="" loading="lazy" onError={() => setFailed(true)} /> : (
        <span className={`poster-fallback poster-${item?.mediaType || "tv"}`}>
          <Clapperboard size={30} strokeWidth={1.1} />
          <b>{first}</b>
          <small>{categoryLabel(item?.mediaType)}</small>
        </span>
      )}
      <span className="poster-shade" />
      {item?.rating > 0 && <span className="poster-rating"><Star size={11} fill="currentColor" /> {Number(item.rating).toFixed(1)}</span>}
    </button>
  );
}

function MediaCard({ item, libraryEntry, onOpen, onToggleSave, featured = false }) {
  const status = libraryEntry?.watchStatus;
  return (
    <article className={`media-card ${featured ? "media-card-featured" : ""}`}>
      <div className="media-card-art">
        <Poster item={item} onClick={() => onOpen(item)} />
        <button className={`save-button ${libraryEntry ? "is-saved" : ""}`} type="button" title={libraryEntry ? "Remove from library" : "Add to library"} onClick={() => onToggleSave(item)}>
          {libraryEntry ? <Check size={16} /> : <Plus size={17} />}
        </button>
        {status && <span className="card-status">{statusLabel(status)}</span>}
      </div>
      <button type="button" className="media-card-title" onClick={() => onOpen(item)} title={item.title}>{item.title}</button>
      <div className="media-card-meta"><span>{item.year || "Year unknown"}</span><span className="meta-dot" /> <span>{categoryLabel(item.mediaType)}</span></div>
      {libraryEntry?.watchStatus === "watching" && Number(item.episodes) > 0 && (
        <div className="card-progress"><span style={{ width: `${Math.min(100, (libraryEntry.currentEpisode || 0) / item.episodes * 100)}%` }} /></div>
      )}
    </article>
  );
}

function SectionTitle({ eyebrow, title, subtitle, action, onAction }) {
  return <div className="section-title-row"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h2>{title}</h2>{subtitle && <p className="section-subtitle">{subtitle}</p>}</div>{action && <button className="text-action" type="button" onClick={onAction}>{action}<ArrowUpRight size={15} /></button>}</div>;
}

function EmptyState({ icon: Icon = Telescope, title, text, action, onAction }) {
  return <div className="empty-state"><span className="empty-icon"><Icon size={23} /></span><h3>{title}</h3><p>{text}</p>{action && <button className="button button-primary" type="button" onClick={onAction}>{action}</button>}</div>;
}

function DetailModal({ item, entry, onClose, onSave, onRemove, onProgress }) {
  const [details, setDetails] = useState(item);
  const [episodes, setEpisodes] = useState([]);
  const [episodesLoading, setEpisodesLoading] = useState(false);
  const [episodesError, setEpisodesError] = useState("");
  const [showEpisodes, setShowEpisodes] = useState(false);
  const [note, setNote] = useState(entry?.notes || "");
  const [season, setSeason] = useState(1);
  const [currentEpisode, setCurrentEpisode] = useState(entry?.currentEpisode || 0);
  const [watchStatus, setWatchStatus] = useState(entry?.watchStatus || "planned");
  const [userScore, setUserScore] = useState(entry?.userScore || 0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDetails(item);
    setEpisodes([]);
    setShowEpisodes(false);
    setEpisodesError("");
    if (item.provider && item.provider !== "demo" && item.sourceId) {
      const q = item.mediaType === "movie" ? "?mediaType=movie" : "";
      api(`/api/details/${item.provider}/${item.sourceId}${q}`)
        .then((result) => setDetails((old) => ({ ...old, ...result.item })))
        .catch(() => {});
    }
  }, [item?.id]);

  const canTrackEpisodes = ["tvmaze", "tmdb"].includes(details.provider) && details.mediaType === "tv";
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
      const result = await api(details.provider === "tmdb"
        ? `/api/episodes/tmdb/${details.sourceId}?season=${season}`
        : `/api/episodes/tvmaze/${details.sourceId}`);
      setEpisodes(result.items || []);
    } catch (error) {
      setEpisodesError(error.message);
      setEpisodes([]);
    } finally { setEpisodesLoading(false); }
  };

  const saveEntry = () => {
    setSaving(true);
    onSave(details, { watchStatus, currentEpisode: Math.max(0, Number(currentEpisode) || 0), userScore, notes: note, totalEpisodes: details.episodes || entry?.totalEpisodes || 0 });
    setTimeout(() => setSaving(false), 250);
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="detail-modal" role="dialog" aria-modal="true" aria-label={details.title}>
        <button type="button" className="icon-button modal-close" aria-label="Close details" onClick={onClose}><X size={19} /></button>
        <div className="detail-backdrop" style={{ backgroundImage: details.backdrop ? `linear-gradient(90deg, #11131af2, #11131a9c), url("${details.backdrop}")` : undefined }}>
          <div className="detail-heading">
            <div className="detail-poster"><Poster item={details} /></div>
            <div className="detail-copy">
              <span className="pill pill-purple">{categoryLabel(details.mediaType)}</span>
              <h2>{details.title}</h2>
              {details.originalTitle && details.originalTitle !== details.title && <p className="original-title">{details.originalTitle}</p>}
              <div className="detail-meta"><span>{details.year || "Year unknown"}</span>{details.rating > 0 && <span><Star size={13} fill="currentColor" /> {Number(details.rating).toFixed(1)} <small>provider score</small></span>}{details.runtime && <span>{typeof details.runtime === "number" ? `${details.runtime} min` : details.runtime}</span>}</div>
              <div className="genre-list">{(details.genres || []).slice(0, 4).map((genre, idx) => <span key={`${typeof genre === "string" ? genre : genre.name}-${idx}`}>{typeof genre === "string" ? genre : genre.name}</span>)}</div>
              <p className="detail-overview">{details.overview || "No synopsis supplied by the metadata provider."}</p>
              {details.url && <a className="external-link" href={details.url} target="_blank" rel="noreferrer">View source <ExternalLink size={13} /></a>}
            </div>
          </div>
        </div>
        <div className="detail-body">
          <div className="detail-section-heading"><div><p className="eyebrow">YOUR TRACKER</p><h3>Keep your place</h3></div><span className="muted-label">{entry ? "Saved in library" : "Not in library yet"}</span></div>
          <div className="tracker-grid">
            <label className="field"><span>Status</span><select value={watchStatus} onChange={(e) => setWatchStatus(e.target.value)}>{STATUSES.map((status) => <option value={status.id} key={status.id}>{status.label}</option>)}</select></label>
            <label className="field"><span>Episodes watched</span><div className="stepper"><button type="button" aria-label="Decrease episode" onClick={() => setCurrentEpisode((v) => Math.max(0, Number(v) - 1))}><ChevronLeft size={15} /></button><input inputMode="numeric" type="number" min="0" max={details.episodes || 9999} value={currentEpisode} onChange={(e) => setCurrentEpisode(e.target.value)} /><span>{details.episodes ? `/ ${details.episodes}` : "total ?"}</span><button type="button" aria-label="Increase episode" onClick={() => setCurrentEpisode((v) => Math.min(details.episodes || 9999, Number(v) + 1))}><ChevronRight size={15} /></button></div></label>
            <label className="field"><span>Your score</span><select value={userScore} onChange={(e) => setUserScore(Number(e.target.value))}><option value="0">Not rated</option>{Array.from({ length: 10 }, (_, i) => <option value={i + 1} key={i + 1}>{i + 1} / 10</option>)}</select></label>
          </div>
          <label className="field notes-field"><span>Personal note <small>Private to this browser</small></span><textarea rows="2" maxLength="600" placeholder="Where did you leave off? Any thoughts to remember…" value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="modal-actions"><button className="button button-primary" type="button" disabled={saving} onClick={saveEntry}><Check size={16} /> {entry ? "Save progress" : "Add to my library"}</button>{entry && <button className="button button-quiet danger-text" type="button" onClick={() => onRemove(details)}><Trash2 size={15} /> Remove</button>}{details.mediaType === "tv" && <button className="button button-secondary" type="button" onClick={loadEpisodes}><ListVideo size={16} /> Episode guide</button>}</div>
          {showEpisodes && <div className="episodes-panel">
            <div className="episodes-panel-head"><div><p className="eyebrow">EPISODE GUIDE</p><h3>Episodes & air dates</h3></div><button className="icon-button" type="button" onClick={() => setShowEpisodes(false)} aria-label="Hide episode guide"><X size={16} /></button></div>
            {details.provider === "tmdb" && <label className="field season-select"><span>Season</span><select value={season} onChange={(e) => { setSeason(Number(e.target.value)); setEpisodes([]); }}><option value="1">Season 1</option>{Array.from({ length: Math.max(1, Number(details.seasons || 1)) - 1 }, (_, i) => <option key={i + 2} value={i + 2}>Season {i + 2}</option>)}</select><button className="button button-secondary" type="button" onClick={loadEpisodes}>Load season</button></label>}
            {episodesLoading ? <div className="inline-loading"><LoaderCircle size={17} className="spin" /> Loading episode data…</div> : episodesError ? <p className="inline-error">{episodesError}</p> : episodes.length ? <div className="episodes-list">{episodes.map((ep) => <div className="episode-row" key={ep.id}><span className="episode-number">S{String(ep.season).padStart(2, "0")} · E{String(ep.number).padStart(2, "0")}</span><div><b>{ep.name}</b><small>{ep.date ? dateLabel(ep.date) : "Air date TBA"}{ep.runtime ? ` · ${ep.runtime} min` : ""}</small></div><button className={Number(currentEpisode) >= ep.number ? "episode-watched" : "episode-mark"} type="button" onClick={() => { const n = Number(ep.number || 0); setCurrentEpisode((v) => n > Number(v) ? n : Number(v)); onProgress?.(details, Math.max(Number(currentEpisode), n)); }} title="Mark watched">{Number(currentEpisode) >= ep.number ? <Check size={15} /> : <Plus size={15} />}</button></div>)}</div> : <div className="inline-loading">Open the episode guide to fetch the latest provider data.</div>}
          </div>}
          {details.network && <p className="source-credit"><Info size={13} /> Metadata from {details.provider === "jikan" ? "Jikan / MyAnimeList" : details.provider === "tvmaze" ? "TVmaze" : details.provider === "tmdb" ? "TMDB" : "sample data"}{details.network ? ` · ${details.network}` : ""}</p>}
        </div>
      </section>
    </div>
  );
}

function App() {
  const [activeNav, setActiveNav] = useState("home");
  const [category, setCategory] = useState("all");
  const [items, setItems] = useState([]);
  const [library, setLibrary] = useState(() => {
    const raw = localStorage.getItem("media-ledger-library-v2");
    if (raw === null) {
      return [
        { ...DEMO_ITEMS[2], watchStatus: "watching", currentEpisode: 6, totalEpisodes: 28, userScore: 9, updatedAt: new Date().toISOString() },
        { ...DEMO_ITEMS[3], watchStatus: "watching", currentEpisode: 3, totalEpisodes: 19, userScore: 9, updatedAt: new Date().toISOString() },
        { ...DEMO_ITEMS[0], watchStatus: "planned", currentEpisode: 0, totalEpisodes: 16, userScore: 0, updatedAt: new Date().toISOString() },
        { ...DEMO_ITEMS[1], watchStatus: "planned", currentEpisode: 0, totalEpisodes: 1, runtime: 166, userScore: 0, updatedAt: new Date().toISOString() }
      ];
    }
    return safeJson(raw, []);
  });
  const [query, setQuery] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [schedule, setSchedule] = useState([]);
  const [scheduleDate, setScheduleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [country, setCountry] = useState("US");
  const [selected, setSelected] = useState(null);
  const [toast, setToast] = useState("");
  const [providers, setProviders] = useState([]);
  const [health, setHealth] = useState({ tmdbConfigured: false, providers: {} });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [sortBy, setSortBy] = useState("recent");
  const [libraryStatus, setLibraryStatus] = useState("all");
  const [libraryQuery, setLibraryQuery] = useState("");
  const [libraryType, setLibraryType] = useState("all");
  const [showProviders, setShowProviders] = useState(false);
  const [importError, setImportError] = useState("");
  const [importInfo, setImportInfo] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => { localStorage.setItem("media-ledger-library-v2", JSON.stringify(library)); }, [library]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 2800); return () => clearTimeout(t); }, [toast]);

  const loadDiscovery = useCallback(async (type = "all") => {
    setLoading(true);
    try {
      const result = await api(`/api/discover?type=${encodeURIComponent(type)}`);
      setItems(result.items?.length ? mergeMedia(result.items) : DEMO_ITEMS);
      setProviders(result.providers || []);
      setHealth((old) => ({ ...old, tmdbConfigured: Boolean(result.tmdbConfigured) }));
      if (!result.items?.length) setToast("Showing sample titles while providers reconnect.");
    } catch {
      setItems(DEMO_ITEMS);
      setProviders([{ id: "api", available: false, count: 0, message: "API server is offline. Start it with npm run dev." }]);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    loadDiscovery("all");
    api("/api/health").then(setHealth).catch(() => setHealth({ tmdbConfigured: false, providers: {}, offline: true }));
  }, [loadDiscovery]);

  const executeSearch = useCallback(async (term, type = category) => {
    const needle = term.trim();
    if (!needle) { setSearchTerm(""); await loadDiscovery(type); return; }
    setSearchLoading(true);
    setSearchTerm(needle);
    setActiveNav("discover");
    setMobileMenu(false);
    try {
      const result = await api(`/api/search?q=${encodeURIComponent(needle)}&type=${encodeURIComponent(type)}`);
      setItems(result.items?.length ? mergeMedia(result.items) : []);
      setProviders(result.providers || []);
      if (!result.items?.length) setToast("No matches from the selected providers. Try a shorter title.");
    } catch (error) { setItems([]); setToast(error.message || "Search failed."); }
    finally { setSearchLoading(false); }
  }, [category, loadDiscovery]);

  const loadSchedule = useCallback(async () => {
    setScheduleLoading(true);
    try {
      const result = await api(`/api/schedule?date=${scheduleDate}&country=${country}&days=7`);
      setSchedule(mergeMedia(result.items || []));
    } catch { setSchedule([]); setToast("Could not load the release calendar. Check that the API server is running."); }
    finally { setScheduleLoading(false); }
  }, [scheduleDate, country]);

  useEffect(() => { if (activeNav === "schedule") loadSchedule(); }, [activeNav, loadSchedule]);

  const libraryById = useMemo(() => new Map(library.map((entry) => [entry.id, entry])), [library]);
  const getLibraryEntry = (item) => libraryById.get(item?.id);
  const addOrUpdate = useCallback((item, values = {}) => {
    setLibrary((current) => {
      const old = current.find((entry) => entry.id === item.id);
      const next = { ...item, ...(old || {}), ...values, id: item.id, updatedAt: new Date().toISOString(), addedAt: old?.addedAt || new Date().toISOString() };
      const target = current.filter((entry) => entry.id !== item.id);
      return [next, ...target];
    });
    setToast(`${item.title} saved to your library`);
  }, []);
  const quickAdd = useCallback((item) => {
    const current = library.find((entry) => entry.id === item.id);
    if (current) {
      setLibrary((entries) => entries.filter((entry) => entry.id !== item.id));
      setToast(`${item.title} removed from your library`);
    } else {
      addOrUpdate(item, { watchStatus: "planned", currentEpisode: 0, userScore: 0, notes: "", totalEpisodes: item.episodes || 0 });
    }
  }, [library, addOrUpdate]);
  const removeItem = (item) => {
    setLibrary((current) => current.filter((entry) => entry.id !== item.id));
    setSelected(null);
    setToast("Removed from your library");
  };
  const updateProgress = (item, progress) => {
    const current = library.find((entry) => entry.id === item.id);
    addOrUpdate(item, { watchStatus: current?.watchStatus || "watching", currentEpisode: progress, userScore: current?.userScore || 0, notes: current?.notes || "", totalEpisodes: item.episodes || current?.totalEpisodes || 0 });
  };

  const filteredItems = useMemo(() => {
    let result = items;
    if (category !== "all") result = result.filter((item) => item.mediaType === category);
    if (searchTerm) result = result.filter((item) => item.title.toLowerCase().includes(searchTerm.toLowerCase()) || (item.originalTitle || "").toLowerCase().includes(searchTerm.toLowerCase()));
    return result;
  }, [items, category, searchTerm]);

  const sortedLibrary = useMemo(() => {
    let result = [...library];
    if (libraryStatus !== "all") result = result.filter((item) => item.watchStatus === libraryStatus);
    if (libraryType !== "all") result = result.filter((item) => item.mediaType === libraryType);
    if (libraryQuery.trim()) result = result.filter((item) => item.title.toLowerCase().includes(libraryQuery.trim().toLowerCase()));
    result.sort((a, b) => {
      if (sortBy === "title") return a.title.localeCompare(b.title);
      if (sortBy === "rating") return Number(b.userScore || b.rating || 0) - Number(a.userScore || a.rating || 0);
      if (sortBy === "progress") return Number(b.currentEpisode || 0) - Number(a.currentEpisode || 0);
      return new Date(b.updatedAt || b.addedAt || 0) - new Date(a.updatedAt || a.addedAt || 0);
    });
    return result;
  }, [library, libraryStatus, libraryType, libraryQuery, sortBy]);

  const stats = useMemo(() => ({
    total: library.length,
    watching: library.filter((item) => item.watchStatus === "watching").length,
    completed: library.filter((item) => item.watchStatus === "completed").length,
    planned: library.filter((item) => item.watchStatus === "planned").length,
    episodes: library.reduce((sum, item) => sum + Number(item.currentEpisode || 0), 0),
    movies: library.filter((item) => item.mediaType === "movie").length,
    tv: library.filter((item) => item.mediaType === "tv").length,
    anime: library.filter((item) => item.mediaType === "anime").length
  }), [library]);

  const upcoming = useMemo(() => [...schedule].filter((item) => item.date >= new Date().toISOString().slice(0, 10)).slice(0, 5), [schedule]);
  const heroItem = useMemo(() => items.find((item) => item.backdrop && item.overview) || items.find((item) => item.overview) || DEMO_ITEMS[0], [items]);
  const goTo = (view) => { setActiveNav(view); setMobileMenu(false); if (view === "discover" && !searchTerm) setCategory("all"); };
  const onSearch = (event) => { event.preventDefault(); executeSearch(query); };

  const exportLibrary = () => {
    const data = { schema: "media-ledger-library", version: 2, exportedAt: new Date().toISOString(), entries: library };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `media-ledger-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(url);
    setToast("Library backup exported");
  };

  const importLibrary = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    setImportError(""); setImportInfo("");
    if (!file) return;
    try {
      const parsed = safeJson(await file.text(), null);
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
    } catch (error) { setImportError(error.message || "Could not import this backup."); }
  };

  const renderCardGrid = (data, { featured = false } = {}) => data.length ? <div className={`media-grid ${featured ? "media-grid-featured" : ""}`}>{data.map((item) => <MediaCard key={item.id} item={item} libraryEntry={getLibraryEntry(item)} onOpen={setSelected} onToggleSave={quickAdd} featured={featured} />)}</div> : <EmptyState icon={searchTerm ? Search : Telescope} title={searchTerm ? "Nothing matched that search" : "Your next favourite is out there"} text={searchTerm ? "Try a different title or switch the media filter." : "Try another category, or check back when the metadata providers are available."} action={searchTerm ? "Clear search" : "Browse all titles"} onAction={() => { if (searchTerm) { setQuery(""); executeSearch(""); } else { goTo("discover"); } }} />;

  return (
    <div className="app-shell">
      {mobileMenu && <button className="mobile-scrim" aria-label="Close menu" onClick={() => setMobileMenu(false)} />}
      <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
        <div className="brand-lockup"><div className="brand-mark"><Clapperboard size={21} /></div><div className="brand-type"><strong>media<span>ledger</span></strong><small>YOUR PERSONAL SCREENLOG</small></div><button className="mobile-sidebar-close icon-button" type="button" onClick={() => setMobileMenu(false)}><X size={18} /></button></div>
        <div className="profile-chip"><div className="profile-avatar"><MonitorPlay size={18} /></div><div><b>Your collection</b><span>Personal workspace</span></div><ChevronDown size={14} className="profile-chevron" /></div>
        <p className="nav-caption">WORKSPACE</p>
        <nav className="main-nav" aria-label="Main navigation">{NAV.map(({ id, label, icon: Icon }) => <button type="button" key={id} className={`nav-item ${activeNav === id ? "active" : ""}`} onClick={() => goTo(id)}><Icon size={18} strokeWidth={1.8} /><span>{label}</span>{id === "library" && library.length > 0 && <span className="nav-count">{library.length}</span>}</button>)}</nav>
        <button type="button" className="nav-item assistant-nav-item" onClick={() => { setAssistantOpen(true); setMobileMenu(false); }}><Sparkles size={18} /><span>Library AI</span><span className="nav-count">{library.length}</span></button>
        <p className="nav-caption nav-caption-spaced">YOUR STATUS</p>
        <div className="status-nav">{STATUSES.map((status) => <button type="button" key={status.id} onClick={() => { setLibraryStatus(status.id); goTo("library"); }} className="status-nav-item"><span className={`status-dot status-${status.id}`} />{status.label}<span className="status-count">{library.filter((item) => item.watchStatus === status.id).length}</span></button>)}</div>
        <div className="sidebar-bottom">
          <div className="api-health-card"><div className="health-heading"><span className={`health-dot ${health.offline ? "health-offline" : "health-online"}`} /><span>{health.offline ? "API offline" : "Provider status"}</span><button type="button" aria-label="Show provider status" onClick={() => setShowProviders((v) => !v)}><Info size={14} /></button></div><p>{health.tmdbConfigured ? "Discovery + schedules connected" : "Live TV & anime · TMDB optional"}</p>{showProviders && <div className="provider-mini-list">{providers.map((provider) => <div key={provider.id}><span>{provider.id}</span><b className={provider.available ? "provider-ok" : "provider-off"}>{provider.available ? `${provider.count} titles` : "Unavailable"}</b></div>)}</div>}</div>
          <button className="nav-item settings-nav" type="button" onClick={() => setSettingsOpen(true)}><Settings2 size={18} /><span>Settings & data</span></button>
          <div className="sidebar-footer"><div className="footer-brand"><span className="footer-mark">ML</span><span>Media Ledger <small>Version 2.1 · Community edition</small></span></div><a href="https://github.com/homz7120/Media-Ledger" target="_blank" rel="noreferrer" aria-label="GitHub repository"><Github size={16} /></a></div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button mobile-menu-button" type="button" onClick={() => setMobileMenu(true)} aria-label="Open menu"><Menu size={20} /></button><div className="breadcrumbs"><span>Media Ledger</span><ChevronRight size={14} /><strong>{NAV.find((item) => item.id === activeNav)?.label || "Workspace"}</strong></div></div>
          <div className="topbar-actions"><form className="global-search" onSubmit={onSearch}><Search size={17} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search films, series, anime…" aria-label="Search films, series and anime" /><kbd>↵</kbd></form><button className="icon-button topbar-icon" type="button" onClick={() => setSettingsOpen(true)} aria-label="Settings"><Settings2 size={18} /></button><div className="topbar-avatar">ML</div></div>
        </header>

        <div className="page-content">
          {activeNav === "home" && <div className="page-view">
            <div className="welcome-row"><div><p className="eyebrow"><Sparkles size={13} /> YOUR ENTERTAINMENT, IN ONE PLACE</p><h1>Your screen.<br /><span>Your story.</span></h1><p className="welcome-sub">A calmer way to keep track of everything you watch — from Friday night films to the next episode.</p></div><div className="date-chip"><CalendarDays size={15} />{new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</div></div>
            <section className="hero-banner" style={{ backgroundImage: heroItem.backdrop ? `linear-gradient(90deg, rgba(14,16,23,.98) 0%, rgba(14,16,23,.9) 38%, rgba(14,16,23,.30) 100%), url("${heroItem.backdrop}")` : undefined }}>
              <div className="hero-decoration"><span /><span /><span /></div><div className="hero-copy"><span className="hero-tag"><Flame size={13} /> DISCOVER SOMETHING GOOD</span><p className="hero-kicker">A LITTLE INSPIRATION</p><h2>{heroItem.title}</h2><p className="hero-description">{heroItem.overview || "Explore stories worth your time, organise what you love, and always know what comes next."}</p><div className="hero-meta">{heroItem.rating > 0 && <span><Star size={14} fill="currentColor" /> {Number(heroItem.rating).toFixed(1)}</span>}<span>{heroItem.year || "Discover"}</span><span>{categoryLabel(heroItem.mediaType)}</span></div><div className="hero-buttons"><button className="button button-primary" type="button" onClick={() => setSelected(heroItem)}><CirclePlay size={17} /> Explore title</button><button className="button button-glass" type="button" onClick={() => quickAdd(heroItem)}>{getLibraryEntry(heroItem) ? <Check size={16} /> : <BookmarkPlus size={16} />}{getLibraryEntry(heroItem) ? "In your library" : "Add to library"}</button></div></div><div className="hero-feature-card"><div className="hero-feature-icon"><Activity size={17} /></div><span>YOUR WATCH JOURNEY</span><b>{stats.total ? `${stats.total} titles saved` : "Start your collection"}</b><small>{stats.episodes} episodes logged to date</small><div className="hero-feature-bar"><span style={{ width: `${stats.total ? Math.min(100, stats.completed / stats.total * 100) : 0}%` }} /></div></div>
            </section>
            <section className="stats-grid">
              <button className="stat-card" type="button" onClick={() => { setLibraryStatus("all"); goTo("library"); }}><span className="stat-icon stat-purple"><Layers3 size={18} /></span><span className="stat-label">In your library</span><strong>{stats.total}</strong><small>across every format <ArrowUpRight size={12} /></small></button>
              <button className="stat-card" type="button" onClick={() => { setLibraryStatus("watching"); goTo("library"); }}><span className="stat-icon stat-blue"><Play size={17} /></span><span className="stat-label">Currently watching</span><strong>{stats.watching}</strong><small>stories in progress <ArrowUpRight size={12} /></small></button>
              <button className="stat-card" type="button" onClick={() => { setLibraryStatus("completed"); goTo("library"); }}><span className="stat-icon stat-green"><CheckCheck size={18} /></span><span className="stat-label">Completed</span><strong>{stats.completed}</strong><small>stories finished <ArrowUpRight size={12} /></small></button>
              <button className="stat-card" type="button" onClick={() => { setLibraryStatus("planned"); goTo("library"); }}><span className="stat-icon stat-amber"><Clock3 size={18} /></span><span className="stat-label">On your list</span><strong>{stats.planned}</strong><small>waiting for a moment <ArrowUpRight size={12} /></small></button>
            </section>
            <section className="content-section"><SectionTitle eyebrow="PICK UP WHERE YOU LEFT OFF" title="Your current stories" subtitle="A shortcut back into what you're watching." action="View library" onAction={() => goTo("library")} />{renderCardGrid(library.filter((item) => item.watchStatus === "watching").slice(0, 5))}</section>
            <section className="content-section discover-section"><SectionTitle eyebrow="HAND-PICKED BY THE ALGORITHM" title="Worth your watchlist" subtitle="A mix of films, series and anime to explore." action="Explore all" onAction={() => goTo("discover")} />{loading ? <div className="loading-row"><LoaderCircle size={18} className="spin" /> Finding something good…</div> : renderCardGrid(items.slice(0, 6), { featured: true })}</section>
            <section className="bottom-dashboard-grid"><div className="mini-panel"><div className="mini-panel-heading"><div><p className="eyebrow">YOUR COLLECTION</p><h3>What you love</h3></div><Layers3 size={18} /></div>{[{ id: "movie", label: "Films", value: stats.movies }, { id: "tv", label: "TV shows", value: stats.tv }, { id: "anime", label: "Anime", value: stats.anime }].map((item) => <button className="distribution-row" type="button" key={item.id} onClick={() => { setLibraryType(item.id); goTo("library"); }}><span>{item.label}</span><div className="distribution-track"><span style={{ width: `${stats.total ? item.value / stats.total * 100 : 0}%` }} /></div><b>{item.value}</b></button>)}</div><div className="mini-panel"><div className="mini-panel-heading"><div><p className="eyebrow">DON'T MISS A PREMIERE</p><h3>Coming up</h3></div><CalendarClock size={18} /></div>{upcoming.length ? upcoming.slice(0, 3).map((episode, idx) => <button className="upcoming-row" type="button" key={episode.id ? `${episode.id}-${idx}` : idx} onClick={() => { goTo("schedule"); }}><span className="upcoming-date"><b>{new Date(`${episode.date}T12:00:00`).getDate()}</b><small>{new Date(`${episode.date}T12:00:00`).toLocaleDateString(undefined, { month: "short" })}</small></span><span className="upcoming-name"><b>{episode.title}</b><small>{episode.episodeTitle}</small></span><ChevronRight size={15} /></button>) : <div className="mini-empty">Open the calendar to see upcoming episode dates.</div>}<button className="text-action mini-link" type="button" onClick={() => goTo("schedule")}>Open calendar <ArrowUpRight size={14} /></button></div></section>
            <footer className="page-footer"><span>Media Ledger <b>·</b> Made for stories worth remembering.</span><span>Metadata from TVmaze, Jikan and TMDB when configured.</span></footer>
          </div>}

          {activeNav === "discover" && <div className="page-view">
            <div className="page-heading-block"><div><p className="eyebrow"><Compass size={13} /> FIND YOUR NEXT FAVOURITE</p><h1>Discover<span>.</span></h1><p className="welcome-sub">Every genre, every screen, one place to explore.</p></div><div className="discover-heading-art"><Telescope size={28} /><span>THE POSSIBILITIES ARE ENDLESS</span></div></div>
            <div className="discover-tools"><div className="category-tabs">{CATEGORIES.map((cat) => <button type="button" key={cat.id} className={category === cat.id ? "category-tab active" : "category-tab"} onClick={() => { setCategory(cat.id); if (!searchTerm) loadDiscovery(cat.id); else executeSearch(searchTerm, cat.id); }}>{cat.label}</button>)}</div><span className="result-count">{searchTerm ? `Results for “${searchTerm}”` : "Browse all titles"}{!loading && !searchLoading && <b>{filteredItems.length}</b>}</span></div>
            {searchTerm && <div className="search-query-banner"><Search size={15} /><span>Showing matches for <b>{searchTerm}</b></span><button type="button" onClick={() => { setQuery(""); executeSearch(""); }}>Clear search <X size={13} /></button></div>}
            {loading || searchLoading ? <div className="loading-row"><LoaderCircle size={18} className="spin" /> {searchLoading ? "Searching providers…" : "Loading titles…"}</div> : renderCardGrid(filteredItems)}
            <div className="provider-disclaimer"><ShieldCheck size={14} /><span>Metadata comes from independent providers. Ratings, titles and release dates may differ by region.</span><button type="button" onClick={() => setSettingsOpen(true)}>Provider settings</button></div>
          </div>}

          {activeNav === "library" && <div className="page-view">
            <div className="page-heading-block"><div><p className="eyebrow"><Bookmark size={13} /> YOUR PERSONAL ARCHIVE</p><h1>My library<span>.</span></h1><p className="welcome-sub">Your list, your pace. Keep every story organised.</p></div><div className="library-header-actions"><button className="button button-secondary" type="button" onClick={() => setAssistantOpen(true)}><Sparkles size={15} /> Process with AI</button><button className="button button-secondary" type="button" onClick={exportLibrary}><Download size={15} /> Export</button><button className="button button-primary" type="button" onClick={() => goTo("discover")}><Plus size={16} /> Add title</button></div></div>
            <div className="library-summary-strip"><div><Layers3 size={17} /><b>{stats.total}</b><span>titles</span></div><i /><div><Film size={17} /><b>{stats.movies}</b><span>films</span></div><i /><div><Tv size={17} /><b>{stats.tv}</b><span>series</span></div><i /><div><Sparkles size={17} /><b>{stats.anime}</b><span>anime</span></div><i /><div><History size={17} /><b>{stats.episodes}</b><span>episodes logged</span></div></div>
            <div className="library-toolbar"><div className="library-search"><Search size={16} /><input value={libraryQuery} onChange={(e) => setLibraryQuery(e.target.value)} placeholder="Find in your library…" aria-label="Find in library" /></div><div className="toolbar-selects"><label className="sr-only" htmlFor="library-type">Media type</label><select id="library-type" value={libraryType} onChange={(e) => setLibraryType(e.target.value)}><option value="all">All formats</option><option value="movie">Films</option><option value="tv">TV shows</option><option value="anime">Anime</option></select><label className="sr-only" htmlFor="library-sort">Sort library</label><select id="library-sort" value={sortBy} onChange={(e) => setSortBy(e.target.value)}><option value="recent">Recently updated</option><option value="title">Title A–Z</option><option value="rating">Highest rated</option><option value="progress">Most watched</option></select></div></div>
            <div className="library-status-tabs">{[{ id: "all", label: "All titles" }, ...STATUSES].map((status) => <button className={libraryStatus === status.id ? "library-status-tab active" : "library-status-tab"} type="button" key={status.id} onClick={() => setLibraryStatus(status.id)}>{status.label}<span>{status.id === "all" ? library.length : library.filter((item) => item.watchStatus === status.id).length}</span></button>)}</div>
            {renderCardGrid(sortedLibrary)}
            {library.length === 0 && <div className="library-empty-foot"><p>Your collection starts with one title.</p><button className="text-action" type="button" onClick={() => goTo("discover")}>Explore titles <ArrowUpRight size={14} /></button></div>}
            {library.length > 0 && <div className="library-endnote"><CheckCircleIcon /> Your library is saved locally in this browser. Export a backup to move it to another device.</div>}
          </div>}

          {activeNav === "schedule" && <div className="page-view">
            <div className="page-heading-block"><div><p className="eyebrow"><CalendarClock size={13} /> KNOW WHAT'S NEXT</p><h1>Release calendar<span>.</span></h1><p className="welcome-sub">Episode air dates from TVmaze, arranged into a week you can scan.</p></div><span className="live-badge"><span /> LIVE DATA</span></div>
            <div className="schedule-controls"><div className="schedule-date-control"><button type="button" className="icon-button" aria-label="Previous week" onClick={() => { const d = new Date(`${scheduleDate}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 7); setScheduleDate(d.toISOString().slice(0, 10)); }}><ChevronLeft size={17} /></button><label htmlFor="schedule-date"><CalendarDays size={16} /><input id="schedule-date" type="date" value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} /></label><button type="button" className="icon-button" aria-label="Next week" onClick={() => { const d = new Date(`${scheduleDate}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 7); setScheduleDate(d.toISOString().slice(0, 10)); }}><ChevronRight size={17} /></button><button className="button button-quiet" type="button" onClick={() => setScheduleDate(new Date().toISOString().slice(0, 10))}>Today</button></div><label className="country-select"><span>Schedule region</span><select value={country} onChange={(e) => setCountry(e.target.value)}><option value="US">United States</option><option value="GB">United Kingdom</option><option value="CA">Canada</option><option value="AU">Australia</option><option value="JP">Japan</option><option value="DE">Germany</option><option value="FR">France</option><option value="IN">India</option><option value="XX">All / web releases</option></select></label><button className="button button-secondary" type="button" onClick={loadSchedule} disabled={scheduleLoading}><RotateCcw size={14} className={scheduleLoading ? "spin" : ""} /> Refresh</button></div>
            <div className="schedule-date-range"><div><p className="eyebrow">YOUR WEEK AT A GLANCE</p><h2>{dateLabel(scheduleDate)} <span>—</span> {dateLabel(new Date(new Date(`${scheduleDate}T12:00:00Z`).getTime() + 6 * 86400000).toISOString().slice(0, 10))}</h2></div><span>{schedule.length} episodes listed</span></div>
            {scheduleLoading ? <div className="loading-row"><LoaderCircle size={18} className="spin" /> Pulling episode schedules…</div> : schedule.length ? <div className="schedule-list">{Object.entries(schedule.reduce((groups, episode) => { (groups[episode.date] ||= []).push(episode); return groups; }, {})).map(([date, episodes]) => <section className="schedule-day" key={date}><div className="schedule-day-heading"><div className="schedule-day-number"><b>{new Date(`${date}T12:00:00`).getDate()}</b><span>{new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" })}</span></div><div><h3>{dateLabel(date, { weekday: "long", month: "long", day: "numeric" })}</h3><p>{episodes.length} episode{episodes.length !== 1 ? "s" : ""} scheduled</p></div></div><div className="schedule-episodes">{episodes.map((episode, idx) => <button className="schedule-episode" type="button" key={episode.id ? `${episode.id}-${idx}` : idx} onClick={() => { const found = items.find((item) => item.title === episode.title); if (found) setSelected(found); else setToast(`Open “${episode.title}” in Discover for more details.`); }}><div className="schedule-thumb">{episode.poster ? <img src={episode.poster} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : <Tv size={20} />}</div><div className="schedule-episode-copy"><b>{episode.title}</b><span>{episode.episodeTitle}</span><small>{episode.network || "Network not listed"}{episode.season && episode.episode ? ` · S${episode.season} E${episode.episode}` : ""}</small></div><span className="schedule-time">{episode.time || "Time TBA"}</span><ChevronRight size={16} /></button>)}</div></section>)}</div> : <EmptyState icon={CalendarDays} title="No scheduled episodes found" text="TVmaze may not list episodes for these dates or this region. Try another country or week." action="Refresh calendar" onAction={loadSchedule} />}
            <div className="provider-disclaimer"><Info size={14} /><span>The calendar uses TVmaze's public schedule API; broadcast times and regional availability can change.</span><a href="https://www.tvmaze.com/api" target="_blank" rel="noreferrer">TVmaze API docs <ExternalLink size={12} /></a></div>
          </div>}

          <footer className="global-footer"><span>Media Ledger <b>·</b> Your entertainment, thoughtfully organised.</span><button type="button" onClick={() => setSettingsOpen(true)}><ShieldCheck size={13} /> Privacy & data</button></footer>
        </div>
      </main>

      {selected && <DetailModal key={selected.id} item={selected} entry={getLibraryEntry(selected)} onClose={() => setSelected(null)} onSave={addOrUpdate} onRemove={removeItem} onProgress={updateProgress} />}
      {settingsOpen && <div className="modal-backdrop settings-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setSettingsOpen(false); }}><section className="settings-modal" role="dialog" aria-modal="true" aria-label="Settings and data"><div className="settings-heading"><div><p className="eyebrow"><Settings2 size={13} /> MAKE IT YOURS</p><h2>Settings & data</h2><p>Manage metadata sources and protect your library.</p></div><button className="icon-button" type="button" onClick={() => setSettingsOpen(false)} aria-label="Close settings"><X size={19} /></button></div>
        <div className="settings-group"><h3><Activity size={16} /> Metadata providers</h3><div className="settings-provider"><div className="provider-logo provider-tvmaze">TV</div><div><b>TVmaze</b><p>TV discovery, schedules and episode guides</p></div><span className="connection-status"><span /> Public API</span></div><div className="settings-provider"><div className="provider-logo provider-jikan">J</div><div><b>Jikan / MyAnimeList</b><p>Anime catalogue, synopsis and scores</p></div><span className="connection-status"><span /> Public API</span></div><div className="settings-provider"><div className="provider-logo provider-tmdb">TMDB</div><div><b>The Movie Database</b><p>Movies, TV discovery and detailed episode lists</p></div><span className={`connection-status ${health.tmdbConfigured ? "" : "connection-optional"}`}><span />{health.tmdbConfigured ? "Connected" : "Needs API key"}</span></div><p className="settings-help">To enable TMDB: copy <code>.env.example</code> to <code>.env</code>, add a TMDB API key or read token, then restart the server. Credentials stay server-side.</p></div>
        <div className="settings-group"><h3><ShieldCheck size={16} /> Your data</h3><p className="settings-body">Your watchlist, progress and private notes are stored in this browser using local storage. No account or cloud sync is required. Clearing browser data may erase your list; export backups regularly.</p><div className="settings-button-row"><button className="button button-secondary" type="button" onClick={exportLibrary}><Download size={15} /> Export backup</button><label className="button button-secondary import-button"><Upload size={15} /> Import backup<input type="file" accept=".json,application/json" onChange={importLibrary} /></label></div>{importError && <p className="inline-error">{importError}</p>}{importInfo && <p className="inline-success"><Check size={14} /> {importInfo}</p>}{confirmClear ? (<div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "15px" }}><span style={{ fontSize: "10px", color: "#fca5a5" }}>Erase all saved items?</span><button className="button button-quiet danger-text" style={{ padding: "4px 8px", fontSize: "10px" }} type="button" onClick={() => { setLibrary([]); setToast("Library cleared"); setConfirmClear(false); }}>Yes, clear</button><button className="button button-quiet" style={{ padding: "4px 8px", fontSize: "10px" }} type="button" onClick={() => setConfirmClear(false)}>Cancel</button></div>) : (<button className="clear-data-button" type="button" onClick={() => setConfirmClear(true)}> <Trash2 size={14} /> Clear my library</button>)}</div>
        <div className="settings-bottom"><span>Media Ledger v2.1</span><a href="https://github.com/homz7120/Media-Ledger" target="_blank" rel="noreferrer">Open project repository <ArrowUpRight size={13} /></a></div>
      </section></div>}
      {assistantOpen && <AIAssistantModal library={library} fallbackItems={items.length ? items : DEMO_ITEMS} onApplyProgress={updateProgress} onClose={() => setAssistantOpen(false)} />}
      {toast && <div className="toast-message"><Check size={16} />{toast}<button type="button" onClick={() => setToast("")} aria-label="Dismiss message"><X size={14} /></button></div>}
    </div>
  );
}

function CheckCircleIcon() { return <span className="inline-check-icon"><Check size={13} /></span>; }

export default App;
