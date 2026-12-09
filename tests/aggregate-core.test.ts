import { describe, it, expect } from "vitest";
import { wilson, rateStat, patchOf, patchWindow, comparePatch, sourceLine } from "@/core/aggregate/stats";
import { objectiveOf, fromRiot, minuteOf, sideOf, type DtoParticipant } from "@/games/lol/aggregateMapping";
import { collapseFrames, goldByMinute } from "@/core/aggregate/record";

describe("Wilson interval", () => {
  it("matches the textbook value for 8 wins of 10 (95%)", () => {
    const w = wilson(8, 10);
    expect(w.rate).toBeCloseTo(0.8);
    expect(w.low).toBeCloseTo(0.4902, 3);
    expect(w.high).toBeCloseTo(0.9433, 3);
  });
  it("stays inside [0,1] at the extremes", () => {
    expect(wilson(0, 5).low).toBe(0);
    expect(wilson(5, 5).high).toBe(1);
    expect(wilson(0, 5).high).toBeGreaterThan(0);
  });
  it("is null with no games", () => {
    expect(wilson(0, 0)).toEqual({ rate: null, low: null, high: null });
  });
  it("narrows as the sample grows", () => {
    const small = wilson(15, 30);
    const big = wilson(150, 300);
    expect(big.high! - big.low!).toBeLessThan(small.high! - small.low!);
  });
});

describe("minimum sample", () => {
  it("hides a rate below the minimum and keeps the count", () => {
    const s = rateStat(10, 20, 30);
    expect(s.hidden).toBe(true);
    expect(s.n).toBe(20);
  });
  it("shows a rate at the minimum", () => {
    expect(rateStat(15, 30, 30).hidden).toBe(false);
    expect(rateStat(8, 15, 15).hidden).toBe(false);
  });
});

describe("patches", () => {
  it("reads major.minor from gameVersion", () => {
    expect(patchOf("16.23.1")).toBe("16.23");
    expect(patchOf("14.2.123.4567")).toBe("14.2");
    expect(patchOf("")).toBe("");
  });
  it("orders numerically (16.9 before 16.10)", () => {
    expect(comparePatch("16.10", "16.9")).toBeGreaterThan(0);
  });
  it("defaults to the newest two patches present", () => {
    expect(patchWindow(["16.22", "16.23", "16.21", "16.23", ""])).toEqual(["16.23", "16.22"]);
  });
  it("an explicit filter keeps only listed patches that exist", () => {
    expect(patchWindow(["16.22", "16.23", "16.21"], { only: ["16.21", "16.99"] })).toEqual(["16.21"]);
  });
  it("source line names the range", () => {
    expect(sourceLine(412, ["16.22", "16.23"])).toBe("Based on 412 high-elo games, patch 16.22–16.23");
    expect(sourceLine(30, ["16.23"])).toBe("Based on 30 high-elo games, patch 16.23");
  });
});

describe("objectives", () => {
  it("monster kills belong to the killer's side", () => {
    expect(objectiveOf({ type: "ELITE_MONSTER_KILL", monsterType: "DRAGON", killerSide: 200 })).toEqual({ type: "DRAGON", side: 200 });
    expect(objectiveOf({ type: "ELITE_MONSTER_KILL", monsterType: "RIFTHERALD", killerSide: 100 })).toEqual({ type: "HERALD", side: 100 });
    expect(objectiveOf({ type: "ELITE_MONSTER_KILL", monsterType: "HORDE", killerSide: 100 })).toEqual({ type: "GRUB", side: 100 });
    expect(objectiveOf({ type: "ELITE_MONSTER_KILL", monsterType: "BARON_NASHOR", killerSide: 200 })).toEqual({ type: "BARON", side: 200 });
  });
  it("a tower belongs to its owner: the other side took it", () => {
    expect(objectiveOf({ type: "BUILDING_KILL", buildingType: "TOWER_BUILDING", teamId: 100 })).toEqual({ type: "TOWER", side: 200 });
    expect(objectiveOf({ type: "BUILDING_KILL", buildingType: "INHIBITOR_BUILDING", teamId: 100 })).toBeNull();
  });
  it("unknown monsters are not kept", () => {
    expect(objectiveOf({ type: "ELITE_MONSTER_KILL", monsterType: "SOMETHING", killerSide: 100 })).toBeNull();
  });
});

describe("side and minute", () => {
  it("participants 1-5 are blue, 6-10 red", () => {
    expect(sideOf(1)).toBe(100);
    expect(sideOf(5)).toBe(100);
    expect(sideOf(6)).toBe(200);
  });
  it("frames at 60000 ms multiples map to minutes", () => {
    expect(minuteOf(0)).toBe(0);
    expect(minuteOf(300_000)).toBe(5);
  });
});

function dto(i: number, win: boolean): DtoParticipant & { role: string } {
  return {
    participantId: i,
    teamId: i <= 5 ? 100 : 200,
    win,
    championName: `Champ${i}`,
    kills: 1,
    deaths: 2,
    assists: 3,
    totalMinionsKilled: 150,
    neutralMinionsKilled: 10,
    goldEarned: 9000,
    totalDamageDealtToChampions: 15000,
    role: "MID",
  };
}

describe("fromRiot", () => {
  const parts = Array.from({ length: 10 }, (_, k) => dto(k + 1, k < 5));
  it("builds the winner and per-side participants without any player identifier", () => {
    const g = fromRiot({ gameVersion: "16.23.1", gameDuration: 1800, queueId: 420, participants: parts });
    expect(g.winnerSide).toBe(100);
    expect(g.participants).toHaveLength(10);
    expect(g.participants[0]).toMatchObject({ side: 100, cs: 160, characterKey: "Champ1", win: true });
    expect(JSON.stringify(g)).not.toMatch(/puuid/i);
    expect(g.hasTimeline).toBe(false);
  });
  it("sums frame gold per side and keeps the objectives", () => {
    const timeline = {
      events: [
        { type: "ELITE_MONSTER_KILL", timestamp: 300_000, killerId: 7, monsterType: "DRAGON" },
        { type: "BUILDING_KILL", timestamp: 600_000, teamId: 200, buildingType: "TOWER_BUILDING" },
        { type: "CHAMPION_KILL", timestamp: 100_000, killerId: 1 },
      ],
      frames: [
        { timestamp: 60_000, participantFrames: [1, 2, 6, 7].map((id) => ({ participantId: id, totalGold: 1000 + id })) },
        { timestamp: 120_000, participantFrames: [1, 6].map((id) => ({ participantId: id, totalGold: 2000 })) },
      ],
    };
    const g = fromRiot({ gameVersion: "16.23.1", gameDuration: 1800, queueId: 420, participants: parts, timeline });
    expect(g.hasTimeline).toBe(true);
    expect(g.events).toEqual([
      { type: "DRAGON", timestampMs: 300_000, side: 200 },
      { type: "TOWER", timestampMs: 600_000, side: 100 },
    ]);
    const byMin = goldByMinute(g.frames);
    expect(byMin.get(1)).toEqual({ blue: 1000 + 1 + 1002, red: 1006 + 1007 });
    expect(byMin.get(2)).toEqual({ blue: 2000, red: 2000 });
  });
  it("collapseFrames merges duplicates and sorts", () => {
    const out = collapseFrames([
      { minute: 2, side: 200, gold: 5 },
      { minute: 1, side: 100, gold: 1 },
      { minute: 1, side: 100, gold: 2 },
    ]);
    expect(out).toEqual([
      { minute: 1, side: 100, gold: 3 },
      { minute: 2, side: 200, gold: 5 },
    ]);
  });
});
