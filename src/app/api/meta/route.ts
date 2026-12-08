// Champion display names + icon base URL from Riot's official Data Dragon CDN (static data).
import { connection } from "next/server";
import { getDdragonMeta } from "@/games/lol/ddragon";

export async function GET() {
  await connection();
  const meta = await getDdragonMeta();
  return Response.json(meta ?? { version: null, iconBase: null, names: {}, ids: {} });
}
