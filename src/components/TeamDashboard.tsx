"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n";
import type { Dashboard } from "@/server/dashboard";
import { analysisConfig } from "@/core/config";
import { api, ChampionMetaProvider, errorText, useLabels, winRateClass, ApiError } from "./shared";
import { PlayerPanel } from "./PlayerPanel";
import { TeamNav } from "./comp/common";
import { WhatsNewPanel } from "./WhatsNewPanel";
import { AlertSettings } from "./AlertSettings";
import { ShareManager } from "./ShareManager";

interface SyncJob {
  id: string;
  status: "queued" | "running" | "done" | "error";
  trigger: "manual" | "auto";
  totalSteps: number;
  doneSteps: number;
  error: string | null;
  finishedAt: string | null;
}

const DAY = 86_400_000;

export function TeamDashboard() {
  const { id } = useParams<{ id: string }>();
  return (
    <ChampionMetaProvider>
      <DashboardInner teamId={id} />
    </ChampionMetaProvider>
  );
}

function DashboardInner({ teamId }: { teamId: string }) {
  const i18n = useI18n();
  const { t } = i18n;
  const labels = useLabels();
  const [n, setN] = useState<number>(analysisConfig.defaultMatchCount);
  const [week, setWeek] = useState<string | null>(null);
  const [scope, setScope] = useState<"main" | "all">("main");
  const [account, setAccount] = useState<string>("all");
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<SyncJob | null>(null);
  const [selected, setSelected] = useState(0);
  // Record the visit first so "what's new" uses the right baseline (see /api/teams/[id]/visit).
  const [visited, setVisited] = useState(false);
  useEffect(() => {
    api(`/api/teams/${teamId}/visit`, { method: "POST", body: "{}" })
      .catch(() => undefined)
      .finally(() => setVisited(true));
  }, [teamId]);

  const load = useCallback(async () => {
    try {
      const q = new URLSearchParams({ n: String(n), scope });
      if (week) q.set("week", week);
      if (account !== "all") q.set("account", account);
      setDash(await api<Dashboard>(`/api/teams/${teamId}?${q}`));
      setError(null);
    } catch (e) {
      setError(errorText(i18n, e));
    }
  }, [teamId, n, week, scope, account, i18n]);

  useEffect(() => {
    if (!visited) return;
    // data fetch on mount/param change; state is set after the await
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load, visited]);

  // keep the latest loader for the polling loop without restarting it
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  // Syncs also start on their own (scheduler), so keep watching: every 2 s while a job runs, else every 30 s.
  const [pollKick, setPollKick] = useState(0);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ticks = 0;
    let wasRunning = false;
    const tick = async () => {
      const j = await api<SyncJob | null>(`/api/teams/${teamId}/sync`).catch(() => null);
      if (stopped) return;
      setJob(j);
      const running = !!j && (j.status === "queued" || j.status === "running");
      if (running) {
        if (++ticks % 5 === 0) loadRef.current(); // refresh numbers while data flows in
      } else if (wasRunning && j?.status === "done") {
        loadRef.current();
      }
      wasRunning = running;
      timer = setTimeout(tick, running ? 2000 : 30_000);
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [pollKick, teamId]);

  async function startSync() {
    try {
      setJob(await api<SyncJob>(`/api/teams/${teamId}/sync`, { method: "POST", body: JSON.stringify({ matchCount: n }) }));
      setPollKick((k) => k + 1);
    } catch (e) {
      setError(errorText(i18n, e));
    }
  }

  async function markSeen() {
    await api(`/api/teams/${teamId}/visit`, { method: "POST", body: JSON.stringify({ markSeen: true }) }).catch(() => undefined);
    load();
  }

  if (error && !dash) return <p className="text-rose-400">{error}</p>;
  if (!dash) return <p className="text-slate-400">{t("dash.loading")}</p>;

  const running = job && (job.status === "queued" || job.status === "running");
  const lastSync = dash.players.map((p) => p.lastSyncedAt).filter(Boolean).sort().at(-1);
  const hasData = dash.players.some((p) => p.storedGames > 0);
  const player = dash.players[Math.min(selected, dash.players.length - 1)];
  const ws = new Date(dash.weekStart);
  const shiftWeek = (d: number) => setWeek(new Date(ws.getTime() + d * 7 * DAY + DAY).toISOString());

  return (
    <div className="space-y-6">
      <TeamNav teamId={dash.team.id} active="dashboard" />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/" className="text-sm text-slate-400 hover:text-slate-200">
            {t("dash.back")}
          </Link>
          <h1 className="text-2xl font-semibold">
            {dash.team.name} <span className="text-sm font-normal text-slate-400">{dash.team.platform}</span>
          </h1>
          {lastSync && <p className="text-xs text-slate-500">{t("dash.lastSync", { when: i18n.dateTime(lastSync) })}</p>}
          <p className="text-xs text-slate-500">
            {dash.autoSync.enabled ? t("dash.autoSync", { n: dash.autoSync.intervalMinutes }) : t("dash.autoSyncOff")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="input" value={scope} onChange={(e) => setScope(e.target.value as "main" | "all")}>
            <option value="main">{t("dash.scopeMain")}</option>
            <option value="all">{t("dash.scopeAll")}</option>
          </select>
          <select className="input" value={account} onChange={(e) => setAccount(e.target.value)}>
            <option value="all">{t("dash.accountAll")}</option>
            {dash.players.flatMap((p) =>
              p.accounts.map((a) => (
                <option key={a.puuid} value={a.puuid}>
                  {p.displayName} · {a.displayName}
                </option>
              )),
            )}
          </select>
          <select className="input" value={n} onChange={(e) => setN(Number(e.target.value))}>
            {analysisConfig.matchCountOptions.map((o) => (
              <option key={o} value={o}>
                {t("dash.lastN", { n: o })}
              </option>
            ))}
          </select>
          <button className="btn-ghost" onClick={startSync} disabled={!!running}>
            {running
              ? job!.status === "queued"
                ? t("dash.syncQueued")
                : t("dash.syncing", { done: job!.doneSteps, total: job!.totalSteps })
              : t("dash.sync")}
          </button>
        </div>
      </div>

      {running && (
        <div>
          <div className="h-1.5 overflow-hidden rounded bg-white/10">
            <div className="h-full bg-sky-500 transition-all" style={{ width: `${job!.totalSteps ? (100 * job!.doneSteps) / job!.totalSteps : 3}%` }} />
          </div>
          <p className="mt-1 text-xs text-slate-500">{job!.trigger === "auto" ? t("dash.autoRunning") : t("dash.syncHint")}</p>
        </div>
      )}
      {job?.status === "error" && (
        <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-300">
          {errorText(i18n, new ApiError({ error: job.error === "RIOT_AUTH" || job.error === "INTERRUPTED" ? job.error : "RIOT_API" }))}
        </p>
      )}
      {error && <p className="text-sm text-rose-400">{error}</p>}
      {!hasData && !running && <p className="card text-slate-300">{t("dash.neverSynced")}</p>}

      {hasData && (
        <WhatsNewPanel
          data={dash.whatsNew}
          onMarkSeen={markSeen}
          onSelectPlayer={(pid) => setSelected(Math.max(0, dash.players.findIndex((p) => p.id === pid)))}
        />
      )}

      <section className="card overflow-x-auto">
        <h2 className="mb-2 font-semibold">{t("dash.overview")}</h2>
        <table className="w-full min-w-[720px]">
          <thead>
            <tr>
              <th className="th">{t("stats.player")}</th>
              <th className="th">{t("stats.role")}</th>
              <th className="th">{t("stats.games")}</th>
              <th className="th">{t("stats.winRate")}</th>
              <th className="th">{t("stats.kda")}</th>
              <th className="th">{t("stats.csPerMin")}</th>
              <th className="th">{t("stats.vision")}</th>
              <th className="th">{t("stats.earlyDeaths")}</th>
              <th className="th">{t("stats.form")}</th>
            </tr>
          </thead>
          <tbody>
            {dash.players.map((p, i) => (
              <tr
                key={p.id}
                className={`cursor-pointer border-t border-white/5 hover:bg-white/5 ${i === selected ? "bg-sky-500/10" : ""}`}
                onClick={() => setSelected(i)}
              >
                <td className="td font-medium">
                  {p.displayName}
                  <div className="text-xs font-normal text-slate-500">
                    {t("dash.accounts")}: {p.accounts.length}
                    {scope === "main" && p.offRoleGames > 0 ? ` · ${t("dash.offRole")}: ${p.offRoleGames}` : ""}
                  </div>
                </td>
                <td className="td text-slate-400">{labels.role(p.plannedRole)}</td>
                <td className="td">{p.summary.games}</td>
                <td className={`td ${winRateClass(p.summary.winRate)}`}>{i18n.pct(p.summary.winRate)}</td>
                <td className="td">{i18n.num(p.summary.kda, 2)}</td>
                <td className="td">{i18n.num(p.summary.csPerMin)}</td>
                <td className="td">{i18n.num(p.summary.visionAvg)}</td>
                <td className="td">{i18n.num(p.early.avgDeaths, 2)}</td>
                <td className="td">
                  {p.form.drops.length ? (
                    <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-xs text-rose-300">▼ {t("player.formDrop")}</span>
                  ) : p.form.enoughData ? (
                    <span className="text-xs text-emerald-400">●</span>
                  ) : (
                    <span className="text-xs text-slate-500">–</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <PoolSettings dash={dash} onSaved={load} />
      <AlertSettings teamId={teamId} />
      <ShareManager teamId={teamId} />

      <div className="flex flex-wrap gap-2">
        {dash.players.map((p, i) => (
          <button key={p.id} className={i === selected ? "btn" : "btn-ghost"} onClick={() => setSelected(i)}>
            {p.displayName}
          </button>
        ))}
      </div>

      {player && (
        <PlayerPanel
          key={player.id}
          teamId={teamId}
          player={player}
          dash={dash}
          onChanged={load}
          weekNav={{ prev: () => shiftWeek(-1), next: () => shiftWeek(1), current: () => setWeek(null) }}
        />
      )}
    </div>
  );
}

function PoolSettings({ dash, onSaved }: { dash: Dashboard; onSaved: () => void }) {
  const { t } = useI18n();
  const [g, setG] = useState(dash.team.poolMinGames);
  const [wr, setWr] = useState(Math.round(dash.team.poolMinWinRate * 100));
  const [days, setDays] = useState(dash.team.poolDays);
  const [tz, setTz] = useState(dash.team.timezone);
  const [saving, setSaving] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    await api(`/api/teams/${dash.team.id}`, {
      method: "PATCH",
      body: JSON.stringify({ poolMinGames: g, poolMinWinRate: wr / 100, poolDays: days, timezone: tz }),
    }).catch(() => undefined);
    setSaving(false);
    onSaved();
  }
  return (
    <form onSubmit={save} className="flex flex-wrap items-end gap-3 text-sm">
      <span className="font-medium text-slate-300">{t("dash.settings")}:</span>
      <label className="flex items-center gap-1">
        {t("dash.poolMinGames")}
        <input className="input w-16" type="number" min={1} max={100} value={g} onChange={(e) => setG(Number(e.target.value))} />
      </label>
      <label className="flex items-center gap-1">
        {t("dash.poolMinWinRate")}
        <input className="input w-16" type="number" min={0} max={100} value={wr} onChange={(e) => setWr(Number(e.target.value))} />
      </label>
      <label className="flex items-center gap-1">
        {t("dash.poolDays")}
        <input className="input w-16" type="number" min={1} max={365} value={days} onChange={(e) => setDays(Number(e.target.value))} />
      </label>
      <label className="flex items-center gap-1">
        {t("dash.timezone")}
        <input className="input w-44" list="tz-options" value={tz} onChange={(e) => setTz(e.target.value)} />
        <datalist id="tz-options">
          {(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [tz]).map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>
      </label>
      <button className="btn-ghost" disabled={saving}>
        {t("dash.save")}
      </button>
    </form>
  );
}
