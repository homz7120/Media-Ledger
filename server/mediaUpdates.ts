import { XMLParser } from "fast-xml-parser";
import { searchComicVineVolumes } from "./externalMetadata.ts";
import { isSafeExternalHttpsUrl } from "./security.ts";
import type { MediaEntry } from "../src/types.ts";

export interface NewsSource {
  id: string;
  name: string;
  url: string;
  types: string[];
  available?: boolean;
}

export interface NewsItem {
  id: string;
  title: string;
  url: string;
  publishedAt: string;
  source: string;
  types: string[];
  comeback: boolean;
  image: string;
  summary: string;
  language?: string;
  chapter?: string | null;
}

export interface NewsResponse {
  items: NewsItem[];
  sources: NewsSource[];
  fetchedAt: string;
}

export type ReaderFeedKey = "3asq" | "batcave";

export const NEWS_SOURCES: NewsSource[] = [
  { id: "deadline", name: "Deadline", url: "https://deadline.com/feed/", types: ["movie", "tv"] },
  { id: "ann", name: "Anime News Network", url: "https://www.animenewsnetwork.com/all/rss.xml", types: ["anime", "manga"] },
  { id: "beat", name: "The Beat", url: "https://www.comicsbeat.com/feed/", types: ["comic"] }
];

const parser = new XMLParser({ ignoreAttributes: false, processEntities: true, htmlEntities: true });

const asRecord = (val: unknown): Record<string, unknown> =>
  val && typeof val === "object" ? (val as Record<string, unknown>) : {};

const list = (value: unknown): unknown[] =>
  value == null ? [] : Array.isArray(value) ? value : [value];

const plain = (value: unknown): string =>
  String(typeof value === "object" && value !== null ? (asRecord(value)["#text"] || "") : (value || ""))
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

export function safeLink(value: unknown): string {
  return isSafeExternalHttpsUrl(value);
}

export function publicationStatus(value: unknown): string {
  const v = String(value || "").toLowerCase().replace(/_/g, " ");
  if (/hiatus|on hiatus|paused/.test(v)) return "hiatus";
  if (/cancel/.test(v)) return "cancelled";
  if (/finished|completed|ended/.test(v)) return "finished";
  if (/ongoing|releasing|publishing/.test(v)) return "ongoing";
  return "unknown";
}

function extractFeedImage(entry: Record<string, unknown>): string {
  const mediaGroup = asRecord(entry["media:group"]);
  const candidates = [
    ...list(entry["media:content"]).map((m) => asRecord(m)["@_url"]),
    ...list(entry["media:thumbnail"]).map((m) => asRecord(m)["@_url"]),
    ...list(entry.enclosure)
      .filter((e) => {
        const typeVal = asRecord(e)["@_type"];
        return !typeVal || String(typeVal).startsWith("image/");
      })
      .map((e) => asRecord(e)["@_url"]),
    asRecord(mediaGroup["media:content"])["@_url"],
    asRecord(mediaGroup["media:thumbnail"])["@_url"]
  ];
  for (const raw of candidates) {
    const u = safeLink(raw);
    if (u) return u;
  }
  const htmlBlob = [
    entry["content:encoded"],
    typeof entry.content === "object" && entry.content !== null ? asRecord(entry.content)["#text"] : entry.content,
    typeof entry.description === "object" && entry.description !== null ? asRecord(entry.description)["#text"] : entry.description,
    typeof entry.summary === "object" && entry.summary !== null ? asRecord(entry.summary)["#text"] : entry.summary
  ]
    .filter(Boolean)
    .join(" ");
  const imgMatch = htmlBlob.match(/<img[^>]+src=["']([^"']+)["']/i);
  if (imgMatch?.[1]) {
    const u = safeLink(imgMatch[1].replace(/&amp;/g, "&"));
    if (u) return u;
  }
  return "";
}

const MAX_OG_IMAGE_CACHE = 500;
const ogImageCache = new Map<string, string>();

function setOgImageCache(key: string, value: string): void {
  if (ogImageCache.size >= MAX_OG_IMAGE_CACHE && !ogImageCache.has(key)) {
    const oldestKey = ogImageCache.keys().next().value;
    if (oldestKey !== undefined) ogImageCache.delete(oldestKey);
  }
  ogImageCache.set(key, value);
}

