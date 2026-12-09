// Team playbook (Phase 2.6 Part 4). Pure. A playbook is stored inside a saved comp's state under `playbook`,
// so no table is needed for it. Player notes are team-internal: they are removed before any share.

import { rateStat, type RateStat } from "@/core/aggregate/stats";
import { ROLES, type Role } from "@/core/types";

export const PLAYBOOK_TEXT_FIELDS = ["level1Plan", "earlyObjectives", "winConditions", "powerSpikes"] as const;
export type PlaybookTextField = (typeof PLAYBOOK_TEXT_FIELDS)[number];

export const PLAYBOOK_LIMITS = { text: 1000, notes: 1000, players: 50 } as const;

export interface Playbook {
  level1Plan: string;
  earlyObjectives: string;
  winConditions: string;
  powerSpikes: string;
  /** Keyed by player id. Team-internal: never shared. */
  playerNotes: Record<string, string>;
  /** Brief template this comp came from (saved id), if any. Internal: never shared. */
  fromTemplateId: string | null;
}

export function emptyPlaybook(): Playbook {
  return { level1Plan: "", earlyObjectives: "", winConditions: "", powerSpikes: "", playerNotes: {}, fromTemplateId: null };
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** Anything stored or received is cleaned: unknown keys dropped, strings trimmed and capped. */
export function normalizePlaybook(raw: unknown): Playbook {
  const out = emptyPlaybook();
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  for (const f of PLAYBOOK_TEXT_FIELDS) out[f] = text(r[f], PLAYBOOK_LIMITS.text).trim();
  if (typeof r.playerNotes === "object" && r.playerNotes !== null && !Array.isArray(r.playerNotes)) {
    for (const [pid, note] of Object.entries(r.playerNotes as Record<string, unknown>).slice(0, PLAYBOOK_LIMITS.players)) {
      if (typeof note === "string" && pid.length <= 60 && note.trim()) out.playerNotes[pid] = note.slice(0, PLAYBOOK_LIMITS.notes).trim();
    }
  }
  out.fromTemplateId = typeof r.fromTemplateId === "string" && r.fromTemplateId.length <= 60 ? r.fromTemplateId : null;
  return out;
}

/** The part of a playbook that may be shared: the game plan only. */
export function sharablePlaybook(p: Playbook) {
  return { level1Plan: p.level1Plan, earlyObjectives: p.earlyObjectives, winConditions: p.winConditions, powerSpikes: p.powerSpikes };
}

/** A saved comp's state with everything team-internal removed, for a share link. Other state is unchanged. */
export function withoutTeamInternal(state: unknown): unknown {
  if (typeof state !== "object" || state === null || Array.isArray(state)) return state;
  const s = state as Record<string, unknown>;
  if (!("playbook" in s)) return state;
  const { playbook, ...rest } = s;
  return { ...rest, playbook: sharablePlaybook(normalizePlaybook(playbook)) };
}

// ---- pre-fill from our analysis -------------------------------------------

export interface PrefillInput {
  /** Comp curve from the Phase 2 analysis (early, mid, late weights). */
  curve: { early: number; mid: number; late: number };
  /** First-objective groups: wins-side rates. */
  firstObjectives: { key: string; wins: RateStat }[];
  /** Most common objective order in won games (first entry is the top one). */
  topOrder: { sequence: string; stat: RateStat }[];
}

export interface Suggestion {
  field: PlaybookTextField;
  /** Translation key (dictionary) and the values it needs. */
  key: string;
  vars: Record<string, string | number>;
}

/** Suggestions only from data we have. Nothing is written without the coach accepting it. */
export function prefill(input: PrefillInput): Suggestion[] {
  const out: Suggestion[] = [];
  const { early, mid, late } = input.curve;
  if (early + mid + late > 0) {
    const phase = late >= mid && late >= early ? "late" : mid >= early ? "mid" : "early";
    out.push({ field: "powerSpikes", key: `playbook.prefill.spike.${phase}`, vars: {} });
  }
  const best = input.firstObjectives
    .filter((f) => !f.wins.hidden && f.wins.rate !== null)
    .sort((a, b) => (b.wins.rate ?? 0) - (a.wins.rate ?? 0) || a.key.localeCompare(b.key))[0];
  if (best) {
    out.push({
      field: "earlyObjectives",
      key: "playbook.prefill.firstObjective",
      vars: { objective: best.key, rate: Math.round((best.wins.rate ?? 0) * 100), n: best.wins.n },
    });
  }
  const order = input.topOrder.find((o) => !o.stat.hidden);
  if (order) out.push({ field: "winConditions", key: "playbook.prefill.order", vars: { sequence: order.sequence, n: order.stat.n } });
  return out;
}

// ---- scrims ----------------------------------------------------------------

/** The coach's own scrim record. Hidden (not enough data) below the minimum. */
export function scrimRecord(results: { won: boolean }[], minSample = 5): { n: number; wins: number; stat: RateStat } {
  const wins = results.filter((r) => r.won).length;
  return { n: results.length, wins, stat: rateStat(wins, results.length, minSample) };
}

/** Saved comps store picks as a role-keyed record (Comp Lab's shape); analysis wants an ordered list. */
export function picksFromRecord(rec: Partial<Record<Role, string>> | undefined | null): { role: Role; key: string }[] {
  if (!rec) return [];
  return ROLES.filter((r) => rec[r]).map((r) => ({ role: r, key: rec[r]! }));
}
