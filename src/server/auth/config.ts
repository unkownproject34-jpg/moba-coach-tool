import "server-only";
// Better Auth configuration. Email + password now; Discord (or any OAuth provider) is added later
// as one more entry in `socialProviders` — no data migration needed (accounts are provider-keyed).

import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { db } from "@/server/db";
import { hashPassword, LOGIN_RATE_LIMIT, verifyPassword } from "./policy";

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  secret: process.env.BETTER_AUTH_SECRET,
  database: prismaAdapter(db, { provider: "sqlite" }),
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
  // Login attempts: at most 10 per 10 minutes per IP+path (stored in the database). See policy.ts.
  rateLimit: { enabled: true, ...LOGIN_RATE_LIMIT, storage: "database" },
  socialProviders: {},
});

export type Session = typeof auth.$Infer.Session;
