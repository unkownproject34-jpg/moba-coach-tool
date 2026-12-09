"use client";
// Team playbook (Phase 2.6 Part 4): saved comps with a game plan, player notes, the scrim log and the what-happens
// report. Suggestions are pre-filled from our data but written only when the coach saves.

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useI18n } from "@/i18n";
import { api, errorText, useChampionName } from "@/components/shared";
import { ShareButton } from "@/components/ShareButton";
import { useCompData, TeamNav, type CompData } from "./common";
import { WhatHappens } from "./WhatHappens";
import { analyzeComp } from "@/core/comp/analyze";
import { normalizePlaybook, picksFromRecord, prefill, PLAYBOOK_TEXT_FIELDS, emptyPlaybook, type Playbook, type PlaybookTextField } from "@/core/playbook/playbook";
import type { Pick } from "@/core/comp/types";
import type { Role } from "@/core/types";
import type { RateStat } from "@/core/aggregate/stats";

interface SavedComp {
  id: string;
  name: string;
  // Stored as a role-keyed record, the same shape Comp Lab writes.
  state: { picks?: Partial<Record<Role, string>>; playbook?: unknown };
}
interface Scrim {
  id: string;
  playedAt: string;
  opponent: string;
  won: boolean;
  notes: string | null;
}
interface ScrimReply {
  scrims: Scrim[];
  record: { n: number; wins: number; rate: number | null; hidden: boolean };
}
interface HappensReply {
  firstObjectives: { key: string; wins: { stat: RateStat } }[];
  objectiveOrder: { sequence: string; stat: RateStat }[];
}

export function Playbook() {
  const { id } = useParams<{ id: string }>();
  return <PlaybookInner teamId={id} />;
}

function PlaybookInner({ teamId }: { teamId: string }) {
  const { data, error } = useCompData(teamId);
  if (error) return <p className="text-rose-300">{error}</p>;
  if (!data) return <p className="text-slate-400">…</p>;
  return <PlaybookBody teamId={teamId} data={data} />;
}

