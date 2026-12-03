// Authentication, sessions and recovery (Req 1–4).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, ORIGIN, type TestContext } from '../support/test-app.ts';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(async () => {
  await ctx.close();
});

const register = (body: Record<string, unknown>, headers: Record<string, string> = {}) => ctx.request('/api/auth/register', { method: 'POST', json: body, headers });

describe('registration (Req 1)', () => {
  it('creates the account, starts a session and reports onboarding as pending (Req 1.1)', async () => {
    const res = await register({ displayName: 'Ada', email: 'ada@example.test', password: 'a long enough sentence' });
    expect(res.status).toBe(201);
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^echoes_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const body = (await res.json()) as { user: { onboardingCompleted: boolean; email: string } };
    expect(body.user).toMatchObject({ onboardingCompleted: false, email: 'ada@example.test' });
    const session = await ctx.request('/api/auth/session', { cookie: cookie.split(';')[0] ?? '' });
    expect(((await session.json()) as { user: { email: string } }).user.email).toBe('ada@example.test');
  });

  it('names the failed rule for short and common passwords (Req 1.2)', async () => {
    const short = await register({ displayName: 'B', email: 'b@example.test', password: 'short' });
    expect(short.status).toBe(400);
    expect(((await short.json()) as { error: { fieldErrors: Record<string, string[]> } }).error.fieldErrors['password']?.[0]).toMatch(/at least 12/);
    const common = await register({ displayName: 'B', email: 'b@example.test', password: 'password1234' });
    expect(common.status).toBe(400);
    expect(((await common.json()) as { error: { fieldErrors: Record<string, string[]> } }).error.fieldErrors['password']?.[0]).toMatch(/too common/);
  });

  it('rejects a taken email without revealing anything about the account (Req 1.3)', async () => {
    await register({ displayName: 'C', email: 'c@example.test', password: 'another fine sentence' });
    const again = await register({ displayName: 'Someone else', email: 'C@Example.test ', password: 'a different sentence' });
    expect(again.status).toBe(409);
    const text = await again.text();
    expect(text).not.toMatch(/"C"|displayName|created/);
  });

  it('never returns a password hash (Req 1.4)', async () => {
    const res = await register({ displayName: 'D', email: 'd@example.test', password: 'yet another sentence' });
    expect(await res.text()).not.toMatch(/scrypt\$|passwordHash/);
  });

  it('limits registrations per IP to 10 in 15 minutes, with Retry-After (Req 1.5)', async () => {
    const isolated = await createTestContext();
    try {
      let last: Response | null = null;
      for (let i = 0; i < 11; i++) {
        last = await isolated.request('/api/auth/register', { method: 'POST', json: { displayName: 'R', email: `r${i}@example.test`, password: 'rate limited sentence' } });
      }
      expect(last?.status).toBe(429);
      expect(Number(last?.headers.get('retry-after'))).toBeGreaterThan(0);
    } finally {
      await isolated.close();
    }
  });

  it('refuses sign-ups when ALLOW_REGISTRATION=false (Req 1.6)', async () => {
    const closed = await createTestContext({ env: { ALLOW_REGISTRATION: 'false' } });
    try {
      const res = await closed.request('/api/auth/register', { method: 'POST', json: { displayName: 'E', email: 'e@example.test', password: 'closed for now sentence' } });
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe('REGISTRATION_CLOSED');
    } finally {
      await closed.close();
    }
  });
});

