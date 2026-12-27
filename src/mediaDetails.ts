// Pure shared helpers for external metadata normalization (ratings, synopses,
// spoilers splitting, and YouTube trailer embeds). Zero DOM/Node-only globals
// so both server/ and src/ can import directly.

import type {
  Language,
  MediaEntry,
  RatingBadge,
  SynopsisSplitResult,
  YouTubeTrailer
} from "./types.ts";

const HTML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&#x27;": "'",
  "&lt;": "<",
  "&gt;": ">",
  "&nbsp;": " ",
  "&mdash;": "—",
  "&ndash;": "–"
};

type MediaLike = Partial<MediaEntry> & {
  synopsis?: string | null;
  summary?: string | null;
  score?: number | string | null;
  imdb_score?: number | string | null;
  mal_score?: number | string | null;
  vote_average?: number | string | null;
  tmdb_rating?: number | string | null;
  imdb_rating?: number | string | null;
  anilist_rating?: number | string | null;
  averageScore?: number | string | null;
};

export function cleanSynopsisText(raw: unknown = ""): string {
  if (!raw) return "";
  let text = String(raw);
  text = text.replace(/<br\s*\/?>/gi, "\n\n").replace(/<\/p>/gi, "\n\n");
  text = text.replace(/<[^>]*>/g, " ");
  text = text.replace(/&(?:amp|quot|#39|apos|#x27|lt|gt|nbsp|mdash|ndash);/gi, (m) => {
    return HTML_ENTITIES[m.toLowerCase()] ?? m;
  });
  text = text.replace(/\[Written by MAL Rewrite\]/gi, "");
  text = text.replace(/\(Source:\s*[^)]+\)\s*$/gi, "");
  text = text
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n");
  text = text.replace(/\n{3,}/g, "\n\n").trim();
  return text;
}

export function isPlaceholderOverview(text: unknown = ""): boolean {
  const cleaned = cleanSynopsisText(text);
  if (!cleaned || cleaned.length < 20) return true;
  if (/^(?:comic series|no synopsis.*|cast:\s*.{0,60})$/i.test(cleaned)) return true;
  if (cleaned.length < 45 && !/[.!?。؟]/.test(cleaned)) return true;
  return false;
}

export function normalizeYouTubeTrailer({
  youtubeId,
  embedUrl,
  watchUrl,
  title
}: {
  youtubeId?: string | null;
  embedUrl?: string | null;
  watchUrl?: string | null;
  title?: string | null;
} = {}): YouTubeTrailer | null {
  const safeId = (val: unknown): string => {
    const s = String(val || "").trim();
    return /^[A-Za-z0-9_-]{6,20}$/.test(s) ? s : "";
  };

  let ytId = safeId(youtubeId);
  if (!ytId && embedUrl) {
    const m = String(embedUrl).match(/youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{6,20})/i);
    if (m?.[1]) ytId = m[1];
  }
  if (!ytId && watchUrl) {
    const m = String(watchUrl).match(/(?:youtube\.com\/watch\?[^#]*v=|youtu\.be\/)([A-Za-z0-9_-]{6,20})/i);
    if (m?.[1]) ytId = m[1];
  }

  const label = String(title || "Official Trailer").trim() || "Official Trailer";

  if (ytId) {
    return {
      youtubeId: ytId,
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}?rel=0`,
      watchUrl: `https://www.youtube.com/watch?v=${ytId}`,
      label
    };
  }

  if (watchUrl) {
    try {
      const parsed = new URL(String(watchUrl));
      if (parsed.protocol === "https:") {
        return {
          youtubeId: "",
          embedUrl: "",
          watchUrl: parsed.href,
          label
        };
      }
    } catch {
      // ignore invalid URL
    }
  }

  return null;
}

function validScore(val: unknown): number | null {
  if (val === null || val === undefined || val === "" || val === "N/A") return null;
  let n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n > 10 && n <= 100) n = n / 10;
  if (n > 10) return null;
  return Number(n.toFixed(1));
}

