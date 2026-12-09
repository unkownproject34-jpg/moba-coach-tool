import { connection } from "next/server";
import { jsonError } from "@/server/http";
import { aggregateStatus, setAggregatePaused } from "@/server/aggregate/admin";
import { requirePlatformAdmin } from "@/server/auth/platform";

// Platform admins only (PLATFORM_ADMIN_EMAILS). Organization owners are refused: the dataset is platform-wide.

export async function GET(req: Request) {
  await connection();
  const guard = await requirePlatformAdmin(req);
  if (!guard.ok) return jsonError(guard.status === 401 ? "UNAUTHORIZED" : "FORBIDDEN", guard.status);
  return Response.json(await aggregateStatus());
}

export async function POST(req: Request) {
  await connection();
  const guard = await requirePlatformAdmin(req);
  if (!guard.ok) return jsonError(guard.status === 401 ? "UNAUTHORIZED" : "FORBIDDEN", guard.status);
  const body = (await req.json().catch(() => null)) as { paused?: unknown } | null;
  if (typeof body?.paused !== "boolean") return jsonError("BAD_REQUEST", 400);
  await setAggregatePaused(body.paused);
  return Response.json(await aggregateStatus());
}
