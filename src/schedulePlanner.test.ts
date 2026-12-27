import test from "node:test";
import assert from "node:assert/strict";
import {
  parseTimeMinutes,
  formatMinutesToTime,
  getSlotDurationMinutes,
  extractSlotsFromRoutineText,
  buildWatchSchedule
} from "./schedulePlanner.ts";
import type { MediaEntry } from "./types.ts";

test("parseTimeMinutes and formatMinutesToTime handle 24h times and midnight wrap", () => {
  assert.equal(parseTimeMinutes("08:30"), 510);
  assert.equal(parseTimeMinutes("23:15"), 1395);
  assert.equal(parseTimeMinutes("invalid"), null);
  assert.equal(formatMinutesToTime(510), "08:30");
  assert.equal(formatMinutesToTime(1455), "00:15");
});

test("getSlotDurationMinutes computes duration across midnight", () => {
  assert.equal(getSlotDurationMinutes("20:30", "22:00"), 90);
  assert.equal(getSlotDurationMinutes("23:15", "00:15"), 60);
});

test("extractSlotsFromRoutineText parses time ranges from English and Arabic routine text", () => {
  const slots = extractSlotsFromRoutineText("دوامي ينتهي عصراً وأتفرغ من 14:00 إلى 14:30 وفي المساء 21:00 - 22:30", []);
  assert.equal(slots.length, 2);
  assert.equal(slots[0].startTime, "14:00");
  assert.equal(slots[0].endTime, "14:30");
  assert.equal(slots[0].durationMinutes, 30);
  assert.equal(slots[1].startTime, "21:00");
  assert.equal(slots[1].durationMinutes, 90);
});

test("buildWatchSchedule assigns specific titles, episode ranges, and time slots within daily budget", () => {
  const sampleLibrary: MediaEntry[] = [
    {
      id: "anime-1",
      title: "Frieren: Beyond Journey's End",
      mediaType: "anime",
      watchStatus: "watching",
      currentEpisode: 4,
      totalEpisodes: 28,
      rating: 9.3
    },
    {
      id: "tv-1",
      title: "Severance",
      mediaType: "tv",
      watchStatus: "watching",
      currentEpisode: 2,
      totalEpisodes: 19,
      rating: 8.7
    },
    {
      id: "movie-1",
      title: "Dune: Part Two",
      mediaType: "movie",
      watchStatus: "planned",
      currentEpisode: 0,
      totalEpisodes: 1,
      runtime: 166,
      rating: 8.2
    }
  ];

  const plan = buildWatchSchedule({
    library: sampleLibrary,
    routineText: "Lunch break 13:00-13:30 and evening 20:30-22:00",
    slots: [
      { id: "s1", label: "Lunch Break", startTime: "13:00", endTime: "13:30" },
      { id: "s2", label: "Evening Window", startTime: "20:30", endTime: "22:00" }
    ],
    dailyBudgetMinutes: 120,
    focusMode: "balanced"
  });

  assert.equal(plan.appointments.length, 2);
  // First slot is 30 mins -> fits anime (24 mins, 1 ep: Ep 5)
  assert.equal(plan.appointments[0].title, "Frieren: Beyond Journey's End");
  assert.equal(plan.appointments[0].episodesToWatch, 1);
  assert.equal(plan.appointments[0].fromEpisode, 5);
  assert.equal(plan.appointments[0].toEpisode, 5);
  assert.equal(plan.appointments[0].startTime, "13:00");
  assert.equal(plan.appointments[0].endTime, "13:24");

  // Second slot is 90 mins -> fits Severance (45m x 2 eps: Ep 3 -> Ep 4)
  assert.equal(plan.appointments[1].title, "Severance");
  assert.equal(plan.appointments[1].episodesToWatch, 2);
  assert.equal(plan.appointments[1].fromEpisode, 3);
  assert.equal(plan.appointments[1].toEpisode, 4);
  assert.ok(plan.totalScheduledMinutes <= 120);
  assert.ok(plan.markdown.includes("Frieren: Beyond Journey's End"));
  assert.ok(plan.markdown.includes("Severance"));
});
