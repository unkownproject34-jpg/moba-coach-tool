// Collector behaviour against an in-memory stand-in for the aggregate tables and a stubbed Riot client.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { analysisConfig } from "@/core/config";

const h = vi.hoisted(() => ({
  collector: null as null | Record<string, unknown>,
  activeSyncs: 0,
  queue: [] as { matchId: string; platform: string; tier: string; addedAt: number }[],
  aggregate: [] as Record<string, unknown>[],
  teamIds: new Set<string>(),
  seq: 0,
  league: [] as string[],
  idsByPuuid: {} as Record<string, string[]>,
  queueIdOf: {} as Record<string, number>,
  calls: { league: 0, ids: 0, match: [] as string[], timeline: 0 },
  authError: false,
  blocked: false,
}));

vi.mock("@/server/db", () => ({
  db: {
    aggregateCollector: {
      upsert: async ({ update, create }: { update: Record<string, unknown>; create: Record<string, unknown> }) => {
        h.collector ??= { id: "singleton", paused: false, dayKey: "", requestsToday: 0, cursorJson: "{}", lastRunAt: null, lastError: null, ...create };
        Object.assign(h.collector, update);
        return h.collector;
      },
      update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(h.collector!, data),
    },
    syncJob: { count: async () => h.activeSyncs },
    aggregateQueue: {
      count: async ({ where }: { where: { platform: string } }) => h.queue.filter((r) => r.platform === where.platform).length,
      createMany: async ({ data }: { data: { matchId: string; platform: string; tier: string }[] }) => {
        for (const d of data) if (!h.queue.some((q) => q.matchId === d.matchId)) h.queue.push({ ...d, addedAt: ++h.seq });
        return { count: data.length };
      },
      findMany: async ({ where, take }: { where?: { matchId?: { in: string[] } }; take?: number }) => {
        let rows = [...h.queue].sort((a, b) => a.addedAt - b.addedAt);
        if (where?.matchId) rows = rows.filter((r) => where.matchId!.in.includes(r.matchId));
        return take ? rows.slice(0, take) : rows;
      },
      delete: async ({ where }: { where: { matchId: string } }) => {
        h.queue = h.queue.filter((q) => q.matchId !== where.matchId);
      },
    },
    aggregateMatch: {
      findMany: async ({ where }: { where: { externalId: { in: string[] } } }) =>
        h.aggregate.filter((a) => where.externalId.in.includes(a.externalId as string)),
      findUnique: async ({ where }: { where: { externalId: string } }) => h.aggregate.find((a) => a.externalId === where.externalId) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (h.aggregate.some((a) => a.externalId === data.externalId)) throw Object.assign(new Error("unique"), { code: "P2002" });
        const { participants, events, frames, ...rest } = data as Record<string, { create: unknown[] }>;
        h.aggregate.push({ ...rest, participants: participants.create, events: events.create, frames: frames.create });
        return rest;
      },
    },
    match: {
      findUnique: async ({ where }: { where: { gameId_externalId: { externalId: string } } }) =>
        h.teamIds.has(where.gameId_externalId.externalId) ? { id: `m-${where.gameId_externalId.externalId}`, isRemake: false, queueId: 420 } : null,
    },
  },
}));

vi.mock("@/games/lol/riot/client", async (orig) => {
  const real = await orig<typeof import("@/games/lol/riot/client")>();
  return {
    ...real,
    hasApiKey: () => true,
    getApexLeague: async () => {
      h.calls.league++;
      if (h.authError) throw new real.RiotAuthError(401);
      return { entries: h.league.map((puuid) => ({ puuid, leaguePoints: 1 })) };
    },
    getMatchIds: async (_p: string, puuid: string) => {
      h.calls.ids++;
      return h.idsByPuuid[puuid] ?? [];
    },
    getMatch: async (_p: string, id: string) => {
      h.calls.match.push(id);
      return dto(id, h.queueIdOf[id] ?? 420);
    },
    getTimeline: async () => {
      h.calls.timeline++;
      return timeline;
    },
  };
});

vi.mock("@/server/sync", () => ({
  isRiotAuthBlocked: () => h.blocked,
  markRiotAuthBlocked: () => {
    h.blocked = true;
  },
}));

vi.mock("@/server/aggregate/stored", () => ({
  loadStoredGame: async () => ({
    gameVersion: "16.23.1",
    durationSec: 1700,
    queueId: 420,
    winnerSide: 200,
    hasTimeline: false,
    participants: [{ side: 200, role: "MID", characterKey: "Ahri", win: true, kills: 1, deaths: 0, assists: 2, cs: 200, goldEarned: 9000, damageToChampions: 12000 }],
    events: [],
    frames: [],
  }),
}));

