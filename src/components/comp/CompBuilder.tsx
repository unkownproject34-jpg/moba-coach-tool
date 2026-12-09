"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";
import { WhatHappens } from "./WhatHappens";
import { useEffect, useState, type ReactNode } from "react";
import { useI18n } from "@/i18n";
import { ROLES } from "@/core/types";
import { ARCHETYPES, type CharacterAttrs } from "@/core/comp/types";
import type { StoredRun } from "@/core/comp/templates";
import { BRIEF_PRESETS, BRIEF_SCOPES, COMFORT_POLICIES, CURVES, TRAITS, briefEnv, validateBrief, type BriefError, type CompBrief } from "@/core/comp/brief";
import { buildComps, type BuildResult, type BuiltComp, type CheckItem, type Infeasibility } from "@/core/comp/builder";
import { briefInput, compLabState, draftState, emptyForm, formFromBrief, formWithPreset, type BriefForm } from "@/core/comp/handoff";
import { api, Champion, ChampionMetaProvider, errorText, useChampionName } from "../shared";
import { ChampionInput, ComfortBadge, TeamNav, useCompData, useMsg } from "./common";

/** Shape of POST /api/teams/[id]/brief/parse. */
type ParseReply =
  | { status: "disabled" | "failed" }
  | { status: "ok"; brief: CompBrief | null; errors: BriefError[]; notes: string[]; ignored: string[] };

interface Template {
  id: string;
  name: string;
  state: unknown;
}

interface Built {
  brief: CompBrief;
  result: BuildResult;
}

const LIMITS = { mustInclude: 5, mustAvoid: 40, bans: 10, enemy: 5 } as const;

export function CompBuilder() {
  const { id } = useParams<{ id: string }>();
  return (
    <ChampionMetaProvider>
      <CompBuilderInner teamId={id} />
    </ChampionMetaProvider>
  );
}

