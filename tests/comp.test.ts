import { describe, expect, it } from "vitest";
import { CHAMPION_SEED, parseSeedRow } from "@/games/lol/championSeed";
import { analyzeComp } from "@/core/comp/analyze";
import { comfortLabel, roleCandidates, roleMismatch } from "@/core/comp/comfort";
import { generateAlternatives } from "@/core/comp/alternatives";
import { DRAFT_ORDER, draftView, nextPickOptions } from "@/core/comp/draft";
import type { AttrMap, CharacterHistory, Pick, PlayerPool } from "@/core/comp/types";
import { ROLES, type Role } from "@/core/types";

const attrs: AttrMap = Object.fromEntries(CHAMPION_SEED.map((s) => [s.key, { ...s, source: "seed", needsReview: false }]));
const comp = (keys: string[]): Pick[] => keys.map((key, i) => ({ role: ROLES[i], key }));
const T = { minGames: 10, minWinRate: 0.5, days: 30 };

function h(key: string, games: number, wr: number, roles: Role[] = [], games90 = games): CharacterHistory {
  return { key, games, wins: Math.round(games * wr), kda: 3, games90, wins90: Math.round(games90 * wr), kda90: 3, roles };
}
function pool(role: Role, history: CharacterHistory[]): PlayerPool {
  return { playerId: role, displayName: `${role}#TR1`, role, history };
}

describe("seed", () => {
  it("covers many champions with valid rows", () => {
    expect(CHAMPION_SEED.length).toBeGreaterThan(160);
    expect(() => parseSeedRow("X", "AD M M T 12345")).toThrow();
    expect(attrs.Rell).toMatchObject({ damageType: "AP", rangeType: "MELEE", roles: ["SUPPORT", "JUNGLE"], engage: 3 });
  });
});

describe("archetype detection", () => {
  const cases: [string, string[], string[]][] = [
    ["engage", ["Malphite", "Sejuani", "Orianna", "MissFortune", "Leona"], ["engage", "teamfight"]],
    ["poke", ["Jayce", "Nidalee", "Xerath", "Ezreal", "Karma"], ["poke"]],
    ["protect", ["Shen", "Ivern", "Orianna", "Jinx", "Lulu"], ["protect"]],
    ["split", ["Fiora", "Graves", "TwistedFate", "Ezreal", "Janna"], ["split"]],
    ["pick", ["Camille", "Elise", "Ahri", "Varus", "Thresh"], ["pick"]],
  ];
  for (const [name, keys, expected] of cases) {
    it(`detects ${name}`, () => {
      const a = analyzeComp(comp(keys), attrs);
      expect(expected).toContain(a.primary);
    });
  }
  it("reports a secondary archetype for hybrid comps", () => {
    const a = analyzeComp(comp(["Malphite", "Sejuani", "Orianna", "MissFortune", "Leona"]), attrs);
    expect([a.primary, a.secondary].sort()).toEqual(["engage", "teamfight"]);
  });
  it("handles partial comps and empty input", () => {
    expect(analyzeComp([], attrs).primary).toBeNull();
    const a = analyzeComp(comp(["Ornn", "Sejuani"]), attrs);
    expect(a.complete).toBe(false);
    expect(a.flags.find((f) => f.code === "NO_PEEL")).toBeUndefined();
  });
});

describe("red flags", () => {
  const codes = (keys: string[]) => analyzeComp(comp(keys), attrs).flags.map((f) => f.code);
  it("full AD / full AP", () => {
    expect(codes(["Darius", "LeeSin", "Zed", "Draven", "Pyke"])).toContain("FULL_AD");
    expect(codes(["Chogath", "Diana", "Syndra", "Brand", "Lux"])).toContain("FULL_AP");
  });
  it("no frontline / no engage", () => {
    const c = codes(["Jayce", "Nidalee", "Xerath", "Ezreal", "Karma"]);
    expect(c).toContain("NO_FRONTLINE");
    expect(c).toContain("NO_ENGAGE");
  });
  it("all late game", () => {
    expect(codes(["Kayle", "Kindred", "Kassadin", "Jinx", "Yuumi"])).toContain("ALL_LATE");
  });
  it("a balanced comp has no high-severity flags", () => {
    const a = analyzeComp(comp(["Ornn", "Sejuani", "Orianna", "Jinx", "Nautilus"]), attrs);
    expect(a.flags.filter((f) => f.severity === "high")).toEqual([]);
  });
  it("flags unreviewed champions", () => {
    const a = analyzeComp(comp(["Ornn", "Sejuani", "Orianna", "Jinx", "BrandNewChamp"]), attrs);
    expect(a.flags.find((f) => f.code === "UNREVIEWED")?.vars?.champs).toEqual(["BrandNewChamp"]);
  });
});

