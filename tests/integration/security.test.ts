// Security baseline (Req 42.2, 43.3–43.6): headers, error shape, input validation, no secrets in
// the capability report.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, type TestContext, type TestUser } from '../support/test-app.ts';

let ctx: TestContext;
let user: TestUser;
beforeAll(async () => {
  ctx = await createTestContext({ env: { AI_GENERATION_API_KEY: 'test-key-not-real-1234' } });
  user = await ctx.signUp('Sec');
});
afterAll(async () => {
  await ctx.close();
});

describe('security headers (Req 43.4)', () => {
  it('sends a strict CSP, nosniff, referrer and permissions policies on every response', async () => {
    const res = await ctx.request('/api/health');
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('permissions-policy')).toContain('microphone=(self)');
    expect(res.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers.get('strict-transport-security')).toBeNull();
  });
});

describe('errors and validation (Req 43.3, 43.5)', () => {
  it('answers invalid input with 400 and field messages', async () => {
    const res = await user.request('/api/memories', { method: 'POST', json: { kind: 'spaceship', title: '' } });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string; fieldErrors: Record<string, string[]>; requestId: string } };
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(Object.keys(body.error.fieldErrors)).toEqual(expect.arrayContaining(['kind', 'title']));
    expect(body.error.requestId).toBeTruthy();
  });

  it('rejects unknown fields instead of silently ignoring them', async () => {
    const res = await user.request('/api/memories', { method: 'POST', json: { kind: 'written', title: 'x', ownerId: '00000000-0000-0000-0000-000000000000' } });
    expect(res.status).toBe(400);
  });

  it('never leaks stack traces, SQL or internals in errors', async () => {
    const res = await user.request('/api/memories', { method: 'POST', body: '{not json', headers: { 'content-type': 'application/json' } });
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).not.toMatch(/at \w+ \(|select |insert |stack|node_modules/i);
  });
});

describe('capabilities (Req 42.2)', () => {
  it('reports providers, models and location without any credential or base URL', async () => {
    const res = await ctx.request('/api/capabilities');
    const text = await res.text();
    expect(text).not.toContain('test-key-not-real');
    expect(text).not.toMatch(/apiKey|baseUrl|https?:\/\/api\./);
    const caps = JSON.parse(text) as { transcription: { available: boolean; requiresConsent: boolean } };
    expect(caps.transcription).toMatchObject({ available: true, requiresConsent: true });
  });
});
