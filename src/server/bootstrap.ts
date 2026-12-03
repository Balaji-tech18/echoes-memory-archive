// Wires the real dependencies: database, migrations, storage, AI providers and the job worker.
import { and, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { AiGateway } from './ai/gateway.ts';
import { createAiProviders } from './ai/providers/index.ts';
import type { AiProviders } from './ai/types.ts';
import { systemClock, type Clock } from './clock.ts';
import type { Config } from './config.ts';
import { openDatabase, type Database } from './db/client.ts';
import { migrate } from './db/migrate.ts';
import { memoryChunks } from './db/schema.ts';
import { withSystemTx } from './db/tx.ts';
import type { AppDeps } from './deps.ts';
import { enqueueJob } from './jobs/queue.ts';
import { JobWorker } from './jobs/worker.ts';
import { createLogger, type Logger } from './logger.ts';
import { RateLimiter } from './rate-limit.ts';
import { PRODUCTION_SCRYPT, TEST_SCRYPT } from './security/passwords.ts';
import { createStorage } from './storage/index.ts';
import type { StorageProvider } from './storage/types.ts';

export interface Runtime {
  deps: AppDeps;
  database: Database;
  worker: JobWorker;
  close(): Promise<void>;
}

export interface RuntimeOverrides {
  providers?: AiProviders;
  storage?: StorageProvider;
  clock?: Clock;
  logger?: Logger;
  database?: Database;
}

export async function createRuntime(config: Config, overrides: RuntimeOverrides = {}): Promise<Runtime> {
  const logger = overrides.logger ?? createLogger(config.logLevel);
  const database = overrides.database ?? (await openDatabase(config.database.kind === 'pglite' ? { kind: 'pglite', dataDir: config.database.dataDir } : { kind: 'postgres', url: config.database.url }));
  if (config.migrateOnStart || overrides.database) {
    const ran = await migrate(database);
    if (ran.length) logger.info({ migrations: ran }, 'database migrated');
  }
  const clock = overrides.clock ?? systemClock;
  const providers = overrides.providers ?? createAiProviders(config);
  const deps: AppDeps = {
    config,
    db: database.db,
    storage: overrides.storage ?? createStorage(config.storage),
    ai: new AiGateway({ config, db: database.db, clock, logger, providers }),
    logger,
    clock,
    limiter: new RateLimiter(clock),
    scrypt: config.env === 'test' ? TEST_SCRYPT : PRODUCTION_SCRYPT,
    wakeWorker: () => undefined,
  };
  const worker = new JobWorker(deps);
  deps.wakeWorker = worker.notify;
  return {
    deps,
    database,
    worker,
    close: async () => {
      await worker.stop();
      await database.close();
    },
  };
}

/**
 * Re-indexes people whose search chunks were built by another embedding model (Req 25.3), or, with
 * local embeddings, by none (the model wasn't available when they were indexed).
 */
export async function scheduleReindexIfModelChanged(deps: AppDeps): Promise<number> {
  const model = deps.ai.embeddingModel();
  if (!model) return 0;
  const local = deps.ai.providers.embeddings?.info.location === 'local';
  const stale = and(isNotNull(memoryChunks.embeddingModel), ne(memoryChunks.embeddingModel, model));
  const owners = await withSystemTx(deps.db, (tx) =>
    tx
      .selectDistinct({ ownerId: memoryChunks.ownerId })
      .from(memoryChunks)
      .where(local ? or(isNull(memoryChunks.embeddingModel), stale) : stale)
      .limit(10_000),
  );
  for (const o of owners) {
    await withSystemTx(deps.db, (tx) => enqueueJob(tx, { ownerId: o.ownerId, kind: 'reindex_all' }));
  }
  if (owners.length) deps.wakeWorker();
  return owners.length;
}
