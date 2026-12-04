// Match explanations and excerpts (Req 22.1–22.2): the reasons come from retrieval signals, and
// the excerpt is a passage worth reading, taken verbatim from the memory.
import { describe, expect, it } from 'vitest';
import type { SearchIntentDto } from '#shared/api-types.ts';
import { contentTerms, explain, type Candidate, type ChunkRow } from './retrieval.ts';

const intent = (over: Partial<SearchIntentDto> = {}): SearchIntentDto => ({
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
const candidate = (over: Partial<Candidate> = {}): Candidate => ({ memoryId: 'm1', score: 1, relevant: true, similarity: 0.85, keyword: false, fuzzy: false, entityLinks: [], lesson: null, ...over });
const chunk = (source: ChunkRow['source'], content: string, sim: number | null = null): ChunkRow => ({ memory_id: 'm1', source, content, sim });
const names = (mentions: string[] = []) => ({ people: new Map([['p1', 'Grandpa Ravi']]), places: new Map<string, string>(), tags: new Map<string, string>(), mentions });
const undated = { date: { precision: 'unknown' as const, start: null, end: null, approximate: false, note: null } };
const position = { isFirstDated: false };

describe('explain (Req 22.1–22.2)', () => {
  it('excerpts a passage that names the person asked about, even by an alias, over a closer caption', () => {
    const chunks = [chunk('title', 'Sunday mornings', 0.95), chunk('caption', 'Sample illustration.', 0.9), chunk('body', 'Thatha polished his black bicycle every Sunday.', 0.7), chunk('metadata', 'with Grandpa Ravi', 0.99)];
    const ex = explain(candidate({ entityLinks: ['person:p1'] }), chunks, intent({ personIds: ['p1'] }), names(['grandpa ravi', 'thatha']), undated, position);
    expect(ex.excerpt).toBe('Thatha polished his black bicycle every Sunday.');
    expect(ex.excerptSource).toBe('what you wrote');
    expect(ex.reasons).toContain('Linked to Grandpa Ravi');
  });

  it('otherwise prefers the memory’s own words to captions, and captions to the title on the card', () => {
    const own = explain(candidate(), [chunk('title', 'The black bicycle', 0.99), chunk('caption', 'Sample illustration.', 0.95), chunk('body', 'He rode it to the railway office.', 0.6)], intent(), names(), undated, position);
    expect(own.excerpt).toBe('He rode it to the railway office.');
    const caption = explain(candidate(), [chunk('title', 'The black bicycle', 0.99), chunk('caption', 'Thatha with his bicycle, 1965', 0.5)], intent(), names(), undated, position);
    expect(caption.excerpt).toBe('Thatha with his bicycle, 1965');
    const title = explain(candidate(), [chunk('title', 'The black bicycle', 0.99), chunk('metadata', 'Photograph · 1965', 0.9)], intent(), names(), undated, position);
    expect(title.excerpt).toBe('The black bicycle');
  });

  it('quotes the passage that holds a keyword and says where it was found (Req 22.2)', () => {
    const ex = explain(candidate({ keyword: true }), [chunk('title', 'First train to Madras', 0.9), chunk('body', 'My first visit to the big city, by overnight train.', 0.4)], intent({ text: 'overnight train' }), names(), undated, position);
    expect(ex.reasons[0]).toBe('Mentions “overnight” in what you wrote');
    expect(ex.excerpt).toBe('My first visit to the big city, by overnight train.');
  });

  it('shows the saved lesson for a lesson question (Req 30.4)', () => {
    const ex = explain(candidate({ lesson: 'Always read the question twice.' }), [chunk('body', 'Mr. Joseph said it before every exam.', 0.8)], intent({ topics: ['lessons'] }), names(), undated, position);
    expect(ex.excerpt).toBe('Always read the question twice.');
    expect(ex.reasons).toContain('Holds a life lesson you saved');
  });
});

describe('contentTerms', () => {
  it('drops filler words, so a question about a year searches only by date', () => {
    expect(contentTerms('What happened in 1998?')).toEqual(['1998']);
    expect(contentTerms('kites with Thatha')).toEqual(['kites', 'thatha']);
  });
});
