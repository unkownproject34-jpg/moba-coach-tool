// Finds real Riot IDs to test with, using only the official Riot API:
// top of the challenger ladder on the configured platform → account-v1 by PUUID.
// Usage: npm run sample-ids [-- 5]
import "dotenv/config";
import { getAccountByPuuid, getChallengerLeague, RiotAuthError } from "../src/games/lol/riot/client";
import { defaultPlatform } from "../src/games/lol/routing";

async function main() {
  const count = Number(process.argv[2]) || 5;
  const platform = defaultPlatform();
  const league = await getChallengerLeague(platform);
  const top = league.entries
    .filter((e) => e.puuid)
    .sort((a, b) => b.leaguePoints - a.leaguePoints)
    .slice(0, count);
  for (const e of top) {
    const acc = await getAccountByPuuid(platform, e.puuid!);
    console.log(`${acc.gameName}#${acc.tagLine}  (${e.leaguePoints} LP)`);
  }
}

main().catch((e) => {
  if (e instanceof RiotAuthError) console.error("RIOT_API_KEY missing, invalid or expired (401/403).");
  else console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
