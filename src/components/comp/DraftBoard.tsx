"use client";

import { useParams, useSearchParams } from "next/navigation";
import { WhatHappens } from "./WhatHappens";
import { useState } from "react";
import { useI18n } from "@/i18n";
import { ROLES, type Role } from "@/core/types";
import { analyzeComp } from "@/core/comp/analyze";
import { DRAFT_ORDER, draftView, nextPickOptions, type DraftState, type Side } from "@/core/comp/draft";
import { pickComfort } from "@/core/comp/comfort";
import { GOALS, type Goal } from "@/core/comp/alternatives";
import { api, Champion, ChampionMetaProvider, useChampionName } from "../shared";
import { ChampionInput, ComfortBadge, CompAnalysisView, exportPng, SaveForm, TeamNav, useCompData, useMsg, useSavedState, type CompData } from "./common";

interface SavedDraft extends DraftState {
  includePlayable?: boolean;
  goal?: Goal | null;
}

export function DraftBoard() {
  const { id } = useParams<{ id: string }>();
  return (
    <ChampionMetaProvider>
      <DraftInner teamId={id} />
    </ChampionMetaProvider>
  );
}

function DraftInner({ teamId }: { teamId: string }) {
  const { t } = useI18n();
  const { data, error } = useCompData(teamId);
  const savedId = useSearchParams().get("saved");
  const saved = useSavedState<SavedDraft>(teamId, "draft", savedId);

  if (error) return <p className="text-rose-400">{error}</p>;
  if (!data || saved === undefined) return <p className="text-slate-400">{t("comp.loading")}</p>;
  const initial: SavedDraft = saved ?? { ourSide: "blue", actions: [] };
  return <DraftBody key={savedId ?? "new"} data={data} initial={initial} teamId={teamId} />;
}