export function getRatingBadge(item: MediaLike | null | undefined): RatingBadge | null {
  if (!item || typeof item !== "object") return null;
  const mediaType = item.mediaType;

  if (mediaType === "movie" || mediaType === "tv") {
    const imdb = validScore(item.imdbRating);
    if (imdb !== null) return { score: imdb, scoreText: imdb.toFixed(1), source: "IMDb" };
    const tmdb = validScore(item.tmdbRating);
    if (tmdb !== null) return { score: tmdb, scoreText: tmdb.toFixed(1), source: "TMDB" };
    const fallback = validScore(item.rating);
    if (fallback !== null) {
      const source =
        item.ratingSource ||
        (item.provider === "tmdb" || item.source === "tmdb"
          ? "TMDB"
          : item.provider === "tvmaze" || item.source === "tvmaze"
            ? "TVmaze"
            : "");
      return { score: fallback, scoreText: fallback.toFixed(1), source: String(source) };
    }
    return null;
  }

  if (mediaType === "anime" || mediaType === "manga") {
    const mal = validScore(item.malScore);
    if (mal !== null) return { score: mal, scoreText: mal.toFixed(1), source: "MAL" };
    const fallback = validScore(item.rating);
    if (fallback !== null) {
      const source =
        item.ratingSource ||
        (["anilist", "anilist-manga"].includes(String(item.source || "")) &&
        item.provider !== "jikan" &&
        item.provider !== "jikan-manga"
          ? "AL"
          : "MAL");
      return { score: fallback, scoreText: fallback.toFixed(1), source: String(source) };
    }
    return null;
  }

  if (mediaType === "comic") {
    const comicScore = validScore(item.rating);
    if (comicScore !== null) {
      return { score: comicScore, scoreText: comicScore.toFixed(1), source: String(item.ratingSource || "") };
    }
    return null;
  }

  const generic = validScore(item.rating);
  if (generic !== null) {
    return { score: generic, scoreText: generic.toFixed(1), source: String(item.ratingSource || "") };
  }
  return null;
}

export function getSecondaryRatingBadges(item: MediaLike | null | undefined): RatingBadge[] {
  if (!item || typeof item !== "object") return [];
  const primary = getRatingBadge(item);
  if (!primary) return [];
  const out: RatingBadge[] = [];
  if (primary.source === "IMDb") {
    const tmdb = validScore(item.tmdbRating);
    if (tmdb !== null) out.push({ score: tmdb, scoreText: tmdb.toFixed(1), source: "TMDB" });
  } else if (primary.source === "MAL") {
    const al = validScore(item.anilistRating);
    if (al !== null) out.push({ score: al, scoreText: al.toFixed(1), source: "AL" });
  }
  return out;
}

function extractConciseIntro(text: string, maxChars = 340): { intro: string; remainder: string } {
  const cleaned = cleanSynopsisText(text);
  if (!cleaned) return { intro: "", remainder: "" };
  const paragraphs = cleaned.split(/\n{2,}/).filter(Boolean);
  const p0 = paragraphs[0] || "";
  if (p0.length <= maxChars) {
    return {
      intro: p0,
      remainder: paragraphs.slice(1).join("\n\n").trim()
    };
  }
  const sentences = p0.split(/(?<=[.!?。؟])\s+/);
  let acc = "";
  for (const s of sentences) {
    const candidate = acc ? `${acc} ${s}` : s;
    if (candidate.length <= maxChars) {
      acc = candidate;
    } else {
      break;
    }
  }
  if (!acc) {
    const slice = p0.slice(0, maxChars);
    const lastSpace = slice.lastIndexOf(" ");
    acc = `${(lastSpace > 80 ? slice.slice(0, lastSpace) : slice).trim()}…`;
  }
  const restOfP0 = p0.length > acc.length ? p0.slice(acc.endsWith("…") ? 0 : acc.length).trim() : "";
  const remainder = [restOfP0, ...paragraphs.slice(1)].filter(Boolean).join("\n\n").trim();
  return { intro: acc, remainder };
}

export function splitSynopsisAndSpoilers(
  item: MediaLike = {},
  lang: Language | string = "en"
): SynopsisSplitResult {
  const deck = cleanSynopsisText(item.deck || "");
  const shortIntro = cleanSynopsisText(item.shortIntro || "");
  const overview = cleanSynopsisText(item.overview || "");
  const description = cleanSynopsisText(item.description || "");
  const fullPlot = cleanSynopsisText(item.fullPlot || "");
  const background = cleanSynopsisText(item.background || "");
  const generatedIntro = cleanSynopsisText(item.generatedIntro || "");
  const generatedPlot = cleanSynopsisText(item.generatedPlot || "");

  let intro = "";
  let hasOfficialIntro = false;
  let spoilerCandidate = "";

  if (!isPlaceholderOverview(deck)) {
    intro = deck;
    hasOfficialIntro = true;
    if (!isPlaceholderOverview(description) && description !== deck) {
      spoilerCandidate = description;
    }
  } else if (!isPlaceholderOverview(shortIntro)) {
    const split = extractConciseIntro(shortIntro, 360);
    intro = split.intro;
    hasOfficialIntro = true;
    if (!isPlaceholderOverview(fullPlot) && fullPlot.length > intro.length + 30) {
      spoilerCandidate = fullPlot;
    } else if (shortIntro.length > intro.length + 20) {
      spoilerCandidate = shortIntro;
    }
  } else {
    const raw = !isPlaceholderOverview(overview)
      ? overview
      : !isPlaceholderOverview(description)
        ? description
        : !isPlaceholderOverview(fullPlot)
          ? fullPlot
          : "";
    if (raw) {
      const split = extractConciseIntro(raw, 340);
      intro = split.intro;
      hasOfficialIntro = true;
      if (!isPlaceholderOverview(fullPlot) && fullPlot.length > raw.length + 30) {
        spoilerCandidate = fullPlot;
      } else if (split.remainder) {
        spoilerCandidate = raw;
      } else {
        spoilerCandidate = "";
      }
    }
  }

  if (background && !spoilerCandidate.includes(background)) {
    spoilerCandidate = spoilerCandidate ? `${spoilerCandidate}\n\n${background}` : background;
  }

  if (generatedPlot) {
    spoilerCandidate = spoilerCandidate ? `${spoilerCandidate}\n\n${generatedPlot}` : generatedPlot;
  }

  const isGeneratedIntro = Boolean(!hasOfficialIntro && generatedIntro);
  if (!hasOfficialIntro) {
    if (generatedIntro) {
      intro = generatedIntro;
    } else {
      intro =
        lang === "ar"
          ? "لا يتوفر ملخص رسمي لهذا العمل من المصدر حالياً."
          : "No official synopsis is available from the provider yet.";
    }
  }

  const trimmedSpoiler = spoilerCandidate.trim();
  const hasExtendedSpoilers = Boolean(trimmedSpoiler && trimmedSpoiler !== intro);
  const fullOverview = cleanSynopsisText(fullPlot || description || overview || deck || "");

  return {
    intro,
    hasOfficialIntro,
    isGeneratedIntro,
    spoilerPlot: trimmedSpoiler,
    hasExtendedSpoilers,
    fullOverview
  };
}

