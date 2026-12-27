import test from "node:test";
import assert from "node:assert/strict";
import {
  applyBatchTriageAction,
  autoGuessMediaType,
  buildMediaStremioDiff,
  buildStremioStateSignature,
  commitStremioImportBatch,
  ignoreStremioProposals,
  isAmbiguousWatchedItem,
  undoStremioImportBatch,
  type CandidateLike
} from "./stremioSync.ts";
import type { MediaEntry, StagedNewItem, StagedUpdateItem } from "./types.ts";

function makeNew(partial: Partial<StagedNewItem> & { stremioId: string }): StagedNewItem {
  return {
    title: "",
    poster: null,
    category: "tv",
    year: "",
    originalLanguage: "",
    autoGuessed: false,
    guessReason: "",
    isAmbiguous: false,
    hasEpisodeProgress: true,
    needsReview: false,
    genres: [],
    season: 1,
    episode: 0,
    watchedCount: 0,
    totalEpisodes: 0,
    completedSeasons: 0,
    completedSeasonNumbers: [],
    remainingSeasonsStatus: "watching",
    proposedStatus: "watching",
    userScore: 0,
    lastWatched: null,
    sourcePlatform: "",
    stateSignature: "",
    ...partial
  };
}

function makeUpdate(partial: Partial<StagedUpdateItem> & { libraryId: string; stremioId: string }): StagedUpdateItem {
  return {
    title: "",
    poster: null,
    category: "tv",
    year: "",
    originalLanguage: "",
    autoGuessed: false,
    guessReason: "",
    isAmbiguous: false,
    hasEpisodeProgress: true,
    needsReview: false,
    genres: [],
    season: 1,
    episode: 0,
    totalEpisodes: 0,
    completedSeasons: 0,
    completedSeasonNumbers: [],
    remainingSeasonsStatus: "watching",
    proposedStatus: "watching",
    userScore: 0,
    lastWatched: null,
    sourcePlatform: "",
    stateSignature: "",
    currentWatched: 0,
    proposedWatched: 0,
    delta: 0,
    matchedBy: "id",
    ...partial
  };
}

test("autoGuessMediaType classifies Animation + ja as anime and keeps non-Japanese animation as tv", () => {
  const animeGuess = autoGuessMediaType({
    id: "tt1234567",
    type: "series",
    genres: ["Animation", "Action", "Adventure"],
    originalLanguage: "ja"
  });
  assert.equal(animeGuess.category, "anime");
  assert.equal(animeGuess.autoGuessed, true);
  assert.equal(animeGuess.guessReason, "animation+ja");

  const kitsuGuess = autoGuessMediaType({
    id: "kitsu:45000",
    type: "series",
    genres: []
  });
  assert.equal(kitsuGuess.category, "anime");
  assert.equal(kitsuGuess.autoGuessed, true);

  const westernCartoon = autoGuessMediaType({
    id: "tt9876543",
    type: "series",
    genres: ["Animation", "Comedy"],
    originalLanguage: "en"
  });
  assert.equal(westernCartoon.category, "tv");
  assert.equal(westernCartoon.autoGuessed, false);

  const movie = autoGuessMediaType({
    id: "tt0133093",
    type: "movie",
    genres: ["Sci-Fi"]
  });
  assert.equal(movie.category, "movie");
  assert.equal(movie.autoGuessed, false);
});

test("isAmbiguousWatchedItem detects checked/watched items without explicit episode progress across all types", () => {
  // Checked series without episode progress -> ambiguous
  assert.equal(
    isAmbiguousWatchedItem({
      id: "tt111",
      type: "series",
      flaggedWatched: true,
      hasExplicitProgress: false,
      watchedCount: 0
    }),
    true
  );

  // Checked anime without episode progress -> ambiguous
  assert.equal(
    isAmbiguousWatchedItem({
      id: "kitsu:999",
      type: "anime",
      timesWatched: 1,
      hasExplicitProgress: false,
      watchedCount: 0
    }),
    true
  );

  // Checked movie without explicit progress -> ambiguous
  assert.equal(
    isAmbiguousWatchedItem({
      id: "tt222",
      type: "movie",
      lastWatched: "2026-12-20T00:00:00.000Z",
      hasExplicitProgress: false,
      watchedCount: 1
    }),
    true
  );

  // Series with explicit video_id episode progress -> not ambiguous
  assert.equal(
    isAmbiguousWatchedItem({
      id: "tt333",
      type: "series",
      lastVideoId: "tt333:2:5",
      episode: 5,
      hasExplicitProgress: true,
      watchedCount: 5
    }),
    false
  );
});

