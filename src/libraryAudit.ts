import { findCrossSourceDuplicate, mergeCrossSourceEntry } from "./externalIds.ts";
import {
  enforceSeasonAwareStatus,
  evaluateSeasonCompletion,
  isEpisodicMediaType
} from "./seasonAwareness.ts";
import { autoGuessMediaType } from "./stremioSync.ts";
import type { Language, MediaEntry } from "./types.ts";

export type LibraryAuditIssueType =
  | "zero_ep_watching"
  | "single_ep_review"
  | "anime_misclassified"
  | "partial_season_completed"
  | "should_be_completed"
  | "exceeds_total"
  | "completed_incomplete_counter"
  | "duplicate_entries";

export type LibraryAuditSeverity = "error" | "warning" | "suggestion";

export interface LibraryAuditIssue {
  id: string;
  entryId: string;
  secondaryEntryId?: string;
  title: string;
  type: LibraryAuditIssueType;
  severity: LibraryAuditSeverity;
  safeAutoFix: boolean;
  label: string;
  detail: string;
  fixLabel: string;
}

export interface LibraryAuditReport {
  issues: LibraryAuditIssue[];
  totalIssues: number;
  safeFixCount: number;
  reviewCount: number;
  healthScore: number;
}

export interface ApplyLibraryFixesResult {
  nextLibrary: MediaEntry[];
  appliedCount: number;
  prevLibrary: MediaEntry[];
}

function snapshotLibrary(library: MediaEntry[]): MediaEntry[] {
  return library.map((entry) => ({
    ...entry,
    ...(Array.isArray(entry.genres) ? { genres: [...entry.genres] } : {}),
    ...(Array.isArray(entry.completedSeasonNumbers)
      ? { completedSeasonNumbers: [...entry.completedSeasonNumbers] }
      : {})
  }));
}

/**
 * Pure bilingual Smart Library Audit engine detecting tracking inconsistencies,
 * single-episode accidental watches, misclassified anime, partial-season completions,
 * and cross-source duplicates.
 */
