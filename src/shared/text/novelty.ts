// Faithfulness check for AI drafts (design.md §10.3, Req 18.1, 18.3, 36.2). Flags every capitalized
// name, number and date word in generated text that doesn't appear in the source text or among the
// person's own people, places and tags, so the person can check it before approving.
import { matchTokens, wordCount } from './normalize.ts';

export interface NovelToken {
  token: string;
  start: number;
  end: number;
  reason: 'name' | 'number' | 'date';
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
// "one" is left out: "one day" is too common to be a useful flag.
const NUMBER_WORDS = [
  'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'thirty', 'forty', 'fifty', 'sixty',
  'seventy', 'eighty', 'ninety', 'hundred', 'thousand', 'million', 'first', 'second', 'third', 'fourth', 'fifth',
  'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'twentieth', 'hundredth',
];
const DATE_WORDS = new Set([...MONTHS, ...WEEKDAYS]);
const NUMBER_SET = new Set(NUMBER_WORDS);
// Capitalized words that are not names. "May" is handled as a date word, not here.
const STOP = new Set([
  'i', 'im', 'ive', 'ill', 'id', 'a', 'an', 'the', 'and', 'but', 'or', 'so', 'then', 'when', 'while', 'we', 'he', 'she',
  'they', 'it', 'its', 'my', 'our', 'his', 'her', 'their', 'your', 'you', 'this', 'that', 'these', 'those', 'there',
  'here', 'yes', 'no', 'oh', 'ok', 'okay', 'well', 'mr', 'mrs', 'ms', 'dr', 'sir', 'madam', 'mum', 'mom', 'dad',
  'god', 'one', 'after', 'before', 'later', 'now', 'today', 'tonight', 'once', 'every', 'all', 'some', 'if', 'as', 'at',
  'in', 'on', 'of', 'for', 'to', 'with', 'from', 'by', 'what', 'who', 'how', 'why', 'where', 'not', 'even', 'still',
  'also', 'just', 'only', 'maybe', 'perhaps', 'because', 'although', 'though', 'since', 'until', 'looking',
]);

const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}'’-]*/gu;

function isSentenceStart(text: string, index: number): boolean {
  for (let i = index - 1; i >= 0; i--) {
    const ch = text[i] ?? '';
    if (/\s/.test(ch) || /["'“‘([—–-]/.test(ch)) continue;
    return /[.!?:…\n]/.test(ch);
  }
  return true;
}

/** The set of normalized tokens the generated text may use without a flag. */
export function knownTokenSet(sourceTexts: readonly string[], names: readonly string[]): Set<string> {
  const known = new Set<string>();
  for (const t of [...sourceTexts, ...names]) for (const tok of matchTokens(t)) known.add(tok);
  return known;
}

/**
 * Finds candidate tokens (capitalized words not starting a sentence, digit runs, month and weekday
 * names, number words) whose normalized form isn't in the known set (P8).
 */
export function findNovelTokens(generated: string, known: ReadonlySet<string>): NovelToken[] {
  const flags: NovelToken[] = [];
  for (const m of generated.matchAll(WORD)) {
    const token = m[0];
    const start = m.index;
    const parts = matchTokens(token);
    if (parts.length === 0) continue;
    const lower = parts.join(' ');
    let reason: NovelToken['reason'] | null = null;
    if (/^\d/.test(token)) reason = 'number';
    else if (parts.every((p) => DATE_WORDS.has(p))) reason = 'date';
    else if (parts.every((p) => NUMBER_SET.has(p))) reason = 'number';
    else if (/^\p{Lu}/u.test(token) && !isSentenceStart(generated, start) && !STOP.has(lower.replace(/ /g, ''))) reason = 'name';
    if (!reason) continue;
    if (parts.every((p) => known.has(p))) continue;
    flags.push({ token, start, end: start + token.length, reason });
  }
  return flags;
}

export interface ReviewFlags {
  novel: NovelToken[];
  lengthWarning: boolean;
  generatedWords: number;
  sourceWords: number;
}

/** Runs the novelty and length checks for one generated text against its sources (Req 18.1, 18.3). */
export function reviewGeneratedText(generated: string, sourceTexts: readonly string[], names: readonly string[]): ReviewFlags {
  const known = knownTokenSet(sourceTexts, names);
  const generatedWords = wordCount(generated);
  const sourceWords = sourceTexts.reduce((n, t) => n + wordCount(t), 0);
  return {
    novel: findNovelTokens(generated, known),
    lengthWarning: generatedWords > 1.5 * sourceWords,
    generatedWords,
    sourceWords,
  };
}
