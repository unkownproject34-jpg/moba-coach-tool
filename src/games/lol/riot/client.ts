// THE single module that talks to the Riot API.
// - API key is read from process.env.RIOT_API_KEY and sent only as a header; it is never logged.
// - All calls go through one FIFO rate limiter (shared via globalThis across hot reloads).
// - 429 → wait Retry-After, then retry. 5xx → exponential backoff. 401/403 → RiotAuthError.

import { RateLimiter, parseRateLimits } from "./rateLimiter";
import { accountRegionFor, regionalFor } from "../routing";
import type { AccountDto, LeagueListDto, MatchDto, TimelineDto } from "./types";

export class RiotApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "RiotApiError";
  }
}
/** Missing, invalid or expired key (401/403). The coach must renew the key. */
export class RiotAuthError extends RiotApiError {
  constructor(status: number) {
    super(`Riot API rejected the key (HTTP ${status}). The development key may be expired.`, status);
    this.name = "RiotAuthError";
  }
}
export class RiotNotFoundError extends RiotApiError {
  constructor(what: string) {
    super(`Not found: ${what}`, 404);
    this.name = "RiotNotFoundError";
  }
}

const g = globalThis as unknown as { __riotLimiter?: RateLimiter };
function limiter(): RateLimiter {
  if (!g.__riotLimiter) g.__riotLimiter = new RateLimiter(parseRateLimits(process.env.RIOT_RATE_LIMITS));
  return g.__riotLimiter;
}

export function hasApiKey(): boolean {
  return Boolean(process.env.RIOT_API_KEY?.trim());
}

type FetchFn = typeof fetch;
let fetchImpl: FetchFn = (...a) => fetch(...a);
/** Test hook. */
export function __setFetch(f: FetchFn, l?: RateLimiter) {
  fetchImpl = f;
  if (l) g.__riotLimiter = l;
}

const MAX_429_RETRIES = 5;
const MAX_5XX_RETRIES = 3;

async function riotGet<T>(host: string, path: string, what: string): Promise<T> {
  const key = process.env.RIOT_API_KEY?.trim();
  if (!key) throw new RiotAuthError(401);
  const url = `https://${host}.api.riotgames.com${path}`;
  let tries429 = 0;
  let tries5xx = 0;
  for (;;) {
    await limiter().acquire();
    let res: Response;
    try {
      res = await fetchImpl(url, { headers: { "X-Riot-Token": key }, cache: "no-store" });
    } catch (e) {
      if (tries5xx++ < MAX_5XX_RETRIES) {
        await sleep(1000 * 2 ** tries5xx);
        continue;
      }
      throw new RiotApiError(`Network error for ${what}: ${(e as Error).message}`, 0);
    }
    if (res.ok) return (await res.json()) as T;
    if (res.status === 401 || res.status === 403) throw new RiotAuthError(res.status);
    if (res.status === 404) throw new RiotNotFoundError(what);
    if (res.status === 429) {
      const retryAfterSec = Number(res.headers.get("Retry-After")) || 10;
      limiter().pauseFor(retryAfterSec * 1000);
      if (tries429++ < MAX_429_RETRIES) continue;
      throw new RiotApiError(`Rate limited too many times for ${what}`, 429);
    }
    if (res.status >= 500 && tries5xx++ < MAX_5XX_RETRIES) {
      await sleep(1000 * 2 ** tries5xx);
      continue;
    }
    throw new RiotApiError(`Riot API HTTP ${res.status} for ${what}`, res.status);
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

const enc = encodeURIComponent;

// ---- account-v1 -----------------------------------------------------------

export function getAccountByRiotId(platform: string, gameName: string, tagLine: string) {
  return riotGet<AccountDto>(
    accountRegionFor(platform),
    `/riot/account/v1/accounts/by-riot-id/${enc(gameName)}/${enc(tagLine)}`,
    `account ${gameName}#${tagLine}`,
  );
}

export function getAccountByPuuid(platform: string, puuid: string) {
  return riotGet<AccountDto>(accountRegionFor(platform), `/riot/account/v1/accounts/by-puuid/${enc(puuid)}`, "account by puuid");
}

// ---- match-v5 -------------------------------------------------------------

export function getMatchIds(
  platform: string,
  puuid: string,
  opts: { count: number; queue?: number; start?: number; startTime?: number },
) {
  const q = new URLSearchParams({ start: String(opts.start ?? 0), count: String(Math.min(100, opts.count)) });
  if (opts.queue !== undefined) q.set("queue", String(opts.queue));
  if (opts.startTime !== undefined) q.set("startTime", String(opts.startTime));
  return riotGet<string[]>(regionalFor(platform), `/lol/match/v5/matches/by-puuid/${enc(puuid)}/ids?${q}`, "match ids");
}

export function getMatch(platform: string, matchId: string) {
  return riotGet<MatchDto>(regionalFor(platform), `/lol/match/v5/matches/${enc(matchId)}`, `match ${matchId}`);
}

export function getTimeline(platform: string, matchId: string) {
  return riotGet<TimelineDto>(regionalFor(platform), `/lol/match/v5/matches/${enc(matchId)}/timeline`, `timeline ${matchId}`);
}

// ---- league-v4 ----------------------------------------------------------------
// Top ladders for the aggregate collector; also used by scripts/sample-ids.ts.

export type ApexTier = "CHALLENGER" | "GRANDMASTER" | "MASTER";
const APEX_PATH: Record<ApexTier, string> = {
  CHALLENGER: "challengerleagues",
  GRANDMASTER: "grandmasterleagues",
  MASTER: "masterleagues",
};

export function getApexLeague(platform: string, tier: ApexTier, queue = "RANKED_SOLO_5x5") {
  return riotGet<LeagueListDto>(platform.toLowerCase(), `/lol/league/v4/${APEX_PATH[tier]}/by-queue/${queue}`, `${tier.toLowerCase()} league`);
}


export function getChallengerLeague(platform: string, queue = "RANKED_SOLO_5x5") {
  return riotGet<LeagueListDto>(platform.toLowerCase(), `/lol/league/v4/challengerleagues/by-queue/${queue}`, "challenger league");
}
