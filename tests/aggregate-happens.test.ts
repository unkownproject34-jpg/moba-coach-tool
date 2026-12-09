import { describe, it, expect } from "vitest";
import {
  goldCurve,
  winByLength,
  lengthBucket,
  firstObjectives,
  comebackThrow,
  objectiveOrderInWins,
  teamInternal,
  type HappensSide,
  type HappensConfig,
} from "@/core/aggregate/happens";

const CFG: HappensConfig = {
  minSample: 3,
  goldMinutes: [5, 10, 15],
  earlyMaxSec: 25 * 60,
  lateMinSec: 35 * 60,
  comebackGold: 1000,
  firstAtMinute: 15,
};

const side = (over: Partial<HappensSide>): HappensSide => ({
  gameId: "g",
  win: true,
  durationSec: 30 * 60,
  goldDiff: {},
  events: [],
  ...over,
});

describe("gold curve", () => {
  it("averages wins and losses separately per minute", () => {
    const games = [
      side({ win: true, goldDiff: { 5: 500, 10: 1000 } }),
      side({ win: true, goldDiff: { 5: 1500, 10: 2000 } }),
      side({ win: false, goldDiff: { 5: -800, 10: -1200 } }),
    ];
    const c = goldCurve(games, CFG);
    expect(c.wins[0]).toMatchObject({ minute: 5, n: 2, avgDiff: 1000 });
    expect(c.losses[0]).toMatchObject({ n: 1, avgDiff: -800, hidden: true });
    expect(c.wins[2]).toMatchObject({ n: 0, avgDiff: null });
  });
  it("hides a minute below the minimum sample", () => {
    const c = goldCurve([side({ goldDiff: { 5: 100 } })], CFG);
    expect(c.wins[0].hidden).toBe(true);
  });
});

describe("length buckets", () => {
  it("classifies early, mid and late", () => {
    expect(lengthBucket(20 * 60, CFG)).toBe("early");
    expect(lengthBucket(30 * 60, CFG)).toBe("mid");
    expect(lengthBucket(36 * 60, CFG)).toBe("late");
  });
  it("win rate per bucket with n", () => {
    const games = [
      side({ durationSec: 20 * 60, win: true }),
      side({ durationSec: 21 * 60, win: true }),
      side({ durationSec: 22 * 60, win: true }),
      side({ durationSec: 40 * 60, win: false }),
    ];
    const b = winByLength(games, CFG);
    expect(b.find((x) => x.bucket === "early")!.stat).toMatchObject({ n: 3, wins: 3, rate: 1 });
    expect(b.find((x) => x.bucket === "late")!.stat).toMatchObject({ n: 1, wins: 0 });
    expect(b.find((x) => x.bucket === "mid")!.stat.n).toBe(0);
  });
});

describe("first objectives", () => {
  it("rate of our first and average time, separately for wins and losses", () => {
    const games = [
      side({ win: true, events: [{ type: "DRAGON", timeSec: 300, mine: true }] }),
      side({ win: true, events: [{ type: "DRAGON", timeSec: 420, mine: true }] }),
      side({ win: true, events: [{ type: "DRAGON", timeSec: 360, mine: false }] }),
      side({ win: false, events: [{ type: "DRAGON", timeSec: 500, mine: false }] }),
    ];
    const dragon = firstObjectives(games, CFG).find((f) => f.key === "DRAGON")!;
    expect(dragon.wins.stat).toMatchObject({ n: 3, wins: 2 });
    expect(dragon.wins.avgTimeSec).toBe(360);
    expect(dragon.losses.stat).toMatchObject({ n: 1, wins: 0 });
    expect(dragon.losses.avgTimeSec).toBeNull();
  });
  it("uses the first of a group (herald or grub) only", () => {
    const g = side({
      events: [
        { type: "GRUB", timeSec: 200, mine: true },
        { type: "HERALD", timeSec: 600, mine: false },
      ],
    });
    const hg = firstObjectives([g], CFG).find((f) => f.key === "HERALD/GRUB")!;
    expect(hg.wins.stat.n).toBe(1);
    expect(hg.wins.stat.wins).toBe(1);
    expect(hg.wins.avgTimeSec).toBe(200);
  });
});