export function buildFallbackGeneratedSummary(
  item: MediaLike = {},
  { lang = "en", mode = "intro" }: { lang?: Language | string; mode?: "intro" | "plot" | string } = {}
): string {
  const title = String(item.title || "Untitled").trim();
  const year = String(item.year || "").trim();
  const genres = Array.isArray(item.genres)
    ? item.genres.map((g) => (typeof g === "string" ? g : g?.name || "")).filter(Boolean).slice(0, 3)
    : [];
  const creator =
    Array.isArray(item.authors) && item.authors.length
      ? item.authors.slice(0, 2).join(", ")
      : String(item.network || "").trim();
  const episodes = Number(item.episodes || item.totalEpisodes || 0) || 0;
  const mediaType = item.mediaType || "tv";

  if (lang === "ar") {
    const typeLabel =
      mediaType === "movie"
        ? "فيلم"
        : mediaType === "anime"
          ? "أنمي"
          : mediaType === "manga"
            ? "مانجا"
            : mediaType === "comic"
              ? "كوميكس / رواية مصوّرة"
              : "مسلسل";
    const unitLabel = mediaType === "manga" || mediaType === "comic" ? "فصلاً/عدداً" : "حلقة";
    const parts = [`"${title}" هو ${typeLabel}`];
    if (year) parts.push(`صدر عام ${year}`);
    if (genres.length) parts.push(`ضمن تصنيفات ${genres.join("، ")}`);
    const s1 = `${parts.join(" ")}.`;
    const details: string[] = [];
    if (creator) details.push(`يرتبط بالجهة/المؤلف: ${creator}`);
    if (episodes > 0 && mediaType !== "movie") details.push(`ويضم حوالي ${episodes} ${unitLabel}`);
    const s2 =
      details.length > 0
        ? `${details.join(" ")}، ولا يتوفر ملخص رسمي موسّع من المصدر حالياً.`
        : mode === "plot"
          ? "لم يوفّر المصدر تفاصيل إضافية للحبكة أو حرق الأحداث لهذا العنوان."
          : "هذه نبذة تعريفية مختصرة مستخلصة من البيانات المتاحة لعدم توفر ملخص رسمي من المصدر.";
    return `${s1} ${s2}`.trim();
  }

  const typeLabel =
    mediaType === "movie"
      ? "film"
      : mediaType === "anime"
        ? "anime series"
        : mediaType === "manga"
          ? "manga"
          : mediaType === "comic"
            ? "comic / graphic novel"
            : "TV series";
  const unitLabel = mediaType === "manga" || mediaType === "comic" ? "chapters/issues" : "episodes";
  const firstParts = [`"${title}" is a${/^[aeiou]/i.test(typeLabel) ? "n" : ""} ${typeLabel}`];
  if (year) firstParts.push(`from ${year}`);
  if (genres.length) firstParts.push(`spanning ${genres.join(", ")}`);
  const s1 = `${firstParts.join(" ")}.`;
  const extraParts: string[] = [];
  if (creator) extraParts.push(`associated with ${creator}`);
  if (episodes > 0 && mediaType !== "movie") extraParts.push(`spanning roughly ${episodes} ${unitLabel}`);
  const s2 =
    extraParts.length > 0
      ? `It is ${extraParts.join(" and ")}; no extended official synopsis is available from the API yet.`
      : mode === "plot"
        ? "The provider did not supply extended spoiler or plot summary details for this title."
        : "This brief overview was generated from available metadata because no official synopsis was returned by the provider.";
  return `${s1} ${s2}`.trim();
}
