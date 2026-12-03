import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { CapabilitiesDto } from '#shared/api-types.ts';

const off = { available: false, label: null, model: null, location: null, policyUrl: null, requiresConsent: false } as const;
const capabilities: CapabilitiesDto = {
  transcription: off,
  generation: off,
  embeddings: off,
  registrationOpen: true,
  demoSandbox: false,
  limits: { transcriptionSecondsPerDay: 3600, generationRequestsPerDay: 50, storageQuotaBytes: 2 * 1024 ** 3 },
};

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

describe('App shell', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith('/api/auth/session')) return json({ user: null });
        if (url.startsWith('/api/capabilities')) return json(capabilities);
        return new Response('{}', { status: 404 });
      }),
    );
    vi.stubGlobal('scrollTo', vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // The landing page is loaded on demand, which takes a while when the whole suite runs in parallel.
  it('opens on the landing page with the tagline as the main heading (Req 44.1)', { timeout: 60_000 }, async () => {
    const { App } = await import('./App.tsx');
    render(<App />);
    const heading = await screen.findByRole('heading', { level: 1 }, { timeout: 50_000 });
    expect(heading.textContent).toContain('Technology changes.');
    expect(heading.textContent).toContain('Memories shouldn’t disappear with it.');
    expect(screen.getByRole('main')).toBeDefined();
    expect(screen.getAllByRole('link', { name: 'Start your archive' }).length).toBeGreaterThan(0);
    // The demo button appears only when the server enables the demo sandbox (Req 48.4).
    expect(screen.queryByRole('button', { name: 'Explore a demo archive' })).toBeNull();
  });
});
