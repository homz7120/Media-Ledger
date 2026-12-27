// Core shared domain interfaces for Media-Ledger.
// Derived from runtime shapes in externalIds.js, seasonAwareness.js,
// stremioSync.js, crunchyrollImport.js, and mediaDetails.js.

export type MediaType = "movie" | "tv" | "anime" | "manga" | "comic";

export type EpisodicMediaType = "tv" | "series" | "anime";

export type WatchStatus = "watching" | "completed" | "planned" | "dropped";

export type TriageProposedStatus = WatchStatus | "skip";

export type RemainingSeasonsStatus = "watching" | "planned";

export type SeasonSource = "tmdb" | "anilist" | "";

export type RatingSource = "IMDb" | "TMDB" | "MAL" | "TVmaze" | "AniList" | string;

export type DuplicateMatchReason = "id" | "title+year" | "title";

export type ImportMode = "quick" | "triage";

export type Language = "en" | "ar";

export type AutoGuessReason =
  | ""
  | "source-type"
  | "anime-id"
  | "animation+ja"
  | "anime-genre";

export interface ExternalIds {
  mal_id: string | null;
  tmdb_id: string | null;
  imdb_id: string | null;
  comicvine_id: string | null;
}

export interface CanonicalExternalIds {
  mal_id?: string | null;
  tmdb_id?: string | null;
  imdb_id?: string | null;
  imdbId?: string | null;
  comicvine_id?: string | null;
  anilist_id?: string | null;
  anilistId?: string | null;
}

export interface YouTubeTrailer {
  youtubeId: string;
  embedUrl: string;
  watchUrl: string;
  label: string;
}

export interface RatingBadge {
  score: number;
  scoreText: string;
  source: RatingSource;
}

export interface MediaEntry extends CanonicalExternalIds {
  id: string;
  title: string;
  name?: string;
  originalTitle?: string;
  mediaType: MediaType;
  category?: MediaType;
  userCorrectedType?: boolean;
  source?: string;
  provider?: string;
  sourceId?: string | number;
  year?: string;
  releaseYear?: string | number;
  seasonYear?: number;
  startDate?: { year?: number | null };
  rating?: number;
  ratingSource?: RatingSource;
  malScore?: number;
  imdbRating?: number;
  tmdbRating?: number;
  voteCount?: number;
  userScore?: number;
  trailer?: YouTubeTrailer | null;
  overview?: string;
  shortIntro?: string;
  fullPlot?: string;
  deck?: string;
  description?: string;
  background?: string;
  poster?: string;
  backdrop?: string;
  genres?: string[];
  themes?: string[];
  studios?: string[];
  authors?: string[];
  url?: string;
  malUrl?: string;
  status?: string;
  runtime?: number | string;
  network?: string;
  originalLanguage?: string;
  isAdult?: boolean;
  watchStatus?: WatchStatus;
  remainingSeasonsStatus?: RemainingSeasonsStatus;
  currentSeason?: number;
  currentEpisode?: number;
  totalEpisodes?: number;
  episodes?: number;
  volumes?: number;
  seasons?: number;
  totalReleasedSeasons?: number;
  completedSeasons?: number;
  completedSeasonNumbers?: number[];
  seasonSource?: SeasonSource;
  hasExplicitProgress?: boolean;
  isAmbiguousWatched?: boolean;
  notes?: string;
  plannedNextRelease?: string | null;
  importBatchId?: string;
  addedAt?: string;
  updatedAt?: string;
  lastSyncedAt?: string;
}

export interface CrossSourceDuplicateResult<T = MediaEntry> {
  match: T;
  index: number;
  matchedBy: DuplicateMatchReason;
}

export interface TmdbSeasonInfo {
  season_number: number;
  episode_count?: number | null;
  air_date?: string | null;
}

export interface TmdbDetailsLike {
  seasons?: TmdbSeasonInfo[] | number;
  number_of_seasons?: number;
}

export interface SeasonBreakdownItem {
  seasonNumber: number;
  episodeCount: number | null;
  airDate: string;
  isReleased: boolean;
}

export interface TmdbSeasonCountResult {
  totalReleasedSeasons: number;
  seasonBreakdown: SeasonBreakdownItem[];
}

export interface AniListRelationEdge {
  relationType?: string;
  node?: AniListMediaNode | null;
}

