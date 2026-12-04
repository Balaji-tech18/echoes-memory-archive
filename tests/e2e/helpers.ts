// Shared checks for the end-to-end suite: accessibility (Req 47.2), layout width (Req 46.3) and
// browser errors.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export const DEMO_STATE = '.cache/e2e/demo-state.json';

/**
 * Zero serious or critical axe-core violations under WCAG 2.2 AA rules (Req 47.2). `soft` records
 * a failure and lets the test go on, for journeys that should report every page's problems.
 */
export async function expectAccessible(page: Page, label: string, opts: { soft?: boolean } = {}): Promise<void> {
  await page.waitForLoadState('networkidle');
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const blocking = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const report = blocking.map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(' ')).slice(0, 5).join('\n  ')}`).join('\n');
  (opts.soft ? expect.soft : expect)(blocking, `${label}\n${report}`).toEqual([]);
}

/** No horizontal scrolling at the current width, except inside media viewers (Req 46.3). */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'page scrolls sideways').toBeLessThanOrEqual(1);
}

/** Collects uncaught page errors and console errors so a test can assert there were none. */
export function watchErrors(page: Page): () => string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    // A deliberate 401 from the session check, or 404s the test asked for, are not app errors.
    if (/status of (401|404|409)/.test(text)) return;
    errors.push(`console: ${text}`);
  });
  return () => errors;
}
