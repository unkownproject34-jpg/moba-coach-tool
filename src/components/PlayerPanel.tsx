"use client";

import { useState } from "react";
import { useI18n } from "@/i18n";
import type { Dashboard, DashboardPlayer } from "@/server/dashboard";
import { GOAL_METRICS, type GoalMetric } from "@/core/types";
import { api, Champion, errorText, Stat, useChampionList, useChampionName, useLabels, winRateClass } from "./shared";
import { AccountsPanel } from "./AccountsPanel";
import { ShareButton } from "./ShareButton";

const DAY = 86_400_000;

export function PlayerPanel({
  teamId,
  player: p,
  dash,
  onChanged,
  weekNav,
}: {
  teamId: string;
  player: DashboardPlayer;
  dash: Dashboard;
  onChanged: () => void;
  weekNav: { prev: () => void; next: () => void; current: () => void };
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const labels = useLabels();
  const s = p.summary;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <AccountsPanel teamId={teamId} player={p} defaultPlatform={dash.team.platform} scope={dash.scope} onChanged={onChanged} />
      {/* Summary */}
      <section className="card lg:col-span-2">
        <h2 className="mb-3 font-semibold">
          {p.displayName} · {t("player.summary")} <span className="text-sm font-normal text-slate-400">({t("dash.lastN", { n: dash.matchCount })})</span>
        </h2>
        <div className="mb-3">
          <ShareButton teamId={teamId} kind="PLAYER" targetId={p.id} label={t("share.playerButton")} />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label={t("stats.games")} value={s.games} hint={`${s.wins}${t("stats.win")} ${s.games - s.wins}${t("stats.loss")}`} />
          <Stat label={t("stats.winRate")} value={<span className={winRateClass(s.winRate)}>{i18n.pct(s.winRate)}</span>} />
          <Stat label={t("stats.kda")} value={i18n.num(s.kda, 2)} hint={`${i18n.num(s.kills)} / ${i18n.num(s.deaths)} / ${i18n.num(s.assists)}`} />
          <Stat label={t("stats.csPerMin")} value={i18n.num(s.csPerMin)} />
          <Stat label={t("stats.vision")} value={i18n.num(s.visionAvg)} hint={`${i18n.num(s.visionPerMin, 2)}/${t("player.minute")}`} />
          <Stat
            label={t("stats.rolesPlayed")}
            value={<span className="text-sm">{s.roles.slice(0, 2).map((r) => `${labels.role(r.role)} ${r.games}`).join(" · ") || "–"}</span>}
          />
        </div>
      </section>

      <FormCard p={p} dash={dash} />
      <EarlyCard p={p} dash={dash} />
      <PoolCard p={p} dash={dash} />
      <GoalsCard p={p} dash={dash} teamId={teamId} onChanged={onChanged} weekNav={weekNav} />

      {/* Recent matches */}
      <section className="card overflow-x-auto lg:col-span-2">
        <h3 className="mb-2 font-semibold">{t("player.matches")}</h3>
        {p.matches.length === 0 ? (
          <p className="text-sm text-slate-400">{t("player.noMatches")}</p>
        ) : (
          <table className="w-full min-w-[720px]">
            <thead>
              <tr>
                <th className="th">{t("stats.date")}</th>
                <th className="th">{t("stats.champion")}</th>
                <th className="th">{t("stats.role")}</th>
                <th className="th">{t("stats.result")}</th>
                <th className="th">K/Ö/A</th>
                <th className="th">{t("stats.csPerMin")}</th>
                <th className="th">{t("stats.vision")}</th>
                <th className="th">{t("stats.earlyDeaths")}</th>
                <th className="th">{t("stats.duration")}</th>
              </tr>
            </thead>
            <tbody>
              {p.matches.map((m) => (
                <tr key={m.matchId} className="border-t border-white/5">
                  <td className="td text-slate-400">{i18n.dateTime(m.startedAt)}</td>
                  <td className="td">
                    <Champion characterKey={m.characterKey} size={22} />
                  </td>
                  <td className="td text-slate-400">{labels.role(m.role)}</td>
                  <td className="td">
                    <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${m.win ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"}`}>
                      {m.win ? t("stats.win") : t("stats.loss")}
                    </span>
                  </td>
                  <td className="td">
                    {m.kills}/{m.deaths}/{m.assists}
                  </td>
                  <td className="td">{i18n.num(m.csPerMin)}</td>
                  <td className="td">{m.visionScore ?? "–"}</td>
                  <td className={`td ${m.earlyDeaths && m.earlyDeaths >= 2 ? "text-rose-400" : ""}`}>{m.earlyDeaths ?? "–"}</td>
                  <td className="td text-slate-400">{i18n.mmss(m.durationSec * 1000)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function FormCard({ p, dash }: { p: DashboardPlayer; dash: Dashboard }) {
  const i18n = useI18n();
  const { t } = i18n;
  const f = p.form;
  const dropped = new Set(f.drops.map((d) => d.metric));
  const rows: { key: "winRate" | "kda" | "csPerMin"; fmt: (v: number | null) => string }[] = [
    { key: "winRate", fmt: (v) => i18n.pct(v) },
    { key: "kda", fmt: (v) => i18n.num(v, 2) },
    { key: "csPerMin", fmt: (v) => i18n.num(v) },
  ];
  return (
    <section className={`card ${f.drops.length ? "border-rose-500/50" : ""}`}>
      <h3 className="mb-2 font-semibold">{t("player.form")}</h3>
      {f.drops.length > 0 && (
        <div className="mb-3 rounded-lg bg-rose-500/15 px-3 py-2 text-sm text-rose-200">
          ▼ {t("player.formDrop")}: {f.drops.map((d) => t(`metrics.${d.metric}`)).join(", ")}
        </div>
      )}
      <table className="w-full">
        <thead>
          <tr>
            <th className="th" />
            <th className="th">
              {t("player.formRecent")} ({f.recent.games})
            </th>
            <th className="th">
              {t("player.formBaseline")} ({f.baseline.games})
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className="border-t border-white/5">
              <td className="td text-slate-400">{t(`metrics.${r.key}`)}</td>
              <td className={`td font-semibold ${dropped.has(r.key) ? "text-rose-400" : ""}`}>{r.fmt(f.recent[r.key])}</td>
              <td className="td">{r.fmt(f.baseline[r.key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!f.enoughData && (
        <p className="mt-2 text-xs text-slate-500">
          {t("player.formNotEnough", { r: dash.config.form.minRecentGames, b: dash.config.form.minBaselineGames })}
        </p>
      )}
      {f.enoughData && !f.drops.length && <p className="mt-2 text-xs text-emerald-400">{t("player.formOk")}</p>}
    </section>
  );
}

function EarlyCard({ p, dash }: { p: DashboardPlayer; dash: Dashboard }) {
  const i18n = useI18n();
  const { t } = i18n;
  const e = p.early;
  const max = Math.max(1, ...e.byMinute);
  return (
    <section className="card">
      <h3 className="mb-2 font-semibold">{t("player.early", { min: dash.config.earlyCutoffMinutes })}</h3>
      {e.games === 0 ? (
        <p className="text-sm text-slate-400">{t("player.earlyNoData")}</p>
      ) : (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2">
            <Stat label={t("player.earlyAvg")} value={i18n.num(e.avgDeaths, 2)} tone={(e.avgDeaths ?? 0) >= 1 ? "bad" : undefined} />
            <Stat label={t("player.earlyRate")} value={i18n.pct(e.gamesWithDeathRate)} hint={`${e.deaths} / ${e.games}`} />
            <Stat label={t("player.earlySolo")} value={e.soloDeaths} hint={e.deaths ? i18n.pct(e.soloDeaths / e.deaths) : undefined} />
            <Stat label={t("player.earlyFirst")} value={i18n.mmss(e.avgFirstDeathMs)} />
          </div>
          <div className="text-xs text-slate-400">{t("player.earlyByMinute")}</div>
          <div className="mt-1 flex h-24 items-end gap-1" role="img" aria-label={t("player.earlyByMinute")}>
            {e.byMinute.map((v, i) => (
              <div key={i} className="flex flex-1 flex-col items-center justify-end" title={`${i}-${i + 1} ${t("player.minute")}: ${v}`}>
                <span className="mb-0.5 text-[10px] text-slate-400">{v || ""}</span>
                <div className="w-full rounded-t bg-rose-400/80" style={{ height: `${(v / max) * 70}px` }} />
              </div>
            ))}
          </div>
          <div className="mt-0.5 flex gap-1 text-[10px] text-slate-500">
            {e.byMinute.map((_, i) => (
              <span key={i} className="flex-1 text-center">
                {i}
              </span>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function PoolCard({ p, dash }: { p: DashboardPlayer; dash: Dashboard }) {
  const i18n = useI18n();
  const { t } = i18n;
  const tm = dash.team;
  return (
    <section className="card">
      <h3 className="font-semibold">{t("player.pool")}</h3>
      <p className="mb-2 text-xs text-slate-500">
        {t("player.poolRule", { days: tm.poolDays, games: tm.poolMinGames, wr: Math.round(tm.poolMinWinRate * 100) })}
      </p>
      {p.pool.length === 0 ? (
        <p className="text-sm text-slate-400">{t("player.poolEmpty")}</p>
      ) : (
        <div className="max-h-80 overflow-y-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">{t("stats.champion")}</th>
                <th className="th">{t("stats.games")}</th>
                <th className="th">{t("stats.winRate")}</th>
                <th className="th">{t("stats.kda")}</th>
                <th className="th">{t("stats.csPerMin")}</th>
              </tr>
            </thead>
            <tbody>
              {p.pool.map((c) => (
                <tr key={c.characterKey} className={`border-t border-white/5 ${c.inPool ? "bg-emerald-500/10" : "opacity-80"}`}>
                  <td className="td">
                    <Champion characterKey={c.characterKey} size={22} />
                    {c.inPool && <span className="ml-2 rounded bg-emerald-500/20 px-1 text-[10px] text-emerald-300">{t("player.inPool")}</span>}
                  </td>
                  <td className="td">{c.games}</td>
                  <td className={`td ${winRateClass(c.winRate)}`}>{i18n.pct(c.winRate)}</td>
                  <td className="td">{i18n.num(c.kda, 2)}</td>
                  <td className="td">{i18n.num(c.csPerMin)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function GoalsCard({
  p,
  dash,
  teamId,
  onChanged,
  weekNav,
}: {
  p: DashboardPlayer;
  dash: Dashboard;
  teamId: string;
  onChanged: () => void;
  weekNav: { prev: () => void; next: () => void; current: () => void };
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const champName = useChampionName();
  const champs = useChampionList();
  const [metric, setMetric] = useState<GoalMetric>("GAMES_ON_CHARACTER");
  const [character, setCharacter] = useState("");
  const [target, setTarget] = useState(15);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const ws = new Date(dash.weekStart);
  const we = new Date(ws.getTime() + 6 * DAY);
  const fmtValue = (m: GoalMetric, v: number | null) =>
    v === null ? "–" : m.startsWith("AVG_") ? i18n.num(v, m === "AVG_EARLY_DEATHS" ? 2 : 1) : String(v);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await api(`/api/teams/${teamId}/goals`, {
        method: "POST",
        body: JSON.stringify({ playerId: p.id, metric, characterKey: character, target, note, week: new Date(ws.getTime() + DAY).toISOString() }),
      });
      setNote("");
      onChanged();
    } catch (e2) {
      setErr(errorText(i18n, e2));
    }
  }

  async function remove(id: string) {
    await api(`/api/goals/${id}`, { method: "DELETE" }).catch(() => undefined);
    onChanged();
  }

  return (
    <section className="card">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{t("goals.title")}</h3>
        <div className="flex items-center gap-1 text-xs">
          <button className="btn-ghost !px-2 !py-0.5" onClick={weekNav.prev}>
            {t("goals.prev")}
          </button>
          <button className="btn-ghost !px-2 !py-0.5" onClick={weekNav.current}>
            {t("goals.thisWeek")}
          </button>
          <button className="btn-ghost !px-2 !py-0.5" onClick={weekNav.next}>
            {t("goals.next")}
          </button>
        </div>
      </div>
      <p className="mb-3 text-xs text-slate-500">{t("goals.week", { from: i18n.date(ws), to: i18n.date(we) })}</p>

      {p.goals.length === 0 ? (
        <p className="mb-3 text-sm text-slate-400">{t("goals.none")}</p>
      ) : (
        <ul className="mb-3 space-y-3">
          {p.goals.map((g) => (
            <li key={g.id}>
              <div className="flex items-center justify-between text-sm">
                <span>
                  {t(`goals.metricNames.${g.metric}`)}
                  {g.characterKey && <> · {champName(g.characterKey)}</>} —{" "}
                  <span className="text-slate-400">
                    {g.progress.lowerIsBetter ? t("goals.atMost") : t("goals.atLeast")} {fmtValue(g.metric, g.target)}
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className={`tabular-nums ${g.progress.achieved ? "text-emerald-400" : ""}`}>
                    {fmtValue(g.metric, g.progress.value)} / {fmtValue(g.metric, g.target)}
                  </span>
                  <button className="text-xs text-slate-500 hover:text-rose-400" onClick={() => remove(g.id)}>
                    {t("goals.remove")}
                  </button>
                </span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded bg-white/10">
                <div
                  className={`h-full ${g.progress.achieved ? "bg-emerald-500" : g.progress.lowerIsBetter ? "bg-amber-500" : "bg-sky-500"}`}
                  style={{ width: `${Math.round(g.progress.ratio * 100)}%` }}
                />
              </div>
              {g.note && <p className="mt-0.5 text-xs text-slate-500">{g.note}</p>}
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={add} className="flex flex-wrap items-end gap-2 border-t border-white/10 pt-3 text-sm">
        <select className="input" value={metric} onChange={(e) => setMetric(e.target.value as GoalMetric)} aria-label={t("goals.metric")}>
          {GOAL_METRICS.map((m) => (
            <option key={m} value={m}>
              {t(`goals.metricNames.${m}`)}
            </option>
          ))}
        </select>
        {metric === "GAMES_ON_CHARACTER" && (
          <>
            <input
              className="input w-36"
              list={`champs-${p.id}`}
              value={character}
              onChange={(e) => setCharacter(e.target.value)}
              placeholder={t("goals.champion")}
              aria-label={t("goals.champion")}
            />
            <datalist id={`champs-${p.id}`}>
              {/* champions this player already plays first, then all */}
              {[...new Set([...p.pool.map((c) => c.characterKey), ...champs.map((c) => c.key)])].map((k) => (
                <option key={k} value={k}>
                  {champName(k)}
                </option>
              ))}
            </datalist>
          </>
        )}
        <input
          className="input w-20"
          type="number"
          step="any"
          min={0}
          value={target}
          onChange={(e) => setTarget(Number(e.target.value))}
          aria-label={t("goals.target")}
        />
        <input className="input min-w-0 flex-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("goals.note")} />
        <button className="btn">{t("goals.add")}</button>
        {err && <p className="w-full text-rose-400">{err}</p>}
      </form>
    </section>
  );
}
