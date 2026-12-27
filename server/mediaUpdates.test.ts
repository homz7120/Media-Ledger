import test from "node:test";
import assert from "node:assert/strict";
import {
  NEWS_SOURCES,
  parseNews,
  selectNews,
  publicationStatus,
  normalizeManga,
  getReadingCatalog,
  getChapterReleases,
  type NewsItem,
  type NewsSource
} from "./mediaUpdates.ts";

const ann = NEWS_SOURCES.find((x) => x.id === "ann") as NewsSource;
const rss = (items: string) => `<?xml version="1.0"?><rss><channel>${items}</channel></rss>`;
const article = (title: string, url: string, date = "2026-12-20T12:00:00Z") =>
  `<item><title><![CDATA[${title}]]></title><link>${url}</link><pubDate>${date}</pubDate><description><![CDATA[<p>Source <b>report</b></p>]]></description></item>`;

test("news identifies manga return coverage, keeps sources and strips markup", () => {
  const items = parseNews(rss(article("Manga resumes after hiatus", "https://example.com/manga") + article("Anime episode preview", "https://example.com/anime")), ann);
  assert.equal(items[0].comeback, true);
  assert.deepEqual(items[0].types, ["manga"]);
  assert.equal(items[0].source, "Anime News Network");
  assert.equal(items[0].summary, "Source report");
  assert.equal(items[1].comeback, false);
  assert.deepEqual(selectNews(items, "manga", true), [items[0]]);
  assert.deepEqual(selectNews(items, "anime"), [items[1]]);
});

test("combined screen news excludes reading and anime, deduplicates and sorts", () => {
  const make = (url: string, types: string[], publishedAt: string): NewsItem => ({
    id: url,
    title: "",
    url,
    types,
    publishedAt,
    source: "",
    comeback: false,
    image: "",
    summary: ""
  });
  const movie = make("https://example.com/movie", ["movie"], "2026-12-21");
  const tv = make("https://example.com/tv", ["tv"], "2026-12-20");
  const manga = make("https://example.com/manga", ["manga"], "2026-12-22");
  assert.deepEqual(selectNews([tv, manga, movie, movie], "screen"), [movie, tv]);
  assert.equal(selectNews([tv, manga, movie], "all").length, 3);
});

test("feed parsing rejects unsafe links, invalid dates, entity declarations and HTML errors", () => {
  assert.equal(parseNews(rss(article("unsafe", "javascript:alert(1)") + article("undated", "https://example.com", "invalid")), ann).length, 0);
  assert.throws(() => parseNews("<html>Error</html>", ann));
  assert.throws(() => parseNews('<?xml version="1.0"?><!DOCTYPE foo><rss/>', ann));
});

test("publication status is separate from personal tracking, unknown remains unknown", () => {
  for (const [raw, expected] of [["On Hiatus", "hiatus"], ["completed", "finished"], ["RELEASING", "ongoing"], ["cancelled", "cancelled"], [null, "unknown"]] as const) {
    assert.equal(publicationStatus(raw), expected);
  }
  const item = normalizeManga({ id: "123", attributes: { title: { en: "Title", ar: "عنوان" }, status: "ongoing", lastChapter: "100", availableTranslatedLanguages: ["ar"] } }, "ar");
  assert.equal(item.title, "عنوان");
  assert.equal(item.episodes, null); // A current latest chapter is not a final total.
  assert.equal(item.status, "ongoing");
});

test("Arabic manga queries request Arabic translations and retain hiatus status", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request) => {
    const query = new URL(String(url)).searchParams;
    assert.equal(query.get("availableTranslatedLanguage[]"), "ar");
    assert.equal(query.get("status[]"), "hiatus");
    return Response.json({ data: [{ id: "one", attributes: { title: { en: "One" }, status: "hiatus" } }] });
  });
  const data = await getReadingCatalog({ language: "ar", status: "hiatus" });
  assert.equal(data.items[0].status, "hiatus");
});

test("Arabic source failures do not silently replace results with English manga", async (t) => {
  let requests = 0;
  t.mock.method(globalThis, "fetch", async () => { requests++; return new Response(null, { status: 503 }); });
  await assert.rejects(getReadingCatalog({ language: "ar" }));
  assert.equal(requests, 1);
});

test("comics edition counts are not treated as chapter counts or finished status", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ docs: [{ key: "/works/1", title: "Comic", edition_count: 40 }] }));
  const data = await getReadingCatalog({ type: "comic" });
  assert.equal(data.items[0].episodes, null);
  assert.equal(data.items[0].status, "unknown");
});

test("chapter stream excludes future uploads and retains published timestamps", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({
    data: [
      { id: "published", attributes: { publishAt: "2000-01-01T00:00:00Z", chapter: "3", translatedLanguage: "ar" }, relationships: [{ type: "manga", attributes: { title: { en: "Title" } } }] },
      { id: "future", attributes: { publishAt: "2999-01-01T00:00:00Z" } }
    ]
  }));
  const items = await getChapterReleases("ar");
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Title");
  assert.equal(items[0].chapter, "3");
});

test("anime and manga combined feed excludes screen news", () => {
  const make = (url: string, types: string[], publishedAt: string): NewsItem => ({
    id: url,
    title: "",
    url,
    types,
    publishedAt,
    source: "",
    comeback: false,
    image: "",
    summary: ""
  });
  const items = [
    make("https://example.com/a", ["anime"], "2026-12-20"),
    make("https://example.com/m", ["manga"], "2026-12-21"),
    make("https://example.com/t", ["tv"], "2026-12-22")
  ];
  assert.equal(selectNews(items, "anime-manga").length, 2);
});
