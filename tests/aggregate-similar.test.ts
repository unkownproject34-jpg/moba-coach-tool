import { describe, it, expect } from "vitest";
import { similarReport, observations, DUO_PAIRS, type SimGame, type SimQuery } from "@/core/aggregate/similar";

const CFG = { minSample: 30, minSampleDuo: 15 };

/** `n` games in which blue plays `blue` (role→champion) and red plays `red`; blue wins `blueWins` of them. */
function games(
  n: number,
  blueWins: number,
  blue: Record<string, string>,
  red: Record<string, string>,
  archetypes: Record<number, string | null> = { 100: "engage", 200: "poke" },
  prefix = "g",
): SimGame[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `${prefix}${i}`,
    patch: "16.23",
    archetypes,
    participants: [
      ...Object.entries(blue).map(([role, champion]) => ({ side: 100, role, champion, win: i < blueWins })),
      ...Object.entries(red).map(([role, champion]) => ({ side: 200, role, champion, win: i >= blueWins })),
    ],
  }));
}

const BLUE = { TOP: "Malphite", JUNGLE: "Sejuani", MID: "Ahri", BOT: "Jinx", SUPPORT: "Rell" };
const RED = { TOP: "Gwen", JUNGLE: "Viego", MID: "Zed", BOT: "Caitlyn", SUPPORT: "Thresh" };

describe("observations", () => {
  it("gives each side its own observation with the enemy archetype", () => {
    const obs = observations(games(1, 1, BLUE, RED));
    expect(obs).toHaveLength(2);
    expect(obs[0]).toMatchObject({ win: true, archetype: "engage", enemyArchetype: "poke" });
    expect(obs[1]).toMatchObject({ win: false, archetype: "poke", enemyArchetype: "engage" });
  });
});

describe("archetype level", () => {
  it("counts sides with our archetype and reports Wilson, not a prediction", () => {
    const q: SimQuery = { roles: {}, archetype: "engage" };
    const rep = similarReport(games(40, 24, BLUE, RED), q, CFG);
    const arch = rep.levels.find((l) => l.level === "archetype")!;
    expect(arch.items[0].label).toBe("engage");
    expect(arch.items[0].stat.n).toBe(40);
    expect(arch.items[0].stat.rate).toBeCloseTo(0.6);
    expect(arch.items[0].stat.low).toBeGreaterThan(0.4);
    expect(arch.items[0].stat.high).toBeLessThan(0.75);
  });
  it("filters on the enemy archetype when given", () => {
    const data = [...games(40, 24, BLUE, RED, { 100: "engage", 200: "poke" }, "a"), ...games(40, 10, BLUE, RED, { 100: "engage", 200: "engage" }, "b")];
    const rep = similarReport(data, { roles: {}, archetype: "engage", enemy: { roles: {}, archetype: "poke" } }, CFG);
    const arch = rep.levels.find((l) => l.level === "archetype")!;
    expect(arch.items[0].label).toBe("engage vs poke");
    expect(arch.items[0].stat.n).toBe(40);
  });
  it("says what input is missing instead of guessing", () => {
    const rep = similarReport(games(40, 24, BLUE, RED), { roles: {}, archetype: null }, CFG);
    expect(rep.levels.find((l) => l.level === "archetype")).toMatchObject({ missingInput: "archetype", items: [] });
  });
});

describe("minimum sample", () => {
  it("hides a stat below the minimum and reports not enough data", () => {
    const rep = similarReport(games(20, 12, BLUE, RED), { roles: {}, archetype: "engage" }, CFG);
    const arch = rep.levels.find((l) => l.level === "archetype")!;
    expect(arch.items).toHaveLength(0);
    expect(arch.notEnoughData).toBe(true);
  });
  it("duos use the lower minimum (15)", () => {
    const rep = similarReport(games(16, 9, BLUE, RED), { roles: { BOT: "Jinx", SUPPORT: "Rell" }, archetype: null }, CFG);
    const duo = rep.levels.find((l) => l.level === "duo")!;
    expect(duo.items).toHaveLength(1);
    expect(duo.items[0].label).toBe("Jinx (BOT) + Rell (SUPPORT)");
  });
  it("champion-in-archetype uses the full minimum (30)", () => {
    const rep = similarReport(games(20, 12, BLUE, RED), { roles: { BOT: "Jinx" }, archetype: "engage" }, CFG);
    expect(rep.levels.find((l) => l.level === "champion")!.notEnoughData).toBe(true);
  });
});

