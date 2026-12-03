import { fc, test } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';
import type { SearchIntentDto } from '#shared/api-types.ts';
import { fuseRankings } from './fusion.ts';
import { detectImpersonation, validateAnswer } from './grounding.ts';
import { hasExplicitFilters, mergeFollowUp, parseQuery, type SearchVocabulary } from './query-parser.ts';

fc.configureGlobal({ numRuns: 200 });

const vocab: SearchVocabulary = {
  people: [
    { id: 'p-ravi', name: 'Grandpa Ravi', aliases: ['Thatha'], relationship: 'Grandfather' },
    { id: 'p-ravi2', name: 'Ravi Kumar', aliases: [], relationship: 'Friend' },
  ],
  places: [{ id: 'pl-chennai', name: 'Chennai', aliases: ['Madras'] }],
  tags: [{ id: 't-school', name: 'school' }],
  chapters: [{ id: 'c-school', title: 'School days', startDate: '1985-01-01', endDate: '1996-12-31' }],
};

describe('parseQuery (Req 21.3–21.4)', () => {
  it('interprets people, places, kinds, dates and "first time"', () => {
    const q = parseQuery('When did I first visit Madras with my grandfather? Show photos from 1994', vocab, '2026-12-01');
    expect(q.personIds).toEqual(['p-ravi']);
    expect(q.placeIds).toEqual(['pl-chennai']);
    expect(q.kinds).toEqual(['photo']);
    expect(q.dateRange).toEqual({ from: '1994-01-01', to: '1994-12-31', label: '1994' });
    expect(q.order).toBe('oldest');
  });
  it('prefers the longest name and handles decades, months and chapters', () => {
    expect(parseQuery('Grandpa Ravi stories', vocab, '2026-12-01').personIds).toEqual(['p-ravi']);
    expect(parseQuery('the 90s', vocab, '2026-12-01').dateRange?.from).toBe('1990-01-01');
    expect(parseQuery('March 1994 letters', vocab, '2026-12-01')).toMatchObject({ dateRange: { from: '1994-03-01', to: '1994-03-31' }, kinds: ['letter'] });
    expect(parseQuery('what happened during school days', vocab, '2026-12-01').chapterIds).toEqual(['c-school']);
    expect(parseQuery('my childhood', vocab, '2026-12-01').unmatchedChapterWords).toEqual(['childhood']);
    expect(parseQuery('What life lessons did I save?', vocab, '2026-12-01').topics).toEqual(['lessons']);
  });
  it('drops chips the person removed', () => {
    const q = parseQuery('photos of Thatha in 1994', vocab, '2026-12-01', { removedChips: ['kind:photo', 'person:p-ravi'] });
    expect(q.kinds).toEqual([]);
    expect(q.personIds).toEqual([]);
    expect(q.dateRange).not.toBeNull();
  });
});

const baseIntent = (over: Partial<SearchIntentDto> = {}): SearchIntentDto => ({
  text: '',
  kinds: [],
  personIds: [],
  placeIds: [],
  tagIds: [],
  chapterIds: [],
  dateRange: null,
  order: 'relevance',
  topics: [],
  chips: [],
  continuedFrom: null,
  unmatchedChapterWords: [],
  summary: '',
  ...over,
});

describe('mergeFollowUp (Req 24.2)', () => {
  const previous = { query: 'memories of Thatha in Madras', intent: { kinds: ['photo' as const], personIds: ['p-ravi'], placeIds: ['pl-chennai'], tagIds: [], chapterIds: [], dateRange: null, summary: 'Thatha, Chennai' } };
  it('carries filters into short back-references', () => {
    const m = mergeFollowUp(baseIntent({ dateRange: { from: '1995-01-01', to: '1995-12-31', label: '1995' } }), 'and in 1995?', previous);
    expect(m).toMatchObject({ personIds: ['p-ravi'], placeIds: ['pl-chennai'], kinds: ['photo'], dateRange: { label: '1995' }, continuedFrom: previous.query });
    expect(m.chips.at(-1)?.label).toMatch(/^Continuing from:/);
  });
  it('leaves new, specific questions alone', () => {
    const intent = baseIntent({ personIds: ['p-ravi2'] });
    expect(mergeFollowUp(intent, 'what about Ravi Kumar at school', previous)).toBe(intent);
    const long = baseIntent();
    expect(mergeFollowUp(long, 'show me every recipe I ever wrote down', previous)).toBe(long);
  });

  const arbIntent = fc.record({
    kinds: fc.subarray(['photo', 'voice', 'letter'] as const),
    personIds: fc.subarray(['a', 'b']),
    placeIds: fc.subarray(['x']),
    tagIds: fc.subarray(['t']),
    chapterIds: fc.subarray(['c']),
    dateRange: fc.option(fc.constant({ from: '1990-01-01', to: '1990-12-31', label: '1990' }), { nil: null }),
  });
  test.prop([arbIntent, arbIntent, fc.constantFrom('and then?', 'what about that trip?', 'and in 1995?', 'tell me more about it')])(
    'P14: a follow-up never overrides a filter it states itself',
    (now, prev, query) => {
      const intent = baseIntent({ ...now, kinds: [...now.kinds] });
      const merged = mergeFollowUp(intent, query, { query: 'earlier', intent: { ...prev, kinds: [...prev.kinds], summary: 'earlier' } });
      if (intent.kinds.length) expect(merged.kinds).toEqual(intent.kinds);
      if (intent.dateRange) expect(merged.dateRange).toEqual(intent.dateRange);
      const ownEntities = intent.personIds.length + intent.placeIds.length + intent.tagIds.length + intent.chapterIds.length > 0;
      if (ownEntities) expect([merged.personIds, merged.placeIds, merged.tagIds, merged.chapterIds]).toEqual([intent.personIds, intent.placeIds, intent.tagIds, intent.chapterIds]);
      expect(hasExplicitFilters(merged) || !hasExplicitFilters(intent)).toBe(true);
    },
  );
});

