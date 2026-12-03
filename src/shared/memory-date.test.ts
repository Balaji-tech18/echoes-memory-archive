import { fc, test } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';
import { daysInMonth, formatMemoryDate, formatMemoryDateShort, memoryDateToInput, normalizeMemoryDate, parseIsoDate, type MemoryDateInput } from './memory-date.ts';

const TODAY = '2026-12-01';
fc.configureGlobal({ numRuns: 200 });

const ok = (input: MemoryDateInput) => {
  const r = normalizeMemoryDate(input, TODAY);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.value;
};

describe('normalizeMemoryDate (Req 5.2, 29.2–29.3)', () => {
  it('stores each precision as its full calendar interval', () => {
    expect(ok({ precision: 'day', year: 1994, month: 3, day: 12 })).toMatchObject({ start: '1994-03-12', end: '1994-03-12' });
    expect(ok({ precision: 'month', year: 1996, month: 2 })).toMatchObject({ start: '1996-02-01', end: '1996-02-29' });
    expect(ok({ precision: 'month', year: 1900, month: 2 })).toMatchObject({ end: '1900-02-28' });
    expect(ok({ precision: 'month', year: 2000, month: 2 })).toMatchObject({ end: '2000-02-29' });
    expect(ok({ precision: 'year', year: 1994 })).toMatchObject({ start: '1994-01-01', end: '1994-12-31' });
    expect(ok({ precision: 'decade', decade: 1990 })).toMatchObject({ start: '1990-01-01', end: '1999-12-31' });
    expect(ok({ precision: 'range', rangeStart: '1994-06-01', rangeEnd: '1995-01-15' })).toMatchObject({ start: '1994-06-01', end: '1995-01-15' });
    expect(ok({ precision: 'unknown', approximate: true, note: 'long ago' })).toEqual({ precision: 'unknown', start: null, end: null, approximate: false, note: 'long ago' });
  });

  it('rejects impossible days, future dates and years before 1000 with field errors', () => {
    const errors = (input: MemoryDateInput) => {
      const r = normalizeMemoryDate(input, TODAY);
      return r.ok ? null : Object.keys(r.errors);
    };
    expect(errors({ precision: 'day', year: 1994, month: 4, day: 31 })).toEqual(['date.day']);
    expect(errors({ precision: 'day', year: 2026, month: 12, day: 2 })).toEqual(['date.day']);
    expect(errors({ precision: 'year', year: 2027 })).toEqual(['date.year']);
    expect(errors({ precision: 'year', year: 999 })).toEqual(['date.year']);
    expect(errors({ precision: 'decade', decade: 1995 })).toEqual(['date.decade']);
    expect(errors({ precision: 'range', rangeStart: '1995-01-01', rangeEnd: '1994-01-01' })).toEqual(['date.rangeEnd']);
    expect(errors({ precision: 'range', rangeStart: '1995-01-01', rangeEnd: '2027-01-01' })).toEqual(['date.rangeEnd']);
    expect(errors({ precision: 'month', year: 2026, month: 12 })).toBeNull();
    expect(errors({ precision: 'year', year: 2026 })).toBeNull();
  });

  it('keeps the approximate flag and note, and never invents precision', () => {
    expect(ok({ precision: 'year', year: 1994, approximate: true, note: ' the summer I turned ten ' })).toEqual({ precision: 'year', start: '1994-01-01', end: '1994-12-31', approximate: true, note: 'the summer I turned ten' });
  });
});

const dateInputs = fc.oneof(
  fc.record({ precision: fc.constant('day' as const), year: fc.integer({ min: 1000, max: 2025 }), month: fc.integer({ min: 1, max: 12 }), day: fc.integer({ min: 1, max: 31 }), approximate: fc.boolean() }).map((d) => ({ ...d, day: Math.min(d.day, daysInMonth(d.year, d.month)) })),
  fc.record({ precision: fc.constant('month' as const), year: fc.integer({ min: 1000, max: 2025 }), month: fc.integer({ min: 1, max: 12 }), approximate: fc.boolean() }),
  fc.record({ precision: fc.constant('year' as const), year: fc.integer({ min: 1000, max: 2026 }), approximate: fc.boolean() }),
  fc.record({ precision: fc.constant('decade' as const), decade: fc.integer({ min: 100, max: 202 }).map((d) => d * 10), approximate: fc.boolean() }),
  fc.tuple(fc.integer({ min: 1000, max: 2025 }), fc.integer({ min: 0, max: 4000 }), fc.integer({ min: 0, max: 4000 })).map(([y, a, b]) => {
    const base = Date.UTC(y, 0, 1);
    const start = new Date(base + Math.min(a, b) * 86400000).toISOString().slice(0, 10);
    const end = new Date(base + Math.max(a, b) * 86400000).toISOString().slice(0, 10);
    return { precision: 'range' as const, rangeStart: start, rangeEnd: end > TODAY ? TODAY : end, approximate: false };
  }),
);

