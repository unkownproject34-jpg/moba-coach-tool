import { describe, it, expect } from "vitest";
import { emptyBrief, type CompBrief } from "@/core/comp/brief";
import { BUILDER_CONFIG, buildComps, pickDiverse, type BuildInput, type BuiltComp } from "@/core/comp/builder";
import type { Role } from "@/core/types";
import type { AttrMap, CharacterAttrs, CharacterHistory, PlayerPool } from "@/core/comp/types";

const ZERO = { frontline: 0, engage: 0, peel: 0, poke: 0, waveclear: 0, hardCC: 0, mobility: 0, splitPush: 0, objective: 0 };

function champ(key: string, roles: Role[], over: Partial<CharacterAttrs> = {}): [string, CharacterAttrs] {
  return [
    key,
    {
      key,
      damageType: "AD",
      rangeType: "MELEE",
      scaling: "MID",
      roles,
      source: "seed",
      needsReview: false,
      ...ZERO,
      ...over,
    },
  ];
}

const attrs: AttrMap = Object.fromEntries([
  champ("Malphite", ["TOP"], { frontline: 3, engage: 3, hardCC: 3, waveclear: 2, objective: 1 }),
  champ("Ornn", ["TOP"], { frontline: 3, engage: 2, hardCC: 2, objective: 2, peel: 1 }),
  champ("Gragas", ["TOP", "JUNGLE"], { frontline: 2, engage: 3, hardCC: 2, damageType: "AP" }),
  champ("Sejuani", ["JUNGLE"], { frontline: 3, engage: 3, hardCC: 3, objective: 2 }),
  champ("Vi", ["JUNGLE"], { engage: 3, hardCC: 2, frontline: 1 }),
  champ("Ahri", ["MID"], { poke: 2, engage: 1, waveclear: 2, damageType: "AP" }),
  champ("Orianna", ["MID"], { poke: 2, peel: 1, waveclear: 2, objective: 2, damageType: "AP" }),
  champ("Viktor", ["MID"], { poke: 3, damageType: "AP", scaling: "LATE" }),
  champ("Jinx", ["BOT"], { poke: 1, waveclear: 2, scaling: "LATE" }),
  champ("Ezreal", ["BOT"], { poke: 2 }),
  champ("Caitlyn", ["BOT"], { poke: 3, scaling: "LATE" }),
  champ("Rell", ["SUPPORT"], { frontline: 3, engage: 2, hardCC: 3, peel: 1, damageType: "MIXED" }),
  champ("Thresh", ["SUPPORT"], { hardCC: 3, peel: 2, engage: 2, frontline: 2, damageType: "AP" }),
  champ("Lulu", ["SUPPORT"], { peel: 3, poke: 1, damageType: "AP" }),
  champ("Locke", ["SUPPORT"], { needsReview: true }),
]);

const hist = (key: string, games: number, wins: number, roles: Role[], games90 = games): CharacterHistory => ({
  key,
  games,
  wins,
  kda: 2,
  games90,
  wins90: Math.round((wins * games90) / Math.max(1, games)),
  kda90: 2,
  roles,
});

// Thresholds: main >= 20 games and 50 % WR; comfortable >= 10 and 50 %; playable >= 5 games (or 3 in 90 days).
const thresholds = { minGames: 10, minWinRate: 0.5, days: 30 };

const pools: PlayerPool[] = [
  {
    playerId: "p-top",
    displayName: "Ana",
    role: "TOP",
    history: [hist("Malphite", 25, 15, ["TOP"]), hist("Ornn", 12, 7, ["TOP"]), hist("Gragas", 6, 2, ["TOP"])],
  },
  {
    playerId: "p-jng",
    displayName: "Bo",
    role: "JUNGLE",
    history: [hist("Sejuani", 25, 15, ["JUNGLE"]), hist("Vi", 12, 7, ["JUNGLE"]), hist("Gragas", 12, 7, ["JUNGLE"])],
  },
  {
    playerId: "p-mid",
    displayName: "Cem",
    role: "MID",
    history: [hist("Ahri", 25, 15, ["MID"]), hist("Orianna", 12, 7, ["MID"]), hist("Viktor", 6, 2, ["MID"])],
  },
  {
    playerId: "p-bot",
    displayName: "Deniz",
    role: "BOT",
    history: [hist("Jinx", 25, 15, ["BOT"]), hist("Ezreal", 12, 7, ["BOT"])],
  },
  {
    playerId: "p-sup",
    displayName: "Efe",
    role: "SUPPORT",
    history: [hist("Rell", 25, 15, ["SUPPORT"]), hist("Thresh", 12, 7, ["SUPPORT"]), hist("Lulu", 6, 2, ["SUPPORT"]), hist("Locke", 30, 25, ["SUPPORT"])],
  },
];

