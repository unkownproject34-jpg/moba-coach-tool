import { describe, it, expect, vi, beforeEach } from "vitest";

const state = vi.hoisted(() => ({
  accounts: [] as { id: string; playerId: string; puuid: string; isMain: boolean }[],
  players: new Map<string, { id: string; externalId: string; displayName: string; platform: string; gameId: string }>(),
  stats: [] as { playerId: string | null; playerExternalId: string; role: string | null; win: boolean; match: { isRemake: boolean; queueId: number; startedAt: Date; timelineFetched: boolean; id: string; externalId: string; durationSec: number; createdAt: Date } }[],
  resolveRiotId: null as null | ((platform: string, riotId: string) => Promise<{ puuid: string; displayName: string } | null>),
}));

vi.mock("@/server/db", () => ({
  db: {
    player: {
      findUnique: async ({ where }: { where: { id: string } }) => state.players.get(where.id) ?? null,
      findMany: async () => [...state.players.values()],
    },
    playerAccount: {
      findUnique: async ({ where }: { where: { id?: string; gameId_puuid?: { gameId: string; puuid: string } } }) => {
        if (where.id) return state.accounts.find((a) => a.id === where.id) ?? null;
        const puuid = where.gameId_puuid!.puuid;
        return state.accounts.find((a) => a.puuid === puuid) ?? null;
      },
      findMany: async ({ where }: { where: { playerId?: string } }) =>
        state.accounts.filter((a) => !where?.playerId || a.playerId === where.playerId),
    },
    playerMatchStats: {
      findMany: async ({ where }: { where: { playerId: string; playerExternalId?: string } }) =>
        state.stats.filter(
          (s) => s.playerId === where.playerId && (!where.playerExternalId || s.playerExternalId === where.playerExternalId) && !s.match.isRemake,
        ),
    },
    matchEvent: { findMany: async () => [] },
  },
}));

vi.mock("@/games/lol/ingest", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/games/lol/ingest")>()),
  resolveRiotId: (platform: string, riotId: string) => state.resolveRiotId!(platform, riotId),
}));

import { platformFromMatchId } from "@/games/lol/ingest";
import { loadPlayerGames, isOffRole } from "@/server/dashboard";
import { addAccount, removeAccount, AccountError } from "@/server/accounts";

beforeEach(() => {
  state.accounts = [];
  state.players = new Map();
  state.stats = [];
  state.resolveRiotId = null;
});

function game(playerId: string, puuid: string, role: string | null, id: string, win = true) {
  return {
    playerId,
    playerExternalId: puuid,
    role,
    win,
    match: { isRemake: false, queueId: 420, startedAt: new Date("2026-12-01T10:00:00Z"), timelineFetched: false, id, externalId: id, durationSec: 1800, createdAt: new Date() },
  };
}

describe("match platform", () => {
  it("reads the platform from the match id prefix and falls back when unknown", () => {
    expect(platformFromMatchId("EUW1_123", "TR1")).toBe("EUW1");
    expect(platformFromMatchId("NOPE_1", "TR1")).toBe("TR1");
  });
});

describe("off-role rule", () => {
  it("is off-role only when both roles are known and differ", () => {
    expect(isOffRole({ role: "JUNGLE" }, "MID")).toBe(true);
    expect(isOffRole({ role: "MID" }, "MID")).toBe(false);
    // unknown game role stays in the main scope
    expect(isOffRole({ role: null }, "MID")).toBe(false);
    // no planned role: nothing is off-role
    expect(isOffRole({ role: "JUNGLE" }, null)).toBe(false);
  });
});

describe("games across accounts", () => {
  it("loads every account of a player by default and one account when filtered", async () => {
    state.stats = [
      game("p1", "puuid-main", "MID", "M1"),
      game("p1", "puuid-main", "JUNGLE", "M2"),
      game("p1", "puuid-alt", "MID", "A1"),
    ];
    const all = await loadPlayerGames("p1");
    expect(all.map((g) => g.matchId).sort()).toEqual(["A1", "M1", "M2"]);
    const alt = await loadPlayerGames("p1", "puuid-alt");
    expect(alt.map((g) => g.matchId)).toEqual(["A1"]);
  });

  it("does not return another player's games", async () => {
    state.stats = [game("p1", "puuid-a", "MID", "X1"), game("p2", "puuid-b", "MID", "X2")];
    expect((await loadPlayerGames("p1")).map((g) => g.matchId)).toEqual(["X1"]);
  });
});

describe("adding and removing accounts", () => {
  it("rejects an unknown platform", async () => {
    await expect(addAccount("p1", "Foo#TR1", "MARS1")).rejects.toMatchObject({ code: "BAD_PLATFORM", status: 400 });
  });

  it("refuses an account that already belongs to another player (409)", async () => {
    state.players.set("p1", { id: "p1", externalId: "puuid-main", displayName: "Main#TR1", platform: "TR1", gameId: "lol" });
    state.accounts = [{ id: "a-other", playerId: "p2", puuid: "puuid-x", isMain: true }];
    state.resolveRiotId = async () => ({ puuid: "puuid-x", displayName: "X#TR1" });
    const err = await addAccount("p1", "X#TR1", "TR1").catch((e) => e);
    expect(err).toBeInstanceOf(AccountError);
    expect(err).toMatchObject({ code: "ACCOUNT_IN_USE", status: 409 });
  });

  it("says so when the same account is added twice to the same player", async () => {
    state.players.set("p1", { id: "p1", externalId: "puuid-main", displayName: "Main#TR1", platform: "TR1", gameId: "lol" });
    state.accounts = [{ id: "a1", playerId: "p1", puuid: "puuid-alt", isMain: false }];
    state.resolveRiotId = async () => ({ puuid: "puuid-alt", displayName: "Alt#EUW" });
    await expect(addAccount("p1", "Alt#EUW", "EUW1")).rejects.toMatchObject({ code: "ACCOUNT_ALREADY_ADDED", status: 409 });
  });

  it("never removes the main account", async () => {
    state.accounts = [{ id: "a-main", playerId: "p1", puuid: "puuid-main", isMain: true }];
    await expect(removeAccount("p1", "a-main")).rejects.toMatchObject({ code: "MAIN_ACCOUNT", status: 409 });
  });

  it("does not let a player remove an account of someone else", async () => {
    state.accounts = [{ id: "a2", playerId: "p2", puuid: "puuid-b", isMain: false }];
    await expect(removeAccount("p1", "a2")).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  });
});
