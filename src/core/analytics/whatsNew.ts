// "What's new since last visit": a pure diff between what the coach could have seen at `since`
// (games stored by then) and what is known now. No I/O here.

import type { GoalMetric, PlayerGame } from "../types";
import type { FormConfig } from "../config";
import { earlyGame, formTracking, goalProgress, summarize, type FormMetric, type GoalProgress } from "./index";

const DAY = 86_400_000;

export interface WhatsNewConfig {
  form: FormConfig;
  earlyCutoffMinutes: number;
  newChampionLookbackDays: number;
  /**
   * A game stored after the visit counts as new only if it was played at most this long before the visit.
   * Older games stored later (first bulk sync, newly added player) are history, not news.
   */
  lateSyncGraceDays: number;
  earlySpike: { minNewGames: number; minBaselineGames: number; ratio: number; minDiff: number; baselineDays: number };
}

export interface WhatsNewGoal {
  id: string;
  metric: GoalMetric;
  characterKey?: string | null;
  target: number;
  weekStart: Date;
}

export interface PlayerWhatsNew {
  newGames: {
    count: number;
    wins: number;
    losses: number;
    kda: number | null;
    games: { matchId: string; characterKey: string; win: boolean; kills: number; deaths: number; assists: number; startedAt: Date }[];
  };
  form: { newDrops: FormMetric[]; recovered: FormMetric[] };
  newChampions: { characterKey: string; games: number; wins: number }[];
  goals: { goalId: string; before: GoalProgress; after: GoalProgress; newlyAchieved: boolean }[];
  earlySpike: { newAvg: number; baselineAvg: number; newGames: number } | null;
  hasNews: boolean;
}

const storedAt = (g: PlayerGame) => (g.storedAt ?? g.startedAt).getTime();

export function playerWhatsNew(
  games: PlayerGame[],
  goals: WhatsNewGoal[],
  since: Date,
  now: Date,
  cfg: WhatsNewConfig,
): PlayerWhatsNew {
  const s = since.getTime();
  const graceFrom = s - cfg.lateSyncGraceDays * DAY;
  const isNew = (g: PlayerGame) => storedAt(g) > s && g.startedAt.getTime() >= graceFrom;
  const known = games.filter((g) => !isNew(g));
  const fresh = games.filter(isNew).sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());

  // new games
  const sum = summarize(fresh);
  const newGames = {
    count: fresh.length,
    wins: sum.wins,
    losses: fresh.length - sum.wins,
    kda: sum.kda,
    games: fresh.map((g) => ({
      matchId: g.matchId,
      characterKey: g.characterKey,
      win: g.win,
      kills: g.kills,
      deaths: g.deaths,
      assists: g.assists,
      startedAt: g.startedAt,
    })),
  };

  // form: warnings that appeared / disappeared since the last visit
  const before = formTracking(known, cfg.form, since);
  const after = formTracking(games, cfg.form, now);
  const beforeM = new Set(before.drops.map((d) => d.metric));
  const afterM = new Set(after.drops.map((d) => d.metric));
  const form = {
    newDrops: [...afterM].filter((m) => !beforeM.has(m)),
    recovered: after.enoughData ? [...beforeM].filter((m) => !afterM.has(m)) : [],
  };

  // champions in new games not played in the lookback window before the visit
  const lookFrom = s - cfg.newChampionLookbackDays * DAY;
  const recentlyPlayed = new Set(
    known.filter((g) => g.startedAt.getTime() >= lookFrom).map((g) => g.characterKey),
  );
  const champs = new Map<string, { games: number; wins: number }>();
  for (const g of fresh) {
    if (recentlyPlayed.has(g.characterKey)) continue;
    const c = champs.get(g.characterKey) ?? { games: 0, wins: 0 };
    c.games++;
    if (g.win) c.wins++;
    champs.set(g.characterKey, c);
  }
  const newChampions = [...champs.entries()]
    .map(([characterKey, c]) => ({ characterKey, ...c }))
    .sort((a, b) => b.games - a.games || a.characterKey.localeCompare(b.characterKey));

  // goals whose progress moved
  const goalRows = goals
    .map((goal) => {
      const b = goalProgress(goal, known, cfg.earlyCutoffMinutes);
      const a = goalProgress(goal, games, cfg.earlyCutoffMinutes);
      return { goalId: goal.id, before: b, after: a, newlyAchieved: a.achieved && !b.achieved };
    })
    .filter((r) => r.before.value !== r.after.value);

  // early-death spike: new games vs the player's own baseline before the visit
  const sp = cfg.earlySpike;
  const newEarly = earlyGame(fresh, cfg.earlyCutoffMinutes);
  const baseFrom = s - sp.baselineDays * DAY;
  const baseEarly = earlyGame(
    known.filter((g) => g.startedAt.getTime() >= baseFrom),
    cfg.earlyCutoffMinutes,
  );
  let earlySpike: PlayerWhatsNew["earlySpike"] = null;
  if (
    newEarly.games >= sp.minNewGames &&
    baseEarly.games >= sp.minBaselineGames &&
    newEarly.avgDeaths !== null &&
    baseEarly.avgDeaths !== null &&
    newEarly.avgDeaths >= baseEarly.avgDeaths * sp.ratio &&
    newEarly.avgDeaths - baseEarly.avgDeaths >= sp.minDiff
  ) {
    earlySpike = { newAvg: newEarly.avgDeaths, baselineAvg: baseEarly.avgDeaths, newGames: newEarly.games };
  }

  const hasNews =
    fresh.length > 0 ||
    form.newDrops.length > 0 ||
    form.recovered.length > 0 ||
    goalRows.length > 0 ||
    earlySpike !== null;
  return { newGames, form, newChampions, goals: goalRows, earlySpike, hasNews };
}

/**
 * Visit bookkeeping. A load more than `gapMs` after the previous one starts a new visit and moves the
 * "seen" baseline to the end of the previous visit; reloads within a visit keep the same baseline.
 */
export function rollVisit(
  state: { lastVisitAt: Date | null; seenAt: Date | null },
  now: Date,
  gapMs: number,
  firstVisitMs: number,
): { lastVisitAt: Date; seenAt: Date } {
  if (!state.lastVisitAt) return { lastVisitAt: now, seenAt: state.seenAt ?? new Date(now.getTime() - firstVisitMs) };
  if (now.getTime() - state.lastVisitAt.getTime() > gapMs) return { lastVisitAt: now, seenAt: state.lastVisitAt };
  return { lastVisitAt: now, seenAt: state.seenAt ?? state.lastVisitAt };
}