export function auditLibrary(
  library: MediaEntry[] = [],
  lang: Language = "ar"
): LibraryAuditReport {
  const isAr = lang === "ar";
  const safeLib = Array.isArray(library) ? library : [];
  const issues: LibraryAuditIssue[] = [];
  const seenDuplicates = new Set<string>();

  for (let i = 0; i < safeLib.length; i++) {
    const entry = safeLib[i];
    if (!entry || typeof entry !== "object" || !entry.id) continue;

    const mediaType = String(entry.mediaType || entry.category || "tv").toLowerCase();
    const isEpisodic = isEpisodicMediaType(mediaType);
    const isMovie = mediaType === "movie";
    const isReading = mediaType === "manga" || mediaType === "comic";
    const status = String(entry.watchStatus || "").toLowerCase();
    const cur = Math.max(0, Number(entry.currentEpisode || 0) || 0);
    const season = Math.max(0, Number(entry.currentSeason || (isMovie ? 0 : 1)) || 0);
    const tot = Math.max(0, Number(entry.totalEpisodes || entry.episodes || 0) || 0);
    const seasonEval = evaluateSeasonCompletion(entry, lang);

    // 1. Watching with 0 episodes/progress -> should be Plan to Watch
    if (!isReading && status === "watching" && cur === 0) {
      issues.push({
        id: `zero_ep_watching:${entry.id}`,
        entryId: entry.id,
        title: entry.title,
        type: "zero_ep_watching",
        severity: "warning",
        safeAutoFix: true,
        label: isAr ? "قيد المشاهدة بدون تقدم" : "Watching with 0 progress",
        detail: isAr
          ? "مُضاف بحالة «قيد المشاهدة» لكن التقدم 0 — يُفضّل نقله إلى «لاحقاً»."
          : "Marked Watching with 0 watched progress — belongs in Plan to Watch.",
        fixLabel: isAr ? "نقل إلى لاحقاً" : "Move to Plan"
      });
    }

    // 2. Single-episode watching suggestion (manual review — not safe auto-fix)
    if (isEpisodic && status === "watching" && cur === 1 && season <= 1 && tot !== 1) {
      issues.push({
        id: `single_ep_review:${entry.id}`,
        entryId: entry.id,
        title: entry.title,
        type: "single_ep_review",
        severity: "suggestion",
        safeAutoFix: false,
        label: isAr ? "حلقة واحدة فقط" : "Only 1 episode watched",
        detail: isAr
          ? "تم تسجيل حلقة واحدة فقط (م1 ح1) — إذا لم تكملها أو أضفتها بالخطأ، انقلها إلى «لاحقاً»."
          : "Only S1 E1 is logged — if it wasn't fully watched, move it back to Plan to Watch (0).",
        fixLabel: isAr ? "نقل إلى لاحقاً (0)" : "Move to Plan (0)"
      });
    }

    // 3. Misclassified anime stored as tv/movie
    if (
      (mediaType === "tv" || mediaType === "movie") &&
      !entry.userCorrectedType &&
      (Boolean(entry.anilist_id) ||
        Boolean(entry.mal_id) ||
        autoGuessMediaType({ ...entry, type: mediaType }).category === "anime")
    ) {
      issues.push({
        id: `anime_misclassified:${entry.id}`,
        entryId: entry.id,
        title: entry.title,
        type: "anime_misclassified",
        severity: "warning",
        safeAutoFix: true,
        label: isAr ? "تصنيف أنمي محتمل" : "Likely misclassified anime",
        detail: isAr
          ? `مُصنّف كـ «${mediaType === "movie" ? "فيلم" : "مسلسل"}» رغم وجود مؤشرات أنمي (معرف AniList/MAL أو تصنيف Animation+ja).`
          : `Classified as ${mediaType} despite anime metadata (AniList/MAL ID or Animation+ja).`,
        fixLabel: isAr ? "تصحيح إلى أنمي" : "Fix to Anime"
      });
    }

    // 4. Completed while newer released seasons remain unwatched
    if (isEpisodic && status === "completed" && seasonEval.isPartiallyCompleted) {
      issues.push({
        id: `partial_season_completed:${entry.id}`,
        entryId: entry.id,
        title: entry.title,
        type: "partial_season_completed",
        severity: "error",
        safeAutoFix: true,
        label: isAr ? "مكتمل رغم توفر مواسم أحدث" : "Completed with new seasons available",
        detail: seasonEval.badgeText || (
          isAr
            ? `توجد مواسم أحدث متاحة لم تكتمل بعد (مكتمل ${seasonEval.completedSeasons} من ${seasonEval.totalReleasedSeasons}).`
            : `Newer released seasons remain unwatched (${seasonEval.completedSeasons}/${seasonEval.totalReleasedSeasons} completed).`
        ),
        fixLabel: isAr ? "تطبيق الوعي بالمواسم" : "Enforce season status"
      });
    }

    // 5. Watching but reached or exceeded total episodes (and no unwatched newer season)
    if (
      !isReading &&
      status === "watching" &&
      tot > 0 &&
      cur >= tot &&
      !seasonEval.isPartiallyCompleted
    ) {
      issues.push({
        id: `should_be_completed:${entry.id}`,
        entryId: entry.id,
        title: entry.title,
        type: "should_be_completed",
        severity: "warning",
        safeAutoFix: true,
        label: isAr ? "وصلت لآخر حلقة" : "Ready to mark Completed",
        detail: isAr
          ? `شاهدت ${cur} من ${tot} لكن الحالة ما زالت «قيد المشاهدة».`
          : `Logged ${cur}/${tot} while status is still Watching.`,
        fixLabel: isAr ? "تحديد كمكتمل" : "Mark Completed"
      });
    }

    // 6. Watched count exceeds known total
    if (!isReading && tot > 0 && cur > tot) {
      issues.push({
        id: `exceeds_total:${entry.id}`,
        entryId: entry.id,
        title: entry.title,
        type: "exceeds_total",
        severity: "error",
        safeAutoFix: true,
        label: isAr ? "عدد الحلقات يتجاوز الإجمالي" : "Counter exceeds total",
        detail: isAr
          ? `المسجل (${cur}) أكبر من إجمالي الحلقات (${tot}).`
          : `Logged progress (${cur}) exceeds total episodes (${tot}).`,
        fixLabel: isAr ? `ضبط إلى ${tot}` : `Clamp to ${tot}`
      });
    }

    // 7. Completed non-movie with incomplete episode counter
    if (
      isEpisodic &&
      status === "completed" &&
      tot > 0 &&
      cur < tot &&
      !seasonEval.isPartiallyCompleted
    ) {
      issues.push({
        id: `completed_incomplete_counter:${entry.id}`,
        entryId: entry.id,
        title: entry.title,
        type: "completed_incomplete_counter",
        severity: "warning",
        safeAutoFix: true,
        label: isAr ? "مكتمل بعداد ناقص" : "Completed with incomplete counter",
        detail: isAr
          ? `الحالة «مكتمل» لكن العداد متوقف عند ${cur}/${tot}.`
          : `Marked Completed while episode counter is ${cur}/${tot}.`,
        fixLabel: isAr ? `مزامنة إلى ${tot}` : `Sync to ${tot}`
      });
    }

    // 8. Cross-source duplicate entries inside library
    if (i > 0) {
      const priorSlice = safeLib.slice(0, i);
      const dup = findCrossSourceDuplicate(priorSlice, entry);
      if (dup?.match && dup.match.id !== entry.id) {
        const pairKey = [dup.match.id, entry.id].sort().join("::");
        if (!seenDuplicates.has(pairKey)) {
          seenDuplicates.add(pairKey);
          issues.push({
            id: `duplicate_entries:${dup.match.id}:${entry.id}`,
            entryId: dup.match.id,
            secondaryEntryId: entry.id,
            title: dup.match.title,
            type: "duplicate_entries",
            severity: "error",
            safeAutoFix: true,
            label: isAr ? "عمل مكرر في المكتبة" : "Duplicate entry detected",
            detail: isAr
              ? `تطابق «${dup.match.title}» مع «${entry.title}» (${dup.matchedBy === "id" ? "معرف موحّد" : "الاسم والسنة"}).`
              : `"${dup.match.title}" duplicates "${entry.title}" (matched by ${dup.matchedBy}).`,
            fixLabel: isAr ? "دمج وإزالة التكرار" : "Merge duplicate"
          });
        }
      }
    }
  }

  let penalty = 0;
  let safeFixCount = 0;
  let reviewCount = 0;
  for (const issue of issues) {
    if (issue.safeAutoFix) safeFixCount++;
    else reviewCount++;
    if (issue.severity === "error") penalty += 10;
    else if (issue.severity === "warning") penalty += 5;
    else penalty += 2;
  }

  return {
    issues,
    totalIssues: issues.length,
    safeFixCount,
    reviewCount,
    healthScore: Math.max(0, 100 - penalty)
  };
}

