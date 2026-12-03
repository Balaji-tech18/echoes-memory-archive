// Opens the database: PGlite (embedded PostgreSQL) when DATABASE_URL is unset, otherwise managed
// PostgreSQL through postgres.js (design.md AD-2, §23). Both are wrapped by Drizzle with snake_case
// column naming, and both return dates and timestamps as Postgres text in raw queries.
import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { vector } from '@electric-sql/pglite-pgvector';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { drizzle as drizzlePostgres } from 'drizzle-orm/postgres-js';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import postgres from 'postgres';

export type Db = PgDatabase<PgQueryResultHKT>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type Queryable = Db | Tx;

export interface Database {
  kind: 'pglite' | 'postgres';
  db: Db;
  /** Runs a multi-statement SQL script (migrations only). */
  execScript(script: string): Promise<void>;
  close(): Promise<void>;
}

export type DatabaseTarget = { kind: 'pglite'; dataDir: string | null } | { kind: 'postgres'; url: string };

export async function openDatabase(target: DatabaseTarget): Promise<Database> {
  if (target.kind === 'pglite') {
    if (target.dataDir) mkdirSync(target.dataDir, { recursive: true });
    const client = await PGlite.create(target.dataDir ?? undefined, { extensions: { vector, pg_trgm } });
    const db = drizzlePglite({ client, casing: 'snake_case' }) as unknown as Db;
    return {
      kind: 'pglite',
      db,
      execScript: async (script) => {
        await client.exec(script);
      },
      close: () => client.close(),
    };
  }
  const client = postgres(target.url, { prepare: false, max: 10, onnotice: () => {} });
  const db = drizzlePostgres({ client, casing: 'snake_case' }) as unknown as Db;
  return {
    kind: 'postgres',
    db,
    execScript: async (script) => {
      await client.unsafe(script);
    },
    close: () => client.end({ timeout: 5 }),
  };
}

/** Runs a raw query and returns its rows, whichever driver is underneath. */
export async function rows<T>(q: Queryable, query: SQL): Promise<T[]> {
  const result: unknown = await q.execute(query);
  if (Array.isArray(result)) return result as T[];
  return ((result as { rows?: T[] }).rows ?? []) as T[];
}

/** Converts a timestamp from a raw query (Date, or Postgres text such as `2026-12-03 04:17:12.5+00`) to ISO 8601. */
export function toIso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') {
    const normalized = value.includes('T') ? value : value.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00');
    const d = new Date(normalized);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  throw new Error('Unreadable timestamp from the database');
}

export function toIsoOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : toIso(value);
}
