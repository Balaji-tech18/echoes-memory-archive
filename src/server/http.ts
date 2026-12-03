// Hono typing and small route helpers shared by every route module.
import { Readable } from 'node:stream';
import type { Context, ValidationTargets } from 'hono';
import { zValidator } from '@hono/zod-validator';
import type { z } from 'zod';
import { fieldErrorsFrom } from '#shared/schemas.ts';
import { parseIsoDate } from '#shared/memory-date.ts';
import { AppError } from './errors.ts';
import type { Logger } from './logger.ts';
import type { SessionUser } from './services/auth.ts';

export interface AppEnv {
  Variables: {
    requestId: string;
    logger: Logger;
    user: SessionUser | null;
    sessionId: string | null;
    clientToday: string;
  };
}

export type AppContext = Context<AppEnv>;

/** Validates one part of the request with Zod and answers 400 with field errors (Req 43.3). */
export function validate<Target extends keyof ValidationTargets, T extends z.ZodType>(target: Target, schema: T) {
  return zValidator(target, schema, (result) => {
    if (!result.success) throw new AppError('VALIDATION_FAILED', { fieldErrors: fieldErrorsFrom(result.error) });
  });
}

/** The signed-in user's ID. Only call behind requireUser. */
export function userId(c: AppContext): string {
  const user = c.get('user');
  if (!user) throw new AppError('UNAUTHENTICATED');
  return user.id;
}

export function currentUser(c: AppContext): SessionUser {
  const user = c.get('user');
  if (!user) throw new AppError('UNAUTHENTICATED');
  return user;
}

/**
 * The person's local date, sent by the web app as `X-Client-Today` (design.md §17.1). Accepted only
 * within a day of the server's UTC date, so it can't move "today" arbitrarily.
 */
export function readClientToday(header: string | undefined, serverNow: Date): string {
  const utc = serverNow.toISOString().slice(0, 10);
  if (!header || !parseIsoDate(header)) return utc;
  const diff = Math.abs(new Date(`${header}T12:00:00Z`).getTime() - new Date(`${utc}T12:00:00Z`).getTime());
  return diff <= 36 * 3600 * 1000 ? header : utc;
}

export const UUID_PARAM = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A UUID path parameter; anything else is treated as not found, never as a server error. */
export function idParam(c: AppContext, name: string): string {
  const value = c.req.param(name);
  if (!value || !UUID_PARAM.test(value)) throw new AppError('NOT_FOUND');
  return value.toLowerCase();
}

/**
 * A Response that streams a Node stream (files, PDFs, exports). When the browser stops reading,
 * for example when it seeks in a recording or cancels a download, the stream is destroyed with an
 * AbortError. That is expected and not logged; any other stream failure is reported to `onError`.
 */
export function streamResponse(stream: Readable, init: ResponseInit, onError?: (error: Error) => void): Response {
  stream.on('error', (error: Error) => {
    const code = (error as Error & { code?: string }).code;
    if (error.name === 'AbortError' || code === 'ABORT_ERR' || code === 'ERR_STREAM_PREMATURE_CLOSE') return;
    onError?.(error);
  });
  return new Response(Readable.toWeb(stream) as ReadableStream, init);
}

export function clientIp(c: AppContext, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
    if (forwarded) return forwarded;
  }
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)?.incoming;
  return incoming?.socket?.remoteAddress ?? 'local';
}
