import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RateLimiter, parseRateLimits } from "@/games/lol/riot/rateLimiter";
import { RiotAuthError, RiotNotFoundError, __setFetch, getMatch } from "@/games/lol/riot/client";
import { mapMatch, mapParticipant, mapTimeline, normaliseRole } from "@/games/lol/mapping";
import { parseRiotId, regionalFor } from "@/games/lol/routing";
import type { MatchDto, TimelineDto } from "@/games/lol/riot/types";

function fakeClock() {
  let t = 0;
  return {
    now: () => t,
    sleep: async (ms: number) => {
      t += ms;
    },
    get t() {
      return t;
    },
  };
}

describe("RateLimiter", () => {
  it("parses limit specs", () => {
    expect(parseRateLimits("20:1,100:120")).toEqual([
      { count: 20, windowMs: 1000 },
      { count: 100, windowMs: 120000 },
    ]);
    expect(parseRateLimits("garbage")).toHaveLength(2);
  });

  it("never exceeds any window", async () => {
    const clock = fakeClock();
    const rl = new RateLimiter(parseRateLimits("20:1,100:120"), clock, 0);
    const stamps: number[] = [];
    for (let i = 0; i < 130; i++) {
      await rl.acquire();
      stamps.push(clock.now());
    }
    for (let i = 0; i < stamps.length; i++) {
      expect(stamps.filter((s) => s >= stamps[i] && s < stamps[i] + 1000).length).toBeLessThanOrEqual(20);
      expect(stamps.filter((s) => s >= stamps[i] && s < stamps[i] + 120000).length).toBeLessThanOrEqual(100);
    }
    expect(stamps[100]).toBeGreaterThanOrEqual(120000);
  });

  it("honours a pause", async () => {
    const clock = fakeClock();
    const rl = new RateLimiter([{ count: 100, windowMs: 1000 }], clock, 0);
    rl.pauseFor(5000);
    await rl.acquire();
    expect(clock.now()).toBe(5000);
  });
});

