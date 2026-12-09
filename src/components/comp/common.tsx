"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "@/i18n";
import type { CompAnalysis } from "@/core/comp/analyze";
import type { PickComfort } from "@/core/comp/comfort";
import type { ScoreBreakdown } from "@/core/comp/alternatives";
import type { AttrMap, CharacterAttrs, Msg, PlayerPool, PoolThresholds } from "@/core/comp/types";
import { api, Champion, errorText, useChampionName } from "../shared";

// ---- data -------------------------------------------------------------------

export interface CompData {
  team: { id: string; name: string; platform: string };
  thresholds: PoolThresholds;
  pools: PlayerPool[];
  champions: CharacterAttrs[];
  attrs: AttrMap;
  aiExplanations: boolean;
}

export function useCompData(teamId: string) {
  const i18n = useI18n();
  const [data, setData] = useState<CompData | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Omit<CompData, "attrs">>(`/api/teams/${teamId}/pools`).then(
      (d) => setData({ ...d, attrs: Object.fromEntries(d.champions.map((c) => [c.key, c])) }),
      (e) => setError(errorText(i18n, e)),
    );
  }, [teamId, i18n]);
  return { data, error };
}

// ---- messages ---------------------------------------------------------------

export function useMsg() {
  const { t } = useI18n();
  const champName = useChampionName();
  return (m: Msg, ns = "comp.msg") => {
    const vars: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(m.vars ?? {})) {
      if (Array.isArray(v)) vars[k] = v.map(champName).join(", ") || "–";
      else if (k === "flag") vars[k] = t(`comp.flag.${v}`).replace(/:.*$/, "");
      else if (k === "attr") vars[k] = t(`comp.attr.${v}`);
      else if (k === "phase") vars[k] = t(`comp.phase.${v}`);
      else if (k === "role") vars[k] = t(`roles.${v}`);
      else if ((k === "from" || k === "to") && typeof v === "string") vars[k] = t(`comp.archetypeNames.${v}`).replace(/^comp\..*/, String(v));
      else vars[k] = v;
    }
    return t(`${ns}.${m.code}`, vars);
  };
}

// ---- inputs -----------------------------------------------------------------

/** Text input with localized champion names; reports the canonical key (or "" when cleared). */
export function ChampionInput({
  value,
  onChange,
  champions,
  placeholder,
  id,
  exclude,
}: {
  value: string;
  onChange: (key: string) => void;
  champions: CharacterAttrs[];
  placeholder?: string;
  id: string;
  exclude?: Set<string>;
}) {
  const name = useChampionName();
  // Only half-typed text lives in state; otherwise show the localized name of `value`
  // (so names appear as soon as the localized metadata arrives).
  const [typing, setTyping] = useState<string | null>(null);
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    setTyping(null);
  }
  const text = typing ?? (value ? name(value) : "");
  const list = useMemo(
    () =>
      champions
        .filter((c) => !exclude?.has(c.key.toLowerCase()) || c.key === value)
        .map((c) => ({ key: c.key, name: name(c.key) }))
        .sort((a, b) => a.name.localeCompare(b.name, "tr")),
    [champions, exclude, name, value],
  );
  return (
    <>
      <input
        className="input w-full"
        list={`dl-${id}`}
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          const v = e.target.value;
          const hit = list.find((c) => c.name.toLowerCase() === v.trim().toLowerCase() || c.key.toLowerCase() === v.trim().toLowerCase());
          setTyping(hit ? null : v);
          if (hit) onChange(hit.key);
          else if (!v.trim()) onChange("");
        }}
        onBlur={() => setTyping(null)}
      />
      <datalist id={`dl-${id}`}>
        {list.map((c) => (
          <option key={c.key} value={c.name} />
        ))}
      </datalist>
    </>
  );
}

// ---- navigation ---------------------------------------------------------------

export function TeamNav({ teamId, active }: { teamId: string; active: "dashboard" | "compLab" | "builder" | "draft" | "saved" | "reports" | "playbook" }) {
  const { t } = useI18n();
  const links = [
    ["dashboard", `/teams/${teamId}`],
    ["compLab", `/teams/${teamId}/comp-lab`],
    ["builder", `/teams/${teamId}/builder`],
    ["draft", `/teams/${teamId}/draft`],
    ["saved", `/teams/${teamId}/saved`],
    ["reports", `/teams/${teamId}/reports`],
    ["playbook", `/teams/${teamId}/playbook`],
  ] as const;
  return (
    <nav className="flex flex-wrap gap-1 print:hidden">
      {links.map(([k, href]) => (
        <Link key={k} href={href} className={k === active ? "btn" : "btn-ghost"}>
          {t(`nav.${k}`)}
        </Link>
      ))}
      <Link href="/champions" className="btn-ghost ml-auto">
        {t("nav.champions")}
      </Link>
    </nav>
  );
}

