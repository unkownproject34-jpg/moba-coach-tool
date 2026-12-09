# MOBA Coach Tool

An analysis tool for esports coaches. The first game is League of Legends. The UI is in Turkish
(English dictionary included); the data model is game-agnostic so other MOBAs can be added later.

The coach enters a player's Riot ID **once**. The tool then keeps checking that player's soloQ games
automatically and shows, per player:

- **Recent matches** (last 20 / 30 / 50): KDA, CS/min, vision score, win rate and role
- **Real champion pool**: champions with enough games and a good win rate in the last 30 days
  (thresholds per team)
- **Form tracking**: last 7 days vs. the previous 30 days, with a warning on a clear drop
- **Early game**: deaths before 15:00 from match timelines
- **Weekly goals** the coach sets and tracks per player
- **Multiple accounts** per player (smurfs, alts), each on its own server
- **What's new** since the last visit: new games, form changes, new champions, goal progress

**Team level**

- **Notifications** in the app for form drops, achieved goals, new champions, early-death spikes and
  inactive players; each kind can be switched off per team
- **Weekly report** every Monday 10:00 (team time): numbers per player and team, optional Claude summary
- **Read-only share links** for a player, a saved comp or a weekly report, revocable at any time
- **Per-team time zone** (default Europe/Istanbul) for goals, reports and alerts

**Comp Lab** (analysis of a planned comp)

- **Champion database** (`/champions`): damage type, range, scaling, flex roles and nine 0–3
  attributes for every champion. Seeded values; coach edits override them and can be reset.
- **Comp analysis** for any five champions: archetype with confidence, AD/AP split, frontline, engage,
  peel, power curve, red flags, win conditions, and each player's comfort on their pick.
- **Alternatives**: 2–3 options built only from each player's real pool, with swaps, trade-offs and a
  score breakdown. The tool never picks for the coach.
- **Draft board**: tournament pick/ban order, live analysis and several next-pick options per role.
- **Saved comps and drafts**, PNG export and print / "Save as PDF".

Data comes **only from the official Riot API** (account-v1, match-v5, match timelines). Champion names
and icons come from Riot's Data Dragon CDN. Scraping other sites is not used.

See [CLAUDE.md](CLAUDE.md) for architecture and decisions, and [docs/deploy.md](docs/deploy.md) for
deployment.

## Requirements

- Node.js 20.19+ (tested with Node 26)
- A Riot Games API key from <https://developer.riotgames.com> (development keys expire every 24 hours)

## Install

```bash
git clone https://github.com/<you>/moba-coach-tool.git
cd moba-coach-tool
npm install
```

npm 11+ blocks dependency install scripts by default. If `npm install` warns about it, allow the native
builds this project needs, then rebuild:

```bash
npm install-scripts approve better-sqlite3 esbuild prisma @prisma/engines
npm rebuild
```

## Configure `.env`

```bash
cp .env.example .env
```

The important variables (the full list with defaults is in [docs/deploy.md](docs/deploy.md)):

| Variable | Meaning |
| --- | --- |
| `RIOT_API_KEY` | Your Riot API key (`RGAPI-…`). **Never commit it.** `.env` is git-ignored. |
| `RIOT_PLATFORM` | Default server for new teams, e.g. `TR1`, `EUW1`, `KR`. Regional routing is derived automatically. |
| `RIOT_RATE_LIMITS` | Rate limits as `count:seconds` pairs. Dev key: `20:1,100:120`. |
| `DATABASE_URL` | SQLite file (default `file:./dev.db`), or `postgresql://…` to run on Postgres. Postgres is in the code; the live test is pending. |
| `SIGNUP_MODE` | `invite` (default): sign-up needs a single-use invite code from a platform admin. `open` allows public sign-up. |
| `PLATFORM_ADMIN_EMAILS` | Comma-separated platform admins. They alone open `/admin` (invite codes, organizations with owners, the aggregate collector). |
| `CONTACT_EMAIL` | Shown on the landing page for logged-out visitors. |
| `BETTER_AUTH_SECRET` | Signs sessions. Generate with `openssl rand -base64 32`. |
| `BETTER_AUTH_URL` | Public base URL, default `http://localhost:3000`. |
| `AUTO_SYNC` / `AUTO_SYNC_INTERVAL_MINUTES` | Automatic soloQ sync on/off and interval (default on, 30 min). |
| `EMBEDDED_SCHEDULER` | `off` when `npm run worker` runs as a separate process. |
| `PUBLIC_PLAYER_LINKS` | Read-only player share links. Keep `false` until Riot RSO player opt-in exists. Comp and report links always work. |
| `ANTHROPIC_API_KEY` | Optional. Claude explanations and weekly summaries (anonymised numbers only). Without it, templates are used. |

