# MOBA Coach Tool

An analysis tool for esports coaches. **Phase 1** is a League of Legends team dashboard:
the coach enters five Riot IDs (`GameName#TAG`) and gets, for each player:

- **Recent matches** (last 20 / 30 / 50): KDA, CS/min, vision score, win rate and role
- **Real champion pool**: champions with 10+ games and 50%+ win rate in the last 30 days
  (all three thresholds can be changed per team)
- **Form tracking**: last 7 days vs. the previous 30 days, with a warning on a clear drop
  in win rate, KDA or CS/min
- **Early game**: deaths before 15:00 from match timelines (per game, by minute, solo deaths,
  average first death time)
- **Weekly goals** the coach sets and tracks per player (e.g. "15 games on Rell")

**Phase 2 — Comp Lab** builds on the same data:

- **Champion database** (`/champions`): damage type, range, scaling, flex roles and nine 0–3
  attributes (frontline, engage, peel, poke, waveclear, hard CC, mobility, split-push, objective
  control) for every champion. Values are seeded; coach edits override them and can be reset.
  Champions new in Data Dragon show up automatically, empty and flagged "needs review".
- **Comp analysis** for any five champions: archetype (engage, pick, poke/siege, protect the
  carry, split-push, teamfight) with confidence, AD/AP split, frontline, engage, peel,
  waveclear, power curve, red flags, win conditions, power spikes, and each player's comfort on
  their pick (30/90-day games, win rate, KDA; main / comfortable / playable / not in pool).
- **Alternatives**: 2–3 options built only from each player's real pool (team thresholds,
  adjustable per analysis; optional "playable" toggle), with locked picks, an optional enemy
  comp or archetype and an optional goal. Each option lists swaps, new archetype, what improves,
  what gets worse, comfort impact and a score breakdown against the original — no hidden numbers.
- **Draft board**: tournament pick/ban order (5 bans + 5 picks per side), live analysis, and
  several next-pick options per open role with the reason for each score.
- **Saved comps and drafts** with name, notes and tags (open, duplicate, delete), plus a PNG
  summary for the team Discord and a print / "Save as PDF" layout.

The tool never picks for the coach: it always shows several options with their trade-offs.

The UI is in Turkish and built with i18n so other languages can be added. The data model is
game-agnostic so other MOBAs and later modules (comp suggestions, minimap replays, ward heatmaps,
voice-comms analysis) can be added. See [CLAUDE.md](CLAUDE.md) for architecture and decisions.

Data comes **only from the official Riot API** (account-v1, match-v5, match timelines). Champion
names and icons come from Riot's official Data Dragon CDN. Champion attributes are our own
seed values, editable by the coach.

## Requirements

- Node.js 20.19+ (tested with Node 26)
- A Riot Games API key from <https://developer.riotgames.com> (free development keys expire every 24 hours)

## Install

```bash
git clone https://github.com/<you>/moba-coach-tool.git
cd moba-coach-tool
npm install
```

npm 11+ blocks dependency install scripts by default. If `npm install` warns about it, allow
the native builds this project needs, then rebuild:

```bash
npm install-scripts approve better-sqlite3 esbuild prisma @prisma/engines
npm rebuild
```

## Configure `.env`

```bash
cp .env.example .env
```

Then edit `.env`:

| Variable | Meaning |
| --- | --- |
| `RIOT_API_KEY` | Your Riot API key (`RGAPI-…`). **Never commit it.** `.env` is git-ignored. |
| `RIOT_PLATFORM` | Default server for new teams, e.g. `TR1` (default), `EUW1`, `KR`. Regional routing is derived automatically (TR1 → `europe`). |
| `RIOT_REGION` | Optional override for regional routing (`europe`, `americas`, `asia`, `sea`). |
| `RIOT_RATE_LIMITS` | Rate limits as `count:seconds` pairs. Dev key: `20:1,100:120`. Raise it for a production key. |
| `DATABASE_URL` | SQLite file, default `file:./dev.db`. |

When your development key expires, generate a new one, paste it into `.env` and restart the server.

## Run

```bash
npm run db:push    # create/update the SQLite database
npm run dev        # http://localhost:3000
```

1. Create a team with up to five Riot IDs (plus optional substitutes) and pick roles.
2. On the dashboard, choose how many matches to load and click **Maçları güncelle**.
   The first sync can take several minutes with a development key (100 requests per 2 minutes);
   later syncs only fetch new matches. Matches are cached in the database and never fetched twice.

No key yet? `npm run demo:seed` adds a synthetic team ("FIXTURE", with realistic champion pools, a
thin support pool and a flex pick) to explore the dashboard and Comp Lab; `npm run demo:clean`
removes it.

### Comp Lab

From a team dashboard use the tabs **Comp Lab**, **Draft tahtası** (draft board) and
**Kayıtlılar** (saved). The champion database is linked in the header (`/champions`).
Everything is computed from your stored match data; no extra Riot calls are made.

Optional: set `ANTHROPIC_API_KEY` in `.env` to add a short Claude-written explanation to each
alternative. Without it, a templated explanation is shown and every feature works the same.
Only champion names, roles, archetypes and scores are sent, never player names.

| Comp Lab | Alternatives | Draft board |
| --- | --- | --- |
| ![Comp Lab input](docs/screenshots/comp-lab-input.png) | ![Alternatives](docs/screenshots/comp-lab-alternatives.png) | ![Draft board](docs/screenshots/draft-board.png) |
| ![Analysis](docs/screenshots/comp-lab-analysis.png) | ![Saved](docs/screenshots/saved.png) | ![Champion database](docs/screenshots/champions.png) |

Need real Riot IDs to try it with? This prints the top of the challenger ladder on your platform:

```bash
npm run sample-ids
```

## Other commands

```bash
npm test               # unit tests (analytics, comp engine, rate limiter, Riot client, mapping, i18n)
npm run lint
npm run build && npm start
npm run check:secrets  # scan the staged diff for keys/tokens (also run by the pre-commit hook)
```

To enable the pre-commit secret check in your clone:

```bash
printf '#!/bin/sh\nexec node scripts/check-secrets.mjs\n' > .git/hooks/pre-commit && chmod +x .git/hooks/pre-commit
```

## Project layout

```
src/core/                  game-agnostic types, config and analytics
src/core/comp/             comp analysis, comfort, alternatives, draft (pure, unit tested)
src/games/lol/riot/        the single Riot API client (rate-limited queue, 429 handling)
src/games/lol/             routing, DTO mapping, ingest
src/server/                database, sync jobs, dashboard builder, champion DB, pools, Claude explanations
src/games/lol/championSeed.ts  seeded champion attributes
src/i18n/                  Turkish (default) and English dictionaries
src/app/, src/components/  pages, API routes and UI
prisma/schema.prisma       data model (SQLite now, Postgres-ready)
```
