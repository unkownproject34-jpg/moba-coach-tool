"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useI18n } from "@/i18n";
import { signIn, signUp } from "@/lib/auth-client";

function safeNext(raw: string | null) {
  return raw && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
}

export function AuthForm({ mode, inviteRequired = false }: { mode: "login" | "signup"; inviteRequired?: boolean }) {
  const { t } = useI18n();
  const next = safeNext(useSearchParams().get("next"));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "").trim();
    const password = String(f.get("password") ?? "");
    setBusy(true);
    setError(null);
    const res =
      mode === "login"
        ? await signIn.email({ email, password })
        : await signUp.email({
            email,
            password,
            name: String(f.get("name") ?? "").trim() || email,
            ...(inviteRequired ? { inviteCode: String(f.get("inviteCode") ?? "").trim() } : {}),
          });
    setBusy(false);
    if (res.error) {
      const inviteProblem = res.error.message === "INVITE_REQUIRED" || res.error.message === "INVITE_INVALID";
      setError(
        res.error.status === 429
          ? t("auth.rateLimited")
          : mode === "login"
            ? t("auth.badLogin")
            : inviteProblem
              ? t("invite.invalid")
              : t("auth.signupFailed"),
      );
      return;
    }
    window.location.assign(next);
  }

  return (
    <form onSubmit={submit} className="card mx-auto mt-10 max-w-sm space-y-3">
      <h1 className="text-xl font-semibold">{mode === "login" ? t("auth.loginTitle") : t("auth.signupTitle")}</h1>
      {mode === "signup" && (
        <label className="block text-sm">
          <span className="mb-1 block text-slate-400">{t("auth.name")}</span>
          <input name="name" className="input w-full" autoComplete="name" />
        </label>
      )}
      {mode === "signup" && inviteRequired && (
        <label className="block text-sm">
          <span className="mb-1 block text-slate-400">{t("invite.codeLabel")}</span>
          <input name="inviteCode" required autoComplete="off" spellCheck={false} className="input w-full font-mono uppercase" placeholder="XXXX-XXXX-XXXX-XXXX" />
          <span className="mt-1 block text-xs text-slate-500">{t("invite.hint")}</span>
        </label>
      )}
      <label className="block text-sm">
        <span className="mb-1 block text-slate-400">{t("auth.email")}</span>
        <input name="email" type="email" required className="input w-full" autoComplete="email" />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block text-slate-400">{t("auth.password")}</span>
        <input name="password" type="password" required minLength={8} className="input w-full" autoComplete={mode === "login" ? "current-password" : "new-password"} />
      </label>
      {error && <p className="text-sm text-rose-400">{error}</p>}
      <button className="btn w-full justify-center" disabled={busy}>
        {mode === "login" ? t("auth.login") : t("auth.signup")}
      </button>
      <p className="text-center text-xs text-slate-400">
        {mode === "login" ? (
          <>
            {t("auth.noAccount")} <Link href="/signup" className="text-sky-300">{t("auth.signup")}</Link>
          </>
        ) : (
          <>
            {t("auth.haveAccount")} <Link href="/login" className="text-sky-300">{t("auth.login")}</Link>
          </>
        )}
      </p>
    </form>
  );
}
