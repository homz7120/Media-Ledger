import test from "node:test";
import assert from "node:assert/strict";
import { withAbsoluteEpisodeNumbers, previousSeasonEpisodeCount } from "./episodeProgress.ts";
import type { SeasonEpisodeTotal } from "./types.ts";

test("TVmaze seasons get cumulative progress and exclude specials", () => {
  const guide = withAbsoluteEpisodeNumbers([
    { id: "s2e1", season: 2, number: 1 },
    { id: "special", season: 1, number: null as unknown as number },
    { id: "s1e2", season: 1, number: 2 },
    { id: "s0e1", season: 0, number: 1 },
    { id: "s1e1", season: 1, number: 1 }
  ]);
  assert.deepEqual(guide.map((ep) => [ep.id, ep.absoluteNumber]), [["s1e1", 1], ["s1e2", 2], ["s2e1", 3]]);
  const watched = 2;
  assert.equal(watched >= guide[2].absoluteNumber, false);
  assert.equal(Math.max(watched, guide[2].absoluteNumber), 3);
});

test("TMDB season 2 episode 1 follows season 1, ignoring season 0 specials", () => {
  const offset = previousSeasonEpisodeCount([
    { season_number: 0, episode_count: 4 },
    { season_number: 1, episode_count: 10 },
    { season_number: 2, episode_count: 8 }
  ], 2);
  const guide = withAbsoluteEpisodeNumbers([{ season: 2, number: 1 }, { season: 2, number: 2 }], offset);
  assert.deepEqual(guide.map((ep) => ep.absoluteNumber), [11, 12]);
  assert.equal(previousSeasonEpisodeCount([], 1), 0);
});

test("missing previous season totals fail instead of marking episodes from zero", () => {
  assert.throws(() => previousSeasonEpisodeCount([], 2));
  assert.throws(() => previousSeasonEpisodeCount([{ season_number: 1, episode_count: null } as unknown as SeasonEpisodeTotal], 2));
});
