import type { AbsoluteEpisodeEntry, EpisodeEntry, SeasonEpisodeTotal } from "./types.ts";

// Specials have no place in the normal episode counter. Provider numbering
// restarts each season; absoluteNumber tracks progress across the whole series.
export function withAbsoluteEpisodeNumbers<T extends EpisodeEntry>(
  episodes: T[],
  offset = 0
): Array<T & AbsoluteEpisodeEntry> {
  return episodes
    .filter((episode) => Number(episode.season) > 0 && Number(episode.number) > 0)
    .sort((a, b) => Number(a.season) - Number(b.season) || Number(a.number) - Number(b.number))
    .map((episode, index) => ({ ...episode, absoluteNumber: offset + index + 1 }));
}

export function previousSeasonEpisodeCount(
  seasons: SeasonEpisodeTotal[],
  selectedSeason: number
): number {
  const previous = seasons.filter(
    (season) => season.season_number > 0 && season.season_number < selectedSeason
  );
  // Missing season totals cannot safely be interpreted as zero.
  if (
    previous.length !== selectedSeason - 1 ||
    previous.some((season) => !Number.isInteger(season.episode_count) || season.episode_count < 0)
  ) {
    throw new Error("Previous season episode totals are unavailable.");
  }
  return previous.reduce((sum, season) => sum + season.episode_count, 0);
}
