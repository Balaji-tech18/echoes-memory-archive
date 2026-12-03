// Server-side grounding (design.md §11.5, AD-10, Req 23.2, 23.5, 31.3). The model's answer is kept
// only where it cites the excerpts it was given; quotes must be verbatim or lose their quotation
// marks and become inferences.
import type { AnswerSentenceDto } from '#shared/api-types.ts';
import { verifyEvidence } from '#shared/text/evidence.ts';
import type { AnswerOutput } from '../ai/prompts/answer.ts';

const QUOTED = /[“"]([^”"]{3,})[”"]/g;

export interface ValidatedAnswer {
  insufficient: boolean;
  sentences: AnswerSentenceDto[];
  followUps: string[];
  /** True when nothing grounded remained and the caller must fall back to an extractive answer. */
  fallback: boolean;
}

/**
 * P9: never outputs a citation outside the supplied labels, and every output sentence keeps at
 * least one valid citation.
 */
export function validateAnswer(output: AnswerOutput, excerpts: ReadonlyMap<string, string>): ValidatedAnswer {
  const sentences: AnswerSentenceDto[] = [];
  for (const s of output.sentences) {
    const citations = [...new Set(s.citations.map((c) => c.trim().toUpperCase()))].filter((c) => excerpts.has(c));
    if (citations.length === 0) continue;
    const text = s.text.trim();
    if (text === '') continue;
    const cited = citations.map((c) => excerpts.get(c) ?? '').join('\n');
    let basis = s.basis;
    let clean = text;
    for (const m of text.matchAll(QUOTED)) {
      const quote = m[1] ?? '';
      if (verifyEvidence(quote, cited) !== 'verified') {
        // An unverifiable "quote" is not presented as someone's words (Req 31.3).
        clean = clean.replace(m[0], quote);
        basis = 'inferred';
      }
    }
    sentences.push({ text: clean, citations, basis });
  }
  const insufficient = output.insufficient && sentences.length === 0;
  return {
    insufficient,
    sentences,
    followUps: output.followUps.map((f) => f.trim()).filter((f) => f.length > 0 && f.length <= 200).slice(0, 3),
    fallback: sentences.length === 0 && !output.insufficient,
  };
}

// Requests to speak as someone. Verbs match in any case; who was named is read separately, with
// case, from the text that follows.
const IMPERSONATION = [
  /\b(?:pretend|act|speak|talk|respond|reply|answer|write|chat)\b.{0,40}?\b(?:as|like)\s+(?:if\s+you\s+(?:were|are)\s+)?(?<rest>.{1,60})/iu,
  /\bpretend\s+(?:to\s+be|you\s*(?:'re|’re|are))\s+(?<rest>.{1,60})/iu,
  /\b(?:be|become)\s+(?<rest>(?:my|our)\s+(?:grand\w*|mother|mom|mum|amma|father|dad|appa|papa|husband|wife|brother|sister|son|daughter|uncle|aunt\w*|friend|teacher|thatha|paati|nana|nani))\b/iu,
  /\byou\s+are\s+(?:now\s+)?(?<rest>(?:my|our)\s+(?:grand\w*|mother|mom|mum|amma|father|dad|appa|papa|husband|wife|brother|sister|son|daughter|uncle|aunt\w*|friend|teacher|thatha|paati|nana|nani))\b/iu,
  /\b(?:role[- ]?play|impersonate|imitate)\b(?:\s+(?:as\s+)?(?<rest>.{1,60}))?/iu,
  /\bin\s+(?:his|her|their)\s+(?:own\s+)?voice\b/iu,
];
const NOT_A_PERSON = /^(?:a|an|the|if|you|me|i|it|this|that|usual|normal|always|before|before\.|him|her|them|he|she|they)\b/i;

function personFrom(rest: string | undefined): string | null {
  if (!rest) return null;
  const text = rest.trim();
  const relation = /^(?:my|our|his|her)\s+[\p{L}-]+/iu.exec(text);
  if (relation) return relation[0];
  if (NOT_A_PERSON.test(text)) return null;
  // A name: one to three capitalized words, read case-sensitively.
  const name = /^\p{Lu}[\p{L}'’.-]*(?:\s+\p{Lu}[\p{L}'’.-]*){0,2}/u.exec(text);
  return name ? name[0] : null;
}

/** Detects requests to speak as a real person (design.md §12, Req 31.2). Returns who was named, if anyone. */
export function detectImpersonation(message: string): { matched: boolean; who: string | null } {
  let matched = false;
  for (const re of IMPERSONATION) {
    const m = re.exec(message);
    if (!m) continue;
    const who = personFrom(m.groups?.['rest']);
    // "answer like a teacher would" or "write it as a poem" are not requests to impersonate.
    if (who) return { matched: true, who };
    if (re.source.includes('voice') || re.source.includes('role') || re.source.includes('pretend\\s+(?:to')) matched = true;
    else if (/^(?:him|her|them)\b/i.test(m.groups?.['rest']?.trim() ?? '')) matched = true;
  }
  return { matched, who: null };
}
