import { EXTENDED_CATALOG, getRecommendations, scoreSearchMatch } from "./recommendationsAndSearch.js";

export function buildSystemMonitorReport({
  library = [],
  activeNav = "home",
  lang = "ar",
  searchTerm = "",
  category = "all",
  health = {}
} = {}) {
  const safeLib = Array.isArray(library) ? library : [];
  const watching = safeLib.filter((x) => x.watchStatus === "watching");
  const planned = safeLib.filter((x) => x.watchStatus === "planned");
  const completed = safeLib.filter((x) => x.watchStatus === "completed");
  const dropped = safeLib.filter((x) => x.watchStatus === "dropped");
  const episodesLogged = safeLib.reduce((sum, x) => sum + (Number(x.currentEpisode) || 0), 0);

  const anomalies = [];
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

function findBestItemMatch(queryText, list = []) {
  let best = null;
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

export function parseLocalAICommand(message = "", context = {}) {
  const text = String(message || "").trim();
  const lower = text.toLowerCase();
  const library = Array.isArray(context.library) ? context.library : [];
  const catalog = [...library, ...EXTENDED_CATALOG, ...(context.pool || [])];
  const lang = context.lang || (/[\u0600-\u06FF]/.test(text) ? "ar" : "en");
  const actions = [];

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

  // Default: comprehensive system & library status report
  const monitor = buildSystemMonitorReport({
    library,
    activeNav: context.activeNav,
    lang,
    searchTerm: context.searchTerm,
    health: context.health
  });
  const recs = getRecommendations({ library, pool: context.pool || [], lang, limit: 3 });

  if (lang === "ar") {
    return {
      actions,
      reply: [
        `📊 **تقرير المراقبة الحية للبرنامج (Health: ${monitor.healthScore}%):**`,
        `- **إجمالي المكتبة:** ${monitor.totalTitles} أعمال (${monitor.watchingCount} قيد المشاهدة · ${monitor.plannedCount} بالانتظار · ${monitor.completedCount} مكتمل)`,
        `- **إجمالي الحلقات المسجلة:** ${monitor.episodesLogged} حلقة`,
        `- **تنبيهات الفحص:** ${monitor.anomaliesCount === 0 ? "لا توجد أخطاء في العدادات ✓" : `${monitor.anomaliesCount} ملاحظة قابلة للإصلاح التلقائي`}`,
        `- **أفضل التوصيات المقترحة لك الآن:** ${recs.map((r) => `${r.title} (${r.matchPercent}%)`).join(" · ")}`,
        "",
        `💡 *يمكنك أمري مباشرة بالتعديل مثل: "أضف أفضل 3 توصيات لمكتبتي"، "زد حلقة لـ Severance"، "أضف Attack on Titan"، "ابحث عن Batman"، أو "أصلح أخطاء المكتبة".*`
      ].join("\n")
    };
  }

  return {
    actions,
    reply: [
      `📊 **Live System & Library Monitor (Health: ${monitor.healthScore}%):**`,
      `- **Library:** ${monitor.totalTitles} titles (${monitor.watchingCount} watching · ${monitor.plannedCount} planned · ${monitor.completedCount} completed)`,
      `- **Episodes logged:** ${monitor.episodesLogged}`,
      `- **Audit alerts:** ${monitor.anomaliesCount === 0 ? "All counters healthy ✓" : `${monitor.anomaliesCount} anomalies ready for auto-fix`}`,
      `- **Top recommendations for you:** ${recs.map((r) => `${r.title} (${r.matchPercent}%)`).join(" · ")}`,
      "",
      `💡 *You can ask me to modify anything: "Add top 3 recommendations", "Add 1 episode to Severance", "Add Attack on Titan to watching", "Search for Batman", or "Auto-fix library".*`
    ].join("\n")
  };
}
