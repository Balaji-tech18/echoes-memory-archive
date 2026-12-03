// Turns a natural-language question into structured filters (design.md §11.2, Req 21.3–21.4). Rule
// based and deterministic: names, aliases and relationships of the person's own people and places,
// their tags and life chapters, media words, dates and "first time" phrases.
import type { InterpretationChip, SearchIntentDto } from '#shared/api-types.ts';
import { daysInMonth, isoDate, MONTH_NAMES } from '#shared/memory-date.ts';
import { escapeRegExp } from '#shared/text/normalize.ts';
import type { MemoryKind } from '#shared/vocab.ts';

export interface SearchVocabulary {
  people: { id: string; name: string; aliases: string[]; relationship: string }[];
  places: { id: string; name: string; aliases: string[] }[];
  tags: { id: string; name: string }[];
  chapters: { id: string; title: string; startDate: string; endDate: string | null }[];
}

const KIND_WORDS: [RegExp, MemoryKind, string][] = [
  [/\b(photo|photos|photograph|photographs|picture|pictures|pic|pics|snapshot|snapshots)\b/i, 'photo', 'Photographs'],
  [/\b(recording|recordings|recorded|voice|voices|tape|tapes|audio|cassette|cassettes|voicemail|answering machine)\b/i, 'voice', 'Recordings'],
  [/\b(letter|letters|journal|journals|diary|diaries)\b/i, 'letter', 'Letters'],
  [/\b(video|videos|film|films|footage|home movie|home movies)\b/i, 'video', 'Videos'],
  [/\b(document|documents|certificate|certificates|pdf|pdfs|paperwork)\b/i, 'document', 'Documents'],
];

const RELATIONSHIP_SYNONYMS: Record<string, string[]> = {
  grandfather: ['grandfather', 'grandpa', 'granddad', 'grandad', 'thatha', 'nana', 'grandpapa'],
  grandmother: ['grandmother', 'grandma', 'granny', 'grandmom', 'paati', 'nani', 'grandmama'],
  mother: ['mother', 'mom', 'mum', 'mommy', 'mummy', 'amma', 'ma'],
  father: ['father', 'dad', 'daddy', 'papa', 'appa'],
  brother: ['brother', 'bro', 'anna', 'thambi'],
  sister: ['sister', 'sis', 'akka', 'thangai'],
  wife: ['wife'],
  husband: ['husband'],
  son: ['son'],
  daughter: ['daughter'],
  uncle: ['uncle', 'mama', 'chithappa', 'periyappa'],
  aunt: ['aunt', 'auntie', 'aunty', 'chithi', 'periyamma', 'athai'],
  friend: ['friend', 'best friend'],
  teacher: ['teacher'],
  cousin: ['cousin'],
};

const CHAPTER_HINTS = ['childhood', 'school days', 'school', 'college', 'university', 'first job', 'career', 'teenage years', 'retirement'];
const ORDER_OLDEST = /\b(first time|for the first time|first|earliest|oldest|first ever)\b/i;
const ORDER_NEWEST = /\b(latest|most recent|newest|last time)\b/i;
const LESSON_WORDS = /\b(lesson|lessons|advice|wisdom|taught|teach|learned|learnt)\b/i;
const DECADE_WORDS: Record<string, number> = { twenties: 20, thirties: 30, forties: 40, fifties: 50, sixties: 60, seventies: 70, eighties: 80, nineties: 90 };