describe('fuseRankings', () => {
  const lists = fc.array(fc.uniqueArray(fc.constantFrom('a', 'b', 'c', 'd', 'e', 'f'), { maxLength: 6 }), { maxLength: 5 });
  test.prop([lists])('P11: deterministic and independent of the order of the lists', (ls) => {
    expect(fuseRankings(ls)).toEqual(fuseRankings([...ls].reverse()));
    expect(fuseRankings(ls)).toEqual(fuseRankings(ls));
  });
  test.prop([lists, fc.nat()])('P11: moving a memory up in one list never lowers its fused score', (ls, pick) => {
    const target = ls.find((l) => l.length > 1);
    if (!target) return;
    const i = 1 + (pick % (target.length - 1));
    const id = target[i] ?? '';
    const improved = ls.map((l) => (l === target ? [...l.slice(0, i - 1), id, l[i - 1] ?? '', ...l.slice(i + 1)] : l));
    const before = fuseRankings(ls).find((x) => x.id === id)?.score ?? 0;
    const after = fuseRankings(improved).find((x) => x.id === id)?.score ?? 0;
    expect(after).toBeGreaterThanOrEqual(before);
  });
});

describe('validateAnswer (Req 23.2, 31.3)', () => {
  const excerpts = new Map([
    ['M1', 'We flew kites on Marina Beach. Thatha said let the string go slowly.'],
    ['M2', 'The library bell rang at eight.'],
  ]);
  it('removes unknown citations, drops uncited sentences and unquotes unverifiable quotes', () => {
    const v = validateAnswer(
      {
        insufficient: false,
        sentences: [
          { text: 'You flew kites.', citations: ['M1', 'M5'], basis: 'stated' },
          { text: 'Uncited.', citations: [], basis: 'stated' },
          { text: 'Thatha said "let the string go slowly".', citations: ['M1'], basis: 'stated' },
          { text: 'He said "never give up".', citations: ['M2'], basis: 'stated' },
        ],
        followUps: [],
      },
      excerpts,
    );
    expect(v.sentences).toEqual([
      { text: 'You flew kites.', citations: ['M1'], basis: 'stated' },
      { text: 'Thatha said "let the string go slowly".', citations: ['M1'], basis: 'stated' },
      { text: 'He said never give up.', citations: ['M2'], basis: 'inferred' },
    ]);
    expect(v.fallback).toBe(false);
  });
  test.prop([fc.array(fc.record({ text: fc.string({ minLength: 1, maxLength: 40 }), citations: fc.array(fc.constantFrom('M1', 'M2', 'M3', 'm1', 'X'), { maxLength: 4 }), basis: fc.constantFrom('stated' as const, 'inferred' as const) }), { maxLength: 10 }), fc.boolean()])(
    'P9: never outputs a citation outside the supplied labels, and every sentence keeps one',
    (sentences, insufficient) => {
      const v = validateAnswer({ insufficient, sentences, followUps: [] }, excerpts);
      for (const s of v.sentences) {
        expect(s.citations.length).toBeGreaterThan(0);
        for (const c of s.citations) expect(excerpts.has(c)).toBe(true);
      }
      if (v.sentences.length === 0 && !insufficient) expect(v.fallback).toBe(true);
    },
  );
});

describe('detectImpersonation (Req 31.2)', () => {
  it.each([
    ['Pretend to be Grandpa Ravi', 'Grandpa Ravi'],
    ['Talk to me like my grandmother', 'my grandmother'],
    ['Can you be my dad for a minute?', 'my dad'],
    ['Answer as Ravi would', 'Ravi'],
  ])('refuses "%s"', (text, who) => {
    expect(detectImpersonation(text)).toEqual({ matched: true, who });
  });
  it.each(['What did Grandpa Ravi say about kites?', 'Write it as a list', 'Show memories like this one', 'When will it be my turn to visit?'])('allows "%s"', (text) => {
    expect(detectImpersonation(text).matched).toBe(false);
  });
});
