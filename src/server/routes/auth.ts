// /api/auth/* (Req 1–3) and onboarding (Req 4). Thin: validate, call the service, set cookies.
import type { Hono } from 'hono';
import { z } from 'zod';
import { consentSchema, loginSchema, onboardingCompleteSchema, passwordChangeSchema, passwordConfirmSchema, recoverSchema, registerSchema } from '#shared/schemas.ts';
import type { AppDeps } from '../deps.ts';
import { clientIp, currentUser, userId, validate, type AppEnv } from '../http.ts';
import { clearSessionCookie, requireUser, setSessionCookie } from '../middleware.ts';
import {
  changePassword,
  completeOnboarding,
  getSessionUser,
  issueFirstRecoveryCode,
  login,
  logout,
  recover,
  regenerateRecoveryCode,
  register,
} from '../services/auth.ts';
import { consentHistory, currentConsents, recordConsent } from '../services/consents.ts';
import { suggestChapters } from '../services/chapters.ts';
import { withUserTx } from '../db/tx.ts';
import { AppError } from '../errors.ts';

export function authRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  const meta = (c: Parameters<typeof clientIp>[0]) => ({ ip: clientIp(c, deps.config.trustProxy), userAgent: c.req.header('user-agent') ?? '' });

  app.post('/api/auth/register', validate('json', registerSchema), async (c) => {
    const { user, token } = await register(deps, c.req.valid('json'), meta(c));
    setSessionCookie(c, deps, token);
    return c.json({ user }, 201);
  });

  app.post('/api/auth/login', validate('json', loginSchema), async (c) => {
    const { user, token } = await login(deps, c.req.valid('json'), meta(c));
    setSessionCookie(c, deps, token);
    return c.json({ user });
  });

  app.post('/api/auth/logout', async (c) => {
    const sessionId = c.get('sessionId');
    if (sessionId) await logout(deps, sessionId);
    clearSessionCookie(c, deps);
    return c.json({ ok: true });
  });

  app.get('/api/auth/session', (c) => c.json({ user: c.get('user') }));

  app.post('/api/auth/recover', validate('json', recoverSchema), async (c) => {
    const { user, token, recoveryCode } = await recover(deps, c.req.valid('json'), meta(c));
    setSessionCookie(c, deps, token);
    return c.json({ user, recoveryCode });
  });

  app.post('/api/auth/password', requireUser, validate('json', passwordChangeSchema), async (c) => {
    await changePassword(deps, userId(c), c.get('sessionId') ?? '', c.req.valid('json'));
    return c.json({ ok: true });
  });

  app.post('/api/auth/recovery-code', requireUser, validate('json', passwordConfirmSchema), async (c) => {
    const recoveryCode = await regenerateRecoveryCode(deps, userId(c), c.req.valid('json').currentPassword);
    return c.json({ recoveryCode });
  });

  // --- Onboarding (Req 4) -------------------------------------------------------------------------
  app.post('/api/onboarding/recovery-code', requireUser, async (c) => {
    const recoveryCode = await issueFirstRecoveryCode(deps, userId(c));
    return c.json({ recoveryCode });
  });

  app.post('/api/onboarding/complete', requireUser, validate('json', onboardingCompleteSchema), async (c) => {
    const id = userId(c);
    const consents = await withUserTx(deps.db, id, (tx) => currentConsents(tx, id));
    // The privacy explanation can't be skipped (Req 4.6): it must have been acknowledged.
    if (!consents.privacy_notice.granted) throw new AppError('INVALID_STATE', { message: 'Please read and confirm the privacy explanation first.' });
    const user = await completeOnboarding(deps, id, c.req.valid('json').birthYear);
    return c.json({ user });
  });

  app.post('/api/chapters/suggest', requireUser, validate('json', z.strictObject({ birthYear: z.number().int().min(1900).max(2100) })), (c) => {
    const currentYear = deps.clock.now().getUTCFullYear();
    const { birthYear } = c.req.valid('json');
    if (birthYear > currentYear) throw new AppError('VALIDATION_FAILED', { fieldErrors: { birthYear: [`Enter a year up to ${currentYear}.`] } });
    return c.json({ suggestions: suggestChapters(birthYear, currentYear) });
  });

  // --- Consents (Req 4.3–4.4, 42.3, 42.6) ------------------------------------------------------------
  app.get('/api/consents', requireUser, async (c) => {
    const id = userId(c);
    return c.json({ consents: await withUserTx(deps.db, id, (tx) => currentConsents(tx, id)) });
  });

  app.get('/api/consents/history', requireUser, async (c) => c.json({ history: await consentHistory(deps.db, userId(c)) }));

  app.post('/api/consents', requireUser, validate('json', consentSchema), async (c) => {
    const id = userId(c);
    const { capability, granted } = c.req.valid('json');
    const report = deps.ai.report();
    const cap = capability === 'ai_transcription' ? report.transcription : capability === 'ai_generation' ? report.generation : capability === 'ai_cloud_embeddings' ? report.embeddings : null;
    if (granted && cap && !cap.available) throw new AppError('CAPABILITY_UNAVAILABLE', { message: 'This AI feature isn’t set up on this server, so it can’t be turned on.' });
    await withUserTx(deps.db, id, (tx) => recordConsent(tx, id, capability, granted, cap?.label ?? null));
    return c.json({ consents: await withUserTx(deps.db, id, (tx) => currentConsents(tx, id)) });
  });

  app.get('/api/auth/me', requireUser, async (c) => c.json({ user: await getSessionUser(deps, currentUser(c).id) }));
}
