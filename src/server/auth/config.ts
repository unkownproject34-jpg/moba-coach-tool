import "server-only";
// Better Auth configuration. Email + password now; Discord (or any OAuth provider) is added later
// as one more entry in `socialProviders` — no data migration needed (accounts are provider-keyed).

import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { db, dbKind } from "@/server/db";
import { createAuthMiddleware, APIError } from "better-auth/api";
import { hashPassword, LOGIN_RATE_LIMIT, verifyPassword } from "./policy";
import { parseSignupMode } from "@/core/auth/signup";
import { gateSignup, recordInviteUse } from "./invites";
import { isInternalSignUp } from "./internal-signup";

// Invite-only sign-up (SIGNUP_MODE, default invite): a sign-up over the API needs a valid, unused invite code.
// Checked here, so the API and the form are both covered. Owner-created members bypass it (see members.ts).
const SIGN_UP_PATH = "/sign-up/email";

function inviteGated(path: string): boolean {
  return path === SIGN_UP_PATH && parseSignupMode(process.env.SIGNUP_MODE) === "invite" && !isInternalSignUp();
}

function signupFields(body: unknown) {
  const b = (body ?? {}) as Record<string, unknown>;
  return {
    email: typeof b.email === "string" ? b.email.trim().toLowerCase() : "",
    password: typeof b.password === "string" ? b.password : "",
    inviteCode: typeof b.inviteCode === "string" ? b.inviteCode : "",
  };
}

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  secret: process.env.BETTER_AUTH_SECRET,
  database: prismaAdapter(db, { provider: dbKind === "postgres" ? "postgresql" : "sqlite" }),
  emailAndPassword: {
    enabled: true,
    // No email verification and no reset emails yet; owners reset passwords from org settings.
    requireEmailVerification: false,
    autoSignIn: true,
    password: {
      hash: (password) => hashPassword(password),
      verify: ({ hash, password }) => verifyPassword(password, hash),
    },
  },
  hooks: {
    // Claims the invite before the account is created. A code is used only when the sign-up can proceed:
    // the password length and the email are checked first, so a typo does not burn a code.
    before: createAuthMiddleware(async (ctx) => {
      if (!inviteGated(ctx.path)) return;
      const res = await gateSignup(signupFields(ctx.body), new Date());
      if (!res.ok) throw new APIError("BAD_REQUEST", { message: res.reason });
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (!inviteGated(ctx.path)) return;
      const { email, inviteCode } = signupFields(ctx.body);
      if (!email || !inviteCode) return;
      const user = await db.user.findUnique({ where: { email } });
      if (user) await recordInviteUse(inviteCode, user.id);
    }),
  },
  // Login attempts: at most 10 per 10 minutes per IP+path (stored in the database). See policy.ts.
  rateLimit: { enabled: true, ...LOGIN_RATE_LIMIT, storage: "database" },
  socialProviders: {},
});

export type Session = typeof auth.$Infer.Session;
