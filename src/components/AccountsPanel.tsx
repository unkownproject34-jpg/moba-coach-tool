"use client";

// Accounts of one tracked player: the main account plus alts (possibly on other platforms).
// Alts are entered once by Riot ID; afterwards they are tracked by PUUID like the main account.

import { useState } from "react";
import { useI18n } from "@/i18n";
import type { DashboardPlayer } from "@/server/dashboard";
import { PLATFORMS } from "@/games/lol/routing";
import { api, errorText } from "./shared";

export function AccountsPanel({
  teamId,
  player,
  defaultPlatform,
  scope,
  onChanged,
}: {
  teamId: string;
  player: DashboardPlayer;
  defaultPlatform: string;
  scope: "main" | "all";
  onChanged: () => void;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const [riotId, setRiotId] = useState("");
  const [platform, setPlatform] = useState(defaultPlatform);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!riotId.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api(`/api/teams/${teamId}/players/${player.id}/accounts`, {
        method: "POST",
        body: JSON.stringify({ riotId: riotId.trim(), platform }),
      });
      setRiotId("");
      setNotice(t("player.accountAdded"));
      onChanged();
    } catch (err) {
      setError(errorText(i18n, err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(accountId: string) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/teams/${teamId}/players/${player.id}/accounts/${accountId}`, { method: "DELETE" });
      onChanged();
    } catch (err) {
      setError(errorText(i18n, err));
    } finally {
      setBusy(false);
    }
  }

  const offRole = scope === "main" ? player.offRoleGames : 0;

  return (
    <section className="card lg:col-span-2">
      <h2 className="mb-3 font-semibold">{t("player.accountsTitle")}</h2>
      <ul className="mb-3 space-y-1 text-sm">
        {player.accounts.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {a.displayName} <span className="text-slate-500">{a.platform}</span>
              {a.isMain && <span className="ml-2 rounded bg-sky-500/20 px-1.5 py-0.5 text-xs text-sky-300">{t("player.mainTag")}</span>}
            </span>
            {!a.isMain && (
              <button className="btn-ghost text-xs" disabled={busy} onClick={() => remove(a.id)}>
                {t("player.removeAccount")}
              </button>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <input className="input w-56" placeholder={t("player.riotIdPh")} value={riotId} onChange={(e) => setRiotId(e.target.value)} />
        <select className="input" value={platform} onChange={(e) => setPlatform(e.target.value)}>
          {Object.entries(PLATFORMS).map(([code, info]) => (
            <option key={code} value={code}>
              {info.label} ({code})
            </option>
          ))}
        </select>
        <button className="btn" disabled={busy || !riotId.trim()}>
          {t("player.addAccount")}
        </button>
      </form>
      {error && <p className="mt-2 text-sm text-rose-400">{error}</p>}
      {notice && <p className="mt-2 text-sm text-emerald-400">{notice}</p>}
      {offRole > 0 && <p className="mt-2 text-xs text-slate-500">{t("player.offRoleNote", { n: offRole })}</p>}
    </section>
  );
}