describe("Riot client", () => {
  const prevKey = process.env.RIOT_API_KEY;
  beforeEach(() => {
    process.env.RIOT_API_KEY = "fake-key";
  });
  afterEach(() => {
    process.env.RIOT_API_KEY = prevKey;
  });

  it("waits Retry-After on 429 then succeeds, sending the key only as a header", async () => {
    const clock = fakeClock();
    const rl = new RateLimiter([{ count: 100, windowMs: 1000 }], clock, 0);
    const calls: { url: string; headers: Record<string, string> }[] = [];
    const responses = [
      new Response("", { status: 429, headers: { "Retry-After": "3" } }),
      new Response(JSON.stringify({ metadata: { matchId: "TR1_1" } }), { status: 200 }),
    ];
    __setFetch(
      vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(url), headers: init?.headers as Record<string, string> });
        return responses.shift()!;
      }) as typeof fetch,
      rl,
    );
    const m = await getMatch("TR1", "TR1_1");
    expect(m.metadata.matchId).toBe("TR1_1");
    expect(calls).toHaveLength(2);
    expect(clock.now()).toBeGreaterThanOrEqual(3000);
    expect(calls[0].url).toBe("https://europe.api.riotgames.com/lol/match/v5/matches/TR1_1");
    expect(calls[0].url).not.toContain("fake-key");
    expect(calls[0].headers["X-Riot-Token"]).toBe("fake-key");
  });

  it("maps 401/403 to RiotAuthError and 404 to RiotNotFoundError", async () => {
    const rl = new RateLimiter([{ count: 100, windowMs: 1000 }], fakeClock(), 0);
    __setFetch((async () => new Response("", { status: 403 })) as typeof fetch, rl);
    await expect(getMatch("TR1", "x")).rejects.toBeInstanceOf(RiotAuthError);
    __setFetch((async () => new Response("", { status: 404 })) as typeof fetch, rl);
    await expect(getMatch("TR1", "x")).rejects.toBeInstanceOf(RiotNotFoundError);
  });

  it("throws RiotAuthError without calling the API when no key is set", async () => {
    delete process.env.RIOT_API_KEY;
    const f = vi.fn();
    __setFetch(f as unknown as typeof fetch);
    await expect(getMatch("TR1", "x")).rejects.toBeInstanceOf(RiotAuthError);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("routing", () => {
  it("parses Riot IDs at the last #", () => {
    expect(parseRiotId("Some Name#TR1")).toEqual({ gameName: "Some Name", tagLine: "TR1" });
    expect(parseRiotId("a#b#EUW")).toEqual({ gameName: "a#b", tagLine: "EUW" });
    expect(parseRiotId("NoTag")).toBeNull();
    expect(parseRiotId("Name#")).toBeNull();
  });
  it("routes TR1 to europe", () => {
    expect(regionalFor("TR1")).toBe("europe");
    expect(regionalFor("KR")).toBe("asia");
  });
});

describe("mapping", () => {
  const participant = {
    puuid: "p1",
    participantId: 5,
    teamId: 100,
    win: true,
    teamPosition: "UTILITY",
    individualPosition: "UTILITY",
    championName: "Rell",
    championId: 526,
    kills: 1,
    deaths: 2,
    assists: 15,
    totalMinionsKilled: 30,
    neutralMinionsKilled: 4,
    goldEarned: 9000,
    totalDamageDealtToChampions: 8000,
    visionScore: 70,
    wardsPlaced: 30,
    wardsKilled: 8,
    visionWardsBoughtInGame: 9,
    riotIdGameName: "Sup",
    riotIdTagline: "TR1",
  };
  const match: MatchDto = {
    metadata: { matchId: "TR1_9", participants: ["p1"] },
    info: { gameCreation: 1, gameStartTimestamp: 1_700_000_000_000, gameDuration: 1500, queueId: 420, participants: [participant] },
  };

  it("normalises roles", () => {
    expect(normaliseRole("UTILITY")).toBe("SUPPORT");
    expect(normaliseRole("BOTTOM")).toBe("BOT");
    expect(normaliseRole("", "MIDDLE")).toBe("MID");
    expect(normaliseRole("Invalid")).toBeNull();
  });

  it("maps match and participant, separating LoL-only fields", () => {
    expect(mapMatch(match)).toMatchObject({ externalId: "TR1_9", durationSec: 1500, queueId: 420, isRemake: false });
    expect(mapMatch({ ...match, info: { ...match.info, gameDuration: 200 } }).isRemake).toBe(true);
    const { generic, lol } = mapParticipant(participant);
    expect(generic).toMatchObject({ role: "SUPPORT", characterKey: "Rell", cs: 34, participantNo: 5 });
    expect(generic).not.toHaveProperty("visionScore");
    expect(lol).toMatchObject({ visionScore: 70, controlWardsBought: 9, summonerName: "Sup#TR1" });
  });

  it("keeps kill events and per-minute frames from timelines", () => {
    const tl: TimelineDto = {
      metadata: { matchId: "TR1_9" },
      info: {
        frameInterval: 60000,
        frames: [
          {
            timestamp: 60000,
            participantFrames: { "5": { participantId: 5, position: { x: 1, y: 2 }, totalGold: 600, minionsKilled: 3 } },
            events: [
              { type: "WARD_PLACED", timestamp: 61000, creatorId: 5, wardType: "CONTROL_WARD" },
              { type: "WARD_KILL", timestamp: 62000, killerId: 7, wardType: "YELLOW_TRINKET" },
              { type: "ITEM_PURCHASED", timestamp: 63000 },
              { type: "CHAMPION_KILL", timestamp: 90000, killerId: 7, victimId: 5, assistingParticipantIds: [8], position: { x: 10, y: 20 } },
            ],
          },
        ],
      },
    };
    const rows = mapTimeline(tl);
    expect(rows.map((r) => r.type).sort()).toEqual(["CHAMPION_KILL", "FRAME", "WARD_KILL", "WARD_PLACED"]);
    const placed = rows.find((r) => r.type === "WARD_PLACED")!;
    expect(placed).toMatchObject({ actorNo: 5, x: null, y: null });
    expect(JSON.parse(placed.dataJson!)).toEqual({ wardType: "CONTROL_WARD" });
    expect(rows.find((r) => r.type === "WARD_KILL")!.actorNo).toBe(7);
    const kill = rows.find((r) => r.type === "CHAMPION_KILL")!;
    expect(kill).toMatchObject({ actorNo: 7, targetNo: 5, x: 10, y: 20 });
    expect(JSON.parse(kill.dataJson!)).toEqual({ assists: [8] });
  });
});
