# Riot Developer Portal: production key application (ready-to-paste answers)

Status: **draft for the operator to submit.** Nothing here has been submitted. Text in `[square brackets]` is a
decision or a value only the operator can supply; replace it before you paste. Check every claim against the
current code before you submit: the sections below describe what the code does on this branch.

## Before you submit (you decide these)

- [ ] **Monetization** (field 10): choose the real model. The answer below uses a placeholder.
- [ ] **Public URLs**: the landing page, privacy policy and terms must be live at the domain you give Riot.
- [ ] **Demo URL and reviewer login** (field 11): create the reviewer account yourself with an invite code from `/admin`.
      Send the password separately (not in this document, not in the form).
- [ ] **Contact email** (field 12).
- [ ] **Data deletion** (field 7): the product cannot yet delete a whole team or a player. Build that, or write down the manual process you will follow for deletion requests, before you submit.
- [ ] **Rate-limit numbers** (field 6): confirm the team and player counts for launch.
- [ ] Keep `SIGNUP_MODE=invite` and do not add `RIOT_API_KEY` to the hosted service until approval (see `docs/deploy.md`, section 8.2).

---

## 1. Product name

```text
MOBA Coach Analysis Tool (Turkish UI: "MOBA Koç Analiz")
```

## 2. Product type

```text
Web application (browser), for coaches and analysts of League of Legends teams.
```

## 3. Short description (one or two sentences)

```text
A web tool for League of Legends coaches. It keeps track of their own team's players' ranked solo games, shows
form, champion pools and early-game patterns, and helps compare team compositions using each player's real pool.
```

## 4. Full product description

```text
MOBA Coach Analysis Tool helps esports coaches see what their own team is doing in ranked solo queue, without
spending hours on manual analysis. A coach enters each player's Riot ID once. After that the tool checks those
players' recent ranked solo/duo games automatically (match-v5 and its timeline) and shows, per player: KDA, CS per
minute, vision score, win rate, role, the champions they really play, form over the last 7 days compared with the
previous 30, and early-game deaths. Coaches set weekly goals per player.

Comp Lab and Comp Builder analyse a planned composition using only the team's players' real champion pools and
suggest alternatives with a transparent score breakdown. They never decide for the coach: several options are shown
with pros and cons.

The tool also keeps a small anonymous aggregate dataset of high-elo ranked solo games (challenger, grandmaster and
master ladders, via league-v4 and match-v5) to show what usually happens with similar compositions. It shows counts
with sample sizes and confidence intervals, and it never shows a single player from that dataset.

The product does not provide live game data, does not run during matches, does not give in-game advice, and does not
read game client, voice or video data. Coaches may enter their own scrim results by hand; nothing is imported automatically.
```

## 5. Use case: how the API is used

```text
We call the Riot API only from one server module, with a request queue, the published rate limits, retry on 429, and
no duplicate fetches (a match and its timeline are fetched once and stored). Each call has one purpose:

- Account lookup: a coach enters a Riot ID once when adding a player; we resolve it to the player's PUUID
  (account-v1 by-riot-id). We later refresh the display name by PUUID (account-v1 by-puuid), so renamed players stay tracked.
- Match history: for each tracked player we list recent ranked solo match IDs (match-v5 by-puuid, queue 420), then
  fetch each new match and its timeline once (match-v5 matches/{id} and matches/{id}/timeline).
- Ladder discovery for the aggregate dataset: we read the challenger, grandmaster and master ranked solo ladders
  (league-v4 by-queue), then the match history of those players in the same way as above. The ladder players are not
  stored by name; see field 8.

We do not call spectator endpoints, we do not use any live-game endpoint, and we do not use RSO yet (see field 9).
```

## 6. Rate limits: what we need

```text
We ask for a production key with rate limits that cover the plan below. We stay within the limits we are given and
back off on 429 responses. Assumptions in brackets are ours; replace them with the numbers you expect at launch.

- Launch scale: [10] teams with [5] tracked players each, [1] automatic sync every [30] minutes per team.
- Steady state per team per day: about [240] match-list calls (one per account per sync) plus about [80] calls for
  new matches (match plus timeline) = about [320] calls per team per day.
- Whole launch scale: about [3,200] calls per day from team syncs, average about [2] per minute.
- Aggregate dataset collector: at most [1,500] calls per day (configurable), average about [1] per minute.
- Bursts: a team's first sync fetches up to [30] matches per player, about [300] calls, spread over time by our queue.

Total average: about [3] requests per minute. Peaks come only from first syncs and stay within our queue's limits.
```

## 7. Data we store and why

```text
Team data: Riot ID game name and tag, PUUID, platform, match data
needed for the statistics (per-player stats, role, champion, KDA, CS, vision, gold, objectives, and per-minute
frames for the early-game view), and the raw match JSON so new metrics can be derived without refetching.

Coach data: user accounts (name, email, password hash), organization and role, notes and goals entered by coaches.

Deletion: [describe here how a team is removed and how a player or a coach asks for their data to be deleted, and how fast.
The product does not have a team or player deletion feature yet; see the checklist before submitting.]
```

## 8. Aggregate dataset (anonymous)

```text
The aggregate dataset is separate from team data and contains no player identifiers:
- No PUUIDs, Riot IDs, display names or summoner names are stored in it.
- It stores, per game: platform, patch, queue, game length, the winning side, and for each participant the team side,
  role, champion and summary stats; objectives with their minute; and team gold per minute.
- Games from our own team syncs are read from the team database, never fetched again, and are stored in the aggregate
  form without player identifiers.
- The collector keeps player PUUIDs only in memory while it lists their match IDs; they are not written to the database.
- The product shows aggregate numbers only, with sample sizes; no single player from this dataset is ever shown.
```

## 9. Player consent (RSO) and public player data

```text
Today, player data is visible only to the coach's own organization. Read-only public player links exist in the
code but are switched off (a server flag) and stay off until Riot's RSO player opt-in is in place. When RSO is
added, a player must sign in with Riot and opt in before any data about them is shown outside the organization.
We do not show public player data before that.
```

## 10. Monetization

```text
[Choose the model before submitting. Example wording for a paid subscription:]
The product is offered to teams and coaching organizations as a paid subscription [price and billing period].
There is no advertising, no sale of data, and no paid access to any player data that Riot would not allow.
```

## 11. Demo URL and reviewer test instructions

```text
Demo URL: [https://your-domain.example]
The product is invite-only. Public sign-up is closed. To test it, we create a reviewer account for you with an
invite code; the login details are sent to you separately.

Suggested test steps for a reviewer:
1. Log in, open the team dashboard, and add a player by Riot ID (any public ranked player works; we recommend
   challenger-ladder players).
2. Wait for the first sync (the dashboard shows the sync status) and open the player's page: form, champion pool, early game.
3. Open Comp Lab: enter five champions per team and read the analysis and alternatives.
4. Open "What happens (similar games)" in Comp Lab: it shows aggregate counts with sample sizes.

The aggregate pages show the anonymised dataset only.
```

## 12. Contact

```text
Name: [your name]
Email: [your contact email]
Organization: [name, if any]
Privacy policy: [https://your-domain.example/privacy]
Terms: [https://your-domain.example/terms]
```

---

## What not to claim

- Do not say the tool is available publicly. It is invite-only.
- Do not say player data is shown publicly. It is not, until RSO is live.
- Do not say live or in-game features exist. They do not, and they are against Riot's policy.
- Do not promise a rate limit above what Riot grants. The numbers in field 6 are estimates.
