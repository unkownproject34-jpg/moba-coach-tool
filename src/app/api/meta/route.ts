// Champion display names + icon base URL from Riot's official Data Dragon CDN (static data).
import { connection } from "next/server";

type Meta = { version: string; iconBase: string; names: Record<string, string>; ids: Record<string, string> };
const g = globalThis as unknown as { __ddragon?: { at: number; meta: Meta } };
const TTL = 6 * 3600_000;

export async function GET() {
  await connection();
  if (g.__ddragon && Date.now() - g.__ddragon.at < TTL) return Response.json(g.__ddragon.meta);
  try {
    const versions = (await (await fetch("https://ddragon.leagueoflegends.com/api/versions.json")).json()) as string[];
    const version = versions[0];
    const champs = (await (
      await fetch(`https://ddragon.leagueoflegends.com/cdn/${version}/data/tr_TR/champion.json`)
    ).json()) as { data: Record<string, { id: string; name: string }> };
    const names: Record<string, string> = {};
    const ids: Record<string, string> = {};
    for (const c of Object.values(champs.data)) {
      names[c.id.toLowerCase()] = c.name;
      ids[c.id.toLowerCase()] = c.id;
    }
    const meta: Meta = { version, iconBase: `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/`, names, ids };
    g.__ddragon = { at: Date.now(), meta };
    return Response.json(meta);
  } catch {
    return Response.json({ version: null, iconBase: null, names: {}, ids: {} });
  }
}
