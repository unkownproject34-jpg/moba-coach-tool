import { describe, expect, it } from "vitest";
import { playerWhatsNew, rollVisit, type WhatsNewConfig } from "@/core/analytics/whatsNew";
import { isSyncDue, needsNameRefresh } from "@/core/schedule";
import { analysisConfig } from "@/core/config";
import type { PlayerGame } from "@/core/types";

const NOW = new Date("2026-12-09T12:00:00Z");
const DAY = 86_400_000;
const HOUR = 3_600_000;
const SINCE = new Date(NOW.getTime() - DAY); // last visit: yesterday

const cfg: WhatsNewConfig = {
  form: analysisConfig.form,
  earlyCutoffMinutes: 15,
  newChampionLookbackDays: 30,
  lateSyncGraceDays: 2,
  earlySpike: { minNewGames: 2, minBaselineGames: 5, ratio: 1.5, minDiff: 0.75, baselineDays: 30 },
};

let seq = 0;
/** daysAgo = when played; storedHoursAgo = when our sync stored it (default: right after playing). */
function game(p: Partial<PlayerGame> & { daysAgo?: number; storedHoursAgo?: number }): PlayerGame {
  const startedAt = new Date(NOW.getTime() - (p.daysAgo ?? 3) * DAY);
  const storedAt = p.storedHoursAgo !== undefined ? new Date(NOW.getTime() - p.storedHoursAgo * HOUR) : new Date(startedAt.getTime() + HOUR);
  return {
    matchId: `TR1_${seq++}`,
    startedAt,
    durationSec: 1800,
    win: true,
    role: "MID",
    characterKey: "Ahri",
    kills: 5,
    deaths: 2,
    assists: 5,
    cs: 240,
    visionScore: 20,
    deathsTimeline: [],
    storedAt,
    ...p,
  };
}
const fresh = (p: Partial<PlayerGame> = {}) => game({ daysAgo: 0.5, ...p });

describe("playerWhatsNew", () => {
  it("reports nothing when no game was stored after the last visit", () => {
    const r = playerWhatsNew([game({}), game({ daysAgo: 5 })], [], SINCE, NOW, cfg);
    expect(r.hasNews).toBe(false);
    expect(r.newGames.count).toBe(0);
    expect(r.newChampions).toEqual([]);
  });

  it("counts new games by storage time, so a late-synced older game is still new", () => {
    const late = game({ daysAgo: 2, storedHoursAgo: 2, win: false }); // played before the visit, synced after
    const r = playerWhatsNew([fresh(), late, game({})], [], SINCE, NOW, cfg);
    expect(r.newGames.count).toBe(2);
    expect(r.newGames.wins).toBe(1);
    expect(r.newGames.losses).toBe(1);
    expect(r.newGames.games[0].matchId).toBe(r.newGames.games.find((g) => g.win)!.matchId); // newest first
    expect(r.hasNews).toBe(true);
  });

  it("treats old games stored after the visit (bulk first sync) as history, not news", () => {
    const bulk = [game({ daysAgo: 20, storedHoursAgo: 1, characterKey: "Azir" }), game({ daysAgo: 9, storedHoursAgo: 1 })];
    const r = playerWhatsNew([...bulk, fresh({ characterKey: "Azir" })], [], SINCE, NOW, cfg);
    expect(r.newGames.count).toBe(1);
    expect(r.newChampions).toEqual([]); // Azir is in the (late-synced) history
  });

  it("flags champions not played in the lookback window before the visit", () => {
    const games = [
      fresh({ characterKey: "Azir" }),
      fresh({ characterKey: "Azir", win: false }),
      fresh({ characterKey: "Ahri" }),
      fresh({ characterKey: "Syndra" }), // played 40 days ago only → new again
      game({ characterKey: "Ahri", daysAgo: 4 }),
      game({ characterKey: "Syndra", daysAgo: 40 }),
    ];
    const r = playerWhatsNew(games, [], SINCE, NOW, cfg);
    expect(r.newChampions).toEqual([
      { characterKey: "Azir", games: 2, wins: 1 },
      { characterKey: "Syndra", games: 1, wins: 1 },
    ]);
  });

  it("reports a form drop that appeared after the visit, and a recovery", () => {
    // baseline (days 7–37 ago): 8 wins; recent: before the visit 2 losses, after it 2 more losses
    const baseline = Array.from({ length: 8 }, (_, i) => game({ daysAgo: 10 + i }));
    const before = [game({ daysAgo: 3, win: false }), game({ daysAgo: 2, win: false })];
    const after = [fresh({ win: false })];
    const r = playerWhatsNew([...baseline, ...before, ...after], [], SINCE, NOW, cfg);
    expect(r.form.newDrops).toContain("winRate");
    expect(r.form.recovered).toEqual([]);

    // the reverse: drop known before the visit, wins since then pull it back
    const losses = [0, 1, 2].map((i) => game({ daysAgo: 2 + i * 0.5, win: false, storedHoursAgo: 30 + i }));
    const wins = Array.from({ length: 6 }, () => fresh({ win: true }));
    const mixedBase = baseline.map((g, i) => ({ ...g, win: i >= 2 })); // 75% baseline
    const r2 = playerWhatsNew([...mixedBase, ...losses, ...wins], [], SINCE, NOW, cfg);
    expect(r2.form.recovered).toContain("winRate");
    expect(r2.form.newDrops).not.toContain("winRate");
  });

  it("shows goal progress that moved and marks newly achieved goals", () => {
    const weekStart = new Date(NOW.getTime() - 2 * DAY);
    const goals = [
      { id: "g1", metric: "GAMES_TOTAL" as const, target: 3, weekStart },
      { id: "g2", metric: "GAMES_ON_CHARACTER" as const, characterKey: "Zed", target: 5, weekStart },
    ];
    const games = [game({ daysAgo: 1.5 }), game({ daysAgo: 1.2 }), fresh()];
    const r = playerWhatsNew(games, goals, SINCE, NOW, cfg);
    expect(r.goals).toHaveLength(1); // Zed goal did not move
    expect(r.goals[0]).toMatchObject({ goalId: "g1", newlyAchieved: true });
    expect(r.goals[0].before.value).toBe(2);
    expect(r.goals[0].after.value).toBe(3);
  });

  it("detects an early-death spike against the player's own baseline", () => {
    const d = (n: number) => Array.from({ length: n }, (_, i) => ({ timestampMs: (3 + i) * 60_000, solo: true }));
    const baseline = Array.from({ length: 6 }, (_, i) => game({ daysAgo: 2 + i, deathsTimeline: d(1) }));
    const spiky = [fresh({ deathsTimeline: d(3) }), fresh({ deathsTimeline: d(2) })];
    const r = playerWhatsNew([...baseline, ...spiky], [], SINCE, NOW, cfg);
    expect(r.earlySpike).toEqual({ newAvg: 2.5, baselineAvg: 1, newGames: 2 });

    // a single bad game is not a spike
    const r2 = playerWhatsNew([...baseline, spiky[0]], [], SINCE, NOW, cfg);
    expect(r2.earlySpike).toBeNull();
    // games without timeline are ignored
    const r3 = playerWhatsNew([...baseline, fresh({ deathsTimeline: null }), fresh({ deathsTimeline: null })], [], SINCE, NOW, cfg);
    expect(r3.earlySpike).toBeNull();
  });
});

