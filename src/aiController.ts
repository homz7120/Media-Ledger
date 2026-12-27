import { EXTENDED_CATALOG, getRecommendations, scoreSearchMatch } from "./recommendationsAndSearch.ts";
import { buildUserTasteProfile } from "./tasteProfile.ts";
import { auditLibrary } from "./libraryAudit.ts";
import type {
  AIAction,
  AICommandContext,
  AICommandResult,
  CatalogMediaItem,
  HealthStatusLike,
  Language,
  LibraryAnomaly,
  MediaEntry,
  SystemMonitorReport
} from "./types.ts";

export function buildSystemMonitorReport({
  library = [],
  activeNav = "home",
  lang = "ar",
  searchTerm = "",
  category = "all",
  health = {}
}: {
  library?: MediaEntry[];
  activeNav?: string;
  lang?: string;
  searchTerm?: string;
  category?: string;
  health?: HealthStatusLike;
} = {}): SystemMonitorReport {
  const safeLib = Array.isArray(library) ? library : [];
  const watching = safeLib.filter((x) => x.watchStatus === "watching");
  const planned = safeLib.filter((x) => x.watchStatus === "planned");
  const completed = safeLib.filter((x) => x.watchStatus === "completed");
  const dropped = safeLib.filter((x) => x.watchStatus === "dropped");
  const episodesLogged = safeLib.reduce((sum, x) => sum + (Number(x.currentEpisode) || 0), 0);

  const anomalies: LibraryAnomaly[] = [];
  for (const item of safeLib) {
    const cur = Number(item.currentEpisode || 0);
    const tot = Number(item.totalEpisodes || item.episodes || 0);
    if (item.mediaType !== "movie" && tot === 0) {
      anomalies.push({ id: item.id, title: item.title, type: "missing_total", detail: "Episode total is 0/unknown" });
    }
    if (tot > 0 && cur > tot) {
      anomalies.push({ id: item.id, title: item.title, type: "exceeds_total", detail: `Watched (${cur}) exceeds total (${tot})` });
    }
    if (item.watchStatus === "watching" && tot > 0 && cur >= tot) {
      anomalies.push({ id: item.id, title: item.title, type: "should_be_completed", detail: `Watched ${cur}/${tot} but status is still 'watching'` });
    }
    if (item.watchStatus === "completed" && item.mediaType !== "movie" && tot > 0 && cur < tot) {
      anomalies.push({ id: item.id, title: item.title, type: "incomplete_counter", detail: `Marked 'completed' at ${cur}/${tot}` });
    }
  }

  const auditLang: Language = lang === "en" ? "en" : "ar";
  const auditReport = auditLibrary(safeLib, auditLang);
  for (const issue of auditReport.issues) {
    if (
      issue.type === "zero_ep_watching" ||
      issue.type === "partial_season_completed" ||
      issue.type === "anime_misclassified" ||
      issue.type === "duplicate_entries"
    ) {
      anomalies.push({
        id: issue.entryId,
        title: issue.title,
        type: issue.type,
        detail: issue.detail
      });
    }
  }

  return {
    totalTitles: safeLib.length,
    watchingCount: watching.length,
    plannedCount: planned.length,
    completedCount: completed.length,
    droppedCount: dropped.length,
    episodesLogged,
    anomaliesCount: anomalies.length,
    anomalies,
    activeNav,
    lang,
    searchTerm,
    category,
    apiStatus: health?.offline ? "offline" : "online",
    tmdbConfigured: Boolean(health?.tmdbConfigured),
    geminiConfigured: Boolean(health?.geminiConfigured),
    healthScore: Math.max(0, 100 - anomalies.length * 12)
  };
}

function findBestItemMatch(queryText: string, list: CatalogMediaItem[] = []): CatalogMediaItem | null {
  let best: CatalogMediaItem | null = null;
  let bestScore = 0;
  for (const item of list) {
    const score = scoreSearchMatch(item, queryText);
    // Also check if item title or arabicTitle appears inside queryText
    const normQuery = String(queryText || "").toLowerCase();
    const titleInQuery = item.title && normQuery.includes(item.title.toLowerCase()) ? 85 : 0;
    const arInQuery = item.arabicTitle && normQuery.includes(item.arabicTitle.toLowerCase()) ? 85 : 0;
    const finalScore = Math.max(score, titleInQuery, arInQuery);
    if (finalScore > bestScore) {
      bestScore = finalScore;
      best = item;
    }
  }
  return bestScore >= 40 ? best : null;
}