describe("comeback and throw", () => {
  it("comeback = wins among sides behind at 15; throw = losses among sides ahead", () => {
    const games = [
      side({ win: true, goldDiff: { 15: -1500 } }),
      side({ win: false, goldDiff: { 15: -2000 } }),
      side({ win: false, goldDiff: { 15: 1200 } }),
      side({ win: true, goldDiff: { 15: 1600 } }),
      side({ win: true, goldDiff: { 15: 300 } }),
    ];
    const r = comebackThrow(games, CFG);
    expect(r.comeback).toMatchObject({ n: 2, wins: 1, rate: 0.5 });
    expect(r.throws).toMatchObject({ n: 2, wins: 1, rate: 0.5 });
    expect(r.behindAt15.n).toBe(2);
  });
  it("games with no 15-minute frame are not counted", () => {
    expect(comebackThrow([side({ goldDiff: { 10: -5000 } })], CFG).behindAt15.n).toBe(0);
  });
});

describe("objective order in wins", () => {
  it("counts the first three kinds in time order and reports each share", () => {
    const wins = [
      side({ events: [{ type: "DRAGON", timeSec: 300, mine: true }, { type: "TOWER", timeSec: 500, mine: true }, { type: "HERALD", timeSec: 700, mine: true }] }),
      side({ events: [{ type: "DRAGON", timeSec: 310, mine: true }, { type: "TOWER", timeSec: 520, mine: true }, { type: "HERALD", timeSec: 720, mine: true }] }),
      side({ events: [{ type: "DRAGON", timeSec: 280, mine: true }, { type: "TOWER", timeSec: 900, mine: true }, { type: "BARON", timeSec: 1100, mine: true }] }),
      side({ events: [{ type: "TOWER", timeSec: 200, mine: true }, { type: "DRAGON", timeSec: 400, mine: true }] }),
      side({ win: false, events: [{ type: "BARON", timeSec: 100, mine: true }] }),
    ];
    const o = objectiveOrderInWins(wins, CFG);
    expect(o[0]).toMatchObject({ sequence: "DRAGON > TOWER > HERALD", count: 2 });
    expect(o.map((x) => x.sequence)).toContain("TOWER > DRAGON");
    expect(o[0].stat).toMatchObject({ n: 4, wins: 2 });
    expect(o.some((x) => x.sequence === "BARON")).toBe(false);
  });
});

describe("team-internal", () => {
  const comp = { MID: "Ahri", BOT: "Jinx", SUPPORT: "Rell" };
  it("counts games where two or more tracked players of ours played the comp's champions on one side", () => {
    const matches = [
      {
        matchId: "m1",
        side: 100,
        win: true,
        players: [
          { playerId: "p1", role: "MID", champion: "Ahri", side: 100 },
          { playerId: "p2", role: "BOT", champion: "Jinx", side: 100 },
        ],
      },
      { matchId: "m2", side: 100, win: false, players: [{ playerId: "p1", role: "MID", champion: "Ahri", side: 100 }] },
      {
        matchId: "m3",
        side: 100,
        win: false,
        players: [
          { playerId: null, role: "MID", champion: "Ahri", side: 100 },
          { playerId: "p3", role: "SUPPORT", champion: "Rell", side: 100 },
        ],
      },
    ];
    const r = teamInternal(matches, comp, 1);
    expect(r.stat).toMatchObject({ n: 1, wins: 1 });
  });
  it("the same player twice does not count as two players", () => {
    const m = [
      {
        matchId: "x",
        side: 100,
        win: true,
        players: [
          { playerId: "p1", role: "MID", champion: "Ahri", side: 100 },
          { playerId: "p1", role: "BOT", champion: "Jinx", side: 100 },
        ],
      },
    ];
    expect(teamInternal(m, comp, 1).stat.n).toBe(0);
  });
});
