"use client";
// Browser client for Better Auth. Discord (later) is one more login button; nothing else changes.
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({ baseURL: process.env.NEXT_PUBLIC_BETTER_AUTH_URL ?? undefined });
export const { useSession, signIn, signUp, signOut } = authClient;