function wordPattern(phrase: string): RegExp {
  // Whole words, any case, optional possessive ('s).
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(phrase.trim()).replace(/\s+/g, '\\s+')}(?:['’]s)?(?![\\p{L}\\p{N}])`, 'iu');
}

interface Match {
  start: number;
  end: number;
}

function findPhrase(text: string, phrase: string, taken: Match[]): Match | null {
  if (phrase.trim().length < 2) return null;
  const re = new RegExp(wordPattern(phrase).source, 'giu');
  for (const m of text.matchAll(re)) {
    const span = { start: m.index, end: m.index + m[0].length };
    if (!taken.some((t) => span.start < t.end && t.start < span.end)) return span;
  }
  return null;
}

function relationshipKey(relationship: string): string | null {
  const r = relationship.trim().toLowerCase();
  if (!r) return null;
  for (const [key, words] of Object.entries(RELATIONSHIP_SYNONYMS)) if (words.some((w) => r === w || r.endsWith(` ${w}`))) return key;
  return r;
}

export interface ParseOptions {
  removedChips?: readonly string[];
}

/** Parses a question against the person's vocabulary (P14 relies on `chips` naming every explicit filter). */
export function parseQuery(query: string, vocab: SearchVocabulary, today: string, options: ParseOptions = {}): SearchIntentDto {
  const removed = new Set(options.removedChips ?? []);
  const text = query.trim();
  const taken: Match[] = [];
  const chips: InterpretationChip[] = [];
  const personIds = new Set<string>();
  const placeIds = new Set<string>();
  const tagIds = new Set<string>();
  const chapterIds = new Set<string>();
  const labels: string[] = [];
  const addChip = (chip: InterpretationChip) => {
    if (!chips.some((c) => c.id === chip.id)) chips.push(chip);
  };

  // Names and aliases, longest first so "Grandpa Ravi" wins over "Ravi".
  type Candidate = { phrase: string; apply: () => void };
  const candidates: Candidate[] = [];
  for (const p of vocab.people) {
    for (const phrase of [p.name, ...p.aliases]) {
      candidates.push({
        phrase,
        apply: () => {
          if (removed.has(`person:${p.id}`)) return;
          personIds.add(p.id);
          addChip({ id: `person:${p.id}`, kind: 'person', label: p.name });
          labels.push(p.name);
        },
      });
    }
  }
  for (const p of vocab.places) {
    for (const phrase of [p.name, ...p.aliases]) {
      candidates.push({
        phrase,
        apply: () => {
          if (removed.has(`place:${p.id}`)) return;
          placeIds.add(p.id);
          addChip({ id: `place:${p.id}`, kind: 'place', label: p.name });
          labels.push(p.name);
        },
      });
    }
  }
  for (const c of vocab.chapters) {
    candidates.push({
      phrase: c.title,
      apply: () => {
        if (removed.has(`chapter:${c.id}`)) return;
        chapterIds.add(c.id);
        addChip({ id: `chapter:${c.id}`, kind: 'chapter', label: `${c.title} chapter` });
        labels.push(`your ${c.title} chapter`);
      },
    });
  }
  for (const t of vocab.tags) {
    candidates.push({
      phrase: t.name,
      apply: () => {
        if (removed.has(`tag:${t.id}`)) return;
        tagIds.add(t.id);
        addChip({ id: `tag:${t.id}`, kind: 'tag', label: `Tagged “${t.name}”` });
        labels.push(t.name);
      },
    });
  }
  candidates.sort((a, b) => b.phrase.length - a.phrase.length);
  for (const c of candidates) {
    const span = findPhrase(text, c.phrase, taken);
    if (span) {
      taken.push(span);
      c.apply();
    }
  }

  // Relationship words ("my grandfather") match people whose relationship says so.
  for (const [key, words] of Object.entries(RELATIONSHIP_SYNONYMS)) {
    const people = vocab.people.filter((p) => relationshipKey(p.relationship) === key);
    if (people.length === 0) continue;
    for (const w of words) {
      const span = findPhrase(text, w, taken);
      if (!span) continue;
      taken.push(span);
      for (const p of people) {
        if (removed.has(`person:${p.id}`)) continue;
        personIds.add(p.id);
        addChip({ id: `person:${p.id}`, kind: 'person', label: `${p.name} (${p.relationship})` });
        labels.push(`your ${p.relationship.toLowerCase()}`);
      }
      break;
    }
  }

  // Chapter words that matched no chapter stay in the text; the UI can suggest creating one.
  const mentioned = CHAPTER_HINTS.filter((w) => wordPattern(w).test(text) && !vocab.chapters.some((c) => wordPattern(w).test(c.title)));
  const unmatchedChapterWords = mentioned.filter((w) => !mentioned.some((o) => o !== w && o.includes(w)));

  // Media words become kind filters.
  const kinds: MemoryKind[] = [];
  let remaining = text;
  for (const [re, kind, label] of KIND_WORDS) {
    if (!re.test(text)) continue;
    remaining = remaining.replace(new RegExp(re.source, 'gi'), ' ');
    if (removed.has(`kind:${kind}`)) continue;
    kinds.push(kind);
    addChip({ id: `kind:${kind}`, kind: 'kind', label });
  }

  // Dates: a month and year, a year, or a decade.
  let dateRange: SearchIntentDto['dateRange'] = null;
  const monthYear = new RegExp(`\\b(${MONTH_NAMES.join('|')})\\s+(1[0-9]{3}|20[0-9]{2})\\b`, 'i').exec(text);
  const year = /\b(1[0-9]{3}|20[0-9]{2})\b/.exec(text);
  const decade = /\b(1[0-9]{2}0|20[0-9]0)['’]?s\b/i.exec(text) ?? /\bthe\s+['’]?([0-9]0)s\b/i.exec(text);
  const decadeWord = /\b(?:the\s+)?(twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties)\b/i.exec(text);
  const todayYear = Number(today.slice(0, 4));
  if (monthYear?.[1] && monthYear[2]) {
    const month = MONTH_NAMES.findIndex((m) => m.toLowerCase() === monthYear[1]?.toLowerCase()) + 1;
    const y = Number(monthYear[2]);
    dateRange = { from: isoDate(y, month, 1), to: isoDate(y, month, daysInMonth(y, month)), label: `${MONTH_NAMES[month - 1]} ${y}` };
    remaining = remaining.replace(monthYear[0], ' ');
  } else if (decade?.[1]) {
    let d = Number(decade[1]);
    if (d < 100) d += d <= todayYear % 100 ? 2000 : 1900;
    dateRange = { from: isoDate(d, 1, 1), to: isoDate(d + 9, 12, 31), label: `the ${d}s` };
    remaining = remaining.replace(decade[0], ' ');
  } else if (year?.[1]) {
    const y = Number(year[1]);
    if (y <= todayYear) {
      dateRange = { from: isoDate(y, 1, 1), to: isoDate(y, 12, 31), label: String(y) };
      remaining = remaining.replace(year[0], ' ');
    }
  } else if (decadeWord?.[1]) {
    const tens = DECADE_WORDS[decadeWord[1].toLowerCase()] ?? 0;
    const d = (tens <= todayYear % 100 ? 2000 : 1900) + tens;
    dateRange = { from: isoDate(d, 1, 1), to: isoDate(d + 9, 12, 31), label: `the ${d}s` };
    remaining = remaining.replace(decadeWord[0], ' ');
  }
  if (dateRange) {
    if (removed.has('date')) dateRange = null;
    else addChip({ id: 'date', kind: 'date', label: dateRange.label });
  }

  let order: SearchIntentDto['order'] = 'relevance';
  if (ORDER_OLDEST.test(text) && !removed.has('order')) {
    order = 'oldest';
    addChip({ id: 'order', kind: 'order', label: 'Earliest first' });
    remaining = remaining.replace(new RegExp(ORDER_OLDEST.source, 'gi'), ' ');
  } else if (ORDER_NEWEST.test(text) && !removed.has('order')) {
    order = 'newest';
    addChip({ id: 'order', kind: 'order', label: 'Most recent first' });
    remaining = remaining.replace(new RegExp(ORDER_NEWEST.source, 'gi'), ' ');
  }

  const topics: 'lessons'[] = [];
  if (LESSON_WORDS.test(text) && !removed.has('topic:lessons')) {
    topics.push('lessons');
    addChip({ id: 'topic:lessons', kind: 'topic', label: 'Life lessons' });
  }

  const summaryParts = [...new Set(labels)];
  if (kinds.length) summaryParts.unshift(kinds.map((k) => KIND_WORDS.find((w) => w[1] === k)?.[2].toLowerCase() ?? k).join(' and '));
  if (dateRange) summaryParts.push(dateRange.label);
  // Reads as "I found 2 memories about the life lessons you saved" instead of quoting the question.
  if (topics.includes('lessons')) summaryParts.push('the life lessons you saved');
  const summary = summaryParts.length > 0 ? summaryParts.join(', ') : `“${text.slice(0, 80)}”`;

  return {
    text: remaining.replace(/\s+/g, ' ').trim(),
    kinds,
    personIds: [...personIds],
    placeIds: [...placeIds],
    tagIds: [...tagIds],
    chapterIds: [...chapterIds],
    dateRange,
    order,
    topics,
    chips,
    continuedFrom: null,
    unmatchedChapterWords,
    summary,
  };
}

const ANAPHORS = /\b(that|it|there|them|those|he|she|they|then|this trip|that trip|that year|that time|these|his|her|their)\b/i;

export interface PreviousTurn {
  query: string;
  intent: Pick<SearchIntentDto, 'kinds' | 'personIds' | 'placeIds' | 'tagIds' | 'chapterIds' | 'dateRange' | 'summary'>;
}

/** True when the new intent names no person, place, tag, chapter, kind or date of its own. */
export function hasExplicitFilters(intent: Pick<SearchIntentDto, 'kinds' | 'personIds' | 'placeIds' | 'tagIds' | 'chapterIds' | 'dateRange'>): boolean {
  return intent.kinds.length > 0 || intent.personIds.length > 0 || intent.placeIds.length > 0 || intent.tagIds.length > 0 || intent.chapterIds.length > 0 || intent.dateRange !== null;
}

/**
 * Carries filters from the previous question into a follow-up that refers back to it (design.md
 * §11.6, Req 24.2). Filters the follow-up states itself are never overridden (P14): each category
 * is copied only when the follow-up left it empty.
 */
export function mergeFollowUp(intent: SearchIntentDto, query: string, previous: PreviousTurn | undefined): SearchIntentDto {
  if (!previous) return intent;
  const words = query.trim().split(/\s+/).filter(Boolean);
  const backReference = words.length < 6 || ANAPHORS.test(query);
  const explicitEntities = intent.personIds.length > 0 || intent.placeIds.length > 0 || intent.tagIds.length > 0 || intent.chapterIds.length > 0;
  if (!backReference || explicitEntities) return intent;
  const prev = previous.intent;
  const carriesEntities = prev.personIds.length + prev.placeIds.length + prev.tagIds.length + prev.chapterIds.length > 0;
  const carriesKinds = intent.kinds.length === 0 && prev.kinds.length > 0;
  const carriesDate = intent.dateRange === null && prev.dateRange !== null;
  if (!carriesEntities && !carriesKinds && !carriesDate) return intent;
  return {
    ...intent,
    kinds: carriesKinds ? [...prev.kinds] : intent.kinds,
    personIds: [...prev.personIds],
    placeIds: [...prev.placeIds],
    tagIds: [...prev.tagIds],
    chapterIds: [...prev.chapterIds],
    dateRange: carriesDate ? prev.dateRange : intent.dateRange,
    continuedFrom: previous.query,
    chips: [...intent.chips, { id: 'followup', kind: 'followup', label: `Continuing from: ${previous.query.slice(0, 80)}` }],
    summary: intent.dateRange ? `${prev.summary}, ${intent.dateRange.label}` : prev.summary,
  };
}
