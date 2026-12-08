// Pure mapping from Riot DTOs to our storage shapes (no DB access → unit-testable).

import type { Role } from "@/core/types";
import { analysisConfig } from "@/core/config";
import type { MatchDto, ParticipantDto, TimelineDto } from "./riot/types";

export function normaliseRole(teamPosition?: string, individualPosition?: string): Role | null {
  const p = (teamPosition || individualPosition || "").toUpperCase();
  switch (p) {
    case "TOP":
      return "TOP";
    case "JUNGLE":
      return "JUNGLE";
    case "MIDDLE":
    case "MID":
      return "MID";
    case "BOTTOM":
    case "BOT":
      return "BOT";
    case "UTILITY":
    case "SUPPORT":
      return "SUPPORT";
    default:
      return null;
  }
}

export function isRemake(m: MatchDto): boolean {
  return (
    m.info.gameDuration < analysisConfig.minGameDurationSec ||
    m.info.participants.some((p) => p.gameEndedInEarlySurrender)
  );
}

export function mapMatch(m: MatchDto) {
  // Before patch 11.20 gameDuration was in ms; normalise defensively.
  const dur = m.info.gameDuration > 100_000 ? Math.round(m.info.gameDuration / 1000) : m.info.gameDuration;
  return {
    externalId: m.metadata.matchId,
    startedAt: new Date(m.info.gameStartTimestamp ?? m.info.gameCreation),
    durationSec: dur,
    queueId: m.info.queueId,
    gameVersion: m.info.gameVersion ?? null,
    isRemake: isRemake(m),
  };
}

export function mapParticipant(p: ParticipantDto) {
  return {
    generic: {
      playerExternalId: p.puuid,
      participantNo: p.participantId,
      side: p.teamId,
      win: p.win,
      role: normaliseRole(p.teamPosition, p.individualPosition),
      characterKey: p.championName,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      cs: (p.totalMinionsKilled ?? 0) + (p.neutralMinionsKilled ?? 0),
      goldEarned: p.goldEarned ?? 0,
      damageToChampions: p.totalDamageDealtToChampions ?? 0,
    },
    lol: {
      championId: p.championId,
      visionScore: p.visionScore ?? 0,
      wardsPlaced: p.wardsPlaced ?? 0,
      wardsKilled: p.wardsKilled ?? 0,
      controlWardsBought: p.visionWardsBoughtInGame ?? 0,
      teamPosition: p.teamPosition || null,
      individualPosition: p.individualPosition || null,
      totalMinionsKilled: p.totalMinionsKilled ?? 0,
      neutralMinionsKilled: p.neutralMinionsKilled ?? 0,
      summonerName: p.riotIdGameName ? `${p.riotIdGameName}#${p.riotIdTagline ?? ""}` : null,
    },
  };
}

const KEPT_EVENTS = new Set(["CHAMPION_KILL", "ELITE_MONSTER_KILL", "BUILDING_KILL", "WARD_PLACED", "WARD_KILL"]);

/**
 * Timeline → generic events. Keeps kills/objectives (with map positions) and one
 * "FRAME" row per participant per minute (position, gold, xp, cs) for later minimap
 * replays and CS@10-style metrics. Raw timelines (~1 MB) are not stored.
 */
export function mapTimeline(t: TimelineDto) {
  const rows: {
    type: string;
    timestampMs: number;
    actorNo: number | null;
    targetNo: number | null;
    x: number | null;
    y: number | null;
    dataJson: string | null;
  }[] = [];
  for (const f of t.info.frames) {
    for (const e of f.events) {
      if (!KEPT_EVENTS.has(e.type)) continue;
      const data: Record<string, unknown> = {};
      if (e.assistingParticipantIds?.length) data.assists = e.assistingParticipantIds;
      for (const k of ["monsterType", "monsterSubType", "buildingType", "towerType", "laneType", "teamId", "wardType"] as const) {
        if (e[k] !== undefined) data[k] = e[k];
      }
      rows.push({
        type: e.type,
        timestampMs: e.timestamp,
        actorNo: e.killerId ?? e.creatorId ?? null, // WARD_PLACED has creatorId; WARD_KILL killerId
        targetNo: e.victimId ?? null,
        x: e.position?.x ?? null,
        y: e.position?.y ?? null,
        dataJson: Object.keys(data).length ? JSON.stringify(data) : null,
      });
    }
    for (const pf of Object.values(f.participantFrames ?? {})) {
      rows.push({
        type: "FRAME",
        timestampMs: f.timestamp,
        actorNo: pf.participantId,
        targetNo: null,
        x: pf.position?.x ?? null,
        y: pf.position?.y ?? null,
        dataJson: JSON.stringify({
          gold: pf.totalGold,
          xp: pf.xp,
          lvl: pf.level,
          cs: (pf.minionsKilled ?? 0) + (pf.jungleMinionsKilled ?? 0),
        }),
      });
    }
  }
  return rows;
}