describe("comfort and pool filtering", () => {
  it("labels comfort levels", () => {
    expect(comfortLabel(h("Rell", 25, 0.6), T)).toBe("main");
    expect(comfortLabel(h("Rell", 12, 0.55), T)).toBe("comfortable");
    expect(comfortLabel(h("Rell", 12, 0.4), T)).toBe("playable"); // enough games, losing
    expect(comfortLabel(h("Rell", 1, 1, [], 3), T)).toBe("playable");
    expect(comfortLabel(h("Rell", 1, 1, [], 1), T)).toBe("none");
    expect(comfortLabel(undefined, T)).toBe("none");
  });
  it("filters by comfort, role and exclusions; includes playable on request", () => {
    const p = pool("SUPPORT", [h("Rell", 25, 0.6), h("Nautilus", 12, 0.6), h("Thresh", 4, 0.5, [], 4), h("Jinx", 30, 0.7)]);
    const keys = (inc: boolean, ex: string[] = []) =>
      roleCandidates(p, "SUPPORT", attrs, T, inc, new Set(ex)).map((c) => c.key);
    expect(keys(false)).toEqual(["Rell", "Nautilus"]); // Jinx is not a support and never played there
    expect(keys(true)).toEqual(["Rell", "Nautilus", "Thresh"]);
    expect(keys(true, ["rell"])).toEqual(["Nautilus", "Thresh"]);
  });
  it("allows an off-role character the player has actually played in that role", () => {
    const p = pool("SUPPORT", [h("Jinx", 30, 0.7, ["SUPPORT"])]);
    expect(roleCandidates(p, "SUPPORT", attrs, T, false, new Set()).map((c) => c.key)).toEqual(["Jinx"]);
  });
});

describe("alternatives", () => {
  const planned = comp(["Fiora", "Graves", "Ahri", "Ezreal", "Janna"]); // no frontline, no engage
  const pools: PlayerPool[] = [
    pool("TOP", [h("Fiora", 25, 0.6), h("Ornn", 15, 0.6), h("KSante", 12, 0.55), h("Gragas", 12, 0.55)]),
    pool("JUNGLE", [h("Graves", 25, 0.6), h("Sejuani", 14, 0.57), h("Gragas", 20, 0.6)]),
    pool("MID", [h("Ahri", 22, 0.6), h("Orianna", 12, 0.6)]),
    pool("BOT", [h("Ezreal", 22, 0.55), h("Jinx", 15, 0.6)]),
    pool("SUPPORT", [h("Janna", 20, 0.6), h("Leona", 12, 0.6), h("Rell", 11, 0.55)]),
  ];
  const base = { planned, attrs, pools, thresholds: T, includePlayable: false, locked: [] as Role[] };

  it("returns 2–3 alternatives that fix red flags using only pool champions", () => {
    const r = generateAlternatives(base);
    expect(r.alternatives.length).toBeGreaterThanOrEqual(2);
    expect(r.alternatives.length).toBeLessThanOrEqual(3);
    const poolKeys = new Set(pools.flatMap((p) => p.history.map((x) => `${p.role}:${x.key}`)));
    for (const alt of r.alternatives) {
      for (const s of alt.swaps) expect(poolKeys.has(`${s.role}:${s.to}`)).toBe(true);
      expect(alt.swaps.length).toBeGreaterThan(0);
      expect(alt.swaps.length).toBeLessThanOrEqual(2);
      expect(alt.score.parts.reduce((s, p) => s + p.weight, 0)).toBeCloseTo(1);
    }
    expect(r.alternatives[0].improvements.some((m) => m.code === "FLAG_FIXED")).toBe(true);
    expect(r.alternatives[0].scoreDelta).toBeGreaterThan(0);
  });

  it("never swaps locked roles", () => {
    const r = generateAlternatives({ ...base, locked: ["TOP", "JUNGLE", "MID"] });
    for (const alt of r.alternatives) for (const s of alt.swaps) expect(["BOT", "SUPPORT"]).toContain(s.role);
  });

  it("does not duplicate a flex champion across roles", () => {
    // Gragas is in both the top and jungle pools
    const r = generateAlternatives({ ...base, count: 3, maxSwaps: 2 });
    for (const alt of r.alternatives) {
      const keys = alt.picks.map((p) => p.key);
      expect(new Set(keys).size).toBe(5);
    }
  });

  it("notes players with fewer than 3 pool champions and still works", () => {
    const thin = pools.map((p) => (p.role === "MID" ? pool("MID", [h("Ahri", 22, 0.6)]) : p));
    const r = generateAlternatives({ ...base, pools: thin });
    expect(r.notes.some((n) => n.code === "LIMITED_POOL" && n.vars?.role === "MID")).toBe(true);
    for (const alt of r.alternatives) expect(alt.swaps.find((s) => s.role === "MID")).toBeUndefined();
  });

  it("handles incomplete and duplicate comps", () => {
    expect(generateAlternatives({ ...base, planned: planned.slice(0, 4) }).error).toBe("INCOMPLETE");
    expect(generateAlternatives({ ...base, planned: comp(["Gragas", "Gragas", "Ahri", "Ezreal", "Janna"]) }).error).toBe("DUPLICATE");
  });

  it("uses the goal and enemy archetype in the breakdown", () => {
    const r = generateAlternatives({ ...base, goal: "more_engage", enemyArchetype: "poke" });
    expect(r.context.targetArchetypes).toEqual(["engage", "pick"]);
    expect(r.original!.score.parts.map((p) => p.key)).toContain("goal");
  });

  it("excludes enemy picks and bans", () => {
    const r = generateAlternatives({ ...base, excluded: ["Ornn"], enemy: comp(["Sejuani", "Viego", "Syndra", "Jhin", "Nautilus"]) });
    for (const alt of r.alternatives) for (const s of alt.swaps) expect(["Ornn", "Sejuani"]).not.toContain(s.to);
  });
});

