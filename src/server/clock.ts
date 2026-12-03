// Injected time source, so tests control "now" (testing-guidelines.md: determinism).
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };

/** Today's date in UTC as `YYYY-MM-DD`. */
export function utcToday(clock: Clock): string {
  return clock.now().toISOString().slice(0, 10);
}

export class FakeClock implements Clock {
  private time: number;

  constructor(start: Date | string = '2026-12-01T10:00:00.000Z') {
    this.time = new Date(start).getTime();
  }

  now(): Date {
    return new Date(this.time);
  }

  advance(ms: number): void {
    this.time += ms;
  }

  set(at: Date | string): void {
    this.time = new Date(at).getTime();
  }
}