async function fetchArticleOgImage(articleUrl: string): Promise<string> {
  const safe = safeLink(articleUrl);
  if (!safe) return "";
  if (ogImageCache.has(safe)) return ogImageCache.get(safe) || "";
  try {
    const res = await fetch(safe, {
      signal: AbortSignal.timeout(4000),
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "User-Agent": "Mozilla/5.0 (compatible; MediaLedger/3.0; +https://github.com/homz7120/Media-Ledger)"
      }
    });
    if (!res.ok) {
      setOgImageCache(safe, "");
      return "";
    }
    const html = (await res.text()).slice(0, 80_000);
    const patterns = [
      /<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/i,
      /<meta[^>]+name=["']twitter:image(?::src)?["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image(?::src)?["']/i
    ];
    for (const re of patterns) {
      const m = html.match(re);
      if (m?.[1]) {
        const imgUrl = safeLink(m[1].replace(/&amp;/g, "&"));
        if (imgUrl && !/avatar|icon|logo-small|1x1/i.test(imgUrl)) {
          setOgImageCache(safe, imgUrl);
          return imgUrl;
        }
      }
    }
    setOgImageCache(safe, "");
    return "";
  } catch {
    setOgImageCache(safe, "");
    return "";
  }
}

async function enrichNewsImages(items: NewsItem[]): Promise<NewsItem[]> {
  const missing = items.filter((item) => !item.image).slice(0, 20);
  if (!missing.length) return items;
  for (let i = 0; i < missing.length; i += 5) {
    const batch = missing.slice(i, i + 5);
    await Promise.all(
      batch.map(async (item) => {
        const img = await fetchArticleOgImage(item.url);
        if (img) item.image = img;
      })
    );
  }
  return items;
}

export function parseNews(xml: string, source: NewsSource): NewsItem[] {
  if (!/^\s*<\?xml|^\s*<(rss|feed)\b/i.test(xml) || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Invalid feed");
  const parsed = asRecord(parser.parse(xml));
  const rssChannel = asRecord(asRecord(parsed.rss).channel);
  const feed = asRecord(parsed.feed);
  const entries = rssChannel.item ?? feed.entry;
  if (!parsed.rss && !parsed.feed) throw new Error("Invalid feed");
  if (parsed.rss && !asRecord(parsed.rss).channel) throw new Error("Invalid feed");
  return list(entries).slice(0, 80).flatMap((rawEntry) => {
    const entry = asRecord(rawEntry);
    const title = plain(entry.title);
    const linkValue =
      typeof entry.link === "string"
        ? entry.link
        : asRecord(list(entry.link).find((x) => {
            const rel = asRecord(x)["@_rel"];
            return !rel || rel === "alternate";
          }))["@_href"];
    const url = safeLink(linkValue);
    const date = new Date(String(entry.pubDate || entry.published || entry.updated || ""));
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
    const comeback =
      types.includes("manga") &&
      /resum(?:e|es|ed|ing|ption)|return(?:s|ing)?|end(?:s|ing)?\s+(?:its\s+)?hiatus|comeback/i.test(title) &&
      /manga|manhwa|manhua|hiatus|serialization/i.test(title);
    return [{
      id: url,
      title,
      url,
      publishedAt: date.toISOString(),
      source: source.name,
      types,
      comeback,
      image: extractFeedImage(entry),
      summary: plain(entry.description || entry.summary).slice(0, 280)
    }];
  });
}

export function selectNews(items: NewsItem[], type = "all", comeback = false): NewsItem[] {
  return [
    ...new Map(
      items
        .filter(
          (x) =>
            (type === "all" ||
              x.types.includes(type) ||
              (type === "screen" && x.types.some((t) => ["movie", "tv"].includes(t))) ||
              (type === "anime-manga" && x.types.some((t) => ["anime", "manga"].includes(t)))) &&
            (!comeback || x.comeback)
        )
        .map((x) => [x.url, x] as const)
    ).values()
  ].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

export async function fetchResource(url: string, json = true): Promise<unknown> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(10000),
    headers: {
      Accept: json ? "application/json" : "application/rss+xml, application/xml",
      "User-Agent": "MediaLedger/3.0"
    }
  });
  if (!response.ok) throw new Error(`Source returned ${response.status}`);
  const text = await response.text();
  if (text.length > 4_000_000) throw new Error("Source response too large");
  return json ? JSON.parse(text) : text;
}

// Fixed sources only, shared across requests; a failed source never hides others.
let newsCache: { expires: number; promise: Promise<NewsResponse> } | undefined;

