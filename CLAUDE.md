@AGENTS.md

# MOBA Coach Analysis Tool

An analysis tool for esports coaches. First game: League of Legends. The system must stay
game-agnostic so other MOBAs can be added later.

## Phases / modules

1. **Match history insights (coach view)** ← Phase 1, current
2. Alternative team-comp suggestions from players' real champion pools
3. 2D minimap replay + support ward heatmaps from pro match data (Riot Open Access / GRID)
4. Team voice-comms analysis from Discord recordings
5. Other MOBA games (game-agnostic core)

Do not build 2–5 yet; keep the architecture ready for them.

## Phase 1 scope

Coach enters 5 Riot IDs (GameName#TAG); dashboard shows per player:
- Last 20–50 matches: KDA, CS/min, vision score, win rate, role
- Real champion pool: ≥10 games and ≥50% WR in last 30 days (thresholds editable per team)
- Form: last 7 days vs previous 30 days, warning on a clear drop
- Early game (timeline): deaths before 15:00 and when they happen
- Weekly goals set by the coach and tracked per player
- UI in Turkish via i18n (English dictionary present, add more later)

## Stack

Next.js 16 (App Router, TS) + Tailwind 4 · Prisma 7 + SQLite (better-sqlite3 driver adapter) · Vitest.
Next 16 has breaking changes vs. older Next — read `node_modules/next/dist/docs/` before using an API.
`cacheComponents` is on: DB-reading route handlers call `await connection()`; pages are thin
server shells around client components wrapped in `<Suspense>`.

## Layout

```
prisma/schema.prisma          game-agnostic models + Lol* tables for LoL-only data
prisma.config.ts              Prisma 7 config (datasource url from DATABASE_URL)
src/core/                     game-agnostic: types, analytics (pure fns), config
src/core/analytics/           summary, pool, form, earlyGame, goals — unit tested
src/games/lol/riot/client.ts  THE ONLY place that calls the Riot API (queue + rate limits + 429)
src/games/lol/                routing config, DTO→DB mapping, ingest/sync
src/server/                   db client, repositories, sync job runner, dashboard builder
src/i18n/                     dictionaries (tr default, en) + t() helper
src/app/                      pages + /api route handlers
scripts/                      dev helpers (e.g. find sample Riot IDs via the API)
```

## Hard rules

- Data only from the official Riot API (account-v1, match-v5, timeline) + Riot's static Data Dragon
  CDN for champion icons. Never scrape op.gg or other sites.
- All Riot calls go through `src/games/lol/riot/client.ts`. Never fetch a match/timeline twice:
  check the DB first (`Match.externalId`, `Match.timelineFetched`).
- `RIOT_API_KEY` lives only in `.env` (git-ignored). Never hardcode, never log it. `.env.example`
  is the committed template. Check `git diff --cached` for secrets before every commit
  (`npm run check:secrets`).
- Stop and ask the user only if: API key missing/invalid (401/403 — dev keys expire every 24h),
  something needs payment, or a file/branch/repo must be deleted.

## Commands

`npm run dev` · `npm test` · `npm run build` · `npm run db:push` · `npm run sample-ids` · `npm run check:secrets`

## Decisions

- Players per team: 1–10 (5 starters + substitutes), each with a planned role.
- Schema is applied with `prisma db push` (no migrations yet); add migrations when moving to Postgres.
- league-v4 (challenger ladder) is used only by `scripts/sample-ids.ts` to find test Riot IDs.
- Champion names shown in Turkish via Data Dragon `tr_TR` data; icons from Data Dragon CDN.
- Dashboard polls `/api/teams/[id]/sync` every 2 s while a sync runs and refreshes numbers as data arrives.

- Prisma pinned to 7.10.1 (npm `latest` tag pointed at an 8.0 RC); SQLite via `@prisma/adapter-better-sqlite3`.
- npm 11 blocks install scripts: approved better-sqlite3, esbuild, prisma, @prisma/engines via `npm install-scripts approve`.
- Match stats stored for all 10 participants (not just our players) so Phase 2 can analyse opponents/comps.
- Timelines are not stored raw (≈1 MB each); champion-kill events (with x/y) are kept in generic `MatchEvent` rows — enough for early deaths now and minimap/heatmaps later.
- Raw match JSON is stored on `Match.rawJson` so new metrics can be derived later without refetching.
- Generic stats (K/D/A, CS, gold, damage, role, character) live in `PlayerMatchStats`; LoL-only fields (vision, wards, championId, positions) in `LolParticipantStats` (1:1).
- Roles normalised to TOP / JUNGLE / MID / BOT / SUPPORT (Riot's UTILITY → SUPPORT, BOTTOM → BOT).
- Counted queues: ranked solo (420) and ranked flex (440) only (`COUNTED_QUEUES` in `src/games/lol/routing.ts`); match ids are requested per queue so ARAM/Arena games are never fetched. Remakes (<5 min or early surrender) excluded.
- Default fetch size 30 matches/player; coach picks 20/30/50 when syncing. Sync is incremental (new IDs only).
- Sync runs as an in-process background job (`SyncJob` table + polling) because dev-key limits (20/1s, 100/2min) make a 5×50 first sync take ~10 min. Limits configurable via `RIOT_RATE_LIMITS`.
- "Previous 30 days" for form = days 7–37 ago (the 30 days before the last 7). Drop warning when last-7 has ≥3 games, baseline ≥5, and WR drops ≥15 pp, or KDA drops ≥25%, or CS/min drops ≥10%.
- Early game = deaths with timestamp < 15:00; buckets per minute; solo death = no assisting participants.
- Weekly goals: week starts Monday 00:00 (Europe/Istanbul assumed = UTC+3, no DST); metrics: games total, games on champion, wins total, avg CS/min (min), avg vision (min), avg deaths <15 (max).
- i18n is a tiny in-house dictionary + `t()` (no library) — locale fixed to `tr` for now, `en` dictionary kept in sync by a test.
- Pool thresholds stored per team (`Team.poolMinGames`, `poolMinWinRate`, `poolDays`), editable on the dashboard.
- Sample Riot IDs for testing are discovered through the API itself (TR1 challenger league → account-v1 by-puuid), never hardcoded from websites.