describe('properties', () => {
  test.prop([dateInputs])('P1: start ≤ end, the interval covers exactly the stated unit, and formatting shows no finer component', (input) => {
    const r = normalizeMemoryDate(input, TODAY);
    if (!r.ok) return; // e.g. a decade after today
    const d = r.value;
    expect(d.start && d.end && d.start <= d.end).toBe(true);
    const s = parseIsoDate(d.start ?? '');
    const e = parseIsoDate(d.end ?? '');
    expect(s && e).toBeTruthy();
    if (!s || !e) return;
    const text = formatMemoryDate(d, 'en-GB');
    switch (input.precision) {
      case 'day':
        expect(d.start).toBe(d.end);
        break;
      case 'month':
        expect([s.day, e.day, s.month === e.month]).toEqual([1, daysInMonth(e.year, e.month), true]);
        expect(text).not.toMatch(/\b\d{1,2}\s+\w+\s+\d{4}/);
        break;
      case 'year':
        expect([s.month, s.day, e.month, e.day, s.year === e.year]).toEqual([1, 1, 12, 31, true]);
        expect(text.replace(/^around /, '')).toBe(String(s.year));
        break;
      case 'decade':
        expect([s.year % 10, e.year - s.year]).toEqual([0, 9]);
        expect(text.replace(/^around /, '')).toBe(`${s.year}s`);
        break;
      case 'range':
        expect([d.start, d.end]).toEqual([input.rangeStart, input.rangeEnd]);
        break;
    }
  });

  test.prop([dateInputs])('P2: normalizing the input derived from a normalized date gives the same date', (input) => {
    const r = normalizeMemoryDate(input, TODAY);
    if (!r.ok) return;
    const again = normalizeMemoryDate(memoryDateToInput(r.value), TODAY);
    expect(again.ok && again.value).toEqual(r.value);
  });
});

describe('formatMemoryDate (Req 29.4)', () => {
  it('formats at the stored precision in two locales', () => {
    expect(formatMemoryDate(ok({ precision: 'day', year: 1994, month: 3, day: 12 }), 'en-GB')).toBe('12 March 1994');
    expect(formatMemoryDate(ok({ precision: 'day', year: 1994, month: 3, day: 12 }), 'en-US')).toBe('March 12, 1994');
    expect(formatMemoryDate(ok({ precision: 'month', year: 1994, month: 3 }), 'en-GB')).toBe('March 1994');
    expect(formatMemoryDate(ok({ precision: 'year', year: 1994, approximate: true }), 'en-GB')).toBe('around 1994');
    expect(formatMemoryDate(ok({ precision: 'decade', decade: 1990 }), 'en-GB')).toBe('1990s');
    expect(formatMemoryDate(ok({ precision: 'range', rangeStart: '1994-01-01', rangeEnd: '1996-12-31' }), 'en-GB')).toBe('1994–1996');
    expect(formatMemoryDate(ok({ precision: 'unknown' }), 'en-GB')).toBe('Undated');
    expect(formatMemoryDateShort(ok({ precision: 'year', year: 1994, approximate: true }), 'en-GB')).toBe('c. 1994');
  });

  it('handles years before 1900 and leap days', () => {
    expect(formatMemoryDate(ok({ precision: 'day', year: 1066, month: 10, day: 14 }), 'en-GB')).toBe('14 October 1066');
    expect(formatMemoryDate(ok({ precision: 'day', year: 2000, month: 2, day: 29 }), 'en-GB')).toBe('29 February 2000');
  });
});
