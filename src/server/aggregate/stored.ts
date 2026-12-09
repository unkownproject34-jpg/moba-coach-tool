import "server-only";
// Derives an aggregate game from a team match that is already stored (never fetched again).

import { db } from "@/server/db";
import { collapseFrames, type AggEvent, type AggFrame, type AggGame, type Objective } from "@/core/aggregate/record";
import { minuteOf, objectiveOf, sideOf } from "@/games/lol/aggregateMapping";

export async function loadStoredGame(matchId: string): Promise<AggGame | null> {
  const m = await db.match.findUnique({
    where: { id: matchId },
    select: {
      gameVersion: true,
      durationSec: true,
      participants: {
        select: {
          participantNo: true,
          side: true,
          win: true,
          role: true,
          characterKey: true,
          kills: true,
          deaths: true,
          assists: true,
          cs: true,
          goldEarned: true,
          damageToChampions: true,
        },
      },
      events: {
        where: { type: { in: ["ELITE_MONSTER_KILL", "BUILDING_KILL", "FRAME"] } },
        select: { type: true, timestampMs: true, actorNo: true, dataJson: true },
      },
    },
  });
  if (!m) return null;
  const events: AggEvent[] = [];
  const frames: AggFrame[] = [];
  let hasTimeline = false;
  for (const e of m.events) {
    const data = (e.dataJson ? JSON.parse(e.dataJson) : {}) as Record<string, unknown>;
    if (e.type === "FRAME") {
      hasTimeline = true;
      if (e.actorNo) frames.push({ minute: minuteOf(e.timestampMs), side: sideOf(e.actorNo), gold: Number(data.gold ?? 0) });
      continue;
    }
    const obj = objectiveOf({
      type: e.type,
      monsterType: data.monsterType as string | undefined,
      buildingType: data.buildingType as string | undefined,
      teamId: data.teamId as number | undefined,
      killerSide: e.actorNo ? sideOf(e.actorNo) : undefined,
    });
    if (obj) events.push({ type: obj.type as Objective, timestampMs: e.timestampMs, side: obj.side });
  }
  return {
    gameVersion: m.gameVersion ?? "",
    durationSec: m.durationSec,
    queueId: 420,
    winnerSide: m.participants.find((p) => p.win)?.side ?? 0,
    hasTimeline,
    participants: m.participants.map((p) => ({
      side: p.side,
      role: p.role,
      characterKey: p.characterKey,
      win: p.win,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      cs: p.cs,
      goldEarned: p.goldEarned,
      damageToChampions: p.damageToChampions,
    })),
    events,
    frames: collapseFrames(frames),
  };
}