function PlaybookBody({ teamId, data }: { teamId: string; data: CompData }) {
  const i18n = useI18n();
  const { t } = i18n;
  const champName = useChampionName();
  const [comps, setComps] = useState<SavedComp[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api<SavedComp[]>(`/api/teams/${teamId}/saved?kind=comp`)
      .then((rows) => alive && setComps(rows))
      .catch((e) => alive && setError(errorText(i18n, e)));
    return () => {
      alive = false;
    };
    // The list is loaded once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId]);

  const current = comps?.find((c) => c.id === selected) ?? null;
  const players = useMemo(() => {
    const seen = new Map<string, string>();
    for (const p of data.pools) if (!seen.has(p.playerId)) seen.set(p.playerId, p.displayName);
    return [...seen.entries()].map(([playerId, name]) => ({ playerId, name }));
  }, [data.pools]);

  return (
    <div className="space-y-4">
      <TeamNav teamId={teamId} active="playbook" />
      <header>
        <h1 className="text-xl font-semibold">{t("playbook.title")}</h1>
        <p className="text-sm text-slate-400">{t("playbook.intro")}</p>
      </header>
      {error && <p className="text-rose-300">{error}</p>}
      {comps && comps.length === 0 && <p className="text-slate-400">{t("playbook.none")}</p>}
      <div className="grid gap-4 md:grid-cols-[220px_1fr]">
        <ul className="space-y-1">
          {(comps ?? []).map((c) => (
            <li key={c.id}>
              <button className={c.id === selected ? "btn w-full text-left" : "btn-ghost w-full text-left"} onClick={() => setSelected(c.id)}>
                {c.name}
              </button>
            </li>
          ))}
        </ul>
        {current ? (
          <CompPlaybook
            key={current.id}
            teamId={teamId}
            comp={current}
            data={data}
            players={players}
            champName={champName}
            onSaved={(pb) => setComps((rows) => rows?.map((r) => (r.id === current.id ? { ...r, state: { ...r.state, playbook: pb } } : r)) ?? rows)}
          />
        ) : (
          <p className="text-sm text-slate-400">{t("playbook.selectComp")}</p>
        )}
      </div>
    </div>
  );
}

function CompPlaybook({
  teamId,
  comp,
  data,
  players,
  champName,
  onSaved,
}: {
  teamId: string;
  comp: SavedComp;
  data: CompData;
  players: { playerId: string; name: string }[];
  champName: (key: string) => string;
  onSaved: (pb: Playbook) => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const initial = normalizePlaybook(comp.state.playbook ?? emptyPlaybook());
  const [pb, setPb] = useState<Playbook>(initial);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stored = comp.state.picks;
  const picks = useMemo<Pick[]>(() => picksFromRecord(stored), [stored]);
  const analysis = useMemo(() => (picks.length ? analyzeComp(picks, data.attrs) : null), [picks, data.attrs]);

  const set = (patch: Partial<Playbook>) => {
    setPb((x) => ({ ...x, ...patch }));
    setDirty(true);
    setMsg(null);
  };

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/teams/${teamId}/saved/${comp.id}`, { method: "PATCH", body: JSON.stringify({ playbook: pb }) });
      setDirty(false);
      setMsg(t("playbook.saved"));
      onSaved(pb);
    } catch (e) {
      setError(errorText(i18n, e));
    } finally {
      setBusy(false);
    }
  }

  async function suggest() {
    if (!analysis) return;
    setError(null);
    try {
      const roles: Record<string, string> = {};
      for (const p of picks) roles[p.role] = p.key;
      const rep = await api<HappensReply>(`/api/teams/${teamId}/happens`, {
        method: "POST",
        body: JSON.stringify({ roles, archetype: analysis.primary }),
      });
      const suggestions = prefill({
        curve: analysis.curve,
        firstObjectives: rep.firstObjectives.map((f) => ({ key: f.key, wins: f.wins.stat })),
        topOrder: rep.objectiveOrder,
      });
      if (!suggestions.length) {
        setMsg(t("playbook.noSuggestions"));
        return;
      }
      const next: Partial<Playbook> = {};
      for (const s of suggestions) {
        const text = t(s.key, s.vars);
        const field: PlaybookTextField = s.field;
        const cur = (next[field] ?? pb[field]) as string;
        next[field] = cur ? `${cur}\n${text}` : text;
      }
      set(next);
      setMsg(t("playbook.suggested"));
    } catch (e) {
      setError(errorText(i18n, e));
    }
  }

  return (
    <div className="space-y-4">
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">{comp.name}</h2>
          <Link className="btn-ghost" href={`/teams/${teamId}/comp-lab?saved=${comp.id}`}>
            {t("playbook.openCompLab")}
          </Link>
          {pb.fromTemplateId && (
            <Link className="btn-ghost" href={`/teams/${teamId}/builder?saved=${pb.fromTemplateId}`}>
              {t("playbook.fromTemplate")}
            </Link>
          )}
          <ShareButton teamId={teamId} kind="SAVED_COMP" targetId={comp.id} />
        </div>
        <p className="text-sm text-slate-300">
          {picks.map((p) => `${p.role}: ${champName(p.key)}`).join(" · ") || "–"}
        </p>
      </section>

      <WhatHappens teamId={teamId} picks={picks} archetype={analysis?.primary ?? null} lazy />

      <section className="card space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">{t("playbook.plan")}</h3>
          <button className="btn-ghost" onClick={suggest} disabled={!analysis}>
            {t("playbook.suggest")}
          </button>
          <span className="text-xs text-slate-400">{t("playbook.suggestNote")}</span>
        </div>
        {PLAYBOOK_TEXT_FIELDS.map((f) => (
          <label key={f} className="block text-sm">
            <span className="text-slate-300">{t(`playbook.fields.${f}`)}</span>
            <textarea className="input mt-1 w-full" rows={2} maxLength={1000} value={pb[f]} onChange={(e) => set({ [f]: e.target.value })} />
          </label>
        ))}
        <div className="flex items-center gap-3">
          <button className="btn" onClick={save} disabled={busy || !dirty}>
            {t("playbook.save")}
          </button>
          {msg && <span className="text-sm text-emerald-300">{msg}</span>}
          {error && <span className="text-sm text-rose-300">{error}</span>}
        </div>
      </section>

      <section className="card space-y-2">
        <h3 className="font-semibold">{t("playbook.players.title")}</h3>
        <p className="text-xs text-slate-400">{t("playbook.players.note")}</p>
        {players.map((p) => (
          <label key={p.playerId} className="block text-sm">
            <span className="text-slate-300">{p.name}</span>
            <input
              className="input mt-1 w-full"
              maxLength={1000}
              value={pb.playerNotes[p.playerId] ?? ""}
              onChange={(e) => set({ playerNotes: { ...pb.playerNotes, [p.playerId]: e.target.value } })}
            />
          </label>
        ))}
      </section>

      <Scrims teamId={teamId} savedCompId={comp.id} />
    </div>
  );
}

function Scrims({ teamId, savedCompId }: { teamId: string; savedCompId: string }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [data, setData] = useState<ScrimReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ playedAt: new Date().toISOString().slice(0, 10), opponent: "", won: true, notes: "" });
  const load = () =>
    api<ScrimReply>(`/api/teams/${teamId}/scrims?savedCompId=${savedCompId}`).then(setData, (e) => setError(errorText(i18n, e)));

  useEffect(() => {
    let alive = true;
    api<ScrimReply>(`/api/teams/${teamId}/scrims?savedCompId=${savedCompId}`)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(errorText(i18n, e)));
    return () => {
      alive = false;
    };
    // Reloaded when the comp changes (the component is keyed by comp).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId, savedCompId]);

  async function add() {
    setError(null);
    try {
      await api(`/api/teams/${teamId}/scrims`, {
        method: "POST",
        body: JSON.stringify({ savedCompId, playedAt: new Date(form.playedAt).toISOString(), opponent: form.opponent, won: form.won, notes: form.notes }),
      });
      setForm({ ...form, opponent: "", notes: "" });
      await load();
    } catch (e) {
      setError(errorText(i18n, e));
    }
  }

  async function remove(scrimId: string) {
    await api(`/api/teams/${teamId}/scrims/${scrimId}`, { method: "DELETE" }).catch((e) => setError(errorText(i18n, e)));
    await load();
  }

  return (
    <section className="card space-y-3">
      <h3 className="font-semibold">{t("playbook.scrims.title")}</h3>
      {data && (
        <p className="text-sm">
          {data.record.hidden ? t("playbook.scrims.notEnough", { n: data.record.n }) : t("playbook.scrims.record", { wins: data.record.wins, n: data.record.n, rate: Math.round((data.record.rate ?? 0) * 100) })}
        </p>
      )}
      <ul className="space-y-1 text-sm">
        {(data?.scrims ?? []).map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-2">
            <span className="text-slate-400">{new Date(s.playedAt).toLocaleDateString("tr-TR")}</span>
            <span>{s.opponent}</span>
            <span className={s.won ? "text-emerald-300" : "text-rose-300"}>{s.won ? t("playbook.scrims.won") : t("playbook.scrims.lost")}</span>
            {s.notes && <span className="text-slate-400">{s.notes}</span>}
            <button className="btn-ghost" onClick={() => remove(s.id)}>
              {t("playbook.scrims.delete")}
            </button>
          </li>
        ))}
      </ul>
      <div className="grid gap-2 md:grid-cols-5">
        <input className="input" type="date" value={form.playedAt} onChange={(e) => setForm({ ...form, playedAt: e.target.value })} />
        <input className="input" placeholder={t("playbook.scrims.opponent")} maxLength={60} value={form.opponent} onChange={(e) => setForm({ ...form, opponent: e.target.value })} />
        <select className="input" value={form.won ? "W" : "L"} onChange={(e) => setForm({ ...form, won: e.target.value === "W" })}>
          <option value="W">{t("playbook.scrims.won")}</option>
          <option value="L">{t("playbook.scrims.lost")}</option>
        </select>
        <input className="input" placeholder={t("playbook.scrims.notes")} maxLength={500} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        <button className="btn" onClick={add} disabled={!form.opponent.trim()}>
          {t("playbook.scrims.add")}
        </button>
      </div>
      {error && <p className="text-sm text-rose-300">{error}</p>}
    </section>
  );
}