function DraftBody({ data, initial, teamId }: { data: CompData; initial: SavedDraft; teamId: string }) {
  const { t } = useI18n();
  const msg = useMsg();
  const champName = useChampionName();
  const [state, setState] = useState<DraftState>({ ourSide: initial.ourSide, actions: initial.actions });
  const [includePlayable, setIncludePlayable] = useState(initial.includePlayable ?? false);
  const [goal, setGoal] = useState<Goal | null>(initial.goal ?? null);
  const [entry, setEntry] = useState("");
  const view = draftView(state);
  const [entryRole, setEntryRole] = useState<Role | "">("");

  const ourTurn = view.next && view.next.side === state.ourSide;
  const ourPick = ourTurn && view.next?.type === "pick";
  const options = ourPick
    ? nextPickOptions(state, { attrs: data.attrs, pools: data.pools, thresholds: data.thresholds, includePlayable, goal, perRole: 3 })
    : [];
  const ourAnalysis = view.ours.length ? analyzeComp(view.ours, data.attrs) : null;
  const theirAnalysis = view.theirKeys.length
    ? analyzeComp(
        view.theirKeys.map((key) => ({ role: "MID" as Role, key })),
        data.attrs,
      )
    : null;
  const comfort = view.ours.map((p) => pickComfort(p.role, p.key, data.pools, data.thresholds));

  function act(key: string | null, role?: Role | null) {
    setState((s) => ({ ...s, actions: [...s.actions, { key, role: role ?? null }] }));
    setEntry("");
    setEntryRole("");
  }
  const roleNeeded = ourPick && !entryRole;
  const sideLabel = (s: Side) => t(`draft.${s}`);

  function doExport() {
    exportPng(
      {
        title: `${data.team.name} · ${t("draft.title")}`,
        subtitle: `${t("draft.ourSide")}: ${sideLabel(state.ourSide)}${ourAnalysis?.primary ? ` · ${t(`comp.archetypeNames.${ourAnalysis.primary}`)}` : ""}`,
        rows: ROLES.map((r) => {
          const p = view.ours.find((x) => x.role === r);
          const c = comfort.find((x) => x.role === r);
          return { label: t(`roles.${r}`), key: p?.key ?? null, note: c ? `${c.playerName ?? ""} · ${t(`comp.comfortLabel.${c.label}`)}` : "" };
        }),
        bans: view.bans.map((b) => b.key).filter(Boolean) as string[],
        bansLabel: t("draft.bans"),
        sections: [
          { title: t("draft.their"), lines: view.theirKeys.length ? [view.theirKeys.map(champName).join(", ")] : [] },
          { title: t("comp.flags"), lines: ourAnalysis?.flags.map((f) => msg(f, "comp.flag")) ?? [] },
          { title: t("comp.winConditions"), lines: ourAnalysis?.winConditions.map((m) => msg(m)) ?? [] },
        ],
      },
      champName,
      `draft-${data.team.name}.png`,
    );
  }

  return (
    <div className="space-y-6">
      <TeamNav teamId={teamId} active="draft" />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">
            {t("draft.title")} <span className="text-sm font-normal text-slate-400">{data.team.name}</span>
          </h1>
          <p className="text-sm text-slate-400">{t("draft.optionsHint")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm print:hidden">
          <label className="flex items-center gap-1">
            {t("draft.ourSide")}
            <select
              className="input"
              value={state.ourSide}
              disabled={state.actions.length > 0}
              onChange={(e) => setState({ ourSide: e.target.value as Side, actions: [] })}
            >
              <option value="blue">{t("draft.blue")}</option>
              <option value="red">{t("draft.red")}</option>
            </select>
          </label>
          <button className="btn-ghost" disabled={!state.actions.length} onClick={() => setState((s) => ({ ...s, actions: s.actions.slice(0, -1) }))}>
            {t("draft.undo")}
          </button>
          <button className="btn-ghost" disabled={!state.actions.length} onClick={() => setState((s) => ({ ...s, actions: [] }))}>
            {t("draft.reset")}
          </button>
          <button className="btn-ghost" onClick={doExport}>
            {t("comp.export.png")}
          </button>
          <button className="btn-ghost" onClick={() => window.print()}>
            {t("comp.export.print")}
          </button>
        </div>
      </div>

      {/* Draft timeline */}
      <section className="card overflow-x-auto">
        <ol className="flex min-w-max gap-1">
          {DRAFT_ORDER.map((step, i) => {
            const a = state.actions[i];
            const current = i === view.nextIndex;
            const mine = step.side === state.ourSide;
            return (
              <li
                key={i}
                className={`flex w-14 flex-col items-center gap-1 rounded-md border p-1 text-[10px] ${
                  step.side === "blue" ? "border-sky-500/40" : "border-rose-500/40"
                } ${current ? "ring-2 ring-amber-300" : ""} ${step.type === "ban" ? "opacity-80" : ""}`}
                title={`${sideLabel(step.side)} ${t(`draft.${step.type}`)}`}
              >
                <span className={step.side === "blue" ? "text-sky-300" : "text-rose-300"}>
                  {i + 1}. {t(`draft.${step.type}`)}
                  {mine ? " ★" : ""}
                </span>
                <div className={`h-9 w-9 overflow-hidden rounded ${step.type === "ban" ? "grayscale" : ""}`}>
                  {a?.key ? <Champion characterKey={a.key} size={36} showName={false} /> : <div className="h-9 w-9 bg-white/5" />}
                </div>
                {a?.role && <span className="text-slate-400">{t(`roles.${a.role}`)}</span>}
              </li>
            );
          })}
        </ol>
      </section>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        {/* Entry */}
        <section className="card space-y-3 text-sm print:hidden">
          {view.done ? (
            <p className="font-semibold text-emerald-300">{t("draft.done")}</p>
          ) : (
            <>
              <p className="font-semibold">
                {t("draft.next", { side: sideLabel(view.next!.side), type: t(`draft.${view.next!.type}`) })}
              </p>
              {!ourTurn && view.next!.type === "pick" && <p className="text-slate-400">{t("draft.enemyTurn")}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <ChampionInput
                  id="draft-entry"
                  value={entry}
                  champions={data.champions}
                  exclude={view.unavailable}
                  placeholder={t("draft.search")}
                  onChange={setEntry}
                />
                {view.next!.type === "pick" && (
                  <select className="input" value={entryRole} onChange={(e) => setEntryRole(e.target.value as Role | "")}>
                    <option value="">{ourPick ? t("draft.role") : t("draft.enemyRole")}</option>
                    {(ourPick ? view.openRoles : ROLES).map((r) => (
                      <option key={r} value={r}>
                        {t(`roles.${r}`)}
                      </option>
                    ))}
                  </select>
                )}
                <button className="btn" disabled={!entry || !!roleNeeded} onClick={() => act(entry, entryRole || null)}>
                  {t("draft.confirm")}
                </button>
                {view.next!.type === "ban" && (
                  <button className="btn-ghost" onClick={() => act(null)}>
                    {t("draft.skipBan")}
                  </button>
                )}
              </div>
              <label className="flex items-center gap-2 text-slate-400">
                <input type="checkbox" checked={includePlayable} onChange={(e) => setIncludePlayable(e.target.checked)} />
                {t("comp.includePlayable")}
              </label>
              <label className="flex items-center gap-2 text-slate-400">
                {t("comp.goal")}
                <select className="input" value={goal ?? ""} onChange={(e) => setGoal((e.target.value || null) as Goal | null)}>
                  <option value="">{t("comp.any")}</option>
                  {GOALS.map((g) => (
                    <option key={g} value={g}>
                      {t(`comp.goals.${g}`)}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {ourPick && (
            <div className="space-y-2 border-t border-white/10 pt-3">
              <h3 className="font-semibold">{t("draft.options")}</h3>
              <p className="text-xs text-slate-500">{goal ? t("draft.weightsGoal") : t("draft.weights")}</p>
              {options.length === 0 && <p className="text-slate-400">{t("comp.noAlternatives")}</p>}
              <ul className="space-y-1">
                {options.map((o) => (
                  <li key={`${o.role}-${o.key}`} className="flex flex-wrap items-center gap-2 rounded-md bg-white/[0.03] px-2 py-1">
                    <span className="w-14 text-xs text-slate-400">{t(`roles.${o.role}`)}</span>
                    <Champion characterKey={o.key} size={22} />
                    <ComfortBadge label={o.label} />
                    <span className="ml-auto font-semibold">{o.score}</span>
                    <button className="btn-ghost px-2 py-0.5 text-xs" onClick={() => act(o.key, o.role)}>
                      {t("draft.choose")}
                    </button>
                    <span className="w-full pl-16 text-xs text-slate-400">
                      {t("draft.comfort")} {o.parts.comfort} · {t("draft.fit")} {o.parts.fit} · {t("draft.balance")} {o.parts.balance}
                      {o.parts.goal !== undefined && ` · ${t("draft.goalPart")} ${o.parts.goal}`}
                      {o.archetypeAfter && ` → ${t(`comp.archetypeNames.${o.archetypeAfter}`)}`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Live analysis */}
        <section className="space-y-3">
          <div className="card text-sm">
            <h3 className="mb-1 font-semibold">{t("draft.bans")}</h3>
            <div className="flex flex-wrap gap-1">
              {view.bans.map((b, i) =>
                b.key ? (
                  <span key={i} className={`rounded border px-1 grayscale ${b.side === "blue" ? "border-sky-500/40" : "border-rose-500/40"}`}>
                    <Champion characterKey={b.key} size={20} />
                  </span>
                ) : null,
              )}
            </div>
          </div>
          {theirAnalysis?.primary && (
            <div className="card text-sm">
              <h3 className="mb-1 font-semibold">{t("draft.their")}</h3>
              <div className="flex flex-wrap gap-2">
                {view.theirKeys.map((k) => (
                  <Champion key={k} characterKey={k} size={22} />
                ))}
              </div>
              <p className="mt-1 text-slate-400">
                {t("comp.archetype")}: {t(`comp.archetypeNames.${theirAnalysis.primary}`)}
              </p>
            </div>
          )}
          <h3 className="font-semibold">{t("draft.our")}</h3>
          {ourAnalysis ? (
            <CompAnalysisView analysis={ourAnalysis} comfort={comfort} thresholds={data.thresholds} />
          ) : (
            <p className="text-slate-400">–</p>
          )}
          {view.ours.length > 0 && <WhatHappens teamId={teamId} picks={view.ours} archetype={ourAnalysis?.primary ?? null} lazy />}
        </section>
      </div>

      <SaveForm
        onSave={async (v) => {
          await api(`/api/teams/${teamId}/saved`, {
            method: "POST",
            body: JSON.stringify({ kind: "draft", ...v, state: { ...state, includePlayable, goal } }),
          });
        }}
      />
    </div>
  );
}