const input = (brief: Partial<CompBrief>, p: PlayerPool[] = pools): BuildInput => ({
  brief: { ...emptyBrief(), ...brief },
  pools: p,
  attrs,
  thresholds,
});

const signature = (c: BuiltComp) => c.picks.map((p) => `${p.role}:${p.key}`).join("|");

describe("buildComps: constraints", () => {
  it("every valid comp fills all five roles, has no duplicates and respects the brief", () => {
    const r = buildComps(
      input({
        mustInclude: [{ key: "Sejuani", role: "JUNGLE" }],
        mustAvoid: ["Thresh"],
        bans: ["Jinx"],
        traits: [{ trait: "engage", weight: 3 }],
        archetypes: { primary: "engage", secondary: null },
      }),
    );
    expect(r.ranked.length).toBeGreaterThan(0);
    for (const c of r.ranked) {
      expect(c.picks.map((p) => p.role).sort()).toEqual([...new Set(c.picks.map((p) => p.role))].sort());
      expect(new Set(c.picks.map((p) => p.role)).size).toBe(5);
      const keys = c.picks.map((p) => p.key);
      expect(new Set(keys).size).toBe(5);
      expect(c.picks.find((p) => p.role === "JUNGLE")?.key).toBe("Sejuani");
      expect(keys).not.toContain("Thresh");
      expect(keys).not.toContain("Jinx");
      expect(keys).not.toContain("Locke");
    }
  });

  it("uses only champions from the players' pools at the allowed comfort", () => {
    const r = buildComps(input({ traits: [{ trait: "poke", weight: 1 }] }));
    for (const c of r.ranked) for (const p of c.picks) expect(["main", "comfortable"]).toContain(p.label);
  });

  it("an unreviewed champion never appears, even when it is in a pool", () => {
    const r = buildComps(input({ traits: [{ trait: "peel", weight: 1 }] }));
    expect(r.ranked.flatMap((c) => c.picks.map((p) => p.key))).not.toContain("Locke");
  });

  it("a must-include champion with no role can land in any role it fits", () => {
    const r = buildComps(input({ mustInclude: [{ key: "Rell", role: null }] }));
    expect(r.ranked.length).toBeGreaterThan(0);
    for (const c of r.ranked) expect(c.picks.map((p) => p.key)).toContain("Rell");
  });

  it("playable comfort allows more picks than strict", () => {
    const strict = buildComps(input({ comfort: "strict", traits: [{ trait: "poke", weight: 1 }] }));
    const playable = buildComps(input({ comfort: "playable", traits: [{ trait: "poke", weight: 1 }] }));
    expect(playable.ranked.length).toBeGreaterThan(strict.ranked.length);
  });
});

describe("buildComps: impossible briefs", () => {
  it("a must-include champion nobody can play is explained, with the closest comps", () => {
    const r = buildComps(input({ mustInclude: [{ key: "Caitlyn", role: null }] }));
    expect(r.ranked).toEqual([]);
    expect(r.comps).toEqual([]);
    expect(r.reasons).toContainEqual({ code: "MUST_INCLUDE_UNAVAILABLE", key: "Caitlyn", role: null });
    expect(r.closest.length).toBeGreaterThan(0);
    const include = r.closest[0].checklist.find((i) => i.kind === "include" && i.ref === "Caitlyn");
    expect(include?.status).toBe("missed");
  });

  it("a role with no player is reported", () => {
    const r = buildComps(input({ traits: [{ trait: "engage", weight: 1 }] }, pools.filter((p) => p.role !== "SUPPORT")));
    expect(r.ranked).toEqual([]);
    expect(r.reasons).toContainEqual({ code: "NO_PLAYER", role: "SUPPORT" });
  });

  it("a feasible brief with unmet traits still returns comps (the checklist shows the gap)", () => {
    const r = buildComps(input({ traits: [{ trait: "splitPush", weight: 3 }] }));
    expect(r.comps.length).toBeGreaterThan(0);
    const item = r.comps[0].checklist.find((i) => i.kind === "trait" && i.ref === "splitPush");
    expect(item?.status).toBe("missed");
  });
});

