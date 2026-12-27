import type {
  ActiveWatchSlot,
  MediaEntry,
  RoutineTemplate,
  WatchAppointment,
  WatchScheduleOptions,
  WatchScheduleResult,
  WatchSlot
} from "./types.ts";

const DEFAULT_RUNTIMES: Record<string, number> = {
  anime: 24,
  tv: 45,
  movie: 120
};

export const ROUTINE_TEMPLATES: RoutineTemplate[] = [
  {
    id: "workday",
    label: "Workday (9–5) · دوام رسمي",
    routineText: "Wake up at 07:00, work from 08:30 to 17:00, lunch break 13:00-13:30, gym & dinner 17:30-20:00, free to watch from 20:30 to 22:30, sleep at 23:00.",
    dailyBudgetMinutes: 90,
    slots: [
      { id: "slot-lunch", label: "Lunch Break · استراحة الغداء", startTime: "13:00", endTime: "13:30", mood: "short" },
      { id: "slot-evening", label: "Evening Prime · سهرة المساء", startTime: "20:30", endTime: "22:00", mood: "focused" }
    ]
  },
  {
    id: "student",
    label: "Student Routine · جدول طالب",
    routineText: "Classes 09:00-14:00, afternoon break 15:00-16:00, study session 16:30-20:00, free evening 21:00-23:00.",
    dailyBudgetMinutes: 105,
    slots: [
      { id: "slot-afternoon", label: "Afternoon Reset · بعد الظهر", startTime: "15:00", endTime: "15:45", mood: "short" },
      { id: "slot-night", label: "Night Unwind · المساء", startTime: "21:00", endTime: "22:00", mood: "focused" }
    ]
  },
  {
    id: "night-owl",
    label: "Night Owl · سهرة ليلية",
    routineText: "Busy until 21:30, quiet night routine with free time from 22:00 to 00:30.",
    dailyBudgetMinutes: 120,
    slots: [
      { id: "slot-late-1", label: "Late Evening · بداية السهرة", startTime: "22:00", endTime: "23:00", mood: "focused" },
      { id: "slot-late-2", label: "Midnight Slot · منتصف الليل", startTime: "23:15", endTime: "00:15", mood: "cinema" }
    ]
  },
  {
    id: "weekend",
    label: "Weekend Marathon · عطلة الأسبوع",
    routineText: "Relaxed weekend: morning coffee watch 11:00-12:00, afternoon session 16:00-17:30, movie/binge night 21:00-23:30.",
    dailyBudgetMinutes: 180,
    slots: [
      { id: "slot-morning", label: "Morning Session · الصباح", startTime: "11:00", endTime: "11:50", mood: "short" },
      { id: "slot-afternoon", label: "Afternoon Watch · العصر", startTime: "16:00", endTime: "17:15", mood: "focused" },
      { id: "slot-cinema", label: "Night Feature · سهرة الليل", startTime: "21:00", endTime: "23:00", mood: "cinema" }
    ]
  }
];

