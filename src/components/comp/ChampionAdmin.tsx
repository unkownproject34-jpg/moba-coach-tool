"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useI18n } from "@/i18n";
import { ROLES, type Role } from "@/core/types";
import { NUMERIC_ATTRS, type CharacterAttrs } from "@/core/comp/types";
import { api, Champion, ChampionMetaProvider, errorText, useChampionName } from "../shared";

export function ChampionAdmin() {
  return (
    <ChampionMetaProvider>
      <AdminInner />
    </ChampionMetaProvider>
  );
}

function AdminInner() {
  const i18n = useI18n();
  const { t } = i18n;
  const champName = useChampionName();
  const [rows, setRows] = useState<CharacterAttrs[] | null>(null);
  const [q, setQ] = useState("");
  const [onlyReview, setOnlyReview] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<CharacterAttrs[]>("/api/champions").then(setRows, (e) => setError(errorText(i18n, e)));
  }, [i18n]);

  const shown = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase(i18n.locale);
    return (rows ?? []).filter(
      (r) =>
        (!onlyReview || r.needsReview) &&
        (!needle || r.key.toLowerCase().includes(needle) || champName(r.key).toLocaleLowerCase(i18n.locale).includes(needle)),
    );
  }, [rows, q, onlyReview, champName, i18n.locale]);

  const reviewCount = rows?.filter((r) => r.needsReview).length ?? 0;
  const replace = (row: CharacterAttrs) => setRows((rs) => rs?.map((r) => (r.key === row.key ? row : r)) ?? null);

  return (
    <div className="space-y-4">
      <Link href="/" className="text-sm text-slate-400 hover:text-slate-200">
        ← {t("nav.dashboard")}
      </Link>
      <div>
        <h1 className="text-2xl font-semibold">{t("champs.title")}</h1>
        <p className="text-sm text-slate-400">{t("champs.hint")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <input className="input w-60" placeholder={t("champs.search")} value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} />
          {t("champs.onlyReview")} ({reviewCount})
        </label>
        <span className="text-slate-500">{t("champs.count", { n: shown.length })}</span>
      </div>
      {error && <p className="text-rose-400">{error}</p>}
      {!rows && !error && <p className="text-slate-400">{t("comp.loading")}</p>}
      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[1000px] text-sm">
          <thead className="sticky top-0 bg-slate-900 text-xs text-slate-400">
            <tr>
              <th className="th text-left">&nbsp;</th>
              <th className="th">{t("champs.damageType")}</th>
              <th className="th">{t("champs.rangeType")}</th>
              <th className="th">{t("champs.scaling")}</th>
              {NUMERIC_ATTRS.map((a) => (
                <th key={a} className="th px-1 text-center text-[10px] normal-case" title={t(`comp.attr.${a}`)}>
                  {t(`comp.attr.${a}`)}
                </th>
              ))}
              <th className="th">{t("champs.roles")}</th>
              <th className="th">&nbsp;</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <ChampionRow key={r.key} row={r} onSaved={replace} onError={(e) => setError(errorText(i18n, e))} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ChampionRow({ row, onSaved, onError }: { row: CharacterAttrs; onSaved: (r: CharacterAttrs) => void; onError: (e: unknown) => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<CharacterAttrs>(row);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(row);
  const set = (patch: Partial<CharacterAttrs>) => setDraft((d) => ({ ...d, ...patch }));

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    try {
      const saved = await api<CharacterAttrs>(`/api/champions/${encodeURIComponent(row.key)}`, { method: "PATCH", body: JSON.stringify(body) });
      onSaved(saved);
      setDraft(saved);
      setFlash(true);
      setTimeout(() => setFlash(false), 1500);
    } catch (e) {
      onError(e);
    } finally {
      setBusy(false);
    }
  }

  const sourceTone = row.source === "coach" ? "bg-emerald-500/20 text-emerald-200" : row.source === "new" ? "bg-amber-500/20 text-amber-200" : "bg-white/10 text-slate-300";

  return (
    <tr className={`border-t border-white/5 ${row.needsReview ? "bg-amber-500/[0.06]" : ""}`}>
      <td className="td">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="w-full">
            <Champion characterKey={row.key} size={24} />
          </span>
          <span className={`rounded px-1.5 py-0.5 text-[10px] ${sourceTone}`}>{t(`champs.source.${row.source}`)}</span>
          {row.needsReview && <span className="text-[10px] text-amber-300">{t("champs.needsReview")}</span>}
          {row.patch && (
            <span className="text-[10px] text-slate-500">
              {t("champs.patch")} {row.patch}
            </span>
          )}
        </div>
      </td>
      <td className="td text-center">
        <select className="input px-1 py-0.5" value={draft.damageType ?? ""} onChange={(e) => set({ damageType: (e.target.value || null) as CharacterAttrs["damageType"] })}>
          <option value="">?</option>
          {(["AD", "AP", "MIXED", "TRUE"] as const).map((v) => (
            <option key={v} value={v}>
              {t(`champs.dmg.${v}`)}
            </option>
          ))}
        </select>
      </td>
      <td className="td text-center">
        <select className="input px-1 py-0.5" value={draft.rangeType ?? ""} onChange={(e) => set({ rangeType: (e.target.value || null) as CharacterAttrs["rangeType"] })}>
          <option value="">?</option>
          <option value="MELEE">{t("champs.melee")}</option>
          <option value="RANGED">{t("champs.ranged")}</option>
        </select>
      </td>
      <td className="td text-center">
        <select className="input px-1 py-0.5" value={draft.scaling ?? ""} onChange={(e) => set({ scaling: (e.target.value || null) as CharacterAttrs["scaling"] })}>
          <option value="">?</option>
          {(["EARLY", "MID", "LATE"] as const).map((v) => (
            <option key={v} value={v}>
              {t(`champs.scale.${v}`)}
            </option>
          ))}
        </select>
      </td>
      {NUMERIC_ATTRS.map((a) => (
        <td key={a} className="td text-center">
          <select
            className="input w-9 appearance-none px-0 py-0.5 text-center"
            aria-label={`${row.key} ${t(`comp.attr.${a}`)}`}
            value={draft[a] ?? ""}
            onChange={(e) => set({ [a]: e.target.value === "" ? null : Number(e.target.value) } as Partial<CharacterAttrs>)}
          >
            <option value="">?</option>
            {[0, 1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </td>
      ))}
      <td className="td">
        <div className="flex gap-1">
          {ROLES.map((r: Role) => (
            <label key={r} className="flex items-center gap-0.5 text-[10px] text-slate-400" title={t(`roles.${r}`)}>
              <input
                type="checkbox"
                checked={draft.roles.includes(r)}
                onChange={(e) => set({ roles: e.target.checked ? [...draft.roles, r] : draft.roles.filter((x) => x !== r) })}
              />
              {t(`roles.${r}`).slice(0, 3)}
            </label>
          ))}
        </div>
      </td>
      <td className="td whitespace-nowrap text-right">
        {flash && <span className="mr-2 text-xs text-emerald-300">{t("champs.saved")}</span>}
        <button
          className="btn px-2 py-0.5 text-xs"
          disabled={busy || (!dirty && !row.needsReview)}
          onClick={() =>
            send({
              damageType: draft.damageType,
              rangeType: draft.rangeType,
              scaling: draft.scaling,
              roles: draft.roles,
              ...Object.fromEntries(NUMERIC_ATTRS.map((a) => [a, draft[a]])),
            })
          }
        >
          {t("champs.save")}
        </button>
        {row.source === "coach" && (
          <button className="btn-ghost ml-1 px-2 py-0.5 text-xs" disabled={busy} onClick={() => send({ reset: true })}>
            {t("champs.reset")}
          </button>
        )}
      </td>
    </tr>
  );
}