export async function getNews(): Promise<NewsResponse> {
  if (newsCache && newsCache.expires > Date.now()) return newsCache.promise;
  const promise = Promise.all(
    NEWS_SOURCES.map(async (source) => {
      try {
        const xml = (await fetchResource(source.url, false)) as string;
        return { source: { ...source, available: true }, items: parseNews(xml, source) };
      } catch {
        return { source: { ...source, available: false }, items: [] as NewsItem[] };
      }
    })
  ).then(async (results) => {
    const merged = selectNews(results.flatMap((x) => x.items));
    await enrichNewsImages(merged);
    return { items: merged, sources: results.map((x) => x.source), fetchedAt: new Date().toISOString() };
  });
  newsCache = { expires: Date.now() + 600000, promise };
  return promise;
}

export function normalizeManga(rawManga: unknown, language = "en"): MediaEntry {
  const m = asRecord(rawManga);
  const a = asRecord(m.attributes);
  const titleObj = asRecord(a.title) as Record<string, string | undefined>;
  const descObj = asRecord(a.description) as Record<string, string | undefined>;
  const title = titleObj[language] || titleObj.en || titleObj["ja-ro"] || Object.values(titleObj)[0] || "Untitled";
  const relationships = Array.isArray(m.relationships) ? m.relationships : [];
  const coverRel = relationships.find((r) => asRecord(r).type === "cover_art");
  const filename = asRecord(asRecord(coverRel).attributes).fileName;
  const lastChapter = Number(a.lastChapter);
  const tags = Array.isArray(a.tags) ? a.tags : [];
  const idStr = String(m.id || "");
  return {
    id: `mangadex:${idStr}`,
    sourceId: idStr,
    source: "mangadex",
    mediaType: "manga",
    title,
    originalTitle: titleObj.ja || "",
    year: String(a.year || ""),
    poster: filename ? `https://uploads.mangadex.org/covers/${idStr}/${String(filename)}.256.jpg` : "",
    overview: descObj[language] || descObj.en || "",
    genres: tags.map((t) => String(asRecord(asRecord(asRecord(t).attributes).name).en || "")).filter(Boolean),
    status: publicationStatus(a.status),
    episodes: a.status === "completed" && lastChapter > 0 ? lastChapter : null,
    url: `https://mangadex.org/title/${idStr}`,
    translatedLanguages: Array.isArray(a.availableTranslatedLanguages)
      ? a.availableTranslatedLanguages.map(String)
      : []
  };
}

export async function getReadingCatalog({
  type = "manga",
  language = "en",
  status = "all",
  q = ""
}: {
  type?: string;
  language?: string;
  status?: string;
  q?: string;
} = {}): Promise<{ source: string; items: MediaEntry[] }> {
  if (type === "comic") {
    const cvKey = process.env.COMICVINE_API_KEY?.trim();
    if (cvKey) {
      try {
        const items = await searchComicVineVolumes(q, { apiKey: cvKey, limit: 24 });
        if (items.length) return { source: "Comic Vine", items };
      } catch {
        // fall through to Open Library
      }
    }
    const query = new URLSearchParams({
      q: q ? `${q} subject:comics` : "subject:comics",
      limit: "24",
      fields: "key,title,author_name,first_publish_year,cover_i"
    });
    if (language === "ar") query.set("language", "ara");
    const data = asRecord(await fetchResource(`https://openlibrary.org/search.json?${query}`));
    const docs = Array.isArray(data.docs) ? data.docs : [];
    return {
      source: "Open Library",
      items: docs.map((rawD) => {
        const d = asRecord(rawD);
        const keyStr = String(d.key || "");
        return {
          id: `comic:${keyStr.replace(/\//g, "_")}`,
          title: String(d.title || "Untitled"),
          mediaType: "comic",
          status: "unknown",
          episodes: null,
          rating: null,
          ratingSource: "",
          year: String(d.first_publish_year || ""),
          poster: d.cover_i ? `https://covers.openlibrary.org/b/id/${String(d.cover_i)}-M.jpg` : "",
          overview: Array.isArray(d.author_name) ? d.author_name.map(String).join(", ") : "",
          url: `https://openlibrary.org${keyStr}`
        };
      })
    };
  }
  const query = new URLSearchParams({
    limit: "24",
    "includes[]": "cover_art",
    "contentRating[]": "safe",
    "order[followedCount]": "desc",
    "availableTranslatedLanguage[]": language
  });
  query.append("contentRating[]", "suggestive");
  if (q) query.set("title", q);
  const statusMap: Record<string, string> = {
    ongoing: "ongoing",
    finished: "completed",
    hiatus: "hiatus",
    cancelled: "cancelled"
  };
  if (statusMap[status]) query.set("status[]", statusMap[status]);
  try {
    const data = asRecord(await fetchResource(`https://api.mangadex.org/manga?${query}`));
    const rows = Array.isArray(data.data) ? data.data : [];
    return { source: "MangaDex", items: rows.map((m) => normalizeManga(m, language)) };
  } catch (error) {
    if (language === "ar") throw error; // Never substitute English results for Arabic editions.
    const jQuery = new URLSearchParams({ limit: "24", sfw: "true", order_by: "members", sort: "desc" });
    if (q) jQuery.set("q", q);
    const data = asRecord(await fetchResource(`https://api.jikan.moe/v4/manga?${jQuery}`));
    const rows = Array.isArray(data.data) ? data.data : [];
    return {
      source: "Jikan / MyAnimeList",
      items: rows.map((rawM) => {
        const m = asRecord(rawM);
        const score = Number(m.score) > 0 ? Number(Number(m.score).toFixed(1)) : null;
        const images = asRecord(asRecord(m.images).jpg);
        const genres = Array.isArray(m.genres) ? m.genres.map((g) => String(asRecord(g).name || "")).filter(Boolean) : [];
        return {
          id: `jikan-manga:${String(m.mal_id)}`,
          source: "jikan-manga",
          provider: "jikan-manga",
          mediaType: "manga",
          title: String(m.title_english || m.title || "Untitled manga"),
          status: publicationStatus(m.status),
          episodes: Number(m.chapters) || null,
          rating: score,
          malScore: score,
          ratingSource: score ? "MAL" : "",
          poster: String(images.image_url || ""),
          overview: String(m.synopsis || ""),
          url: String(m.url || ""),
          genres
        };
      })
    };
  }
}

