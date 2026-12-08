"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useI18n } from "@/i18n";
import { ROLES } from "@/core/types";
import { api, ApiError, errorText, useLabels } from "./shared";

interface Status {
  hasApiKey: boolean;
  defaultPlatform: string;
  platforms: { id: string; label: string }[];
}
interface TeamRow {
  id: string;
  name: string;
  platform: string;
  players: { displayName: string; role: string | null }[];
}

export function HomeClient() {
  const i18n = useI18n();
  const { t } = i18n;
  const labels = useLabels();
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [teams, setTeams] = useState<TeamRow[] | null>(null);
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState("TR1");
  const [rows, setRows] = useState(ROLES.map((role) => ({ riotId: "", role: role as string })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [badRows, setBadRows] = useState<number[]>([]);

  useEffect(() => {
    api<Status>("/api/status").then((s) => {
      setStatus(s);
      setPlatform(s.defaultPlatform);
    });
    api<TeamRow[]>("/api/teams").then(setTeams);
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setBadRows([]);
    const filled = rows.filter((r) => r.riotId.trim());
    try {
      const res = await api<{ id: string }>("/api/teams", {
        method: "POST",
        body: JSON.stringify({ name, platform, players: filled }),
      });
      router.push(`/teams/${res.id}`);
    } catch (err) {
      const idx = err instanceof ApiError ? (err.body.indexes ?? []) : [];
      const badIds = idx.map((i) => filled[i]?.riotId).filter(Boolean);
      setBadRows(idx.map((i) => rows.indexOf(filled[i])));
      setError(errorText(i18n, err, badIds.join(", ")));
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
      <section>
        {status && !status.hasApiKey && (
          <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200">{t("status.noKey")}</div>
        )}
        <h1 className="mb-3 text-xl font-semibold">{t("home.yourTeams")}</h1>
        {teams === null ? (
          <p className="text-slate-400">{t("dash.loading")}</p>
        ) : teams.length === 0 ? (
          <p className="text-slate-400">{t("home.noTeams")}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {teams.map((team) => (
              <li key={team.id} className="card">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold">{team.name}</span>
                  <span className="text-xs text-slate-400">{team.platform}</span>
                </div>
                <ul className="mb-3 space-y-0.5 text-sm text-slate-300">
                  {team.players.map((p) => (
                    <li key={p.displayName} className="flex justify-between">
                      <span>{p.displayName}</span>
                      <span className="text-slate-500">{labels.role(p.role)}</span>
                    </li>
                  ))}
                </ul>
                <Link className="btn" href={`/teams/${team.id}`}>
                  {t("home.open")}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <form onSubmit={create} className="card h-fit space-y-3">
        <h2 className="text-lg font-semibold">{t("home.createTitle")}</h2>
        <label className="block text-sm">
          <span className="mb-1 block text-slate-400">{t("home.teamName")}</span>
          <input className="input w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("home.teamNamePh")} required />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-slate-400">{t("home.server")}</span>
          <select className="input w-full" value={platform} onChange={(e) => setPlatform(e.target.value)}>
            {(status?.platforms ?? [{ id: "TR1", label: "Türkiye (TR)" }]).map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="flex gap-2">
              <select
                className="input w-28 shrink-0"
                value={r.role}
                onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))}
                aria-label={t("stats.role")}
              >
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {labels.role(role)}
                  </option>
                ))}
              </select>
              <input
                className={`input w-full ${badRows.includes(i) ? "border-rose-500" : ""}`}
                value={r.riotId}
                placeholder={t("home.riotIdPh")}
                onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, riotId: e.target.value } : x)))}
              />
            </div>
          ))}
          {rows.length < 10 && (
            <button type="button" className="text-sm text-sky-400 hover:underline" onClick={() => setRows([...rows, { riotId: "", role: "MID" }])}>
              {t("home.addSub")}
            </button>
          )}
        </div>
        {error && <p className="text-sm text-rose-400">{error}</p>}
        <button className="btn w-full justify-center" disabled={busy}>
          {busy ? t("home.creating") : t("home.create")}
        </button>
      </form>
    </div>
  );
}
