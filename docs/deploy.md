# Deploying MOBA Coach Analysis

Status: **not deployed.** This guide describes what the code needs and what you (the operator) must do.
Postgres support is in the code (section 4), but not yet tested against a live Postgres server. Do not point production at this
setup until the Postgres step below is done and tested.

## 1. What runs

| Process | Command | Purpose |
|---|---|---|
| Web | `npm run build` then `npm start` | Pages and API. Behind a reverse proxy with HTTPS. |
| Worker | `npm run worker` | Automatic soloQ sync, inactivity alerts, weekly reports. Long-lived. |

For a single process (dev or a small test box) the web server can run the scheduler itself. Leave
`EMBEDDED_SCHEDULER=on` (default) and do not run the worker. For two processes, set
`EMBEDDED_SCHEDULER=off` on the web process and run `npm run worker` next to it. Never run both with the
scheduler on, or syncs run twice.

The worker needs `RIOT_API_KEY` and the same `DATABASE_URL` as the web process.

## 2. Environment variables

Copy `.env.example` to `.env` (never commit `.env`).

| Variable | Required | Default | What it does |
|---|---|---|---|
| `RIOT_API_KEY` | yes | — | Riot API key. Dev keys expire every 24 h; a production key needs Riot's approval. |
| `RIOT_PLATFORM` | yes | `TR1` | Platform for the team's players (e.g. `TR1`, `EUW1`). |
| `RIOT_REGION` | no | from platform | Regional routing override (`europe`, `americas`, `asia`). |
| `RIOT_RATE_LIMITS` | no | `20:1,100:120` | Rate limits as `count:seconds` pairs. Match the key's limits. |
| `DATABASE_URL` | yes | `file:./dev.db` | Database. SQLite file today; see step 4 for Postgres. |
| `BETTER_AUTH_SECRET` | yes | — | Signs sessions. At least 32 random bytes: `openssl rand -base64 32`. Keep it secret; changing it logs everyone out. |
| `BETTER_AUTH_URL` | yes | `http://localhost:3000` | Public base URL of the web app, e.g. `https://coach.example.com`. |
| `NEXT_PUBLIC_BETTER_AUTH_URL` | no | same origin | Only if the browser uses a different origin than the server. |
| `AUTO_SYNC` | no | `on` | `off` disables automatic sync (the worker then exits). |
| `AUTO_SYNC_INTERVAL_MINUTES` | no | `30` | Minimum time between automatic syncs per team (at least 5). |
| `EMBEDDED_SCHEDULER` | no | `on` | `off` when the worker runs separately. |
| `ANTHROPIC_API_KEY` | no | — | Enables Claude explanations and weekly summaries. Without it, templates are used. Summaries send only anonymised numbers. |
| `EXPLAIN_DAILY_LIMIT` | no | `30` | Claude explanations per user per UTC day. |
| `PUBLIC_PLAYER_LINKS` | no | `false` | Read-only player share links. Turn on (`true`) only after Riot RSO player opt-in exists. |
| `GRID_API_KEY` | no | — | Reserved for Phase 3 (pro match data). Not used yet. |

Team time zones are **not** environment settings: each team has its own time zone (default
`Europe/Istanbul`), changed in the team dashboard's settings. It controls weekly goals, weekly reports (Monday
10:00 team time) and the "per local day" inactivity alerts.

## 3. First run (single machine, SQLite)

1. Install Node 22 LTS or newer.
2. `npm ci`
3. Create `.env` from `.env.example` and fill in `RIOT_API_KEY`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`.
4. `npx prisma db push` creates the database.
5. `npm run build`
6. `npm start` (web) and, if you want a separate scheduler, `npm run worker` in another terminal with
   `EMBEDDED_SCHEDULER=off` set for the web process.
7. Open the app, sign up, create an organization and a team, and add players by Riot ID.

Hosted deployments need an account on your hosting provider, a domain, and HTTPS. Creating these accounts and
entering payment details is your job; the app does not do it.

## 4. Postgres

The app picks its database from `DATABASE_URL`: `postgres://` or `postgresql://` runs on Postgres (`@prisma/adapter-pg`),
anything else (`file:./dev.db`) runs on local SQLite. Both Prisma clients come from schemas that must stay identical:

- `prisma/schema.prisma` (SQLite, the source of truth) and `prisma/postgres/schema.prisma` (Postgres).
  `npm run check:schema` fails on any drift, and `tests/schema-sync.test.ts` runs the same check.
- Migrations for Postgres: `prisma/postgres/migrations/`. `20261209000000_init` is the Phase 2.7 state;
  `20261209120000_launch_additions` adds the aggregate tables, `ScrimResult` and `InviteCode`.
- Generate both clients with `npm run db:generate` (`src/generated/prisma` and `src/generated/prisma-pg`).

Copy the local SQLite data into an empty Postgres database (one time): apply the migrations to the target, then run
`npm run db:copy-to-postgres` with `TARGET_DATABASE_URL` set. The script refuses a target that already has rows,
copies parents before children, and checks every table's row count. It deletes nothing.

### Test steps (when Docker is available)

Run these in PowerShell from the project folder. Do not write the database password into `.env`.

1. Start a temporary Postgres:

   ```powershell
   docker run --name moba-pg -e POSTGRES_PASSWORD=devonly -e POSTGRES_DB=moba -p 5432:5432 -d postgres:16
   ```

2. Point this shell at it:

   ```powershell
   $env:DATABASE_URL = "postgresql://postgres:devonly@localhost:5432/moba"
   ```

3. Apply the migration and check its status:

   ```powershell
   npx prisma migrate deploy --config prisma/postgres/prisma.config.ts
   npx prisma migrate status --config prisma/postgres/prisma.config.ts
   ```

4. Generate both clients and run the tests. The tests mock the database, so they do not prove Postgres works on
   its own; step 5 does.

   ```powershell
   npm run db:generate
   npm test
   ```

5. Copy the local data (optional) and run the demo seed against Postgres (the real check): `npm run demo:seed`, then
   open the dashboard. Copy with `npm run db:copy-to-postgres` and `TARGET_DATABASE_URL` set to the same URL.

6. Stop and remove the container:

   ```powershell
   docker rm -f moba-pg
   ```

Only after these pass should `DATABASE_URL` in a real deployment point at Postgres. The deprecated Team
columns are already removed from the schema (Phase 2.7 Part 0), so the Postgres migration does not contain them.

## 5. Legal pages before launch

`/privacy` and `/terms` are **drafts**. Before any public launch:

- Fill in every `[bracketed]` field (operator, contact, retention, hosting provider, liability cap, governing law).
- Have a lawyer review them for KVKK and GDPR.
- Confirm the parental consent flow for players under 18 (not built yet).

## 6. Riot policy checks before public use

- Player data may be shown publicly only after the player opts in through Riot Sign-On (RSO). Share links for
  players currently rely on a coach's consent checkbox only, which is not enough. Keep player share links private
  until RSO is in place.
- Do not use live-game data (spectator endpoints). The app does not use them.
- Use a production key from Riot for public use; dev keys are for testing only.

## 7. Operator checklist

- [ ] `.env` has a unique `BETTER_AUTH_SECRET` and a `BETTER_AUTH_URL` that matches the public address
- [ ] `RIOT_API_KEY` is valid (a 401/403 stops automatic sync)
- [ ] Scheduler mode decided: embedded (single process) or worker (`EMBEDDED_SCHEDULER=off`)
- [ ] Legal pages completed and reviewed
- [ ] Postgres step done and tested (before any multi-user or hosted use)
- [ ] Backups of the database planned and tested
- [ ] Riot policy items in section 6 checked
