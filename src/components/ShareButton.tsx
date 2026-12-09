"use client";

// Creates a read-only share link for one player, saved comp or report. The token is shown once.

import { useEffect, useState } from "react";
import { useI18n } from "@/i18n";
import { api, errorText } from "./shared";

export function ShareButton({ teamId, kind, targetId, label }: { teamId: string; kind: "PLAYER" | "SAVED_COMP" | "REPORT"; targetId: string; label?: string }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [open, setOpen] = useState(false);
  const [consent, setConsent] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Player links depend on the PUBLIC_PLAYER_LINKS flag; comp and report links are always available.
  const [playerLinks, setPlayerLinks] = useState<boolean | null>(kind === "PLAYER" ? null : true);
  useEffect(() => {
    if (kind !== "PLAYER") return;
    api<{ publicPlayerLinks: boolean }>("/api/status")
      .then((s) => setPlayerLinks(s.publicPlayerLinks))
      .catch(() => setPlayerLinks(false));
  }, [kind]);
  const blocked = kind === "PLAYER" && playerLinks !== true;

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ id: string; token: string }>(`/api/teams/${teamId}/shares`, {
        method: "POST",
        body: JSON.stringify({ kind, targetId, consent }),
      });
      setUrl(`${window.location.origin}/share/${res.token}`);
    } catch (e) {
      setError(errorText(i18n, e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="inline-block text-left">
      <button className="btn-ghost" onClick={() => { setOpen((o) => !o); setUrl(null); setError(null); }}>
        {label ?? t("share.button")}
      </button>
      {open && (
        <div className="mt-2 w-80 max-w-[90vw] space-y-2 rounded-lg border border-white/10 bg-slate-900 p-3 text-sm shadow-xl">
          {blocked && <p className="text-amber-300">{playerLinks === false ? t("share.playerDisabled") : t("dash.loading")}</p>}
          {kind === "PLAYER" && !blocked && (
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>{t("share.consent")}</span>
            </label>
          )}
          {url ? (
            <div className="space-y-2">
              <input className="input w-full" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
              <button className="btn-ghost" onClick={() => navigator.clipboard?.writeText(url)}>
                {t("share.copy")}
              </button>
            </div>
          ) : (
            <button className="btn" disabled={busy || blocked || (kind === "PLAYER" && !consent)} onClick={create}>
              {t("share.create")}
            </button>
          )}
          <p className="text-xs text-slate-500">{t("share.note")}</p>
          {error && <p className="text-rose-400">{error}</p>}
        </div>
      )}
    </div>
  );
}
