import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanSynopsisText,
  normalizeYouTubeTrailer,
  getRatingBadge,
  getSecondaryRatingBadges,
  splitSynopsisAndSpoilers,
  buildFallbackGeneratedSummary
} from "./mediaDetails.ts";

test("normalizeYouTubeTrailer parses Jikan embed_url with null youtube_id and strips autoplay", () => {
  const tr = normalizeYouTubeTrailer({
    youtubeId: null,
    embedUrl: "https://www.youtube-nocookie.com/embed/Iwr1aLEDpe4?enablejsapi=1&wmode=opaque&autoplay=1",
    watchUrl: null,
    title: "Frieren Trailer"
  });
  assert.deepEqual(tr, {
    youtubeId: "Iwr1aLEDpe4",
    embedUrl: "https://www.youtube-nocookie.com/embed/Iwr1aLEDpe4?rel=0",
    watchUrl: "https://www.youtube.com/watch?v=Iwr1aLEDpe4",
    label: "Frieren Trailer"
  });

  const tmdbTr = normalizeYouTubeTrailer({ youtubeId: "Way9Dexny3w", title: "Dune Trailer" });
  assert.ok(tmdbTr);
  assert.equal(tmdbTr.youtubeId, "Way9Dexny3w");
  assert.equal(tmdbTr.embedUrl, "https://www.youtube-nocookie.com/embed/Way9Dexny3w?rel=0");
  assert.equal(normalizeYouTubeTrailer({}), null);
});

test("getRatingBadge prioritizes MAL, IMDb over TMDB, and hides unrated comics", () => {
  assert.deepEqual(getRatingBadge({ mediaType: "anime", malScore: 9.3, rating: 8.8 }), {
    score: 9.3,
    scoreText: "9.3",
    source: "MAL"
  });
  assert.deepEqual(getRatingBadge({ mediaType: "manga", rating: 9.4, provider: "jikan-manga" }), {
    score: 9.4,
    scoreText: "9.4",
    source: "MAL"
  });
  assert.deepEqual(getRatingBadge({ mediaType: "manga", rating: 8.9, source: "anilist-manga" }), {
    score: 8.9,
    scoreText: "8.9",
    source: "AL"
  });

  const movie = { mediaType: "movie", imdbRating: 8.7, tmdbRating: 8.3, rating: 8.3 };
  assert.deepEqual(getRatingBadge(movie), { score: 8.7, scoreText: "8.7", source: "IMDb" });
  assert.deepEqual(getSecondaryRatingBadges(movie), [{ score: 8.3, scoreText: "8.3", source: "TMDB" }]);

  assert.deepEqual(getRatingBadge({ mediaType: "tv", tmdbRating: 8.6, rating: 8.6 }), {
    score: 8.6,
    scoreText: "8.6",
    source: "TMDB"
  });

  // Unrated / invalid / N/A comics must return null so badge hides cleanly
  assert.equal(getRatingBadge({ mediaType: "comic", rating: null }), null);
  assert.equal(getRatingBadge({ mediaType: "comic", rating: 0 }), null);
  assert.equal(getRatingBadge({ mediaType: "comic", rating: "N/A" as unknown as number }), null);
});

test("splitSynopsisAndSpoilers handles Comic Vine, Jikan multi-paragraph + background, TMDB+OMDb, and missing overview", () => {
  // Comic Vine deck vs extended HTML description
  const cv = splitSynopsisAndSpoilers({
    deck: "A legendary dark knight protects Gotham from rising crime and corruption.",
    description: "<p>Full plot with <b>major spoilers</b> about the League of Shadows.</p><p>Batman confronts Ra's al Ghul.</p>"
  });
  assert.equal(cv.hasOfficialIntro, true);
  assert.equal(cv.intro, "A legendary dark knight protects Gotham from rising crime and corruption.");
  assert.equal(cv.hasExtendedSpoilers, true);
  assert.match(cv.spoilerPlot, /major spoilers/);

  // Jikan synopsis with MAL Rewrite attribution + background
  const jikan = splitSynopsisAndSpoilers({
    overview: "First paragraph introduces the elf mage and her party returning from a decade-long quest.\n\nSecond paragraph describes the aftermath and long-term themes of memory.\n\n[Written by MAL Rewrite]",
    background: "Winner of multiple anime awards in 2024."
  });
  assert.equal(jikan.hasOfficialIntro, true);
  assert.doesNotMatch(jikan.intro, /MAL Rewrite/);
  assert.equal(jikan.hasExtendedSpoilers, true);
  assert.match(jikan.spoilerPlot, /Winner of multiple anime awards/);
  assert.doesNotMatch(jikan.spoilerPlot, /MAL Rewrite/);

  // TMDB shortIntro + OMDb fullPlot
  const hybrid = splitSynopsisAndSpoilers({
    shortIntro: "Paul Atreides unites with the Fremen while seeking revenge.",
    fullPlot: "Paul Atreides unites with Chani and the Fremen while seeking revenge against the conspirators who destroyed his family. Facing a choice between the love of his life and the fate of the known universe, he endeavors to prevent a terrible future only he can foresee."
  });
  assert.equal(hybrid.intro, "Paul Atreides unites with the Fremen while seeking revenge.");
  assert.equal(hybrid.hasExtendedSpoilers, true);
  assert.match(hybrid.spoilerPlot, /terrible future/);

  // Missing / bare placeholder overview
  const emptyEn = splitSynopsisAndSpoilers({ overview: "Alan Moore, Dave Gibbons" }, "en");
  assert.equal(emptyEn.hasOfficialIntro, false);
  assert.match(emptyEn.intro, /No official synopsis/i);

  const emptyAr = splitSynopsisAndSpoilers({ overview: "" }, "ar");
  assert.equal(emptyAr.hasOfficialIntro, false);
  assert.match(emptyAr.intro, /لا يتوفر ملخص رسمي/);

  const gen = buildFallbackGeneratedSummary({ title: "Watchmen", mediaType: "comic", year: "1986" }, { lang: "en" });
  assert.match(gen, /Watchmen/);
  assert.equal(cleanSynopsisText("<p>Hello&nbsp;&amp;&nbsp;World</p>"), "Hello & World");
});