test("buildMediaStremioDiff stages diff-only items and keeps skipped IDs hidden until external state changes", () => {
  const library: MediaEntry[] = [
    { id: "tt-existing", title: "Existing Show", mediaType: "tv", category: "tv", currentEpisode: 4, totalEpisodes: 12, watchStatus: "watching" }
  ];
  const stremioItems: CandidateLike[] = [
    {
      id: "tt-existing",
      name: "Existing Show",
      type: "series",
      watchedCount: 4,
      episode: 4,
      season: 1,
      hasExplicitProgress: true,
      isAmbiguousWatched: false
    },
    {
      id: "tt-skipped",
      name: "Skipped Anime",
      type: "series",
      genres: ["Animation"],
      originalLanguage: "ja",
      watchedCount: 2,
      episode: 2,
      season: 1,
      hasExplicitProgress: true,
      isAmbiguousWatched: false
    }
  ];

  const firstDiff = buildMediaStremioDiff(stremioItems, library, { newIds: [], updatesById: {}, stateById: {} });
  assert.equal(firstDiff.updates.length, 0);
  assert.equal(firstDiff.newItems.length, 1);
  assert.equal(firstDiff.newItems[0].category, "anime");
  assert.equal(firstDiff.newItems[0].autoGuessed, true);
  assert.equal(firstDiff.unchangedCount, 1);

  // Persist skipped item with its current state signature
  const ignored = ignoreStremioProposals([], firstDiff.newItems, { newIds: [], updatesById: {}, stateById: {} });
  assert.ok(ignored.stateById["tt-skipped"]);
  assert.equal(ignored.stateById["tt-skipped"], buildStremioStateSignature(stremioItems[1]));

  // Same state -> stays hidden
  const secondDiff = buildMediaStremioDiff(stremioItems, library, ignored);
  assert.equal(secondDiff.newItems.length, 0);

  // External state changed (watched episode 2 -> 6) -> reappears in staging queue!
  const updatedStremio: CandidateLike[] = [
    stremioItems[0],
    { ...stremioItems[1], watchedCount: 6, episode: 6 }
  ];
  const thirdDiff = buildMediaStremioDiff(updatedStremio, library, ignored);
  assert.equal(thirdDiff.newItems.length, 1);
  assert.equal(thirdDiff.newItems[0].watchedCount, 6);
});

test("applyBatchTriageAction updates type and status on multi-selected items only", () => {
  const queue = [
    makeNew({ stremioId: "a", category: "tv", proposedStatus: "watching", autoGuessed: true }),
    makeNew({ stremioId: "b", category: "tv", proposedStatus: "watching", autoGuessed: false }),
    makeNew({ stremioId: "c", category: "movie", proposedStatus: "completed", autoGuessed: false })
  ];

  const afterType = applyBatchTriageAction(queue, new Set(["a", "b"]), { category: "anime" });
  assert.equal(afterType[0].category, "anime");
  assert.equal(afterType[0].autoGuessed, false);
  assert.equal(afterType[1].category, "anime");
  assert.equal(afterType[2].category, "movie");

  const afterStatus = applyBatchTriageAction(afterType, new Set(["b"]), { proposedStatus: "planned" });
  assert.equal(afterStatus[0].proposedStatus, "watching");
  assert.equal(afterStatus[1].proposedStatus, "planned");
});