/**
 * Applies selected audit fixes (or all safe fixes when issueIds === "safe")
 * while returning a full snapshot of prevLibrary for one-click Undo.
 */
export function applyLibraryFixes(
  library: MediaEntry[] = [],
  issueIds: string[] | "safe" = "safe",
  options: { lang?: Language; now?: string } = {}
): ApplyLibraryFixesResult {
  const prevLibrary = snapshotLibrary(Array.isArray(library) ? library : []);
  const report = auditLibrary(prevLibrary, options.lang || "ar");
  const now = options.now || new Date().toISOString();

  const targetIssues =
    issueIds === "safe"
      ? report.issues.filter((i) => i.safeAutoFix)
      : (() => {
          const wanted = new Set(issueIds);
          return report.issues.filter((i) => wanted.has(i.id));
        })();

  if (targetIssues.length === 0) {
    return { nextLibrary: prevLibrary, appliedCount: 0, prevLibrary };
  }

  const working = snapshotLibrary(prevLibrary);
  const removedIds = new Set<string>();
  let appliedCount = 0;

  // Apply non-duplicate fixes first so merged duplicates carry corrected metadata/status.
  for (const issue of targetIssues) {
    if (issue.type === "duplicate_entries") continue;
    const idx = working.findIndex((e) => e.id === issue.entryId);
    if (idx < 0) continue;
    const entry = working[idx];
    const tot = Math.max(0, Number(entry.totalEpisodes || entry.episodes || 0) || 0);

    switch (issue.type) {
      case "zero_ep_watching":
        working[idx] = { ...entry, watchStatus: "planned", updatedAt: now };
        appliedCount++;
        break;
      case "single_ep_review":
        working[idx] = { ...entry, watchStatus: "planned", currentEpisode: 0, updatedAt: now };
        appliedCount++;
        break;
      case "anime_misclassified":
        working[idx] = {
          ...entry,
          mediaType: "anime",
          category: "anime",
          userCorrectedType: true,
          updatedAt: now
        };
        appliedCount++;
        break;
      case "partial_season_completed":
        working[idx] = enforceSeasonAwareStatus({ ...entry, updatedAt: now });
        appliedCount++;
        break;
      case "should_be_completed":
        working[idx] = enforceSeasonAwareStatus({
          ...entry,
          watchStatus: "completed",
          updatedAt: now
        });
        appliedCount++;
        break;
      case "exceeds_total":
        working[idx] = {
          ...entry,
          currentEpisode: tot > 0 ? tot : entry.currentEpisode,
          updatedAt: now
        };
        appliedCount++;
        break;
      case "completed_incomplete_counter":
        working[idx] = {
          ...entry,
          currentEpisode: tot > 0 ? tot : entry.currentEpisode,
          updatedAt: now
        };
        appliedCount++;
        break;
    }
  }

  // Merge selected duplicate pairs cleanly.
  for (const issue of targetIssues) {
    if (issue.type !== "duplicate_entries" || !issue.secondaryEntryId) continue;
    if (removedIds.has(issue.entryId) || removedIds.has(issue.secondaryEntryId)) continue;
    const pIdx = working.findIndex((e) => e.id === issue.entryId);
    const sIdx = working.findIndex((e) => e.id === issue.secondaryEntryId);
    if (pIdx < 0 || sIdx < 0 || pIdx === sIdx) continue;
    working[pIdx] = mergeCrossSourceEntry<MediaEntry>(working[pIdx], working[sIdx], { now });
    removedIds.add(issue.secondaryEntryId);
    appliedCount++;
  }

  const nextLibrary =
    removedIds.size > 0
      ? working.filter((entry) => !removedIds.has(entry.id))
      : working;

  return { nextLibrary, appliedCount, prevLibrary };
}
