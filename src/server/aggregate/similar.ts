import "server-only";
// Loads the aggregate games of the chosen patches and attaches each side's archetype (Phase 2 analysis).
// Aggregated numbers only: nothing here identifies a player, and nothing is written.

import { db } from "@/server/db";
import { analysisConfig } from "@/core/config";
import { analyzeComp } from "@/core/comp/analyze";
import type { AttrMap, Pick } from "@/core/comp/types";
import { ROLES, type Role } from "@/core/types";
import { patchWindow } from "@/core/aggregate/stats";
import type { SimGame, SimParticipant } from "@/core/aggregate/similar";

/** Upper bound on games read per query: the newest ones of the chosen patches. */
export const MAX_SIMILAR_GAMES = 5000;

export async function availablePatches(): Promise<string[]> {
  const rows = await db.aggregateMatch.groupBy({ by: ["patch"], _count: { _all: true } });
  return rows.map((r) => r.patch).filter(Boolean);
}

/** The patches a query uses: an explicit list (existing ones only), or the default window (current + previous). */
export async function resolvePatches(requested?: string[]): Promise<string[]> {
  const available = await availablePatches();
  return patchWindow(available, { count: analysisConfig.aggregate.defaultPatchCount, only: requested?.length ? requested : undefined });
}

export async function loadSimilarGames(patches: string[], attrs: AttrMap): Promise<SimGame[]> {
  if (!patches.length) return [];
  const rows = await db.aggregateMatch.findMany({
    where: { patch: { in: patches } },
    orderBy: { collectedAt: "desc" },
    take: MAX_SIMILAR_GAMES,
    select: {
      id: true,
      patch: true,
      participants: { select: { side: true, role: true, characterKey: true, win: true } },
    },
  });
  return rows.map((r) => {
    const participants: SimParticipant[] = r.participants.map((p) => ({
      side: p.side,
      role: p.role,
      champion: p.characterKey,
      win: p.win,
    }));
    return { id: r.id, patch: r.patch, archetypes: archetypesOf(participants, attrs), participants };
  });
}

/** Primary archetype of each side, from the same analysis the comp tools use. */
export function archetypesOf(participants: SimParticipant[], attrs: AttrMap): Record<number, string | null> {
  const out: Record<number, string | null> = {};
  for (const side of [100, 200]) {
    const picks: Pick[] = participants
      .filter((p) => p.side === side && p.role && (ROLES as readonly string[]).includes(p.role))
      .map((p) => ({ role: p.role as Role, key: p.champion }));
    out[side] = picks.length >= 3 ? analyzeComp(picks, attrs).primary : null;
  }
  return out;
}