describe("duos", () => {
  it("only the four listed pairs exist", () => {
    expect(DUO_PAIRS).toEqual([
      ["BOT", "SUPPORT"],
      ["MID", "JUNGLE"],
      ["JUNGLE", "SUPPORT"],
      ["TOP", "JUNGLE"],
    ]);
  });
  it("counts a duo only when the same side plays both champions", () => {
    const mixed: SimGame[] = [
      ...games(15, 15, { BOT: "Jinx", SUPPORT: "Rell" }, RED, undefined, "x"),
      ...games(15, 0, { BOT: "Jinx", SUPPORT: "Thresh" }, RED, undefined, "y"),
    ];
    const rep = similarReport(mixed, { roles: { BOT: "Jinx", SUPPORT: "Rell" }, archetype: null }, CFG);
    const duo = rep.levels.find((l) => l.level === "duo")!;
    expect(duo.items[0].stat.n).toBe(15);
    expect(duo.items[0].stat.rate).toBe(1);
  });
});

describe("lane matchups", () => {
  it("needs enemy picks; without them the level says so", () => {
    const rep = similarReport(games(40, 20, BLUE, RED), { roles: { MID: "Ahri" }, archetype: null }, CFG);
    expect(rep.levels.find((l) => l.level === "matchup")).toMatchObject({ missingInput: "enemy", items: [] });
  });
  it("counts the same-role pair against the enemy champion", () => {
    const rep = similarReport(
      games(16, 16, BLUE, RED),
      { roles: { MID: "Ahri", BOT: "Jinx" }, archetype: null, enemy: { roles: { MID: "Zed", BOT: "Caitlyn" }, archetype: null } },
      CFG,
    );
    const m = rep.levels.find((l) => l.level === "matchup")!;
    expect(m.items.map((i) => i.label)).toEqual(["MID: Ahri vs Zed", "BOT: Jinx vs Caitlyn"]);
    expect(m.items[0].stat.rate).toBe(1);
  });
});

describe("champion inside the archetype", () => {
  it("needs our archetype", () => {
    const rep = similarReport(games(40, 20, BLUE, RED), { roles: { MID: "Ahri" }, archetype: null }, CFG);
    expect(rep.levels.find((l) => l.level === "champion")).toMatchObject({ missingInput: "archetype" });
  });
  it("counts our champion in its role on a side of our archetype", () => {
    const rep = similarReport(games(40, 20, BLUE, RED), { roles: { MID: "Ahri" }, archetype: "engage" }, CFG);
    const c = rep.levels.find((l) => l.level === "champion")!;
    expect(c.items[0]).toMatchObject({ label: "Ahri (MID) in engage" });
    expect(c.items[0].stat.n).toBe(40);
  });
});

describe("report metadata", () => {
  it("counts the dataset games and lists the patches used", () => {
    const rep = similarReport(games(5, 3, BLUE, RED), { roles: {}, archetype: null }, CFG);
    expect(rep.gamesInDataset).toBe(5);
    expect(rep.patches).toEqual(["16.23"]);
  });
  it("is deterministic for the same input", () => {
    const d = games(40, 20, BLUE, RED);
    const q: SimQuery = { roles: { MID: "Ahri" }, archetype: "engage" };
    expect(similarReport(d, q, CFG)).toEqual(similarReport(d, q, CFG));
  });
});
