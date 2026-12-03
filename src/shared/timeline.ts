// Timeline grouping and life-chapter membership (design.md §13, Req 26–28). Pure and isomorphic.
import { parseIsoDate } from './memory-date.ts';
import type { DatePrecision } from './vocab.ts';

export const GRANULARITIES = ['decade', 'year', 'month', 'day'] as const;
export type Granularity = (typeof GRANULARITIES)[number];
const RANK: Record<Granularity, number> = { decade: 0, year: 1, month: 2, day: 3 };

export interface TimelineGroupable {
  id: string;
  precision: DatePrecision;
  start: string | null;
  end: string | null;
  createdAt: string;
}

export interface TimelineGroup<T> {
  /** Stable key such as `decade-1990`, `year-1994`, `month-1994-03`, `day-1994-03-12`. */
  key: string;
  level: Granularity;
  /** First day of the group's calendar unit. */
  start: string;
  year: number;
  month: number | null;
  day: number | null;
  items: T[];
}

export interface TimelineGrouping<T> {
  groups: TimelineGroup<T>[];
  undated: T[];
}

/**
 * The finest calendar unit an item can be shown in without inventing precision (Req 26.2).
 * A range counts as the smallest unit that contains all of it; ranges crossing a decade boundary
 * are placed by their start in that decade (with a span badge in the UI).
 */
export function finestLevel(item: Pick<TimelineGroupable, 'precision' | 'start' | 'end'>): Granularity | null {
  if (!item.start || !item.end || item.precision === 'unknown') return null;
  switch (item.precision) {
    case 'day':
      return 'day';
    case 'month':
      return 'month';
    case 'year':
      return 'year';
    case 'decade':
      return 'decade';
    case 'range': {
      const s = parseIsoDate(item.start);
      const e = parseIsoDate(item.end);
      if (!s || !e) return null;
      if (item.start === item.end) return 'day';
      if (s.year === e.year && s.month === e.month) return 'month';
      if (s.year === e.year) return 'year';
      return 'decade';
    }
  }
}

/** True for ranges that span more than the unit they are grouped in (shown with a span badge). */
export function spansBeyondGroup(item: Pick<TimelineGroupable, 'precision' | 'start' | 'end'>): boolean {
  if (item.precision !== 'range' || !item.start || !item.end) return item.precision === 'decade';
  const s = parseIsoDate(item.start);
  const e = parseIsoDate(item.end);
  return !!s && !!e && s.year - (s.year % 10) !== e.year - (e.year % 10);
}

function groupFor(start: string, level: Granularity): Omit<TimelineGroup<never>, 'items'> {
  const d = parseIsoDate(start);
  if (!d) throw new Error('groupFor needs a valid ISO date');
  const pad = (n: number) => String(n).padStart(2, '0');
  switch (level) {
    case 'decade': {
      const decade = d.year - (d.year % 10);
      return { key: `decade-${decade}`, level, start: `${decade}-01-01`, year: decade, month: null, day: null };
    }
    case 'year':
      return { key: `year-${d.year}`, level, start: `${d.year}-01-01`, year: d.year, month: null, day: null };
    case 'month':
      return { key: `month-${d.year}-${pad(d.month)}`, level, start: `${d.year}-${pad(d.month)}-01`, year: d.year, month: d.month, day: null };
    case 'day':
      return { key: `day-${start}`, level, start, year: d.year, month: d.month, day: d.day };
  }
}

const compareItems = (a: TimelineGroupable, b: TimelineGroupable) =>
  (a.start ?? '').localeCompare(b.start ?? '') || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/**
 * Groups dated items chronologically at the chosen granularity (P3, P4). Each item goes to the
 * finest group its precision allows, but no finer than `granularity`, so a year-precision memory
 * never lands in a month group. Undated items are returned separately.
 */
export function groupTimeline<T extends TimelineGroupable>(items: readonly T[], granularity: Granularity): TimelineGrouping<T> {
  const groups = new Map<string, TimelineGroup<T>>();
  const undated: T[] = [];
  for (const item of items) {
    const finest = finestLevel(item);
    if (!finest || !item.start) {
      undated.push(item);
      continue;
    }
    const level = RANK[finest] < RANK[granularity] ? finest : granularity;
    const g = groupFor(item.start, level);
    const existing = groups.get(g.key);
    if (existing) existing.items.push(item);
    else groups.set(g.key, { ...g, items: [item] });
  }
  const sorted = [...groups.values()].sort((a, b) => a.start.localeCompare(b.start) || RANK[a.level] - RANK[b.level]);
  for (const g of sorted) g.items.sort(compareItems);
  undated.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  return { groups: sorted, undated };
}

export interface ChapterInterval {
  id: string;
  startDate: string;
  endDate: string | null;
}

export type ChapterMembership = 'explicit' | 'contained' | null;

/**
 * Whether a memory belongs to a life chapter (Req 27.3): explicitly assigned, or its whole date
 * interval lies inside the chapter's interval (an open chapter runs until today).
 */
export function chapterMembership(
  memory: { lifeChapterId: string | null; start: string | null; end: string | null },
  chapter: ChapterInterval,
  today: string,
): ChapterMembership {
  if (memory.lifeChapterId === chapter.id) return 'explicit';
  if (!memory.start || !memory.end) return null;
  const chapterEnd = chapter.endDate ?? today;
  return memory.start >= chapter.startDate && memory.end <= chapterEnd ? 'contained' : null;
}
