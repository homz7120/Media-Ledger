# Media Ledger

**Your personal screenlog.** Track films, television series and anime in one responsive library, with episode progress, release calendars, search and local backups.

Media Ledger has grown from an anime dashboard into a cross-media tracker designed to be demo-ready, extensible and transparent about its data sources.

## Highlights

- One library for movies, live-action and animated television, and anime.
- Discovery and search using metadata from TMDB, TVmaze and Jikan.
- Episode release calendar grouped by day, with region selection and week navigation.
- Episode guides for TVmaze series and TMDB seasons; episode progress can also be adjusted manually.
- Watching, want-to-watch, completed and on-hold statuses, plus personal scores and notes.
- Private per-account library stored on the server, with JSON import and export backups.
- Responsive interface, accessible buttons and filters, loading and empty states.
- Server-side TMDB credential handling; the secret is not exposed in the browser bundle.
- Sample content fallback so the interface remains presentable when providers are offline.

## Stack

- React 18 + Vite
- Express 4 and Node.js 20+
- TVmaze public API for schedules and TV episode guides
- Jikan API (MyAnimeList community API) for anime search and rankings
- TMDB API for films and extended TV metadata (optional credential)
- Supabase for account and library storage when configured; local JSON server storage otherwise
- Per-account browser localStorage snapshots

## Quick start

Requirements: Node.js 20 or newer and npm.

    npm install
    cp .env.example .env
    npm run dev

Express serves the interface and API at http://localhost:3000, using Vite middleware in development. TVmaze and Jikan can be used without API credentials. TMDB-backed film discovery and TMDB episode endpoints require a credential.

### Library AI / personal list processor

The Library AI button can audit saved progress counters, prepare a Markdown progress table, calculate library summaries, and suggest what to continue watching. Without a Gemini key it still creates a deterministic local audit; this checks the saved fields but does not validate episode counts against live providers.

To enable generative responses, set these server-side environment variables in your deployment or local `.env` file:

```env
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-2.5-flash
```

Restart the server after changing them. The key is only read by Express and is never sent to the browser bundle. Do not commit a real key. When Gemini is configured, the assistant sends selected title metadata, format, tracking status, watched/known episode counters, user score, genres, and update date; **private notes are excluded**. Use a provider key and billing settings appropriate for your account. A Gemini API key is not the same thing as being signed in to the Google AI Studio website.

### Enable TMDB

1. Create a TMDB account and request an API credential from account settings.
2. Copy .env.example to .env.
3. Set either TMDB_API_KEY (v3 API key) or TMDB_ACCESS_TOKEN (v4 read access token).
4. Restart npm run dev.

Never put the real credential in src/, commit it, or expose it through a VITE_ variable. The Express adapter adds it server-side.

### Production build

    npm run build
    npm start

Set NODE_ENV=production to serve the built dist folder and API from the same origin. PORT overrides the server port (default 3000).

## API routes

| Route | Description |
| --- | --- |
| GET /api/health | Provider and server status |
| GET /api/discover?type=all\|movie\|tv\|anime | Cross-provider discovery |
| GET /api/search?q=...&type=all\|movie\|tv\|anime | Search supported providers |
| GET /api/schedule?date=YYYY-MM-DD&country=US&days=7 | Episode schedule; up to 14 days |
| GET /api/details/:provider/:id | Normalized title details |
| GET /api/episodes/tvmaze/:id | TVmaze episode list |
| GET /api/episodes/tmdb/:id?season=1 | TMDB season episode list |
| POST /api/assistant | Library audit; uses Gemini if configured and otherwise generates a local report |

Media items retain a provider and source ID so metadata adapters can be updated without rewriting the UI.

## Data and privacy

