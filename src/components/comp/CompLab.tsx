"use client";

import { useParams, useSearchParams } from "next/navigation";
import { WhatHappens } from "./WhatHappens";
import { useState } from "react";
import { useI18n } from "@/i18n";
import { ROLES, type Role } from "@/core/types";
import { analyzeComp } from "@/core/comp/analyze";
import { pickComfort, poolForRole, roleCandidates, roleMismatch } from "@/core/comp/comfort";
import { evaluate, generateAlternatives, GOALS, scoreContext, type AltResult, type Goal } from "@/core/comp/alternatives";
import { ARCHETYPES, type Archetype, type Pick } from "@/core/comp/types";
import { api, Champion, ChampionMetaProvider, useChampionName } from "../shared";
import {
  ChampionInput,
  ComfortBadge,
  CompAnalysisView,
  exportPng,
  SaveForm,
  ScoreBreakdownView,
  TeamNav,
  useCompData,
  useMsg,
  useSavedState,
  type CompData,
} from "./common";

export interface CompState {
  picks: Partial<Record<Role, string>>;
  enemy: Partial<Record<Role, string>>;
  enemyArchetype: Archetype | null;
  goal: Goal | null;
  locked: Role[];
  includePlayable: boolean;
  minGames: number;
  minWinRate: number;
}

export function CompLab() {
  const { id } = useParams<{ id: string }>();
  return (
    <ChampionMetaProvider>
      <CompLabInner teamId={id} />
    </ChampionMetaProvider>
  );
}

function CompLabInner({ teamId }: { teamId: string }) {
  const { t } = useI18n();
  const { data, error } = useCompData(teamId);
  const savedId = useSearchParams().get("saved");
  const saved = useSavedState<CompState>(teamId, "comp", savedId);

  if (error) return <p className="text-rose-400">{error}</p>;
  if (!data || saved === undefined) return <p className="text-slate-400">{t("comp.loading")}</p>;
  const initial: CompState = saved ?? {
    picks: Object.fromEntries(
      ROLES.map((r) => [r, roleCandidates(poolForRole(data.pools, r), r, data.attrs, data.thresholds, true, new Set())[0]?.key ?? ""]),
    ),
    enemy: {},
    enemyArchetype: null,
    goal: null,
    locked: [],
    includePlayable: false,
    minGames: data.thresholds.minGames,
    minWinRate: data.thresholds.minWinRate,
  };
  return <CompLabBody key={savedId ?? "new"} data={data} initial={initial} teamId={teamId} />;
}

