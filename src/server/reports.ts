import "server-only";
// Weekly team reports: built from stored data (no Riot calls), kept as history, one per team and week.

import { db } from "./db";
import { loadPlayerGames } from "./dashboard";
import { summarizeReport } from "./notify/summary";
import { analysisConfig } from "@/core/config";
import { teamWeekStart, utcOffsetMinutes } from "@/core/time";
import { buildWeeklyReport, reportDue, type WeeklyReportData } from "@/core/report/weekly";
import { FIXTURE_PREFIX } from "@/games/lol/ingest";
import type { GoalMetric } from "@/core/types";

/** Builds and stores the report for one past week. Returns null when it exists already or the team is too new. */
export async function buildAndStoreReport(teamId: string, week: Date) {
  const existing = await db.weeklyReport.findUnique({ where: { teamId_weekStart: { teamId, weekStart: week } }, select: { id: true } });
  if (existing) return null;
  const team = await db.team.findUnique({
    where: { id: teamId },
    include: { members: { include: { player: true }, orderBy: { slot: "asc" } }, goals: true },
  });
  if (!team) return null;
  const weekEnd = new Date(week.getTime() + 7 * 86_400_000);
  if (team.createdAt >= weekEnd) return null; // the team did not exist during that week

  const players = [];
  for (const m of team.members) {
    if (m.player.externalId.startsWith(FIXTURE_PREFIX)) continue;
    const games = await loadPlayerGames(m.player.id);
    const goals = team.goals
      .filter((g) => g.playerId === m.player.id && g.weekStart.getTime() === week.getTime())
      .map((g) => ({ id: g.id, metric: g.metric as GoalMetric, characterKey: g.characterKey, target: g.target }));
    players.push({ playerId: m.player.id, displayName: m.player.displayName, games, goals });
  }
  const data: WeeklyReportData = buildWeeklyReport(players, week, {
    form: analysisConfig.form,
    earlyCutoffMinutes: analysisConfig.early.cutoffMinutes,
    whatsNew: {
      form: analysisConfig.form,
      earlyCutoffMinutes: analysisConfig.early.cutoffMinutes,
      newChampionLookbackDays: analysisConfig.whatsNew.newChampionLookbackDays,
      lateSyncGraceDays: analysisConfig.whatsNew.lateSyncGraceDays,
      earlySpike: analysisConfig.whatsNew.earlySpike,
    },
  });
  // Templates that became valid during the week, by name (one COMP_UNLOCKED per template per day).
  const unlocks = await db.notification.findMany({
    where: { teamId, kind: "COMP_UNLOCKED", createdAt: { gte: week, lt: weekEnd } },
    select: { varsJson: true },
  });
  data.templatesUnlocked = [...new Set(unlocks.map((u) => (JSON.parse(u.varsJson) as { template?: string }).template ?? "").filter(Boolean))];
  const summary = await summarizeReport(data);
  try {
    return await db.weeklyReport.create({
      data: { teamId, weekStart: week, dataJson: JSON.stringify(data), summary, summarySource: summary ? "claude" : "template" },
    });
  } catch {
    return null; // another run stored it first (unique teamId + weekStart)
  }
}

/** Scheduler hook: stores last week's report for each team once it is Monday 10:00 or later in the team's time zone. */
export async function runWeeklyReports(now = new Date()) {
  const teams = await db.team.findMany({ select: { id: true, timezone: true } });
  const made: string[] = [];
  for (const t of teams) {
    const tz = t.timezone;
    const week = reportDue(now, utcOffsetMinutes(tz, now), (at) => teamWeekStart(tz, at));
    if (!week) continue;
    const r = await buildAndStoreReport(t.id, week);
    if (r) made.push(t.id);
  }
  return made;
}
