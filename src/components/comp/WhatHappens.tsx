"use client";
// "What happens" in similar games (Phase 2.6 Part 3). Shows aggregated numbers with n and a 95% interval.
// Nothing here predicts an outcome: a number below the minimum sample is hidden, and one between the minimum
// and twice the minimum carries a low-confidence badge.

import { useEffect, useState } from "react";
import { useI18n } from "@/i18n";
import { api, errorText } from "@/components/shared";
import type { Pick } from "@/core/comp/types";

interface RateStat {
  n: number;
  wins: number;
  rate: number | null;
  low: number | null;
  high: number | null;
  hidden: boolean;
}
interface Report {
  similarGames: number;
  sides: number;
  patches: string[];
  source: string;
  goldCurve: { wins: { minute: number; n: number; avgDiff: number | null; hidden: boolean }[]; losses: { minute: number; n: number; avgDiff: number | null; hidden: boolean }[] };
  winByLength: { bucket: "early" | "mid" | "late"; stat: RateStat }[];
  firstObjectives: { key: string; wins: { stat: RateStat; avgTimeSec: number | null }; losses: { stat: RateStat; avgTimeSec: number | null } }[];
  comebackThrow: { comeback: RateStat; throws: RateStat; behindAt15: RateStat; aheadAt15: RateStat };
  objectiveOrder: { sequence: string; count: number; stat: RateStat }[];
  teamInternal: RateStat;
  minSample: number;
  minSampleDuo: number;
}

const pct = (x: number | null) => (x === null ? "–" : `${Math.round(x * 100)}%`);
const mmss = (s: number | null) => (s === null ? "–" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);

/** A rate with its interval, n, and a badge when it is thin. Hidden values say "not enough data". */
function Rate({ stat, minSample }: { stat: RateStat; minSample: number }) {
  const { t } = useI18n();
  if (stat.hidden) return <span className="text-slate-500">{t("whatHappens.notEnough", { n: stat.n })}</span>;
  return (
    <span>
      <b>{pct(stat.rate)}</b>{" "}
      <span className="text-slate-400">
        ({pct(stat.low)}–{pct(stat.high)}, n={stat.n})
      </span>
      {stat.n < minSample * 2 && <span className="ml-2 rounded bg-amber-900/50 px-1 text-xs text-amber-200">{t("whatHappens.lowConfidence")}</span>}
    </span>
  );
}

export function WhatHappens({ teamId, picks, archetype, lazy = false }: { teamId: string; picks: Pick[]; archetype: string | null; lazy?: boolean }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [open, setOpen] = useState(!lazy);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify({ picks, archetype });

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const roles: Record<string, string> = {};
    for (const p of JSON.parse(key).picks as Pick[]) roles[p.role] = p.key;
    api<Report>(`/api/teams/${teamId}/happens`, { method: "POST", body: JSON.stringify({ roles, archetype: JSON.parse(key).archetype }) })
      .then((r) => alive && setReport(r))
      .catch((e) => alive && setError(errorText(i18n, e)));
    return () => {
      alive = false;
    };
    // i18n and teamId are stable for the panel's lifetime; key covers picks and archetype.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, key]);

  if (!open) {
    return (
      <button className="btn" onClick={() => setOpen(true)}>
        {t("whatHappens.open")}
      </button>
    );
  }
  if (error) return <p className="text-sm text-rose-300">{error}</p>;
  if (!report) return <p className="text-sm text-slate-400">{t("common.loading")}</p>;
  const minSample = report.minSample;
  const empty = report.sides === 0;

  return (
    <section className="card space-y-4 text-sm">
      <header>
        <h3 className="font-semibold">{t("whatHappens.title")}</h3>
        <p className="text-xs text-slate-400">{t("whatHappens.notPrediction")}</p>
        <p className="text-xs text-slate-400">{empty ? t("whatHappens.noSimilar") : report.source}</p>
      </header>

      {!empty && (
        <>
          <div>
            <h4 className="mb-1 font-medium">{t("whatHappens.gold.title")}</h4>
            <table className="w-full text-xs">
              <thead>
                <tr>
                  <th className="th">{t("whatHappens.gold.minute")}</th>
                  <th className="th">{t("whatHappens.gold.wins")}</th>
                  <th className="th">{t("whatHappens.gold.losses")}</th>
                </tr>
              </thead>
              <tbody>
                {report.goldCurve.wins.map((w, i) => {
                  const l = report.goldCurve.losses[i];
                  const cell = (p: { n: number; avgDiff: number | null; hidden: boolean }) =>
                    p.hidden ? <span className="text-slate-500">{t("whatHappens.notEnough", { n: p.n })}</span> : `${p.avgDiff! >= 0 ? "+" : ""}${Math.round(p.avgDiff!)} (n=${p.n})`;
                  return (
                    <tr key={w.minute}>
                      <td className="td">{w.minute}</td>
                      <td className="td">{cell(w)}</td>
                      <td className="td">{cell(l)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div>
            <h4 className="mb-1 font-medium">{t("whatHappens.length.title")}</h4>
            <ul className="space-y-1">
              {report.winByLength.map((b) => (
                <li key={b.bucket}>
                  {t(`whatHappens.length.${b.bucket}`)}: <Rate stat={b.stat} minSample={minSample} />
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="mb-1 font-medium">{t("whatHappens.first.title")}</h4>
            <table className="w-full text-xs">
              <thead>
                <tr>
                  <th className="th">{t("whatHappens.first.objective")}</th>
                  <th className="th">{t("whatHappens.first.wins")}</th>
                  <th className="th">{t("whatHappens.first.losses")}</th>
                </tr>
              </thead>
              <tbody>
                {report.firstObjectives.map((f) => (
                  <tr key={f.key}>
                    <td className="td">{f.key}</td>
                    <td className="td">
                      <Rate stat={f.wins.stat} minSample={minSample} />
                      {!f.wins.stat.hidden && f.wins.avgTimeSec !== null && <span className="text-slate-400"> · {mmss(f.wins.avgTimeSec)}</span>}
                    </td>
                    <td className="td">
                      <Rate stat={f.losses.stat} minSample={minSample} />
                      {!f.losses.stat.hidden && f.losses.avgTimeSec !== null && <span className="text-slate-400"> · {mmss(f.losses.avgTimeSec)}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-xs text-slate-400">{t("whatHappens.first.note")}</p>
          </div>

          <div>
            <h4 className="mb-1 font-medium">{t("whatHappens.comeback.title")}</h4>
            <ul className="space-y-1">
              <li>
                {t("whatHappens.comeback.comeback")}: <Rate stat={report.comebackThrow.comeback} minSample={minSample} />
              </li>
              <li>
                {t("whatHappens.comeback.throw")}: <Rate stat={report.comebackThrow.throws} minSample={minSample} />
              </li>
            </ul>
          </div>

          <div>
            <h4 className="mb-1 font-medium">{t("whatHappens.order.title")}</h4>
            {report.objectiveOrder.length === 0 ? (
              <p className="text-xs text-slate-400">{t("whatHappens.order.none")}</p>
            ) : (
              <ul className="space-y-1">
                {report.objectiveOrder.map((o) => (
                  <li key={o.sequence}>
                    {o.sequence}: <Rate stat={o.stat} minSample={minSample} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h4 className="mb-1 font-medium">{t("whatHappens.internal.title")}</h4>
            <p className="mb-1 text-xs text-slate-400">{t("whatHappens.internal.note")}</p>
            <Rate stat={report.teamInternal} minSample={report.minSampleDuo} />
          </div>
        </>
      )}
    </section>
  );
}
