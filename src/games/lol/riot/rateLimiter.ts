// FIFO request queue with multiple sliding windows (e.g. 20/1s + 100/120s)
// and a global pause used when Riot answers 429 with Retry-After.

export interface RateWindow {
  count: number;
  windowMs: number;
}

export function parseRateLimits(spec: string | undefined): RateWindow[] {
  const fallback = "20:1,100:120";
  const parsed = (spec || fallback)
    .split(",")
    .map((p) => p.trim().split(":").map(Number))
    .filter(([c, s]) => Number.isFinite(c) && Number.isFinite(s) && c > 0 && s > 0)
    .map(([c, s]) => ({ count: c, windowMs: s * 1000 }));
  return parsed.length ? parsed : parseRateLimits(fallback);
}

type Clock = { now(): number; sleep(ms: number): Promise<void> };
const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

export class RateLimiter {
  private stamps: number[][];
  private chain: Promise<void> = Promise.resolve();
  private blockedUntil = 0;

  constructor(
    private windows: RateWindow[],
    private clock: Clock = realClock,
    /** Small safety margin so we never hit the exact edge of a window. */
    private marginMs = 50,
  ) {
    this.stamps = windows.map(() => []);
  }

  /** Resolves when a request may be sent. Callers are served in FIFO order. */
  acquire(): Promise<void> {
    const next = this.chain.then(() => this.waitForSlot());
    // keep the chain alive even if a waiter throws
    this.chain = next.catch(() => undefined);
    return next;
  }

  /** Block all requests for `ms` (used on 429 Retry-After). */
  pauseFor(ms: number) {
    this.blockedUntil = Math.max(this.blockedUntil, this.clock.now() + ms);
  }

  get pendingPauseMs() {
    return Math.max(0, this.blockedUntil - this.clock.now());
  }

  private async waitForSlot(): Promise<void> {
    for (;;) {
      const now = this.clock.now();
      if (now < this.blockedUntil) {
        await this.clock.sleep(this.blockedUntil - now);
        continue;
      }
      let waitMs = 0;
      this.windows.forEach((w, i) => {
        const s = this.stamps[i];
        while (s.length && s[0] <= now - w.windowMs) s.shift();
        if (s.length >= w.count) waitMs = Math.max(waitMs, s[0] + w.windowMs - now + this.marginMs);
      });
      if (waitMs > 0) {
        await this.clock.sleep(waitMs);
        continue;
      }
      this.stamps.forEach((s) => s.push(now));
      return;
    }
  }
}