describe('sign-in and sessions (Req 2)', () => {
  it('uses one message for a wrong email and a wrong password (Req 2.2)', async () => {
    const user = await ctx.signUp('Grace');
    const wrongPassword = await ctx.request('/api/auth/login', { method: 'POST', json: { email: user.email, password: 'not the password at all' } });
    const wrongEmail = await ctx.request('/api/auth/login', { method: 'POST', json: { email: 'nobody@example.test', password: 'not the password at all' } });
    expect(wrongPassword.status).toBe(401);
    expect(wrongEmail.status).toBe(401);
    const a = (await wrongPassword.json()) as { error: { message: string } };
    const b = (await wrongEmail.json()) as { error: { message: string } };
    expect(a.error.message).toBe('Email or password is incorrect.');
    expect(b.error.message).toBe(a.error.message);
  });

  it('locks an email for 15 minutes after 5 failures (Req 2.3)', async () => {
    const user = await ctx.signUp('Hedy');
    for (let i = 0; i < 5; i++) await ctx.request('/api/auth/login', { method: 'POST', json: { email: user.email, password: 'wrong password here' } });
    const locked = await ctx.request('/api/auth/login', { method: 'POST', json: { email: user.email, password: user.password } });
    expect(locked.status).toBe(429);
    ctx.clock.advance(15 * 60 * 1000 + 1000);
    const ok = await ctx.request('/api/auth/login', { method: 'POST', json: { email: user.email, password: user.password } });
    expect(ok.status).toBe(200);
  });

  it('expires sessions after 14 idle days (Req 2.4)', async () => {
    const user = await ctx.signUp('Ida');
    expect((await user.request('/api/memories')).status).toBe(200);
    ctx.clock.advance(15 * 24 * 3600 * 1000);
    expect((await user.request('/api/memories')).status).toBe(401);
  });

  it('signs out on the server (Req 2.5)', async () => {
    const user = await ctx.signUp('Joan');
    const out = await user.request('/api/auth/logout', { method: 'POST' });
    expect(out.status).toBe(200);
    expect(out.headers.get('set-cookie')).toMatch(/echoes_session=;|Max-Age=0/);
    expect((await user.request('/api/memories')).status).toBe(401);
  });

  it('answers protected routes with 401 when signed out (Req 2.6)', async () => {
    const res = await ctx.request('/api/memories');
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects state changes from another origin and non-JSON bodies (Req 2.7)', async () => {
    const user = await ctx.signUp('Kay');
    const foreign = await user.request('/api/memories', { method: 'POST', json: { kind: 'written', title: 'x' }, headers: { origin: 'https://evil.example' } });
    expect(foreign.status).toBe(403);
    const form = await ctx.request('/api/memories', { method: 'POST', body: 'title=x', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: user.cookie, origin: ORIGIN } });
    expect(form.status).toBe(415);
  });

  it('sets Secure and the __Host- prefix in production (Req 2.1)', async () => {
    const prod = await createTestContext({ env: { NODE_ENV: 'test', SESSION_COOKIE_SECURE: 'true' } });
    try {
      const res = await prod.request('/api/auth/register', { method: 'POST', json: { displayName: 'L', email: 'l@example.test', password: 'secure cookie sentence' } });
      const cookie = res.headers.get('set-cookie') ?? '';
      expect(cookie).toMatch(/^__Host-echoes_session=/);
      expect(cookie).toMatch(/Secure/);
      expect(cookie).toMatch(/Path=\//);
    } finally {
      await prod.close();
    }
  });
});

