import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Role } from "@/core/types";
import type { CharacterAttrs, CharacterHistory, PlayerPool } from "@/core/comp/types";

const h = vi.hoisted(() => {
  return {
    rows: [] as { id: string; name: string; kind: string; stateJson: string }[],
    pools: [] as unknown[],
    champions: [] as unknown[],
    alerts: vi.fn(async () => undefined),
  };
});

vi.mock("@/server/db", () => ({
  db: {
    savedComp: {
      findMany: async () => h.rows.filter((r) => r.kind === "brief"),
      update: async ({ where, data }: { where: { id: string }; data: { stateJson: string } }) => {
        const row = h.rows.find((r) => r.id === where.id);
        if (row) row.stateJson = data.stateJson;
        return row;
      },
    },
    team: { findUnique: async () => ({ organizationId: "org-1" }) },
  },
}));
vi.mock("@/server/champions", () => ({ listChampions: async () => h.champions }));
vi.mock("@/server/pools", () => ({
  teamPools: async () => ({ pools: h.pools, thresholds: { minGames: 10, minWinRate: 0.5, days: 30 } }),
}));
vi.mock("@/server/notify/alerts", () => ({ generateTemplateAlerts: h.alerts }));

import { refreshTeamTemplates } from "@/server/templates";

const ZERO = { frontline: 0, engage: 0, peel: 0, poke: 0, waveclear: 0, hardCC: 0, mobility: 0, splitPush: 0, objective: 0 };
const champ = (key: string, roles: Role[]): CharacterAttrs => ({
  key,
  damageType: "AD",
  rangeType: "MELEE",
  scaling: "MID",
  roles,
  source: "seed",
  needsReview: false,
  ...ZERO,
});
const hist = (key: string, roles: Role[]): CharacterHistory => ({ key, games: 25, wins: 15, kda: 2, games90: 25, wins90: 15, kda90: 2, roles });
const pool = (role: Role, keys: string[]): PlayerPool => ({
  playerId: `p-${role}`,
  displayName: role,
  role,
  history: keys.map((k) => hist(k, [role])),
});

const basePools = (withCaitlyn: boolean): PlayerPool[] => [
  pool("TOP", ["Malphite"]),
  pool("JUNGLE", ["Sejuani"]),
  pool("MID", ["Ahri"]),
  pool("BOT", withCaitlyn ? ["Jinx", "Caitlyn"] : ["Jinx"]),
  pool("SUPPORT", ["Rell"]),
];

beforeEach(() => {
  h.champions = [
    champ("Malphite", ["TOP"]),
    champ("Sejuani", ["JUNGLE"]),
    champ("Ahri", ["MID"]),
    champ("Jinx", ["BOT"]),
    champ("Caitlyn", ["BOT"]),
    champ("Rell", ["SUPPORT"]),
  ];
  h.rows = [
    {
      id: "tpl-1",
      name: "Caitlyn-Komp",
      kind: "brief",
      stateJson: JSON.stringify({
        archetypes: { primary: null, secondary: null },
        curve: null,
        traits: [],
        mustInclude: [{ key: "Caitlyn", role: "BOT" }],
        mustAvoid: [],
        bans: [],
        enemy: { archetype: null, champions: [] },
        comfort: "strict",
        scope: "main",
      }),
    },
  ];
  h.alerts.mockClear();
});

const stored = () => JSON.parse(h.rows[0].stateJson) as { lastRun?: { valid: boolean } };

describe("refreshTeamTemplates", () => {
  it("the first run stores a baseline and announces nothing", async () => {
    h.pools = basePools(false);
    const unlocked = await refreshTeamTemplates("team-1");
    expect(unlocked).toEqual([]);
    expect(stored().lastRun?.valid).toBe(false);
    expect(h.alerts).toHaveBeenCalledWith("team-1", [], expect.any(Date));
  });

  it("a pool change that makes the template valid announces it once", async () => {
    h.pools = basePools(false);
    await refreshTeamTemplates("team-1");
    h.pools = basePools(true);
    const unlocked = await refreshTeamTemplates("team-1");
    expect(unlocked).toEqual([{ id: "tpl-1", name: "Caitlyn-Komp" }]);
    expect(h.alerts).toHaveBeenLastCalledWith("team-1", [{ id: "tpl-1", name: "Caitlyn-Komp" }], expect.any(Date));
    expect(stored().lastRun?.valid).toBe(true);
  });

  it("the next run, still valid, announces nothing again", async () => {
    h.pools = basePools(false);
    await refreshTeamTemplates("team-1");
    h.pools = basePools(true);
    await refreshTeamTemplates("team-1");
    const again = await refreshTeamTemplates("team-1");
    expect(again).toEqual([]);
    expect(h.alerts).toHaveBeenLastCalledWith("team-1", [], expect.any(Date));
  });

  it("a template that no longer validates is left as it is", async () => {
    h.rows[0].stateJson = JSON.stringify({ mustInclude: [{ key: "Zed", role: null }] });
    h.pools = basePools(true);
    const before = h.rows[0].stateJson;
    await refreshTeamTemplates("team-1");
    expect(h.rows[0].stateJson).toBe(before);
  });
});
