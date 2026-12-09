import "server-only";
// Guard for platform-wide admin routes (the aggregate collector, and later any global setting).
// 401 = not signed in, 403 = signed in but not a platform admin. Organization roles never pass this guard.

import { isPlatformAdmin, parseAdminEmails } from "@/core/auth/platform";
import { getViewer, type Viewer } from "./guard";

export async function requirePlatformAdmin(req: Request): Promise<{ ok: true; viewer: Viewer } | { ok: false; status: 401 | 403 }> {
  const viewer = await getViewer(req);
  if (!viewer) return { ok: false, status: 401 };
  if (!isPlatformAdmin(viewer.email, parseAdminEmails(process.env.PLATFORM_ADMIN_EMAILS))) return { ok: false, status: 403 };
  return { ok: true, viewer };
}
