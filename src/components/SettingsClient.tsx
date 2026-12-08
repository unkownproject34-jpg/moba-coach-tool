"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useI18n } from "@/i18n";
import { api, errorText } from "./shared";
import { authClient, signOut } from "@/lib/auth-client";
import { ORG_ROLES, type OrgRole } from "@/core/auth/roles";

interface Org {
  id: string;
  name: string;
  role: OrgRole;
}
interface Member {
  userId: string;
  name: string;
  email: string;
  role: OrgRole;
}

export function SettingsClient() {
  const i18n = useI18n();
  const { t } = i18n;
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = () => api<Org[]>("/api/orgs").then(setOrgs, (e) => setError(errorText(i18n, e)));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function changePassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const res = await authClient.changePassword({
      currentPassword: String(f.get("current")),
      newPassword: String(f.get("next")),
      revokeOtherSessions: true,
    });
    if (res.error) setError(t("auth.changeFailed"));
    else {
      setError(null);
      setNotice(t("auth.changed"));
      e.currentTarget.reset();
    }
  }

  async function createOrg(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
    if (!name) return;
    await api("/api/orgs", { method: "POST", body: JSON.stringify({ name }) }).catch((err) => setError(errorText(i18n, err)));
    e.currentTarget.reset();
    load();
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">{t("settings.title")}</h1>
      {error && <p className="text-rose-400">{error}</p>}
      {notice && <p className="text-emerald-300">{notice}</p>}

      <section className="card space-y-3">
        <h2 className="font-semibold">{t("settings.password")}</h2>
        <form onSubmit={changePassword} className="flex flex-wrap items-end gap-2 text-sm">
          <input name="current" type="password" required placeholder={t("settings.currentPassword")} className="input" autoComplete="current-password" />
          <input name="next" type="password" required minLength={8} placeholder={t("settings.newPassword")} className="input" autoComplete="new-password" />
          <button className="btn">{t("settings.changePassword")}</button>
        </form>
        <button className="btn-ghost" onClick={() => signOut().then(() => window.location.assign("/login"))}>
          {t("settings.logout")}
        </button>
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">{t("settings.orgs")}</h2>
        {orgs?.length === 0 && <p className="text-sm text-slate-400">{t("settings.noOrg")}</p>}
        <ul className="space-y-1 text-sm">
          {orgs?.map((o) => (
            <li key={o.id}>
              {o.name} <span className="text-slate-500">· {t(`roles.org.${o.role}`)}</span>
            </li>
          ))}
        </ul>
        <form onSubmit={createOrg} className="flex gap-2 text-sm">
          <input name="name" placeholder={t("settings.orgName")} className="input" />
          <button className="btn-ghost">{t("settings.createOrg")}</button>
        </form>
      </section>

      {orgs?.filter((o) => o.role === "owner" || o.role === "coach").map((o) => (
        <Members key={o.id} org={o} onError={setError} onNotice={setNotice} />
      ))}
    </div>
  );
}

function Members({ org, onError, onNotice }: { org: Org; onError: (s: string) => void; onNotice: (s: string) => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const [members, setMembers] = useState<Member[] | null>(null);
  const owner = org.role === "owner";
  const load = () => api<Member[]>(`/api/orgs/${org.id}/members`).then(setMembers, (e) => onError(errorText(i18n, e)));
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [org.id]);

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await api(`/api/orgs/${org.id}/members`, {
      method: "POST",
      body: JSON.stringify({ email: f.get("email"), name: f.get("name"), password: f.get("password"), role: f.get("role") }),
    }).then(() => {
      e.currentTarget.reset();
      onNotice(t("settings.added"));
      load();
    }, (err) => onError(errorText(i18n, err)));
  }
  async function setRole(userId: string, role: string) {
    await api(`/api/orgs/${org.id}/members/${userId}`, { method: "PATCH", body: JSON.stringify({ role }) }).then(load, (e) => onError(errorText(i18n, e)));
  }
  async function remove(userId: string) {
    if (!window.confirm(t("settings.confirmRemove"))) return;
    await api(`/api/orgs/${org.id}/members/${userId}`, { method: "DELETE" }).then(load, (e) => onError(errorText(i18n, e)));
  }
  async function reset(userId: string) {
    const password = window.prompt(t("settings.tempPasswordPrompt")) ?? "";
    if (password.length < 8) return;
    await api(`/api/orgs/${org.id}/members/${userId}/password`, { method: "POST", body: JSON.stringify({ password }) }).then(
      () => onNotice(t("settings.resetDone")),
      (e) => onError(errorText(i18n, e)),
    );
  }

  return (
    <section className="card space-y-3 text-sm">
      <h2 className="font-semibold">
        {t("settings.members")} · {org.name}
      </h2>
      <table className="w-full">
        <tbody>
          {members?.map((m) => (
            <tr key={m.userId} className="border-t border-white/5">
              <td className="td">
                {m.name} <span className="text-slate-500">{m.email}</span>
              </td>
              <td className="td">
                <select className="input" value={m.role} disabled={!owner} onChange={(e) => setRole(m.userId, e.target.value)}>
                  {ORG_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {t(`roles.org.${r}`)}
                    </option>
                  ))}
                </select>
              </td>
              <td className="td whitespace-nowrap text-right">
                {owner && (
                  <>
                    <button className="btn-ghost mr-1 px-2 py-0.5 text-xs" onClick={() => reset(m.userId)}>
                      {t("settings.resetPassword")}
                    </button>
                    <button className="btn-ghost px-2 py-0.5 text-xs text-rose-300" onClick={() => remove(m.userId)}>
                      {t("settings.remove")}
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {owner && (
        <form onSubmit={add} className="flex flex-wrap items-end gap-2">
          <input name="name" placeholder={t("auth.name")} className="input" />
          <input name="email" type="email" required placeholder={t("auth.email")} className="input" />
          <input name="password" type="text" minLength={8} placeholder={t("settings.tempPassword")} className="input" />
          <select name="role" className="input" defaultValue="analyst">
            {ORG_ROLES.map((r) => (
              <option key={r} value={r}>
                {t(`roles.org.${r}`)}
              </option>
            ))}
          </select>
          <button className="btn">{t("settings.addMember")}</button>
        </form>
      )}
    </section>
  );
}
