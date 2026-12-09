@AGENTS.md

# MOBA Coach Analysis Tool

An analysis tool for esports coaches. First game: League of Legends. The system must stay
game-agnostic so other MOBAs (incl. mobile: MLBB, Honor of Kings, Wild Rift) can be added later.
Problem: coaches spend too much time on analysis, miss things, and can't continuously track
their players and opponents.

## Phases / modules

1. **Match history insights (coach view)** — Phase 1, done. We interpret match history
   (op.gg-style, from a coach's view); we do not deeply analyze individual soloQ games.
2. **Comp Lab** — Phase 2, done: analyze a planned comp and suggest 2–3 alternatives built only
   from players' real champion pools, plus a draft board. Never decide for the coach: always
   show several options with pros/cons and a transparent score breakdown.
3. **Pro match reference** — Riot Games Open Access powered by GRID (`GRID_API_KEY`, not used
   until Phase 3): per-lane pro patterns (jungle paths, first gank timing, matchups), 2D minimap
   replay of pro games, support vision module (ward heatmaps by side/time/objective, vision
   control before dragon/baron). Teamfight positioning only after checking data granularity.
   First event available: Worlds 2026; live data is delayed 5 min (we only use post-match data).
   Check GRID commercial-use terms before monetizing.
4. **Comms analysis** — players upload VODs + per-speaker Discord recordings (e.g. Craig bot).
   Whisper transcription with a LoL glossary (TR–EN mixed slang, champion names), calls aligned
   to match events (Riot timeline, or in-game clock / announcer audio). Report: talk share, real
   shotcaller, silent players, conflicting calls + time to decision, calls before objectives,
   info vs. noise in fights, call → outcome, tilt after lost fights. Positioning: "the only tool
   that analyzes your team's communication".
5. **Other MOBAs** — mobile games have no public APIs: stats from end-of-game scoreboard
   screenshots (vision-model extraction), Liquipedia/PandaScore for pick/ban data.

Build one phase at a time; keep the architecture ready for the later ones.

## Riot API coverage (what we can and can't get)

- Useful: account-v1, match-v5 (+ timeline), league-v4, champion-mastery-v4, summoner-v4,
  clash-v1, tournament-v5 (needs approval; scrims with tournament codes would give us scrim
  data), lol-rso-match-v1 (player opt-in, production key).
- Do NOT use spectator-v5 (live games): live in-game assistance conflicts with Riot policy.
- Not available: ward positions (only placement time), high-frequency positions (timeline is
  per minute), pro matches (→ GRID), VODs/voice (→ user uploads), other teams' scrims.

## Languages

Turkish first; English dictionary exists. Planned: German, French, Italian, Spanish. All UI
strings in dictionaries, no hardcoded text. Champion/item names from localized Data Dragon.
Phase 4 needs a LoL slang glossary per language.

## Product rules (policy & privacy)

- Riot policy: no info unavailable in the client that gives a competitive edge; no live in-game
  help; highlight decisions and offer options, never dictate; showing player data publicly
  requires player opt-in via RSO (production key).
- KVKK/GDPR (Phase 4 voice data): explicit written consent from every player, clear storage
  location and deletion period, parental consent under 18, consent flow built into the product.

## Business notes

- Customers: pro/academy teams, university teams, amateur leagues, tournament organizers,
  broadcasters. Turkey first, then EU, MENA, SEA.
- Competitors: iTero, WeDraft, ProComps, LoLDraftAI (drafting); Cloud9 tool, Beevolve
  (VOD/scrims); Moonton building AI coaching for MLBB. Our edge: real-pool-based suggestions,
  comms analysis, support/vision focus.
- Open questions: GRID commercial license timing; GRID position/ward granularity; do teams use
  tournament codes for scrims; first paying customer profile (pro, academy or amateur).

## Before deploying (known gaps from Phase 1 review)

- ~~No authentication~~ — RESOLVED in Part A: email+password auth (Better Auth), organizations with
  owner/coach/analyst/player roles, every API route guarded (401/403), route sweep test in Part F.
- ~~Sync runs in-process~~ — PARTLY RESOLVED in Part E: `npm run worker` runs the scheduler as its own process.
  Still open: serverless hosts (Vercel) cannot run it; host the worker as a long-lived process.
- PARTLY RESOLVED (launch Part 3): the app runs on Postgres when `DATABASE_URL` is a postgres URL; the schemas are kept in sync and the migrations exist. OPEN: not yet run against a live Postgres (`DATABASE_URL_POSTGRES_TEST` not set).
- ~~Weekly goals assume UTC+3~~ — RESOLVED in Part E: per-team time zone (`Team.timezone`).
- ~~Champion attribute edits are global~~ — RESOLVED in Part A: per-org overrides (`OrgChampionOverride`); the global seed is unchanged.

## Core principle: continuous soloQ monitoring of our own players (owner's requirement)

- The player side of the product is ONE thing: automatically keep checking our team's players'
  soloQ games and analyze what they are doing. Nothing else on the player side.
- Riot IDs are entered ONCE when a player is added to the team. After that the coach never types
  them again: players are tracked by PUUID (stable across Riot ID renames; refresh the display
  name via account-v1 by-puuid during syncs).
- Syncing is automatic and scheduled (worker), not a button the coach has to press. A manual
  "sync now" may exist as an extra, never as the main flow.
- The dashboard opens on "what's new since last visit": new games, form changes, new champions
  being practiced, goal progress, early-death spikes.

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
src/core/comp/                analyze (archetypes, flags), comfort, alternatives, draft — pure, unit tested
src/games/lol/riot/client.ts  THE ONLY place that calls the Riot API (queue + rate limits + 429)
src/games/lol/                routing config, DTO→DB mapping, ingest/sync, ddragon meta, championSeed
src/server/                   db client, repositories, sync job runner, dashboard builder,
                              champions (seed/reconcile/edit), pools, explain (optional Claude)
src/components/comp/          Comp Lab, draft board, saved list, champion admin + shared UI
src/i18n/                     dictionaries (tr default, en) + t() helper
src/app/                      pages + /api route handlers
scripts/                      dev helpers (e.g. find sample Riot IDs via the API)
```

## Hard rules

- Data only from the official Riot API (account-v1, match-v5, timeline) + Riot's static Data Dragon
  CDN for champion icons. Never scrape op.gg or other sites.
- All Riot calls go through `src/games/lol/riot/client.ts`. Never fetch a match/timeline twice:
  check the DB first (`Match.externalId`, `Match.timelineFetched`).
- `RIOT_API_KEY`, `GRID_API_KEY` and `ANTHROPIC_API_KEY` live only in `.env` (git-ignored). Never hardcode, never log it. `.env.example`
  is the committed template. Check `git diff --cached` for secrets before every commit
  (`npm run check:secrets`).
- Stop and ask the user only if: API key missing/invalid (401/403 — dev keys expire every 24h),
  something needs payment, or a file/branch/repo must be deleted.

## Commands

`npm run dev` · `npm run worker` · `npm test` · `npm run typecheck` · `npm run lint` · `npm run build` · `npm run db:push` · `npm run demo:seed` · `npm run demo:user` · `node scripts/screenshots.mjs` · `npm run sample-ids` · `npm run check:secrets`

## Decisions

- Players per team: 1–10 (5 starters + substitutes), each with a planned role.
- Schema is applied with `prisma db push` (no migrations yet); add migrations when moving to Postgres.
- league-v4 (challenger ladder) is used only by `scripts/sample-ids.ts` to find test Riot IDs.
- Champion names shown in Turkish via Data Dragon `tr_TR` data; icons from Data Dragon CDN.
- Dashboard polls `/api/teams/[id]/sync` every 2 s while a sync runs and refreshes numbers as data arrives.

- Prisma pinned to 7.10.1 (npm `latest` tag pointed at an 8.0 RC); SQLite via `@prisma/adapter-better-sqlite3`.
- npm 11 blocks install scripts: approved better-sqlite3, esbuild, prisma, @prisma/engines via `npm install-scripts approve`.
- Match stats stored for all 10 participants (not just our players) so Phase 2 can analyse opponents/comps.
- Timelines are not stored raw (≈1 MB each); `MatchEvent` keeps CHAMPION_KILL, ELITE_MONSTER_KILL, BUILDING_KILL (with x/y) and WARD_PLACED/WARD_KILL (actor + wardType, no position exists; older stored matches are not refetched) plus one FRAME row per participant per minute (position, gold, xp, level, cs) — enough for early deaths now and minimap/heatmaps later.
- Raw match JSON is stored on `Match.rawJson` so new metrics can be derived later without refetching.
- Generic stats (K/D/A, CS, gold, damage, role, character) live in `PlayerMatchStats`; LoL-only fields (vision, wards, championId, positions) in `LolParticipantStats` (1:1).
- Roles normalised to TOP / JUNGLE / MID / BOT / SUPPORT (Riot's UTILITY → SUPPORT, BOTTOM → BOT).
- Counted queues: ranked solo (420) and ranked flex (440) only (`COUNTED_QUEUES` in `src/games/lol/routing.ts`); match ids are requested per queue so ARAM/Arena games are never fetched. Remakes (<5 min or early surrender) excluded.
- Default fetch size 30 matches/player; coach picks 20/30/50 when syncing. Sync is incremental (new IDs only).
- Sync runs as an in-process background job (`SyncJob` table + polling) because dev-key limits (20/1s, 100/2min) make a 5×50 first sync take ~10 min. Limits configurable via `RIOT_RATE_LIMITS`.
- "Previous 30 days" for form = days 7–37 ago (the 30 days before the last 7). Drop warning when last-7 has ≥3 games, baseline ≥5, and WR drops ≥15 pp, or KDA drops ≥25%, or CS/min drops ≥10%.
- Early game = deaths with timestamp < 15:00; buckets per minute; solo death = no assisting participants.
- Weekly goals: week starts Monday 00:00 in the team's time zone (`Team.timezone`, IANA name, default Europe/Istanbul; DST-aware via `src/core/time.ts`); metrics: games total, games on champion, wins total, avg CS/min (min), avg vision (min), avg deaths <15 (max).
- i18n is a tiny in-house dictionary + `t()` (no library) — locale fixed to `tr` for now, `en` dictionary kept in sync by a test.
- Pool thresholds stored per team (`Team.poolMinGames`, `poolMinWinRate`, `poolDays`), editable on the dashboard.
- Sample Riot IDs for testing are discovered through the API itself (TR1 challenger league → account-v1 by-puuid), never hardcoded from websites.
- Phase 2 champion attributes live in `CharacterAttributes` (game-agnostic, one row per character): seeded from `src/games/lol/championSeed.ts` with `source: "seed"` and `patch` = Data Dragon version at seed time (16.23.1); coach edits set `source: "coach"` and keep the seed in `seedJson` for "reset". Data Dragon champions missing from the seed (Locke, Zaahen at 16.23.1) are added with empty attributes, `source: "new"`, `needsReview`; reconciled at most every 6 h.
- Unreviewed/empty champions are never suggested as alternatives or draft options (they still show in analysis with an UNREVIEWED flag).
- Comfort labels (per player, per champion, team thresholds): main = ≥2× minGames in poolDays and WR ≥ min; comfortable = meets pool thresholds; playable = ≥3 games in 90 days or ≥ ceil(minGames/2) in poolDays; otherwise not in pool. Comfort points 100/80/50/15.
- Archetype scores are weighted sums of the 0–3 attributes normalised per comp (formulas in `src/core/comp/analyze.ts`); secondary archetype shown when ≥85% of primary; confidence from the gap (high ≥0.08, medium ≥0.03). Counter relations (`GOOD_AGAINST`) are a simple heuristic matrix, used only when an enemy comp/archetype is given.
- Alternative score (shown with every part): archetype 25%, damage balance 15%, red flags 25%, comfort 35%; with a goal: 20/10/20/25 + goal 25%. Alternatives use at most 2 swaps, ≤8 candidates per role, never duplicate a champion or use enemy picks/bans; locked roles never change. Any comfort change is listed under improvements/regressions.
- Draft next-pick score = 50% comfort + 30% archetype fit + 20% damage balance; top 3 per open role, never a single answer.
- Comp analysis, alternatives and draft options run client-side from `/api/teams/[id]/pools` (pure functions, instant feedback); only saving and Claude explanations hit the server.
- Saved comps/drafts: `SavedComp` (kind comp|draft, name, notes, tags CSV, stateJson), cascade-deleted with the team; open via `?saved=<id>`.
- Exports: PNG drawn on a canvas with icons through the same-origin `/api/icon/[key]` proxy (Data Dragon icons would taint the canvas); PDF = browser print with print CSS.
- Claude explanations (optional, `ANTHROPIC_API_KEY`): `claude-haiku-5-5` via the Anthropic SDK, JSON-schema output, limited to 30 per user per UTC day (`DailyUsage`); sends champion keys, roles, archetypes and score changes only (no player names); any error or refusal falls back to templated text.
- Demo fixture players have multi-champion pools over 40 days, a 2-champion support pool (thin pool edge case) and Gragas played TOP and JUNGLE (flex).
- Comp Lab flags a planned role the player rarely plays (<1/3 of their last-90-day games, ≥5 games) with their actual main role; found on the first real TR1 sync where soloQ players play several roles. Real sync check (2026-12-09, 5×20 TR1 challenger): 96 matches, 93 timelines (3 remakes skipped), WARD_PLACED/WARD_KILL stored with wardType.

## Phase 2.5 — status and decisions

- **Part A (auth & ownership): done.** Email+password via Better Auth (`src/server/auth/config.ts`,
  bcryptjs cost 12), sign-up/login/logout/change password, no email sending. Organizations own teams;
  roles owner > coach > analyst > player (`src/core/auth/roles.ts`). Owners add members (temporary
  password) and reset passwords. Guards: `guardOrg` / `guardTeam` return 401 (no session), 403
  (wrong org or role too low), 404 (no team). Champion attributes = global seed + per-org
  overrides (`OrgChampionOverride`). "What's new" baseline is per user per team (`UserTeamView`).
  Login is rate-limited by Better Auth (10 per 10 min, database storage). Claude explanations are
  capped per user per day. One running sync per team (enforced in `startSync`).
  Decision: the first organization a user creates claims all existing teams that have no
  organization yet (one-time backfill for the single-tenant data we already have).
  Deprecated `Team.lastVisitAt`/`seenAt` columns were removed from the schema in Phase 2.7 Part 0.
- **Discord: postponed.** Login provider and alert channel are not built. The auth config keeps
  `socialProviders` as an empty object and notifications go through a channel abstraction
  (Part C), so Discord can be added later as another login provider and notification channel
  without a data migration.
- **Part B (multiple accounts per player): done.** `PlayerAccount` (puuid, platform, isMain) belongs to a
  `Player`; `Player.externalId/displayName/platform` still mirror the main account. Stats stay linked
  to the player and keep the account PUUID, so analytics aggregate across accounts automatically and
  `?account=<puuid>` filters one account. Alts are added by Riot ID (`POST .../players/[playerId]/accounts`,
  409 if the account already belongs to someone); the main account cannot be removed. Syncs walk every
  account on its own platform; match fetches use the platform from the match id prefix.
  Off-role rule: a game is off-role when its role is known and differs from the planned role; default
  scope `main` leaves those out of summary, form, early game, goals and alerts; the champion pool
  always uses all games. Main accounts are backfilled on team create, sync and dashboard load.
- **Part C (notifications & weekly report): done.** Channels are a registry (`src/server/notify/channels.ts`);
  only `in_app` exists, so Discord/email become one more channel. Alerts (`FORM_DROP`, `GOAL_ACHIEVED`,
  `NEW_CHAMPION`, `EARLY_SPIKE` after each sync via the what's-new diff since the sync started; `INACTIVE`
  checked every 30 min, once per player per local day) go to org members with view rights. Each kind can be
  switched off per team (`NotificationPref`, default on); inactivity threshold per team (`Team.inactiveDays`,
  default 3). Notifications store a message key + vars and are translated when shown. Weekly report: stored
  once per team and week (`WeeklyReport`), built on Monday 10:00 team time for the week before (scheduler tick,
  team's time zone). Optional Claude summary with
  `claude-haiku-5-5` (anonymised: "Oyuncu 1…", numbers only), template text otherwise. Teams younger than the
  reported week get no report.
- **Part D (player view & share links): done.** Read-only public views of a player (main-role games, no PUUIDs),
  saved comps and weekly reports via `ShareLink` (kind PLAYER|SAVED_COMP|REPORT). Tokens are 256-bit random,
  only the sha256 hash is stored, links are revocable, `/share/[token]` is noindex and the API is `no-store`.
  Player links need a coach-confirmed consent checkbox. **Open decision:** this is NOT the Riot RSO player opt-in
  that CLAUDE.md requires for public display of player data, so public player links must stay off until RSO is in place.
- **Part E (deploy readiness): partly done, Postgres deferred.** Done: per-team time zone (`Team.timezone`, set in the
  dashboard settings or `PATCH /api/teams/[id]`; goals, reports, alerts and Monday 10:00 timing use it); standalone
  worker `npm run worker` (`EMBEDDED_SCHEDULER=off` on the web process to avoid double sync); privacy and terms pages
  (drafts with `[bracketed]` fields for the operator to complete and a lawyer to review); `docs/deploy.md` with every
  env var. **Not done:** Postgres (no Postgres server was available to test migrations; schema still SQLite, `db push`);
  dropping `Team.lastVisitAt`/`seenAt` (now removed from the schema in Part 0). Nothing deployed.
- **Part F (tests, docs, cleanup): done.** Route sweep (`tests/routes-auth.test.ts`) calls every API handler: anonymous
  requests get 401 on every guarded route, a signed-in player gets 403 on team routes. Three record routes (`goals/[goalId]`,
  `saved/[savedId]`) looked up the record before the session check, so anonymous callers could tell existing ids (404 vs 401);
  the session is now checked first. Password policy and the login rate limit live in `src/server/auth/policy.ts` (bcrypt cost 12,
  10 logins per 10 min) with tests; `members.ts` uses the same hashing. README rewritten for Phase 2.5; privacy and terms
  screenshots added. Signed-in screenshots were not refreshed (a headless browser cannot log in); the older ones are from earlier phases.
- **Phase 2.5 status:** A, B, C, D, F done; E done except Postgres (open, needs a Postgres server to test). Discord still postponed.

## Phase 2.7 — status and decisions

- **Part 0 (leftovers): done, with two open items.** Done: `PUBLIC_PLAYER_LINKS` flag (default off; read by `analysisConfig.features`,
  `parseFlag` in `src/core/config.ts`): while off, PLAYER links cannot be created, `GET /api/share/[token]` answers 403
  `PLAYER_LINKS_DISABLED` without counting a view, and the share page shows a disabled message. Comp and report links are unaffected.
  Turn the flag on (`PUBLIC_PLAYER_LINKS=true`) **only after Riot RSO player opt-in exists**. Team `lastVisitAt`/`seenAt` removed
  from the schema (the baseline is `UserTeamView`). `prisma/postgres/` holds a Postgres copy of the schema, its init migration
  and a config (`--config prisma/postgres/prisma.config.ts`); docs/deploy.md has the test steps. Signed-in screenshots are refreshed
  by `scripts/screenshots.mjs` with the dev-only demo user (`npm run demo:user`).
  Open: (1) the dev database still has the two old columns: `prisma db push` needs an explicit go-ahead to drop them;
  (2) Docker is not available here, so the Postgres migrations are generated and validated but not applied to a server, and the
  app still runs on SQLite (runtime adapter switch not done).
- **Part 1 (requirements model): done.** `src/core/comp/brief.ts`: `CompBrief` (archetypes, power curve, weighted traits,
  must-include with optional role, must-avoid, bans, enemy, comfort policy strict|playable, scope main|all), `validateBrief`
  (every problem reported with a code, champion names resolved case-insensitively, unreviewed champions rejected), stored briefs
  re-validated on load, and three presets (`BRIEF_PRESETS`). Named templates per team come with Part 4 (storage in SavedComp kind brief).
- **Part 2 (builder engine): done.** `src/core/comp/builder.ts`: `buildComps` searches every 5-role comp from
  ≤8 candidates per role (must-includes always kept, comfort from `roleCandidates`), DFS with exact must-include pruning
  (tests: pruned = brute force), checklist (met/partly/missed) per brief item, score parts fit/comfort/flags/balance with weights in
  `BUILDER_CONFIG`, up to 3 diverse results (≥2 different roles, new primary archetype preferred), and when nothing fits the
  reasons plus the closest comps with must-includes relaxed. The caller applies the brief scope when it builds the pools.
- **Part 3 (natural-language brief): done.** `src/core/comp/brief-nl.ts` (pure: request, JSON schema, `interpretBriefReply`) and
  `src/server/brief-nl.ts` (`claude-haiku-5-5`, JSON-schema output). `POST /api/teams/[id]/brief/parse` (view rights; disabled without
  `ANTHROPIC_API_KEY`) shares the per-user daily budget with the explanations (`explain`, `EXPLAIN_DAILY_LIMIT`). Claude never picks
  champions: any champion the coach text does not name is dropped (reported as `ignored`), and the rest goes through `validateBrief`.
  The coach edits the parsed brief before building. Failure or refusal returns `failed` and the UI shows the form.
- **Part 4 (Comp Builder UI): done.** Tab `/teams/[id]/builder` (`src/components/comp/CompBuilder.tsx`): brief form, presets, optional text parse, up to three diverse result cards (picks with player and comfort, ✓/~/✗ checklist, pros and cons, score bars), "open in Comp Lab" and "open in draft board" (saved comp or draft, then navigate), and brief templates (saved kind `brief`, edit rights, validated on save; `SavedList` links them back to the builder). Hand-off mapping and tests in `src/core/comp/handoff.ts`. The builder runs client side on `/pools`; only parsing and saving hit the server. Screenshots: `docs/screenshots/builder.png`; `SCREENSHOT_CHECK_OPEN=1` also checks the Comp Lab hand-off.
- **Part 5 (templates over time): done.** `src/core/comp/templates.ts` (pure): `runTemplate` and `gapHints`; a hint is one champion added at main level (hypothetical) to one player's pool, and every hint is checked by running the builder again (tests apply it). Limits in `TEMPLATE_CONFIG` (3 hints, 30 champions tried per run, +5 for an improve hint). `src/server/templates.ts`: `refreshTeamTemplates` runs after each sync (the pools change there), stores the run in the template's state (`lastRun`, no migration), and announces `COMP_UNLOCKED` only on a move from not valid to valid (the first run is a baseline). `COMP_UNLOCKED` is team-level (no player), once per template per day, switched off like the other alerts. The weekly report lists the week's unlocked templates (`templatesUnlocked`). Improve hints are shown for valid templates too; every hint text says it is hypothetical.
- **Part 6 (wrap-up): done.** Route rules for the new endpoints (`tests/brief-routes.test.ts`: brief templates need edit rights and are validated; parsing is off without a key and shares the daily budget), the Comp Builder screenshot, README section, and these notes.
- **Phase 2.7 status:** Parts 0–6 done on `phase-2.7-comp-builder` (Part 0 on `phase-2.7-part-0-leftovers`). Still open from Part 0: the dev database still has the two dropped columns (`prisma db push` needs an explicit go-ahead), and the Postgres runtime switch is not done (no server to test). `PUBLIC_PLAYER_LINKS` stays off until Riot RSO player opt-in exists.

## Phase 2.6 — status and decisions

- **Part 0 (leftover): done.** The dev database had `Team.lastVisitAt` / `Team.seenAt`; dropped with `prisma db push --accept-data-loss` after an explicit go-ahead (dry-run diff checked first, DB backed up beforehand). The per-user baseline lives in `UserTeamView`.
- **Part 1 (aggregate dataset): done.** `AggregateMatch` / `AggregateParticipant` / `AggregateEvent` / `AggregateFrame` hold anonymous games: no PUUIDs, names or raw payloads, only what the stats need (side, role, champion, objectives with minute, team gold per minute). `AggregateQueue` holds games waiting; `AggregateCollector` holds the singleton state (pause, daily counter, cursor). Collector (`src/server/aggregate/collector.ts`) runs from the scheduler tick, only when `AGGREGATE_COLLECT=true`: walks challenger → grandmaster → master solo queue (league-v4 via `getApexLeague`, all calls through `riot/client.ts`), reads 20 recent ids per player, budgets Riot requests per UTC day (`AGGREGATE_DAILY_REQUESTS`, default 1500), yields to queued or running team syncs, and on 401/403 sets the shared auth block. A game already stored as a team match is derived from the database, never fetched; a game already aggregated is never fetched twice. Remakes and non-solo games are dropped. Patch comes from `gameVersion`; the default stats window is the newest two patches. Owner page `/admin/aggregate` (owner of any organization; pause/resume) and `GET/POST /api/admin/aggregate`.
- **Part 2 (similar-games engine): done.** `src/core/aggregate/similar.ts` (pure): each stored game gives two side observations (win, archetype, one champion per role, enemy side). Four levels reported separately: archetype vs archetype (enemy archetype optional), duo synergies (BOT+SUPPORT, MID+JUNGLE, JUNGLE+SUPPORT, TOP+JUNGLE; same side), lane matchups (same role vs the enemy champion), champion inside the archetype. Every stat is `RateStat` with n, win rate and Wilson 95%; hidden below `minSample` (30) or `minSampleDuo` (15); a level with nothing to show says not enough data. Archetypes per side come from `analyzeComp`. Route `POST /api/teams/[id]/similar` (view rights; patches default to the newest two; source line from `sourceLine`). Reads at most 5000 games.
- **Part 3 (what happens): done.** `src/core/aggregate/happens.ts` (pure): gold lead at 5/10/15/20/25/30 min for wins and losses (averages, n); win rate by game length (early <25 min, mid 25–35, late 35+); first dragon, herald/grub, tower, baron (rate of ours and average time, wins vs losses); comeback (behind by 1000+ gold at 15, won) and throw rates (ahead at 15, lost); most common first three objective kinds in won games; team-internal (at least two of our tracked players on one side running the comp champions). A similar side has at least min(3, comp champions) of the comp champions in their roles, and the archetype when given (`minRoleMatch`). Route `POST /api/teams/[id]/happens` (view rights; aggregate half names no player). Shown in Comp Lab and the draft board (current picks) and on each Comp Builder result card (on demand). Low confidence badge below twice the minimum; below the minimum the value is hidden.
- **Part 4 (team playbook): done.** A playbook lives inside a comp's saved state under `playbook` (level-1 plan, early objectives, win conditions, power spikes, player notes, source template), normalised by `src/core/playbook/playbook.ts`; `PATCH /api/teams/[id]/saved/[savedId]` (edit rights, comps only). Pre-fill suggestions come from the comp analysis and the what-happens report and are written only when the coach saves. Player notes are team-internal: visible to every member with view rights, removed from every share link (`withoutTeamInternal`, tested through `buildCompShare`). Scrim results are `ScrimResult` rows per saved comp (`/api/teams/[id]/scrims`, edit rights to record or delete); the coach's own record is shown as a Wilson rate only from 5 scrims. Page `/teams/[id]/playbook` links to Comp Lab, the source template and the share button, and shows the what-happens panel.
- **Part 5 (wrap-up): done.** Tests cover similarity levels, Wilson intervals, minimum-sample hiding, the gold curve, comeback and throw detection, that aggregate output never names a player, and route auth for the new endpoints. tr and en keys are checked, screenshots refreshed (playbook and owner dataset page added), README documents the collector. Collector estimate: about 600 to 700 new games a day at the default 1500-request budget; a few thousand games per patch take about a week. Phase 2.6 status: Parts 0 to 5 done.

## Launch prep (invite-only demo before Riot production key)

- **Part 1 (platform admin): done.** Platform admins are listed in `PLATFORM_ADMIN_EMAILS` (comma-separated, not stored in the database; empty = nobody). `requirePlatformAdmin` (`src/server/auth/platform.ts`) guards `/api/admin/aggregate` and `/admin/aggregate`; organization owners are refused (403). Pure parsing and matching in `src/core/auth/platform.ts`, tested.
- **Part 2 (invite-only mode): done.** `SIGNUP_MODE` (default `invite`; only exact `open` allows public sign-up). Better Auth hooks on `/sign-up/email` call `gateSignup` (`src/server/auth/invites.ts`): a valid unused, unexpired code is claimed atomically, and only after the password length and the email are checked, so a typo does not burn a code. Codes are shown once and stored as SHA-256 hashes (`InviteCode`). Owner- and platform-admin-created accounts skip the gate via `runInternalSignUp` (AsyncLocalStorage, not request-controlled). Platform admins create codes (`/api/admin/invites`) and organizations with their owner (`/api/admin/orgs`) on `/admin`. Logged-out `/` shows the landing page; `CONTACT_EMAIL` gives the invitation contact.
- **Part 3 (Postgres runtime): done in code; live test pending.** `DATABASE_URL` decides the database: postgres(ql):// uses `PrismaPg` with the client generated from `prisma/postgres/schema.prisma` (`src/generated/prisma-pg`); anything else stays on SQLite. Better Auth gets the matching provider. `prisma/postgres/schema.prisma` is synced with the SQLite models (`npm run check:schema`, `tests/schema-sync.test.ts`); migration `20261209120000_launch_additions` adds the aggregate, scrim and invite tables. `npm run db:copy-to-postgres` copies local data into an empty database (refuses non-empty targets, checks counts). NOT yet run against a live Postgres: `DATABASE_URL_POSTGRES_TEST` is not set.
- **Part 4 (hosting plan): done, nothing deployed.** Recommended: Railway (two services, `web` and `worker`, from one Dockerfile) with Neon Postgres; steps in `docs/deploy.md` section 8. Added `Dockerfile` and `.dockerignore` (the image was not built here: no Docker), `deploy/railway/*.json` (field names to check against Railway's schema), `/api/health` (checked for the database, no detail on failure; public in the route sweep), `npm run admin:create` (the bootstrap of the first platform admin), and a per-tick worker log line. Verified here: `npm ci` from the lockfile and a build against an empty database.
- **Part 5 (Riot production key material): done, nothing submitted.** `docs/riot-production-key.md` has ready-to-paste answers per field. Bracketed fields are the operator's decisions: monetization, public URLs, reviewer account, deletion process, rate-limit numbers. Found while writing it: the product cannot delete a team or a player yet.
- **Launch wrap-up: done.** Tests cover admin access (401/403/200 for platform admin routes; owners refused), invite mode (policy, every gate outcome, the internal flag, admin invite and organization routes), the schema sync check and the database selection. README and this file are updated. Open before any public launch: (1) live Postgres run (`DATABASE_URL_POSTGRES_TEST`); (2) Riot production key approval, and the dev key must stay off the hosted service; (3) team and player deletion is not built; (4) Docker image not built here; (5) the copy script has not run against a real Postgres.
