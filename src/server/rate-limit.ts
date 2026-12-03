// In-memory fixed-window rate limits (design.md §5.1): registration per IP, sign-in failures per
// email, export per user, search and AI requests per user. One process, so memory is enough.
import type { Clock } from './clock.ts';

interface Window {
  count: number;
  resetAt: number;
}

export interface RateDecision {
  allowed: boolean;
  retryAfterSeconds: number;
}

export class RateLimiter {
  private readonly windows = new Map<string, Window>();
  private readonly clock: Clock;
  private lastSweep = 0;

  constructor(clock: Clock) {
    this.clock = clock;
  }

  private current(key: string): Window | undefined {
    const now = this.clock.now().getTime();
    if (now - this.lastSweep > 60_000) {
      for (const [k, w] of this.windows) if (w.resetAt <= now) this.windows.delete(k);
      this.lastSweep = now;
    }
    const w = this.windows.get(key);
    if (w && w.resetAt <= now) {
      this.windows.delete(key);
      return undefined;
    }
    return w;
  }

  private decision(w: Window | undefined, limit: number): RateDecision {
    if (!w || w.count < limit) return { allowed: true, retryAfterSeconds: 0 };
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((w.resetAt - this.clock.now().getTime()) / 1000)) };
  }

  /** Counts an attempt and says whether it is within the limit (the attempt itself counts). */
  hit(key: string, limit: number, windowMs: number): RateDecision {
    const now = this.clock.now().getTime();
    const w = this.current(key) ?? { count: 0, resetAt: now + windowMs };
    w.count += 1;
    this.windows.set(key, w);
    return w.count > limit ? this.decision({ ...w, count: limit }, limit) : { allowed: true, retryAfterSeconds: 0 };
  }

  /** Whether `limit` attempts have already been recorded in the current window. */
  check(key: string, limit: number): RateDecision {
    return this.decision(this.current(key), limit);
  }

  /** Records an attempt without deciding (for counting failures). */
  record(key: string, windowMs: number): void {
    const now = this.clock.now().getTime();
    const w = this.current(key) ?? { count: 0, resetAt: now + windowMs };
    w.count += 1;
    this.windows.set(key, w);
  }

  reset(key: string): void {
    this.windows.delete(key);
  }
}