function dto(id: string, queueId: number) {
  return {
    metadata: { matchId: id },
    info: {
      gameVersion: "16.23.1",
      gameDuration: 1800,
      queueId,
      participants: Array.from({ length: 10 }, (_, k) => ({
        participantId: k + 1,
        puuid: `secret-puuid-${k}`,
        teamId: k < 5 ? 100 : 200,
        win: k < 5,
        teamPosition: "MIDDLE",
        individualPosition: "MIDDLE",
        championName: "Ahri",
        kills: 1,
        deaths: 2,
        assists: 3,
        totalMinionsKilled: 150,
        neutralMinionsKilled: 0,
        goldEarned: 9000,
        totalDamageDealtToChampions: 15000,
        riotIdGameName: "Someone",
      })),
    },
  };
}

const timeline = {
  info: {
    frames: [
      {
        timestamp: 60_000,
        events: [],
        participantFrames: Object.fromEntries(Array.from({ length: 10 }, (_, k) => [String(k + 1), { participantId: k + 1, totalGold: 1000 }])),
      },
    ],
  },
};

const NOW = new Date("2026-12-09T10:00:00Z");

beforeEach(async () => {
  Object.assign(analysisConfig.aggregate, { enabled: true, platforms: ["TR1"], dailyRequestBudget: 100, playersPerTick: 2, matchIdsPerPlayer: 5, matchesPerTick: 10 });
  h.collector = null;
  h.activeSyncs = 0;
  h.queue = [];
  h.aggregate = [];
  h.teamIds = new Set(["TR1_3"]);
  h.seq = 0;
  h.league = ["p1", "p2"];
  h.idsByPuuid = { p1: ["TR1_1", "TR1_2"], p2: ["TR1_2", "TR1_3"] };
  h.queueIdOf = {};
  h.calls = { league: 0, ids: 0, match: [], timeline: 0 };
  h.authError = false;
  h.blocked = false;
});

const tick = async (now = NOW) => (await import("@/server/aggregate/collector")).runAggregateTick(now);

describe("aggregate collector", () => {
  it("is off unless enabled", async () => {
    analysisConfig.aggregate.enabled = false;
    expect(await tick()).toBe("off");
    expect(h.calls.league).toBe(0);
  });

  it("collects fetched games once, derives the team match without a fetch, and stores no PUUIDs", async () => {
    expect(await tick()).toBe("ran");
    expect(h.calls.match).toEqual(["TR1_1", "TR1_2"]);
    expect(h.calls.timeline).toBe(2);
    const sources = h.aggregate.map((a) => a.source).sort();
    expect(sources).toEqual(["collector", "collector", "team"]);
    expect(JSON.stringify(h.aggregate)).not.toMatch(/puuid|secret-puuid|Someone/i);
    expect(h.queue).toHaveLength(0);
  });

  it("never fetches a game twice", async () => {
    await tick();
    h.calls.match = [];
    h.queue.push({ matchId: "TR1_1", platform: "TR1", tier: "CHALLENGER", addedAt: 99 });
    await tick();
    expect(h.calls.match).toEqual([]);
    expect(h.queue).toHaveLength(0);
  });

  it("yields to a team sync that is queued or running", async () => {
    h.activeSyncs = 1;
    expect(await tick()).toBe("yielded");
    expect(h.calls.league).toBe(0);
  });

  it("does nothing while paused", async () => {
    h.collector = { id: "singleton", paused: true, dayKey: "", requestsToday: 0, cursorJson: "{}", lastRunAt: null, lastError: null };
    expect(await tick()).toBe("paused");
    expect(h.calls.league).toBe(0);
  });

  it("stops when the daily budget is spent and resets on the next UTC day", async () => {
    analysisConfig.aggregate.dailyRequestBudget = 3; // league + two player lists, nothing left for matches
    expect(await tick()).toBe("ran");
    expect(h.calls.match).toEqual([]);
    expect(await tick()).toBe("budget");
    analysisConfig.aggregate.dailyRequestBudget = 100;
    expect(await tick(new Date("2026-12-10T10:00:00Z"))).toBe("ran");
    expect(h.calls.match.length).toBeGreaterThan(0);
  });

  it("on 401/403 it marks the shared auth block and stops", async () => {
    h.authError = true;
    expect(await tick()).toBe("auth-blocked");
    expect(h.blocked).toBe(true);
    expect(h.collector?.lastError).toBe("RIOT_AUTH");
    expect(await tick()).toBe("auth-blocked");
  });

  it("drops remakes and non-solo games without storing them", async () => {
    h.queueIdOf = { TR1_1: 440, TR1_2: 420 };
    await tick();
    expect(h.aggregate.map((a) => a.externalId)).toEqual(["TR1_2", "TR1_3"]);
  });
});
