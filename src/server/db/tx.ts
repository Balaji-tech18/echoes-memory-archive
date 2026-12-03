// Transaction helpers (design.md §5.1, AD-4). withUserTx runs as the restricted role echoes_app with
// app.user_id set, so row-level security applies to everything inside. Queries inside must still
// filter by owner_id explicitly: RLS is the second line of defense, not the first.
import { sql } from 'drizzle-orm';
import type { Db, Tx } from './client.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function withUserTx<T>(db: Db, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!UUID.test(userId)) throw new Error('withUserTx needs a user ID');
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    await tx.execute(sql`set local role echoes_app`);
    return fn(tx);
  });
}

/**
 * Runs without RLS, as the connecting role. Allowed only in the modules listed in
 * system-access.ts (auth and sessions, job claiming, share access, maintenance and account
 * deletion); tests/integration/system-access.test.ts enforces the list.
 */
export async function withSystemTx<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(fn);
}