test("commitStremioImportBatch tags batchId and undoStremioImportBatch cleanly reverts the entire batch", () => {
  const initialLibrary: MediaEntry[] = [
    {
      id: "tt-1",
      title: "Breaking Bad",
      category: "tv",
      mediaType: "tv",
      currentEpisode: 3,
      totalEpisodes: 10,
      watchStatus: "watching",
      userScore: 9
    }
  ];

  const updates = [
    makeUpdate({
      libraryId: "tt-1",
      stremioId: "tt-1",
      category: "tv",
      episode: 7,
      season: 1,
      proposedWatched: 7,
      totalEpisodes: 10,
      proposedStatus: "watching"
    })
  ];
  const newItems = [
    makeNew({
      stremioId: "tt-2",
      title: "Frieren",
      category: "anime",
      genres: ["Animation", "Fantasy"],
      watchedCount: 12,
      season: 1,
      episode: 12,
      totalEpisodes: 28,
      proposedStatus: "watching"
    }),
    makeNew({
      stremioId: "tt-skip",
      title: "Skipped Item",
      category: "movie",
      proposedStatus: "skip"
    })
  ];

  const { nextLibrary, batch } = commitStremioImportBatch(initialLibrary, updates, newItems, {
    batchId: "batch-test-1",
    mode: "triage",
    now: "2026-12-26T18:00:00.000Z"
  });

  assert.equal(batch.batchId, "batch-test-1");
  assert.equal(batch.total, 2);
  assert.equal(nextLibrary.length, 2);
  assert.ok(!nextLibrary.some((x) => x.id === "tt-skip"), "Skipped items must not be inserted");

  const updatedEntry = nextLibrary.find((x) => x.id === "tt-1");
  assert.ok(updatedEntry);
  assert.equal(updatedEntry.currentEpisode, 7);
  assert.equal(updatedEntry.importBatchId, "batch-test-1");

  const addedEntry = nextLibrary.find((x) => x.id === "tt-2");
  assert.ok(addedEntry);
  assert.equal(addedEntry.category, "anime");
  assert.equal(addedEntry.importBatchId, "batch-test-1");

  const { nextLibrary: revertedLibrary, revertedCount } = undoStremioImportBatch(nextLibrary, batch);
  assert.equal(revertedCount, 2);
  assert.equal(revertedLibrary.length, 1);
  assert.equal(revertedLibrary[0].id, "tt-1");
  assert.equal(revertedLibrary[0].currentEpisode, 3);
  assert.equal(revertedLibrary[0].userScore, 9);
});

test("library-only items stage as planned, below-threshold movies keep currentEpisode 0, and resetProgress clears 1-ep items", () => {
  const diff = buildMediaStremioDiff(
    [
      {
        id: "tt-lib-only",
        name: "In Library Only",
        type: "series",
        watchedCount: 0,
        season: 1,
        episode: 0,
        hasExplicitProgress: false,
        isAmbiguousWatched: false,
        addedToLibraryOnly: true,
        watchStatusHint: "planned"
      },
      {
        id: "tt-movie-half",
        name: "Paused Movie",
        type: "movie",
        watchedCount: 0,
        season: 0,
        episode: 0,
        hasExplicitProgress: true,
        isAmbiguousWatched: false,
        inProgressPercent: 50,
        completionPercent: 50,
        currentEpisodeCompleted: false,
        watchStatusHint: "watching"
      },
      {
        id: "tt-single-ep",
        name: "Maybe Just Testing",
        type: "series",
        watchedCount: 1,
        season: 1,
        episode: 1,
        hasExplicitProgress: true,
        isAmbiguousWatched: false
      }
    ],
    [],
    { newIds: [], updatesById: {}, stateById: {} }
  );

  const libItem = diff.newItems.find((i) => i.stremioId === "tt-lib-only");
  assert.ok(libItem);
  assert.equal(libItem.proposedStatus, "planned");
  assert.equal(libItem.episode, 0);
  assert.equal(libItem.isAmbiguous, false);

  const halfMovie = diff.newItems.find((i) => i.stremioId === "tt-movie-half");
  assert.ok(halfMovie);
  assert.equal(halfMovie.proposedStatus, "watching");
  assert.equal(halfMovie.watchedCount, 0);

  const singleEp = diff.newItems.find((i) => i.stremioId === "tt-single-ep");
  assert.ok(singleEp);
  assert.equal(singleEp.singleEpisodeReview, true);

  const resetQueue = applyBatchTriageAction(diff.newItems, new Set(["tt-single-ep"]), {
    proposedStatus: "planned",
    resetProgress: true
  });
  const resetSingle = resetQueue.find((i) => i.stremioId === "tt-single-ep");
  assert.ok(resetSingle);
  assert.equal(resetSingle.proposedStatus, "planned");
  assert.equal(resetSingle.episode, 0);
  assert.equal(resetSingle.watchedCount, 0);
  assert.equal(resetSingle.singleEpisodeReview, false);

  const { nextLibrary } = commitStremioImportBatch([], [], resetQueue, {
    batchId: "batch-smart-1",
    mode: "triage"
  });
  const committedMovie = nextLibrary.find((x) => x.id === "tt-movie-half");
  assert.ok(committedMovie);
  assert.equal(committedMovie.watchStatus, "watching");
  assert.equal(committedMovie.currentEpisode, 0);
  const committedLib = nextLibrary.find((x) => x.id === "tt-lib-only");
  assert.ok(committedLib);
  assert.equal(committedLib.watchStatus, "planned");
  assert.equal(committedLib.currentEpisode, 0);
});

