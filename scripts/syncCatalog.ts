import "dotenv/config";
import { readAutoCatalog, runMediaSync } from "../server/syncEngine.ts";

const args = process.argv.slice(2);
const statusOnly = args.includes("--status") || args.includes("--dry-run");
const skipDiscover = args.includes("--skip-discover");
const batchArg = args.find((a) => a.startsWith("--batch="));
const maxRefreshItems = Math.min(
  60,
  Math.max(2, Number(batchArg ? batchArg.slice("--batch=".length) : process.env.SYNC_BATCH_SIZE || 20) || 20)
);

const TMDB_API_KEY = process.env.TMDB_API_KEY?.trim() || "";
const TMDB_ACCESS_TOKEN = process.env.TMDB_ACCESS_TOKEN?.trim() || "";
const hasTMDB = Boolean(TMDB_API_KEY || TMDB_ACCESS_TOKEN);
const OMDB_API_KEY = process.env.OMDB_API_KEY?.trim() || "";
const COMICVINE_API_KEY = process.env.COMICVINE_API_KEY?.trim() || "";

async function tmdbRequest(
  pathname: string,
  query: Record<string, string | number | boolean | undefined> = {}
): Promise<Record<string, unknown>> {
  const url = new URL(`https://api.themoviedb.org/3${pathname}`);
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }
  const headers: Record<string, string> = { Accept: "application/json" };
  if (TMDB_ACCESS_TOKEN) headers.Authorization = `Bearer ${TMDB_ACCESS_TOKEN}`;
  else url.searchParams.set("api_key", TMDB_API_KEY);
  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw new Error(`TMDB HTTP ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}

async function main(): Promise<void> {
  if (statusOnly) {
    const catalog = await readAutoCatalog();
    console.log(
      JSON.stringify(
        {
          mode: "status",
          lastSyncAt: catalog.lastSyncAt,
          catalogCount: catalog.items.length,
          lastSyncStats: catalog.lastSyncStats,
          providers: {
            jikan: true,
            tmdb: hasTMDB,
            omdb: Boolean(OMDB_API_KEY),
            comicvine: Boolean(COMICVINE_API_KEY)
          }
        },
        null,
        2
      )
    );
    return;
  }

  console.log(
    `[Media Ledger Sync] Starting (batch=${maxRefreshItems}, discover=${!skipDiscover}, tmdb=${hasTMDB}, omdb=${Boolean(OMDB_API_KEY)}, comicvine=${Boolean(COMICVINE_API_KEY)})...`
  );
  const result = await runMediaSync({
    includeNewReleases: !skipDiscover,
    maxRefreshItems,
    tmdbRequest: hasTMDB ? tmdbRequest : null,
    hasTMDB,
    omdbApiKey: OMDB_API_KEY,
    comicVineApiKey: COMICVINE_API_KEY
  });
  console.log(
    JSON.stringify(
      {
        ok: result.ok,
        syncedAt: result.syncedAt,
        stats: result.stats
      },
      null,
      2
    )
  );
}

main().catch((err: unknown) => {
  console.error("[Media Ledger Sync] Fatal error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
