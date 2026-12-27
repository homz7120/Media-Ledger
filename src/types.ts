// Core shared domain interfaces for Media-Ledger.
// Derived from runtime shapes in externalIds.ts, seasonAwareness.ts,
// stremioSync.ts, crunchyrollImport.ts, mediaDetails.ts, and React views.

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

export type MediaType = "movie" | "tv" | "anime" | "manga" | "comic";

export type EpisodicMediaType = "tv" | "series" | "anime";

export type WatchStatus = "watching" | "completed" | "planned" | "dropped";

export type TriageProposedStatus = WatchStatus | "skip";

export type RemainingSeasonsStatus = "watching" | "planned";

export type SeasonSource = "tmdb" | "anilist" | "";

export type RatingSource = "IMDb" | "TMDB" | "MAL" | "TVmaze" | "AniList" | "AL" | string;

export type DuplicateMatchReason = "id" | "title+year" | "title";

export type ImportMode = "quick" | "triage";

export type Language = "en" | "ar";

export type AutoGuessReason =
  | ""
  | "source-type"
  | "anime-id"
  | "animation+ja"
  | "anime-genre";

export type GenreLike = string | { name?: string };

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

export interface SynopsisSplitResult {
  intro: string;
  hasOfficialIntro: boolean;
  isGeneratedIntro: boolean;
  spoilerPlot: string;
  hasExtendedSpoilers: boolean;
  fullOverview: string;
}