export interface ChapterReleaseItem {
  id: string;
  title: string;
  chapter: string | null;
  language: string;
  publishedAt: string;
  url: string;
}

export async function getChapterReleases(language = "en", mangaId = ""): Promise<ChapterReleaseItem[]> {
  const query = new URLSearchParams({
    limit: "40",
    "translatedLanguage[]": language,
    "contentRating[]": "safe",
    "order[publishAt]": "desc",
    "includes[]": "manga",
    includeFuturePublishAt: "0"
  });
  query.append("contentRating[]", "suggestive");
  if (mangaId) query.set("manga", mangaId);
  const data = asRecord(await fetchResource(`https://api.mangadex.org/chapter?${query}`));
  const rows = Array.isArray(data.data) ? data.data : [];
  return rows.flatMap((rawChapter) => {
    const chapter = asRecord(rawChapter);
    const a = asRecord(chapter.attributes);
    const relationships = Array.isArray(chapter.relationships) ? chapter.relationships : [];
    const manga = asRecord(relationships.find((r) => asRecord(r).type === "manga"));
    const mangaTitleObj = asRecord(asRecord(manga.attributes).title) as Record<string, string | undefined>;
    const date = Date.parse(String(a.publishAt || ""));
    if (!Number.isFinite(date) || date > Date.now()) return [];
    const idStr = String(chapter.id || "");
    return [{
      id: idStr,
      title: mangaTitleObj.en || Object.values(mangaTitleObj)[0] || String(a.title || "Manga chapter"),
      chapter: typeof a.chapter === "string" ? a.chapter : null,
      language: String(a.translatedLanguage || language),
      publishedAt: new Date(date).toISOString(),
      url: `https://mangadex.org/chapter/${idStr}`
    }];
  });
}

export const READER_FEEDS: Record<ReaderFeedKey, NewsSource> = {
  "3asq": { id: "3asq", name: "عاشق / 3asq", url: "https://3asq.online/feed/", types: ["manga"] },
  batcave: { id: "batcave", name: "Batcave", url: "https://batcave.biz/rss.xml", types: ["comic"] }
};

export async function getReaderUpdates(source: string): Promise<NewsItem[]> {
  const feed = READER_FEEDS[source as ReaderFeedKey];
  if (!feed) throw new Error("Unknown reader feed");
  const xml = (await fetchResource(feed.url, false)) as string;
  return parseNews(xml, feed).map((item) => ({
    ...item,
    language: source === "3asq" ? "ar" : "en",
    chapter: null
  }));
}
