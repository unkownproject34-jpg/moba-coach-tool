import "server-only";
// Alert generation: turns what's-new diffs (after a sync) and inactivity (any time) into notifications.
// Recipients: organization members who can view the team (owner, coach, analyst).

import { db } from "../db";
import { loadPlayerGames } from "../dashboard";
import { channels } from "./channels";
import { analysisConfig } from "@/core/config";
import { teamWeekStart, utcOffsetMinutes } from "@/core/time";
import { playerWhatsNew } from "@/core/analytics/whatsNew";
import { enabledKinds, isInactive, localDayKey, type AlertPayload } from "@/core/notify/rules";
import type { GoalMetric } from "@/core/types";
import { FIXTURE_PREFIX } from "@/games/lol/ingest";

const VIEW_ROLES = ["owner", "coach", "analyst"];

async function recipientsOf(organizationId: string | null): Promise<string[]> {
  if (!organizationId) return [];
  const ms = await db.membership.findMany({ where: { organizationId, role: { in: VIEW_ROLES } }, select: { userId: true } });
  return ms.map((m) => m.userId);
}

async function enabledFor(teamId: string) {
  const prefs = await db.notificationPref.findMany({ where: { teamId }, select: { kind: true, enabled: true } });
  return enabledKinds(prefs);
}

/** Sends payloads to every enabled channel. Kinds switched off for the team are dropped first. */
async function dispatch(teamId: string, organizationId: string | null, payloads: AlertPayload[]) {
  if (!payloads.length) return;
  const on = await enabledFor(teamId);
  const toSend = payloads.filter((p) => on.has(p.kind));
  if (!toSend.length) return;
  const userIds = await recipientsOf(organizationId);
  for (const payload of toSend) {
    for (const ch of channels) await ch.deliver({ teamId, userIds, payload });
  }
}

/** Tracked players (synthetic demo players excluded). */
async function trackedMembers(teamId: string) {
  const team = await db.team.findUnique({
    where: { id: teamId },
    include: { members: { include: { player: true }, orderBy: { slot: "asc" } }, goals: true },
  });
  if (!team) return null;
  return { team, members: team.members.filter((m) => !m.player.externalId.startsWith(FIXTURE_PREFIX)) };
}

const whatsNewCfg = () => ({
  form: analysisConfig.form,
  earlyCutoffMinutes: analysisConfig.early.cutoffMinutes,
  newChampionLookbackDays: analysisConfig.whatsNew.newChampionLookbackDays,
  lateSyncGraceDays: analysisConfig.whatsNew.lateSyncGraceDays,
  earlySpike: analysisConfig.whatsNew.earlySpike,
});

/**
 * Alerts for what changed since `since` (the start of the sync that just finished): form drops,
 * goals newly reached, new champions, early-death spikes. Each event is stored once per user.
 */
export async function generateSyncAlerts(teamId: string, since: Date, now = new Date()) {
  const t = await trackedMembers(teamId);
  if (!t) return;
  const cur = teamWeekStart(t.team.timezone, now);
  const sinceKey = since.toISOString();
  const payloads: AlertPayload[] = [];
  for (const m of t.members) {
    const name = m.player.displayName;
    const games = await loadPlayerGames(m.player.id);
    const goals = t.team.goals
      .filter((g) => g.playerId === m.player.id && g.weekStart.getTime() === cur.getTime())
      .map((g) => ({ id: g.id, metric: g.metric as GoalMetric, characterKey: g.characterKey, target: g.target, weekStart: cur }));
    const news = playerWhatsNew(games, goals, since, now, whatsNewCfg());
    for (const metric of news.form.newDrops)
      payloads.push({ kind: "FORM_DROP", playerId: m.player.id, messageKey: "notify.formDrop", vars: { player: name, metric }, dedupeKey: `FORM_DROP|${m.player.id}|${metric}|${sinceKey}` });
    for (const g of news.goals.filter((r) => r.newlyAchieved))
      payloads.push({ kind: "GOAL_ACHIEVED", playerId: m.player.id, messageKey: "notify.goalAchieved", vars: { player: name, goal: g.goalId }, dedupeKey: `GOAL_ACHIEVED|${g.goalId}` });
    if (news.newChampions.length)
      payloads.push({
        kind: "NEW_CHAMPION",
        playerId: m.player.id,
        messageKey: "notify.newChampion",
        vars: { player: name, champions: news.newChampions.map((c) => c.characterKey).join(", "), count: news.newChampions.length },
        dedupeKey: `NEW_CHAMPION|${m.player.id}|${sinceKey}`,
      });
    if (news.earlySpike)
      payloads.push({
        kind: "EARLY_SPIKE",
        playerId: m.player.id,
        messageKey: "notify.earlySpike",
        vars: { player: name, newAvg: news.earlySpike.newAvg.toFixed(1), baseAvg: news.earlySpike.baselineAvg.toFixed(1) },
        dedupeKey: `EARLY_SPIKE|${m.player.id}|${sinceKey}`,
      });
  }
  await dispatch(teamId, t.team.organizationId, payloads);
}

/**
 * Brief templates that just became valid (core/comp/templates.ts). Team-level: one notification per template per day,
 * sent to the same recipients and under the same per-kind switch as the other alerts.
 */
export async function generateTemplateAlerts(teamId: string, unlocked: { id: string; name: string }[], now = new Date()) {
  if (!unlocked.length) return;
  const team = await db.team.findUnique({ where: { id: teamId }, select: { organizationId: true } });
  if (!team) return;
  const day = now.toISOString().slice(0, 10);
  const payloads: AlertPayload[] = unlocked.map((u) => ({
    kind: "COMP_UNLOCKED",
    messageKey: "notify.compUnlocked",
    vars: { template: u.name },
    dedupeKey: `COMP_UNLOCKED|${u.id}|${day}`,
  }));
  await dispatch(teamId, team.organizationId, payloads);
}

/** Inactivity: a player with no counted game for `inactiveDays` days. Once per player per local day. */
export async function checkInactive(teamId: string, now = new Date()) {
  const t = await trackedMembers(teamId);
  if (!t) return;
  const day = localDayKey(now, utcOffsetMinutes(t.team.timezone, now));
  const payloads: AlertPayload[] = [];
  for (const m of t.members) {
    const games = await loadPlayerGames(m.player.id);
    const last = games.reduce<Date | null>((acc, g) => (!acc || g.startedAt > acc ? g.startedAt : acc), null);
    if (!isInactive(last, now, t.team.inactiveDays)) continue;
    const days = Math.floor((now.getTime() - last!.getTime()) / 86_400_000);
    payloads.push({
      kind: "INACTIVE",
      playerId: m.player.id,
      messageKey: "notify.inactive",
      vars: { player: m.player.displayName, days },
      dedupeKey: `INACTIVE|${m.player.id}|${day}`,
    });
  }
  await dispatch(teamId, t.team.organizationId, payloads);
}

