// Applies the SQL files in drizzle/ in order, once each (design.md §23). Applied files are recorded
// in echoes_migrations; never edit an applied file, add a new numbered one.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { rows, type Database } from './client.ts';

export const MIGRATIONS_DIR = fileURLToPath(new URL('../../../drizzle/', import.meta.url));
const FILE_NAME = /^\d{4}_[a-z0-9_]+\.sql$/;

export async function migrate(database: Database, dir = MIGRATIONS_DIR): Promise<string[]> {
  await database.execScript('CREATE TABLE IF NOT EXISTS echoes_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());');
  const applied = new Set((await rows<{ name: string }>(database.db, sql`select name from echoes_migrations`)).map((r) => r.name));
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const ran: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    // The name is interpolated into the script below, so only our own strict naming is accepted.
    if (!FILE_NAME.test(file)) throw new Error(`Migration file name ${JSON.stringify(file)} doesn't match NNNN_name.sql`);
    const script = readFileSync(join(dir, file), 'utf8');
    await database.execScript(`BEGIN;\n${script}\nINSERT INTO echoes_migrations (name) VALUES ('${file}');\nCOMMIT;`);
    ran.push(file);
  }
  return ran;
}
