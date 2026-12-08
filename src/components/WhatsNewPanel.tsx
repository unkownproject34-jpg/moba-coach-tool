"use client";
// "What's new since last visit" — the first thing the dashboard shows.

import { useI18n } from "@/i18n";
import type { Dashboard } from "@/server/dashboard";
import { Champion } from "./shared";

type Entry = Dashboard["whatsNew"]["players"][number];

export function WhatsNewPanel({
  data,
  onMarkSeen,
  onSelectPlayer,
}: {
  data: Dashboard["whatsNew"];
  onMarkSeen: () => void;
  onSelectPlayer: (playerId: string) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const any = data.players.some((p) => p.news.hasNews || p.news.newChampions.length > 0);

  return (
    <section className="card space-y-3 border border-sky-500/30">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-semibold">{t("news.title")}</h2>
          <p className="text-xs text-slate-500">{t("news.since", { when: i18n.dateTime(data.since) })}</p>
        </div>
        {any && (
          <button className="btn-ghost text-sm" onClick={onMarkSeen}>
            {t("news.markSeen")}
          </button>
        )}
      </div>
      {!any ? (
        <p className="text-sm text-slate-400">{t("news.nothing")}</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.players.map((p) => (
            <PlayerNews key={p.playerId} entry={p} onSelect={() => onSelectPlayer(p.playerId)} />
          ))}
        </div>
      )}
    </section>
  );
}

function PlayerNews({ entry, onSelect }: { entry: Entry; onSelect: () => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const n = entry.news;
  const metrics = (ms: string[]) => ms.map((m) => t(`metrics.${m}`)).join(", ");
  const goalName = (id: string) => {
    const g = entry.goals.find((x) => x.id === id);
    return g ? t(`goals.metricNames.${g.metric}`) + (g.characterKey ? ` (${g.characterKey})` : "") : "";
  };
  const fmt = (v: number | null) => (v === null ? "–" : Number.isInteger(v) ? String(v) : i18n.num(v, 1));

  return (
    <button
      type="button"
      onClick={onSelect}
      className="space-y-2 rounded-lg bg-white/[0.04] p-3 text-left text-sm hover:bg-white/[0.07]"
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{entry.displayName}</span>
        {n.newGames.count > 0 ? (
          <span className="text-xs text-slate-300">
            {t("news.newGames", { n: n.newGames.count })} · {t("news.record", { w: n.newGames.wins, l: n.newGames.losses })} ·{" "}
            {t("news.kda", { v: i18n.num(n.newGames.kda, 2) })}
          </span>
        ) : (
          <span className="text-xs text-slate-500">{t("news.quiet")}</span>
        )}
      </div>

      {n.newGames.games.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {n.newGames.games.slice(0, 10).map((g) => (
            <span
              key={g.matchId}
              className={`rounded px-1 py-0.5 ${g.win ? "bg-emerald-500/15" : "bg-rose-500/15"}`}
              title={`${g.kills}/${g.deaths}/${g.assists} · ${i18n.dateTime(g.startedAt)}`}
            >
              <Champion characterKey={g.characterKey} size={20} showName={false} />
            </span>
          ))}
        </div>
      )}

      {n.form.newDrops.length > 0 && (
        <p className="rounded bg-rose-500/15 px-2 py-1 text-rose-300">▼ {t("news.formDrop", { metrics: metrics(n.form.newDrops) })}</p>
      )}
      {n.form.recovered.length > 0 && (
        <p className="rounded bg-emerald-500/15 px-2 py-1 text-emerald-300">▲ {t("news.formRecovered", { metrics: metrics(n.form.recovered) })}</p>
      )}
      {n.earlySpike && (
        <p className="rounded bg-amber-500/15 px-2 py-1 text-amber-300">
          ⚠ {t("news.earlySpike", { now: i18n.num(n.earlySpike.newAvg, 1), base: i18n.num(n.earlySpike.baselineAvg, 1) })}
        </p>
      )}

      {n.newChampions.length > 0 && (
        <div>
          <div className="text-xs text-slate-400">{t("news.newChampions")}</div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
            {n.newChampions.map((c) => (
              <span key={c.characterKey} className="inline-flex items-center gap-1">
                <Champion characterKey={c.characterKey} size={18} />
                <span className="text-xs text-slate-400">{t("news.championGames", { n: c.games })}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {n.goals.map((g) => (
        <p key={g.goalId} className={g.newlyAchieved ? "text-emerald-300" : "text-slate-300"}>
          {g.newlyAchieved ? "✓ " : "◎ "}
          {t("news.goal", {
            metric: goalName(g.goalId),
            before: fmt(g.before.value),
            after: fmt(g.after.value),
            target: fmt(entry.goals.find((x) => x.id === g.goalId)?.target ?? null),
          })}
          {g.newlyAchieved && <span className="ml-1 text-xs">({t("news.goalAchieved")})</span>}
        </p>
      ))}
    </button>
  );
}
