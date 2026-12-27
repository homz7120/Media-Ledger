import test from "node:test";
import assert from "node:assert/strict";
import { applyLibraryFixes, auditLibrary } from "./libraryAudit.ts";
import type { MediaEntry } from "./types.ts";

test("auditLibrary detects all 8 rule types and separates safe auto-fixes from manual review suggestions", () => {
  const library: MediaEntry[] = [
    {
      id: "zero-ep",
      title: "Zero Progress Show",
      mediaType: "tv",
      watchStatus: "watching",
      currentEpisode: 0,
      totalEpisodes: 12
    },
    {
      id: "single-ep",
      title: "Single Episode Anime",
      mediaType: "anime",
      watchStatus: "watching",
      currentSeason: 1,
      currentEpisode: 1,
      totalEpisodes: 24
    },
    {
      id: "misclass-anime",
      title: "Steins;Gate",
      mediaType: "tv",
      anilist_id: "9253",
      watchStatus: "completed",
      currentEpisode: 24,
      totalEpisodes: 24
    },
    {
      id: "partial-season",
      title: "Attack on Titan",
      mediaType: "anime",
      watchStatus: "completed",
      currentSeason: 2,
      currentEpisode: 37,
      totalEpisodes: 89,
      totalReleasedSeasons: 4,
      completedSeasonNumbers: [1, 2],
      remainingSeasonsStatus: "watching"
    },
    {
      id: "ready-complete",
      title: "Finished Mini",
      mediaType: "tv",
      watchStatus: "watching",
      currentEpisode: 6,
      totalEpisodes: 6
    },
    {
      id: "over-total",
      title: "Too Many Eps",
      mediaType: "tv",
      watchStatus: "watching",
      currentEpisode: 15,
      totalEpisodes: 12
    },
    {
      id: "done-short",
      title: "Short Counter",
      mediaType: "tv",
      watchStatus: "completed",
      currentEpisode: 8,
      totalEpisodes: 10
    },
    {
      id: "dup-a",
      imdb_id: "tt0903747",
      title: "Breaking Bad",
      mediaType: "tv",
      year: "2008",
      watchStatus: "watching",
      currentSeason: 2,
      currentEpisode: 5,
      totalEpisodes: 62
    },
    {
      id: "dup-b",
      imdb_id: "tt0903747",
      tmdb_id: "1396",
      title: "Breaking Bad",
      mediaType: "tv",
      year: "2008",
      watchStatus: "watching",
      currentSeason: 2,
      currentEpisode: 9,
      totalEpisodes: 62
    }
  ];

  const report = auditLibrary(library, "en");
  const types = new Set(report.issues.map((i) => i.type));
  assert.equal(types.has("zero_ep_watching"), true);
  assert.equal(types.has("single_ep_review"), true);
  assert.equal(types.has("anime_misclassified"), true);
  assert.equal(types.has("partial_season_completed"), true);
  assert.equal(types.has("should_be_completed"), true);
  assert.equal(types.has("exceeds_total"), true);
  assert.equal(types.has("completed_incomplete_counter"), true);
  assert.equal(types.has("duplicate_entries"), true);
  assert.equal(report.reviewCount, 1);
  assert.ok(report.safeFixCount >= 7);
  assert.ok(report.healthScore < 100);

  // Safe auto-fix repairs all safe errors while leaving single_ep_review untouched.
  const safeRes = applyLibraryFixes(library, "safe", { lang: "en", now: "2026-12-27T12:00:00.000Z" });
  assert.ok(safeRes.appliedCount >= 7);
  assert.equal(safeRes.prevLibrary.length, 9);
  assert.equal(safeRes.nextLibrary.length, 8);

  const byId = new Map(safeRes.nextLibrary.map((e) => [e.id, e]));
  assert.equal(byId.get("zero-ep")?.watchStatus, "planned");
  assert.equal(byId.get("single-ep")?.watchStatus, "watching");
  assert.equal(byId.get("single-ep")?.currentEpisode, 1);
  assert.equal(byId.get("misclass-anime")?.mediaType, "anime");
  assert.equal(byId.get("misclass-anime")?.userCorrectedType, true);
  assert.equal(byId.get("partial-season")?.watchStatus, "watching");
  assert.equal(byId.get("ready-complete")?.watchStatus, "completed");
  assert.equal(byId.get("over-total")?.currentEpisode, 12);
  assert.equal(byId.get("done-short")?.currentEpisode, 10);
  assert.equal(byId.get("dup-a")?.currentEpisode, 9);
  assert.equal(byId.get("dup-a")?.tmdb_id, "1396");
  assert.equal(byId.has("dup-b"), false);

  // Explicit single_ep_review fix moves S1E1 -> planned at Ep 0.
  const singleIssue = report.issues.find((i) => i.type === "single_ep_review");
  assert.ok(singleIssue);
  const manualRes = applyLibraryFixes(safeRes.nextLibrary, [singleIssue.id], { lang: "en" });
  assert.equal(manualRes.appliedCount, 1);
  const moved = manualRes.nextLibrary.find((e) => e.id === "single-ep");
  assert.equal(moved?.watchStatus, "planned");
  assert.equal(moved?.currentEpisode, 0);

  // prevLibrary snapshot remains intact for Undo.
  assert.equal(safeRes.prevLibrary.find((e) => e.id === "zero-ep")?.watchStatus, "watching");
  assert.equal(safeRes.prevLibrary.find((e) => e.id === "dup-b")?.id, "dup-b");
});

test("auditLibrary detects anime_misclassified from Animation+ja heuristic without external IDs", () => {
  const report = auditLibrary(
    [
      {
        id: "local-1",
        title: "Unknown Anime",
        mediaType: "tv",
        genres: ["Animation", "Action"],
        originalLanguage: "ja",
        watchStatus: "planned",
        currentEpisode: 0,
        totalEpisodes: 12
      },
      {
        id: "user-kept",
        title: "User Kept Series",
        mediaType: "tv",
        genres: ["Animation"],
        originalLanguage: "ja",
        userCorrectedType: true,
        watchStatus: "planned",
        currentEpisode: 0,
        totalEpisodes: 12
      }
    ],
    "ar"
  );
  const mis = report.issues.filter((i) => i.type === "anime_misclassified");
  assert.equal(mis.length, 1);
  assert.equal(mis[0].entryId, "local-1");
});
