// Accounts, sessions and recovery (Req 1–3, design.md §18.1). Account tables aren't user-scoped,
// so this module uses withSystemTx (allow-listed in db/system-access.ts). Every query still names
// the exact user it touches.
import { and, eq, gt, isNull, lte, ne } from 'drizzle-orm';
import { LIMITS } from '#shared/limits.ts';
import { AppError } from '../errors.ts';
import type { AppDeps } from '../deps.ts';
import { sessions, users, type UserRow } from '../db/schema.ts';
import { withSystemTx } from '../db/tx.ts';
import { hashPassword, PASSWORD_MESSAGES, passwordProblem, verifyPassword } from '../security/passwords.ts';
import { hashRecoveryCode, newRecoveryCode, randomToken, sha256Hex } from '../security/tokens.ts';

export const SESSION_IDLE_MS = 14 * 24 * 3600 * 1000;
export const SESSION_ABSOLUTE_MS = 30 * 24 * 3600 * 1000;
const SLIDE_AFTER_MS = 5 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000;

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  onboardingCompleted: boolean;
  hasRecoveryCode: boolean;
  textScale: 'standard' | 'large' | 'larger';
  motion: 'system' | 'reduce';
  birthYear: number | null;
  isDemo: boolean;
  demoExpiresAt: string | null;
}

export function toSessionUser(u: UserRow): SessionUser {
  return {
    id: u.id,
    email: u.email,
    displayName: u.displayName,
    onboardingCompleted: u.onboardingCompletedAt !== null,
    hasRecoveryCode: u.recoveryCodeHash !== null,
    textScale: u.textScale,
    motion: u.motion,
    birthYear: u.birthYear,
    isDemo: u.isDemo,
    demoExpiresAt: u.demoExpiresAt?.toISOString() ?? null,
  };
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

let dummyHash: Promise<string> | null = null;
/** A hash to verify against when the email is unknown, so timing doesn't reveal which emails exist. */
function dummy(deps: AppDeps): Promise<string> {
  dummyHash ??= hashPassword(randomToken(), deps.scrypt);
  return dummyHash;
}

export interface SessionMeta {
  ip: string;
  userAgent: string;
}

async function createSession(deps: AppDeps, userId: string, userAgent: string): Promise<string> {
  const token = randomToken(32);
  const now = deps.clock.now();
  await withSystemTx(deps.db, (tx) =>
    tx.insert(sessions).values({
      userId,
      tokenHash: sha256Hex(token),
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + SESSION_IDLE_MS),
      userAgent: userAgent.slice(0, 200),
    }),
  );
  return token;
}

function assertPasswordAllowed(password: string, field: string, context: { email?: string; displayName?: string }): void {
  const problem = passwordProblem(password, context);
  if (problem) throw new AppError('VALIDATION_FAILED', { fieldErrors: { [field]: [PASSWORD_MESSAGES[problem]] } });
}

export async function register(
  deps: AppDeps,
  input: { displayName: string; email: string; password: string },
  meta: SessionMeta,
): Promise<{ user: SessionUser; token: string }> {
  const decision = deps.limiter.hit(`register:${meta.ip}`, 10, WINDOW_MS);
  if (!decision.allowed) throw new AppError('RATE_LIMITED', { retryAfterSeconds: decision.retryAfterSeconds });
  if (!deps.config.allowRegistration) throw new AppError('REGISTRATION_CLOSED');
  assertPasswordAllowed(input.password, 'password', { email: input.email, displayName: input.displayName });
  const passwordHash = await hashPassword(input.password, deps.scrypt);
  const emailNormalized = normalizeEmail(input.email);
  const created = await withSystemTx(deps.db, async (tx) => {
    const [existing] = await tx.select({ id: users.id }).from(users).where(eq(users.emailNormalized, emailNormalized)).limit(1);
    if (existing) return null;
    const [row] = await tx
      .insert(users)
      .values({ email: input.email.trim(), emailNormalized, displayName: input.displayName, passwordHash })
      .onConflictDoNothing()
      .returning();
    return row ?? null;
  });
  // Same response whatever the existing account is (Req 1.3).
  if (!created) throw new AppError('EMAIL_TAKEN');
  const token = await createSession(deps, created.id, meta.userAgent);
  return { user: toSessionUser(created), token };
}