export function parseTimeMinutes(timeStr: unknown): number | null {
  if (!timeStr || typeof timeStr !== "string") return null;
  const trimmed = timeStr.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function formatMinutesToTime(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(normalized / 60);
  const mins = normalized % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

export function getSlotDurationMinutes(startTime: string, endTime: string): number {
  const start = parseTimeMinutes(startTime);
  const end = parseTimeMinutes(endTime);
  if (start === null || end === null) return 45;
  let diff = end - start;
  if (diff <= 0) diff += 1440;
  return Math.min(Math.max(diff, 15), 360);
}

export function estimateItemRuntime(item: Partial<MediaEntry> | null | undefined): number {
  if (!item) return 45;
  if (typeof item.runtime === "number" && item.runtime > 5 && item.runtime <= 300) {
    return item.runtime;
  }
  if (typeof item.runtime === "string") {
    const m = item.runtime.match(/(\d+)\s*min/i) || item.runtime.match(/^(\d+)$/);
    if (m) {
      const parsed = Number(m[1]);
      if (parsed > 5 && parsed <= 300) return parsed;
    }
  }
  return DEFAULT_RUNTIMES[String(item.mediaType || "")] || 45;
}

export function extractSlotsFromRoutineText(
  routineText = "",
  fallbackSlots: WatchSlot[] = []
): ActiveWatchSlot[] {
  if (Array.isArray(fallbackSlots) && fallbackSlots.length > 0) {
    return fallbackSlots
      .filter((s) => s && s.startTime && s.endTime)
      .map((s, idx) => ({
        id: s.id || `slot-${idx + 1}`,
        label: String(s.label || `Watch Window ${idx + 1}`).slice(0, 80),
        startTime: s.startTime,
        endTime: s.endTime,
        durationMinutes: getSlotDurationMinutes(s.startTime, s.endTime),
        mood: s.mood || "focused"
      }));
  }

  const text = String(routineText || "");
  const timeMatches = [...text.matchAll(/(\d{1,2}):(\d{2})\s*(?:-\s*|to\s*|إلى\s*|حتى\s*)(\d{1,2}):(\d{2})/gi)];
  if (timeMatches.length > 0) {
    return timeMatches.slice(0, 5).map((m, idx) => {
      const startTime = `${String(m[1]).padStart(2, "0")}:${m[2]}`;
      const endTime = `${String(m[3]).padStart(2, "0")}:${m[4]}`;
      return {
        id: `parsed-${idx + 1}`,
        label: `Window ${idx + 1}`,
        startTime,
        endTime,
        durationMinutes: getSlotDurationMinutes(startTime, endTime),
        mood: "focused"
      };
    });
  }

  return ROUTINE_TEMPLATES[0].slots.map((s, idx) => ({
    id: s.id || `slot-${idx + 1}`,
    label: s.label || `Watch Window ${idx + 1}`,
    startTime: s.startTime,
    endTime: s.endTime,
    durationMinutes: getSlotDurationMinutes(s.startTime, s.endTime),
    mood: s.mood || "focused"
  }));
}

export function buildWatchSchedule({
  library = [],
  routineText = "",
  slots = [],
  dailyBudgetMinutes = 90,
  focusMode = "balanced",
  preferredTypes = ["all"]
}: WatchScheduleOptions = {}): WatchScheduleResult {
  const safeLibrary = Array.isArray(library) ? library : [];
  const activeSlots = extractSlotsFromRoutineText(routineText, slots);
  const budget = Math.min(Math.max(Number(dailyBudgetMinutes) || 90, 20), 480);

  // Filter candidates: prioritize 'watching', then 'planned', then others not 'completed'
  const wantsAll = !Array.isArray(preferredTypes) || preferredTypes.includes("all") || preferredTypes.length === 0;
  const candidates = safeLibrary.filter((item) => {
    if (!item || !item.title) return false;
    if (item.watchStatus === "completed") return false;
    if (!wantsAll && !preferredTypes.includes(String(item.mediaType))) return false;
    const total = Number(item.totalEpisodes || item.episodes || 0);
    const current = Number(item.currentEpisode || 0);
    if (item.mediaType !== "movie" && total > 0 && current >= total) return false;
    return true;
  });

  // Sort candidates by priority: watching first, then highest userScore/rating, then recently updated
  const statusWeight: Record<string, number> = { watching: 3, planned: 2, dropped: 1 };
  candidates.sort((a, b) => {
    const sw = (statusWeight[String(b.watchStatus)] || 0) - (statusWeight[String(a.watchStatus)] || 0);
    if (sw !== 0) return sw;
    const scoreA = Number(a.userScore || a.externalRating || a.rating || 0);
    const scoreB = Number(b.userScore || b.externalRating || b.rating || 0);
    return scoreB - scoreA;
  });

  const appointments: WatchAppointment[] = [];
  let remainingBudget = budget;
  const progressTracker = new Map<string, number>();

  if (candidates.length === 0) {
    return {
      appointments: [],
      totalScheduledMinutes: 0,
      dailyBudgetMinutes: budget,
      activeSlots,
      candidatesCount: 0,
      markdown: [
        "# Smart Watch Schedule · جدول المشاهدة الذكي",
        "",
        "> No active ('Watching' or 'Want to watch') titles were found in your library. Add titles to your library first so the scheduler can assign episodes and times."
      ].join("\n")
    };
  }

  let candidateIndex = 0;

  for (let i = 0; i < activeSlots.length; i++) {
    if (remainingBudget < 15) break;
    const slot = activeSlots[i];
    const effectiveSlotMinutes = Math.min(slot.durationMinutes, remainingBudget);
    if (effectiveSlotMinutes < 15) continue;

    // Pick best matching candidate for this slot duration
    let chosen: MediaEntry | null = null;
    if (focusMode === "single") {
      chosen = candidates[0];
    } else {
      // Find a candidate whose runtime fits well or pick round-robin
      for (let offset = 0; offset < candidates.length; offset++) {
        const idx = (candidateIndex + offset) % candidates.length;
        const cand = candidates[idx];
        const unitRuntime = estimateItemRuntime(cand);
        const trackedEp = progressTracker.get(cand.id) ?? Number(cand.currentEpisode || 0);
        const totalEp = Number(cand.totalEpisodes || cand.episodes || 0);
        if (cand.mediaType === "movie" && trackedEp >= 1) continue;
        if (cand.mediaType !== "movie" && totalEp > 0 && trackedEp >= totalEp) continue;

        if (effectiveSlotMinutes <= 35 && cand.mediaType === "anime") {
          chosen = cand;
          candidateIndex = idx + 1;
          break;
        }
        if (effectiveSlotMinutes >= 90 && cand.mediaType === "movie") {
          chosen = cand;
          candidateIndex = idx + 1;
          break;
        }
        if (!chosen && unitRuntime <= effectiveSlotMinutes + 15) {
          chosen = cand;
          candidateIndex = idx + 1;
        }
      }
      if (!chosen) {
        chosen = candidates[candidateIndex % candidates.length];
        candidateIndex++;
      }
    }

    if (!chosen) continue;

    const unitRuntime = estimateItemRuntime(chosen);
    const currentEp = progressTracker.get(chosen.id) ?? Number(chosen.currentEpisode || 0);
    const totalEp = Number(chosen.totalEpisodes || chosen.episodes || 0);

    if (chosen.mediaType === "movie") {
      const watchMinutes = Math.min(unitRuntime, effectiveSlotMinutes);
      const isFullMovie = watchMinutes >= unitRuntime - 15;
      const startMins = parseTimeMinutes(slot.startTime) ?? 1230;
      const endTimeFormatted = formatMinutesToTime(startMins + watchMinutes);
      appointments.push({
        id: `appt-${i + 1}-${chosen.id}`,
        slotLabel: slot.label,
        startTime: slot.startTime,
        endTime: endTimeFormatted,
        durationMinutes: watchMinutes,
        itemId: chosen.id,
        title: chosen.title,
        mediaType: String(chosen.mediaType),
        watchStatus: String(chosen.watchStatus || "planned"),
        episodesToWatch: 1,
        fromEpisode: 1,
        toEpisode: 1,
        nextEpisodeValue: 1,
        totalEpisodes: 1,
        amountLabel: isFullMovie
          ? `Full Film (${watchMinutes} min) · مشاهدة الفيلم كاملاً`
          : `Part 1 (${watchMinutes} of ${unitRuntime} min) · جزء من الفيلم`,
        reason: isFullMovie
          ? `Fits your ${slot.label} window (${slot.startTime}–${slot.endTime}) for a complete feature film.`
          : `Allocated ${watchMinutes} min during ${slot.label}; finish the remaining ${unitRuntime - watchMinutes} min tomorrow.`
      });
      progressTracker.set(chosen.id, 1);
      remainingBudget -= watchMinutes;
    } else {
      let maxEpisodesInSlot = Math.max(1, Math.floor(effectiveSlotMinutes / unitRuntime));
      if (totalEp > 0) {
        const remainingEpisodes = Math.max(0, totalEp - currentEp);
        if (remainingEpisodes === 0) continue;
        maxEpisodesInSlot = Math.min(maxEpisodesInSlot, remainingEpisodes);
      }
      const watchMinutes = Math.min(effectiveSlotMinutes, maxEpisodesInSlot * unitRuntime);
      const fromEp = currentEp + 1;
      const toEp = currentEp + maxEpisodesInSlot;
      const startMins = parseTimeMinutes(slot.startTime) ?? 1230;
      const endTimeFormatted = formatMinutesToTime(startMins + watchMinutes);
      const remainingAfter = totalEp > 0 ? Math.max(0, totalEp - toEp) : null;

      appointments.push({
        id: `appt-${i + 1}-${chosen.id}`,
        slotLabel: slot.label,
        startTime: slot.startTime,
        endTime: endTimeFormatted,
        durationMinutes: watchMinutes,
        itemId: chosen.id,
        title: chosen.title,
        mediaType: String(chosen.mediaType),
        watchStatus: String(chosen.watchStatus || "watching"),
        episodesToWatch: maxEpisodesInSlot,
        fromEpisode: fromEp,
        toEpisode: toEp,
        nextEpisodeValue: toEp,
        totalEpisodes: totalEp,
        amountLabel: maxEpisodesInSlot === 1
          ? `1 Episode (Ep ${fromEp}${totalEp ? `/${totalEp}` : ""}) · حلقة واحدة (~${watchMinutes} د)`
          : `${maxEpisodesInSlot} Episodes (Ep ${fromEp} → Ep ${toEp}${totalEp ? `/${totalEp}` : ""}) · ${maxEpisodesInSlot} حلقات (~${watchMinutes} د)`,
        reason: remainingAfter !== null
          ? `Matches ${slot.label} (${slot.startTime}). Leaves ${remainingAfter} episode${remainingAfter === 1 ? "" : "s"} remaining.`
          : `Matches ${slot.label} (${slot.startTime}) at ~${unitRuntime} min per episode.`
      });
      progressTracker.set(chosen.id, toEp);
      remainingBudget -= watchMinutes;
    }
  }

  const totalScheduledMinutes = appointments.reduce((sum, a) => sum + a.durationMinutes, 0);

  const tableRows = appointments.map(
    (a) =>
      `| ${a.startTime} – ${a.endTime} | ${a.slotLabel} | **${a.title}** (${a.mediaType.toUpperCase()}) | ${a.amountLabel} | ${a.reason} |`
  );

  // Estimate completion horizon for top active shows
  const completionNotes = candidates.slice(0, 5).map((item) => {
    const total = Number(item.totalEpisodes || item.episodes || 0);
    const current = Number(item.currentEpisode || 0);
    const dailyEps = appointments
      .filter((a) => a.itemId === item.id)
      .reduce((s, a) => s + a.episodesToWatch, 0);
    if (item.mediaType === "movie") {
      return `- **${item.title}** (Film): ~${estimateItemRuntime(item)} min total — can be completed in ${dailyEps ? "1–2 sessions" : "a weekend slot"}.`;
    }
    if (total > 0 && current < total) {
      const rem = total - current;
      const days = dailyEps > 0 ? Math.ceil(rem / dailyEps) : Math.ceil(rem / 2);
      return `- **${item.title}**: ${current}/${total} watched (${rem} left) → ~**${days} day${days === 1 ? "" : "s"}** to finish at ${dailyEps || 2} ep/day.`;
    }
    return `- **${item.title}**: Currently at Episode ${current} (total episodes unknown).`;
  });

  const markdown = [
    "# Smart Watch Schedule · جدول مواعيد المشاهدة الذكي",
    "",
    `> Built for your daily routine · **Total scheduled:** ${totalScheduledMinutes} min / ${budget} min daily target`,
    routineText ? `> **Routine summary:** ${routineText}` : null,
    "",
    "## Daily Watch Appointments · مواعيد المشاهدة اليومية",
    "| Time · الوقت | Routine Slot · الفترة | Title · العمل | How Much · الكمية المطلوبة | Notes · ملاحظات |",
    "|---|---|---|---|---|",
    ...(tableRows.length ? tableRows : ["| — | — | No appointments fitted | Increase daily budget or add time slots | — |"]),
    "",
    "## Completion Forecast · توقعات إنهاء الأعمال",
    ...completionNotes
  ]
    .filter((line): line is string => line !== null)
    .join("\n");

  return {
    appointments,
    totalScheduledMinutes,
    dailyBudgetMinutes: budget,
    activeSlots,
    candidatesCount: candidates.length,
    markdown
  };
}
