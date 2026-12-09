// Account security policy, kept in one small module so it can be tested without starting Better Auth.
import bcrypt from "bcryptjs";

/** bcrypt cost factor for stored passwords. */
export const BCRYPT_ROUNDS = 12;

/** Login attempts: at most `max` per `window` seconds per IP and path (stored in the database). */
export const LOGIN_RATE_LIMIT = { window: 600, max: 10 } as const;

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}
