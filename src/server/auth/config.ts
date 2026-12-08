import "server-only";
// Better Auth configuration. Email + password now; Discord (or any OAuth provider) is added later
// as one more entry in `socialProviders` — no data migration needed (accounts are provider-keyed).

import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import bcrypt from "bcryptjs";
import { db } from "@/server/db";

const BCRYPT_ROUNDS = 12;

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
      hash: (password) => bcrypt.hash(password, BCRYPT_ROUNDS),
      verify: ({ hash, password }) => bcrypt.compare(password, hash),
    },
  },
  // Login attempts: at most 10 per 10 minutes per IP+path (stored in the database).
  rateLimit: { enabled: true, window: 600, max: 10, storage: "database" },
  socialProviders: {},
});

export type Session = typeof auth.$Infer.Session;
