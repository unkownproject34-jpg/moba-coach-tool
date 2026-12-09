"use client";

import { ShareButton } from "@/components/ShareButton";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/i18n";
import type { Role } from "@/core/types";
import { api, Champion, ChampionMetaProvider, errorText } from "../shared";
import { TeamNav } from "./common";

interface SavedRow {
  id: string;
  kind: "comp" | "draft" | "brief";
  name: string;
  notes: string | null;
  tags: string[];
  updatedAt: string;
  state: { picks?: Partial<Record<Role, string>>; actions?: { key: string | null; role?: Role | null }[]; ourSide?: string };
}

export function SavedList() {
  const { id } = useParams<{ id: string }>();
  return (
    <ChampionMetaProvider>
      <SavedInner teamId={id} />
    </ChampionMetaProvider>
  );
}

function previewKeys(r: SavedRow): string[] {
  if (r.kind === "comp") return Object.values(r.state.picks ?? {}).filter(Boolean) as string[];
  return (r.state.actions ?? []).filter((a) => a.role && a.key).map((a) => a.key!) ;
}

function SavedInner({ teamId }: { teamId: string }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [rows, setRows] = useState<SavedRow[] | null>(null);
  const [kind, setKind] = useState<"" | "comp" | "draft">("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<SavedRow[]>(`/api/teams/${teamId}/saved${kind ? `?kind=${kind}` : ""}`).then(setRows, (e) => setError(errorText(i18n, e)));
  }, [teamId, kind, i18n]);
  useEffect(load, [load]);

  async function duplicate(id: string) {
    await api(`/api/teams/${teamId}/saved`, { method: "POST", body: JSON.stringify({ duplicateOf: id }) }).catch((e) => setError(errorText(i18n, e)));
    load();
  }
  async function remove(r: SavedRow) {
    if (!window.confirm(`${t("saved.remove")}: ${r.name}?`)) return;
    await api(`/api/saved/${r.id}`, { method: "DELETE" }).catch((e) => setError(errorText(i18n, e)));
    load();
  }

  return (
    <div className="space-y-6">
      <TeamNav teamId={teamId} active="saved" />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t("saved.title")}</h1>
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="">{t("saved.all")}</option>
          <option value="comp">{t("saved.kind.comp")}</option>
          <option value="draft">{t("saved.kind.draft")}</option>
        </select>
      </div>
      {error && <p className="text-rose-400">{error}</p>}
      {rows && rows.length === 0 && <p className="text-slate-400">{t("saved.empty")}</p>}
      <ul className="grid gap-3 md:grid-cols-2">
        {rows?.map((r) => (
          <li key={r.id} className="card space-y-2 text-sm">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-semibold">{r.name}</h2>
              <span className="rounded bg-white/10 px-2 py-0.5 text-xs">{t(`saved.kind.${r.kind}`)}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {previewKeys(r).map((k, i) => (
                <Champion key={`${k}-${i}`} characterKey={k} size={22} showName={false} />
              ))}
            </div>
            {r.notes && <p className="whitespace-pre-line text-slate-300">{r.notes}</p>}
            {r.tags.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {r.tags.map((tag) => (
                  <span key={tag} className="rounded-full bg-sky-500/15 px-2 py-0.5 text-xs text-sky-200">
                    #{tag}
                  </span>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="mr-auto text-xs text-slate-500">
                {t("saved.updated", { when: new Date(r.updatedAt).toLocaleString(i18n.locale) })}
              </span>
              <Link className="btn-ghost" href={`/teams/${teamId}/${r.kind === "comp" ? "comp-lab" : r.kind === "brief" ? "builder" : "draft"}?saved=${r.id}`}>
                {t("saved.open")}
              </Link>
              <button className="btn-ghost" onClick={() => duplicate(r.id)}>
                {t("saved.duplicate")}
              </button>
              <ShareButton teamId={teamId} kind="SAVED_COMP" targetId={r.id} />
              <button className="btn-ghost text-rose-300" onClick={() => remove(r)}>
                {t("saved.remove")}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
