// Structured logging (design.md §18.3, Req 43.6). Log IDs, codes, sizes and durations only: never
// memory content, transcripts, prompts, AI output, file names, passwords, tokens, cookies or keys.
import { pino, type Logger } from 'pino';
import type { LogLevel } from './config.ts';

export type { Logger };

export const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'headers.cookie',
  'headers.authorization',
  '*.password',
  '*.newPassword',
  '*.currentPassword',
  '*.token',
  '*.apiKey',
  '*.recoveryCode',
  '*.content',
  '*.text',
  '*.transcript',
  '*.prompt',
];

export function createLogger(level: LogLevel): Logger {
  return pino({
    level,
    base: null,
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
  });
}
