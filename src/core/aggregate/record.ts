// The game-agnostic shape of one aggregate game. Built from Riot payloads or stored team matches by
// src/games/lol/aggregateMapping.ts; stored by src/server/aggregate. Contains no player identifiers.

export type Objective = "DRAGON" | "HERALD" | "GRUB" | "BARON" | "TOWER";

export interface AggParticipant {
  side: number;
  role: string | null;
  characterKey: string;
  win: boolean;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  goldEarned: number;
  damageToChampions: number;
}

export interface AggEvent {
  type: Objective;
  timestampMs: number;
  /** Side that took the objective. */
  side: number;
}

/** Total gold of one side at one minute (from the timeline frames). */
export interface AggFrame {
  minute: number;
  side: number;
  gold: number;
}

export interface AggGame {
  gameVersion: string;
  durationSec: number;
  queueId: number;
  winnerSide: number;
  hasTimeline: boolean;
  participants: AggParticipant[];
  events: AggEvent[];
  frames: AggFrame[];
}

/** Gold of both sides at each minute, summed from the stored frames; a missing minute is absent. */
export function goldByMinute(frames: AggFrame[]): Map<number, { blue: number; red: number }> {
  const out = new Map<number, { blue: number; red: number }>();
  for (const f of frames) {
    const row = out.get(f.minute) ?? { blue: 0, red: 0 };
    if (f.side === 100) row.blue = f.gold;
    else row.red = f.gold;
    out.set(f.minute, row);
  }
  return out;
}

/** Summed per minute and side (one frame per participant per minute). */
export function collapseFrames(frames: AggFrame[]): AggFrame[] {
  const m = new Map<string, AggFrame>();
  for (const f of frames) {
    const key = `${f.minute}:${f.side}`;
    const cur = m.get(key);
    if (cur) cur.gold += f.gold;
    else m.set(key, { ...f });
  }
  return [...m.values()].sort((a, b) => a.minute - b.minute || a.side - b.side);
}
