// `npm run seed:demo` (Req 48.1): creates a demo account filled with the sample archive, processes
// its media and search index, and prints how to sign in. Stop the dev server first when using the
// embedded database: only one process can open a PGlite directory at a time.
import { eq } from 'drizzle-orm';
import { createRuntime } from '../src/server/bootstrap.ts';
import { loadConfig } from '../src/server/config.ts';
import { users } from '../src/server/db/schema.ts';
import { withSystemTx } from '../src/server/db/tx.ts';
import { normalizeEmail } from '../src/server/services/auth.ts';
import { createDemoUser, createSampleArchive } from '../src/server/services/demo.ts';
import { randomToken } from '../src/server/security/tokens.ts';

const result = loadConfig(process.env);
if (!result.ok) {
  console.error(`Invalid configuration:\n- ${result.errors.join('\n- ')}`);
  process.exit(1);
}
// Empty values (as copied from .env.example) mean "use the default".
const email = process.env['DEMO_EMAIL'] || 'demo@echoes.example';
const password = process.env['DEMO_PASSWORD'] || `memories-${randomToken(9)}`;
const runtime = await createRuntime({ ...result.config, migrateOnStart: true });
try {
  const { deps } = runtime;
  const [existing] = await withSystemTx(deps.db, (tx) => tx.select({ id: users.id }).from(users).where(eq(users.emailNormalized, normalizeEmail(email))));
  if (existing) {
    console.log(`A demo account for ${email} already exists. Delete it in Settings, or set DEMO_EMAIL to create another.`);
  } else {
    const user = await createDemoUser(deps, { email, displayName: 'Meera', password, isDemo: false, expiresAt: null });
    const { memories } = await createSampleArchive(deps, user.id, new Date().toISOString().slice(0, 10));
    console.log(`Created ${memories} sample memories. Processing photos, recordings and the search index…`);
    const ran = await runtime.worker.drain(500);
    console.log(`Done (${ran} background jobs).\n\nSign in at ${result.config.appOrigin}/sign-in with:\n  email:    ${email}\n  password: ${password}\n`);
  }
} finally {
  await runtime.close();
}
