// Error codes, HTTP statuses and user-safe default messages (design.md §17.3). The API returns
// `{ error: { code, message, fieldErrors?, requestId } }`; the client maps codes to recovery actions.

export const ERROR_CODES = {
  VALIDATION_FAILED: { status: 400, message: 'Some details need fixing before this can be saved.' },
  UNAUTHENTICATED: { status: 401, message: 'Please sign in to continue.' },
  INVALID_CREDENTIALS: { status: 401, message: 'Email or password is incorrect.' },
  FORBIDDEN_ORIGIN: { status: 403, message: 'This request came from an unexpected website and was blocked.' },
  REGISTRATION_CLOSED: { status: 403, message: 'New accounts are closed on this server.' },
  NOT_FOUND: { status: 404, message: "We couldn't find that." },
  CONFLICT: { status: 409, message: 'This changed since you opened it. Reload to see the latest version; your unsaved text is kept.' },
  EMAIL_TAKEN: { status: 409, message: "That email can't be used for a new account. Try signing in instead." },
  CONSENT_REQUIRED: { status: 409, message: 'You haven’t turned on this AI feature. You can turn it on in Settings or do this step yourself.' },
  INVALID_STATE: { status: 409, message: "That can't be done right now." },
  PAYLOAD_TOO_LARGE: { status: 413, message: 'This file is larger than Echoes accepts for its type.' },
  STORAGE_QUOTA_EXCEEDED: { status: 413, message: 'Your archive is out of storage space.' },
  UNSUPPORTED_MEDIA_TYPE: { status: 415, message: "Echoes can't keep this kind of file." },
  RATE_LIMITED: { status: 429, message: 'Too many attempts. Please wait a little and try again.' },
  QUOTA_EXCEEDED: { status: 429, message: 'You’ve reached today’s limit for this AI feature.' },
  PROVIDER_ERROR: { status: 502, message: 'The AI service didn’t respond properly. Your original is safe; try again or do this step yourself.' },
  CAPABILITY_UNAVAILABLE: { status: 503, message: 'This AI feature isn’t set up on this server. You can do this step yourself.' },
  INTERNAL: { status: 500, message: 'Something went wrong on our side. Nothing you saved was lost.' },
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;
export type FieldErrors = Record<string, string[]>;

export interface ApiErrorBody {
  error: { code: ErrorCode; message: string; fieldErrors?: FieldErrors; requestId: string; retryAfterSeconds?: number };
}

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && Object.hasOwn(ERROR_CODES, value);
}

export type Result<T, E = FieldErrors> = { ok: true; value: T } | { ok: false; errors: E };
