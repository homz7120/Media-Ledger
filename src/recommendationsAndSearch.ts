import type { CatalogMediaItem, Language, MediaEntry } from "./types.ts";

export const EXTENDED_CATALOG: CatalogMediaItem[] = [
  { id: "demo-1", provider: "demo", sourceId: "1", mediaType: "tv", title: "The Last of Us", arabicTitle: "ذا لاست أوف أس", keywords: ["zombie", "post-apocalyptic", "hbo", "joel", "ellie", "نهاية العالم"], year: "2023", date: "2023-01-15", overview: "A hardened survivor and a teenage girl cross a dangerous, post-apocalyptic United States in a story about trust, loss, and what it means to survive.", poster: "https://image.tmdb.org/t/p/w500/uKvVjHNqB5VmOrdxqAt2F7J78ED.jpg", backdrop: "https://image.tmdb.org/t/p/w1280/9n2tJBplPbgR2ca05hS5CKXwP2c.jpg", rating: 8.4, genres: ["Drama", "Sci-Fi", "Action"], status: "Ended", seasons: 2, episodes: 16, runtime: 55, network: "HBO" },
  { id: "demo-2", provider: "demo", sourceId: "2", mediaType: "movie", title: "Dune: Part Two", arabicTitle: "كثيب الجزء الثاني", keywords: ["dune", "arrakis", "sci-fi", "paul atreides", "كثيب", "خيال علمي"], year: "2024", date: "2024-02-27", overview: "Paul Atreides unites with Chani and the Fremen while seeking revenge against the conspirators who destroyed his family.", poster: "https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg", backdrop: "https://image.tmdb.org/t/p/w1280/xOMo8BRK7PfcJv9JCnx7s5hj0PX.jpg", rating: 8.2, genres: ["Sci-Fi", "Adventure", "Drama"], status: "Released", episodes: 1, runtime: 166, network: "Warner Bros." },
  { id: "demo-3", provider: "demo", sourceId: "3", mediaType: "anime", title: "Frieren: Beyond Journey's End", originalTitle: "Sousou no Frieren", arabicTitle: "فريرين ما وراء نهاية الرحلة", keywords: ["elf", "magic", "fantasy", "فريرين", "أنمي", "فانتازيا"], year: "2023", date: "2023-09-29", overview: "An elf mage begins a journey to understand the short lives of the people she once travelled beside.", poster: "https://cdn.myanimelist.net/images/anime/1015/138006l.jpg", rating: 9.3, genres: ["Adventure", "Fantasy", "Drama"], status: "Finished Airing", episodes: 28, runtime: 24, network: "Madhouse" },
  { id: "demo-4", provider: "demo", sourceId: "4", mediaType: "tv", title: "Severance", arabicTitle: "سيفيرانس فصل الذاكرة", keywords: ["lumon", "office", "mystery", "thriller", "apple tv", "غموض"], year: "2022", date: "2022-02-18", overview: "Office workers undergo a procedure that splits their memories between work and personal lives. The line between the two begins to blur.", poster: "https://image.tmdb.org/t/p/w500/lFf6LLrQjYldcZItzOkGmMMigP7.jpg", rating: 8.7, genres: ["Mystery", "Drama", "Sci-Fi"], status: "Returning Series", seasons: 2, episodes: 19, runtime: 48, network: "Apple TV+" },
  { id: "demo-5", provider: "demo", sourceId: "5", mediaType: "movie", title: "Interstellar", arabicTitle: "إنترستيلر بين النجوم", keywords: ["space", "nolan", "wormhole", "فضاء", "نولان", "إنترستيلر"], year: "2014", date: "2014-11-05", overview: "A team of explorers travels beyond this galaxy to discover whether mankind has a future among the stars.", poster: "https://image.tmdb.org/t/p/w500/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg", rating: 8.7, genres: ["Sci-Fi", "Drama", "Adventure"], status: "Released", episodes: 1, runtime: 169, network: "Paramount Pictures" },
  { id: "demo-6", provider: "demo", sourceId: "6", mediaType: "anime", title: "Vinland Saga", arabicTitle: "فينلاند ساغا", keywords: ["vikings", "thorfinn", "war", "فايكنج", "فينلاند"], year: "2019", date: "2019-07-08", overview: "A young warrior grows up in a world shaped by Viking raids, revenge, and the search for a land without war.", poster: "https://cdn.myanimelist.net/images/anime/1500/103005l.jpg", rating: 8.8, genres: ["Action", "Historical", "Drama"], status: "Finished Airing", episodes: 48, runtime: 24, network: "MAPPA" },
  { id: "demo-7", provider: "demo", sourceId: "7", mediaType: "tv", title: "Arcane", arabicTitle: "أركين", keywords: ["league of legends", "jinx", "vi", "animation", "netflix", "أركين"], year: "2021", date: "2021-11-06", overview: "Two sisters find themselves on opposing sides of a conflict between the shining city of Piltover and its dangerous undercity.", poster: "https://image.tmdb.org/t/p/w500/fqldf2t8ztc9aiwn3k6mlX3tvRT.jpg", rating: 9.0, genres: ["Animation", "Action", "Sci-Fi"], status: "Ended", seasons: 2, episodes: 18, runtime: 42, network: "Netflix" },
  { id: "demo-8", provider: "demo", sourceId: "8", mediaType: "movie", title: "Spider-Man: Across the Spider-Verse", arabicTitle: "سبايدرمان عبر عالم العنكبوت", keywords: ["spiderman", "miles morales", "marvel", "سبايدر مان", "انيميشن"], year: "2023", date: "2023-06-02", overview: "Miles Morales journeys across the multiverse and encounters a team of Spider-People protecting its existence.", poster: "https://image.tmdb.org/t/p/w500/8Vt6mWEReuy4Of61Lnj5Xj704m8.jpg", rating: 8.4, genres: ["Animation", "Action", "Adventure"], status: "Released", episodes: 1, runtime: 140, network: "Sony Pictures" },
  { id: "demo-9", provider: "demo", sourceId: "9", mediaType: "anime", title: "Solo Leveling", originalTitle: "Ore dake Level Up na Ken", arabicTitle: "سولو ليفلينج ارتقاء المستوى المنفرد", keywords: ["sung jinwoo", "hunter", "dungeon", "سولو ليفلينج"], year: "2024", date: "2024-01-07", overview: "The world's weakest hunter discovers a mysterious system that lets him grow stronger without limits.", poster: "https://cdn.myanimelist.net/images/anime/1801/142390l.jpg", rating: 8.2, genres: ["Action", "Fantasy", "Adventure"], status: "Finished Airing", episodes: 25, runtime: 24, network: "A-1 Pictures" },
  { id: "demo-10", provider: "demo", sourceId: "10", mediaType: "tv", title: "Shōgun", originalTitle: "Shogun", arabicTitle: "شوغون", keywords: ["samurai", "japan", "historical", "شوغون", "ساموراي"], year: "2024", date: "2024-02-27", overview: "A shipwrecked English sailor becomes entangled in the political struggles of feudal Japan.", poster: "https://image.tmdb.org/t/p/w500/7O4iVfOMQmdCSxhOg1WnzG1AgYT.jpg", rating: 8.6, genres: ["Drama", "Historical", "Action"], status: "Ended", seasons: 1, episodes: 10, runtime: 60, network: "FX" },
  { id: "demo-11", provider: "demo", sourceId: "11", mediaType: "movie", title: "The Batman", arabicTitle: "ذا باتمان الرجل الوطواط", keywords: ["batman", "gotham", "dc", "detective", "باتمان"], year: "2022", date: "2022-03-01", overview: "Batman investigates a series of murders that expose corruption in Gotham City.", poster: "https://image.tmdb.org/t/p/w500/74xTEgt7R36Fpooo50r9T25onhq.jpg", rating: 7.8, genres: ["Crime", "Mystery", "Action"], status: "Released", episodes: 1, runtime: 176, network: "Warner Bros." },
  { id: "demo-12", provider: "demo", sourceId: "12", mediaType: "anime", title: "Attack on Titan", originalTitle: "Shingeki no Kyojin", arabicTitle: "هجوم العمالقة", keywords: ["aot", "eren", "titans", "هجوم العمالقة", "شينجيكي"], year: "2013", date: "2013-04-07", overview: "Humanity fights for survival behind enormous walls as the truth about the Titans slowly unfolds.", poster: "https://cdn.myanimelist.net/images/anime/10/47347l.jpg", rating: 9.1, genres: ["Action", "Drama", "Mystery"], status: "Finished Airing", episodes: 87, runtime: 24, network: "MAPPA" },
  { id: "demo-13", provider: "demo", sourceId: "13", mediaType: "tv", title: "Dark", arabicTitle: "دارك ظلام", keywords: ["time travel", "germany", "sci-fi", "mystery", "دارك", "السفر عبر الزمن"], year: "2017", date: "2017-12-01", overview: "A missing child sets four families on a frantic hunt for answers as they unearth a mind-bending mystery that spans three generations.", poster: "https://image.tmdb.org/t/p/w500/apbrbWs8M9lyOpJYU5WXrpFbk1Z.jpg", rating: 8.8, genres: ["Mystery", "Sci-Fi", "Drama"], status: "Ended", seasons: 3, episodes: 26, runtime: 53, network: "Netflix" },
  { id: "demo-14", provider: "demo", sourceId: "14", mediaType: "anime", title: "Jujutsu Kaisen", arabicTitle: "جوجوتسو كايسن", keywords: ["jjk", "gojo", "sukuna", "curses", "جوجوتسو"], year: "2020", date: "2020-10-03", overview: "A boy swallows a cursed talisman and becomes cursed himself, entering a shaman's school to exorcise demons.", poster: "https://cdn.myanimelist.net/images/anime/1171/109222l.jpg", rating: 8.6, genres: ["Action", "Fantasy"], status: "Returning Series", episodes: 47, runtime: 24, network: "MAPPA" },
  { id: "demo-15", provider: "demo", sourceId: "15", mediaType: "movie", title: "Oppenheimer", arabicTitle: "أوبنهايمر", keywords: ["nolan", "history", "biography", "أوبنهايمر", "نولان"], year: "2023", date: "2023-07-21", overview: "The story of American scientist J. Robert Oppenheimer and his role in the development of the atomic bomb.", poster: "https://image.tmdb.org/t/p/w500/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg", rating: 8.3, genres: ["Drama", "Historical"], status: "Released", episodes: 1, runtime: 180, network: "Universal Pictures" },
  { id: "demo-16", provider: "demo", sourceId: "16", mediaType: "anime", title: "Monster", originalTitle: "Monster", arabicTitle: "مونستر الوحش", keywords: ["tenma", "johan", "psychological", "thriller", "مونستر"], year: "2004", date: "2004-04-07", overview: "A brilliant neurosurgeon saves a young boy's life, only to discover years later that the boy has grown into a sociopathic mastermind.", poster: "https://cdn.myanimelist.net/images/anime/10/18793l.jpg", rating: 8.9, genres: ["Mystery", "Drama", "Crime"], status: "Finished Airing", episodes: 74, runtime: 24, network: "Madhouse" }
];

