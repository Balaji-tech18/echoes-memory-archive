// Errors thrown across service and route boundaries. The error handler turns them into the API
// error shape with a fixed, user-safe message (design.md §17.3, Req 43.5).
import { ERROR_CODES, type ErrorCode, type FieldErrors } from '#shared/errors.ts';

export interface AppErrorOptions {
  message?: string;
  fieldErrors?: FieldErrors;
  retryAfterSeconds?: number;
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly fieldErrors: FieldErrors | undefined;
  readonly retryAfterSeconds: number | undefined;
  /** Safe to show to the user; never contains content, SQL or provider output. */
  readonly publicMessage: string;

  constructor(code: ErrorCode, options: AppErrorOptions = {}) {
    super(options.message ?? ERROR_CODES[code].message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.status = ERROR_CODES[code].status;
    this.fieldErrors = options.fieldErrors;
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.publicMessage = options.message ?? ERROR_CODES[code].message;
  }
}

export const notFound = (what = 'that') => new AppError('NOT_FOUND', { message: `We couldn't find ${what}.` });

export function fieldError(field: string, message: string): AppError {
  return new AppError('VALIDATION_FAILED', { fieldErrors: { [field]: [message] } });
}