describe('recovery codes and password changes (Req 3)', () => {
  it('issues a recovery code once, then recovers the account with it and rotates it (Req 3.1–3.2)', async () => {
    const user = await ctx.signUp('Mary');
    const first = await user.json<{ recoveryCode: string }>('/api/onboarding/recovery-code', { method: 'POST' });
    expect(first.recoveryCode).toMatch(/^([0-9A-Z]{4}-){5}[0-9A-Z]{4}$/);
    expect((await user.request('/api/onboarding/recovery-code', { method: 'POST' })).status).toBe(409);
    const recovered = await ctx.request('/api/auth/recover', { method: 'POST', json: { email: user.email, recoveryCode: first.recoveryCode.toLowerCase(), newPassword: 'my brand new sentence' } });
    expect(recovered.status).toBe(200);
    const body = (await recovered.json()) as { recoveryCode: string };
    expect(body.recoveryCode).not.toBe(first.recoveryCode);
    // The old session was revoked and the old code is used up.
    expect((await user.request('/api/memories')).status).toBe(401);
    const reuse = await ctx.request('/api/auth/recover', { method: 'POST', json: { email: user.email, recoveryCode: first.recoveryCode, newPassword: 'another new sentence' } });
    expect(reuse.status).toBe(401);
    const login = await ctx.request('/api/auth/login', { method: 'POST', json: { email: user.email, password: 'my brand new sentence' } });
    expect(login.status).toBe(200);
  });

  it('requires the current password to change it, and signs out other sessions (Req 3.4)', async () => {
    const user = await ctx.signUp('Nina');
    const second = await ctx.request('/api/auth/login', { method: 'POST', json: { email: user.email, password: user.password } });
    const otherCookie = (second.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const wrong = await user.request('/api/auth/password', { method: 'POST', json: { currentPassword: 'not my password', newPassword: 'a fresh new sentence' } });
    expect(wrong.status).toBe(400);
    const ok = await user.request('/api/auth/password', { method: 'POST', json: { currentPassword: user.password, newPassword: 'a fresh new sentence' } });
    expect(ok.status).toBe(200);
    expect((await user.request('/api/memories')).status).toBe(200);
    expect((await ctx.request('/api/memories', { cookie: otherCookie })).status).toBe(401);
  });

  it('requires the current password to regenerate the recovery code (Req 3.5)', async () => {
    const user = await ctx.signUp('Olga');
    expect((await user.request('/api/auth/recovery-code', { method: 'POST', json: { currentPassword: 'wrong one' } })).status).toBe(400);
    const res = await user.json<{ recoveryCode: string }>('/api/auth/recovery-code', { method: 'POST', json: { currentPassword: user.password } });
    expect(res.recoveryCode).toMatch(/-/);
  });
});

describe('onboarding and consent (Req 4)', () => {
  it('can’t complete onboarding before the privacy explanation is confirmed (Req 4.6)', async () => {
    const user = await ctx.signUp('Pia');
    expect((await user.request('/api/onboarding/complete', { method: 'POST', json: { birthYear: null } })).status).toBe(409);
    await user.json('/api/consents', { method: 'POST', json: { capability: 'privacy_notice', granted: true } });
    const done = await user.json<{ user: { onboardingCompleted: boolean } }>('/api/onboarding/complete', { method: 'POST', json: { birthYear: 1960 } });
    expect(done.user.onboardingCompleted).toBe(true);
  });

  it('keeps every consent choice as history with its statement version (Req 4.4)', async () => {
    const user = await ctx.signUp('Quinn');
    const initial = await user.json<{ consents: Record<string, { granted: boolean }> }>('/api/consents');
    expect(initial.consents['ai_transcription']?.granted).toBe(false);
    await user.json('/api/consents', { method: 'POST', json: { capability: 'ai_transcription', granted: true } });
    await user.json('/api/consents', { method: 'POST', json: { capability: 'ai_transcription', granted: false } });
    const history = await user.json<{ history: { capability: string; granted: boolean; statementVersion: string }[] }>('/api/consents/history');
    const transcription = history.history.filter((h) => h.capability === 'ai_transcription');
    expect(transcription.map((h) => h.granted)).toEqual([false, true]);
    expect(transcription[0]?.statementVersion).toMatch(/^privacy-/);
  });

  it('suggests chapters from a birth year (Req 4.5)', async () => {
    const user = await ctx.signUp('Rae');
    const res = await user.json<{ suggestions: { title: string; startDate: string }[] }>('/api/chapters/suggest', { method: 'POST', json: { birthYear: 1990 } });
    expect(res.suggestions.map((s) => s.title)).toEqual(['Childhood', 'School days', 'College', 'First job']);
    expect(res.suggestions[0]?.startDate).toBe('1990-01-01');
  });
});
