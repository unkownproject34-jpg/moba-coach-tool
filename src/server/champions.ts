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

export async function listChampions(): Promise<CharacterAttrs[]> {
  await ensureChampions();
  const rows = await db.characterAttributes.findMany({ where: { gameId: GAME }, orderBy: { characterKey: "asc" } });
  return rows.map(toAttrs);
}

/** Coach edit: validated partial update, marks source = coach. */
export async function updateChampion(key: string, body: Record<string, unknown>) {
  const data: Record<string, unknown> = { source: "coach", needsReview: false };
  for (const a of NUMERIC_ATTRS) {
    const v = body[a];
    if (v === null || (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 3)) data[a] = v;
  }
  if (["AD", "AP", "MIXED", "TRUE"].includes(body.damageType as string)) data.damageType = body.damageType;
  if (["MELEE", "RANGED"].includes(body.rangeType as string)) data.rangeType = body.rangeType;
  if (["EARLY", "MID", "LATE"].includes(body.scaling as string)) data.scaling = body.scaling;
  if (Array.isArray(body.roles)) {
    data.roles = (body.roles as string[]).filter((r) => ["TOP", "JUNGLE", "MID", "BOT", "SUPPORT"].includes(r)).join(",");
  }
  const meta = await getDdragonMeta();
  if (meta) data.patch = meta.version;
  const row = await db.characterAttributes.update({
    where: { gameId_characterKey: { gameId: GAME, characterKey: key } },
    data,
  });
  return toAttrs(row);
}

/** Restore the shipped seed values for a champion. */
export async function resetChampion(key: string) {
  const row = await db.characterAttributes.findUnique({ where: { gameId_characterKey: { gameId: GAME, characterKey: key } } });
  if (!row?.seedJson) return null;
  const s = JSON.parse(row.seedJson) as SeedAttrs;
  const { gameId: _g, characterKey: _k, ...data } = seedData(s, row.patch ?? "unknown");
  void _g;
  void _k;
  return toAttrs(await db.characterAttributes.update({ where: { id: row.id }, data }));
}