describe("rollVisit", () => {
  const gap = 30 * 60_000;
  const first = 7 * DAY;
  it("first visit shows the last week", () => {
    expect(rollVisit({ lastVisitAt: null, seenAt: null }, NOW, gap, first)).toEqual({
      lastVisitAt: NOW,
      seenAt: new Date(NOW.getTime() - first),
    });
  });
  it("reloads within a visit keep the baseline", () => {
    const seen = new Date(NOW.getTime() - DAY);
    const r = rollVisit({ lastVisitAt: new Date(NOW.getTime() - 10 * 60_000), seenAt: seen }, NOW, gap, first);
    expect(r.seenAt).toBe(seen);
  });
  it("a new visit moves the baseline to the previous visit", () => {
    const last = new Date(NOW.getTime() - 5 * HOUR);
    const r = rollVisit({ lastVisitAt: last, seenAt: new Date(NOW.getTime() - DAY) }, NOW, gap, first);
    expect(r.seenAt).toBe(last);
    expect(r.lastVisitAt).toBe(NOW);
  });
});

describe("scheduler rules", () => {
  const interval = 30 * 60_000;
  const job = (status: string, minAgo: number) => ({
    status,
    createdAt: new Date(NOW.getTime() - (minAgo + 5) * 60_000),
    finishedAt: status === "queued" || status === "running" ? null : new Date(NOW.getTime() - minAgo * 60_000),
  });
  it("syncs teams that never synced or whose last job is older than the interval", () => {
    expect(isSyncDue({ memberCount: 5, lastJob: null }, NOW, interval)).toBe(true);
    expect(isSyncDue({ memberCount: 5, lastJob: job("done", 31) }, NOW, interval)).toBe(true);
    expect(isSyncDue({ memberCount: 5, lastJob: job("error", 45) }, NOW, interval)).toBe(true);
    // cut off by a restart: resume at once
    expect(isSyncDue({ memberCount: 5, lastJob: { ...job("error", 0), error: "INTERRUPTED" } }, NOW, interval)).toBe(true);
  });
  it("skips empty teams, running jobs and recent syncs", () => {
    expect(isSyncDue({ memberCount: 0, lastJob: null }, NOW, interval)).toBe(false);
    expect(isSyncDue({ memberCount: 5, lastJob: job("running", 0) }, NOW, interval)).toBe(false);
    expect(isSyncDue({ memberCount: 5, lastJob: job("done", 10) }, NOW, interval)).toBe(false);
  });
  it("refreshes Riot IDs at most every N hours", () => {
    expect(needsNameRefresh(null, NOW, 12 * HOUR)).toBe(true);
    expect(needsNameRefresh(new Date(NOW.getTime() - 13 * HOUR), NOW, 12 * HOUR)).toBe(true);
    expect(needsNameRefresh(new Date(NOW.getTime() - HOUR), NOW, 12 * HOUR)).toBe(false);
  });
});