- Email/password login is required. The watchlist, progress and private notes are saved per account on the server. Use Settings & data → Export backup regularly.
- Configure `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to use Supabase (`anime_accounts` and `anime_ledgers`). Otherwise, accounts and libraries are stored under the server's `data/` directory, which needs persistent storage.
- When Supabase is configured, account lookup and library operations fail with HTTP 503 if the service is unavailable. They never switch to a separate local account or ledger. Local files from older fallback behavior are left untouched; back them up before reconciling them with cloud data.
- Loading a library must succeed before editing is enabled. Failed saves keep the current edits on screen and offer Retry save; leave the page open until saving succeeds. Writes from one page are serialized to preserve edit order. Concurrent edits from separate devices still use last-write-wins.
- Browser backup snapshots are separated by account. The previous shared browser cache is not automatically uploaded to an account.
- JSON import merges entries by media ID. Matching titles from different providers may remain separate because they have different provider IDs.
- The application requests third-party metadata. Availability, rate limits, regional data and uptime are outside this project's control.

## Exhibit checklist

- [ ] Run npm install and npm run dev; check provider health.
- [ ] Test Movies, TV Shows and Anime filters.
- [ ] Search for a title in each format.
- [ ] Add a title, change its status, score and episode progress.
- [ ] Open a TV series episode guide and mark a watched episode.
- [ ] Switch release-calendar date and region.
- [ ] Export then import a JSON backup.
- [ ] Configure TMDB before presenting the live film catalogue.
- [ ] Test the final demo using the exact screen and network planned for the exhibit.

## Attribution

Media Ledger is an independent community project and is not affiliated with TMDB, TVmaze or MyAnimeList.

- TMDB API: https://developer.themoviedb.org/docs
- TVmaze API: https://www.tvmaze.com/api
- Jikan API: https://docs.api.jikan.moe/

This product uses the TMDB API but is not endorsed or certified by TMDB. Follow each provider's current attribution, branding and API terms before public deployment.

## Known boundaries

- Local server storage needs a persistent disk. Configure Supabase for hosted account and library storage.
- The release calendar tracks episode air dates, not streaming-platform availability.
- TMDB is optional to keep initial setup approachable; configure it for live movie discovery.
- Providers may rate-limit or temporarily fail. A missing result does not prove a title does not exist.

## Verification

```sh
npm test
for file in server/*.js; do node --check "$file" || exit; done
npm run build
```

The regression suite covers cloud outages, account storage isolation, load-before-save behavior, save retries and ordering, and episode progress across seasons. Episode guides use cumulative normal-episode numbers; specials are excluded from the progress counter.

## Manga, comics, releases, and news

The **Manga & comics** reading room supports Arabic/English editions, title search, and publication-status filters (ongoing, finished, hiatus, cancelled, unknown). Publication status is separate from your personal tracking status. MangaDex supplies the catalog; English queries fall back to Jikan when needed. Comics metadata comes from Open Library, which does not provide reliable serial publication status or chapter totals, so these remain unknown.

**Releases & my schedule** shows dated MangaDex chapter publications and public RSS site updates from 3asq and Batcave. These are already published releases, not predictions. Set a personal next-reading date in a saved title's details. These dates are labeled as your own plan, not official publisher dates.

**News** combines Deadline, Anime News Network, and The Beat with filters for all media, movies and series together, anime and manga together, movies, series, manga, anime, and comics. Manga comeback coverage is identified from article headlines and linked to the original report; it is not a guarantee of a release date. “My library titles only” matches saved title names, so alternate-language names may miss some articles. Article language remains the original source language. Feeds cache for 10 minutes; reading requests cache for one minute. Each news source can fail independently, with visible availability feedback.

The reader directory includes Weeb Central, Comix's supplied domain-update page, 3asq, Batcave, MANGA Plus, and WEBTOON. 3asq and Batcave use public feeds; the other reader sites are external links, not undocumented API integrations. The app does not host chapters or require credentials for those readers.

| Endpoint | Parameters |
| --- | --- |
| `GET /api/reading` | `type=manga\|comic`, `language=ar\|en`, `status=all\|ongoing\|finished\|hiatus\|cancelled\|unknown`, `q` |
| `GET /api/reading/releases` | `language=ar\|en`, `source=mangadex\|3asq\|batcave` |
| `GET /api/news` | `type=all\|screen\|anime-manga\|movie\|tv\|anime\|manga\|comic`, `comeback=true\|false` |

If your deployment requires an outbound proxy, configure Node's HTTP client to honor that proxy. On Node 24+ environments supporting it, `NODE_USE_ENV_PROXY=1` honors inherited proxy variables; ordinary deployments do not need this flag.