describe("buildComps: pruning", () => {
  const briefs: Partial<CompBrief>[] = [
    { mustInclude: [{ key: "Rell", role: null }] },
    { mustInclude: [{ key: "Sejuani", role: "JUNGLE" }, { key: "Ahri", role: "MID" }], traits: [{ trait: "engage", weight: 2 }] },
    { mustInclude: [{ key: "Gragas", role: null }], bans: ["Vi"], comfort: "playable" },
    { mustInclude: [{ key: "Caitlyn", role: null }] },
    { traits: [{ trait: "poke", weight: 3 }], mustAvoid: ["Viktor"], comfort: "playable" },
  ];

  it.each(briefs.map((b, i) => [i, b] as const))("pruned search equals brute force (brief %i)", (_i, brief) => {
    const cands = input(brief);
    const pruned = buildComps(cands, { prune: true });
    const brute = buildComps(cands, { prune: false });
    expect(pruned.ranked.map((c) => [signature(c), c.total])).toEqual(brute.ranked.map((c) => [signature(c), c.total]));
    expect(pruned.comps.map(signature)).toEqual(brute.comps.map(signature));
    expect(pruned.reasons).toEqual(brute.reasons);
    expect(pruned.examined).toBeLessThanOrEqual(brute.examined);
  });

  it("pruning removes work when a must-include champion narrows the search", () => {
    const pruned = buildComps(input({ mustInclude: [{ key: "Sejuani", role: "JUNGLE" }] }), { prune: true });
    const brute = buildComps(input({ mustInclude: [{ key: "Sejuani", role: "JUNGLE" }] }), { prune: false });
    expect(pruned.examined).toBeLessThan(brute.examined);
  });
});

describe("buildComps: ranking and diversity", () => {
  it("ranked comps are sorted best first", () => {
    const r = buildComps(input({ traits: [{ trait: "engage", weight: 2 }] }));
    for (let i = 1; i < r.ranked.length; i++) expect(r.ranked[i - 1].total).toBeGreaterThanOrEqual(r.ranked[i].total);
  });

  it("shows up to three comps that differ in at least two roles", () => {
    const r = buildComps(input({ traits: [{ trait: "engage", weight: 2 }] }));
    expect(r.comps.length).toBe(BUILDER_CONFIG.resultCount);
    for (let i = 0; i < r.comps.length; i++) {
      for (let j = i + 1; j < r.comps.length; j++) {
        const bKey = new Map(r.comps[j].picks.map((p) => [p.role, p.key]));
        const diff = r.comps[i].picks.filter((p) => bKey.get(p.role) !== p.key).length;
        expect(diff).toBeGreaterThanOrEqual(BUILDER_CONFIG.minDifferentRoles);
      }
    }
  });

  it("shows as many different primary archetypes as the valid comps allow (up to three)", () => {
    const r = buildComps(input({ traits: [{ trait: "engage", weight: 1 }, { trait: "poke", weight: 1 }] }));
    const shown = new Set(r.comps.map((c) => c.analysis.primary)).size;
    const available = new Set(r.ranked.map((c) => c.analysis.primary)).size;
    expect(shown).toBe(Math.min(BUILDER_CONFIG.resultCount, available));
  });

  it("the score parts use the configured weights, which sum to 1", () => {
    const w = BUILDER_CONFIG.weights;
    expect(Object.values(w).reduce((s, x) => s + x, 0)).toBeCloseTo(1);
    const r = buildComps(input({ traits: [{ trait: "peel", weight: 1 }] }));
    const c = r.ranked[0];
    expect(c.parts.map((p) => p.key).sort()).toEqual(["balance", "comfort", "fit", "flags"]);
    expect(c.total).toBe(Math.round(c.parts.reduce((s, p) => s + p.value * p.weight, 0)));
  });

  it("pickDiverse returns fewer comps when no pair is different enough", () => {
    const r = buildComps(input({ mustInclude: [{ key: "Sejuani", role: "JUNGLE" }] }));
    const same = pickDiverse([r.ranked[0], r.ranked[0]], 3, 2);
    expect(same.length).toBe(1);
  });
});