When your development key expires, generate a new one, paste it into `.env` and restart the server.

## Run

```bash
npm run db:push    # create/update the SQLite database
npm run dev        # http://localhost:3000
```

1. Open the app and **sign up**. The first user who creates an organization owns it.
2. Create a team, then add players by Riot ID (five starters plus optional substitutes, with roles).
   Add alternative accounts from a player's panel.
3. The first sync can take several minutes with a development key; later syncs fetch only new matches.
   Matches are stored in the database and never fetched twice.
4. Invite coaches, analysts and players from the organization settings. Roles are owner, coach,
   analyst and player; players cannot see team dashboards.

No key yet? `npm run demo:seed` adds a synthetic team ("FIXTURE") to explore the dashboard and Comp
Lab; `npm run demo:clean` removes it.

To sign in as a demo user (development only): `npm run demo:user` creates `demo@moba.test` and attaches
the FIXTURE team. Its password is kept in `.env` as `DEMO_PASSWORD`. With the dev server running,
`node scripts/screenshots.mjs` refreshes the signed-in screenshots in `docs/screenshots` with headless Edge.

### Automatic sync and the worker

With `npm run dev` the scheduler runs inside the web process. For a deployment with a separate process:

```bash
npm run worker     # automatic sync, inactivity alerts and weekly reports
```

Set `EMBEDDED_SCHEDULER=off` on the web process when the worker runs, so the work is not done twice.

### Comp Lab

From a team dashboard use the tabs **Comp Lab**, **Draft tahtası** (draft board) and **Kayıtlılar**
(saved). Everything is computed from stored match data; no extra Riot calls are made.

Optional: set `ANTHROPIC_API_KEY` to add a short Claude-written explanation to each alternative. Only
champion names, roles, archetypes and scores are sent, never player names.

| Comp Lab | Alternatives | Draft board |
| --- | --- | --- |
| ![Comp Lab input](docs/screenshots/comp-lab-input.png) | ![Alternatives](docs/screenshots/comp-lab-alternatives.png) | ![Draft board](docs/screenshots/draft-board.png) |
| ![Analysis](docs/screenshots/comp-lab-analysis.png) | ![Saved](docs/screenshots/saved.png) | ![Champion database](docs/screenshots/champions.png) |

Public pages:

| Privacy policy (draft) | Terms of use (draft) |
| --- | --- |
| ![Privacy](docs/screenshots/privacy.png) | ![Terms](docs/screenshots/terms.png) |

The legal pages are drafts. Their `[bracketed]` fields must be filled in and reviewed before launch.

Need real Riot IDs to try it with? This prints the top of the challenger ladder on your platform:

```bash
npm run sample-ids
```

### Comp Builder

The coach states the conditions: archetypes, power curve, weighted traits, champions that must be in the comp (optionally in a fixed role), champions to avoid, bans and the enemy. The builder searches every valid five-role comp that uses only the players' real champion pools and shows up to three different results, each with a checklist (met / partly / missed) and a score breakdown. A brief that cannot be met says why and shows the closest comps.

With `ANTHROPIC_API_KEY` set, the text box turns a sentence into a brief (`claude-haiku-5-5`). Claude only maps the words onto the form: a champion the text does not name is dropped, and the coach checks the result before building. Without the key the form is the only input.

Brief templates are saved per team and re-run after every sync. A template that becomes valid sends a `COMP_UNLOCKED` notification (switchable like the other alerts) and is listed in the weekly report. Its status shows which single champion, added to one player's pool, would unlock or improve it. Those hints are hypothetical: they assume the player mains the champion.

## Launch: invite-only, platform admin, Postgres and hosting

- **Invite-only sign-up.** With `SIGNUP_MODE=invite` (the default), the API and the form both require a valid invite code.
  Codes are created by platform admins on `/admin`, shown once, single-use and expiring (7 days by default).
  Owners still add their own members directly. Logged-out visitors see a landing page.
- **Platform admins** (`PLATFORM_ADMIN_EMAILS`) are separate from organization roles. Organization owners get no
  platform-wide access. Create the first one with `npm run admin:create` (see the hosting guide).
