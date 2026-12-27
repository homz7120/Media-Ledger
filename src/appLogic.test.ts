import test from "node:test";
import assert from "node:assert/strict";
import { searchMediaItems, getRecommendations, EXTENDED_CATALOG } from "./recommendationsAndSearch.ts";
import { buildSystemMonitorReport, parseLocalAICommand } from "./aiController.ts";
import type { MediaEntry } from "./types.ts";

test("searchMediaItems finds punctuation-insensitive, partial, and Arabic queries", () => {
  // 'spiderman' without hyphen must match 'Spider-Man: Across the Spider-Verse'
  const res1 = searchMediaItems(EXTENDED_CATALOG, "spiderman", "all");
  assert.ok(res1.some((x) => x.title.includes("Spider-Man")));

  // Arabic query 'هجوم العمالقة' must match 'Attack on Titan'
  const res2 = searchMediaItems(EXTENDED_CATALOG, "هجوم العمالقة", "all");
  assert.ok(res2.length > 0);
  assert.equal(res2[0].title, "Attack on Titan");

  // Category filter 'movie' only returns movies
  const res3 = searchMediaItems(EXTENDED_CATALOG, "dune", "movie");
  assert.ok(res3.length > 0);
  assert.ok(res3.every((x) => x.mediaType === "movie"));
});

test("getRecommendations scores candidates based on user library genres and excludes completed", () => {
  const library: MediaEntry[] = [
    { id: "demo-3", title: "Frieren: Beyond Journey's End", mediaType: "anime", watchStatus: "watching", genres: ["Adventure", "Fantasy"], userScore: 9 },
    { id: "demo-4", title: "Severance", mediaType: "tv", watchStatus: "completed", genres: ["Mystery", "Drama"], userScore: 9 }
  ];

  const recs = getRecommendations({ library, pool: EXTENDED_CATALOG, lang: "ar", limit: 5 });
  assert.equal(recs.length, 5);
  assert.ok(recs.every((r) => r.id !== "demo-4")); // completed excluded
  assert.ok(recs.every((r) => (r.matchPercent ?? 0) >= 78 && (r.matchPercent ?? 0) <= 99));
  assert.ok((recs[0].reason || "").length > 0);
});

test("parseLocalAICommand executes full modification actions (add recommendations, increment episode, language switch)", () => {
  const sampleLib: MediaEntry[] = [
    { id: "demo-4", title: "Severance", mediaType: "tv", watchStatus: "watching", currentEpisode: 3, totalEpisodes: 19 }
  ];

  // Increment episode command in Arabic
  const cmd1 = parseLocalAICommand("زد حلقة لـ Severance", { library: sampleLib, lang: "ar" });
  assert.equal(cmd1.actions.length, 1);
  assert.equal(cmd1.actions[0].type, "ADD_OR_UPDATE_ITEM");
  if (cmd1.actions[0].type === "ADD_OR_UPDATE_ITEM") {
    assert.equal(cmd1.actions[0].values.currentEpisode, 4);
  }

  // Add top recommendations command
  const cmd2 = parseLocalAICommand("أضف أفضل 2 توصيات إلى مكتبتي", { library: sampleLib, lang: "ar" });
  assert.equal(cmd2.actions.length, 2);
  assert.equal(cmd2.actions[0].type, "ADD_OR_UPDATE_ITEM");

  // Language switch command
  const cmd3 = parseLocalAICommand("Switch language to English", { library: sampleLib, lang: "ar" });
  assert.equal(cmd3.actions[0].type, "SET_LANGUAGE");
  if (cmd3.actions[0].type === "SET_LANGUAGE") {
    assert.equal(cmd3.actions[0].lang, "en");
  }

  // System monitor report
  const monitor = buildSystemMonitorReport({ library: sampleLib, activeNav: "home", lang: "ar" });
  assert.equal(monitor.totalTitles, 1);
  assert.equal(monitor.watchingCount, 1);
});
