// LoL mapping into the game-agnostic aggregate shape (src/core/aggregate/record.ts).
// Pure: no database or Riot calls, so it is unit tested with hand-written payloads.

import { collapseFrames, type AggEvent, type AggFrame, type AggGame, type AggParticipant, type Objective } from "@/core/aggregate/record";

/** Riot side: participants 1-5 are blue (100), 6-10 red (200). */
export function sideOf(participantNo: number): number {
  return participantNo <= 5 ? 100 : 200;
}

/** Minute index used for frames: the timeline has one frame per minute, at timestamp = minute * 60000. */
export function minuteOf(timestampMs: number): number {
  return Math.round(timestampMs / 60_000);
}

/**
 * Objective of an ELITE_MONSTER_KILL / BUILDING_KILL timeline event, or null when it is not one we keep.
 * Monster kills: the killer's side took it. Building kills: the building belongs to `teamId`, so the other side took the tower.
 */
export function objectiveOf(e: {
  type: string;
  monsterType?: string;
  buildingType?: string;
  towerType?: string;
  teamId?: number;
  killerSide?: number;
}): { type: Objective; side: number } | null {
  if (e.type === "ELITE_MONSTER_KILL" && e.killerSide) {
    const map: Record<string, Objective> = { DRAGON: "DRAGON", RIFTHERALD: "HERALD", HORDE: "GRUB", BARON_NASHOR: "BARON" };
    const type = e.monsterType ? map[e.monsterType] : undefined;
    return type ? { type, side: e.killerSide } : null;
  }
  if (e.type === "BUILDING_KILL" && e.buildingType === "TOWER_BUILDING" && e.teamId) {
    return { type: "TOWER", side: e.teamId === 100 ? 200 : 100 };
  }
  return null;
}

/** Minimal shape of a Riot match-v5 participant that the aggregate needs. */
export interface DtoParticipant {
  participantId: number;
  teamId: number;
  win: boolean;
  teamPosition?: string;
  individualPosition?: string;
  championName: string;
  kills: number;
  deaths: number;
  assists: number;
  totalMinionsKilled?: number;
  neutralMinionsKilled?: number;
  goldEarned?: number;
  totalDamageDealtToChampions?: number;
}

/** Riot payloads, reduced to what the aggregate stores. `role` comes from the caller (normaliseRole). */
export function fromRiot(input: {
  gameVersion: string;
  gameDuration: number;
  queueId: number;
  participants: (DtoParticipant & { role: string | null })[];
  timeline?: {
    events: { type: string; timestamp: number; killerId?: number; monsterType?: string; buildingType?: string; teamId?: number }[];
    frames: { timestamp: number; participantFrames: { participantId: number; totalGold: number }[] }[];
  };
}): AggGame {
  const participants: AggParticipant[] = input.participants.map((p) => ({
    side: p.teamId,
    role: p.role,
    characterKey: p.championName,
    win: p.win,
    kills: p.kills,
    deaths: p.deaths,
    assists: p.assists,
    cs: (p.totalMinionsKilled ?? 0) + (p.neutralMinionsKilled ?? 0),
    goldEarned: p.goldEarned ?? 0,
    damageToChampions: p.totalDamageDealtToChampions ?? 0,
  }));
  const events: AggEvent[] = [];
  const frames: AggFrame[] = [];
  if (input.timeline) {
    for (const f of input.timeline.frames) {
      for (const pf of f.participantFrames) {
        frames.push({ minute: minuteOf(f.timestamp), side: sideOf(pf.participantId), gold: pf.totalGold });
      }
    }
    for (const e of input.timeline.events) {
      const obj = objectiveOf({ ...e, killerSide: e.killerId ? sideOf(e.killerId) : undefined });
      if (obj) events.push({ type: obj.type, timestampMs: e.timestamp, side: obj.side });
    }
  }
  return {
    gameVersion: input.gameVersion,
    durationSec: input.gameDuration,
    queueId: input.queueId,
    winnerSide: participants.find((p) => p.win)?.side ?? 0,
    hasTimeline: Boolean(input.timeline),
    participants,
    events,
    frames: collapseFrames(frames),
  };
}