export interface MediaEntry extends CanonicalExternalIds {
  id: string;
  title: string;
  name?: string;
  originalTitle?: string;
  arabicTitle?: string;
  keywords?: string[];
  mediaType: MediaType | string;
  category?: MediaType | string;
  userCorrectedType?: boolean;
  source?: string;
  provider?: string;
  sourceId?: string | number;
  year?: string;
  releaseYear?: string | number | null;
  seasonYear?: number;
  date?: string | null;
  startDate?: { year?: number | null };
  rating?: number | null;
  ratingSource?: RatingSource;
  malScore?: number | null;
  imdbRating?: number | null;
  tmdbRating?: number | null;
  anilistRating?: number | null;
  externalRating?: number | null;
  voteCount?: number;
  userScore?: number;
  trailer?: YouTubeTrailer | null;
  overview?: string;
  shortIntro?: string;
  fullPlot?: string;
  deck?: string;
  description?: string;
  background?: string;
  generatedIntro?: string;
  generatedPlot?: string;
  poster?: string | null;
  backdrop?: string | null;
  genres?: GenreLike[];
  themes?: string[];
  studios?: string[];
  authors?: string[];
  url?: string;
  malUrl?: string;
  status?: string;
  airingStatus?: string | null;
  translatedLanguages?: string[];
  runtime?: number | string | null;
  network?: string;
  originalLanguage?: string;
  isAdult?: boolean;
  watchStatus?: WatchStatus | string;
  proposedStatus?: TriageProposedStatus | string;
  remainingSeasonsStatus?: RemainingSeasonsStatus | string;
  currentSeason?: number;
  season?: number;
  currentEpisode?: number;
  episode?: number;
  watchedCount?: number;
  totalEpisodes?: number;
  episodes?: number | null;
  volumes?: number | null;
  seasons?: number | null;
  totalReleasedSeasons?: number;
  completedSeasons?: number;
  completedSeasonNumbers?: number[];
  seasonSource?: SeasonSource | string;
  hasExplicitProgress?: boolean;
  isAmbiguousWatched?: boolean;
  lastWatched?: string | null;
  sourcePlatform?: string;
  notes?: string;
  plannedNextRelease?: string | null;
  importBatchId?: string;
  addedAt?: string;
  updatedAt?: string;
  lastSyncedAt?: string;
  matchPercent?: number;
  reason?: string;
  reasonEn?: string;
  reasonAr?: string;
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

export interface AniListListEntryLike {
  progress?: number | null;
  score?: number | null;
  listStatus?: string | null;
  status?: string | null;
  media?: AniListMediaNode | null;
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
  category?: MediaType | string;
  poster?: string | null;
  genres?: GenreLike[];
  originalLanguage?: string;
  original_language?: string;
  language?: string;
  lang?: string;
  year?: string;
  releaseYear?: string | number | null;
  watchedCount?: number;
  season?: number;
  episode?: number;
  currentSeason?: number;
  currentEpisode?: number;
  totalEpisodes?: number;
  completedSeasons?: number;
  completedSeasonNumbers?: number[];
  totalReleasedSeasons?: number;
  seasons?: number | null;
  remainingSeasonsStatus?: RemainingSeasonsStatus | string;
  proposedStatus?: TriageProposedStatus | string;
  watchStatus?: WatchStatus | string;
  userScore?: number;
  flaggedWatched?: boolean | number;
  timesWatched?: number;
  hasExplicitProgress?: boolean;
  isAmbiguousWatched?: boolean;
  isAmbiguous?: boolean;
  lastWatched?: string | null;
  lastVideoId?: string | null;
  sourcePlatform?: string;
  seasonSource?: SeasonSource | string;
  rating?: number | null;
  ratingSource?: RatingSource;
  imdbRating?: number | null;
  tmdbRating?: number | null;
  anilistRating?: number | null;
  malScore?: number | null;
  overview?: string;
  airingStatus?: string | null;
  enrichmentSources?: string[];
  completionPercent?: number | null;
  inProgressEpisode?: number;
  inProgressPercent?: number | null;
  addedToLibraryOnly?: boolean;
  currentEpisodeCompleted?: boolean;
  watchStatusHint?: WatchStatus | "";
}

export interface StremioPipelineStats {
  extractedCount: number;
  preFilteredUnchangedCount: number;
  blockedLocalCount: number;
  blockedExternalCount: number;
  candidatesCount: number;
  anilistCheckedCount: number;
  anilistCacheHits: number;
  anilistMatchedCount: number;
  anilistErrors: number;
  anilistRateLimited: boolean;
  tmdbOmdbCheckedCount: number;
  tmdbOmdbEnrichedCount: number;
  tmdbOmdbErrors: number;
  budgetExhausted: boolean;
}

export interface StagedItemBase extends CanonicalExternalIds {
  _key?: string;
  _kind?: "new" | "update";
  stremioId: string;
  title: string;
  poster: string | null;
  category: MediaType | string;
  mediaType?: MediaType | string;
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
  currentSeason?: number;
  currentEpisode?: number;
  totalEpisodes: number;
  completedSeasons: number;
  completedSeasonNumbers: number[];
  totalReleasedSeasons?: number;
  seasons?: number;
  seasonSource?: SeasonSource | string;
  remainingSeasonsStatus: RemainingSeasonsStatus | string;
  proposedStatus: TriageProposedStatus | string;
  watchStatus?: WatchStatus | string;
  userScore: number;
  rating?: number | null;
  ratingSource?: RatingSource;
  imdbRating?: number | null;
  tmdbRating?: number | null;
  anilistRating?: number | null;
  malScore?: number | null;
  overview?: string;
  airingStatus?: string | null;
  completionPercent?: number | null;
  inProgressEpisode?: number;
  inProgressPercent?: number | null;
  addedToLibraryOnly?: boolean;
  currentEpisodeCompleted?: boolean;
  watchStatusHint?: WatchStatus | "";
  singleEpisodeReview?: boolean;
  lastWatched: string | null;
  sourcePlatform: string;
  stateSignature: string;
}

export interface StagedNewItem extends StagedItemBase {
  _kind?: "new";
  watchedCount: number;
  id?: string;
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
  category?: "anime" | "tv" | "movie" | string;
  proposedStatus?: TriageProposedStatus | string;
  resetProgress?: boolean;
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

export interface EpisodeEntry {
  season: number | string;
  number: number | string;
  [key: string]: unknown;
}

export interface AbsoluteEpisodeEntry extends EpisodeEntry {
  absoluteNumber: number;
}

export interface SeasonEpisodeTotal {
  season_number: number;
  episode_count: number;
}

export interface WatchSlot {
  id?: string;
  label?: string;
  startTime: string;
  endTime: string;
  mood?: string;
  durationMinutes?: number;
}

export interface ActiveWatchSlot {
  id: string;
  label: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  mood: string;
}

export interface RoutineTemplate {
  id: string;
  label: string;
  routineText: string;
  dailyBudgetMinutes: number;
  slots: WatchSlot[];
}

export interface WatchAppointment {
  id: string;
  slotLabel: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  itemId: string;
  title: string;
  mediaType: string;
  watchStatus: string;
  episodesToWatch: number;
  fromEpisode: number;
  toEpisode: number;
  nextEpisodeValue: number;
  totalEpisodes: number;
  amountLabel: string;
  reason: string;
}

export interface WatchScheduleOptions {
  library?: MediaEntry[];
  routineText?: string;
  slots?: WatchSlot[];
  dailyBudgetMinutes?: number;
  focusMode?: string;
  preferredTypes?: string[];
}

export interface WatchScheduleResult {
  appointments: WatchAppointment[];
  totalScheduledMinutes: number;
  dailyBudgetMinutes: number;
  activeSlots: ActiveWatchSlot[];
  candidatesCount: number;
  markdown: string;
}

export interface CatalogMediaItem extends MediaEntry {
  arabicTitle?: string;
  keywords?: string[];
  date?: string | null;
  matchPercent?: number;
  reason?: string;
  reasonEn?: string;
  reasonAr?: string;
  externalRating?: number | null;
  matchedGenres?: string[];
  hasSimilarWatching?: boolean;
  _sortScore?: number;
  _tasteScore?: number;
}

export interface TasteFavoriteItem {
  id: string;
  title: string;
  mediaType: string;
  score: number;
  currentEpisode: number;
  genres: GenreLike[];
  weight: number;
}

export interface UserTasteProfile {
  totalItems: number;
  topGenres: string[];
  genreWeights: Map<string, number>;
  topFormats: string[];
  formatWeights: Map<string, number>;
  favoriteTitles: TasteFavoriteItem[];
  watchedSet: Set<string>;
  dislikedSet: Set<string>;
}

export interface TasteScoreResult {
  score: number;
  matchPercent: number;
  reason: string;
}

export interface LibraryAnomaly {
  id: string;
  title: string;
  type:
    | "missing_total"
    | "exceeds_total"
    | "should_be_completed"
    | "incomplete_counter"
    | "zero_ep_watching"
    | "single_ep_review"
    | "anime_misclassified"
    | "partial_season_completed"
    | "duplicate_entries";
  detail: string;
}

export interface HealthStatusLike {
  offline?: boolean;
  tmdbConfigured?: boolean;
  geminiConfigured?: boolean;
  [key: string]: unknown;
}

export interface SystemMonitorReport {
  totalTitles: number;
  watchingCount: number;
  plannedCount: number;
  completedCount: number;
  droppedCount: number;
  episodesLogged: number;
  anomaliesCount: number;
  anomalies: LibraryAnomaly[];
  activeNav: string;
  lang: string;
  searchTerm: string;
  category: string;
  apiStatus: "online" | "offline";
  tmdbConfigured: boolean;
  geminiConfigured: boolean;
  healthScore: number;
}

export type AIAction =
  | { type: "SET_LANGUAGE"; lang: Language }
  | { type: "AUTO_FIX_LIBRARY" }
  | {
      type: "ADD_OR_UPDATE_ITEM";
      item: CatalogMediaItem;
      values: {
        watchStatus: WatchStatus | string;
        currentEpisode: number;
        totalEpisodes: number;
        userScore?: number;
      };
    }
  | { type: "REMOVE_ITEM"; itemId: string; title: string }
  | { type: "SEARCH"; query: string }
  | { type: "NAVIGATE"; view: string };

export interface AICommandContext {
  library?: MediaEntry[];
  pool?: CatalogMediaItem[];
  liveRecs?: CatalogMediaItem[];
  lang?: Language;
  activeNav?: string;
  searchTerm?: string;
  health?: HealthStatusLike;
}

export interface AICommandResult {
  actions: AIAction[];
  reply: string;
}

export interface AuthUser {
  sub: string;
  email: string;
  name: string;
  isAdmin?: boolean;
}

export interface UserPreferences {
  accent?: string;
  density?: "cozy" | "compact" | "comfortable" | string;
  defaultRuntimeAnime?: number;
  defaultRuntimeTv?: number;
  defaultRuntimeMovie?: number;
  movieMins?: number;
  tvMins?: number;
  animeMins?: number;
  mangaMins?: number;
  completionThreshold?: number;
  [key: string]: unknown;
}

export interface HealthResponse {
  ok?: boolean;
  status?: string;
  offline?: boolean;
  version?: string;
  dbMode?: string;
  databaseMode?: string;
  database?: {
    mode?: string;
    postgresConfigured?: boolean;
    degraded?: boolean;
  };
  providers?: Record<string, boolean>;
  tmdbConfigured?: boolean;
  geminiConfigured?: boolean;
  omdbConfigured?: boolean;
  comicVineConfigured?: boolean;
  anilistFallback?: boolean;
  supabaseEnabled?: boolean;
  adminConfigured?: boolean;
  lastSyncAt?: string | null;
  catalogCount?: number;
  [key: string]: unknown;
}
