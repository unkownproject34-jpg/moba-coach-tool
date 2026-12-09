import { connection } from "next/server";
import { db } from "@/server/db";

// Health probe for the host: the web process is up and the database answers. No internal detail is returned.
export async function GET() {
  await connection();
  const headers = { "cache-control": "no-store" };
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ ok: true }, { headers });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers });
  }
}
