"use client";
// Platform admin page for the aggregate dataset: what is stored per platform and patch, and collector status.

import { useEffect, useState } from "react";
import { useI18n } from "@/i18n";
import { api, errorText } from "@/components/shared";

interface Status {
  enabled: boolean;
  paused: boolean;
  platforms: string[];
  dailyRequestBudget: number;
  requestsToday: number;
  lastRunAt: string | null;
  lastError: string | null;
  games: { platform: string; patch: string; count: number }[];
  queued: { platform: string; count: number }[];
  bySource: { source: string; count: number }[];
}

export function AggregateAdmin() {
  const i18n = useI18n();
  const { t } = i18n;
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api<Status>("/api/admin/aggregate")
      .then((s) => alive && setStatus(s))
      .catch((e) => alive && setError(errorText(i18n, e)));
    return () => {
      alive = false;
    };
    // i18n is stable for the page's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toggle() {
    if (!status) return;
    setBusy(true);
    try {
      setStatus(await api<Status>("/api/admin/aggregate", { method: "POST", body: JSON.stringify({ paused: !status.paused }) }));
    } catch (e) {
      setError(errorText(i18n, e));
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="card text-rose-300">{error}</p>;
  if (!status) return <p className="text-slate-400">{t("comp.loading")}</p>;

  const total = status.games.reduce((n, g) => n + g.count, 0);
  const patches = [...new Set(status.games.map((g) => g.patch).filter(Boolean))];
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-semibold">{t("admin.aggregate.title")}</h1>
        <p className="text-sm text-slate-400">{t("admin.aggregate.intro")}</p>
      </header>

      <section className="card space-y-2 text-sm">
        <p>
          {status.enabled ? t("admin.aggregate.enabled") : t("admin.aggregate.disabled")}
          {status.enabled && status.paused ? <span className="ml-2 text-amber-300">{t("admin.aggregate.paused")}</span> : null}
        </p>
        <p className="text-slate-300">{t("admin.aggregate.budget", { used: status.requestsToday, budget: status.dailyRequestBudget })}</p>
        {status.lastRunAt && <p className="text-slate-400">{t("admin.aggregate.lastRun", { date: new Date(status.lastRunAt).toLocaleString("tr-TR") })}</p>}
        {status.lastError && <p className="text-rose-300">{t("admin.aggregate.lastError", { error: status.lastError })}</p>}
        {status.enabled && (
          <button className="btn" onClick={toggle} disabled={busy}>
            {status.paused ? t("admin.aggregate.resume") : t("admin.aggregate.pause")}
          </button>
        )}
      </section>

      <section className="card overflow-x-auto">
        <h2 className="mb-2 font-semibold">{t("admin.aggregate.stored", { n: total, patches: patches.join(", ") || "–" })}</h2>
        {total === 0 ? (
          <p className="text-sm text-slate-400">{t("admin.aggregate.empty")}</p>
        ) : (
          <table className="w-full min-w-[360px] text-sm">
            <thead>
              <tr>
                <th className="th">{t("admin.aggregate.platform")}</th>
                <th className="th">{t("admin.aggregate.patch")}</th>
                <th className="th">{t("admin.aggregate.games")}</th>
              </tr>
            </thead>
            <tbody>
              {status.games.map((g) => (
                <tr key={`${g.platform}-${g.patch}`}>
                  <td className="td">{g.platform}</td>
                  <td className="td">{g.patch || "–"}</td>
                  <td className="td">{g.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-3 text-xs text-slate-400">
          {t("admin.aggregate.queued")}: {status.queued.reduce((n, q) => n + q.count, 0)} ·{" "}
          {status.bySource.map((s) => `${t(`admin.aggregate.source.${s.source}`)}: ${s.count}`).join(" · ") || "–"}
        </p>
      </section>
    </div>
  );
}