- **Postgres.** Set `DATABASE_URL` to a `postgresql://` URL to run on Postgres. `npm run check:schema` keeps the
  SQLite and Postgres schemas identical; `npm run db:copy-to-postgres` copies local data into an empty database.
- **Hosting and the Riot application.** [docs/deploy.md](docs/deploy.md) has the recommended setup (Railway for the web
  app and the worker, Neon for Postgres) and click-by-click steps. [docs/riot-production-key.md](docs/riot-production-key.md)
  has the answers for the Riot production key application. Nothing is deployed and no key has been submitted.

## Aggregate dataset and "what happens" (Phase 2.6)

**Not a prediction.** Every number is a count over past games, shown with its sample size (n) and a 95% Wilson
interval. A number below the minimum sample (30 games; 15 for duos and lane matchups) is hidden and the report says
"not enough data". Between the minimum and twice the minimum a low-confidence badge is shown.

- **Aggregate dataset.** A worker collector reads recent ranked solo games of the challenger, grandmaster and master
  ladders, per platform (`AGGREGATE_PLATFORMS`, default `TR1,EUW1,KR`). It is off until `AGGREGATE_COLLECT=true`.
  Stored games are anonymous: no PUUIDs, names or raw payloads, only side, role, champion, objectives with their minute,
  and team gold per minute. A game already stored from a team sync is derived from the database and never fetched
  again. Riot requests per UTC day are capped by `AGGREGATE_DAILY_REQUESTS` (default 1500). The collector yields to
  team syncs and stops on 401/403 like the scheduler.
- **Platform admin page** `/admin/aggregate` (platform admins only, listed in `PLATFORM_ADMIN_EMAILS`; organization owners are refused): stored games per platform and patch, queue, today's
  request count, last error, pause and resume.
- **Similar games** (Comp Lab, draft board, Comp Builder): archetype vs archetype, duo synergies (BOT+SUPPORT,
  MID+JUNGLE, JUNGLE+SUPPORT, TOP+JUNGLE), lane matchups against the enemy champion, and each champion inside the
  archetype. The default patch window is the newest two patches.
- **What happens**: gold lead at 5 to 30 minutes for wins and losses; win rate by game length; first dragon, herald or
  grubs, tower and baron; comeback and throw rates; the most common objective order in wins. Team-internal games (at
  least two of our tracked players on one side) are shown separately.
- **Team playbook** (`/teams/[id]/playbook`): the game plan of a saved comp (level-1 plan, early objectives, win
  conditions, power spikes), player notes and scrim results. Pre-fill suggestions come from our data and are written
  only when you save. Player notes are team-internal and are removed from every share link.

How long the collector needs: the scheduler ticks every minute and a busy tick makes about 45 Riot requests, so the
default daily budget (1500) is used up in about 30 to 40 busy minutes per UTC day. That gives roughly 600 to 700 new games a
day across the three platforms (about two requests per game, plus match-id lists), so a few thousand games per patch take
about a week. Exact five-champion comps are rare even then, so the archetype and per-role views are the most useful early on.

## Tests and checks

```bash
npm test               # unit and route tests (auth on every route, analytics, comp engine, notifications, i18n, …)
npm run lint
npm run typecheck      # or: npx tsc --noEmit
npm run build && npm start
npm run check:secrets  # scan the staged diff for keys and tokens
npm run check:schema   # SQLite and Postgres schemas must stay identical
```

The route sweep (`tests/routes-auth.test.ts`) calls every API handler: anonymous requests must get 401,
and a signed-in player must get 403 on team routes. Public routes are listed explicitly in that test.

To enable the pre-commit secret check in your clone:

```bash
printf '#!/bin/sh\nexec node scripts/check-secrets.mjs\n' > .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit
```

## Project layout

```
src/core/                  game-agnostic types, config, analytics, notification rules, weekly report, time zones
src/core/comp/             comp analysis, comfort, alternatives, draft (pure, unit tested)
src/games/lol/riot/        the single Riot API client (rate-limited queue, 429 handling)
src/games/lol/             routing, DTO mapping, ingest
src/server/                database, auth and guards, sync jobs, dashboard, notifications, reports, sharing, scheduler
src/app/                   pages and API routes (every route except public ones is guarded)
src/components/            UI components
src/i18n/                  Turkish (default) and English dictionaries
prisma/schema.prisma       data model (SQLite now; Postgres planned, see docs/deploy.md)
scripts/worker.ts          standalone scheduler process
docs/deploy.md             deployment guide and environment variables
```
