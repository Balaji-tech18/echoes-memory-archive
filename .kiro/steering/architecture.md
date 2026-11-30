---
inclusion: always
---

# Architecture

The source of truth is `.kiro/specs/echoes/design.md`. This file is the short version that every change must respect.

## Shape

- One Node.js service (Node 24 LTS or newer) contains:
  - a **Hono** API under `/api`;
  - an in-process **job worker**;
  - the built **React** SPA, served statically in production.
- The browser talks to the API on the same origin with a session cookie. There is no CORS.
- **PostgreSQL** is accessed through **Drizzle ORM**:
  - when `DATABASE_URL` is set, postgres.js connects to managed Postgres (≥ 16, with pgvector and pg_trgm);
  - otherwise **PGlite** (embedded Postgres) stores data in `.data/pglite`.
  - Tests use an in-memory PGlite per test file.
- **Storage** goes through the `StorageProvider` interface: `local` (disk) or `s3` (any S3-compatible store). Media is always served through authorized API routes, never public URLs.
- **AI** goes through `AI_Gateway` (`src/server/ai`). It has three capabilities, each with a swappable provider:
  - transcription and generation through one OpenAI-compatible adapter (Groq, OpenAI, or others);
  - embeddings run locally with `Xenova/multilingual-e5-small` (384 dimensions) by default.

## Layout and imports

- `src/client` holds the SPA, `src/server` the API, worker and services, and `src/shared` isomorphic pure code (Zod schemas, limits, memory-date, timeline grouping, text normalization).
- Import across areas through the subpath imports `#shared/*`, `#server/*` and `#client/*`.
- Client code must never import `#server/*`.
- `src/shared` must not use Node-only or DOM-only APIs.
- The server runs TypeScript with Node's type stripping, so:
  - use only erasable syntax (no `enum`, `namespace` or constructor parameter properties);
  - include the `.ts` extension in relative imports;
  - use `import type` for type-only imports.

## Request path (server)

`requestId → secureHeaders → originGuard → session → [requireUser, rateLimit] → zod validation → service → withUserTx(userId, fn) → error mapper`

Every user-data query runs inside `withUserTx`. That function sets `app.user_id` and `SET LOCAL ROLE echoes_app`, so row-level security applies. **Every query also filters by `owner_id` explicitly.** RLS is the second line of defense, not the first.

`withSystemTx` bypasses RLS. It is allowed only in the modules listed in `src/server/db/system-access.ts`: auth and sessions, job claiming, the share-access resolver, and maintenance and purge.

## Data rules

- UUID keys. Composite `(id, owner_id)` foreign keys on join tables, so links across owners are impossible.
- Store memory dates as a precision plus an inclusive `[date_start, date_end]` (see `src/shared/memory-date.ts`). Never derive them from timestamps.
- Transcripts and stories are versioned rows. Never overwrite them.
- Trash uses `memories.deleted_at`. Every read path excludes trashed rows.
- Schema changes go through drizzle-kit migrations in `drizzle/`. Roles, RLS policies and extensions go in hand-written SQL migrations. Never edit an applied migration.

## Background work

- Long or failure-prone work runs as `processing_jobs` rows, enqueued in the same transaction as the change: renditions, transcription, story drafts, indexing, narratives.
- The worker claims jobs with `FOR UPDATE SKIP LOCKED`, retries transient errors up to 3 attempts, and records user-safe errors.
- The UI polls job status. It never shows job output early.

## Search

Hybrid retrieval covers only the caller's non-trashed memories:
- vector similarity, computed exactly over the user's chunks;
- Postgres full-text search;
- trigram matching;
- metadata filters.

The lists are fused with Reciprocal Rank Fusion and gated for relevance. Match explanations come from signals, never from a model. Generated answers must cite the supplied excerpts; `validateAnswer` drops anything uncited and falls back to an extractive answer.

## API conventions

- JSON in camelCase; memory dates as `YYYY-MM-DD`.
- Error shape: `{ error: { code, message, fieldErrors?, requestId } }`.
- Another user's resource returns 404.
- Cursor pagination.
- `expectedUpdatedAt` for optimistic concurrency, with 409 on conflict.
- Contracts are listed in design.md §17. Update that table when you add or change an endpoint.
