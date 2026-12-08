"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useI18n, type I18n } from "@/i18n";

// ---- API helpers ------------------------------------------------------------

export interface ApiErrorBody {
  error: string;
  indexes?: number[];
}

export class ApiError extends Error {
  constructor(public body: ApiErrorBody) {
    super(body.error);
  }
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  if (res.status === 204) return undefined as T;
  if (res.status === 401 && typeof window !== "undefined" && !window.location.pathname.startsWith("/login") && !window.location.pathname.startsWith("/signup")) {
    window.location.assign(`/login?next=${encodeURIComponent(window.location.pathname)}`);
  }
  const body = await res.json().catch(() => ({ error: "generic" }));
  if (!res.ok) throw new ApiError(body as ApiErrorBody);
  return body as T;
}

export function errorText(i18n: I18n, e: unknown, list?: string): string {
  const code = e instanceof ApiError ? e.body.error : "generic";
  const msg = i18n.t(`errors.${code}`, { list: list ?? "" });
  return msg === `errors.${code}` ? i18n.t("errors.generic") : msg;
}

// ---- Champion meta (names in Turkish + icons from Data Dragon) ---------------

interface ChampMeta {
  iconBase: string | null;
  names: Record<string, string>;
  ids: Record<string, string>;
}
const MetaCtx = createContext<ChampMeta>({ iconBase: null, names: {}, ids: {} });

export function ChampionMetaProvider({ children }: { children: ReactNode }) {
  const [meta, setMeta] = useState<ChampMeta>({ iconBase: null, names: {}, ids: {} });
  useEffect(() => {
    api<ChampMeta>("/api/meta").then(setMeta, () => undefined);
  }, []);
  return <MetaCtx.Provider value={meta}>{children}</MetaCtx.Provider>;
}

export function useChampionName() {
  const meta = useContext(MetaCtx);
  return (key: string) => meta.names[key.toLowerCase()] ?? key;
}

export function useChampionList() {
  const meta = useContext(MetaCtx);
  return Object.entries(meta.names)
    .map(([k, name]) => ({ key: meta.ids[k] ?? k, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "tr"));
}

export function Champion({ characterKey, size = 24, showName = true }: { characterKey: string; size?: number; showName?: boolean }) {
  const meta = useContext(MetaCtx);
  const id = meta.ids[characterKey.toLowerCase()] ?? characterKey;
  const name = meta.names[characterKey.toLowerCase()] ?? characterKey;
  const [broken, setBroken] = useState(false);
  return (
    <span className="inline-flex items-center gap-2" title={name}>
      {meta.iconBase && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`${meta.iconBase}${id}.png`}
          alt=""
          width={size}
          height={size}
          className="rounded"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="inline-block rounded bg-white/10" style={{ width: size, height: size }} />
      )}
      {showName && <span>{name}</span>}
    </span>
  );
}

// ---- small UI bits ----------------------------------------------------------

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-lg bg-white/[0.04] px-3 py-2">
      <div className="text-xs text-slate-400">{label}</div>
      <div className={`text-lg font-semibold tabular-nums ${tone === "bad" ? "text-rose-400" : tone === "good" ? "text-emerald-400" : ""}`}>
        {value}
      </div>
      {hint && <div className="text-xs text-slate-500">{hint}</div>}
    </div>
  );
}

export function winRateClass(wr: number | null | undefined) {
  if (wr === null || wr === undefined) return "";
  if (wr >= 0.55) return "text-emerald-400";
  if (wr < 0.45) return "text-rose-400";
  return "";
}

export function useLabels() {
  const i18n = useI18n();
  return {
    role: (r: string | null | undefined) => i18n.t(`roles.${r ?? "none"}`),
  };
}
