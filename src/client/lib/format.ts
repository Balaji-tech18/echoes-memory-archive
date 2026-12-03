import { formatMemoryDate, formatMemoryDateShort, type MemoryDate } from '#shared/memory-date.ts';

export const LOCALE = typeof navigator !== 'undefined' ? navigator.language || 'en-GB' : 'en-GB';

export const dateLabel = (d: MemoryDate) => formatMemoryDate(d, LOCALE);
export const dateLabelShort = (d: MemoryDate) => formatMemoryDateShort(d, LOCALE);

export function formatDuration(ms: number | null | undefined): string {
  if (!ms || ms < 0) return '0:00';
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

/** "3 December 2026" for timestamps such as "date added" (never used for memory dates). */
export function formatTimestamp(iso: string): string {
  return new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
}

/** "4 December 2026 at 23:14" for moments such as a demo archive's expiry (never memory dates). */
export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso));
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
