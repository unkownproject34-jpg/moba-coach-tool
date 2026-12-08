// Subset of Riot API DTOs that we use. Fields not listed are kept in Match.rawJson.

export interface AccountDto {
  puuid: string;
  gameName?: string;
  tagLine?: string;
}

export interface ParticipantDto {
  puuid: string;
  participantId: number;
  teamId: number;
  win: boolean;
  teamPosition?: string;
  individualPosition?: string;
  championName: string;
  championId: number;
  kills: number;
  deaths: number;
  assists: number;
  totalMinionsKilled: number;
  neutralMinionsKilled: number;
  goldEarned: number;
  totalDamageDealtToChampions: number;
  visionScore: number;
  wardsPlaced: number;
  wardsKilled: number;
  visionWardsBoughtInGame: number;
  riotIdGameName?: string;
  riotIdTagline?: string;
  gameEndedInEarlySurrender?: boolean;
}

export interface MatchDto {
  metadata: { matchId: string; participants: string[] };
  info: {
    gameStartTimestamp?: number;
    gameCreation: number;
    gameDuration: number; // seconds
    queueId: number;
    gameVersion?: string;
    participants: ParticipantDto[];
  };
}

export interface TimelineEventDto {
  type: string;
  timestamp: number;
  killerId?: number;
  creatorId?: number;
  wardType?: string;
  victimId?: number;
  assistingParticipantIds?: number[];
  position?: { x: number; y: number };
  monsterType?: string;
  monsterSubType?: string;
  buildingType?: string;
  towerType?: string;
  laneType?: string;
  teamId?: number;
}

export interface ParticipantFrameDto {
  participantId: number;
  position?: { x: number; y: number };
  totalGold?: number;
  xp?: number;
  level?: number;
  minionsKilled?: number;
  jungleMinionsKilled?: number;
}

export interface TimelineDto {
  metadata: { matchId: string };
  info: {
    frameInterval: number;
    frames: {
      timestamp: number;
      events: TimelineEventDto[];
      participantFrames: Record<string, ParticipantFrameDto>;
    }[];
  };
}

export interface LeagueListDto {
  entries: { puuid?: string; summonerId?: string; leaguePoints: number }[];
}