export async function login(deps: AppDeps, input: { email: string; password: string }, meta: SessionMeta): Promise<{ user: SessionUser; token: string }> {
  const emailNormalized = normalizeEmail(input.email);
  const key = `login:${emailNormalized}`;
  const gate = deps.limiter.check(key, 5);
  if (!gate.allowed) throw new AppError('RATE_LIMITED', { retryAfterSeconds: gate.retryAfterSeconds });
  const [user] = await withSystemTx(deps.db, (tx) => tx.select().from(users).where(eq(users.emailNormalized, emailNormalized)).limit(1));
  const ok = await verifyPassword(input.password, user?.passwordHash ?? (await dummy(deps)));
  if (!user || !ok) {
    deps.limiter.record(key, WINDOW_MS);
    throw new AppError('INVALID_CREDENTIALS');
  }
  deps.limiter.reset(key);
  const token = await createSession(deps, user.id, meta.userAgent);
  return { user: toSessionUser(user), token };
}

export async function logout(deps: AppDeps, sessionId: string): Promise<void> {
  await withSystemTx(deps.db, (tx) => tx.delete(sessions).where(eq(sessions.id, sessionId)));
}

/** Looks up a session by its token and slides the idle expiry (Req 2.4). */
export async function resolveSession(deps: AppDeps, token: string): Promise<{ user: SessionUser; sessionId: string } | null> {
  if (token.length < 20 || token.length > 100) return null;
  const now = deps.clock.now();
  return withSystemTx(deps.db, async (tx) => {
    const [row] = await tx
      .select({ session: sessions, user: users })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.tokenHash, sha256Hex(token)), gt(sessions.expiresAt, now)))
      .limit(1);
    if (!row) return null;
    const absoluteEnd = row.session.createdAt.getTime() + SESSION_ABSOLUTE_MS;
    if (now.getTime() >= absoluteEnd) {
      await tx.delete(sessions).where(eq(sessions.id, row.session.id));
      return null;
    }
    if (now.getTime() - row.session.lastSeenAt.getTime() > SLIDE_AFTER_MS) {
      await tx
        .update(sessions)
        .set({ lastSeenAt: now, expiresAt: new Date(Math.min(absoluteEnd, now.getTime() + SESSION_IDLE_MS)) })
        .where(eq(sessions.id, row.session.id));
    }
    return { user: toSessionUser(row.user), sessionId: row.session.id };
  });
}

export async function getSessionUser(deps: AppDeps, userId: string): Promise<SessionUser> {
  const [user] = await withSystemTx(deps.db, (tx) => tx.select().from(users).where(eq(users.id, userId)).limit(1));
  if (!user) throw new AppError('UNAUTHENTICATED');
  return toSessionUser(user);
}

async function checkPassword(deps: AppDeps, userId: string, password: string, field: string): Promise<UserRow> {
  const [user] = await withSystemTx(deps.db, (tx) => tx.select().from(users).where(eq(users.id, userId)).limit(1));
  if (!user) throw new AppError('UNAUTHENTICATED');
  const key = `password-check:${userId}`;
  const gate = deps.limiter.check(key, 5);
  if (!gate.allowed) throw new AppError('RATE_LIMITED', { retryAfterSeconds: gate.retryAfterSeconds });
  if (!(await verifyPassword(password, user.passwordHash))) {
    deps.limiter.record(key, WINDOW_MS);
    throw new AppError('VALIDATION_FAILED', { fieldErrors: { [field]: ['That password isn’t right.'] } });
  }
  return user;
}

/** Changes the password and signs out every other session (Req 3.4). */
export async function changePassword(deps: AppDeps, userId: string, sessionId: string, input: { currentPassword: string; newPassword: string }): Promise<void> {
  const user = await checkPassword(deps, userId, input.currentPassword, 'currentPassword');
  assertPasswordAllowed(input.newPassword, 'newPassword', { email: user.email, displayName: user.displayName });
  const passwordHash = await hashPassword(input.newPassword, deps.scrypt);
  await withSystemTx(deps.db, async (tx) => {
    await tx.update(users).set({ passwordHash, updatedAt: deps.clock.now() }).where(eq(users.id, userId));
    await tx.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.id, sessionId)));
  });
}

