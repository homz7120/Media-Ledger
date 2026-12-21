import { XMLParser } from "fast-xml-parser";

export const NEWS_SOURCES = [
  { id: "deadline", name: "Deadline", url: "https://deadline.com/feed/", types: ["movie", "tv"] },
  { id: "ann", name: "Anime News Network", url: "https://www.animenewsnetwork.com/all/rss.xml", types: ["anime", "manga"] },
  { id: "beat", name: "The Beat", url: "https://www.comicsbeat.com/feed/", types: ["comic"] }
];
const parser = new XMLParser({ ignoreAttributes: false, processEntities: true, htmlEntities: true });
const list = (value) => value == null ? [] : Array.isArray(value) ? value : [value];
const plain = (value) => String(typeof value === "object" ? value?.["#text"] || "" : value || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
export function safeLink(value) {
  try { const url = new URL(String(value)); return url.protocol === "https:" ? url.href : ""; } catch { return ""; }
}
export function publicationStatus(value) {
  const v = String(value || "").toLowerCase().replace(/_/g, " ");
  if (/hiatus|on hiatus|paused/.test(v)) return "hiatus";
  if (/cancel/.test(v)) return "cancelled";
  if (/finished|completed|ended/.test(v)) return "finished";
  if (/ongoing|releasing|publishing/.test(v)) return "ongoing";
  return "unknown";
}
export function parseNews(xml, source) {
  if (!/^\s*<\?xml|^\s*<(rss|feed)\b/i.test(xml) || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Invalid feed");
  const parsed = parser.parse(xml);
  const entries = parsed.rss?.channel?.item ?? parsed.feed?.entry;
  if (!parsed.rss?.channel && !parsed.feed) throw new Error("Invalid feed");
  return list(entries).slice(0, 80).flatMap((entry) => {
    const title = plain(entry.title);
    const linkValue = typeof entry.link === "string" ? entry.link : list(entry.link).find((x) => !x["@_rel"] || x["@_rel"] === "alternate")?.["@_href"];
    const url = safeLink(linkValue);
    const date = new Date(entry.pubDate || entry.published || entry.updated || "");
    if (!title || !url || !Number.isFinite(date.getTime())) return [];
    const tags = list(entry.category).map(plain).join(" ");
    let types = source.types;
    const text = `${title} ${tags}`;
    if (source.id === "ann") {
      const manga = /manga|manhwa|manhua|webtoon|chapter|volume/i.test(text);
      const anime = /anime|animation|crunchyroll|episode/i.test(text);
      types = manga && !anime ? ["manga"] : anime && !manga ? ["anime"] : source.types;
    } else if (source.id === "deadline") {
      const movie = /film|movie|box office|cinema/i.test(text);
      const tv = /television|\btv\b|series|season|showrunner/i.test(text);
      types = movie && !tv ? ["movie"] : tv && !movie ? ["tv"] : source.types;
    }
    // Coverage of a possible return is not an official chapter release date.
    const comeback = types.includes("manga") && /resum(?:e|es|ed|ing|ption)|return(?:s|ing)?|end(?:s|ing)?\s+(?:its\s+)?hiatus|comeback/i.test(title)
      && /manga|manhwa|manhua|hiatus|serialization/i.test(title);
    return [{ id: url, title, url, publishedAt: date.toISOString(), source: source.name, types, comeback,
      summary: plain(entry.description || entry.summary).slice(0, 280) }];
  });
}
export function selectNews(items, type = "all", comeback = false) {
  return [...new Map(items.filter((x) => (type === "all" || x.types.includes(type) || (type === "screen" && x.types.some((t) => ["movie", "tv"].includes(t))) || (type === "anime-manga" && x.types.some((t) => ["anime", "manga"].includes(t)))) && (!comeback || x.comeback)).map((x) => [x.url, x])).values()]
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}
export async function fetchResource(url, json = true) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { Accept: json ? "application/json" : "application/rss+xml, application/xml", "User-Agent": "MediaLedger/3.0" } });
  if (!response.ok) throw new Error(`Source returned ${response.status}`);
  const text = await response.text();
  if (text.length > 4_000_000) throw new Error("Source response too large");
  return json ? JSON.parse(text) : text;
}
// Fixed sources only, shared across requests; a failed source never hides others.
let newsCache;
export async function getNews() {
  if (newsCache && newsCache.expires > Date.now()) return newsCache.promise;
  const promise = Promise.all(NEWS_SOURCES.map(async (source) => {
    try { return { source: { ...source, available: true }, items: parseNews(await fetchResource(source.url, false), source) }; }
    catch { return { source: { ...source, available: false }, items: [] }; }
  })).then((results) => ({ items: selectNews(results.flatMap((x) => x.items)), sources: results.map((x) => x.source), fetchedAt: new Date().toISOString() }));
  newsCache = { expires: Date.now() + 600000, promise };
  return promise;
}
export function normalizeManga(m, language = "en") {
  const a = m.attributes || {};
  const title = a.title?.[language] || a.title?.en || a.title?.["ja-ro"] || Object.values(a.title || {})[0] || "Untitled";
  const filename = m.relationships?.find((r) => r.type === "cover_art")?.attributes?.fileName;
  const lastChapter = Number(a.lastChapter);
  return { id: `mangadex:${m.id}`, sourceId: m.id, source: "mangadex", mediaType: "manga", title,
    originalTitle: a.title?.ja || "", year: String(a.year || ""),
    poster: filename ? `https://uploads.mangadex.org/covers/${m.id}/${filename}.256.jpg` : "",
    overview: a.description?.[language] || a.description?.en || "", genres: (a.tags || []).map((t) => t.attributes?.name?.en).filter(Boolean),
    status: publicationStatus(a.status), episodes: a.status === "completed" && lastChapter > 0 ? lastChapter : null,
    url: `https://mangadex.org/title/${m.id}`, translatedLanguages: a.availableTranslatedLanguages || [] };
}
export async function getReadingCatalog({ type = "manga", language = "en", status = "all", q = "" } = {}) {
  if (type === "comic") {
    const query = new URLSearchParams({ q: q ? `${q} subject:comics` : "subject:comics", limit: "24", fields: "key,title,author_name,first_publish_year,cover_i" });
    if (language === "ar") query.set("language", "ara");
    const data = await fetchResource(`https://openlibrary.org/search.json?${query}`);
    return { source: "Open Library", items: (data.docs || []).map((d) => ({ id: `comic:${d.key.replace(/\//g, "_")}`, title: d.title, mediaType: "comic", status: "unknown", episodes: null,
      year: String(d.first_publish_year || ""), poster: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-M.jpg` : "", overview: (d.author_name || []).join(", "), url: `https://openlibrary.org${d.key}` })) };
  }
  const query = new URLSearchParams({ limit: "24", "includes[]": "cover_art", "contentRating[]": "safe", "order[followedCount]": "desc", "availableTranslatedLanguage[]": language });
  query.append("contentRating[]", "suggestive");
  if (q) query.set("title", q);
  const statusMap = { ongoing: "ongoing", finished: "completed", hiatus: "hiatus", cancelled: "cancelled" };
  if (statusMap[status]) query.set("status[]", statusMap[status]);
  try {
    const data = await fetchResource(`https://api.mangadex.org/manga?${query}`);
    return { source: "MangaDex", items: (data.data || []).map((m) => normalizeManga(m, language)) };
  } catch (error) {
    if (language === "ar") throw error; // Never substitute English results for Arabic editions.
    const query = new URLSearchParams({ limit: "24", sfw: "true", order_by: "members", sort: "desc" });
    if (q) query.set("q", q);
    const data = await fetchResource(`https://api.jikan.moe/v4/manga?${query}`);
    return { source: "Jikan / MyAnimeList", items: (data.data || []).map((m) => ({ id: `jikan-manga:${m.mal_id}`, source: "jikan-manga", mediaType: "manga", title: m.title_english || m.title, status: publicationStatus(m.status), episodes: m.chapters || null, poster: m.images?.jpg?.image_url || "", overview: m.synopsis || "", url: m.url, genres: (m.genres || []).map((g) => g.name) })) };
  }
}
export async function getChapterReleases(language = "en", mangaId = "") {
  const query = new URLSearchParams({ limit: "40", "translatedLanguage[]": language, "contentRating[]": "safe", "order[publishAt]": "desc", "includes[]": "manga", includeFuturePublishAt: "0" });
  query.append("contentRating[]", "suggestive");
  if (mangaId) query.set("manga", mangaId);
  const data = await fetchResource(`https://api.mangadex.org/chapter?${query}`);
  return (data.data || []).flatMap((chapter) => {
    const a = chapter.attributes || {};
    const manga = chapter.relationships?.find((r) => r.type === "manga");
    const date = Date.parse(a.publishAt);
    if (!Number.isFinite(date) || date > Date.now()) return [];
    return [{ id: chapter.id, title: manga?.attributes?.title?.en || Object.values(manga?.attributes?.title || {})[0] || a.title || "Manga chapter",
      chapter: a.chapter, language: a.translatedLanguage, publishedAt: new Date(date).toISOString(), url: `https://mangadex.org/chapter/${chapter.id}` }];
  });
}

export const READER_FEEDS = {
  "3asq": { id: "3asq", name: "عاشق / 3asq", url: "https://3asq.online/feed/", types: ["manga"] },
  batcave: { id: "batcave", name: "Batcave", url: "https://batcave.biz/rss.xml", types: ["comic"] }
};
export async function getReaderUpdates(source) {
  const feed = READER_FEEDS[source];
  if (!feed) throw new Error("Unknown reader feed");
  return parseNews(await fetchResource(feed.url, false), feed).map((item) => ({ ...item, language: source === "3asq" ? "ar" : "en", chapter: null }));
}
