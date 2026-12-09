"use client";

// Read-only view behind a share link. Nothing here can change data; it only shows the payload.

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useI18n } from "@/i18n";
import type { WeeklyReportData } from "@/core/report/weekly";
import { ReportBody, type ReportDetail } from "./Reports";

interface PlayerShare {
  kind: "PLAYER";
  team: { name: string };
  player: { displayName: string; plannedRole: string | null; accounts: { displayName: string; platform: string; isMain: boolean }[] };
  games: { total: number; offRole: number };
  summary: { games: number; winRate: number | null; kda: number | null; csPerMin: number | null };
  pool: { characterKey: string; games: number; winRate: number; kda: number; csPerMin: number | null; inPool: boolean }[];
  form: { drops: { metric: string }[]; enoughData: boolean };
  early: { avgDeaths: number | null };
  goals: { id: string; metric: string; characterKey: string | null; target: number; progress: { value: number | null; achieved: boolean } }[];
}
interface CompShare {
  kind: "SAVED_COMP";
  name: string;
  notes: string | null;
  tags: string[];
  state: { picks?: Record<string, string | undefined>; actions?: { key: string | null; role?: string | null }[] };
}
interface ReportShare extends ReportDetail {
  kind: "REPORT";
  data: WeeklyReportData;
}
type Share = PlayerShare | CompShare | ReportShare;

export function ShareView() {
  const i18n = useI18n();
  const { t } = i18n;
  const { token } = useParams<{ token: string }>();
  const [share, setShare] = useState<Share | null>(null);
  const [failed, setFailed] = useState<null | "disabled" | "notFound">(null);

  useEffect(() => {
    fetch(`/api/share/${token}`, { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 403) return setFailed("disabled");
        if (!r.ok) throw new Error(String(r.status));
        setShare((await r.json()) as Share);
      })
      .catch(() => setFailed("notFound"));
  }, [token]);

  if (failed) return <p className="card text-slate-300">{failed === "disabled" ? t("share.playerDisabled") : t("share.notFound")}</p>;
  if (!share) return <p className="text-slate-400">{t("dash.loading")}</p>;
  if (share.kind === "REPORT") return <ReportBody report={share} />;
  if (share.kind === "SAVED_COMP") return <CompView c={share} />;
  return <PlayerView p={share} />;
}

function PlayerView({ p }: { p: PlayerShare }) {
  const i18n = useI18n();
  const { t } = i18n;
  const pct = (v: number | null) => (v === null ? "–" : i18n.pct(v));
  const num = (v: number | null, d = 2) => (v === null ? "–" : i18n.num(v, d));
  const inPool = p.pool.filter((c) => c.inPool);
  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs text-slate-500">{p.team.name} · {t("share.readOnly")}</p>
        <h1 className="text-2xl font-semibold">{p.player.displayName}</h1>
        <p className="text-sm text-slate-400">{p.player.accounts.map((a) => `${a.displayName} (${a.platform})`).join(" · ")}</p>
      </header>

      <section className="card grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
        <Metric label={t("stats.games")} value={p.summary.games} />
        <Metric label={t("stats.winRate")} value={pct(p.summary.winRate)} />
        <Metric label={t("stats.kda")} value={num(p.summary.kda)} />
        <Metric label={t("stats.csPerMin")} value={num(p.summary.csPerMin)} />
        <Metric label={t("stats.earlyDeaths")} value={num(p.early.avgDeaths)} />
      </section>

      <section className="card text-sm">
        <h2 className="mb-2 font-semibold">{t("share.formTitle")}</h2>
        {p.form.drops.length ? (
          <p className="text-rose-300">{p.form.drops.map((d) => t(`notify.metric.${d.metric}`)).join(", ")}</p>
        ) : (
          <p className="text-slate-400">{p.form.enoughData ? t("reports.none") : t("share.notEnough")}</p>
        )}
        <p className="mt-2 text-xs text-slate-500">{t("share.offRole", { n: p.games.offRole })}</p>
      </section>

      <section className="card overflow-x-auto text-sm">
        <h2 className="mb-2 font-semibold">{t("share.poolTitle")}</h2>
        {inPool.length === 0 ? (
          <p className="text-slate-400">{t("reports.none")}</p>
        ) : (
          <table className="w-full min-w-[480px]">
            <thead>
              <tr>
                <th className="th">{t("share.champion")}</th>
                <th className="th">{t("stats.games")}</th>
                <th className="th">{t("stats.winRate")}</th>
                <th className="th">{t("stats.kda")}</th>
                <th className="th">{t("stats.csPerMin")}</th>
              </tr>
            </thead>
            <tbody>
              {inPool.map((c) => (
                <tr key={c.characterKey} className="border-t border-white/5">
                  <td className="td">{c.characterKey}</td>
                  <td className="td">{c.games}</td>
                  <td className="td">{pct(c.winRate)}</td>
                  <td className="td">{num(c.kda)}</td>
                  <td className="td">{num(c.csPerMin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card text-sm">
        <h2 className="mb-2 font-semibold">{t("share.goalsTitle")}</h2>
        {p.goals.length === 0 ? (
          <p className="text-slate-400">{t("reports.none")}</p>
        ) : (
          <ul className="space-y-1">
            {p.goals.map((g) => (
              <li key={g.id}>
                {t(`goals.metricNames.${g.metric}`)}
                {g.characterKey ? ` · ${g.characterKey}` : ""}: {g.progress.value === null ? "–" : i18n.num(g.progress.value, 2)} / {g.target}{" "}
                {g.progress.achieved ? "✓" : ""}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function CompView({ c }: { c: CompShare }) {
  const { t } = useI18n();
  const picks =c.state.picks ? Object.entries(c.state.picks).filter(([, k]) => k) : [];
  const actions = (c.state.actions ?? []).filter((a) => a.key);
  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs text-slate-500">{t("share.readOnly")}</p>
        <h1 className="text-2xl font-semibold">{c.name}</h1>
        {c.tags.length > 0 && <p className="text-sm text-slate-400">{c.tags.map((g) => `#${g}`).join(" ")}</p>}
      </header>
      {c.notes && <section className="card whitespace-pre-line text-sm text-slate-200">{c.notes}</section>}
      <section className="card text-sm">
        {picks.length > 0 && (
          <ul className="space-y-1">
            {picks.map(([role, key]) => (
              <li key={role}>
                {t(`roles.${role}`)}: {key}
              </li>
            ))}
          </ul>
        )}
        {actions.length > 0 && (
          <ol className="list-decimal space-y-1 pl-5">
            {actions.map((a, i) => (
              <li key={i}>
                {a.key}
                {a.role ? ` (${t(`roles.${a.role}`)})` : ""}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-lg font-semibold">{value}</div>
    </div>
  );
}
