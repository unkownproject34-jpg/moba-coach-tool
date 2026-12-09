"use client";

// Weekly reports: history list, the printable report view, and the report body shared with share links.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useI18n } from "@/i18n";
import type { WeeklyReportData } from "@/core/report/weekly";
import { api, errorText } from "./shared";
import { TeamNav } from "./comp/common";
import { ShareButton } from "./ShareButton";

interface ReportRow {
  id: string;
  weekStart: string;
  generatedAt: string;
  summary: string | null;
  summarySource: string;
}

export interface ReportDetail {
  weekStart: string;
  generatedAt: string;
  summary: string | null;
  data: WeeklyReportData;
}

const DAY = 86_400_000;

export function ReportsList() {
  const i18n = useI18n();
  const { t } = i18n;
  const { id } = useParams<{ id: string }>();
  const [rows, setRows] = useState<ReportRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ReportRow[]>(`/api/teams/${id}/reports`)
      .then(setRows)
      .catch((e) => setError(errorText(i18n, e)));
    // i18n is stable for the page lifetime
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  return (
    <div className="space-y-6">
      <TeamNav teamId={id} active="reports" />
      <h1 className="text-2xl font-semibold">{t("reports.title")}</h1>
      {error && <p className="text-rose-400">{error}</p>}
      {rows && rows.length === 0 && <p className="card text-slate-300">{t("reports.empty")}</p>}
      {rows && rows.length > 0 && (
        <ul className="space-y-2">
          {rows.map((r) => {
            const start = new Date(r.weekStart);
            const end = new Date(start.getTime() + 6 * DAY);
            return (
              <li key={r.id} className="card flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-medium">{t("reports.week", { start: i18n.dateTime(start), end: i18n.dateTime(end) })}</div>
                  {r.summary && <p className="mt-1 max-w-2xl text-sm text-slate-300">{r.summary}</p>}
                </div>
                <div className="flex flex-wrap gap-2">
                  <ShareButton teamId={id} kind="REPORT" targetId={r.id} />
                  <Link href={`/teams/${id}/reports/${r.id}`} className="btn-ghost">
                    {t("reports.open")}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function ReportView() {
  const i18n = useI18n();
  const { t } = i18n;
  const { id, reportId } = useParams<{ id: string; reportId: string }>();
  const [report, setReport] = useState<ReportDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ReportDetail>(`/api/teams/${id}/reports/${reportId}`)
      .then(setReport)
      .catch((e) => setError(errorText(i18n, e)));
    // i18n is stable for the page lifetime
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, reportId]);

  if (error) return <p className="text-rose-400">{error}</p>;
  if (!report) return <p className="text-slate-400">{t("dash.loading")}</p>;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/teams/${id}/reports`} className="text-sm text-slate-400 hover:text-slate-200">
          {t("reports.back")}
        </Link>
        <div className="flex gap-2">
          <ShareButton teamId={id} kind="REPORT" targetId={reportId} />
          <button className="btn" onClick={() => window.print()}>
            {t("reports.print")}
          </button>
        </div>
      </div>
      <ReportBody report={report} />
    </div>
  );
}

/** The printable report content (summary, team totals, per-player table). Used by the team and share pages. */
export function ReportBody({ report }: { report: ReportDetail }) {
  const i18n = useI18n();
  const { t } = i18n;
  const d = report.data;
  const start = new Date(d.weekStart);
  const end = new Date(start.getTime() + 6 * DAY);
  const pct = (v: number | null) => (v === null ? "–" : i18n.pct(v));
  const num = (v: number | null, digits = 2) => (v === null ? "–" : i18n.num(v, digits));
  const summaryText =
    report.summary ??
    t("reports.template", {
      games: d.totals.games,
      wr: d.totals.winRate === null ? "–" : Math.round(d.totals.winRate * 100),
      kda: num(d.totals.kda),
      cs: num(d.totals.csPerMin),
    });

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">{t("reports.week", { start: i18n.dateTime(start), end: i18n.dateTime(end) })}</h1>
        <p className="text-xs text-slate-500">{t("dash.lastSync", { when: i18n.dateTime(report.generatedAt) })}</p>
      </header>

      <section className="card">
        <h2 className="mb-2 font-semibold">{report.summary ? t("reports.summaryClaude") : t("reports.summaryTemplate")}</h2>
        <p className="text-sm text-slate-200">{summaryText}</p>
      </section>

      {d.templatesUnlocked && d.templatesUnlocked.length > 0 && (
        <p className="text-sm text-emerald-300">{t("reports.templatesUnlocked", { names: d.templatesUnlocked.join(", ") })}</p>
      )}

      <section className="card overflow-x-auto">
        <h2 className="mb-2 font-semibold">{t("reports.totals")}</h2>
        <table className="w-full min-w-[520px] text-sm">
          <thead>
            <tr>
              <th className="th">{t("reports.games")}</th>
              <th className="th">{t("reports.winRate")}</th>
              <th className="th">{t("reports.kda")}</th>
              <th className="th">{t("reports.csPerMin")}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="td">{d.totals.games}</td>
              <td className="td">{pct(d.totals.winRate)}</td>
              <td className="td">{num(d.totals.kda)}</td>
              <td className="td">{num(d.totals.csPerMin)}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="card overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr>
              <th className="th">{t("stats.player")}</th>
              <th className="th">{t("reports.games")}</th>
              <th className="th">{t("reports.winRate")}</th>
              <th className="th">{t("reports.kda")}</th>
              <th className="th">{t("reports.csPerMin")}</th>
              <th className="th">{t("reports.newChampions")}</th>
              <th className="th">{t("reports.formDrops")}</th>
              <th className="th">{t("reports.goals")}</th>
            </tr>
          </thead>
          <tbody>
            {d.players.map((p) => (
              <tr key={p.playerId} className="border-t border-white/5">
                <td className="td font-medium">{p.displayName}</td>
                <td className="td">{p.games}</td>
                <td className="td">{pct(p.winRate)}</td>
                <td className="td">{num(p.kda)}</td>
                <td className="td">{num(p.csPerMin)}</td>
                <td className="td">{p.newChampions.length ? p.newChampions.map((c) => `${c.characterKey} (${c.games})`).join(", ") : t("reports.none")}</td>
                <td className="td">{p.formDrops.length ? p.formDrops.map((m) => t(`notify.metric.${m}`)).join(", ") : t("reports.none")}</td>
                <td className="td">{p.goals.total ? t("reports.goalsOf", { achieved: p.goals.achieved, total: p.goals.total }) : t("reports.none")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
