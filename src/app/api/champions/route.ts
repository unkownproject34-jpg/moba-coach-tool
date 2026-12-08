import { connection } from "next/server";
import { listChampions } from "@/server/champions";
import { handleError, jsonError } from "@/server/http";
import { primaryOrg, getViewer } from "@/server/auth/guard";

/** Champion attributes as seen by the caller's primary organization (global seed + that org's overrides). */
export async function GET(req: Request) {
  await connection();
  const viewer = await getViewer(req);
  if (!viewer) return jsonError("UNAUTHORIZED", 401);
  const org = await primaryOrg(viewer.userId);
  if (!org) return jsonError("FORBIDDEN", 403);
  try {
    return Response.json(await listChampions(org.organizationId));
  } catch (e) {
    return handleError(e);
  }
}
