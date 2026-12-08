import { explainAlternatives, explanationsEnabled, type ExplainItem } from "@/server/explain";
import { jsonError } from "@/server/http";

/** Optional Claude explanations; returns { explanations: null } when disabled or failed. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { items?: ExplainItem[]; locale?: string } | null;
  if (!body || !Array.isArray(body.items) || body.items.length > 5) return jsonError("BAD_REQUEST", 400);
  if (!explanationsEnabled()) return Response.json({ explanations: null });
  const out = await explainAlternatives(body.items, body.locale === "en" ? "en" : "tr");
  return Response.json({ explanations: out });
}
