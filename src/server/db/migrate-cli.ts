// `npm run db:migrate`: applies pending migrations and exits. With PGlite, stop the server first:
// only one process can open an embedded database directory at a time.
import { loadConfig } from '../config.ts';
import { openDatabase } from './client.ts';
import { migrate } from './migrate.ts';

const result = loadConfig(process.env);
if (!result.ok) {
  console.error(`Invalid configuration:\n- ${result.errors.join('\n- ')}`);
  process.exit(1);
}
const { database } = result.config;
const db = await openDatabase(database.kind === 'pglite' ? { kind: 'pglite', dataDir: database.dataDir } : { kind: 'postgres', url: database.url });
try {
  const ran = await migrate(db);
  console.log(ran.length ? `Applied ${ran.length} migration(s): ${ran.join(', ')}` : 'The database is up to date.');
} finally {
  await db.close();
}
