import "server-only";
// Champion attribute store: seed on first use, auto-add new Data Dragon champions (flagged for
// review), coach edits override the seed and are never overwritten.

import { db, ensureSeed } from "./db";
import { CHAMPION_SEED, type SeedAttrs } from "@/games/lol/championSeed";
import { getDdragonMeta } from "@/games/lol/ddragon";
import { NUMERIC_ATTRS, type CharacterAttrs } from "@/core/comp/types";
import type { Role } from "@/core/types";
import type { CharacterAttributes, Prisma } from "@/generated/prisma/client";

const GAME = "lol";
const g = globalThis as unknown as { __champReconciled?: number };
const RECONCILE_EVERY = 6 * 3600_000;

function seedData(s: SeedAttrs, patch: string) {
  const { key, roles, ...rest } = s;
  return {
    gameId: GAME,
    characterKey: key,
    ...rest,
    roles: roles.join(","),
    patch,
    source: "seed",
    needsReview: false,
    seedJson: JSON.stringify(s),
  };
}

export async function ensureChampions() {
  if (g.__champReconciled && Date.now() - g.__champReconciled < RECONCILE_EVERY) return;
  await ensureSeed();
  const meta = await getDdragonMeta();
  const patch = meta?.version ?? "unknown";
  const existing = new Set(
    (await db.characterAttributes.findMany({ where: { gameId: GAME }, select: { characterKey: true } })).map((r) =>
      r.characterKey.toLowerCase(),
    ),
  );
  const toCreate: Prisma.CharacterAttributesCreateManyInput[] = CHAMPION_SEED.filter((s) => !existing.has(s.key.toLowerCase())).map((s) => seedData(s, patch));
  for (const s of toCreate) existing.add(s.characterKey.toLowerCase());
  if (meta) {
    for (const [lower, id] of Object.entries(meta.ids)) {
      if (existing.has(lower)) continue;
      toCreate.push({
        gameId: GAME,
        characterKey: id,
        roles: "",
        patch,
        source: "new",
        needsReview: true,
        seedJson: null,
      });
      existing.add(lower);
    }
  }
  if (toCreate.length) await db.characterAttributes.createMany({ data: toCreate });
  g.__champReconciled = Date.now();
}

export function toAttrs(r: CharacterAttributes): CharacterAttrs {
  return {
    key: r.characterKey,
    damageType: r.damageType as CharacterAttrs["damageType"],
    rangeType: r.rangeType as CharacterAttrs["rangeType"],
    scaling: r.scaling as CharacterAttrs["scaling"],
    roles: r.roles ? (r.roles.split(",") as Role[]) : [],
    ...Object.fromEntries(NUMERIC_ATTRS.map((a) => [a, r[a]])),
    source: r.source as CharacterAttrs["source"],
    needsReview: r.needsReview,
    patch: r.patch,
  } as CharacterAttrs;
}

/** Global seed merged with one organization's overrides (overrides win and show as source "coach"). */
export async function listChampions(orgId?: string | null): Promise<CharacterAttrs[]> {
  await ensureChampions();
  const rows = await db.characterAttributes.findMany({ where: { gameId: GAME }, orderBy: { characterKey: "asc" } });
  const overrides = orgId
    ? new Map((await db.orgChampionOverride.findMany({ where: { organizationId: orgId } })).map((o) => [o.characterKey, JSON.parse(o.attrsJson) as Partial<CharacterAttrs>]))
    : new Map<string, Partial<CharacterAttrs>>();
  return rows.map((r) => applyOverride(toAttrs(r), overrides.get(r.characterKey)));
}

function applyOverride(base: CharacterAttrs, o: Partial<CharacterAttrs> | undefined): CharacterAttrs {
  if (!o) return base;
  return { ...base, ...o, key: base.key, source: "coach", needsReview: false, patch: base.patch };
}

/** Coach edit: validated partial update, marks source = coach. */
/** Organization edit: validated partial update stored as that organization's override (global seed untouched). */
export async function updateChampion(orgId: string, key: string, body: Record<string, unknown>) {
  const base = await db.characterAttributes.findUnique({ where: { gameId_characterKey: { gameId: GAME, characterKey: key } } });
  if (!base) throw new Error("unknown champion");
  const existing = await db.orgChampionOverride.findUnique({ where: { organizationId_characterKey: { organizationId: orgId, characterKey: key } } });
  const patch: Record<string, unknown> = {};
  for (const a of NUMERIC_ATTRS) {
    const v = body[a];
    if (v === null || (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 3)) patch[a] = v;
  }
  if (["AD", "AP", "MIXED", "TRUE"].includes(body.damageType as string)) patch.damageType = body.damageType;
  if (["MELEE", "RANGED"].includes(body.rangeType as string)) patch.rangeType = body.rangeType;
  if (["EARLY", "MID", "LATE"].includes(body.scaling as string)) patch.scaling = body.scaling;
  if (Array.isArray(body.roles)) patch.roles = (body.roles as string[]).filter((r) => ["TOP", "JUNGLE", "MID", "BOT", "SUPPORT"].includes(r));
  const merged = { ...(existing ? JSON.parse(existing.attrsJson) : {}), ...patch };
  await db.orgChampionOverride.upsert({
    where: { organizationId_characterKey: { organizationId: orgId, characterKey: key } },
    update: { attrsJson: JSON.stringify(merged) },
    create: { organizationId: orgId, characterKey: key, attrsJson: JSON.stringify(merged) },
  });
  return applyOverride(toAttrs(base), merged);
}

/** Restore the shipped seed values for a champion. */
/** Drop this organization's overrides for a champion (back to the global seed). */
export async function resetChampion(orgId: string, key: string) {
  await db.orgChampionOverride.deleteMany({ where: { organizationId: orgId, characterKey: key } });
  const base = await db.characterAttributes.findUnique({ where: { gameId_characterKey: { gameId: GAME, characterKey: key } } });
  return base ? toAttrs(base) : null;
}
