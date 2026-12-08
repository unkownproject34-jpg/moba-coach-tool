import { describe, it, expect, vi, beforeEach } from "vitest";
import { isInactive, enabledKinds, localDayKey, ALERT_KINDS } from "@/core/notify/rules";
import { buildWeeklyReport, reportDue, REPORT_DUE_HOUR, type ReportPlayerInput } from "@/core/report/weekly";
import { weekStart } from "@/core/analytics";
import { analysisConfig } from "@/core/config";
import type { PlayerGame } from "@/core/types";

const DAY = 86_400_000;
const OFFSET = 180; // Europe/Istanbul

const state = vi.hoisted(() => ({
  existing: new Set<string>(), // `${userId}|${dedupeKey}`
  created: [] as { userId: string; dedupeKey: string }[],
}));

vi.mock("@/server/db", () => ({
  db: {
    notification: {
      findMany: async ({ where }: { where: { dedupeKey: string; userId: { in: string[] } } }) =>
        where.userId.in.filter((u) => state.existing.has(`${u}|${where.dedupeKey}`)).map((userId) => ({ userId })),
      createMany: async ({ data }: { data: { userId: string; dedupeKey: string }[] }) => {
        state.created.push(...data.map((d) => ({ userId: d.userId, dedupeKey: d.dedupeKey })));
        return { count: data.length };
      },
    },
  },
}));

import { inAppChannel } from "@/server/notify/channels";

function game(id: string, startedAt: Date, champion: string, win: boolean): PlayerGame {
  return {
    matchId: id,
    startedAt,
    durationSec: 1800,
    win,
    role: "MID",
    characterKey: champion,
    kills: 5,
    deaths: 2,
    assists: 6,
    cs: 180,
    visionScore: 20,
    deathsTimeline: null,
    storedAt: startedAt,
  } as PlayerGame;
}

const cfg = {
  form: analysisConfig.form,
  earlyCutoffMinutes: 15,
  whatsNew: {
    form: analysisConfig.form,
    earlyCutoffMinutes: 15,
    newChampionLookbackDays: 30,
    lateSyncGraceDays: 2,
    earlySpike: analysisConfig.whatsNew.earlySpike,
  },
};

beforeEach(() => {
  state.existing = new Set();
  state.created = [];
});

describe("inactivity", () => {
  const now = new Date("2026-12-09T10:00:00Z");
  it("flags a player after the threshold, not before", () => {
    expect(isInactive(new Date("2026-12-07T10:00:00Z"), now, 3)).toBe(false);
    expect(isInactive(new Date("2026-12-06T09:00:00Z"), now, 3)).toBe(true);
  });
  it("does not flag players with no games at all", () => {
    expect(isInactive(null, now, 3)).toBe(false);
  });
});

describe("alert switches", () => {
  it("every kind is on unless switched off for the team", () => {
    expect([...enabledKinds([])].sort()).toEqual([...ALERT_KINDS].sort());
    const on = enabledKinds([{ kind: "INACTIVE", enabled: false }]);
    expect(on.has("INACTIVE")).toBe(false);
    expect(on.has("FORM_DROP")).toBe(true);
  });
  it("day key uses team local time", () => {
    // 23:30 UTC on the 8th is already the 9th in Istanbul
    expect(localDayKey(new Date("2026-12-08T23:30:00Z"), OFFSET)).toBe("2026-12-09");
  });
});

describe("weekly report due time", () => {
  const ws = (at: Date) => weekStart(at, OFFSET);
  it("is due on Monday at or after 10:00 team time, for the week before", () => {
    // Monday 2026-12-07 10:00 Istanbul = 07:00 UTC
    const due = reportDue(new Date("2026-12-07T07:00:00Z"), OFFSET, ws);
    expect(due).not.toBeNull();
    // previous week's Monday (local 2026-11-30 00:00 Istanbul)
    expect(due!.toISOString()).toBe("2026-11-29T21:00:00.000Z");
  });
  it("is not due before 10:00 on Monday or on other days", () => {
    expect(reportDue(new Date("2026-12-07T06:59:00Z"), OFFSET, ws)).toBeNull(); // 09:59 local
    expect(reportDue(new Date("2026-12-08T07:00:00Z"), OFFSET, ws)).toBeNull(); // Tuesday
    expect(REPORT_DUE_HOUR).toBe(10);
  });
});

describe("weekly report content", () => {
  const weekStartDate = new Date("2026-11-30T00:00:00+03:00");
  const inWeek = (d: number) => new Date(weekStartDate.getTime() + d * DAY + 12 * 3_600_000);

  it("counts only games in the week and reports goal outcomes", () => {
    const players: ReportPlayerInput[] = [
      {
        playerId: "p1",
        displayName: "Alpha#TR1",
        games: [
          game("a", inWeek(0), "Ahri", true),
          game("b", inWeek(2), "Ahri", false),
          game("old", new Date(weekStartDate.getTime() - DAY), "Jinx", true), // previous week: excluded
        ],
        goals: [{ id: "g1", metric: "GAMES_TOTAL", characterKey: null, target: 2 }, { id: "g2", metric: "GAMES_TOTAL", characterKey: null, target: 5 }],
      },
    ];
    const r = buildWeeklyReport(players, weekStartDate, cfg);
    const p = r.players[0];
    expect(p.games).toBe(2);
    expect(p.wins).toBe(1);
    expect(r.totals.games).toBe(2);
    expect(p.goals).toEqual({ total: 2, achieved: 1, missed: 1 });
    expect(p.newChampions.map((c) => c.characterKey)).toEqual(["Ahri"]);
  });

  it("sums team totals across players", () => {
    const players: ReportPlayerInput[] = [
      { playerId: "p1", displayName: "A", games: [game("a", inWeek(1), "Ahri", true)], goals: [] },
      { playerId: "p2", displayName: "B", games: [game("b", inWeek(3), "Jinx", false)], goals: [] },
    ];
    const r = buildWeeklyReport(players, weekStartDate, cfg);
    expect(r.totals.games).toBe(2);
    expect(r.totals.winRate).toBe(0.5);
  });
});

describe("in-app channel", () => {
  it("stores one row per user and skips users that already have the event", async () => {
    state.existing.add("u1|FORM_DROP|p1|m");
    await inAppChannel.deliver({
      teamId: "t1",
      userIds: ["u1", "u2"],
      payload: { kind: "FORM_DROP", playerId: "p1", messageKey: "notify.formDrop", vars: { player: "A", metric: "kda" }, dedupeKey: "FORM_DROP|p1|m" },
    });
    expect(state.created).toEqual([{ userId: "u2", dedupeKey: "FORM_DROP|p1|m" }]);
  });
});
