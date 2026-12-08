import "server-only";
// Notification channels. Every alert goes through the registered channels, so a new channel
// (Discord, email, ...) is one more entry here and needs no change in the alert logic.

import { db } from "../db";
import type { AlertPayload } from "@/core/notify/rules";

export interface DeliveryRequest {
  teamId: string;
  userIds: string[];
  payload: AlertPayload;
}

export interface NotificationChannel {
  id: string;
  deliver(req: DeliveryRequest): Promise<void>;
}

/** In-app notification center: one row per user, unread until read. Skips rows already stored (same dedupeKey). */
export const inAppChannel: NotificationChannel = {
  id: "in_app",
  async deliver({ teamId, userIds, payload }) {
    if (!userIds.length) return;
    const existing = await db.notification.findMany({
      where: { dedupeKey: payload.dedupeKey, userId: { in: userIds } },
      select: { userId: true },
    });
    const have = new Set(existing.map((e) => e.userId));
    const fresh = userIds.filter((id) => !have.has(id));
    if (!fresh.length) return;
    await db.notification.createMany({
      data: fresh.map((userId) => ({
        userId,
        teamId,
        kind: payload.kind,
        messageKey: payload.messageKey,
        varsJson: JSON.stringify(payload.vars),
        dedupeKey: payload.dedupeKey,
      })),
    });
  },
};

export const channels: NotificationChannel[] = [inAppChannel];
