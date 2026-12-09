import "server-only";
// Invite codes for invite-only sign-up. A code is shown once when created; only its SHA-256 hash is stored.
// Each code works once (claimed atomically) and expires.

import { createHash, randomInt } from "node:crypto";
import { db } from "@/server/db";
import { inviteStatus, MIN_PASSWORD_LENGTH, type InviteStatus } from "@/core/auth/signup";

// No 0, O, 1, I or L, so codes read well when typed by hand.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** Four groups of four characters, about 80 bits of randomness. */
export function generateInviteCode(): string {
  let raw = "";
  for (let i = 0; i < 16; i++) raw += ALPHABET[randomInt(ALPHABET.length)];
  return raw.match(/.{4}/g)!.join("-");
}

/** Typing differences (case, dashes, spaces) must not matter. */
export function normalizeInviteCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function hashInviteCode(code: string): string {
  return createHash("sha256").update(normalizeInviteCode(code)).digest("hex");
}

export async function createInvite(input: { createdById: string; days: number; note: string | null; now?: Date }) {
  const now = input.now ?? new Date();
  const code = generateInviteCode();
  const expiresAt = new Date(now.getTime() + input.days * 86_400_000);
  await db.inviteCode.create({
    data: { codeHash: hashInviteCode(code), createdById: input.createdById, createdAt: now, expiresAt, note: input.note },
  });
  return { code, expiresAt };
}

/** Invites for the platform admin page. Never includes the code or its hash. */
export function listInvites(take = 100) {
  return db.inviteCode.findMany({
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, createdAt: true, expiresAt: true, usedAt: true, usedByUserId: true, note: true },
  });
}

export async function inviteStateOf(code: string, now: Date): Promise<InviteStatus> {
  const row = await db.inviteCode.findUnique({ where: { codeHash: hashInviteCode(code) }, select: { expiresAt: true, usedAt: true } });
  return inviteStatus(row, now);
}

/** Claims an unused, unexpired invite. True only for the one caller that wins a race. */
export async function claimInvite(code: string, now: Date): Promise<boolean> {
  const res = await db.inviteCode.updateMany({
    where: { codeHash: hashInviteCode(code), usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  });
  return res.count === 1;
}

export type SignupGate = { ok: true; claimed: boolean } | { ok: false; reason: "INVITE_REQUIRED" | "INVITE_INVALID" };

/**
 * Decides an invite-only sign-up. The code is claimed only when the sign-up can really proceed: a short password
 * or an email that already has an account lets Better Auth report the problem, and the code stays unused.
 */
export async function gateSignup(input: { email: string; password: string; inviteCode: string }, now: Date): Promise<SignupGate> {
  if (!input.inviteCode) return { ok: false, reason: "INVITE_REQUIRED" };
  if ((await inviteStateOf(input.inviteCode, now)) !== "ok") return { ok: false, reason: "INVITE_INVALID" };
  if (input.password.length < MIN_PASSWORD_LENGTH) return { ok: true, claimed: false };
  if (await db.user.findUnique({ where: { email: input.email } })) return { ok: true, claimed: false };
  if (!(await claimInvite(input.inviteCode, now))) return { ok: false, reason: "INVITE_INVALID" };
  return { ok: true, claimed: true };
}

/** Records which account a claimed invite created. Only touches claimed invites with no user yet. */
export async function recordInviteUse(code: string, userId: string): Promise<void> {
  await db.inviteCode.updateMany({
    where: { codeHash: hashInviteCode(code), usedAt: { not: null }, usedByUserId: null },
    data: { usedByUserId: userId },
  });
}
