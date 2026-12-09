import "server-only";
// Re-runs a team's saved brief templates when its pools change (called after each sync). The run is stored in the
// template's state (lastRun), so the next run can tell when a template became valid; COMP_UNLOCKED is sent then.

import { db } from "./db";
import { listChampions } from "./champions";
import { teamPools } from "./pools";
import { generateTemplateAlerts } from "./notify/alerts";
import { briefEnv, validateBrief } from "@/core/comp/brief";
import { becameValid, runTemplate, type StoredRun } from "@/core/comp/templates";
import type { AttrMap } from "@/core/comp/types";

function parseState(json: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(json) as unknown;
    return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Returns the templates that became valid in this run (also announced to the team). */
export async function refreshTeamTemplates(teamId: string, now = new Date()): Promise<{ id: string; name: string }[]> {
  const rows = await db.savedComp.findMany({ where: { teamId, kind: "brief" } });
  if (!rows.length) return [];
  const team = await db.team.findUnique({ where: { id: teamId }, select: { organizationId: true } });
  if (!team) return [];
  const champions = await listChampions(team.organizationId);
  const data = await teamPools(teamId, champions.map((c) => c.key), now);
  if (!data) return [];
  const attrs: AttrMap = Object.fromEntries(champions.map((c) => [c.key, c]));
  const env = briefEnv(attrs);
  const unlocked: { id: string; name: string }[] = [];
  for (const row of rows) {
    const stored = parseState(row.stateJson);
    const parsed = validateBrief(stored, env);
    // A template that no longer validates (for example its champion was removed from the catalogue) is left as it is.
    if (!parsed.ok) continue;
    const run = runTemplate(parsed.brief, { brief: parsed.brief, pools: data.pools, attrs, thresholds: data.thresholds });
    const prev = stored?.lastRun as StoredRun | undefined;
    if (becameValid(prev, run)) unlocked.push({ id: row.id, name: row.name });
    const lastRun: StoredRun = { ...run, at: now.toISOString() };
    await db.savedComp.update({ where: { id: row.id }, data: { stateJson: JSON.stringify({ ...parsed.brief, lastRun }) } });
  }
  await generateTemplateAlerts(teamId, unlocked, now);
  return unlocked;
}
