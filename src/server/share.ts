import "server-only";
// Read-only share links: a random token opens one target (a player, a saved comp or a weekly report)
// without an account. Only a SHA-256 hash of the token is stored; links can be revoked.

import { createHash, randomBytes } from "node:crypto";
import { db } from "./db";
import { withoutTeamInternal } from "@/core/playbook/playbook";
import { loadPlayerGames, isOffRole } from "./dashboard";
import { analysisConfig } from "@/core/config";
import { championPool, earlyGame, formTracking, goalProgress, summarize } from "@/core/analytics";
import { teamWeekStart } from "@/core/time";
import type { GoalMetric } from "@/core/types";

export const SHARE_KINDS = ["PLAYER", "SAVED_COMP", "REPORT"] as const;
export type ShareKind = (typeof SHARE_KINDS)[number];

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/** Creates a link and returns the plain token once. Validates that the target belongs to the team. */
export async function createShare(input: { teamId: string; kind: ShareKind; targetId: string; createdById: string; consentConfirmed: boolean }) {
  if (input.kind === "PLAYER") {
    if (!analysisConfig.features.publicPlayerLinks) return { error: "PLAYER_LINKS_DISABLED" as const };
    const m = await db.teamMember.findUnique({ where: { teamId_playerId: { teamId: input.teamId, playerId: input.targetId } }, select: { role: true } });
    if (!m) return { error: "NOT_FOUND" as const };
  } else if (input.kind === "SAVED_COMP") {
    const s = await db.savedComp.findFirst({ where: { id: input.targetId, teamId: input.teamId }, select: { id: true } });
    if (!s) return { error: "NOT_FOUND" as const };
  } else {
    const r = await db.weeklyReport.findFirst({ where: { id: input.targetId, teamId: input.teamId }, select: { id: true } });
    if (!r) return { error: "NOT_FOUND" as const };
  }
  const token = randomBytes(32).toString("base64url");
  const link = await db.shareLink.create({
    data: {
      teamId: input.teamId,
      kind: input.kind,
      targetId: input.targetId,
      tokenHash: hashToken(token),
      createdById: input.createdById,
      consentConfirmed: input.consentConfirmed,
    },
  });
  return { id: link.id, token };
}

/**
 * Finds an active (not revoked) link by its token and counts the view. While PUBLIC_PLAYER_LINKS is off,
 * a PLAYER link returns "PLAYER_LINKS_DISABLED" and is not counted as viewed.
 */
export async function resolveShare(token: string) {
  if (!token || token.length > 100) return null;
  const link = await db.shareLink.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!link || link.revokedAt) return null;
  if (link.kind === "PLAYER" && !analysisConfig.features.publicPlayerLinks) return "PLAYER_LINKS_DISABLED" as const;
  await db.shareLink.update({ where: { id: link.id }, data: { lastViewedAt: new Date(), viewCount: { increment: 1 } } });
  return link;
}

/** Player view: stats across all accounts (main-role games by default), pool, form, early game, current goals. */
export async function buildPlayerShare(teamId: string, playerId: string, now = new Date()) {
  const team = await db.team.findUnique({ where: { id: teamId }, select: { name: true, timezone: true, poolMinGames: true, poolMinWinRate: true, poolDays: true, goals: true } });
  const member = await db.teamMember.findUnique({
    where: { teamId_playerId: { teamId, playerId } },
    include: { player: { include: { accounts: { orderBy: [{ isMain: "desc" }, { createdAt: "asc" }] } } } },
  });
  if (!team || !member) return null;
  const all = await loadPlayerGames(playerId);
  const scoped = all.filter((g) => !isOffRole(g, member.role));
  const lastN = scoped.slice(0, analysisConfig.defaultMatchCount);
  const cutoff = analysisConfig.early.cutoffMinutes;
  const ws = teamWeekStart(team.timezone, now);
  const goals = team.goals
    .filter((g) => g.playerId === playerId && g.weekStart.getTime() === ws.getTime())
    .map((g) => ({
      id: g.id,
      metric: g.metric as GoalMetric,
      characterKey: g.characterKey,
      target: g.target,
      progress: goalProgress({ metric: g.metric as GoalMetric, characterKey: g.characterKey, target: g.target, weekStart: ws }, scoped, cutoff),
    }));
  return {
    team: { name: team.name },
    player: {
      displayName: member.player.displayName,
      plannedRole: member.role,
      accounts: member.player.accounts.map((a) => ({ displayName: a.displayName, platform: a.platform, isMain: a.isMain })),
    },
    generatedAt: now,
    games: { total: scoped.length, offRole: all.length - scoped.length },
    summary: summarize(lastN),
    pool: championPool(all, { minGames: team.poolMinGames, minWinRate: team.poolMinWinRate, days: team.poolDays }, now),
    form: formTracking(scoped, analysisConfig.form, now),
    early: earlyGame(lastN, cutoff),
    goals,
  };
}

/** Saved comp view: name, notes, tags and the state as saved (picks or draft actions). */
export async function buildCompShare(teamId: string, compId: string) {
  const c = await db.savedComp.findFirst({ where: { id: compId, teamId } });
  if (!c) return null;
  return {
    compKind: c.kind,
    name: c.name,
    notes: c.notes,
    tags: c.tags ? c.tags.split(",") : [],
    state: withoutTeamInternal(JSON.parse(c.stateJson)),
    updatedAt: c.updatedAt,
  };
}

/** Weekly report view: the stored snapshot, unchanged. */
export async function buildReportShare(teamId: string, reportId: string) {
  const r = await db.weeklyReport.findFirst({ where: { id: reportId, teamId } });
  if (!r) return null;
  return { weekStart: r.weekStart, generatedAt: r.generatedAt, summary: r.summary, data: JSON.parse(r.dataJson) };
}

/** Payload for an opened link, by kind. Returns null when the target was deleted. */
export async function buildSharePayload(link: { kind: string; teamId: string; targetId: string }) {
  if (link.kind === "PLAYER") return buildPlayerShare(link.teamId, link.targetId).then((p) => (p ? { kind: "PLAYER" as const, ...p } : null));
  if (link.kind === "SAVED_COMP") return buildCompShare(link.teamId, link.targetId).then((c) => (c ? { kind: "SAVED_COMP" as const, ...c } : null));
  if (link.kind === "REPORT") return buildReportShare(link.teamId, link.targetId).then((r) => (r ? { kind: "REPORT" as const, ...r } : null));
  return null;
}
