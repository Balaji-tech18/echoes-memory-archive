// Contrast of the design tokens (Req 47.5, design-system.md). Every text color pair the app uses
// must reach 4.5:1 (body text) and every focus ring or UI boundary 3:1 (WCAG 2.2 AA). Values are
// read from theme.css, so changing a token re-checks every pair.
import { describe, expect, it } from 'vitest';
import css from './theme.css?raw';

const tokens = new Map<string, string>();
for (const m of css.matchAll(/--color-([a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)) tokens.set(m[1] ?? '', (m[2] ?? '').toLowerCase());

function hex(nameOrHex: string): string {
  const value = nameOrHex.startsWith('#') ? nameOrHex : tokens.get(nameOrHex);
  if (!value) throw new Error(`unknown color token ${nameOrHex}`);
  return value;
}

function luminance(color: string): number {
  const channel = (i: number) => {
    const c = Number.parseInt(color.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

export function contrast(foreground: string, background: string): number {
  const a = luminance(hex(foreground));
  const b = luminance(hex(background));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// [foreground, background, minimum ratio, where it is used]
const TEXT_PAIRS: [string, string, number, string][] = [
  ['ink-900', 'ivory-50', 4.5, 'primary text'],
  ['ink-700', 'ivory-50', 4.5, 'secondary text'],
  ['ink-500', 'ivory-50', 4.5, 'muted text'],
  ['ink-500', 'parchment-100', 4.5, 'muted text on cards'],
  ['ink-700', 'parchment-100', 4.5, 'secondary text on cards'],
  ['ink-900', 'parchment-200', 4.5, 'chips, citation labels, selected rows'],
  ['ink-700', 'parchment-200', 4.5, 'timestamp of the transcript segment being played'],
  ['amber-700', 'ivory-50', 4.5, 'links and accent text'],
  ['amber-700', 'parchment-100', 4.5, 'accent labels on cards'],
  ['ivory-50', 'amber-700', 4.5, 'primary buttons'],
  ['ivory-50', 'ink-900', 4.5, 'active filter chips and toasts'],
  ['ivory-50', 'danger-700', 4.5, 'destructive buttons'],
  ['danger-700', 'ivory-50', 4.5, 'error text'],
  ['success-700', 'ivory-50', 4.5, 'success text'],
  ['info-700', 'ivory-50', 4.5, '“AI” labels'],
  ['ink-900', 'gold-300', 4.5, 'gold badges and highlighted matches'],
  ['ink-900', 'chapter-amber', 4.5, 'warning notices and amber chapter bands'],
  ['ink-700', 'chapter-amber', 4.5, 'warning notice body text'],
  ['mist-300', 'midnight-950', 4.5, 'secondary text on dark'],
  ['mist-300', 'midnight-900', 4.5, 'secondary text on dark cards'],
  ['ivory-100', 'midnight-950', 4.5, 'primary text on dark'],
  ['ivory-100', 'midnight-800', 4.5, 'your messages in Conversations'],
  ['amber-400', 'midnight-950', 4.5, 'accent on dark'],
  ['midnight-950', 'amber-400', 4.5, 'dark-theme primary buttons'],
  ['gold-300', 'midnight-800', 4.5, 'active navigation and citations on dark'],
  ['gold-300', 'midnight-950', 4.5, 'eyebrows on dark'],
  ['danger-700', '#f8e8e5', 4.5, 'danger notice'],
  ['danger-700', '#f6e0dd', 4.5, 'danger badge'],
  ['success-700', '#e3eddf', 4.5, 'success badge'],
];
for (const tint of ['chapter-amber', 'chapter-sage', 'chapter-rose', 'chapter-slate', 'chapter-plum', 'chapter-teal']) TEXT_PAIRS.push(['ink-900', tint, 13, `${tint} band`]);

const UI_PAIRS: [string, string, number, string][] = [
  ['amber-700', 'ivory-50', 3, 'focus ring on light'],
  ['amber-700', 'parchment-100', 3, 'focus ring on cards'],
  ['gold-300', 'midnight-950', 3, 'focus ring on dark'],
  ['ink-500', 'ivory-50', 3, 'form field borders'],
  ['amber-700', 'parchment-200', 3, 'kind icons on fills'],
];

describe('design token contrast (Req 47.5)', () => {
  it('reads every token from theme.css', () => {
    for (const name of ['ivory-50', 'ink-900', 'amber-700', 'midnight-950', 'gold-300', 'chapter-teal']) expect(tokens.has(name)).toBe(true);
  });

  it.each(TEXT_PAIRS)('%s on %s reaches %d:1 (%s)', (fg, bg, min) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(min);
  });

  it.each(UI_PAIRS)('%s against %s reaches %d:1 (%s)', (fg, bg, min) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(min);
  });

  it('matches the ratios recorded in design-system.md', () => {
    expect(contrast('ink-900', 'ivory-50')).toBeCloseTo(16.41, 1);
    expect(contrast('amber-700', 'ivory-50')).toBeCloseTo(5.62, 1);
    expect(contrast('mist-300', 'midnight-950')).toBeCloseTo(10.09, 1);
  });
});