export function normalizeSearchText(value: unknown = ""): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[-_:.'’"!?،؛]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function scoreSearchMatch(
  item: CatalogMediaItem | null | undefined,
  rawQuery: string
): number {
  if (!item || !rawQuery) return 0;
  const query = normalizeSearchText(rawQuery);
  if (!query) return 0;

  const title = normalizeSearchText(item.title);
  const compactTitle = title.replace(/\s+/g, "");
  const compactQuery = query.replace(/\s+/g, "");
  const originalTitle = normalizeSearchText(item.originalTitle);
  const arabicTitle = normalizeSearchText(item.arabicTitle);
  const overview = normalizeSearchText(item.overview);
  const network = normalizeSearchText(item.network);
  const genres = (item.genres || []).map((g) => normalizeSearchText(typeof g === "string" ? g : g?.name)).join(" ");
  const keywords = (item.keywords || []).map((k) => normalizeSearchText(k)).join(" ");

  if (title === query || arabicTitle === query || originalTitle === query || compactTitle === compactQuery) {
    return 100;
  }
  if (title.startsWith(query) || arabicTitle.startsWith(query) || compactTitle.startsWith(compactQuery)) {
    return 90;
  }
  if (title.includes(query) || arabicTitle.includes(query) || originalTitle.includes(query) || compactTitle.includes(compactQuery)) {
    return 80;
  }
  if (keywords.includes(query) || genres.includes(query) || network.includes(query)) {
    return 65;
  }

  // Tokenized matching: all query words appear across searchable fields
  const tokens = query.split(" ").filter((t) => t.length >= 2);
  if (tokens.length > 0) {
    const haystack = `${title} ${compactTitle} ${originalTitle} ${arabicTitle} ${keywords} ${genres} ${network} ${overview}`;
    const matchedTokens = tokens.filter((tok) => haystack.includes(tok));
    if (matchedTokens.length === tokens.length) return 60;
    if (tokens.length > 1 && matchedTokens.length >= Math.ceil(tokens.length * 0.65)) return 40;
  }

  return 0;
}

