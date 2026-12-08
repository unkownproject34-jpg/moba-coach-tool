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

The UI is in Turkish and built with i18n so other languages can be added. The data model is
game-agnostic so other MOBAs and later modules (comp suggestions, minimap replays, ward heatmaps,
voice-comms analysis) can be added. See [CLAUDE.md](CLAUDE.md) for architecture and decisions.

Data comes **only from the official Riot API** (account-v1, match-v5, match timelines). Champion
names and icons come from Riot's official Data Dragon CDN.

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

No key yet? `npm run demo:seed` adds a synthetic team ("FIXTURE") to explore the dashboard; `npm run demo:clean` removes it.

Need real Riot IDs to try it with? This prints the top of the challenger ladder on your platform:

```bash
npm run sample-ids
```

## Other commands

```bash
npm test               # unit tests (analytics, rate limiter, Riot client, mapping, i18n)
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
src/games/lol/riot/        the single Riot API client (rate-limited queue, 429 handling)
src/games/lol/             routing, DTO mapping, ingest
src/server/                database, sync jobs, dashboard builder
src/i18n/                  Turkish (default) and English dictionaries
src/app/, src/components/  pages, API routes and UI
prisma/schema.prisma       data model (SQLite now, Postgres-ready)
```
