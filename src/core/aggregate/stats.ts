// Pure statistics for the aggregate dataset: Wilson intervals, minimum sample, patch windows.

export interface RateStat {
  n: number;
  wins: number;
  /** Observed win rate (0-1), null when n = 0. */
  rate: number | null;
  /** 95% Wilson score interval, null when n = 0. */
  low: number | null;
  high: number | null;
  /** True when n is below the minimum: the caller hides the value and says "not enough data". */
  hidden: boolean;
}

/** Wilson score interval. z = 1.96 gives a 95% interval; it stays inside [0, 1] for small samples. */
export function wilson(wins: number, n: number, z = 1.96): { rate: number | null; low: number | null; high: number | null } {
  if (n <= 0) return { rate: null, low: null, high: null };
  const p = wins / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return { rate: p, low: Math.max(0, center - half), high: Math.min(1, center + half) };
}

/** A win rate with its interval; hidden when the sample is below `minSample`. */
export function rateStat(wins: number, n: number, minSample: number): RateStat {
  const w = wilson(wins, n);
  const hidden = n < minSample;
  return { n, wins, rate: w.rate, low: w.low, high: w.high, hidden };
}

/** "16.23.1" -> "16.23". Anything without a major.minor is "" (not counted as a patch). */
export function patchOf(gameVersion: string): string {
  const m = /^(\d+)\.(\d+)/.exec(gameVersion.trim());
  return m ? `${m[1]}.${m[2]}` : "";
}

/** Numeric patch order: 16.9 < 16.10. Newest first when sorted descending. */
export function comparePatch(a: string, b: string): number {
  const [a1, a2] = a.split(".").map(Number);
  const [b1, b2] = b.split(".").map(Number);
  return a1 - b1 || a2 - b2;
}

/**
 * Patches a stats view uses. Without an explicit filter: the newest `count` patches present in the
 * dataset (default: current + previous). An explicit filter keeps only the listed patches that exist.
 */
export function patchWindow(available: string[], opts: { count?: number; only?: string[] } = {}): string[] {
  const present = [...new Set(available.filter(Boolean))].sort(comparePatch).reverse();
  if (opts.only && opts.only.length) return present.filter((p) => opts.only!.includes(p));
  return present.slice(0, opts.count ?? 2);
}

/** Human-readable source line: "Based on N similar high-elo games, patches X–Y". */
export function sourceLine(n: number, patches: string[]): string {
  if (!patches.length) return `Based on ${n} high-elo games`;
  const sorted = [...patches].sort(comparePatch);
  const range = sorted[0] === sorted[sorted.length - 1] ? sorted[0] : `${sorted[0]}–${sorted[sorted.length - 1]}`;
  return `Based on ${n} high-elo games, patch ${range}`;
}
