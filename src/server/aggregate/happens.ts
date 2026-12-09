import "server-only";
// "What happens" loader (Phase 2.6 Part 3): similar sides from the aggregate dataset, plus the team-internal
// games of our own tracked players. Aggregated only: no player is named in the aggregate half.

import { db } from "@/server/db";
import { analysisConfig } from "@/core/config";
import { goldByMinute, type AggFrame } from "@/core/aggregate/record";
import { archetypesOf } from "./similar";
import type { SimParticipant } from "@/core/aggregate/similar";
import { teamInternal, type HappensSide, type HappensEvent, type HappensConfig, type ObjectiveKind } from "@/core/aggregate/happens";
import { MAX_SIMILAR_GAMES } from "./similar";
import type { AttrMap } from "@/core/comp/types";

export interface HappensInput {
  roles: Record<string, string | undefined>;
  archetype: string | null;
}

export function happensConfig(): HappensConfig {
  const h = analysisConfig.aggregate.happens;
  return { minSample: analysisConfig.aggregate.minSample, ...h };
}

/** A side is similar when it has enough of the comp's champions in their roles (and the archetype, when given). */
export function sideIsSimilar(
  participants: SimParticipant[],
  side: number,
  input: HappensInput,
  sideArchetype: string | null,
  minRoleMatch: number,
): boolean {
  const given = Object.entries(input.roles).filter(([, c]) => c) as [string, string][];
  if (!given.length) return false;
  const mine = participants.filter((p) => p.side === side && p.role);
  const hits = given.filter(([role, champ]) => mine.some((p) => p.role === role && p.champion === champ)).length;
  if (hits < Math.min(minRoleMatch, given.length)) return false;
  return !input.archetype || sideArchetype === input.archetype;
}

export async function loadHappensSides(patches: string[], input: HappensInput, attrs: AttrMap) {
  const keys = Object.values(input.roles).filter((c): c is string => Boolean(c));
  if (!patches.length || !keys.length) return { sides: [] as HappensSide[], games: 0 };
  const rows = await db.aggregateMatch.findMany({
    where: { patch: { in: patches }, hasTimeline: true, participants: { some: { characterKey: { in: keys } } } },
    orderBy: { collectedAt: "desc" },
    take: MAX_SIMILAR_GAMES,
    select: {
      id: true,
      durationSec: true,
      winnerSide: true,
      participants: { select: { side: true, role: true, characterKey: true, win: true } },
      events: { select: { type: true, timestampMs: true, side: true } },
      frames: { select: { minute: true, side: true, gold: true } },
    },
  });
  const sides: HappensSide[] = [];
  let games = 0;
  for (const r of rows) {
    const parts: SimParticipant[] = r.participants.map((p) => ({ side: p.side, role: p.role, champion: p.characterKey, win: p.win }));
    const archetypes = archetypesOf(parts, attrs);
    const frames = r.frames as AggFrame[];
    const byMin = goldByMinute(frames);
    let any = false;
    for (const side of [100, 200]) {
      if (!sideIsSimilar(parts, side, input, archetypes[side] ?? null, analysisConfig.aggregate.happens.minRoleMatch)) continue;
      any = true;
      const other = side === 100 ? 200 : 100;
      const goldDiff: Record<number, number> = {};
      for (const [minute, g] of byMin) {
        if (g.blue && g.red) goldDiff[minute] = side === 100 ? g.blue - g.red : g.red - g.blue;
      }
      const events: HappensEvent[] = r.events
        .filter((e) => (e.side === side || e.side === other) && ["DRAGON", "HERALD", "GRUB", "TOWER", "BARON"].includes(e.type))
        .map((e) => ({ type: e.type as ObjectiveKind, timeSec: e.timestampMs / 1000, mine: e.side === side }));
      sides.push({ gameId: r.id, win: r.winnerSide === side, durationSec: r.durationSec, goldDiff, events });
    }
    if (any) games++;
  }
  return { sides, games };
}

/** Our own games: team matches where two or more tracked players ran the comp's champions on one side. */
export async function loadTeamInternal(memberPlayerIds: string[], input: HappensInput) {
  const cfg = analysisConfig.aggregate.minSample;
  const rows = await db.playerMatchStats.findMany({
    where: { playerId: { in: memberPlayerIds } },
    select: { matchId: true },
  });
  const matchIds = [...new Set(rows.map((r) => r.matchId))];
  if (!matchIds.length) return teamInternal([], input.roles, cfg);
  const matches = await db.match.findMany({
    where: { id: { in: matchIds } },
    select: {
      id: true,
      participants: { select: { side: true, win: true, role: true, characterKey: true, playerId: true } },
    },
  });
  const flat = matches.flatMap((m) => {
    const players = m.participants.map((p) => ({ playerId: p.playerId, role: p.role, champion: p.characterKey, side: p.side }));
    return [100, 200].map((side) => ({
      matchId: m.id,
      side,
      win: m.participants.some((p) => p.side === side && p.win),
      players,
    }));
  });
  return teamInternal(flat, input.roles, cfg);
}
