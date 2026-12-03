// The dependencies every route, service and job receives. Built once in main.ts, and by
// tests/support/test-app.ts with an in-memory database, a temp storage directory and fake providers.
import type { AiGateway } from './ai/gateway.ts';
import type { Clock } from './clock.ts';
import type { Config } from './config.ts';
import type { Db } from './db/client.ts';
import type { Logger } from './logger.ts';
import type { RateLimiter } from './rate-limit.ts';
import type { ScryptParams } from './security/passwords.ts';
import type { StorageProvider } from './storage/types.ts';

export interface AppDeps {
  config: Config;
  db: Db;
  storage: StorageProvider;
  ai: AiGateway;
  logger: Logger;
  clock: Clock;
  limiter: RateLimiter;
  scrypt: ScryptParams;
  /** Wakes the job worker after work was enqueued (a no-op when no worker runs, as in tests). */
  wakeWorker: () => void;
}
