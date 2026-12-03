// Memory dates (design.md §6.6, Req 5.2–5.3, 29.1–29.4). A memory date says when the remembered
// event happened, at the precision the person gave. It is never derived from an upload time.
// Pure integer calendar arithmetic: no Date objects, so no time-zone surprises.
import type { FieldErrors, Result } from './errors.ts';
import { LIMITS } from './limits.ts';
import type { DatePrecision } from './vocab.ts';

export interface MemoryDateInput {
  precision: DatePrecision;
  year?: number | null | undefined;
  month?: number | null | undefined;
  day?: number | null | undefined;
  decade?: number | null | undefined;
  rangeStart?: string | null | undefined;
  rangeEnd?: string | null | undefined;
  approximate?: boolean | undefined;
  note?: string | null | undefined;
}

export interface MemoryDate {
  precision: DatePrecision;
  /** Inclusive ISO date `YYYY-MM-DD`, or null when undated. */
  start: string | null;
  end: string | null;
  approximate: boolean;
  note: string | null;
}

export const UNDATED: MemoryDate = { precision: 'unknown', start: null, end: null, approximate: false, note: null };

export interface CalendarDay {
  year: number;
  month: number;
  day: number;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

const pad = (n: number, width: number) => String(n).padStart(width, '0');

export function isoDate(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** Parses a real calendar day in `YYYY-MM-DD` form; rejects impossible days such as 1994-04-31. */
export function parseIsoDate(value: string): CalendarDay | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

function addError(errors: FieldErrors, field: string, message: string): void {
  (errors[field] ??= []).push(message);
}

function cleanNote(note: string | null | undefined, errors: FieldErrors): string | null {
  const trimmed = (note ?? '').trim();
  if (trimmed.length > LIMITS.dateNote.max) addError(errors, 'date.note', `Keep the note to ${LIMITS.dateNote.max} characters or fewer.`);
  return trimmed === '' ? null : trimmed;
}

/**
 * Validates a date the person entered and stores it as a precision plus an inclusive interval.
 * `today` is the person's local date (`YYYY-MM-DD`). A date may not start after today or before
 * the year 1000 (Req 29.2). A typed range may not end after today.
 */
export function normalizeMemoryDate(input: MemoryDateInput, today: string): Result<MemoryDate> {
  const errors: FieldErrors = {};
  const now = parseIsoDate(today);
  if (!now) return { ok: false, errors: { date: ['Today’s date could not be read.'] } };
  const note = cleanNote(input.note, errors);
  const approximate = input.precision === 'unknown' ? false : Boolean(input.approximate);
  const yearError = `Enter a year between ${LIMITS.minYear} and ${now.year}.`;
  const validYear = (year: number | null | undefined, field: string): year is number => {
    if (year === null || year === undefined || !Number.isInteger(year)) {
      addError(errors, field, 'Enter a year.');
      return false;
    }
    if (year < LIMITS.minYear || year > now.year) {
      addError(errors, field, yearError);
      return false;
    }
    return true;
  };
  const validMonth = (year: number, month: number | null | undefined): month is number => {
    if (month === null || month === undefined || !Number.isInteger(month) || month < 1 || month > 12) {
      addError(errors, 'date.month', 'Choose a month.');
      return false;
    }
    if (year === now.year && month > now.month) {
      addError(errors, 'date.month', 'That month hasn’t happened yet.');
      return false;
    }
    return true;
  };

  let start: string | null = null;
  let end: string | null = null;
  switch (input.precision) {
    case 'unknown':
      break;
    case 'day': {
      if (!validYear(input.year, 'date.year') || !validMonth(input.year, input.month)) break;
      const { year, month } = { year: input.year, month: input.month };
      const day = input.day;
      if (day === null || day === undefined || !Number.isInteger(day) || day < 1 || day > daysInMonth(year, month)) {
        addError(errors, 'date.day', `That month has ${daysInMonth(year, month)} days.`);
        break;
      }
      const iso = isoDate(year, month, day);
      if (iso > today) {
        addError(errors, 'date.day', 'That day hasn’t happened yet.');
        break;
      }
      start = end = iso;
      break;
    }
    case 'month': {
      if (!validYear(input.year, 'date.year') || !validMonth(input.year, input.month)) break;
      start = isoDate(input.year, input.month, 1);
      end = isoDate(input.year, input.month, daysInMonth(input.year, input.month));
      break;
    }
    case 'year': {
      if (!validYear(input.year, 'date.year')) break;
      start = isoDate(input.year, 1, 1);
      end = isoDate(input.year, 12, 31);
      break;
    }
    case 'decade': {
      const decade = input.decade;
      if (decade === null || decade === undefined || !Number.isInteger(decade) || decade % 10 !== 0) {
        addError(errors, 'date.decade', 'Choose a decade, such as 1990.');
        break;
      }
      if (decade < LIMITS.minYear || decade > now.year) {
        addError(errors, 'date.decade', `Choose a decade between ${LIMITS.minYear} and ${now.year - (now.year % 10)}.`);
        break;
      }
      start = isoDate(decade, 1, 1);
      end = isoDate(decade + 9, 12, 31);
      break;
    }
    case 'range': {
      const from = input.rangeStart ? parseIsoDate(input.rangeStart) : null;
      const to = input.rangeEnd ? parseIsoDate(input.rangeEnd) : null;
      if (!from) addError(errors, 'date.rangeStart', 'Enter the first day of the period.');
      if (!to) addError(errors, 'date.rangeEnd', 'Enter the last day of the period.');
      if (!from || !to || !input.rangeStart || !input.rangeEnd) break;
      if (from.year < LIMITS.minYear) {
        addError(errors, 'date.rangeStart', yearError);
        break;
      }
      if (input.rangeEnd > today) {
        addError(errors, 'date.rangeEnd', 'The period can’t end in the future.');
        break;
      }
      if (input.rangeStart > input.rangeEnd) {
        addError(errors, 'date.rangeEnd', 'The last day must come after the first day.');
        break;
      }
      start = input.rangeStart;
      end = input.rangeEnd;
      break;
    }
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: { precision: input.precision, start, end, approximate, note } };
}

/** The input that produces this date again; used for editing forms (P2: round trip). */
export function memoryDateToInput(date: MemoryDate): MemoryDateInput {
  const base = { approximate: date.approximate, note: date.note };
  const s = date.start ? parseIsoDate(date.start) : null;
  if (!s || date.precision === 'unknown') return { precision: 'unknown', note: date.note };
  switch (date.precision) {
    case 'day':
      return { ...base, precision: 'day', year: s.year, month: s.month, day: s.day };
    case 'month':
      return { ...base, precision: 'month', year: s.year, month: s.month };
    case 'year':
      return { ...base, precision: 'year', year: s.year };
    case 'decade':
      return { ...base, precision: 'decade', decade: s.year - (s.year % 10) };
    case 'range':
      return { ...base, precision: 'range', rangeStart: date.start, rangeEnd: date.end };
  }
}

function utcDate(iso: string): Date {
  const d = parseIsoDate(iso);
  return d ? new Date(Date.UTC(d.year, d.month - 1, d.day, 12)) : new Date(NaN);
}

const ALIGNED = {
  year: (s: CalendarDay, e: CalendarDay) => s.month === 1 && s.day === 1 && e.month === 12 && e.day === 31,
  month: (s: CalendarDay, e: CalendarDay) => s.day === 1 && e.day === daysInMonth(e.year, e.month),
};

/**
 * Formats a date at exactly its stored precision for the reader's locale (Req 29.4): never shows a
 * day or month the person didn't give. Examples (en-GB): "12 March 1994", "March 1994", "1994",
 * "1990s", "around 1994", "Undated".
 */
export function formatMemoryDate(date: MemoryDate, locale = 'en-GB', options: { approximateWord?: string } = {}): string {
  if (date.precision === 'unknown' || !date.start || !date.end) return 'Undated';
  const s = parseIsoDate(date.start);
  const e = parseIsoDate(date.end);
  if (!s || !e) return 'Undated';
  const utc = { timeZone: 'UTC' } as const;
  let text: string;
  switch (date.precision) {
    case 'day':
      text = new Intl.DateTimeFormat(locale, { ...utc, day: 'numeric', month: 'long', year: 'numeric' }).format(utcDate(date.start));
      break;
    case 'month':
      text = new Intl.DateTimeFormat(locale, { ...utc, month: 'long', year: 'numeric' }).format(utcDate(date.start));
      break;
    case 'year':
      text = String(s.year);
      break;
    case 'decade':
      text = `${s.year}s`;
      break;
    case 'range': {
      if (ALIGNED.year(s, e)) text = s.year === e.year ? String(s.year) : `${s.year}–${e.year}`;
      else {
        const opts: Intl.DateTimeFormatOptions = ALIGNED.month(s, e)
          ? { ...utc, month: 'long', year: 'numeric' }
          : { ...utc, day: 'numeric', month: 'short', year: 'numeric' };
        text = new Intl.DateTimeFormat(locale, opts).formatRange(utcDate(date.start), utcDate(date.end));
      }
      break;
    }
  }
  return date.approximate ? `${options.approximateWord ?? 'around'} ${text}` : text;
}

/** A compact label for cards and the timeline: "c. 1994", "Mar 1994", "1990s". */
export function formatMemoryDateShort(date: MemoryDate, locale = 'en-GB'): string {
  if (date.precision === 'day' && date.start) {
    const text = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(utcDate(date.start));
    return date.approximate ? `c. ${text}` : text;
  }
  if (date.precision === 'month' && date.start) {
    const text = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', month: 'short', year: 'numeric' }).format(utcDate(date.start));
    return date.approximate ? `c. ${text}` : text;
  }
  return formatMemoryDate(date, locale, { approximateWord: 'c.' });
}

/** True when two intervals share at least one day. Undated memories overlap nothing. */
export function overlaps(date: Pick<MemoryDate, 'start' | 'end'>, from: string, to: string): boolean {
  return date.start !== null && date.end !== null && date.start <= to && date.end >= from;
}

/** A date the speaker mentioned, as extracted with a precision (Req 17.3), turned into an input. */
export function extractedDateToInput(d: {
  year: number | null;
  month: number | null;
  day: number | null;
  precision: 'day' | 'month' | 'year' | 'decade' | 'unknown';
  approximate: boolean;
}): MemoryDateInput | null {
  if (d.precision === 'unknown' || d.year === null) return null;
  switch (d.precision) {
    case 'day':
      return d.month && d.day ? { precision: 'day', year: d.year, month: d.month, day: d.day, approximate: d.approximate } : null;
    case 'month':
      return d.month ? { precision: 'month', year: d.year, month: d.month, approximate: d.approximate } : null;
    case 'year':
      return { precision: 'year', year: d.year, approximate: d.approximate };
    case 'decade':
      return { precision: 'decade', decade: d.year - (d.year % 10), approximate: d.approximate };
  }
}

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;
