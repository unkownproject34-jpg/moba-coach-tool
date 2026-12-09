import "server-only";
// Member management shared by the org routes. Owners create accounts with a temporary password.

import { db } from "@/server/db";
import { auth } from "./config";
import { hashPassword } from "./policy";

export async function createMember(input: { email: string; name: string; password: string }) {
  const email = input.email.trim().toLowerCase();
  const existing = await db.user.findUnique({ where: { email } });
  if (existing) return { userId: existing.id, created: false as const };
  const res = await auth.api.signUpEmail({ body: { email, password: input.password, name: input.name.trim() || email } });
  // The server-side sign-up also opened a session for the new user; we do not need it.
  await db.session.deleteMany({ where: { userId: res.user.id } });
  return { userId: res.user.id, created: true as const };
}

/** Owner-initiated password reset: replaces the credential password and signs the user out everywhere. */
export async function resetPassword(userId: string, password: string) {
  const hash = await hashPassword(password);
  const updated = await db.account.updateMany({ where: { userId, providerId: "credential" }, data: { password: hash } });
  if (updated.count === 0) return false;
  await db.session.deleteMany({ where: { userId } });
  return true;
}
