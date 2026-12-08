import { describe, expect, it } from "vitest";
import { buildExplainRequest, EXPLAIN_MODEL } from "@/server/explain";
import { buildHistory, type HistoryGame } from "@/core/comp/history";
import { nextPickOptions } from "@/core/comp/draft";
import { CHAMPION_SEED } from "@/games/lol/championSeed";
import type { AttrMap, CharacterAttrs, PlayerPool } from "@/core/comp/types";
import { ROLES, type Role } from "@/core/types";

const DAY = 86_400_000;
const now = new Date("2026-12-09T12:00:00Z");

describe("Claude explanations use Haiku", () => {
  it("builds a Haiku 5.5 request without server-side fallbacks", () => {
    const req = buildExplainRequest([], "tr") as Record<string, unknown>;
    expect(EXPLAIN_MODEL).toBe("claude-haiku-5-5");
    expect(req.model).toBe("claude-haiku-5-5");
    expect(req).not.toHaveProperty("fallbacks");
    expect(req).not.toHaveProperty("betas");
    expect(JSON.stringify(req.messages)).toContain("Turkish");
  });
});

describe("pool history window", () => {
  const g = (daysAgo: number, key = "Ahri", role: Role = "MID"): HistoryGame => ({
    characterKey: key, role, win: true, kills: 5, deaths: 2, assists: 5, startedAt: new Date(now.getTime() - daysAgo * DAY),
  });
  it("covers 90 days by default", () => {
    const { history } = buildHistory([g(10), g(80), g(120)], { poolDays: 30, now });
    expect(history[0]).toMatchObject({ games: 1, games90: 2 });
  });
  it("extends to the team's pool window when it is longer than 90 days", () => {
    const { history } = buildHistory([g(10), g(100), g(130), g(200)], { poolDays: 150, now });
    expect(history[0]).toMatchObject({ games: 3, games90: 1 });
  });
  it("canonicalizes keys and counts roles", () => {
    const { history, roleGames } = buildHistory([g(1, "FiddleSticks", "JUNGLE"), g(2, "Fiddlesticks", "JUNGLE")], {
      poolDays: 30, now, canon: (k) => (k.toLowerCase() === "fiddlesticks" ? "Fiddlesticks" : k),
    });
    expect(history).toHaveLength(1);
    expect(roleGames).toEqual({ JUNGLE: 2 });
  });
});

describe("draft goal", () => {
  const attrs: AttrMap = Object.fromEntries(
    CHAMPION_SEED.map((s) => [s.key, { ...s, source: "seed", needsReview: false } as unknown as CharacterAttrs]),
  );
  const hist = (key: string) => ({ key, games: 20, wins: 12, kda: 3, games90: 25, wins90: 15, kda90: 3, roles: [] as Role[] });
  // Support player: one tanky engage pick and one enchanter.
  const pools: PlayerPool[] = ROLES.map((role) => ({
    playerId: role, displayName: role, role,
    history: role === "SUPPORT" ? [hist("Leona"), hist("Janna")] : [],
  }));
  const thresholds = { minGames: 10, minWinRate: 0.5, days: 30 };
  const state = { ourSide: "blue" as const, actions: [] };

  it("adds a visible goal part and changes the ranking", () => {
    const base = nextPickOptions(state, { attrs, pools, thresholds, includePlayable: false });
    expect(base.every((o) => o.parts.goal === undefined)).toBe(true);
    const frontline = nextPickOptions(state, { attrs, pools, thresholds, includePlayable: false, goal: "more_frontline" });
    expect(frontline.every((o) => typeof o.parts.goal === "number")).toBe(true);
    expect(frontline[0].key).toBe("Leona");
    const peel = nextPickOptions(state, { attrs, pools, thresholds, includePlayable: false, goal: "more_peel" });
    const leona = peel.find((o) => o.key === "Leona")!;
    const janna = peel.find((o) => o.key === "Janna")!;
    expect(janna.parts.goal!).toBeGreaterThan(leona.parts.goal!);
    // score = 0.75 * (0.5 comfort + 0.3 fit + 0.2 balance) + 0.25 goal
    const p = janna.parts;
    expect(janna.score).toBe(Math.round(0.75 * (0.5 * p.comfort + 0.3 * p.fit + 0.2 * p.balance) + 0.25 * p.goal!));
  });
});
