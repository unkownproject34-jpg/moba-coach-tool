import "server-only";
// Riot's official static data CDN (Data Dragon): versions, champion list, localized names.

export interface DdragonMeta {
  version: string;
  iconBase: string;
  /** lowercase id → localized name */
  names: Record<string, string>;
  /** lowercase id → canonical id */
  ids: Record<string, string>;
}

const g = globalThis as unknown as { __ddragon?: { at: number; meta: DdragonMeta } };
const TTL = 6 * 3600_000;

export async function getDdragonMeta(locale = "tr_TR"): Promise<DdragonMeta | null> {
  if (g.__ddragon && Date.now() - g.__ddragon.at < TTL) return g.__ddragon.meta;
  try {
    const versions = (await (await fetch("https://ddragon.leagueoflegends.com/api/versions.json")).json()) as string[];
    const version = versions[0];
    const champs = (await (
      await fetch(`https://ddragon.leagueoflegends.com/cdn/${version}/data/${locale}/champion.json`)
    ).json()) as { data: Record<string, { id: string; name: string }> };
    const names: Record<string, string> = {};
    const ids: Record<string, string> = {};
    for (const c of Object.values(champs.data)) {
      names[c.id.toLowerCase()] = c.name;
      ids[c.id.toLowerCase()] = c.id;
    }
    const meta = { version, iconBase: `https://ddragon.leagueoflegends.com/cdn/${version}/img/champion/`, names, ids };
    g.__ddragon = { at: Date.now(), meta };
    return meta;
  } catch {
    return null;
  }
}
