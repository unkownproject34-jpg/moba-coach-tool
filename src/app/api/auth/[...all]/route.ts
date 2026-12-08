import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "@/server/auth/config";

// Sign-up, sign-in, sign-out, session and change-password (Better Auth). Login attempts are rate limited.
export const { GET, POST } = toNextJsHandler(auth);
