"use client";

// Platform admin home: invite codes (shown once) and organizations with their owner account.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/i18n";
import { api, ApiError, errorText } from "@/components/shared";

interface InviteRow {
  id: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  usedByUserId: string | null;
  note: string | null;
  status: "ok" | "used" | "expired";
}

export function AdminHome() {
  const i18n = useI18n();
  const { t } = i18n;
  const [rows, setRows] = useState<InviteRow[] | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [created, setCreated] = useState<{ code: string; expiresAt: string } | null>(null);
  const [days, setDays] = useState(7);
  const [note, setNote] = useState("");
  const [org, setOrg] = useState({ name: "", ownerName: "", ownerEmail: "", ownerPassword: "" });
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    api<InviteRow[]>("/api/admin/invites").then(setRows, (e) => {
      if (e instanceof ApiError && (e.body.error === "FORBIDDEN" || e.body.error === "UNAUTHORIZED")) setForbidden(true);
      else setError(errorText(i18n, e));
    });

  useEffect(() => {
    load();
    // Loaded once per visit; each action reloads explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function createInvite() {
    setError(null);
    setMsg(null);
    try {
      const res = await api<{ code: string; expiresAt: string }>("/api/admin/invites", { method: "POST", body: JSON.stringify({ days, note }) });
      setCreated(res);
      setNote("");
      await load();
    } catch (e) {
      setError(errorText(i18n, e));
    }
  }

  async function createOrg(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    try {
      const res = await api<{ name: string; ownerCreated: boolean }>("/api/admin/orgs", { method: "POST", body: JSON.stringify(org) });
      setMsg(res.ownerCreated ? t("adminHome.createdOrg") : t("adminHome.existingOwner"));
      setOrg({ name: "", ownerName: "", ownerEmail: "", ownerPassword: "" });
    } catch (err) {
      setError(errorText(i18n, err));
    }
  }

  if (forbidden) return <p className="text-slate-300">{t("adminHome.forbidden")}</p>;

  return (
    <div className="space-y-8">
      <header className="space-y-2">
        <h1 className="text-xl font-semibold">{t("adminHome.title")}</h1>
        <Link className="btn-ghost" href="/admin/aggregate">{t("adminHome.aggregate")}</Link>
      </header>

      <section className="card space-y-3">
        <h2 className="font-semibold">{t("invite.adminTitle")}</h2>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="mb-1 block text-slate-400">{t("invite.days")}</span>
            <select className="input" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {[1, 3, 7, 14, 30].map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-slate-400">{t("invite.note")}</span>
            <input className="input" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button className="btn" onClick={createInvite}>{t("invite.create")}</button>
        </div>
        {created && (
          <div className="rounded-lg border border-emerald-700 p-3 text-sm">
            <p className="text-slate-300">{t("invite.created")}</p>
            <p className="mt-1 font-mono text-lg text-emerald-300" data-testid="new-invite-code">{created.code}</p>
            <p className="text-xs text-slate-500">
              {t("invite.expiresAt")}: {new Date(created.expiresAt).toLocaleString("tr-TR")}
            </p>
          </div>
        )}
        {rows && rows.length === 0 && <p className="text-sm text-slate-400">{t("invite.none")}</p>}
        {rows && rows.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead className="text-slate-400">
              <tr>
                <th className="py-1">{t("invite.col.created")}</th>
                <th>{t("invite.col.expires")}</th>
                <th>{t("invite.col.status")}</th>
                <th>{t("invite.col.note")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                return (
                  <tr key={r.id} className="border-t border-slate-800">
                    <td className="py-1">{new Date(r.createdAt).toLocaleDateString("tr-TR")}</td>
                    <td>{new Date(r.expiresAt).toLocaleDateString("tr-TR")}</td>
                    <td>{t(`invite.status.${r.status}`)}</td>
                    <td className="text-slate-400">{r.note ?? ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">{t("adminHome.orgs")}</h2>
        <p className="text-xs text-slate-400">{t("adminHome.ownerHint")}</p>
        <form onSubmit={createOrg} className="grid gap-2 md:grid-cols-2">
          <input className="input" required maxLength={120} placeholder={t("adminHome.orgName")} value={org.name} onChange={(e) => setOrg({ ...org, name: e.target.value })} />
          <input className="input" maxLength={120} placeholder={t("adminHome.ownerName")} value={org.ownerName} onChange={(e) => setOrg({ ...org, ownerName: e.target.value })} />
          <input className="input" type="email" required placeholder={t("adminHome.ownerEmail")} value={org.ownerEmail} onChange={(e) => setOrg({ ...org, ownerEmail: e.target.value })} />
          <input className="input" type="text" required minLength={8} placeholder={t("adminHome.ownerPassword")} value={org.ownerPassword} onChange={(e) => setOrg({ ...org, ownerPassword: e.target.value })} />
          <div className="md:col-span-2">
            <button className="btn">{t("adminHome.createOrg")}</button>
          </div>
        </form>
        {msg && <p className="text-sm text-emerald-300">{msg}</p>}
      </section>

      {error && <p className="text-sm text-rose-300">{error}</p>}
    </div>
  );
}
