import type { Metadata } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import { I18nProvider } from "@/i18n";
import { tr } from "@/i18n/tr";
import { NotificationBell } from "@/components/NotificationBell";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin", "latin-ext"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: tr.app.title,
  description: tr.app.subtitle,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="tr" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <I18nProvider locale="tr">
          <header className="border-b border-white/10 print:hidden">
            <div className="mx-auto flex max-w-7xl items-baseline gap-3 px-4 py-3">
              <Link href="/" className="text-lg font-semibold tracking-tight">
                {tr.app.title}
              </Link>
              <span className="text-sm text-slate-400">{tr.app.subtitle}</span>
              <div className="ml-auto flex gap-4 text-sm text-slate-400 print:hidden">
                <Link href="/champions" className="hover:text-slate-200">{tr.nav.champions}</Link>
                <NotificationBell />
                <Link href="/settings" className="hover:text-slate-200">{tr.nav.settings}</Link>
              </div>
            </div>
          </header>
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">{children}</main>
          <footer className="border-t border-white/10 px-4 py-4 text-xs text-slate-500 print:hidden">
            <div className="mx-auto flex max-w-7xl gap-4">
              <Link href="/privacy" className="hover:text-slate-300">{tr.legal.footer.privacy}</Link>
              <Link href="/terms" className="hover:text-slate-300">{tr.legal.footer.terms}</Link>
            </div>
          </footer>
        </I18nProvider>
      </body>
    </html>
  );
}
