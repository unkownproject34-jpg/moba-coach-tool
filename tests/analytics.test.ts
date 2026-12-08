import { describe, expect, it } from "vitest";
import { championPool, earlyGame, formTracking, goalProgress, summarize, weekStart } from "@/core/analytics";
import { analysisConfig } from "@/core/config";
import type { PlayerGame } from "@/core/types";

const NOW = new Date("2026-12-08T12:00:00Z");
const DAY = 86_400_000;
let seq = 0;
function game(p: Partial<PlayerGame> & { daysAgo?: number }): PlayerGame {
  return {
    matchId: `TR1_${seq++}`,
    startedAt: new Date(NOW.getTime() - (p.daysAgo ?? 1) * DAY),
    durationSec: 1800,
    win: true,
    role: "SUPPORT",
    characterKey: "Rell",
    kills: 2,
    deaths: 2,
    assists: 10,
    cs: 60,
    visionScore: 60,
    deathsTimeline: [],
    ...p,
  };
}

describe("summarize", () => {
  it("computes KDA, CS/min, win rate and roles", () => {
    const s = summarize([game({ win: true }), game({ win: false, deaths: 0, role: "MID" })]);
    expect(s.games).toBe(2);
    expect(s.winRate).toBe(0.5);
    expect(s.kda).toBeCloseTo((4 + 20) / 2);
    expect(s.csPerMin).toBeCloseTo(120 / 60);
    expect(s.visionAvg).toBe(60);
    expect(s.roles.map((r) => r.role).sort()).toEqual(["MID", "SUPPORT"]);
  });
  it("handles empty input", () => {
    const s = summarize([]);
    expect(s.winRate).toBeNull();
    expect(s.kda).toBeNull();
    expect(s.csPerMin).toBeNull();
  });
});

describe("championPool", () => {
  it("applies games, win-rate and day thresholds", () => {
    const games = [
      ...Array.from({ length: 10 }, (_, i) => game({ characterKey: "Rell", win: i < 6 })), // 60%
      ...Array.from({ length: 12 }, (_, i) => game({ characterKey: "Nautilus", win: i < 5 })), // 42%
      ...Array.from({ length: 9 }, () => game({ characterKey: "Rakan" })), // 100% but 9 games
      ...Array.from({ length: 15 }, () => game({ characterKey: "Leona", daysAgo: 40 })), // too old
    ];
    const pool = championPool(games, { minGames: 10, minWinRate: 0.5, days: 30 }, NOW);
    expect(pool.filter((p) => p.inPool).map((p) => p.characterKey)).toEqual(["Rell"]);
    expect(pool.find((p) => p.characterKey === "Leona")).toBeUndefined();
    const lenient = championPool(games, { minGames: 5, minWinRate: 0.4, days: 30 }, NOW);
    expect(lenient.filter((p) => p.inPool).length).toBe(3);
  });
});

describe("formTracking", () => {
  const cfg = analysisConfig.form;
  it("flags a clear win-rate drop", () => {
    const games = [
      ...Array.from({ length: 5 }, () => game({ daysAgo: 2, win: false })),
      ...Array.from({ length: 10 }, () => game({ daysAgo: 15, win: true })),
    ];
    const f = formTracking(games, cfg, NOW);
    expect(f.enoughData).toBe(true);
    expect(f.drops.map((d) => d.metric)).toContain("winRate");
  });
  it("does not warn without enough data or when stable", () => {
    expect(formTracking([game({ daysAgo: 2, win: false })], cfg, NOW).drops).toEqual([]);
    const stable = [
      ...Array.from({ length: 5 }, () => game({ daysAgo: 2 })),
      ...Array.from({ length: 10 }, () => game({ daysAgo: 20 })),
    ];
    expect(formTracking(stable, cfg, NOW).drops).toEqual([]);
  });
  it("excludes games older than 37 days from the baseline", () => {
    const f = formTracking([game({ daysAgo: 38 }), game({ daysAgo: 36 })], cfg, NOW);
    expect(f.baseline.games).toBe(1);
  });
});

describe("earlyGame", () => {
  it("buckets deaths before 15:00 by minute", () => {
    const games = [
      game({ deathsTimeline: [{ timestampMs: 3 * 60_000 + 5, solo: true }, { timestampMs: 16 * 60_000, solo: false }] }),
      game({ deathsTimeline: [{ timestampMs: 7 * 60_000, solo: false }] }),
      game({ deathsTimeline: [] }),
      game({ deathsTimeline: null }), // no timeline: excluded
    ];
    const e = earlyGame(games, 15);
    expect(e.games).toBe(3);
    expect(e.deaths).toBe(2);
    expect(e.soloDeaths).toBe(1);
    expect(e.byMinute[3]).toBe(1);
    expect(e.byMinute[7]).toBe(1);
    expect(e.avgDeaths).toBeCloseTo(2 / 3);
    expect(e.gamesWithDeathRate).toBeCloseTo(2 / 3);
    expect(e.avgFirstDeathMs).toBeCloseTo((3 * 60_000 + 5 + 7 * 60_000) / 2);
  });
});

describe("weekly goals", () => {
  it("computes Monday 00:00 in UTC+3", () => {
    // Tuesday 2026-12-08 12:00Z → Monday 2026-12-07 00:00 +03:00 = 2026-12-06 21:00Z
    expect(weekStart(NOW, 180).toISOString()).toBe("2026-12-06T21:00:00.000Z");
    // Sunday 22:00Z is already Monday 01:00 local
    expect(weekStart(new Date("2026-12-13T22:00:00Z"), 180).toISOString()).toBe("2026-12-13T21:00:00.000Z");
  });
  it("tracks games on a champion within the week", () => {
    const ws = weekStart(NOW, 180);
    const games = [
      game({ daysAgo: 0.5, characterKey: "Rell" }),
      game({ daysAgo: 0.6, characterKey: "rell" }),
      game({ daysAgo: 0.7, characterKey: "Nautilus" }),
      game({ daysAgo: 5, characterKey: "Rell" }), // last week
    ];
    const p = goalProgress({ metric: "GAMES_ON_CHARACTER", characterKey: "Rell", target: 15, weekStart: ws }, games);
    expect(p.value).toBe(2);
    expect(p.ratio).toBeCloseTo(2 / 15);
    expect(p.achieved).toBe(false);
  });
  it("treats early deaths as lower-is-better", () => {
    const ws = weekStart(NOW, 180);
    const games = [game({ daysAgo: 0.5, deathsTimeline: [{ timestampMs: 60_000, solo: true }] }), game({ daysAgo: 0.5 })];
    const p = goalProgress({ metric: "AVG_EARLY_DEATHS", target: 1, weekStart: ws }, games);
    expect(p.value).toBe(0.5);
    expect(p.lowerIsBetter).toBe(true);
    expect(p.achieved).toBe(true);
  });
});