export function searchMediaItems(
  items: CatalogMediaItem[] = [],
  rawQuery = "",
  category = "all"
): CatalogMediaItem[] {
  const poolMap = new Map<string, CatalogMediaItem>();
  for (const item of [...(items || []), ...EXTENDED_CATALOG]) {
    if (!item || !item.id || !item.title) continue;
    const existing = poolMap.get(item.id);
    poolMap.set(
      item.id,
      existing
        ? {
            ...item,
            ...existing,
            arabicTitle: item.arabicTitle || existing.arabicTitle,
            keywords: item.keywords || existing.keywords
          }
        : item
    );
  }
  let pool = [...poolMap.values()];
  if (category && category !== "all") {
    pool = pool.filter((item) => item.mediaType === category);
  }

  const trimmed = String(rawQuery || "").trim();
  if (!trimmed) return pool;

  return pool
    .map((item) => ({ item, score: scoreSearchMatch(item, trimmed) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || Number(b.item.rating || 0) - Number(a.item.rating || 0))
    .map((entry) => entry.item);
}

export function getRecommendations({
  library = [],
  pool = [],
  filterMode = "all",
  lang = "en",
  limit = 6
}: {
  library?: MediaEntry[];
  pool?: CatalogMediaItem[];
  filterMode?: string;
  lang?: Language | string;
  limit?: number;
} = {}): CatalogMediaItem[] {
  const safeLibrary = Array.isArray(library) ? library : [];
  const completedIds = new Set(
    safeLibrary.filter((x) => x.watchStatus === "completed").map((x) => x.id)
  );
  const libraryIds = new Set(safeLibrary.map((x) => x.id));
  const watchingItems = safeLibrary.filter((x) => x.watchStatus === "watching");

  // Compute genre & format affinity from user's library
  const genreWeights: Record<string, number> = {};
  const typeWeights: Record<string, number> = { movie: 1, tv: 1, anime: 1 };
  for (const entry of safeLibrary) {
    const multiplier =
      entry.watchStatus === "watching"
        ? 2.5
        : entry.watchStatus === "completed"
          ? 2.0
          : 1.2;
    const scoreBoost = Number(entry.userScore || entry.rating || 8) / 8;
    const weight = multiplier * scoreBoost;
    if (entry.mediaType && typeWeights[entry.mediaType] !== undefined) {
      typeWeights[entry.mediaType] += weight * 0.5;
    }
    for (const rawGenre of entry.genres || []) {
      const g = typeof rawGenre === "string" ? rawGenre : rawGenre?.name;
      if (!g) continue;
      genreWeights[g.toLowerCase()] = (genreWeights[g.toLowerCase()] || 0) + weight;
    }
  }

  // Merge candidate pool with EXTENDED_CATALOG
  const mergedMap = new Map<string, CatalogMediaItem>();
  for (const item of [...EXTENDED_CATALOG, ...(pool || [])]) {
    if (!item || !item.id || !item.title) continue;
    if (completedIds.has(item.id)) continue;
    if (!mergedMap.has(item.id)) {
      mergedMap.set(item.id, item);
    }
  }

  // Prefer recommending titles not yet in library (or planned titles if pool is small)
  let candidates = [...mergedMap.values()].filter((item) => !libraryIds.has(item.id));
  if (candidates.length < limit) {
    const plannedExtras = [...mergedMap.values()].filter(
      (item) => libraryIds.has(item.id) && !completedIds.has(item.id)
    );
    candidates = [...candidates, ...plannedExtras];
  }

  const scored = candidates.map((item) => {
    const itemGenres = (item.genres || []).map((g) => (typeof g === "string" ? g : g?.name || "")).filter(Boolean);
    let genreScore = 0;
    const matchedGenres: string[] = [];
    for (const g of itemGenres) {
      const w = genreWeights[g.toLowerCase()] || 0;
      if (w > 0) {
        genreScore += w * 8;
        matchedGenres.push(g);
      }
    }

    const typeScore = (typeWeights[item.mediaType] || 1) * 5;
    const ratingScore = Number(item.rating || 7.5) * 4;

    // Find most similar currently-watching item
    let similarWatching: MediaEntry | null = null;
    for (const wItem of watchingItems) {
      const wGenres = (wItem.genres || []).map((g) => (typeof g === "string" ? g.toLowerCase() : ""));
      const overlap = itemGenres.filter((g) => wGenres.includes(g.toLowerCase()));
      if (overlap.length > 0 || wItem.mediaType === item.mediaType) {
        similarWatching = wItem;
        break;
      }
    }

    const rawTotal = 45 + Math.min(35, genreScore) + Math.min(10, typeScore) + Math.min(9, (Number(item.rating || 8) - 7) * 4);
    const matchPercent = Math.max(78, Math.min(99, Math.round(rawTotal)));

    let reasonEn = `Acclaimed ${item.mediaType === "anime" ? "Anime" : item.mediaType === "movie" ? "Film" : "Series"} (${Number(item.rating || 8).toFixed(1)}★)`;
    let reasonAr = `عمل مميز بتقييم ${Number(item.rating || 8).toFixed(1)}★ يناسب قائمتك`;

    if (similarWatching && matchedGenres.length > 0) {
      reasonEn = `Because you're watching ${similarWatching.title} (${matchedGenres.slice(0, 2).join(" · ")})`;
      reasonAr = `لأنك تتابع ${similarWatching.title} (${matchedGenres.slice(0, 2).join(" · ")})`;
    } else if (matchedGenres.length > 0) {
      reasonEn = `Matches your interest in ${matchedGenres.slice(0, 2).join(" & ")}`;
      reasonAr = `يطابق اهتمامك بتصنيف ${matchedGenres.slice(0, 2).join(" و ")}`;
    }

    return {
      ...item,
      matchPercent,
      matchedGenres,
      hasSimilarWatching: Boolean(similarWatching),
      reason: lang === "ar" ? reasonAr : reasonEn,
      reasonEn,
      reasonAr,
      _sortScore: genreScore + typeScore + ratingScore
    };
  });

  let filtered = scored;
  if (filterMode === "taste") {
    filtered = scored.filter((x) => x.matchedGenres.length > 0 || x.matchPercent >= 88);
  } else if (filterMode === "similar") {
    filtered = scored.filter((x) => x.hasSimilarWatching);
  } else if (filterMode === "top") {
    filtered = [...scored].sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    return filtered.slice(0, limit);
  }

  if (filtered.length === 0) filtered = scored;
  filtered.sort((a, b) => b._sortScore - a._sortScore);
  return filtered.slice(0, limit);
}