function CompLabBody({ data, initial, teamId }: { data: CompData; initial: CompState; teamId: string }) {
  const i18n = useI18n();
  const { t } = i18n;
  const msg = useMsg();
  const champName = useChampionName();
  const [s, setS] = useState<CompState>(initial);
  const [result, setResult] = useState<AltResult | null>(null);
  const [explanations, setExplanations] = useState<{ texts: string[] | null; loading: boolean }>({ texts: null, loading: false });
  const set = (patch: Partial<CompState>) => {
    setS((x) => ({ ...x, ...patch }));
    setResult(null);
  };

  const thresholds = { ...data.thresholds, minGames: s.minGames, minWinRate: s.minWinRate };
  const picks: Pick[] = ROLES.filter((r) => s.picks[r]).map((r) => ({ role: r, key: s.picks[r]! }));
  const enemy: Pick[] = ROLES.filter((r) => s.enemy[r]).map((r) => ({ role: r, key: s.enemy[r]! }));
  const ctx = scoreContext({ attrs: data.attrs, enemy: enemy.length >= 3 ? enemy : null, enemyArchetype: s.enemyArchetype, goal: s.goal });
  const current = evaluate(picks, { attrs: data.attrs, pools: data.pools, thresholds }, ctx);
  const enemyAnalysis = enemy.length >= 3 ? analyzeComp(enemy, data.attrs) : null;

  async function suggest() {
    const r = generateAlternatives({
      planned: picks,
      attrs: data.attrs,
      pools: data.pools,
      thresholds,
      includePlayable: s.includePlayable,
      locked: s.locked,
      enemy: enemy.length ? enemy : null,
      enemyArchetype: s.enemyArchetype,
      goal: s.goal,
    });
    setResult(r);
    setExplanations({ texts: null, loading: data.aiExplanations && r.alternatives.length > 0 });
    if (data.aiExplanations && r.original && r.alternatives.length) {
      const items = r.alternatives.map((alt) => ({
        original: r.original!.picks,
        swaps: alt.swaps.map((x) => ({ role: x.role, from: x.from, to: x.to, fromComfort: x.fromLabel, toComfort: x.toLabel })),
        archetypeBefore: r.original!.analysis.primary,
        archetypeAfter: alt.analysis.primary,
        scoreBefore: r.original!.score.total,
        scoreAfter: alt.score.total,
        improvements: alt.improvements.map((m) => msg(m)),
        regressions: alt.regressions.map((m) => msg(m)),
      }));
      const res = await api<{ explanations: string[] | null }>("/api/comp/explain", {
        method: "POST",
        body: JSON.stringify({ items, locale: i18n.locale }),
      }).catch(() => ({ explanations: null }));
      setExplanations({ texts: res.explanations, loading: false });
    }
  }

  const exclude = new Set([...Object.values(s.picks), ...Object.values(s.enemy)].filter(Boolean).map((k) => k!.toLowerCase()));

  function doExport() {
    exportPng(
      {
        title: `${data.team.name} · ${t("comp.title")}`,
        subtitle: current.analysis.primary
          ? `${t("comp.archetype")}: ${t(`comp.archetypeNames.${current.analysis.primary}`)}${current.analysis.secondary ? " + " + t(`comp.archetypeNames.${current.analysis.secondary}`) : ""}`
          : "",
        rows: current.comfort.map((c) => ({
          label: t(`roles.${c.role}`),
          key: c.key,
          note: `${c.playerName ?? ""} · ${t(`comp.comfortLabel.${c.label}`)} (${c.games})`,
        })),
        sections: [
          { title: t("comp.flags"), lines: current.analysis.flags.map((f) => msg(f, "comp.flag")) },
          { title: t("comp.winConditions"), lines: current.analysis.winConditions.map((m) => msg(m)) },
          { title: t("comp.powerSpikes"), lines: current.analysis.powerSpikes.map((m) => msg(m)) },
        ],
      },
      champName,
      `comp-${data.team.name}.png`,
    );
  }

  return (
    <div className="space-y-6">
      <TeamNav teamId={teamId} active="compLab" />
      <div>
        <h1 className="text-2xl font-semibold">
          {t("comp.title")} <span className="text-sm font-normal text-slate-400">{data.team.name}</span>
        </h1>
        <p className="text-sm text-slate-400">{t("comp.intro")}</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <section className="card overflow-x-auto">
          <h2 className="mb-2 font-semibold">{t("comp.planned")}</h2>
          <table className="w-full min-w-[560px]">
            <tbody>
              {ROLES.map((r) => {
                const c = s.picks[r] ? pickComfort(r, s.picks[r]!, data.pools, thresholds) : null;
                const mismatch = roleMismatch(poolForRole(data.pools, r));
                return (
                  <tr key={r} className="border-t border-white/5">
                    <td className="td w-20 text-slate-400">{t(`roles.${r}`)}</td>
                    <td className="td w-36 text-xs">
                      <div className="truncate">{poolForRole(data.pools, r)?.displayName ?? <span className="text-slate-500">{t("comp.noPlayer")}</span>}</div>
                      {mismatch && (
                        <div className="text-[10px] text-amber-300">
                          {t("comp.roleMismatch", { role: t(`roles.${mismatch.role}`), games: mismatch.games, total: mismatch.total })}
                        </div>
                      )}
                    </td>
                    <td className="td">
                      <div className="flex items-center gap-2">
                        {s.picks[r] && <Champion characterKey={s.picks[r]!} size={24} showName={false} />}
                        <ChampionInput
                          id={`p-${r}`}
                          value={s.picks[r] ?? ""}
                          champions={data.champions}
                          exclude={exclude}
                          placeholder={t("comp.championPh")}
                          onChange={(k) => set({ picks: { ...s.picks, [r]: k } })}
                        />
                      </div>
                    </td>
                    <td className="td w-28">{c && <ComfortBadge label={c.label} />}</td>
                    <td className="td w-20">
                      <label className="flex items-center gap-1 text-xs text-slate-400">
                        <input
                          type="checkbox"
                          checked={s.locked.includes(r)}
                          onChange={(e) => set({ locked: e.target.checked ? [...s.locked, r] : s.locked.filter((x) => x !== r) })}
                        />
                        {t("comp.lock")}
                      </label>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section className="card space-y-3 text-sm">
          <h2 className="font-semibold">{t("comp.enemy")}</h2>
          <div className="grid grid-cols-[5rem_1fr] items-center gap-2">
            {ROLES.map((r) => (
              <div key={r} className="contents">
                <span className="text-slate-400">{t(`roles.${r}`)}</span>
                <ChampionInput
                  id={`e-${r}`}
                  value={s.enemy[r] ?? ""}
                  champions={data.champions}
                  exclude={exclude}
                  placeholder={t("comp.championPh")}
                  onChange={(k) => set({ enemy: { ...s.enemy, [r]: k } })}
                />
              </div>
            ))}
          </div>
          {enemyAnalysis?.primary && (
            <p className="text-xs text-slate-400">
              → {t(`comp.archetypeNames.${enemyAnalysis.primary}`)}
            </p>
          )}
          <label className="block">
            <span className="mb-1 block text-slate-400">{t("comp.enemyArchetype")}</span>
            <select
              className="input w-full"
              value={s.enemyArchetype ?? ""}
              onChange={(e) => set({ enemyArchetype: (e.target.value || null) as Archetype | null })}
            >
              <option value="">{t("comp.any")}</option>
              {ARCHETYPES.map((a) => (
                <option key={a} value={a}>
                  {t(`comp.archetypeNames.${a}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-slate-400">{t("comp.goal")}</span>
            <select className="input w-full" value={s.goal ?? ""} onChange={(e) => set({ goal: (e.target.value || null) as Goal | null })}>
              <option value="">{t("comp.any")}</option>
              {GOALS.map((g) => (
                <option key={g} value={g}>
                  {t(`comp.goals.${g}`)}
                </option>
              ))}
            </select>
          </label>
          <div className="space-y-2 border-t border-white/10 pt-3">
            <div className="text-slate-400">{t("comp.thresholds")}</div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1">
                {t("dash.poolMinGames")}
                <input className="input w-16" type="number" min={1} value={s.minGames} onChange={(e) => set({ minGames: Number(e.target.value) || 1 })} />
              </label>
              <label className="flex items-center gap-1">
                {t("dash.poolMinWinRate")}
                <input
                  className="input w-16"
                  type="number"
                  min={0}
                  max={100}
                  value={Math.round(s.minWinRate * 100)}
                  onChange={(e) => set({ minWinRate: Number(e.target.value) / 100 })}
                />
              </label>
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={s.includePlayable} onChange={(e) => set({ includePlayable: e.target.checked })} />
              {t("comp.includePlayable")}
            </label>
          </div>
          <button className="btn w-full justify-center" onClick={suggest}>
            {t("comp.suggest")}
          </button>
        </section>
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold">{t("comp.analysis")}</h2>
          <div className="flex gap-2 print:hidden">
            <button className="btn-ghost" onClick={doExport} disabled={!picks.length}>
              {t("comp.export.png")}
            </button>
            <button className="btn-ghost" onClick={() => window.print()}>
              {t("comp.export.print")}
            </button>
          </div>
        </div>
        {picks.length > 0 && <CompAnalysisView analysis={current.analysis} comfort={current.comfort} thresholds={thresholds} />}
        {picks.length > 0 && <WhatHappens teamId={teamId} picks={picks} archetype={current.analysis.primary} />}
      </section>

      {result && (
        <section className="space-y-3">
          <h2 className="text-xl font-semibold">{t("comp.alternatives")}</h2>
          {result.error && <p className="text-amber-300">{t(`comp.${result.error}`)}</p>}
          {result.notes.length > 0 && (
            <ul className="space-y-1 text-sm text-amber-200">
              {result.notes.map((n, i) => (
                <li key={i}>⚠ {msg(n)}</li>
              ))}
            </ul>
          )}
          {!result.error && result.alternatives.length === 0 && <p className="text-slate-400">{t("comp.noAlternatives")}</p>}
          <div className="grid gap-4 xl:grid-cols-3">
            {result.alternatives.map((alt, i) => {
              const swapsText = alt.swaps.map((x) => `${champName(x.from)} → ${champName(x.to)}`).join(", ");
              const delta = `${alt.scoreDelta >= 0 ? "+" : ""}${alt.scoreDelta}`;
              const aiText = explanations.texts?.[i];
              return (
                <article key={i} className="card space-y-3 text-sm">
                  <div className="flex items-baseline justify-between">
                    <h3 className="font-semibold">{t("comp.alt.title", { n: i + 1 })}</h3>
                    <span className={`text-lg font-semibold ${alt.scoreDelta > 0 ? "text-emerald-400" : alt.scoreDelta < 0 ? "text-rose-400" : ""}`}>
                      {alt.score.total} <span className="text-xs">({delta})</span>
                    </span>
                  </div>
                  <div>
                    <div className="mb-1 text-xs text-slate-400">{t("comp.alt.swaps")}</div>
                    <ul className="space-y-1">
                      {alt.swaps.map((x) => (
                        <li key={x.role} className="flex flex-wrap items-center gap-2">
                          <span className="w-16 text-xs text-slate-400">{t(`roles.${x.role}`)}</span>
                          <Champion characterKey={x.from} size={20} />
                          <span>→</span>
                          <Champion characterKey={x.to} size={20} />
                          <ComfortBadge label={x.toLabel} />
                        </li>
                      ))}
                    </ul>
                  </div>
                  <p>
                    {t("comp.archetype")}:{" "}
                    <b>{alt.analysis.primary ? t(`comp.archetypeNames.${alt.analysis.primary}`) : "–"}</b>
                    {alt.analysis.secondary && ` + ${t(`comp.archetypeNames.${alt.analysis.secondary}`)}`}
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="mb-1 text-xs text-emerald-400">{t("comp.alt.improves")}</div>
                      <ul className="space-y-0.5 text-xs">
                        {alt.improvements.length ? alt.improvements.map((m, j) => <li key={j}>+ {msg(m)}</li>) : <li>–</li>}
                      </ul>
                    </div>
                    <div>
                      <div className="mb-1 text-xs text-rose-400">{t("comp.alt.worse")}</div>
                      <ul className="space-y-0.5 text-xs">
                        {alt.regressions.length ? alt.regressions.map((m, j) => <li key={j}>− {msg(m)}</li>) : <li>–</li>}
                      </ul>
                    </div>
                  </div>
                  <ScoreBreakdownView score={alt.score} original={result.original!.score} />
                  <div className="rounded-lg bg-white/[0.04] p-2 text-xs">
                    <div className="mb-1 text-slate-400">
                      {t("comp.alt.explanation")} · {aiText ? t("comp.alt.aiNote") : t("comp.alt.templated")}
                    </div>
                    {explanations.loading ? (
                      <span className="text-slate-500">…</span>
                    ) : (
                      <p>
                        {aiText ??
                          t("comp.alt.summary", {
                            swaps: swapsText,
                            arch: alt.analysis.primary ? t(`comp.archetypeNames.${alt.analysis.primary}`) : "–",
                            delta,
                          })}
                      </p>
                    )}
                  </div>
                  <button
                    className="btn-ghost w-full justify-center"
                    onClick={() => set({ picks: Object.fromEntries(alt.picks.map((p) => [p.role, p.key])) })}
                  >
                    {t("comp.alt.apply")}
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <SaveForm
        onSave={async (v) => {
          await api(`/api/teams/${teamId}/saved`, { method: "POST", body: JSON.stringify({ kind: "comp", ...v, state: s }) });
        }}
      />
    </div>
  );
}