// ---- analysis view ----------------------------------------------------------

const sevClass = { high: "bg-rose-500/15 text-rose-200", medium: "bg-amber-500/15 text-amber-200", info: "bg-sky-500/10 text-sky-200" };

export function ComfortBadge({ label }: { label: PickComfort["label"] }) {
  const { t } = useI18n();
  const cls = {
    main: "bg-emerald-500/25 text-emerald-200",
    comfortable: "bg-sky-500/25 text-sky-200",
    playable: "bg-amber-500/20 text-amber-200",
    none: "bg-rose-500/20 text-rose-200",
  }[label];
  return <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${cls}`}>{t(`comp.comfortLabel.${label}`)}</span>;
}

export function CompAnalysisView({
  analysis: a,
  comfort,
  thresholds,
}: {
  analysis: CompAnalysis;
  comfort?: PickComfort[];
  thresholds?: PoolThresholds;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const msg = useMsg();
  const champName = useChampionName();
  const names = (ks: string[]) => (ks.length ? ks.map(champName).join(", ") : "–");
  const scores = Object.entries(a.archetypeScores).sort((x, y) => y[1] - x[1]);
  const max = Math.max(0.01, ...scores.map((s) => s[1]));

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <section className="card">
        <h3 className="mb-2 font-semibold">{t("comp.archetype")}</h3>
        {a.primary ? (
          <p className="mb-3 text-lg">
            <span className="font-semibold text-sky-300">{t(`comp.archetypeNames.${a.primary}`)}</span>
            {a.secondary && (
              <span className="text-slate-300">
                {" "}
                + {t(`comp.archetypeNames.${a.secondary}`)} <span className="text-xs text-slate-500">({t("comp.secondary")})</span>
              </span>
            )}
            <span className="ml-2 text-xs text-slate-400">{t(`comp.confidence.${a.confidence}`)}</span>
          </p>
        ) : (
          <p className="mb-3 text-slate-400">–</p>
        )}
        <ul className="space-y-1">
          {scores.map(([k, v]) => (
            <li key={k} className="flex items-center gap-2 text-xs">
              <span className="w-28 shrink-0 text-slate-400">{t(`comp.archetypeNames.${k}`)}</span>
              <span className="h-2 flex-1 overflow-hidden rounded bg-white/10">
                <span className={`block h-full ${k === a.primary ? "bg-sky-400" : "bg-slate-500"}`} style={{ width: `${(v / max) * 100}%` }} />
              </span>
              <span className="w-8 text-right tabular-nums text-slate-400">{Math.round(v * 100)}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card space-y-3 text-sm">
        <div>
          <div className="mb-1 text-xs text-slate-400">{t("comp.damage")}</div>
          <div className="flex h-3 overflow-hidden rounded">
            <div className="bg-orange-400" style={{ width: `${a.damage.ad * 100}%` }} />
            <div className="bg-violet-400" style={{ width: `${a.damage.ap * 100}%` }} />
          </div>
          <div className="mt-0.5 flex justify-between text-xs text-slate-400">
            <span>AD {i18n.pct(a.damage.ad)}</span>
            {a.damage.trueHeavy.length > 0 && (
              <span>
                {t("comp.trueHeavy")}: {names(a.damage.trueHeavy)}
              </span>
            )}
            <span>AP {i18n.pct(a.damage.ap)}</span>
          </div>
        </div>
        <div>
          <div className="mb-1 text-xs text-slate-400">{t("comp.curve")}</div>
          <div className="flex items-end gap-2">
            {(["early", "mid", "late"] as const).map((p) => (
              <div key={p} className="flex flex-1 flex-col items-center">
                <div className="w-full rounded-t bg-emerald-400/70" style={{ height: `${Math.max(4, ((a.curve[p] - 1) / 2) * 40 + 6)}px` }} />
                <span className="text-[11px] text-slate-400">
                  {t(`comp.phase.${p}`)} {i18n.num(a.curve[p])}
                </span>
              </div>
            ))}
          </div>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          <dt className="text-slate-400">{t("comp.frontline")}</dt>
          <dd>{names(a.frontliners)}</dd>
          <dt className="text-slate-400">{t("comp.engagers")}</dt>
          <dd>{names(a.engagers)}</dd>
          <dt className="text-slate-400">{t("comp.peelers")}</dt>
          <dd>{names(a.peelers)}</dd>
          <dt className="text-slate-400">{t("comp.waveclearers")}</dt>
          <dd>{names(a.waveclearers)}</dd>
        </dl>
      </section>

      <section className="card">
        <h3 className="mb-2 font-semibold">{a.complete ? t("comp.flags") : t("comp.missing")}</h3>
        {a.flags.length === 0 ? (
          <p className="text-sm text-emerald-400">{t("comp.noFlags")}</p>
        ) : (
          <ul className="space-y-1">
            {a.flags.map((f) => (
              <li key={f.code} className={`rounded px-2 py-1 text-sm ${sevClass[f.severity]}`}>
                {msg(f, "comp.flag")}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card text-sm">
        <h3 className="mb-2 font-semibold">{t("comp.winConditions")}</h3>
        <ul className="mb-3 list-disc space-y-1 pl-5">
          {a.winConditions.map((m, i) => (
            <li key={i}>{msg(m)}</li>
          ))}
        </ul>
        <h3 className="mb-2 font-semibold">{t("comp.powerSpikes")}</h3>
        <ul className="list-disc space-y-1 pl-5 text-slate-300">
          {a.powerSpikes.map((m, i) => (
            <li key={i}>{msg(m)}</li>
          ))}
        </ul>
      </section>

      {comfort && comfort.length > 0 && (
        <section className="card overflow-x-auto md:col-span-2">
          <h3 className="mb-2 font-semibold">{t("comp.comfort")}</h3>
          <table className="w-full min-w-[640px]">
            <thead>
              <tr>
                <th className="th">{t("stats.role")}</th>
                <th className="th">{t("stats.player")}</th>
                <th className="th">{t("stats.champion")}</th>
                <th className="th" />
                <th className="th">
                  {t("stats.games")} · {t("stats.winRate")} · KDA ({t("comp.window", { d: thresholds?.days ?? 30 })})
                </th>
                <th className="th">
                  {t("stats.games")} · {t("stats.winRate")} · KDA ({t("comp.window", { d: 90 })})
                </th>
              </tr>
            </thead>
            <tbody>
              {comfort.map((c) => (
                <tr key={c.role} className="border-t border-white/5">
                  <td className="td text-slate-400">{t(`roles.${c.role}`)}</td>
                  <td className="td">{c.playerName ?? <span className="text-slate-500">{t("comp.noPlayer")}</span>}</td>
                  <td className="td">
                    <Champion characterKey={c.key} size={22} />
                  </td>
                  <td className="td">
                    <ComfortBadge label={c.label} />
                  </td>
                  <td className="td">
                    {c.games} · {i18n.pct(c.winRate)} · {i18n.num(c.kda, 2)}
                  </td>
                  <td className="td text-slate-400">
                    {c.games90} · {i18n.pct(c.winRate90)} · {i18n.num(c.kda90, 2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

export function ScoreBreakdownView({ score, original }: { score: ScoreBreakdown; original?: ScoreBreakdown }) {
  const { t } = useI18n();
  return (
    <table className="w-full text-xs">
      <thead>
        <tr>
          <th className="th">{t("comp.score.title")}</th>
          <th className="th text-right">{t("comp.score.weight")}</th>
          {original && <th className="th text-right">{t("comp.score.original")}</th>}
          <th className="th text-right">→</th>
        </tr>
      </thead>
      <tbody>
        {score.parts.map((p) => {
          const o = original?.parts.find((x) => x.key === p.key);
          const d = o ? p.value - o.value : 0;
          return (
            <tr key={p.key} className="border-t border-white/5">
              <td className="td">{t(`comp.score.${p.key}`)}</td>
              <td className="td text-right text-slate-400">{Math.round(p.weight * 100)}%</td>
              {original && <td className="td text-right text-slate-400">{o?.value ?? "–"}</td>}
              <td className={`td text-right ${d > 0 ? "text-emerald-400" : d < 0 ? "text-rose-400" : ""}`}>{p.value}</td>
            </tr>
          );
        })}
        <tr className="border-t border-white/20 font-semibold">
          <td className="td">{t("comp.score.total")}</td>
          <td className="td" />
          {original && <td className="td text-right text-slate-400">{original.total}</td>}
          <td className="td text-right">{score.total}</td>
        </tr>
      </tbody>
    </table>
  );
}

// ---- export -------------------------------------------------------------------

export interface ExportSummary {
  title: string;
  subtitle: string;
  rows: { label: string; key: string | null; note?: string }[];
  bans?: string[];
  bansLabel?: string;
  sections: { title: string; lines: string[] }[];
}

/** Draws a shareable PNG (for the team Discord) with champion icons from our same-origin proxy. */
export async function exportPng(summary: ExportSummary, champName: (k: string) => string, filename: string) {
  const s = { ...summary, sections: summary.sections.filter((x) => x.lines.length > 0) };
  const W = 900;
  const lineH = 22;
  const bodyLines = s.sections.reduce((n, sec) => n + 1 + sec.lines.length, 0);
  const H = 120 + s.rows.length * 52 + (s.bans?.length ? 60 : 0) + bodyLines * lineH + s.sections.length * 14 + 40;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#0b0f14";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#e6e9ef";
  g.font = "bold 26px system-ui, sans-serif";
  g.fillText(s.title, 30, 48);
  g.fillStyle = "#94a3b8";
  g.font = "15px system-ui, sans-serif";
  g.fillText(s.subtitle, 30, 74);
  const load = (key: string) =>
    new Promise<HTMLImageElement | null>((res) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => res(null);
      img.src = `/api/icon/${encodeURIComponent(key)}`;
    });
  let y = 100;
  for (const r of s.rows) {
    g.fillStyle = "#94a3b8";
    g.font = "14px system-ui, sans-serif";
    g.fillText(r.label, 30, y + 28);
    if (r.key) {
      const img = await load(r.key);
      if (img) g.drawImage(img, 160, y + 4, 40, 40);
      g.fillStyle = "#e6e9ef";
      g.font = "bold 17px system-ui, sans-serif";
      g.fillText(champName(r.key), 212, y + 30);
    }
    if (r.note) {
      g.fillStyle = "#7dd3fc";
      g.font = "14px system-ui, sans-serif";
      g.fillText(r.note, 480, y + 30);
    }
    y += 52;
  }
  if (s.bans?.length) {
    let x = 30;
    g.fillStyle = "#94a3b8";
    g.fillText(`${s.bansLabel ?? "Ban"}:`, x, y + 26);
    x += 80;
    for (const b of s.bans) {
      const img = await load(b);
      if (img) {
        g.globalAlpha = 0.6;
        g.drawImage(img, x, y + 4, 32, 32);
        g.globalAlpha = 1;
      }
      x += 38;
    }
    y += 60;
  }
  for (const sec of s.sections) {
    y += 14;
    g.fillStyle = "#e6e9ef";
    g.font = "bold 16px system-ui, sans-serif";
    g.fillText(sec.title, 30, y);
    y += lineH;
    g.font = "14px system-ui, sans-serif";
    g.fillStyle = "#cbd5e1";
    for (const l of sec.lines) {
      g.fillText(`• ${l}`.slice(0, 110), 40, y);
      y += lineH;
    }
  }
  const url = c.toDataURL("image/png");
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
}

export function SaveForm({
  onSave,
  initialName = "",
}: {
  onSave: (v: { name: string; notes: string; tags: string[] }) => Promise<void>;
  initialName?: string;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(initialName);
  const [notes, setNotes] = useState("");
  const [tags, setTags] = useState("");
  const [done, setDone] = useState(false);
  return (
    <form
      className="card space-y-2 text-sm print:hidden"
      onSubmit={async (e) => {
        e.preventDefault();
        await onSave({ name, notes, tags: tags.split(",").map((x) => x.trim()).filter(Boolean) });
        setDone(true);
      }}
    >
      <h3 className="font-semibold">{t("comp.save.title")}</h3>
      <input className="input w-full" required value={name} onChange={(e) => (setName(e.target.value), setDone(false))} placeholder={t("comp.save.name")} />
      <textarea className="input w-full" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("comp.save.notes")} />
      <input className="input w-full" value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t("comp.save.tags")} />
      <button className="btn">{done ? `✓ ${t("comp.save.done")}` : t("comp.save.button")}</button>
    </form>
  );
}

/**
 * Loads a saved comp/draft state by id (?saved=…). undefined = still loading,
 * null = nothing to load (no id, not found or failed) → caller uses its default.
 */
export function useSavedState<T>(teamId: string, kind: "comp" | "draft" | "brief", savedId: string | null): T | null | undefined {
  const [loaded, setLoaded] = useState<{ id: string; state: T | null } | null>(null);
  useEffect(() => {
    if (!savedId) return;
    let alive = true;
    api<{ id: string; state: T }[]>(`/api/teams/${teamId}/saved?kind=${kind}`).then(
      (rows) => alive && setLoaded({ id: savedId, state: rows.find((r) => r.id === savedId)?.state ?? null }),
      () => alive && setLoaded({ id: savedId, state: null }),
    );
    return () => {
      alive = false;
    };
  }, [teamId, kind, savedId]);
  if (!savedId) return null;
  return loaded?.id === savedId ? loaded.state : undefined;
}
