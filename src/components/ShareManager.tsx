"use client";

// Active share links of the team, with revoke. Links are listed without their tokens.

import { useEffect, useState } from "react";
import { useI18n } from "@/i18n";
import { api, errorText } from "./shared";

interface ShareRow {
  id: string;
  kind: string;
  targetId: string;
  createdAt: string;
  lastViewedAt: string | null;
  viewCount: number;
}

export function ShareManager({ teamId }: { teamId: string }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [rows, setRows] = useState<ShareRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    api<ShareRow[]>(`/api/teams/${teamId}/shares`)
      .then(setRows)
      .catch((e) => setError(errorText(i18n, e)));
    // i18n is stable for the page lifetime
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId, tick]);

  async function revoke(id: string) {
    if (!window.confirm(t("share.revokeConfirm"))) return;
    await api(`/api/teams/${teamId}/shares/${id}`, { method: "DELETE" }).catch((e) => setError(errorText(i18n, e)));
    setTick((n) => n + 1);
  }

  if (rows && rows.length === 0) return null;
  return (
    <section className="card">
      <h2 className="mb-2 font-semibold">{t("share.activeTitle")}</h2>
      {error && <p className="text-sm text-rose-400">{error}</p>}
      <ul className="space-y-1 text-sm">
        {rows?.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {t(`share.kind.${r.kind}`)} · {i18n.dateTime(r.createdAt)} · {t("share.views", { n: r.viewCount })}
            </span>
            <button className="btn-ghost text-xs text-rose-300" onClick={() => revoke(r.id)}>
              {t("share.revoke")}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
