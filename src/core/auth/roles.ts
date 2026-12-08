// Organization roles and what they may do. Pure (no I/O) so it can be unit tested.

export const ORG_ROLES = ["owner", "coach", "analyst", "player"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

const RANK: Record<OrgRole, number> = { player: 1, analyst: 2, coach: 3, owner: 4 };

export type Need = "view" | "edit" | "owner";

/** Does a role meet the requirement? view: analyst+ · edit: coach+ · owner: owner only. */
export function allows(role: OrgRole | null | undefined, need: Need): boolean {
  if (!role) return false;
  const min = need === "view" ? RANK.analyst : need === "edit" ? RANK.coach : RANK.owner;
  return RANK[role] >= min;
}

export function isOrgRole(v: unknown): v is OrgRole {
  return typeof v === "string" && (ORG_ROLES as readonly string[]).includes(v);
}
