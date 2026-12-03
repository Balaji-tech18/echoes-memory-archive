// Flagged words (Req 18.1) and matched excerpts (Req 22.3).
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { FlaggedText, findMatch } from './TextMarks.tsx';

describe('FlaggedText', () => {
  it('marks each flagged word, with the reason for screen readers, and leaves the rest as text', () => {
    const text = 'We drove to Delhi in 1987 with Thatha.';
    const { container } = render(
      <p>
        <FlaggedText
          text={text}
          flags={[
            { token: 'Delhi', start: 12, end: 17, reason: 'name' },
            { token: '1987', start: 21, end: 25, reason: 'number' },
          ]}
        />
      </p>,
    );
    const marks = container.querySelectorAll('mark.flag');
    expect([...marks].map((m) => m.firstChild?.textContent)).toEqual(['Delhi', '1987']);
    expect(marks[0]?.textContent).toContain('flagged: a name that isn’t in the source');
    expect(container.textContent?.startsWith('We drove to Delhi')).toBe(true);
  });

  it('ignores flags whose positions no longer fit the text (after an edit)', () => {
    const { container } = render(
      <p>
        <FlaggedText text="Short." flags={[{ token: 'Delhi', start: 12, end: 17, reason: 'name' }]} />
      </p>,
    );
    expect(container.querySelectorAll('mark')).toHaveLength(0);
    expect(container.textContent).toBe('Short.');
  });
});

describe('findMatch', () => {
  const text = 'In the evenings we walked to Marina Beach with a kite he made himself from newspaper.';
  it('finds an excerpt despite different spacing, case and punctuation', () => {
    const hit = findMatch(text, 'we walked to   MARINA beach, with a kite…');
    expect(hit && text.slice(hit.start, hit.end)).toBe('we walked to Marina Beach with a kite');
  });
  it('falls back to the first words of a long or clipped excerpt', () => {
    const hit = findMatch(text, 'walked to Marina Beach with a kite he made himself from old magazines and string');
    expect(hit && text.slice(hit.start, hit.end)).toMatch(/^walked to Marina Beach/);
  });
  it('finds nothing for unrelated text', () => {
    expect(findMatch(text, 'quantum chromodynamics')).toBeNull();
    expect(findMatch(text, '')).toBeNull();
  });
});
