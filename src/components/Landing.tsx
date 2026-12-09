"use client";

// Public landing page for logged-out visitors. Says what the tool does, shows fixture-only screenshots,
// and explains invite-only access. Contact address comes from CONTACT_EMAIL (server side, passed in).

import Link from "next/link";
import { useI18n } from "@/i18n";

const SHOTS = [
  { src: "/landing/comp-lab-input.png", key: "landing.shots.compLab" },
  { src: "/landing/builder.png", key: "landing.shots.builder" },
  { src: "/landing/draft-board.png", key: "landing.shots.draft" },
] as const;

export function Landing({ contact }: { contact: string }) {
  const { t } = useI18n();
  return (
    <main className="mx-auto max-w-5xl space-y-10 p-6">
      <section className="space-y-4 pt-6">
        <h1 className="text-3xl font-semibold">{t("landing.title")}</h1>
        <p className="max-w-2xl text-slate-300">{t("landing.tagline")}</p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-400">
          <li>{t("landing.points.players")}</li>
          <li>{t("landing.points.comps")}</li>
          <li>{t("landing.points.anonymous")}</li>
        </ul>
      </section>

      <section className="card space-y-3">
        <h2 className="font-semibold">{t("landing.inviteOnly")}</h2>
        {contact ? (
          <p className="text-sm text-slate-300">
            {t("landing.contact")} <a className="text-sky-300" href={`mailto:${contact}`}>{contact}</a>
          </p>
        ) : (
          <p className="text-sm text-slate-300">{t("landing.noContact")}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Link className="btn" href="/login">{t("landing.login")}</Link>
          <Link className="btn-ghost" href="/signup">{t("landing.hasInvite")}</Link>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-semibold">{t("landing.shots.title")}</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {SHOTS.map((s) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={s.src} src={s.src} alt={t(s.key)} className="rounded-lg border border-slate-800" />
          ))}
        </div>
      </section>

      <footer className="flex gap-4 text-sm text-slate-500">
        <Link href="/privacy" className="hover:text-slate-300">{t("landing.privacy")}</Link>
        <Link href="/terms" className="hover:text-slate-300">{t("landing.terms")}</Link>
      </footer>
    </main>
  );
}
