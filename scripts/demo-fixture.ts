// Demo data without a Riot key: `npm run demo:seed` creates team "FIXTURE" with synthetic games;
// `npm run demo:clean` removes it. Synthetic only — never mixed with real Riot data (ids FIX_* / fixture-*).
import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
const db = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url: process.env.DATABASE_URL! }) });
const mode = process.argv[2];
async function main() {
  if (mode === "clean") {
    const t = await db.team.findMany({ where: { name: "FIXTURE" } });
    await db.match.deleteMany({ where: { externalId: { startsWith: "FIX_" } } });
    await db.goal.deleteMany({ where: { teamId: { in: t.map((x) => x.id) } } });
    await db.team.deleteMany({ where: { name: "FIXTURE" } });
    await db.player.deleteMany({ where: { externalId: { startsWith: "fixture-" } } });
    console.log("cleaned"); return;
  }
  await db.game.upsert({ where: { id: "lol" }, update: {}, create: { id: "lol", name: "League of Legends" } });
  const team = await db.team.create({ data: { name: "FIXTURE", platform: "TR1", gameId: "lol" } });
  const roles = ["TOP", "JUNGLE", "MID", "BOT", "SUPPORT"];
  // Per role: [champion, games, win %]. Spread over ~40 days so 30d and 90d comfort differ.
  // SUPPORT is a deliberately thin pool (2 champions); Gragas is a TOP/JUNGLE flex case.
  const pools: [string, number, number][][] = [
    [["Aatrox", 28, 61], ["Renekton", 16, 56], ["Gnar", 14, 64], ["Ornn", 7, 57], ["Gragas", 6, 67], ["Jax", 3, 33]],
    [["LeeSin", 28, 57], ["Viego", 16, 56], ["Sejuani", 14, 64], ["Gragas", 8, 63], ["Kindred", 4, 50]],
    [["Ahri", 28, 57], ["Syndra", 16, 56], ["Orianna", 14, 57], ["Azir", 7, 57], ["Galio", 5, 60]],
    [["Jinx", 28, 61], ["Kaisa", 16, 50], ["Ezreal", 14, 57], ["Varus", 7, 57], ["Ashe", 5, 60]],
    [["Rell", 30, 57], ["Nautilus", 16, 56]],
  ];
  let mid = 0;
  for (let i = 0; i < 5; i++) {
    const p = await db.player.create({ data: { gameId: "lol", externalId: `fixture-${i}`, displayName: `Fixture${i}#TR1`, platform: "TR1", lastSyncedAt: new Date() } });
    await db.teamMember.create({ data: { teamId: team.id, playerId: p.id, role: roles[i], slot: i } });
    const games = pools[i]
      .flatMap(([key, n, wr]) => Array.from({ length: n }, (_, k) => ({ key, win: k < Math.round((n * wr) / 100) })))
      // deterministic shuffle so champions and results interleave over time
      .map((x, idx) => ({ ...x, order: (idx * 37) % 101 }))
      .sort((x, y) => x.order - y.order);
    for (let g = 0; g < games.length; g++) {
      const daysAgo = (g * 40) / games.length;
      const win = i === 2 && daysAgo < 7 ? g % 4 === 0 : games[g].win;
      const m = await db.match.create({ data: { gameId: "lol", externalId: `FIX_${mid++}`, startedAt: new Date(Date.now() - daysAgo * 864e5), durationSec: 1500 + g * 13, queueId: 420, timelineFetched: true } });
      const s = await db.playerMatchStats.create({ data: { matchId: m.id, playerExternalId: p.externalId, playerId: p.id, participantNo: 1, side: 100, win, role: roles[i], characterKey: games[g].key, kills: g % 7, deaths: (g % 5) + 1, assists: g % 11, cs: i === 4 ? 40 : 200 + g, goldEarned: 10000, damageToChampions: 15000, lol: { create: { championId: 1, visionScore: i === 4 ? 70 : 25, wardsPlaced: 10, wardsKilled: 2, controlWardsBought: 3, totalMinionsKilled: 180, neutralMinionsKilled: 20 } } } });
      if (g % 2 === 0) await db.matchEvent.create({ data: { matchId: m.id, type: "CHAMPION_KILL", timestampMs: ((g * 37) % 14) * 60000 + 12000, actorNo: 6, targetNo: s.participantNo, x: 100, y: 100, dataJson: g % 4 === 0 ? null : JSON.stringify({ assists: [7] }) } });
    }
  }
  console.log(team.id);
}
main().finally(() => db.$disconnect());