describe("draft", () => {
  it("follows tournament order: 5 bans and 5 picks per side", () => {
    expect(DRAFT_ORDER).toHaveLength(20);
    for (const side of ["blue", "red"] as const)
      for (const type of ["ban", "pick"] as const)
        expect(DRAFT_ORDER.filter((s) => s.side === side && s.type === type)).toHaveLength(5);
    expect(DRAFT_ORDER.slice(6, 12).map((s) => s.side[0]).join("")).toBe("brrbbr");
  });

  it("offers several options per open role, excluding bans and picks", () => {
    const pools: PlayerPool[] = ROLES.map((r) =>
      pool(r, CHAMPION_SEED.filter((s) => s.roles[0] === r).slice(0, 5).map((s) => h(s.key, 15, 0.6))),
    );
    const state = {
      ourSide: "blue" as const,
      actions: [
        { key: pools[0].history[0].key }, // blue ban: our own top main
        { key: "Zed" },
        { key: null },
        { key: null },
        { key: null },
        { key: null },
      ],
    };
    const view = draftView(state);
    expect(view.next).toEqual({ side: "blue", type: "pick" });
    const opts = nextPickOptions(state, { attrs, pools, thresholds: T, includePlayable: false });
    expect(new Set(opts.map((o) => o.role)).size).toBe(5);
    for (const r of ROLES) expect(opts.filter((o) => o.role === r).length).toBeGreaterThanOrEqual(2);
    expect(opts.find((o) => o.key === pools[0].history[0].key)).toBeUndefined();
  });
});

describe("role mismatch hint", () => {
  const pool = (role: Role, roleGames: Partial<Record<Role, number>>): PlayerPool => ({ playerId: "p", displayName: "P", role, history: [], roleGames });
  it("flags a planned role the player rarely plays", () => {
    expect(roleMismatch(pool("TOP", { JUNGLE: 19, TOP: 1, MID: 1 }))).toEqual({ role: "JUNGLE", games: 19, total: 21 });
  });
  it("stays quiet when the planned role is played enough or data is thin", () => {
    expect(roleMismatch(pool("TOP", { TOP: 4, JUNGLE: 6 }))).toBeNull();
    expect(roleMismatch(pool("TOP", { JUNGLE: 3 }))).toBeNull();
    expect(roleMismatch(pool("MID", { MID: 10 }))).toBeNull();
  });
});
