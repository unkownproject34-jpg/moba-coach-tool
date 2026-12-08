import { connection } from "next/server";
import { explainAlternatives, explanationsEnabled, type ExplainItem } from "@/server/explain";
import { jsonError } from "@/server/http";
import { getViewer } from "@/server/auth/guard";
import { claimDaily } from "@/server/auth/limits";

/** Optional Claude explanations (per user per day capped); returns { explanations: null } when disabled or failed. */
export async function POST(req: Request) {
  await connection();
  const viewer = await getViewer(req);
  if (!viewer) return jsonError("UNAUTHORIZED", 401);
  const body = (await req.json().catch(() => null)) as { items?: ExplainItem[]; locale?: string } | null;
  if (!body || !Array.isArray(body.items) || body.items.length > 5) return jsonError("BAD_REQUEST", 400);
  if (!explanationsEnabled()) return Response.json({ explanations: null });
  const quota = await claimDaily(viewer.userId, "explain", Number(process.env.EXPLAIN_DAILY_LIMIT) || 30);
  if (!quota.ok) return jsonError("RATE_LIMITED", 429, { limit: quota.limit });
  const out = await explainAlternatives(body.items, body.locale === "en" ? "en" : "tr");
  return Response.json({ explanations: out });
}
