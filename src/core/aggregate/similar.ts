// "What happened in similar games" (Phase 2.6 Part 2). Pure: every stat is a count over observed sides
// in the aggregate dataset. A game side is an observation: it wins or loses, has an archetype, and has one
// champion per role. Each level is reported separately with n, win rate and a 95% Wilson interval.
// Nothing is predicted: below the minimum sample a stat is hidden and the level says "not enough data".

import { rateStat, type RateStat } from "./stats";

export const DUO_PAIRS: [string, string][] = [
  ["BOT", "SUPPORT"],
  ["MID", "JUNGLE"],
  ["JUNGLE", "SUPPORT"],
  ["TOP", "JUNGLE"],
];

export interface SimParticipant {
  side: number;
  role: string | null;
  champion: string;
  win: boolean;
}

/** One stored game, with the archetype of each side (computed by the caller with the Phase 2 analysis). */
export interface SimGame {
  id: string;
  patch: string;
  archetypes: Record<number, string | null>;
  participants: SimParticipant[];
}

/** Our comp: one champion per role, the archetype of the comp, and optionally the enemy comp. */
export interface SimQuery {
  roles: Record<string, string | undefined>;
  archetype: string | null;
  enemy?: { roles: Record<string, string | undefined>; archetype: string | null };
}

export interface SimConfig {
  /** Minimum games for archetype, champion-in-archetype stats. */
  minSample: number;
  /** Minimum games for duo and lane matchup stats. */
  minSampleDuo: number;
}

interface Observation {
  gameId: string;
  win: boolean;
  archetype: string | null;
  enemyArchetype: string | null;
  champs: Record<string, string>;
  enemyChamps: Record<string, string>;
}

/** Each game contributes one observation per side. */
export function observations(games: SimGame[]): Observation[] {
  const out: Observation[] = [];
  for (const g of games) {
    for (const side of [100, 200]) {
      const other = side === 100 ? 200 : 100;
      const mine = g.participants.filter((p) => p.side === side);
      const theirs = g.participants.filter((p) => p.side === other);
      if (!mine.length) continue;
      out.push({
        gameId: g.id,
        win: mine.some((p) => p.win),
        archetype: g.archetypes[side] ?? null,
        enemyArchetype: g.archetypes[other] ?? null,
        champs: byRole(mine),
        enemyChamps: byRole(theirs),
      });
    }
  }
  return out;
}

function byRole(ps: SimParticipant[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of ps) if (p.role) out[p.role] = p.champion;
  return out;
}

export interface LevelItem {
  label: string;
  stat: RateStat;
}

export interface LevelReport {
  level: "archetype" | "duo" | "matchup" | "champion";
  /** Items that have a value to show (in order). Empty when nothing matched or no input given. */
  items: LevelItem[];
  /** Set when the level was asked for but no stat reaches its minimum sample (or no input given). */
  notEnoughData: boolean;
  /** Why the level is empty when there is no input at all. */
  missingInput?: "archetype" | "enemy";
}

export interface SimilarReport {
  gamesInDataset: number;
  patches: string[];
  levels: LevelReport[];
}

function level(
  name: LevelReport["level"],
  items: LevelItem[],
  missingInput?: LevelReport["missingInput"],
): LevelReport {
  const shown = items.filter((i) => !i.stat.hidden && i.stat.n > 0);
  return {
    level: name,
    items: shown,
    notEnoughData: !missingInput && shown.length === 0,
    ...(missingInput ? { missingInput } : {}),
  };
}

function wins(obs: Observation[]) {
  return obs.filter((o) => o.win).length;
}

/** Four levels, each with its own minimum sample. The query's comp is never adjusted to fit the data. */
export function similarReport(games: SimGame[], q: SimQuery, cfg: SimConfig): SimilarReport {
  const obs = observations(games);
  const patches = [...new Set(games.map((g) => g.patch).filter(Boolean))];
  const gamesInDataset = games.length;

  // 1. Archetype vs archetype (and enemy archetype when given).
  let archetypeLevel: LevelReport;
  if (!q.archetype) {
    archetypeLevel = { level: "archetype", items: [], notEnoughData: false, missingInput: "archetype" };
  } else {
    const sel = obs.filter(
      (o) => o.archetype === q.archetype && (!q.enemy?.archetype || o.enemyArchetype === q.enemy.archetype),
    );
    const label = q.enemy?.archetype ? `${q.archetype} vs ${q.enemy.archetype}` : `${q.archetype}`;
    archetypeLevel = level("archetype", [{ label, stat: rateStat(wins(sel), sel.length, cfg.minSample) }]);
  }

  // 2. Duo synergies: the same side plays both champions of the pair.
  const duoItems: LevelItem[] = [];
  for (const [a, b] of DUO_PAIRS) {
    const ca = q.roles[a];
    const cb = q.roles[b];
    if (!ca || !cb) continue;
    const sel = obs.filter((o) => o.champs[a] === ca && o.champs[b] === cb);
    duoItems.push({ label: `${ca} (${a}) + ${cb} (${b})`, stat: rateStat(wins(sel), sel.length, cfg.minSampleDuo) });
  }
  const duoLevel = level("duo", duoItems);

  // 3. Lane matchups: same role, our champion against the enemy's champion in that role.
  const matchItems: LevelItem[] = [];
  let enemyGiven = false;
  if (q.enemy) {
    for (const role of Object.keys(q.roles)) {
      const ours = q.roles[role];
      const theirs = q.enemy.roles[role];
      if (!ours || !theirs) continue;
      enemyGiven = true;
      const sel = obs.filter((o) => o.champs[role] === ours && o.enemyChamps[role] === theirs);
      matchItems.push({ label: `${role}: ${ours} vs ${theirs}`, stat: rateStat(wins(sel), sel.length, cfg.minSampleDuo) });
    }
  }
  const matchLevel = level("matchup", matchItems, q.enemy && enemyGiven ? undefined : "enemy");

  // 4. Champion inside this archetype: our champion in its role, on a side of our archetype.
  const champItems: LevelItem[] = [];
  if (q.archetype) {
    for (const role of Object.keys(q.roles)) {
      const ours = q.roles[role];
      if (!ours) continue;
      const sel = obs.filter((o) => o.champs[role] === ours && o.archetype === q.archetype);
      champItems.push({ label: `${ours} (${role}) in ${q.archetype}`, stat: rateStat(wins(sel), sel.length, cfg.minSample) });
    }
  }
  const champLevel = level("champion", champItems, q.archetype ? undefined : "archetype");

  return { gamesInDataset, patches, levels: [archetypeLevel, duoLevel, matchLevel, champLevel] };
}
