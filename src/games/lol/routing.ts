// LoL platform → regional routing. Platform hosts serve league/summoner APIs,
// regional hosts serve account-v1 and match-v5.

export type RegionalRoute = "americas" | "asia" | "europe" | "sea";

export const PLATFORMS: Record<string, { regional: RegionalRoute; label: string }> = {
  TR1: { regional: "europe", label: "Türkiye (TR)" },
  EUW1: { regional: "europe", label: "EU West" },
  EUN1: { regional: "europe", label: "EU Nordic & East" },
  RU: { regional: "europe", label: "Russia" },
  ME1: { regional: "europe", label: "Middle East" },
  NA1: { regional: "americas", label: "North America" },
  BR1: { regional: "americas", label: "Brazil" },
  LA1: { regional: "americas", label: "LAN" },
  LA2: { regional: "americas", label: "LAS" },
  KR: { regional: "asia", label: "Korea" },
  JP1: { regional: "asia", label: "Japan" },
  OC1: { regional: "sea", label: "Oceania" },
  SG2: { regional: "sea", label: "SEA" },
  TW2: { regional: "sea", label: "Taiwan" },
  VN2: { regional: "sea", label: "Vietnam" },
};

export const DEFAULT_PLATFORM = "TR1";

export function defaultPlatform(): string {
  const p = (process.env.RIOT_PLATFORM ?? DEFAULT_PLATFORM).toUpperCase();
  return PLATFORMS[p] ? p : DEFAULT_PLATFORM;
}

export function regionalFor(platform: string): RegionalRoute {
  const override = process.env.RIOT_REGION?.toLowerCase();
  if (override && ["americas", "asia", "europe", "sea"].includes(override)) {
    return override as RegionalRoute;
  }
  return PLATFORMS[platform.toUpperCase()]?.regional ?? "europe";
}

/** account-v1 is served from americas/asia/europe only (no "sea"). */
export function accountRegionFor(platform: string): Exclude<RegionalRoute, "sea"> {
  const r = regionalFor(platform);
  return r === "sea" ? "asia" : r;
}

/** Queues counted for coaching stats: ranked solo + flex. */
export const COUNTED_QUEUES = [420, 440];

/** Parse "Game Name#TAG" (split at the last '#'). */
export function parseRiotId(input: string): { gameName: string; tagLine: string } | null {
  const s = input.trim();
  const i = s.lastIndexOf("#");
  if (i <= 0 || i === s.length - 1) return null;
  const gameName = s.slice(0, i).trim();
  const tagLine = s.slice(i + 1).trim();
  // Riot: game name 3–16, tag 3–5; kept slightly lenient for legacy names.
  if (gameName.length < 1 || gameName.length > 16 || tagLine.length < 2 || tagLine.length > 5) {
    return null;
  }
  return { gameName, tagLine };
}
