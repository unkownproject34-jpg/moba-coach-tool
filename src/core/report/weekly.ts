// Weekly team report data (pure). The stored JSON snapshot is the source of truth for the report page.

import type { PlayerGame, GoalMetric } from "../types";
import type { FormConfig } from "../config";
import { formTracking, goalProgress, summarize, type FormMetric } from "../analytics";
import { playerWhatsNew, type WhatsNewConfig } from "../analytics/whatsNew";

const DAY = 86_400_000;

export interface ReportGoal {
  id: string;
  metric: GoalMetric;
  characterKey: string | null;
  target: number;
}

export interface ReportPlayerInput {
  playerId: string;
  displayName: string;
  games: PlayerGame[];
  goals: ReportGoal[];
}

export interface WeeklyPlayerReport {
  playerId: string;
  displayName: string;
  games: number;
  wins: number;
  winRate: number | null;
  kda: number | null;
  csPerMin: number | null;
  newChampions: { characterKey: string; games: number; wins: number }[];
  formDrops: FormMetric[];
  goals: { total: number; achieved: number; missed: number };
}

export interface WeeklyReportData {
  weekStart: string;
  weekEnd: string;
  totals: { games: number; wins: number; winRate: number | null; kda: number | null; csPerMin: number | null };
  players: WeeklyPlayerReport[];
  /** Saved brief templates that became valid during the week (added by the server; absent in older reports). */
  templatesUnlocked?: string[];
}

/**
 * Builds the numbers for one past week [weekStart, weekStart + 7d). `games` should contain all games
 * of the player (any role); the week filter happens here. Goal outcomes are final: the week is over.
 */
export function buildWeeklyReport(
  players: ReportPlayerInput[],
  weekStart: Date,
  cfg: { form: FormConfig; earlyCutoffMinutes: number; whatsNew: WhatsNewConfig },
): WeeklyReportData {
  const weekEnd = new Date(weekStart.getTime() + 7 * DAY);
  const inWeek = (g: PlayerGame) => g.startedAt.getTime() >= weekStart.getTime() && g.startedAt.getTime() < weekEnd.getTime();

  const out: WeeklyPlayerReport[] = [];
  const all: PlayerGame[] = [];
  for (const p of players) {
    const week = p.games.filter(inWeek);
    all.push(...week);
    const s = summarize(week);
    // "new champions" = champions not played in the lookback window before the week
    const news = playerWhatsNew(p.games, [], weekStart, weekEnd, cfg.whatsNew).newChampions;
    const form = formTracking(p.games.filter((g) => g.startedAt.getTime() < weekEnd.getTime()), cfg.form, weekEnd);
    const goalRows = p.goals.map((goal) => goalProgress({ ...goal, weekStart }, p.games, cfg.earlyCutoffMinutes));
    out.push({
      playerId: p.playerId,
      displayName: p.displayName,
      games: s.games,
      wins: s.wins,
      winRate: s.winRate,
      kda: s.kda,
      csPerMin: s.csPerMin,
      newChampions: news,
      formDrops: form.drops.map((d) => d.metric),
      goals: {
        total: goalRows.length,
        achieved: goalRows.filter((g) => g.achieved).length,
        missed: goalRows.filter((g) => !g.achieved).length,
      },
    });
  }
  const t = summarize(all);
  return {
    weekStart: weekStart.toISOString(),
    weekEnd: weekEnd.toISOString(),
    totals: { games: t.games, wins: t.wins, winRate: t.winRate, kda: t.kda, csPerMin: t.csPerMin },
    players: out,
  };
}

/** Report hour (team local time) on Monday: the report for the week before is due from then on. */
export const REPORT_DUE_HOUR = 10;

/**
 * The week (local Monday 00:00 as a UTC instant) that is due for a report at `now`, or null when it
 * is not yet time. Due = Monday at or after REPORT_DUE_HOUR local time, reporting the week before.
 */
export function reportDue(now: Date, utcOffsetMinutes: number, weekStartOf: (at: Date) => Date): Date | null {
  const local = new Date(now.getTime() + utcOffsetMinutes * 60_000);
  const isMonday = (local.getUTCDay() + 6) % 7 === 0;
  if (!isMonday || local.getUTCHours() < REPORT_DUE_HOUR) return null;
  return weekStartOf(new Date(now.getTime() - 7 * DAY));
}
