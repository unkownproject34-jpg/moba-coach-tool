import "server-only";
// Builds the team dashboard payload from stored data (no Riot calls here).

import { db } from "./db";
import { analysisConfig } from "@/core/config";
import { championPool, earlyGame, formTracking, goalProgress, summarize, weekStart } from "@/core/analytics";
import { playerWhatsNew, type PlayerWhatsNew } from "@/core/analytics/whatsNew";
import type { GoalMetric, PlayerGame, Role } from "@/core/types";
import { COUNTED_QUEUES } from "@/games/lol/routing";

export async function loadPlayerGames(playerId: string): Promise<PlayerGame[]> {
  const cutoff = analysisConfig.early.cutoffMinutes * 60_000;
  const rows = await db.playerMatchStats.findMany({
    where: { playerId, match: { isRemake: false, queueId: { in: COUNTED_QUEUES } } },
    include: {
      match: { select: { id: true, externalId: true, startedAt: true, durationSec: true, timelineFetched: true, createdAt: true } },
      lol: { select: { visionScore: true } },
    },
    orderBy: { match: { startedAt: "desc" } },
  });
  const events = await db.matchEvent.findMany({
    where: {
      matchId: { in: rows.filter((r) => r.match.timelineFetched).map((r) => r.match.id) },
      type: "CHAMPION_KILL",
      timestampMs: { lt: cutoff },
    },
    select: { matchId: true, targetNo: true, timestampMs: true, dataJson: true },
  });
  const deathsByKey = new Map<string, { timestampMs: number; solo: boolean }[]>();
  for (const e of events) {
    const key = `${e.matchId}:${e.targetNo}`;
    const assists = e.dataJson ? ((JSON.parse(e.dataJson).assists as number[] | undefined) ?? []) : [];
    const list = deathsByKey.get(key) ?? [];
    list.push({ timestampMs: e.timestampMs, solo: assists.length === 0 });
    deathsByKey.set(key, list);
  }
  return rows.map((r) => ({
    matchId: r.match.externalId,
    startedAt: r.match.startedAt,
    durationSec: r.match.durationSec,
    win: r.win,
    role: (r.role as Role | null) ?? null,
    characterKey: r.characterKey,
    kills: r.kills,
    deaths: r.deaths,
    assists: r.assists,
    cs: r.cs,
    visionScore: r.lol?.visionScore ?? null,
    deathsTimeline: r.match.timelineFetched ? (deathsByKey.get(`${r.match.id}:${r.participantNo}`) ?? []) : null,
    storedAt: r.match.createdAt,
  }));
}

export async function buildDashboard(teamId: string, opts: { matchCount: number; week?: Date; now?: Date; userId?: string }) {
  const now = opts.now ?? new Date();
  const team = await db.team.findUnique({
    where: { id: teamId },
    include: { members: { include: { player: true }, orderBy: { slot: "asc" } } },
  });
  if (!team) return null;

  const ws = weekStart(opts.week ?? now, analysisConfig.weekUtcOffsetMinutes);
  const goals = await db.goal.findMany({ where: { teamId, weekStart: ws }, orderBy: { createdAt: "asc" } });
  const thresholds = { minGames: team.poolMinGames, minWinRate: team.poolMinWinRate, days: team.poolDays };
  const cutoffMin = analysisConfig.early.cutoffMinutes;

  // "What's new since last visit": baseline = this user's seenAt for this team (moved by POST /api/teams/[id]/visit)
  const wn = analysisConfig.whatsNew;
  const view = opts.userId ? await db.userTeamView.findUnique({ where: { userId_teamId: { userId: opts.userId, teamId } } }) : null;
  const since = view?.seenAt ?? new Date(now.getTime() - wn.firstVisitDays * 86_400_000);
  const currentWs = weekStart(now, analysisConfig.weekUtcOffsetMinutes);
  const currentGoals =
    currentWs.getTime() === ws.getTime()
      ? goals
      : await db.goal.findMany({ where: { teamId, weekStart: currentWs }, orderBy: { createdAt: "asc" } });
  const whatsNewCfg = {
    form: analysisConfig.form,
    earlyCutoffMinutes: cutoffMin,
    newChampionLookbackDays: wn.newChampionLookbackDays,
    lateSyncGraceDays: wn.lateSyncGraceDays,
    earlySpike: wn.earlySpike,
  };
  const whatsNew: { playerId: string; displayName: string; goals: { id: string; metric: GoalMetric; characterKey: string | null; target: number }[]; news: PlayerWhatsNew }[] = [];

  const players = [];
  for (const m of team.members) {
    const all = await loadPlayerGames(m.player.id);
    const lastN = all.slice(0, opts.matchCount);
    const myGoals = currentGoals.filter((goal) => goal.playerId === m.player.id);
    whatsNew.push({
      playerId: m.player.id,
      displayName: m.player.displayName,
      goals: myGoals.map((goal) => ({ id: goal.id, metric: goal.metric as GoalMetric, characterKey: goal.characterKey, target: goal.target })),
      news: playerWhatsNew(
        all,
        myGoals.map((goal) => ({ id: goal.id, metric: goal.metric as GoalMetric, characterKey: goal.characterKey, target: goal.target, weekStart: currentWs })),
        since,
        now,
        whatsNewCfg,
      ),
    });
    players.push({
      id: m.player.id,
      displayName: m.player.displayName,
      plannedRole: m.role,
      lastSyncedAt: m.player.lastSyncedAt,
      storedGames: all.length,
      summary: summarize(lastN),
      pool: championPool(all, thresholds, now),
      form: formTracking(all, analysisConfig.form, now),
      early: earlyGame(lastN, cutoffMin),
      matches: lastN.map((g) => ({
        matchId: g.matchId,
        startedAt: g.startedAt,
        durationSec: g.durationSec,
        win: g.win,
        role: g.role,
        characterKey: g.characterKey,
        kills: g.kills,
        deaths: g.deaths,
        assists: g.assists,
        csPerMin: g.durationSec ? g.cs / (g.durationSec / 60) : 0,
        visionScore: g.visionScore,
        earlyDeaths: g.deathsTimeline ? g.deathsTimeline.length : null,
      })),
      goals: goals
        .filter((goal) => goal.playerId === m.player.id)
        .map((goal) => ({
          id: goal.id,
          metric: goal.metric as GoalMetric,
          characterKey: goal.characterKey,
          target: goal.target,
          note: goal.note,
          progress: goalProgress(
            { metric: goal.metric as GoalMetric, characterKey: goal.characterKey, target: goal.target, weekStart: ws },
            all,
            cutoffMin,
          ),
        })),
    });
  }

  return {
    team: {
      id: team.id,
      name: team.name,
      platform: team.platform,
      poolMinGames: team.poolMinGames,
      poolMinWinRate: team.poolMinWinRate,
      poolDays: team.poolDays,
    },
    matchCount: opts.matchCount,
    weekStart: ws,
    generatedAt: now,
    config: { form: analysisConfig.form, earlyCutoffMinutes: cutoffMin },
    whatsNew: { since, players: whatsNew },
    autoSync: { enabled: analysisConfig.autoSync.enabled, intervalMinutes: analysisConfig.autoSync.intervalMinutes },
    players,
  };
}

export type Dashboard = NonNullable<Awaited<ReturnType<typeof buildDashboard>>>;
export type DashboardPlayer = Dashboard["players"][number];
