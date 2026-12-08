"use client";
// Tiny i18n: dictionaries + t("a.b", {var}) + locale-aware number/date formatting.

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { tr, type Dictionary } from "./tr";
import { en } from "./en";

export const dictionaries = { tr, en } satisfies Record<string, Dictionary>;
export type Locale = keyof typeof dictionaries;
export const DEFAULT_LOCALE: Locale = "tr";
const intlLocale: Record<Locale, string> = { tr: "tr-TR", en: "en-GB" };

export function translate(dict: Dictionary, key: string, vars?: Record<string, string | number>): string {
  const val = key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], dict);
  if (typeof val !== "string") return key;
  return vars ? val.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`)) : val;
}

function makeApi(locale: Locale) {
  const dict = dictionaries[locale];
  const L = intlLocale[locale];
  return {
    locale,
    t: (key: string, vars?: Record<string, string | number>) => translate(dict, key, vars),
    num: (v: number | null | undefined, digits = 1) =>
      v === null || v === undefined || !isFinite(v)
        ? "–"
        : v.toLocaleString(L, { minimumFractionDigits: digits, maximumFractionDigits: digits }),
    pct: (v: number | null | undefined, digits = 0) =>
      v === null || v === undefined || !isFinite(v)
        ? "–"
        : v.toLocaleString(L, { style: "percent", maximumFractionDigits: digits }),
    date: (d: string | Date, opts: Intl.DateTimeFormatOptions = { day: "2-digit", month: "short" }) =>
      new Date(d).toLocaleDateString(L, { timeZone: "Europe/Istanbul", ...opts }),
    dateTime: (d: string | Date) =>
      new Date(d).toLocaleString(L, { timeZone: "Europe/Istanbul", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }),
    mmss: (ms: number | null | undefined) => {
      if (ms === null || ms === undefined) return "–";
      const s = Math.round(ms / 1000);
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    },
  };
}

export type I18n = ReturnType<typeof makeApi>;
const Ctx = createContext<I18n>(makeApi(DEFAULT_LOCALE));

export function I18nProvider({ locale = DEFAULT_LOCALE, children }: { locale?: Locale; children: ReactNode }) {
  const api = useMemo(() => makeApi(locale), [locale]);
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

export function useI18n() {
  return useContext(Ctx);
}
