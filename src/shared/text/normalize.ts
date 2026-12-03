// Text normalization shared by evidence checks, novelty checks, heuristics and search (design.md §10.2).

const QUOTE_MAP: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201A': "'",
  '\u201B': "'",
  '\u2032': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u201E': '"',
  '\u2033': '"',
  '\u2013': '-',
  '\u2014': '-',
  '\u2015': '-',
  '\u2212': '-',
};

/**
 * NFKC, lowercase, typographic quotes and dashes mapped to ASCII, every character that is not a
 * letter, number or combining mark replaced by a space (Unicode-aware, so Tamil and other scripts
 * keep their vowel signs), whitespace collapsed and trimmed.
 */
export function normalizeForMatch(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019\u201A\u201B\u2032\u201C\u201D\u201E\u2033\u2013\u2014\u2015\u2212]/g, (ch) => QUOTE_MAP[ch] ?? ch)
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
}

/** Normalized words of a text, in order. */
export function matchTokens(text: string): string[] {
  const n = normalizeForMatch(text);
  return n === '' ? [] : n.split(' ');
}

export function wordCount(text: string): number {
  return matchTokens(text).length;
}

/** Escapes a string for use inside a RegExp. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * True when `phrase` occurs in `text` as whole words, ignoring case, punctuation and spacing.
 * Used for name and alias matching (Req 20.3, 33.1).
 */
export function containsWholeWords(text: string, phrase: string): boolean {
  const p = normalizeForMatch(phrase);
  if (p === '') return false;
  return ` ${normalizeForMatch(text)} `.includes(` ${p} `);
}

/** Cuts text at a word boundary to at most `max` characters, adding an ellipsis when cut. */
export function clipText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}
