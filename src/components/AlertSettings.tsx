"use client";

// Per-team alert switches and the inactivity threshold (team settings on the dashboard).

import { useEffect, useState } from "react";
import { useI18n } from "@/i18n";
import { ALERT_KINDS } from "@/core/notify/rules";
import { api, errorText } from "./shared";

interface AlertPrefs {
  enabled: Record<string, boolean>;
  inactiveDays: number;
}

export function AlertSettings({ teamId }: { teamId: string }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [prefs, setPrefs] = useState<AlertPrefs | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<AlertPrefs>(`/api/teams/${teamId}/alerts`)
      .then(setPrefs)
      .catch((e) => setError(errorText(i18n, e)));
    // i18n is stable for the page lifetime
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId]);

  async function save(next: AlertPrefs) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await api(`/api/teams/${teamId}/alerts`, { method: "PUT", body: JSON.stringify(next) });
      setPrefs(next);
      setNotice(t("notify.saved"));
    } catch (e) {
      setError(errorText(i18n, e));
    } finally {
      setSaving(false);
    }
  }

  if (!prefs) return error ? <p className="text-sm text-rose-400">{error}</p> : null;

  return (
    <section className="card">
      <h2 className="mb-3 font-semibold">{t("notify.prefsTitle")}</h2>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {ALERT_KINDS.map((k) => (
          <label key={k} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={prefs.enabled[k] ?? true}
              disabled={saving}
              onChange={(e) => save({ ...prefs, enabled: { ...prefs.enabled, [k]: e.target.checked } })}
            />
            {t(`notify.kinds.${k}`)}
          </label>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <span>{t("notify.inactiveDays")}</span>
        <input
          className="input w-20"
          type="number"
          min={1}
          max={30}
          value={prefs.inactiveDays}
          onChange={(e) => setPrefs({ ...prefs, inactiveDays: Number(e.target.value) })}
        />
        <button className="btn-ghost" disabled={saving} onClick={() => save(prefs)}>
          {t("notify.save")}
        </button>
      </div>
      {notice && <p className="mt-2 text-sm text-emerald-400">{notice}</p>}
      {error && <p className="mt-2 text-sm text-rose-400">{error}</p>}
    </section>
  );
}
