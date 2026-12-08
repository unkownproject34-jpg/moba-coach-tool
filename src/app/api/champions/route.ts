import { connection } from "next/server";
import { listChampions } from "@/server/champions";
import { handleError } from "@/server/http";

export async function GET() {
  await connection();
  try {
    return Response.json(await listChampions());
  } catch (e) {
    return handleError(e);
  }
}