function CompBuilderInner({ teamId }: { teamId: string }) {
  const i18n = useI18n();
  const { t } = i18n;
  const router = useRouter();
  const savedId = useSearchParams().get("saved");
  const { data, error } = useCompData(teamId);
  const [form, setForm] = useState<BriefForm>(emptyForm());
  const [errors, setErrors] = useState<BriefError[]>([]);
  const [built, setBuilt] = useState<Built | null>(null);
  const [text, setText] = useState("");
  const [parse, setParse] = useState<ParseReply | "busy" | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [templateName, setTemplateName] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reloadTemplates = () => api<Template[]>(`/api/teams/${teamId}/saved?kind=brief`).then(setTemplates, () => setTemplates([]));
  useEffect(() => {
    let alive = true;
    api<Template[]>(`/api/teams/${teamId}/saved?kind=brief`).then(
      (rows) => alive && setTemplates(rows),
      () => alive && setTemplates([]),
    );
    return () => {
      alive = false;
    };
  }, [teamId]);

  /** Validates the form, then runs the builder on the team's pools (all client side, instant). */
  const build = (f: BriefForm) => {
    if (!data) return;
    const v = validateBrief(briefInput(f), briefEnv(data.attrs));
    if (!v.ok) {
      setErrors(v.errors);
      setBuilt(null);
      return;
    }
    setErrors([]);
    setBuilt({ brief: v.brief, result: buildComps({ brief: v.brief, pools: data.pools, attrs: data.attrs, thresholds: data.thresholds }) });
  };

  const set = (patch: Partial<BriefForm>) => setForm((f) => ({ ...f, ...patch }));

  const runParse = async () => {
    if (!text.trim()) return;
    setParse("busy");
    try {
      // The UI locale is fixed to Turkish for now (see CLAUDE.md, Languages).
      const out = await api<ParseReply>(`/api/teams/${teamId}/brief/parse`, { method: "POST", body: JSON.stringify({ text, locale: "tr" }) });
      setParse(out);
      if (out.status === "ok" && out.brief) setForm(formFromBrief(out.brief));
    } catch {
      setParse({ status: "failed" });
    }
  };

  const saveTemplate = async () => {
    if (!templateName.trim()) return;
    setBusy(true);
    try {
      await api(`/api/teams/${teamId}/saved`, { method: "POST", body: JSON.stringify({ kind: "brief", name: templateName, state: briefInput(form) }) });
      setTemplateName("");
      setMessage(t("builder.templates.saved"));
      reloadTemplates();
    } catch (e) {
      setMessage(errorText(i18n, e));
    } finally {
      setBusy(false);
    }
  };

  const openIn = async (kind: "comp" | "draft", c: BuiltComp, b: CompBrief) => {
    if (!data) return;
    setBusy(true);
    try {
      const state = kind === "comp" ? compLabState(c.picks, b, data.thresholds) : draftState(c.picks, b);
      const time = new Date().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
      const row = await api<{ id: string }>(`/api/teams/${teamId}/saved`, {
        method: "POST",
        body: JSON.stringify({ kind, name: t("builder.results.autoName", { time }), state }),
      });
      router.push(`/teams/${teamId}/${kind === "comp" ? "comp-lab" : "draft"}?saved=${row.id}`);
    } catch (e) {
      setMessage(errorText(i18n, e));
      setBusy(false);
    }
  };

  if (error) return <p className="text-rose-300">{error}</p>;
  if (!data) return <p className="text-slate-400">{t("comp.loading")}</p>;
  const champions = data.champions;
  const errorLabel = (e: BriefError) => t(`builder.error.${e.code}`, { field: e.field ?? "", value: e.value ?? "" });

  return (
    <div className="space-y-6">
      <TeamNav teamId={teamId} active="builder" />
      <div>
        <h1 className="text-2xl font-semibold">
          {t("builder.title")} <span className="text-sm font-normal text-slate-400">{data.team.name}</span>
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-400">{t("builder.intro")}</p>
      </div>

      {/* Coach text (optional Claude) */}
      <section className="space-y-2 rounded-lg border border-slate-800 p-4">
        <h2 className="font-medium">{t("builder.text.title")}</h2>
        <textarea
          className="w-full rounded border border-slate-700 bg-slate-900 p-2 text-sm"
          rows={3}
          maxLength={1000}
          placeholder={t("builder.text.placeholder")}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn" disabled={!text.trim() || parse === "busy"} onClick={runParse}>
            {parse === "busy" ? t("builder.text.busy") : t("builder.text.run")}
          </button>
          {parse && parse !== "busy" && parse.status === "disabled" && <span className="text-sm text-slate-400">{t("builder.text.disabled")}</span>}
          {parse && parse !== "busy" && parse.status === "failed" && <span className="text-sm text-amber-300">{t("builder.text.failed")}</span>}
          {parse && parse !== "busy" && parse.status === "ok" && (
            <span className="text-sm text-emerald-300">{t("builder.text.applied")}</span>
          )}
        </div>
        {parse && parse !== "busy" && parse.status === "ok" && (
          <div className="space-y-1 text-sm text-slate-400">
            {parse.ignored.length > 0 && <p>{t("builder.text.ignored", { names: parse.ignored.join(", ") })}</p>}
            {parse.notes.length > 0 && (
              <p>
                {t("builder.text.notes")}: {parse.notes.join(" · ")}
              </p>
            )}
            {parse.brief === null && <p className="text-amber-300">{t("builder.text.invalid")}</p>}
            {parse.errors.length > 0 && (
              <ul className="list-disc pl-5 text-amber-300">
                {parse.errors.map((e, i) => (
                  <li key={i}>{errorLabel(e)}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Brief form */}
      <section className="space-y-4 rounded-lg border border-slate-800 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-medium">{t("builder.form.title")}</h2>
          <select
            className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm"
            value=""
            onChange={(e) => setForm((f) => formWithPreset(f, e.target.value))}
            aria-label={t("builder.form.preset")}
          >
            <option value="">{t("builder.form.presetPick")}</option>
            {BRIEF_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {t(p.nameKey)}
              </option>
            ))}
          </select>
          <button className="btn-ghost" onClick={() => { setForm(emptyForm()); setBuilt(null); setErrors([]); }}>
            {t("builder.form.reset")}
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label={t("builder.form.primary")}>
            <Select value={form.primary} onChange={(v) => set({ primary: v })} options={ARCHETYPES.map((a) => [a, t(`comp.archetypeNames.${a}`)])} />
          </Field>
          <Field label={t("builder.form.secondary")}>
            <Select value={form.secondary} onChange={(v) => set({ secondary: v })} options={ARCHETYPES.map((a) => [a, t(`comp.archetypeNames.${a}`)])} />
          </Field>
          <Field label={t("builder.form.curve")}>
            <Select value={form.curve} onChange={(v) => set({ curve: v })} options={CURVES.map((c) => [c, t(`builder.curve.${c}`)])} />
          </Field>
          <Field label={t("builder.form.comfort")}>
            <Select value={form.comfort} onChange={(v) => set({ comfort: v })} options={COMFORT_POLICIES.map((c) => [c, t(`builder.comfort.${c}`)])} />
          </Field>
          <Field label={t("builder.form.scope")}>
            <Select value={form.scope} onChange={(v) => set({ scope: v })} options={BRIEF_SCOPES.map((s) => [s, t(`builder.scope.${s}`)])} />
          </Field>
          <Field label={t("builder.form.enemyArchetype")}>
            <Select value={form.enemyArchetype} onChange={(v) => set({ enemyArchetype: v })} options={ARCHETYPES.map((a) => [a, t(`comp.archetypeNames.${a}`)])} />
          </Field>
        </div>

        {/* Traits */}
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("builder.form.traits")}</p>
          {form.traits.map((tr, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Select
                value={tr.trait}
                onChange={(v) => set({ traits: form.traits.map((x, j) => (j === i ? { ...x, trait: v } : x)) })}
                options={[["", t("builder.form.notSet")], ...TRAITS.map((x) => [x, t(`builder.trait.${x}`)] as [string, string])]}
              />
              <Select
                value={String(tr.weight)}
                onChange={(v) => set({ traits: form.traits.map((x, j) => (j === i ? { ...x, weight: Number(v) } : x)) })}
                options={[["1", t("builder.form.weight.1")], ["2", t("builder.form.weight.2")], ["3", t("builder.form.weight.3")]]}
              />
              <button className="btn-ghost" onClick={() => set({ traits: form.traits.filter((_, j) => j !== i) })}>
                {t("builder.form.remove")}
              </button>
            </div>
          ))}
          {form.traits.length < 9 && (
            <button className="btn-ghost" onClick={() => set({ traits: [...form.traits, { trait: "", weight: 2 }] })}>
              {t("builder.form.addTrait")}
            </button>
          )}
        </div>

        {/* Must include (with optional role) */}
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("builder.form.mustInclude")}</p>
          {form.mustInclude.map((m, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <ChampionInput
                id={`inc-${i}`}
                value={m.champion}
                champions={champions}
                onChange={(key) => set({ mustInclude: form.mustInclude.map((x, j) => (j === i ? { ...x, champion: key } : x)) })}
              />
              <Select
                value={m.role}
                onChange={(v) => set({ mustInclude: form.mustInclude.map((x, j) => (j === i ? { ...x, role: v } : x)) })}
                options={[["", t("builder.form.anyRole")], ...ROLES.map((r) => [r, t(`roles.${r}`)] as [string, string])]}
              />
              <button className="btn-ghost" onClick={() => set({ mustInclude: form.mustInclude.filter((_, j) => j !== i) })}>
                {t("builder.form.remove")}
              </button>
            </div>
          ))}
          {form.mustInclude.length < LIMITS.mustInclude && (
            <button className="btn-ghost" onClick={() => set({ mustInclude: [...form.mustInclude, { champion: "", role: "" }] })}>
              {t("builder.form.addChampion")}
            </button>
          )}
        </div>

        <ChampionList label={t("builder.form.mustAvoid")} values={form.mustAvoid} champions={champions} max={LIMITS.mustAvoid} addLabel={t("builder.form.addChampion")} removeLabel={t("builder.form.remove")} onChange={(v) => set({ mustAvoid: v })} />
        <ChampionList label={t("builder.form.bans")} values={form.bans} champions={champions} max={LIMITS.bans} addLabel={t("builder.form.addChampion")} removeLabel={t("builder.form.remove")} onChange={(v) => set({ bans: v })} />
        <ChampionList label={t("builder.form.enemyChampions")} values={form.enemyChampions} champions={champions} max={LIMITS.enemy} addLabel={t("builder.form.addChampion")} removeLabel={t("builder.form.remove")} onChange={(v) => set({ enemyChampions: v })} />

        <div className="flex flex-wrap items-center gap-3">
          <button className="btn" onClick={() => build(form)}>
            {t("builder.form.build")}
          </button>
        </div>

        {errors.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm text-rose-300">
            {errors.map((e, i) => (
              <li key={i}>{errorLabel(e)}</li>
            ))}
          </ul>
        )}
      </section>

      {/* Templates */}
      <section className="space-y-2 rounded-lg border border-slate-800 p-4">
        <h2 className="font-medium">{t("builder.templates.title")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input
            className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm"
            placeholder={t("builder.templates.namePlaceholder")}
            value={templateName}
            maxLength={120}
            onChange={(e) => setTemplateName(e.target.value)}
          />
          <button className="btn" disabled={busy || !templateName.trim()} onClick={saveTemplate}>
            {t("builder.templates.save")}
          </button>
        </div>
        {templates.length === 0 ? (
          <p className="text-sm text-slate-500">{t("builder.templates.empty")}</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {templates.map((r) => (
              <li key={r.id} className={`flex items-center gap-3 ${r.id === savedId ? "font-medium text-sky-200" : ""}`}>
                <div className="flex flex-1 flex-col">
                  <span>{r.name}</span>
                  <TemplateStatus run={(r.state as { lastRun?: StoredRun }).lastRun} />
                </div>
                <button
                  className="btn-ghost"
                  onClick={() => {
                    const f = formFromBrief(r.state as CompBrief);
                    setForm(f);
                    build(f);
                  }}
                >
                  {t("builder.templates.load")}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {message && <p className="text-sm text-slate-300">{message}</p>}

      {/* Results */}
      {built && <Results teamId={teamId} built={built} busy={busy} onOpen={openIn} />}
    </div>
  );
}

function Results({ teamId, built, busy, onOpen }: {
  teamId: string; built: Built; busy: boolean; onOpen: (kind: "comp" | "draft", c: BuiltComp, b: CompBrief) => void }) {
  const { t } = useI18n();
  const { result, brief } = built;
  if (result.comps.length === 0) {
    return (
      <section className="space-y-4">
        <h2 className="font-medium">{t("builder.results.none")}</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-amber-300">
          {result.reasons.map((r, i) => (
            <li key={i}>{t(`builder.reason.${r.code}`, reasonVars(r))}</li>
          ))}
        </ul>
        {result.closest.length > 0 && (
          <>
            <h3 className="text-sm font-medium text-slate-300">{t("builder.results.closest")}</h3>
            <div className="grid gap-4 md:grid-cols-3">
              {result.closest.map((c, i) => (
                <div key={i} className="space-y-2">
                  <ResultCard comp={c} index={i} brief={brief} busy={busy} onOpen={onOpen} />
                  <WhatHappens teamId={teamId} picks={c.picks} archetype={brief.archetypes.primary} lazy />
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    );
  }
  return (
    <section className="space-y-3">
      <h2 className="font-medium">{t("builder.results.count", { n: result.ranked.length, shown: result.comps.length })}</h2>
      <div className="grid gap-4 md:grid-cols-3">
        {result.comps.map((c, i) => (
          <div key={i} className="space-y-2">
                  <ResultCard comp={c} index={i} brief={brief} busy={busy} onOpen={onOpen} />
                  <WhatHappens teamId={teamId} picks={c.picks} archetype={brief.archetypes.primary} lazy />
                </div>
        ))}
      </div>
    </section>
  );
}

function reasonVars(r: Infeasibility): Record<string, string> {
  if (r.code === "NO_PLAYER" || r.code === "NO_CANDIDATES") return { role: r.role };
  if (r.code === "MUST_INCLUDE_UNAVAILABLE") return { name: r.key, role: r.role ?? "" };
  return {};
}

function ResultCard({
  comp,
  index,
  brief,
  busy,
  onOpen,
}: {
  comp: BuiltComp;
  index: number;
  brief: CompBrief;
  busy: boolean;
  onOpen: (kind: "comp" | "draft", c: BuiltComp, b: CompBrief) => void;
}) {
  const { t } = useI18n();
  const name = useChampionName();
  const msg = useMsg();
  const primary = comp.analysis.primary;
  const itemText = (c: CheckItem): string => {
    switch (c.kind) {
      case "archetype":
        return t("builder.check.archetype", { name: t(`comp.archetypeNames.${c.ref}`) });
      case "secondary":
        return t("builder.check.secondary", { name: t(`comp.archetypeNames.${c.ref}`) });
      case "curve":
        return t("builder.check.curve", { name: t(`builder.curve.${c.ref}`) });
      case "trait":
        return t("builder.check.trait", { name: t(`builder.trait.${c.ref}`) });
      case "include":
        return t("builder.check.include", { name: name(c.ref) });
      case "enemy":
        return t("builder.check.enemy", { name: t(`comp.archetypeNames.${c.ref}`) });
    }
  };
  const symbol = { met: "✓", partly: "~", missed: "✗" } as const;
  const tone = { met: "text-emerald-300", partly: "text-amber-300", missed: "text-rose-300" } as const;
  const met = comp.checklist.filter((c) => c.status === "met");
  const gaps = comp.checklist.filter((c) => c.status !== "met");
  const flags = comp.analysis.flags;

  return (
    <article className="flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900/40 p-4">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="font-medium">
          #{index + 1} · {primary ? t(`comp.archetypeNames.${primary}`) : t("builder.results.noArchetype")}
        </h3>
        <span className="text-sm text-slate-300">
          {t("builder.results.score")} <strong>{comp.total}</strong>
        </span>
      </header>

      <ul className="space-y-1 text-sm">
        {comp.picks.map((p) => (
          <li key={p.role} className="flex flex-wrap items-center gap-2">
            <span className="w-16 text-slate-400">{t(`roles.${p.role}` as const)}</span>
            <Champion characterKey={p.key} size={20} />
            <span className="text-slate-400">{p.playerName ?? "–"}</span>
            <ComfortBadge label={p.label} />
          </li>
        ))}
      </ul>

      <ul className="space-y-1 text-sm">
        {comp.checklist.map((c, i) => (
          <li key={i} className={`flex gap-2 ${tone[c.status]}`}>
            <span className="w-4 text-center font-semibold">{symbol[c.status]}</span>
            <span>{itemText(c)}</span>
          </li>
        ))}
      </ul>

      {(met.length > 0 || gaps.length > 0 || flags.length > 0) && (
        <div className="grid gap-2 text-xs sm:grid-cols-2">
          <div>
            <p className="mb-1 font-medium text-emerald-300">{t("builder.results.pros")}</p>
            <ul className="list-disc pl-4 text-slate-300">{met.map((c, i) => <li key={i}>{itemText(c)}</li>)}</ul>
          </div>
          <div>
            <p className="mb-1 font-medium text-rose-300">{t("builder.results.cons")}</p>
            <ul className="list-disc pl-4 text-slate-300">
              {gaps.map((c, i) => <li key={`g${i}`}>{itemText(c)}</li>)}
              {flags.map((f, i) => <li key={`f${i}`}>{msg(f)}</li>)}
            </ul>
          </div>
        </div>
      )}

      <dl className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1 text-xs text-slate-400">
        {comp.parts.map((p) => (
          <ScoreRow key={p.key} label={t(`builder.part.${p.key}`)} value={p.value} weight={p.weight} />
        ))}
      </dl>

      <div className="mt-auto flex flex-wrap gap-2 pt-2">
        <button className="btn-ghost" disabled={busy} onClick={() => onOpen("comp", comp, brief)}>
          {t("builder.results.openComp")}
        </button>
        <button className="btn-ghost" disabled={busy} onClick={() => onOpen("draft", comp, brief)}>
          {t("builder.results.openDraft")}
        </button>
      </div>
    </article>
  );
}

function ScoreRow({ label, value, weight }: { label: string; value: number; weight: number }) {
  return (
    <>
      <dt>{label}</dt>
      <dd className="h-1.5 w-full overflow-hidden rounded bg-slate-800">
        <span className="block h-full bg-sky-500" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </dd>
      <dd className="tabular-nums">
        {value} · {Math.round(weight * 100)}%
      </dd>
    </>
  );
}

/** Last check of a template: valid or not, when, and the gap hints. */
function TemplateStatus({ run }: { run?: StoredRun }) {
  const { t } = useI18n();
  const name = useChampionName();
  if (!run) return <span className="text-xs text-slate-500">{t("builder.templates.notChecked")}</span>;
  const when = new Date(run.at).toLocaleString("tr-TR", { dateStyle: "short", timeStyle: "short" });
  return (
    <div className="text-xs">
      <span className={run.valid ? "text-emerald-300" : "text-rose-300"}>
        {run.valid ? t("builder.templates.valid", { n: run.count }) : t("builder.templates.stuck")}
      </span>
      <span className="text-slate-500"> · {t("builder.templates.lastRun", { date: when })}</span>
      {run.hints.map((h, i) => (
        <p key={i} className="text-slate-300">
          {t(h.kind === "unlock" ? "builder.templates.hintUnlock" : "builder.templates.hintImprove", {
            champion: name(h.key),
            role: t(`roles.${h.role}`),
            total: h.total ?? "",
          })}
        </p>
      ))}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-slate-400">{label}</span>
      {children}
    </label>
  );
}

function Select({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: readonly (readonly [string, string])[] }) {
  return (
    <select className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, label]) => (
        <option key={v} value={v}>
          {label}
        </option>
      ))}
    </select>
  );
}

function ChampionList({
  label,
  values,
  champions,
  max,
  addLabel,
  removeLabel,
  onChange,
}: {
  label: string;
  values: string[];
  champions: CharacterAttrs[];
  max: number;
  addLabel: string;
  removeLabel: string;
  onChange: (v: string[]) => void;
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      {values.map((v, i) => (
        <div key={i} className="flex items-center gap-2">
          <ChampionInput id={`${label}-${i}`} value={v} champions={champions} onChange={(key) => onChange(values.map((x, j) => (j === i ? key : x)))} />
          <button className="btn-ghost" onClick={() => onChange(values.filter((_, j) => j !== i))}>
            {removeLabel}
          </button>
        </div>
      ))}
      {values.length < max && (
        <button className="btn-ghost" onClick={() => onChange([...values, ""])}>
          {addLabel}
        </button>
      )}
    </div>
  );
}

