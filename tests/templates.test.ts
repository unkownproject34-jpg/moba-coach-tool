import { describe, it, expect } from "vitest";
import { emptyBrief, type CompBrief } from "@/core/comp/brief";
import { TEMPLATE_CONFIG, becameValid, runTemplate } from "@/core/comp/templates";
import type { BuildInput } from "@/core/comp/builder";
import type { Role } from "@/core/types";
import type { AttrMap, CharacterAttrs, CharacterHistory, PlayerPool } from "@/core/comp/types";

const ZERO = { frontline: 0, engage: 0, peel: 0, poke: 0, waveclear: 0, hardCC: 0, mobility: 0, splitPush: 0, objective: 0 };
const attr = (key: string, roles: Role[], over: Partial<CharacterAttrs> = {}): [string, CharacterAttrs] => [
  key,
  { key, damageType: "AD", rangeType: "MELEE", scaling: "MID", roles, source: "seed", needsReview: false, ...ZERO, ...over },
];
const attrs: AttrMap = Object.fromEntries([
  attr("Malphite", ["TOP"], { frontline: 3, engage: 3 }),
  attr("Ornn", ["TOP"], { frontline: 3, engage: 2 }),
  attr("Sejuani", ["JUNGLE"], { frontline: 3, engage: 3 }),
  attr("Vi", ["JUNGLE"], { engage: 3 }),
  attr("Ahri", ["MID"], { poke: 2, engage: 1 }),
  attr("Orianna", ["MID"], { poke: 2, peel: 1 }),
  attr("Jinx", ["BOT"], { poke: 1, waveclear: 2 }),
  attr("Ezreal", ["BOT"], { poke: 2 }),
  attr("Caitlyn", ["BOT"], { poke: 3 }),
  attr("Rell", ["SUPPORT"], { frontline: 3, engage: 2, peel: 1 }),
  attr("Thresh", ["SUPPORT"], { engage: 2, peel: 2 }),
]);

const hist = (key: string, games: number, wins: number, roles: Role[]): CharacterHistory => ({
  key,
  games,
  wins,
  kda: 2,
  games90: games,
  wins90: wins,
  kda90: 2,
  roles,
});
const thresholds = { minGames: 10, minWinRate: 0.5, days: 30 };

const basePools = (): PlayerPool[] => [
  { playerId: "p1", displayName: "Ana", role: "TOP", history: [hist("Malphite", 25, 15, ["TOP"]), hist("Ornn", 12, 7, ["TOP"])] },
  { playerId: "p2", displayName: "Bo", role: "JUNGLE", history: [hist("Sejuani", 25, 15, ["JUNGLE"]), hist("Vi", 12, 7, ["JUNGLE"])] },
  { playerId: "p3", displayName: "Cem", role: "MID", history: [hist("Ahri", 25, 15, ["MID"]), hist("Orianna", 12, 7, ["MID"])] },
  { playerId: "p4", displayName: "Deniz", role: "BOT", history: [hist("Jinx", 25, 15, ["BOT"]), hist("Ezreal", 12, 7, ["BOT"])] },
  { playerId: "p5", displayName: "Efe", role: "SUPPORT", history: [hist("Rell", 25, 15, ["SUPPORT"]), hist("Thresh", 12, 7, ["SUPPORT"])] },
];

const full = (brief: Partial<CompBrief>): CompBrief => ({ ...emptyBrief(), ...brief });

const input = (brief: Partial<CompBrief>, pools = basePools()): BuildInput => ({
  brief: full(brief),
  pools,
  attrs,
  thresholds,
});

describe("runTemplate", () => {
  it("a template that cannot be built is stuck, and a hint names a champion that unlocks it", () => {
    const brief = { mustInclude: [{ key: "Caitlyn", role: null }] };
    const run = runTemplate(full(brief), input(brief));
    expect(run.valid).toBe(false);
    expect(run.reasons.map((r) => r.code)).toContain("MUST_INCLUDE_UNAVAILABLE");
    expect(run.hints).toContainEqual({ kind: "unlock", key: "Caitlyn", role: "BOT", total: null });
  });

  it("applying the hint really unlocks the template (checked by running the builder again)", () => {
    const brief = { mustInclude: [{ key: "Caitlyn", role: null }] } as Partial<CompBrief>;
    const hint = runTemplate(full(brief), input(brief)).hints.find((h) => h.key === "Caitlyn");
    expect(hint).toBeDefined();
    const pools = basePools().map((p) =>
      p.role === hint!.role
        ? { ...p, history: [...p.history, { key: hint!.key, games: 20, wins: 20, kda: 2, games90: 20, wins90: 20, kda90: 2, roles: [hint!.role] }] }
        : p,
    );
    const after = runTemplate(full(brief), input(brief, pools), false);
    expect(after.valid).toBe(true);
    expect(after.best?.signature).toContain("BOT:Caitlyn");
  });

  it("a template that can be built gets no unlock hints and at most the hint limit", () => {
    const run = runTemplate(full({ traits: [{ trait: "engage", weight: 2 }] }), input({ traits: [{ trait: "engage", weight: 2 }] }));
    expect(run.valid).toBe(true);
    expect(run.hints.every((h) => h.kind === "improve")).toBe(true);
    expect(run.hints.length).toBeLessThanOrEqual(TEMPLATE_CONFIG.hintLimit);
  });

  it("improve hints raise the best total by at least the configured gain", () => {
    const brief = { traits: [{ trait: "poke" as const, weight: 3 }] } as Partial<CompBrief>;
    const run = runTemplate(full(brief), input(brief));
    const base = run.best?.total ?? 0;
    for (const h of run.hints) expect(h.total).toBeGreaterThanOrEqual(base + TEMPLATE_CONFIG.improveMinGain);
  });

  it("a role with no player gives a reason and no unlock hint for that role", () => {
    const brief = { traits: [{ trait: "engage" as const, weight: 1 }] } as Partial<CompBrief>;
    const run = runTemplate(full(brief), input(brief, basePools().filter((p) => p.role !== "SUPPORT")));
    expect(run.reasons).toContainEqual({ code: "NO_PLAYER", role: "SUPPORT" });
    expect(run.hints.filter((h) => h.role === "SUPPORT")).toEqual([]);
  });
});

describe("becameValid", () => {
  it("announces only the move from not valid to valid", () => {
    expect(becameValid({ valid: false }, { valid: true })).toBe(true);
    expect(becameValid({ valid: true }, { valid: true })).toBe(false);
    expect(becameValid({ valid: true }, { valid: false })).toBe(false);
    expect(becameValid({ valid: false }, { valid: false })).toBe(false);
  });

  it("the first run (no previous state) announces nothing", () => {
    expect(becameValid(undefined, { valid: true })).toBe(false);
  });
});
