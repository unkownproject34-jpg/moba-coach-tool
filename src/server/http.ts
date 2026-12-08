import "server-only";
import { RiotApiError, RiotAuthError } from "@/games/lol/riot/client";

/** JSON error with a stable machine code the UI translates. */
export function jsonError(code: string, status: number, extra: Record<string, unknown> = {}) {
  return Response.json({ error: code, ...extra }, { status });
}

export function handleError(e: unknown) {
  if (e instanceof RiotAuthError) return jsonError("RIOT_AUTH", 503);
  if (e instanceof RiotApiError) return jsonError("RIOT_API", 502, { status: e.status });
  console.error("[api]", e instanceof Error ? e.message : e);
  return jsonError("INTERNAL", 500);
}
