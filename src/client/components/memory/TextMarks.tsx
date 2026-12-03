// Text with marks: flagged words in AI drafts (Req 18.1) and the excerpt a search result matched
// (Req 22.3). Text is always rendered as text, never as HTML.
import type { ReactNode } from 'react';
import { escapeRegExp } from '#shared/text/normalize.ts';
import type { NovelToken } from '#shared/text/novelty.ts';

const REASONS: Record<NovelToken['reason'], string> = {
  name: 'a name that isn’t in the source',
  number: 'a number that isn’t in the source',
  date: 'a date word that isn’t in the source',
};

/** Wraps each flagged token in `<mark class="flag">`, with the reason for screen readers. */
export function FlaggedText({ text, flags }: { text: string; flags: readonly NovelToken[] }) {
  const out: ReactNode[] = [];
  let pos = 0;
  for (const f of [...flags].sort((a, b) => a.start - b.start)) {
    if (f.start < pos || f.end > text.length || text.slice(f.start, f.end) !== f.token) continue;
    if (f.start > pos) out.push(text.slice(pos, f.start));
    out.push(
      <mark key={`${f.start}-${f.end}`} className="flag" title={`Check this: ${REASONS[f.reason]}`}>
        {f.token}
        <span className="sr-only"> (flagged: {REASONS[f.reason]})</span>
      </mark>,
    );
    pos = f.end;
  }
  out.push(text.slice(pos));
  return <>{out}</>;
}

/** Locates a search excerpt in a text, tolerating different spacing, punctuation and clipping. */
export function findMatch(text: string, match: string | null | undefined): { start: number; end: number } | null {
  if (!match || !text) return null;
  const words = match
    .replace(/…|\.{3}/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean);
  if (words.length === 0) return null;
  for (const n of [...new Set([words.length, 12, 5, 2])]) {
    if (n > words.length) continue;
    const pattern = words
      .slice(0, n)
      .map(escapeRegExp)
      .join('[^\\p{L}\\p{N}]+');
    const m = new RegExp(pattern, 'iu').exec(text);
    if (m) return { start: m.index, end: m.index + m[0].length };
  }
  return null;
}

/** Text with the matched excerpt highlighted; the mark carries `data-match` so the page can scroll to it. */
export function MatchText({ text, match }: { text: string; match?: string | null | undefined }) {
  const hit = findMatch(text, match);
  if (!hit) return <>{text}</>;
  return (
    <>
      {text.slice(0, hit.start)}
      <mark data-match="true" className="rounded-sm bg-gold-300 px-0.5 text-ink-900">
        {text.slice(hit.start, hit.end)}
      </mark>
      {text.slice(hit.end)}
    </>
  );
}
