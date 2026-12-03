// Request pipeline (design.md §5.1): requestId → secureHeaders → originGuard → session →
// [requireUser] → validation → service → error mapper.
import { randomUUID } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { ERROR_CODES, type ApiErrorBody } from '#shared/errors.ts';
import { AppError } from './errors.ts';
import type { AppDeps } from './deps.ts';
import { readClientToday, type AppContext, type AppEnv } from './http.ts';
import { resolveSession, SESSION_ABSOLUTE_MS } from './services/auth.ts';

export function requestId(deps: AppDeps): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const id = randomUUID();
    c.set('requestId', id);
    c.set('logger', deps.logger.child({ requestId: id }));
    c.set('user', null);
    c.set('sessionId', null);
    c.set('clientToday', readClientToday(c.req.header('x-client-today'), deps.clock.now()));
    c.header('X-Request-Id', id);
    const started = performance.now();
    await next();
    if (c.req.path.startsWith('/api/')) {
      c.get('logger').info({ method: c.req.method, route: c.req.routePath, status: c.res.status, ms: Math.round(performance.now() - started) }, 'request');
    }
  };
}

export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "worker-src 'self' blob:",
].join('; ');

/** Security headers on every response (Req 43.4, design.md §18.2). Media routes tighten the CSP. */
export function secureHeaders(deps: AppDeps): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    await next();
    const h = c.res.headers;
    if (!h.has('Content-Security-Policy')) h.set('Content-Security-Policy', CSP);
    h.set('X-Content-Type-Options', 'nosniff');
    h.set('Referrer-Policy', c.req.path.startsWith('/invite') ? 'no-referrer' : 'strict-origin-when-cross-origin');
    h.set('Permissions-Policy', 'microphone=(self), camera=(), geolocation=(), payment=(), usb=()');
    h.set('Cross-Origin-Opener-Policy', 'same-origin');
    h.set('X-Frame-Options', 'DENY');
    if (deps.config.env === 'production') h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    if (c.req.path.startsWith('/api/') && !h.has('Cache-Control')) h.set('Cache-Control', 'no-store');
  };
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const RAW_BODY_ROUTES = [/^\/api\/media\/[0-9a-f-]{36}\/content$/i];

/**
 * CSRF defense (Req 2.7): state-changing requests must come from the app's own origin, and JSON
 * endpoints must be called with a JSON content type (raw media uploads excepted). No CORS at all.
 */
export function originGuard(deps: AppDeps): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!c.req.path.startsWith('/api/') || !UNSAFE.has(c.req.method)) return next();
    const origin = c.req.header('origin');
    const site = c.req.header('sec-fetch-site');
    const sameOrigin = origin ? origin === deps.config.appOrigin : site === 'same-origin';
    if (!sameOrigin) throw new AppError('FORBIDDEN_ORIGIN');
    if (c.req.method !== 'DELETE' && !RAW_BODY_ROUTES.some((r) => r.test(c.req.path))) {
      const type = c.req.header('content-type') ?? '';
      if (!/^application\/json\b/i.test(type)) throw new AppError('UNSUPPORTED_MEDIA_TYPE', { message: 'Send this request as JSON.' });
    }
    return next();
  };
}

export function sessionMiddleware(deps: AppDeps): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const token = getCookie(c, deps.config.session.cookieName);
    if (token) {
      const resolved = await resolveSession(deps, token);
      if (resolved) {
        c.set('user', resolved.user);
        c.set('sessionId', resolved.sessionId);
      } else {
        clearSessionCookie(c, deps);
      }
    }
    return next();
  };
}

export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get('user')) throw new AppError('UNAUTHENTICATED');
  return next();
};

export function setSessionCookie(c: AppContext, deps: AppDeps, token: string): void {
  setCookie(c, deps.config.session.cookieName, token, {
    httpOnly: true,
    secure: deps.config.session.cookieSecure,
    sameSite: 'Lax',
    path: '/',
    maxAge: Math.floor(SESSION_ABSOLUTE_MS / 1000),
    // The configured name already carries the __Host- prefix when cookies are Secure; such a
    // cookie must be Secure, have Path=/ and no Domain, which these options guarantee.
  });
}

export function clearSessionCookie(c: AppContext, deps: AppDeps): void {
  deleteCookie(c, deps.config.session.cookieName, { path: '/', secure: deps.config.session.cookieSecure });
}

/**
 * What may be logged about an unexpected error: its type, a database error code and the stack
 * frames. Never the message: database errors quote the failed query and its parameters, which can
 * hold memory content (Req 43.6).
 */
export function safeErrorInfo(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { type: typeof error };
  const cause = (error as { cause?: unknown }).cause;
  const code = (cause as { code?: unknown } | undefined)?.code ?? (error as { code?: unknown }).code;
  const frames = (error.stack ?? '')
    .split('\n')
    .filter((line) => line.trimStart().startsWith('at '))
    .slice(0, 8)
    .map((line) => line.trim());
  return { name: error.name, ...(typeof code === 'string' ? { code } : {}), frames };
}

/** Maps errors to the API shape (Req 43.5): fixed messages, a request ID, no stack or SQL. */
export function errorHandler(error: Error, c: AppContext): Response {
  const requestId = c.get('requestId') ?? randomUUID();
  let appError: AppError;
  if (error instanceof AppError) appError = error;
  else if (error instanceof HTTPException && error.status === 400) appError = new AppError('VALIDATION_FAILED', { message: 'The request couldn’t be read. Please try again.' });
  else if (error instanceof HTTPException && error.status === 413) appError = new AppError('PAYLOAD_TOO_LARGE');
  else {
    appError = new AppError('INTERNAL');
    c.get('logger')?.error({ err: safeErrorInfo(error) }, 'unexpected error');
  }
  const body: ApiErrorBody = {
    error: {
      code: appError.code,
      message: appError.publicMessage || ERROR_CODES[appError.code].message,
      requestId,
      ...(appError.fieldErrors ? { fieldErrors: appError.fieldErrors } : {}),
      ...(appError.retryAfterSeconds ? { retryAfterSeconds: appError.retryAfterSeconds } : {}),
    },
  };
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  if (appError.retryAfterSeconds) headers['Retry-After'] = String(appError.retryAfterSeconds);
  return c.json(body, appError.status as 400, headers);
}
