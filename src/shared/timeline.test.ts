import { fc, test } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';
import { normalizeMemoryDate, type MemoryDateInput } from './memory-date.ts';
import { chapterMembership, finestLevel, GRANULARITIES, groupTimeline, type Granularity, type TimelineGroupable } from './timeline.ts';

fc.configureGlobal({ numRuns: 200 });
const RANK: Record<Granularity, number> = { decade: 0, year: 1, month: 2, day: 3 };

const item = (id: string, input: MemoryDateInput, createdAt = '2026-01-01T00:00:00Z'): TimelineGroupable => {
  const r = normalizeMemoryDate(input, '2026-12-01');
  if (!r.ok) throw new Error('bad date');
  return { id, precision: r.value.precision, start: r.value.start, end: r.value.end, createdAt };
};

describe('groupTimeline (Req 26.1–26.3)', () => {
  it('never places a year-precision memory in a month group, and keeps undated apart', () => {
    const g = groupTimeline([item('a', { precision: 'day', year: 1994, month: 3, day: 2 }), item('b', { precision: 'year', year: 1994 }), item('c', { precision: 'unknown' })], 'month');
    expect(g.groups.map((x) => x.key)).toEqual(['year-1994', 'month-1994-03']);
    expect(g.groups[0]?.items.map((i) => i.id)).toEqual(['b']);
    expect(g.undated.map((i) => i.id)).toEqual(['c']);
  });

  it('places ranges in the smallest unit that holds them', () => {
    expect(finestLevel(item('r', { precision: 'range', rangeStart: '1994-03-02', rangeEnd: '1994-03-20' }))).toBe('month');
    expect(finestLevel(item('r', { precision: 'range', rangeStart: '1994-03-02', rangeEnd: '1994-09-20' }))).toBe('year');
    expect(finestLevel(item('r', { precision: 'range', rangeStart: '1994-03-02', rangeEnd: '2004-09-20' }))).toBe('decade');
  });
});

const arbItem = fc
  .tuple(
    fc.uuid(),
    fc.oneof(
      fc.record({ precision: fc.constant('day' as const), year: fc.integer({ min: 1950, max: 2020 }), month: fc.integer({ min: 1, max: 12 }), day: fc.integer({ min: 1, max: 28 }) }),
      fc.record({ precision: fc.constant('month' as const), year: fc.integer({ min: 1950, max: 2020 }), month: fc.integer({ min: 1, max: 12 }) }),
      fc.record({ precision: fc.constant('year' as const), year: fc.integer({ min: 1950, max: 2020 }) }),
      fc.record({ precision: fc.constant('decade' as const), decade: fc.integer({ min: 195, max: 202 }).map((d) => d * 10) }),
      fc.constant({ precision: 'unknown' as const }),
    ),
    fc.integer({ min: 0, max: 1_000_000 }),
  )
  .map(([id, input, t]) => item(id, input, new Date(Date.UTC(2026, 0, 1) + t * 1000).toISOString()));

describe('properties', () => {
  test.prop([fc.array(arbItem, { maxLength: 60 }), fc.constantFrom(...GRANULARITIES)])(
    'P3: grouping partitions the items, in chronological order, never finer than an item’s precision',
    (items, granularity) => {
      const g = groupTimeline(items, granularity);
      const placed = [...g.groups.flatMap((x) => x.items), ...g.undated].map((i) => i.id).sort();
      expect(placed).toEqual(items.map((i) => i.id).sort());
      for (const u of g.undated) expect(u.start).toBeNull();
      for (let i = 1; i < g.groups.length; i++) expect((g.groups[i - 1]?.start ?? '') <= (g.groups[i]?.start ?? '')).toBe(true);
      for (const group of g.groups) {
        expect(RANK[group.level]).toBeLessThanOrEqual(RANK[granularity]);
        for (const it of group.items) {
          const finest = finestLevel(it);
          expect(finest && RANK[group.level] <= RANK[finest]).toBeTruthy();
          expect((it.start ?? '') >= group.start).toBe(true);
        }
      }
    },
  );

  test.prop([fc.array(arbItem, { maxLength: 60 })])('P4: grouping by decade equals merging the year groups into their decades', (items) => {
    const byDecade = groupTimeline(items, 'decade');
    const byYear = groupTimeline(items, 'year');
    const merged = new Map<string, string[]>();
    for (const g of byYear.groups) {
      const key = `decade-${g.year - (g.year % 10)}`;
      merged.set(key, [...(merged.get(key) ?? []), ...g.items.map((i) => i.id)]);
    }
    expect(Object.fromEntries(byDecade.groups.map((g) => [g.key, g.items.map((i) => i.id).sort()]))).toEqual(Object.fromEntries([...merged].map(([k, v]) => [k, v.sort()])));
  });
});

describe('chapterMembership (Req 27.3)', () => {
  const chapter = { id: 'c1', startDate: '1990-01-01', endDate: '1999-12-31' };
  it('says whether a memory is assigned or contained', () => {
    expect(chapterMembership({ lifeChapterId: 'c1', start: null, end: null }, chapter, '2026-12-01')).toBe('explicit');
    expect(chapterMembership({ lifeChapterId: null, start: '1994-01-01', end: '1994-12-31' }, chapter, '2026-12-01')).toBe('contained');
    expect(chapterMembership({ lifeChapterId: null, start: '1985-01-01', end: '1994-12-31' }, chapter, '2026-12-01')).toBeNull();
    expect(chapterMembership({ lifeChapterId: null, start: '2020-01-01', end: '2020-12-31' }, { ...chapter, endDate: null }, '2026-12-01')).toBe('contained');
  });
});
