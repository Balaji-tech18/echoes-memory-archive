// Typed fetch for the Echoes API (design.md §19). Same origin, session cookie, JSON bodies, and the
// person's local date in X-Client-Today. Failures become ApiError with the server's safe message.
import { ERROR_CODES, isErrorCode, type ErrorCode, type FieldErrors } from '#shared/errors.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly fieldErrors: FieldErrors;
  readonly requestId: string | null;
  readonly retryAfterSeconds: number | null;

  constructor(status: number, code: ErrorCode, message: string, fieldErrors: FieldErrors = {}, requestId: string | null = null, retryAfterSeconds: number | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.requestId = requestId;
    this.retryAfterSeconds = retryAfterSeconds;
  }

  static async from(res: Response): Promise<ApiError> {
    try {
      const body = (await res.json()) as { error?: { code?: unknown; message?: unknown; fieldErrors?: FieldErrors; requestId?: unknown; retryAfterSeconds?: unknown } };
      const e = body.error ?? {};
      const code = isErrorCode(e.code) ? e.code : res.status === 401 ? 'UNAUTHENTICATED' : 'INTERNAL';
      return new ApiError(
        res.status,
        code,
        typeof e.message === 'string' ? e.message : ERROR_CODES[code].message,
        e.fieldErrors ?? {},
        typeof e.requestId === 'string' ? e.requestId : res.headers.get('x-request-id'),
        typeof e.retryAfterSeconds === 'number' ? e.retryAfterSeconds : Number(res.headers.get('retry-after')) || null,
      );
    } catch {
      return new ApiError(res.status, res.status === 401 ? 'UNAUTHENTICATED' : 'INTERNAL', res.status >= 500 ? ERROR_CODES.INTERNAL.message : 'The request didn’t work. Please try again.', {}, res.headers.get('x-request-id'));
    }
  }
}

export class OfflineError extends Error {
  constructor() {
    super('You seem to be offline. Echoes will try again when the connection is back; nothing you typed is lost.');
    this.name = 'OfflineError';
  }
}

/** The person's local calendar date, used by the server for "today" checks (design.md §17.1). */
export function localToday(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface ApiInit {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  json?: unknown;
  signal?: AbortSignal;
}

export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const method = init.method ?? 'GET';
  const headers: Record<string, string> = { 'X-Client-Today': localToday(), Accept: 'application/json' };
  let body: string | undefined;
  if (init.json !== undefined || method === 'POST' || method === 'PUT' || method === 'PATCH') {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(init.json ?? {});
  }
  let res: Response;
  try {
    res = await fetch(path, { method, headers, credentials: 'same-origin', ...(body !== undefined ? { body } : {}), ...(init.signal ? { signal: init.signal } : {}) });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new OfflineError();
  }
  if (!res.ok) throw await ApiError.from(res);
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Uploads raw bytes with progress events (fetch has no upload progress), returning the JSON reply. */
export function uploadWithProgress<T>(url: string, file: Blob, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-Client-Today', localToday());
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = async () => {
      const res = new Response(xhr.responseText, { status: xhr.status, headers: { 'content-type': 'application/json', 'x-request-id': xhr.getResponseHeader('x-request-id') ?? '' } });
      if (xhr.status >= 200 && xhr.status < 300) resolve((xhr.responseText ? JSON.parse(xhr.responseText) : undefined) as T);
      else reject(await ApiError.from(res));
    };
    xhr.onerror = () => reject(new OfflineError());
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'));
    signal?.addEventListener('abort', () => xhr.abort());
    xhr.send(file);
  });
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError || error instanceof OfflineError) return error.message;
  return 'Something went wrong. Please try again.';
}

/** Builds a query string from defined values only. */
export function qs(params: Record<string, string | number | boolean | readonly string[] | null | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)) continue;
    p.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const mediaUrl = (assetId: string, variant: 'original' | 'display' | 'thumb' | 'poster' = 'original', download = false) =>
  `/api/media/${assetId}/content${qs({ variant: variant === 'original' ? undefined : variant, download: download ? '1' : undefined })}`;
