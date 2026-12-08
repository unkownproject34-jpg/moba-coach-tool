"use client";

// In-app notification center. Polls the viewer's notifications; hidden when nobody is signed in.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/i18n";

interface Item {
  id: string;
  teamId: string;
  teamName: string;
  kind: string;
  messageKey: string;
  vars: Record<string, string | number>;
  readAt: string | null;
  createdAt: string;
}

const POLL_MS = 60_000;

export function NotificationBell() {
  const i18n = useI18n();
  const { t } = i18n;
  const [open, setOpen] = useState(false);
  const [signedIn, setSignedIn] = useState(true);
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<Item[]>([]);

  const load = useCallback(async () => {
    const res = await fetch("/api/notifications", { cache: "no-store" }).catch(() => null);
    if (!res) return;
    if (res.status === 401) {
      setSignedIn(false);
      return;
    }
    if (!res.ok) return;
    const body = (await res.json()) as { unread: number; items: Item[] };
    setUnread(body.unread);
    setItems(body.items);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  async function markRead(id: string) {
    await fetch(`/api/notifications/${id}/read`, { method: "POST" }).catch(() => undefined);
    load();
  }

  async function markAll() {
    await fetch("/api/notifications/read-all", { method: "POST" }).catch(() => undefined);
    load();
  }

  if (!signedIn) return null;

  return (
    <div className="relative">
      <button className="relative text-slate-400 hover:text-slate-200" onClick={() => setOpen((o) => !o)} aria-label={t("notify.title")}>
        🔔
        {unread > 0 && (
          <span className="absolute -right-2 -top-1 rounded-full bg-rose-500 px-1.5 text-[10px] font-semibold text-white">{unread}</span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-96 max-w-[90vw] rounded-lg border border-white/10 bg-slate-900 p-3 shadow-xl">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-semibold">{t("notify.title")}</span>
            {unread > 0 && (
              <button className="text-xs text-sky-300 hover:underline" onClick={markAll}>
                {t("notify.markAll")}
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="text-sm text-slate-400">{t("notify.empty")}</p>
          ) : (
            <ul className="max-h-96 space-y-2 overflow-y-auto">
              {items.map((n) => (
                <li key={n.id} className={`rounded p-2 text-sm ${n.readAt ? "text-slate-400" : "bg-white/5 text-slate-100"}`}>
                  <Link href={`/teams/${n.teamId}`} className="block" onClick={() => markRead(n.id)}>
                    <div className="text-xs text-slate-500">
                      {n.teamName} · {i18n.dateTime(n.createdAt)}
                    </div>
                    {t(n.messageKey, withMetric(n.vars, t))}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Stored metric codes are translated here so the message follows the viewer's language. */
function withMetric(vars: Record<string, string | number>, t: (key: string, v?: Record<string, string | number>) => string) {
  if (typeof vars.metric === "string") return { ...vars, metric: t(`notify.metric.${vars.metric}`) };
  return vars;
}
