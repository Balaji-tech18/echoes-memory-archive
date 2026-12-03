import { fc, test } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';
import { verifyEvidence } from './evidence.ts';
import { heuristicSuggestions } from './heuristics.ts';
import { containsWholeWords, normalizeForMatch } from './normalize.ts';
import { findNovelTokens, knownTokenSet, reviewGeneratedText } from './novelty.ts';

fc.configureGlobal({ numRuns: 200 });

describe('normalizeForMatch', () => {
  it('ignores case, typographic quotes, dashes and punctuation, and keeps Tamil vowel signs', () => {
    expect(normalizeForMatch('  “Let the  string go—slowly!” ')).toBe('let the string go slowly');
    expect(normalizeForMatch('didn’t')).toBe(normalizeForMatch("didn't"));
    expect(normalizeForMatch('தாத்தா பட்டம்')).toBe('தாத்தா பட்டம்');
  });
  it('matches whole words only', () => {
    expect(containsWholeWords('The cat sat.', 'at')).toBe(false);
    expect(containsWholeWords('Thatha said so.', 'thatha')).toBe(true);
  });
});

describe('verifyEvidence (Req 17.2)', () => {
  const t = 'Every summer I went to Madras. We flew kites on Marina Beach, and Thatha said: let the string go slowly.';
  it('accepts verbatim quotes regardless of case and punctuation, with ellipses', () => {
    expect(verifyEvidence('we flew KITES on marina beach', t)).toBe('verified');
    expect(verifyEvidence('Every summer … Marina Beach', t)).toBe('verified');
    expect(verifyEvidence('Thatha said, "Let the string go slowly."', t)).toBe('verified');
  });
  it('rejects added words, partial words and out-of-order parts', () => {
    expect(verifyEvidence('we flew red kites', t)).toBe('not_found');
    expect(verifyEvidence('Madra', t)).toBe('not_found');
    expect(verifyEvidence('Marina Beach … Every summer', t)).toBe('not_found');
    expect(verifyEvidence('...', t)).toBe('not_found');
  });

  const words = fc.array(fc.constantFrom('kite', 'beach', 'summer', 'Madras', 'went', 'we', 'the', 'string', 'grandfather', '1994'), { minLength: 3, maxLength: 30 });
  test.prop([words, fc.nat(), fc.nat(), fc.constantFrom('', '!', ',', '—', '"')])(
    'P7: any word-aligned slice, re-cased and re-punctuated, is verified; adding an absent word fails it',
    (list, a, b, punct) => {
      const transcript = list.join(' ');
      const i = a % list.length;
      const j = i + 1 + (b % (list.length - i));
      const slice = list.slice(i, j);
      const mangled = slice.map((w, k) => (k % 2 ? w.toUpperCase() : w) + punct).join('  ');
      expect(verifyEvidence(mangled, transcript)).toBe('verified');
      expect(verifyEvidence(`${slice.join(' ')} zebra`, transcript)).toBe('not_found');
    },
  );
});

describe('novelty check (Req 18.1, 18.3)', () => {
  const transcript = 'every summer i went to madras to stay with thatha and we flew kites on marina beach in may';
  it('flags capitalized names, numbers and date words that the transcript and profiles lack', () => {
    const known = knownTokenSet([transcript], ['Grandpa Ravi', 'Chennai']);
    const flags = findNovelTokens('Every summer I went to Madras with Grandpa Ravi in May 1994. We met Lakshmi on a Tuesday in Bangalore.', known);
    expect(flags.map((f) => f.token)).toEqual(['1994', 'Lakshmi', 'Tuesday', 'Bangalore']);
    expect(flags[0]).toMatchObject({ reason: 'number' });
  });
  it('doesn’t flag sentence-initial words or words the speaker used', () => {
    const known = knownTokenSet([transcript], []);
    expect(findNovelTokens('Kites flew. Thatha laughed? Marina Beach was warm.', known).map((f) => f.token)).toEqual([]);
  });
  it('warns when the draft is much longer than the transcript', () => {
    expect(reviewGeneratedText('one two three four five six seven', ['one two three four'], []).lengthWarning).toBe(true);
    expect(reviewGeneratedText('one two three four five six', ['one two three four'], []).lengthWarning).toBe(false);
  });

  const vocab = ['summer', 'madras', 'thatha', 'kites', 'beach', 'warm', 'evening', 'string'];
  test.prop([fc.array(fc.constantFrom(...vocab), { minLength: 2, maxLength: 20 }), fc.constantFrom('Zanzibar', 'Ottoline', 'Quentin')])(
    'P8: a story made only of transcript words has no flags; inserting one unknown capitalized word flags exactly it',
    (words, name) => {
      const t = words.join(' ');
      const known = knownTokenSet([t], []);
      const story = `${words[0]} ${words.slice(1).join(' ')}.`;
      expect(findNovelTokens(story, known)).toEqual([]);
      const withName = `${words[0]} ${name} ${words.slice(1).join(' ')}.`;
      expect(findNovelTokens(withName, known).map((f) => f.token)).toEqual([name]);
    },
  );
});

describe('heuristicSuggestions (Req 20.3)', () => {
  it('finds whole-word names and aliases and four-digit years up to this year', () => {
    const s = heuristicSuggestions('In 1994 Thatha took me to Madras. In 2099 nothing.', [{ id: 'p', name: 'Ravi', aliases: ['Thatha'] }], [{ id: 'c', name: 'Chennai', aliases: ['Madras'] }], 2026);
    expect(s.people).toEqual([{ id: 'p', name: 'Ravi', matched: 'Thatha' }]);
    expect(s.places).toEqual([{ id: 'c', name: 'Chennai', matched: 'Madras' }]);
    expect(s.years.map((y) => y.year)).toEqual([1994]);
  });
});