export function parseLocalAICommand(
  message = "",
  context: AICommandContext = {}
): AICommandResult {
  const text = String(message || "").trim();
  const library = Array.isArray(context.library) ? context.library : [];
  const catalog: CatalogMediaItem[] = [...library, ...EXTENDED_CATALOG, ...(context.pool || [])];
  const lang = context.lang || (/[\u0600-\u06FF]/.test(text) ? "ar" : "en");
  const actions: AIAction[] = [];

  // 1. Language switch commands
  if (/(حول.*عرب|اللغة.*عرب|بالعربي|switch.*arabic|language.*arabic)/i.test(text)) {
    actions.push({ type: "SET_LANGUAGE", lang: "ar" });
    return {
      actions,
      reply: "تم تحويل لغة البرنامج إلى اللغة العربية (RTL) بنجاح."
    };
  }
  if (/(حول.*انجليز|حول.*إنجليز|اللغة.*انجليز|switch.*english|language.*english)/i.test(text)) {
    actions.push({ type: "SET_LANGUAGE", lang: "en" });
    return {
      actions,
      reply: "Switched application language to English (LTR) successfully."
    };
  }

  // 2. Auto-fix / repair library anomalies
  if (/(اصلح|أصلح|تصحيح|فحص.*اصلاح|auto-?fix|repair|fix.*library|fix.*counter)/i.test(text)) {
    actions.push({ type: "AUTO_FIX_LIBRARY" });
    return {
      actions,
      reply:
        lang === "ar"
          ? "تم فحص المكتبة وتنفيذ الإصلاح التلقائي: تم تحديث إجمالي الحلقات الناقصة وضبط حالات الأعمال المكتملة."
          : "Executed automatic library repair: synced missing episode totals and updated completed statuses."
    };
  }

  // 3. Add top recommendations
  if (/(اضف.*توصي|أضف.*توصي|توصيات.*مكتبت|add.*recommend)/i.test(text)) {
    const countMatch = text.match(/(\d+)/);
    const count = countMatch ? Math.min(5, Math.max(1, Number(countMatch[1]))) : 3;
    const recs = getRecommendations({ library, pool: context.pool || [], lang, limit: count });
    for (const rec of recs) {
      actions.push({
        type: "ADD_OR_UPDATE_ITEM",
        item: rec,
        values: {
          watchStatus: "planned",
          currentEpisode: 0,
          totalEpisodes: rec.episodes || (rec.mediaType === "movie" ? 1 : 12),
          userScore: 0
        }
      });
    }
    const names = recs.map((r) => r.title).join("، ");
    return {
      actions,
      reply:
        lang === "ar"
          ? `تمت إضافة أفضل ${recs.length} توصيات إلى مكتبتك تلقائياً: (${names}).`
          : `Added the top ${recs.length} recommended titles to your library: (${names}).`
    };
  }

  // 4. Increment or set episode progress for a title
  if (/(زد|زيد|اضف.*حلق|أضف.*حلق|تقدم|حلقة|episode|ep\b|watched|\+\d)/i.test(text) && !/(احذف|حذف|remove|delete)/i.test(text)) {
    const matchedInLib = findBestItemMatch(text, library) || findBestItemMatch(text, catalog);
    if (matchedInLib) {
      const numMatch = text.match(/(?:إلى|الى|to|ep|episode|حلقة|حلقات|\+)\s*(\d+)/i) || text.match(/(\d+)/);
      const deltaOrTarget = numMatch ? Number(numMatch[1]) : 1;
      const isSetExact = /(إلى|الى|وصلت.*حلقة|set.*to|at ep)/i.test(text);
      const current = Number(matchedInLib.currentEpisode || 0);
      const total = Number(matchedInLib.totalEpisodes || matchedInLib.episodes || 0);
      const nextEp = isSetExact ? deltaOrTarget : current + deltaOrTarget;
      const clampedEp = total > 0 ? Math.min(total, nextEp) : nextEp;
      const newStatus = total > 0 && clampedEp >= total ? "completed" : "watching";

      actions.push({
        type: "ADD_OR_UPDATE_ITEM",
        item: matchedInLib,
        values: {
          watchStatus: newStatus,
          currentEpisode: clampedEp,
          totalEpisodes: total
        }
      });

      return {
        actions,
        reply:
          lang === "ar"
            ? `تم تعديل تقدم "${matchedInLib.title}" إلى الحلقة ${clampedEp}${total ? ` من ${total}` : ""} (${newStatus === "completed" ? "مكتمل" : "قيد المشاهدة"}).`
            : `Updated "${matchedInLib.title}" progress to Episode ${clampedEp}${total ? ` / ${total}` : ""} (${newStatus}).`
      };
    }
  }

  // 5. Remove/delete a title from library
  if (/(احذف|حذف|ازل|أزل|امسح|remove|delete)/i.test(text)) {
    const matched = findBestItemMatch(text, library);
    if (matched) {
      actions.push({ type: "REMOVE_ITEM", itemId: matched.id, title: matched.title });
      return {
        actions,
        reply:
          lang === "ar"
            ? `تم حذف "${matched.title}" من مكتبتك بنجاح.`
            : `Removed "${matched.title}" from your library.`
      };
    }
  }

  // 6. Change status (complete / watching / on hold / planned) or Add a title
  if (/(اضف|أضف|سجل|شاهد|اتابع|أتابع|اكملت|أكملت|انهيت|أنهيت|add|watch|complete|finish|plan)/i.test(text)) {
    const matched = findBestItemMatch(text, catalog);
    if (matched) {
      let status = "watching";
      if (/(اكملت|أكملت|انهيت|أنهيت|مكتمل|complete|finish)/i.test(text)) status = "completed";
      else if (/(لاحق|انتظار|خطط|plan|want to watch)/i.test(text)) status = "planned";
      else if (/(توقف|مؤقت|hold|drop)/i.test(text)) status = "dropped";

      const total = Number(matched.totalEpisodes || matched.episodes || (matched.mediaType === "movie" ? 1 : 0));
      const currentEpisode = status === "completed" && total > 0 ? total : Number(matched.currentEpisode || 0);

      actions.push({
        type: "ADD_OR_UPDATE_ITEM",
        item: matched,
        values: {
          watchStatus: status,
          currentEpisode,
          totalEpisodes: total
        }
      });

      return {
        actions,
        reply:
          lang === "ar"
            ? `تمت إضافة/تحديث "${matched.title}" في مكتبتك بحالة "${status === "completed" ? "مكتمل" : status === "watching" ? "قيد المشاهدة" : "في قائمة الانتظار"}".`
            : `Added/updated "${matched.title}" in your library with status "${status}".`
      };
    }
  }

  // 7. Search or Navigate commands
  if (/(ابحث عن|بحث عن|search for|find)/i.test(text)) {
    const cleaned = text.replace(/^(ابحث عن|بحث عن|search for|find)\s*/i, "").trim();
    if (cleaned) {
      actions.push({ type: "SEARCH", query: cleaned });
      return {
        actions,
        reply:
          lang === "ar"
            ? `تم تشغيل البحث الفوري عن "${cleaned}" وعرض النتائج في صفحة الاستكشاف.`
            : `Executed search for "${cleaned}" and opened Discover results.`
      };
    }
  }

  if (/(افتح.*مكتب|اذهب.*مكتب|open.*library|go to library)/i.test(text)) {
    actions.push({ type: "NAVIGATE", view: "library" });
    return {
      actions,
      reply: lang === "ar" ? "تم فتح صفحة مكتبتك." : "Opened your library view."
    };
  }
  if (/(افتح.*تقويم|مواعيد العرض|open.*calendar|open.*schedule)/i.test(text)) {
    actions.push({ type: "NAVIGATE", view: "schedule" });
    return {
      actions,
      reply: lang === "ar" ? "تم فتح تقويم الإصدارات." : "Opened the release calendar."
    };
  }

  // Personalized recommendation request based on what the user actually watched
  if (/(اقترح|رشح|وش اشوف|وش أشوف|ماذا اشاهد|ماذا أشاهد|recommend|what should i watch|suggest)/i.test(text)) {
    const profile = buildUserTasteProfile(library);
    const mergedPool = [...(context.liveRecs || []), ...(context.pool || [])];
    const recs = getRecommendations({ library, pool: mergedPool, lang, limit: 4 });
    const seedLabel = profile.favoriteTitles.slice(0, 2).map((x) => x.title).join(" و ");
    const genresLabel = profile.topGenres.slice(0, 3).join("، ");
    if (lang === "ar") {
      return {
        actions,
        reply: [
          `🎯 **توصيات مخصّصة لك بناءً على ما شاهدته${seedLabel ? ` (خاصة ${seedLabel})` : ""}:**`,
          genresLabel ? `• تصنيفاتك الأقرب: **${genresLabel}**` : "",
          ...recs.map((r, i) => `${i + 1}. **${r.title}** (${r.matchPercent}% توافق) — ${r.reason || r.genres?.slice(0, 2).map((g) => (typeof g === "string" ? g : g?.name || "")).filter(Boolean).join("، ") || ""}`),
          "",
          `💡 قل لي *"أضف أفضل 3 توصيات لمكتبتي"* لإضافتها مباشرة لقائمة المشاهدة.`
        ]
          .filter(Boolean)
          .join("\n")
      };
    }
    return {
      actions,
      reply: [
        `🎯 **Personalized picks based on your watch history${seedLabel ? ` (${seedLabel})` : ""}:**`,
        genresLabel ? `• Your top genres: **${genresLabel}**` : "",
        ...recs.map((r, i) => `${i + 1}. **${r.title}** (${r.matchPercent}% match) — ${r.reason || ""}`),
        "",
        `💡 Say *"Add top 3 recommendations"* to add them straight to your watchlist.`
      ]
        .filter(Boolean)
        .join("\n")
    };
  }

  // Taste profile analysis request
  if (/(حلل.*ذوق|ذوقي|اكثر شي|أكثر شي|تحليل.*مشاهد|my taste|taste profile|analyze my)/i.test(text)) {
    const profile = buildUserTasteProfile(library);
    const favs = profile.favoriteTitles.slice(0, 4).map((x) => x.title).join("، ") || (lang === "ar" ? "لا توجد أعمال مكتملة بعد" : "None yet");
    const genres = profile.topGenres.slice(0, 5).join("، ") || (lang === "ar" ? "متنوع" : "Mixed");
    const fmts = profile.topFormats.slice(0, 3).join("، ") || "movie, tv, anime";
    return {
      actions,
      reply:
        lang === "ar"
          ? `🧠 **تحليل ذوقك الحقيقي من مكتبتك (${profile.totalItems} عمل):**\n- **أقوى تصنيفاتك:** ${genres}\n- **الأنواع المفضلة:** ${fmts}\n- **أبرز ما شاهدته وأحببته:** ${favs}`
          : `🧠 **Your Real Taste Profile (${profile.totalItems} titles):**\n- **Top genres:** ${genres}\n- **Preferred formats:** ${fmts}\n- **Top watched favorites:** ${favs}`
    };
  }

  // Default: comprehensive system & library status report
  const monitor = buildSystemMonitorReport({
    library,
    activeNav: context.activeNav,
    lang,
    searchTerm: context.searchTerm,
    health: context.health
  });
  const mergedPool = [...(context.liveRecs || []), ...(context.pool || [])];
  const recs = getRecommendations({ library, pool: mergedPool, lang, limit: 3 });
  const firstWatching = library.find((x) => x.watchStatus === "watching")?.title || "One Piece";

  if (lang === "ar") {
    return {
      actions,
      reply: [
        `📊 **تقرير المراقبة الحية للبرنامج (Health: ${monitor.healthScore}%):**`,
        `- **إجمالي المكتبة:** ${monitor.totalTitles} أعمال (${monitor.watchingCount} قيد المشاهدة · ${monitor.plannedCount} بالانتظار · ${monitor.completedCount} مكتمل)`,
        `- **إجمالي الحلقات/الفصول المسجلة:** ${monitor.episodesLogged}`,
        `- **تنبيهات الفحص:** ${monitor.anomaliesCount === 0 ? "لا توجد أخطاء في العدادات ✓" : `${monitor.anomaliesCount} ملاحظة قابلة للإصلاح التلقائي`}`,
        `- **أفضل التوصيات المقترحة لذوقك الآن:** ${recs.map((r) => `${r.title} (${r.matchPercent}%)`).join(" · ")}`,
        "",
        `💡 *جرّب: "اقترح لي شي أشوفه الليلة"، "حلل ذوقي"، "زد حلقة لـ ${firstWatching}"، أو "أضف أفضل 3 توصيات لمكتبتي".*`
      ].join("\n")
    };
  }

  return {
    actions,
    reply: [
      `📊 **Live System & Library Monitor (Health: ${monitor.healthScore}%):**`,
      `- **Library:** ${monitor.totalTitles} titles (${monitor.watchingCount} watching · ${monitor.plannedCount} planned · ${monitor.completedCount} completed)`,
      `- **Episodes/Chapters logged:** ${monitor.episodesLogged}`,
      `- **Audit alerts:** ${monitor.anomaliesCount === 0 ? "All counters healthy ✓" : `${monitor.anomaliesCount} anomalies ready for auto-fix`}`,
      `- **Top recommendations for you:** ${recs.map((r) => `${r.title} (${r.matchPercent}%)`).join(" · ")}`,
      "",
      `💡 *Try: "What should I watch tonight?", "Analyze my taste", "Add 1 episode to ${firstWatching}", or "Add top 3 recommendations".*`
    ].join("\n")
  };
}
