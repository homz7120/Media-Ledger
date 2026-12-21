# AGENTS.md — Media Ledger

Guide for AI coding assistants (ChatGPT / Codex / Antigravity) collaborating on `homz7120/Media-Ledger`.

## Stack
- **Frontend:** React 18, Vite 6, plain CSS (`src/styles.css`), `lucide-react`
- **Backend:** Node.js 22 (ESM), Express 4 (`server/index.js`)
- **Storage:** Per-account cloud ledger (`server/cloudAuth.js`) — Supabase (`anime_accounts` & `anime_ledgers` with `media_u_` prefix) with local JSON fallback under `data/` (gitignored)

## Key Files
- `server/index.js` — Express server, multi-provider search/discover (IMDb, TMDB, TVmaze, AniList, Jikan, Kitsu, MangaDex, Comics), `/api/recommendations`, `/api/premieres`, `/api/ai-chat` (Gemini 2.5 Flash + `AQ.` key support), `/api/ledger`, `/api/stremio/*`, `/api/import/anilist`, `/api/import/filter`
- `server/cloudAuth.js` — Email + password (`scrypt`) auth with 1-year HMAC-SHA256 HttpOnly cookie (`media_ledger_session`)
- `server/stremio.js` — Stremio watched bitfield + `timeOffset`/`video_id` decoder, HTML entity decoding, deduplication, addon-notice filtering
- `server/contentFilter.js` — Independent batched adult/Hentai filter (local classifier + 20-title AniList GraphQL batches + Kuroiru + Jikan)
- `src/App.jsx` — Main shell, mandatory `PublicAuthGate`, topbar, Home, Discover, Library, Analytics, YouTube, Schedule
- `src/tasteProfile.js` — Unified taste profile & ranking engine driving Recommendations, Worth Your Watchlist, Search, and AI Supervisor
- `src/PlatformImportModal.jsx` — Import from AniList (Anime/Manga), Stremio, Netflix CSV, IMDb, Letterboxd, MAL XML, Tachiyomi/Mihon JSON
- `src/YouTubeView.jsx` — Dedicated YouTube watch-history analyzer tab
- `src/AnalyticsView.jsx` — Real multi-format watch/read analytics & monthly activity
- `src/SettingsModal.jsx` — Tabbed settings (accent colors, card density, watch-time calibration, Not Interested reset, backups)

## Verification Commands
Always run before pushing:
```bash
node --check server/index.js server/cloudAuth.js server/stremio.js server/contentFilter.js
node --test src/appLogic.test.js src/schedulePlanner.test.js
npm run build
```

## Rules
1. Never commit secrets, `.env`, or `data/` files.
2. Keep `PublicAuthGate` and `401` checks on `/api/ledger` so user libraries never mix.
3. Keep the independent adult/Hentai filter on all platform imports (`/api/stremio/library`, `/api/import/anilist`, `/api/import/filter`).
4. Preserve both Arabic (RTL) and English (LTR) support.
5. Work on a feature branch and open a Pull Request to `main`.