/** The first recovery code, issued during onboarding when none exists yet (Req 3.1). */
export async function issueFirstRecoveryCode(deps: AppDeps, userId: string): Promise<string> {
  const code = newRecoveryCode();
  const updated = await withSystemTx(deps.db, (tx) =>
    tx
      .update(users)
      .set({ recoveryCodeHash: hashRecoveryCode(code), updatedAt: deps.clock.now() })
      .where(and(eq(users.id, userId), isNull(users.recoveryCodeHash)))
      .returning({ id: users.id }),
  );
  if (updated.length === 0) throw new AppError('INVALID_STATE', { message: 'You already have a recovery code. Make a new one in Settings with your password.' });
  return code;
}

/** Replaces the recovery code; needs the current password (Req 3.5). */
export async function regenerateRecoveryCode(deps: AppDeps, userId: string, currentPassword: string): Promise<string> {
  await checkPassword(deps, userId, currentPassword, 'currentPassword');
  const code = newRecoveryCode();
  await withSystemTx(deps.db, (tx) => tx.update(users).set({ recoveryCodeHash: hashRecoveryCode(code), updatedAt: deps.clock.now() }).where(eq(users.id, userId)));
  return code;
}

/**
 * Resets a forgotten password with a recovery code (Req 3.2–3.3): sets the new password, signs out
 * every session, uses up the code and returns a new one, shown once. Failures look the same
 * whatever went wrong and count toward the email's sign-in limit.
 */
export async function recover(
  deps: AppDeps,
  input: { email: string; recoveryCode: string; newPassword: string },
  meta: SessionMeta,
): Promise<{ user: SessionUser; token: string; recoveryCode: string }> {
  const emailNormalized = normalizeEmail(input.email);
  const key = `login:${emailNormalized}`;
  const gate = deps.limiter.check(key, 5);
  if (!gate.allowed) throw new AppError('RATE_LIMITED', { retryAfterSeconds: gate.retryAfterSeconds });
  const fail = () => {
    deps.limiter.record(key, WINDOW_MS);
    return new AppError('INVALID_CREDENTIALS', { message: 'That email and recovery code don’t match.' });
  };
  const [user] = await withSystemTx(deps.db, (tx) => tx.select().from(users).where(eq(users.emailNormalized, emailNormalized)).limit(1));
  if (!user?.recoveryCodeHash || user.recoveryCodeHash !== hashRecoveryCode(input.recoveryCode)) throw fail();
  assertPasswordAllowed(input.newPassword, 'newPassword', { email: user.email, displayName: user.displayName });
  const passwordHash = await hashPassword(input.newPassword, deps.scrypt);
  const nextCode = newRecoveryCode();
  const changed = await withSystemTx(deps.db, async (tx) => {
    const rows = await tx
      .update(users)
      .set({ passwordHash, recoveryCodeHash: hashRecoveryCode(nextCode), updatedAt: deps.clock.now() })
      .where(and(eq(users.id, user.id), eq(users.recoveryCodeHash, user.recoveryCodeHash ?? '')))
      .returning();
    if (rows.length > 0) await tx.delete(sessions).where(eq(sessions.userId, user.id));
    return rows[0] ?? null;
  });
  if (!changed) throw fail();
  deps.limiter.reset(key);
  const token = await createSession(deps, user.id, meta.userAgent);
  return { user: toSessionUser(changed), token, recoveryCode: nextCode };
}

export async function completeOnboarding(deps: AppDeps, userId: string, birthYear: number | null): Promise<SessionUser> {
  const currentYear = deps.clock.now().getUTCFullYear();
  if (birthYear !== null && (birthYear < LIMITS.birthYearMin || birthYear > currentYear)) {
    throw new AppError('VALIDATION_FAILED', { fieldErrors: { birthYear: [`Enter a year between ${LIMITS.birthYearMin} and ${currentYear}.`] } });
  }
  const [row] = await withSystemTx(deps.db, (tx) =>
    tx
      .update(users)
      .set({ onboardingCompletedAt: deps.clock.now(), birthYear, updatedAt: deps.clock.now() })
      .where(eq(users.id, userId))
      .returning(),
  );
  if (!row) throw new AppError('UNAUTHENTICATED');
  return toSessionUser(row);
}

export async function deleteExpiredSessions(deps: AppDeps): Promise<number> {
  const rows = await withSystemTx(deps.db, (tx) => tx.delete(sessions).where(lte(sessions.expiresAt, deps.clock.now())).returning({ id: sessions.id }));
  return rows.length;
}