export interface AniListMediaNode {
  id?: number | string;
  idMal?: number | null;
  type?: string;
  format?: string;
  status?: string;
  episodes?: number | null;
  chapters?: number | null;
  seasonYear?: number | null;
  startDate?: { year?: number | null };
  averageScore?: number | null;
  isAdult?: boolean;
  genres?: string[];
  description?: string | null;
  title?: {
    english?: string | null;
    romaji?: string | null;
    native?: string | null;
  };
  coverImage?: {
    extraLarge?: string | null;
    large?: string | null;
  };
  bannerImage?: string | null;
  relations?: {
    edges?: AniListRelationEdge[];
  };
}

export interface ReleasedSeasonResolution {
  totalReleasedSeasons: number;
  seasonSource: SeasonSource;
}

export interface SeasonEvaluation {
  isEpisodic: boolean;
  totalReleasedSeasons: number;
  completedSeasons: number;
  completedSeasonNumbers: number[];
  unwatchedSeasons: number[];
  nextAvailableSeason: number | null;
  isPartiallyCompleted: boolean;
  isFullyCompleted: boolean;
  badgeText: string;
  effectiveStatus: TriageProposedStatus;
}

export interface AutoGuessResult {
  category: MediaType;
  autoGuessed: boolean;
  guessReason: AutoGuessReason;
}

export interface StremioIgnoredState {
  newIds: string[];
  updatesById: Record<string, number>;
  stateById: Record<string, string>;
}

export interface StagingCandidate extends CanonicalExternalIds {
  id: string;
  name?: string;
  title?: string;
  originalTitle?: string;
  type?: MediaType | "series" | string;
  mediaType?: MediaType | "series" | string;
  category?: MediaType;
  poster?: string | null;
  genres?: string[];
  originalLanguage?: string;
  original_language?: string;
  language?: string;
  lang?: string;
  year?: string;
  watchedCount?: number;
  season?: number;
  episode?: number;
  totalEpisodes?: number;
  completedSeasons?: number;
  completedSeasonNumbers?: number[];
  totalReleasedSeasons?: number;
  seasons?: number;
  remainingSeasonsStatus?: RemainingSeasonsStatus;
  proposedStatus?: TriageProposedStatus;
  userScore?: number;
  flaggedWatched?: boolean;
  timesWatched?: number;
  hasExplicitProgress?: boolean;
  isAmbiguousWatched?: boolean;
  isAmbiguous?: boolean;
  lastWatched?: string | null;
  lastVideoId?: string;
  sourcePlatform?: string;
}

export interface StagedItemBase extends CanonicalExternalIds {
  _key?: string;
  _kind?: "new" | "update";
  stremioId: string;
  title: string;
  poster: string | null;
  category: MediaType;
  year: string;
  userCorrectedType?: boolean;
  originalLanguage: string;
  autoGuessed: boolean;
  guessReason: AutoGuessReason;
  isAmbiguous: boolean;
  hasEpisodeProgress: boolean;
  needsReview: boolean;
  genres: string[];
  season: number;
  episode: number;
  totalEpisodes: number;
  completedSeasons: number;
  completedSeasonNumbers: number[];
  totalReleasedSeasons?: number;
  seasons?: number;
  remainingSeasonsStatus: RemainingSeasonsStatus;
  proposedStatus: TriageProposedStatus;
  userScore: number;
  lastWatched: string | null;
  sourcePlatform: string;
  stateSignature: string;
}

export interface StagedNewItem extends StagedItemBase {
  _kind?: "new";
  watchedCount: number;
}

export interface StagedUpdateItem extends StagedItemBase {
  _kind?: "update";
  libraryId: string;
  stremioName?: string;
  currentWatched: number;
  proposedWatched: number;
  proposedEpisode?: number;
  delta: number;
  matchedBy: DuplicateMatchReason;
}

export type StagedItem = StagedNewItem | StagedUpdateItem;

export interface StremioDiffResult {
  updates: StagedUpdateItem[];
  newItems: StagedNewItem[];
  unchangedCount: number;
}

export interface BatchTriagePatch {
  category?: "anime" | "tv" | "movie";
  proposedStatus?: TriageProposedStatus;
}

export interface UpdatedEntrySnapshot {
  id: string;
  prevEntry: MediaEntry;
}

export interface ImportBatch {
  batchId: string;
  timestamp: string;
  mode: ImportMode | string;
  addedIds: string[];
  updatedPrev: UpdatedEntrySnapshot[];
  total: number;
}

export interface CommitImportBatchResult {
  nextLibrary: MediaEntry[];
  batch: ImportBatch;
}

export interface UndoImportBatchResult {
  nextLibrary: MediaEntry[];
  revertedCount: number;
}

export interface ParsedPlatformImportResult {
  platform: string;
  items: MediaEntry[];
}
