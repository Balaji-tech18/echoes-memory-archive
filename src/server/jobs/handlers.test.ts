// classifyFailure (design.md §8, Req 13.2–13.3, 49.3): which failures are retried, and what the
// person reads while a job waits for another attempt and after it has stopped trying.
import { describe, expect, it } from 'vitest';
import { ProviderError } from '../ai/types.ts';
import { AppError } from '../errors.ts';
import { classifyFailure, JobError } from './handlers.ts';

describe('classifyFailure (Req 13.2–13.3)', () => {
  it.each(['TIMEOUT', 'NETWORK', 'RATE_LIMITED', 'SERVER_ERROR'] as const)('retries %s, with a final message that promises no further try (Req 49.3)', (code) => {
    const failure = classifyFailure(new ProviderError('transient', code, 'operator detail'));
    expect(failure).toMatchObject({ transient: true, code: `provider_${code.toLowerCase()}` });
    expect(failure.userMessage).toMatch(/Echoes will try again/);
    expect(failure.finalMessage).toMatch(/so Echoes stopped trying/);
    expect(failure.finalMessage).not.toMatch(/will try again/);
  });

  it('never retries a reply that failed validation, even one marked transient (Req 16.3)', () => {
    const failure = classifyFailure(new ProviderError('transient', 'INVALID_OUTPUT', 'bad JSON'));
    expect(failure).toMatchObject({ transient: false, code: 'provider_invalid_output' });
    expect(failure.finalMessage).toBeUndefined();
  });

  it.each(['AUTH', 'BAD_REQUEST', 'TOO_LARGE'] as const)('fails %s at once, without provider text', (code) => {
    const failure = classifyFailure(new ProviderError('permanent', code, 'secret provider text'));
    expect(failure.transient).toBe(false);
    expect(failure.finalMessage).toBeUndefined();
    expect(failure.userMessage).not.toContain('secret');
  });

  it('keeps job errors as written, uses the public message of app errors, and hides anything else (Req 43.5)', () => {
    expect(classifyFailure(new JobError('no_speech', 'No speech was found in this recording.'))).toEqual({ transient: false, code: 'no_speech', userMessage: 'No speech was found in this recording.' });
    expect(classifyFailure(new AppError('NOT_FOUND', { message: 'We couldn’t find that memory.' }))).toEqual({ transient: false, code: 'not_found', userMessage: 'We couldn’t find that memory.' });
    const unexpected = classifyFailure(new Error('select * from memories'));
    expect(unexpected).toMatchObject({ transient: false, code: 'internal' });
    expect(unexpected.userMessage).not.toContain('select');
  });
});
