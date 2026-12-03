// Password hashing and policy (design.md §18.1, Req 1.2, 1.4). scrypt with its parameters stored in
// the hash string (`scrypt$N$r$p$salt$hash`), so the cost can be raised later without breaking
// existing accounts.
import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { LIMITS } from '#shared/limits.ts';
import { COMMON_PASSWORDS } from './common-passwords.ts';

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
}

export const PRODUCTION_SCRYPT: ScryptParams = { N: 2 ** 15, r: 8, p: 3 };
/** Cheap parameters for the test suite only; hashes record their parameters, so this is safe. */
export const TEST_SCRYPT: ScryptParams = { N: 2 ** 10, r: 8, p: 1 };
const KEY_LENGTH = 32;

function scrypt(password: string, salt: Buffer, params: ScryptParams): Promise<Buffer> {
  const options: ScryptOptions = { N: params.N, r: params.r, p: params.p, maxmem: 256 * params.N * params.r + 1024 * 1024 };
  return new Promise((resolve, reject) => {
    scryptCb(password.normalize('NFKC'), salt, KEY_LENGTH, options, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashPassword(password: string, params: ScryptParams): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, params);
  return `scrypt$${params.N}$${params.r}$${params.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltText, keyText] = parts as [string, string, string, string, string, string];
  const params = { N: Number(n), r: Number(r), p: Number(p) };
  if (!Number.isInteger(params.N) || !Number.isInteger(params.r) || !Number.isInteger(params.p) || params.N < 2 || params.N > 2 ** 20) return false;
  const expected = Buffer.from(keyText, 'base64url');
  const actual = await scrypt(password, Buffer.from(saltText, 'base64url'), params);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export type PasswordProblem = 'too_short' | 'too_long' | 'common';

/** Returns the rule a password breaks, or null. Length is counted in Unicode code points. */
export function passwordProblem(password: string, context: { email?: string; displayName?: string } = {}): PasswordProblem | null {
  const length = [...password].length;
  if (length < LIMITS.password.min) return 'too_short';
  if (length > LIMITS.password.max) return 'too_long';
  const lower = password.toLowerCase();
  const compact = lower.replace(/[\s\-_.]/g, '');
  if (COMMON_PASSWORDS.has(lower) || COMMON_PASSWORDS.has(compact)) return 'common';
  if (/^(.)\1+$/.test(compact)) return 'common';
  if (isSequence(compact)) return 'common';
  const emailName = context.email?.split('@')[0]?.toLowerCase();
  if (emailName && emailName.length >= 4 && compact === emailName.replace(/[\s\-_.]/g, '')) return 'common';
  if (context.displayName && compact === context.displayName.toLowerCase().replace(/[\s\-_.]/g, '')) return 'common';
  return null;
}

function isSequence(text: string): boolean {
  if (text.length < 8) return false;
  let ascending = true;
  let descending = true;
  for (let i = 1; i < text.length; i++) {
    const diff = text.charCodeAt(i) - text.charCodeAt(i - 1);
    if (diff !== 1) ascending = false;
    if (diff !== -1) descending = false;
  }
  return ascending || descending;
}

export const PASSWORD_MESSAGES: Record<PasswordProblem, string> = {
  too_short: `Use at least ${LIMITS.password.min} characters. A short sentence you'll remember works well.`,
  too_long: `Use at most ${LIMITS.password.max} characters.`,
  common: 'This password is too common or too easy to guess. Try a short sentence only you would think of.',
};
