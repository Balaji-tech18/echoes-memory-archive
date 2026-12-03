// Evidence verification (design.md §10.2, Req 17.2, 36.4). An extracted detail is trusted only when
// its quote can be found, word for word, in what the person actually said or wrote.
import { normalizeForMatch } from './normalize.ts';

export type EvidenceResult = 'verified' | 'not_found';

/**
 * Splits the evidence on ellipses; every part must be non-empty after normalization and appear in
 * the normalized source as whole words, in order. Case, whitespace and punctuation are ignored (P7).
 */
export function verifyEvidence(evidence: string, source: string): EvidenceResult {
  const parts = evidence.split(/\u2026|\.{3}/).map(normalizeForMatch);
  if (parts.length === 0 || parts.some((p) => p === '')) return 'not_found';
  const haystack = ` ${normalizeForMatch(source)} `;
  let from = 0;
  for (const part of parts) {
    const at = haystack.indexOf(` ${part} `, from);
    if (at === -1) return 'not_found';
    from = at + part.length + 1;
  }
  return 'verified';
}

export function isVerbatim(quote: string, source: string): boolean {
  return verifyEvidence(quote, source) === 'verified';
}
