// The only modules allowed to call withSystemTx, which bypasses row-level security (design.md §5.1).
// tests/integration/system-access.test.ts fails if any other file calls it. Adding a module here
// needs a security review: say why it can't use withUserTx.
export const SYSTEM_TX_ALLOWLIST: Readonly<Record<string, string>> = {
  'src/server/db/tx.ts': 'defines withSystemTx',
  'src/server/services/auth.ts': 'accounts and sessions are not user-scoped tables',
  'src/server/services/account.ts': 'account preferences, export throttle and account deletion cascade',
  'src/server/jobs/queue.ts': 'claiming jobs across users with FOR UPDATE SKIP LOCKED',
  'src/server/jobs/maintenance.ts': 'expired sessions, trash purge, demo expiry and file deletion queue',
  'src/server/services/share-access.ts': 'recipients read a fixed projection of content they were granted',
  'src/server/services/sharing.ts': 'invite redemption by token and showing owners who accepted',
  'src/server/services/demo.ts': 'creating demo accounts',
  'src/server/bootstrap.ts': 'startup check for search entries built by another embedding model, across users',
};
