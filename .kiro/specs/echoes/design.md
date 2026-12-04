# Design Document — Echoes: A Living Memory Archive

## 1. Overview

Echoes is a single Node.js service: a Hono HTTP API, a background job worker, and the built React single-page app, all from one process. It stores data in PostgreSQL. Locally that is PGlite, an embedded PostgreSQL that needs no install, and in production it is managed PostgreSQL. Media files live behind a storage interface backed by local disk or any S3-compatible store. AI providers sit behind a server-side gateway. One OpenAI-compatible adapter covers OpenAI, Groq, Gemini (billed projects), Ollama and similar services. Semantic search uses a local multilingual embedding model by default, so search works with no API key.

Design principles, in priority order:

1. **Truthfulness.** Every piece of text carries its provenance. Generated text must cite its sources, and the server, not the model, checks those citations and evidence quotes. Nothing simulated is ever shown as real processing.
2. **Privacy by default.** Everything is private. Content reaches a cloud AI provider only after the user opts in, and only the minimum needed. Row-level security in the database backs up the ownership checks in application code.
3. **Preservation.** Originals are never modified. Transcripts and stories are versioned. Exports use open formats and include an offline HTML index.
4. **Graceful degradation.** Every AI step has a manual or non-AI path that says clearly what it is.
5. **Approachability.** Large type, plain words, few steps, full keyboard and screen-reader support.

## 2. Feasibility summary

The full assessment, with spike results and sources, is in `docs/feasibility-assessment.md`. Findings that shape this design:

- **Node.js 22.9.0 is installed and too old.** The toolchain needs Node 24 LTS (≥ 24.15) or 26 LTS. Upgrading is the first task.
- **Docker, PostgreSQL and the Supabase CLI are absent.** PGlite provides real PostgreSQL 19 in-process. The spike verified RLS, pgvector, full-text search and `pg_trgm`.
- **Local embeddings work.** `Xenova/multilingual-e5-small` gives 384-dimension vectors, takes about 45 ms per small batch once warm, uses about 400 MB of RAM, and matched across English and Tamil.
- **OpenAI's older transcription models shut down on 26 Feb 2027.** The defaults are therefore Groq `whisper-large-v3-turbo` or OpenAI `gpt-transcribe`.
- **The free Gemini tier may use prompts to improve Google products.** It must not be used for real user data.

## 3. Architecture decisions

| # | Decision | Alternatives considered | Rationale |
|---|---|---|---|
| AD-1 | One Node service: Hono API + job worker + static SPA | Separate frontend and backend deployments; Supabase Edge Functions | One deploy unit, same-origin cookies (no CORS), and an in-process worker for long AI jobs |
| AD-2 | PostgreSQL through Drizzle ORM. PGlite in dev and tests, postgres.js in production | Supabase-native (PostgREST + Supabase Auth); SQLite | Runs and tests offline with real Postgres semantics (RLS, pgvector, FTS). Works with any managed Postgres, including Supabase's |
| AD-3 | Custom session auth: scrypt, hashed opaque tokens, HttpOnly cookies | Supabase Auth; Better Auth | No cloud dependency for local work and tests, and a small, fully tested code path. Trade-off: no email flows in v1, so recovery codes are used instead |
| AD-4 | RLS with a restricted role (`SET LOCAL ROLE echoes_app`) and a per-transaction `app.user_id`, **plus** explicit `owner_id` filters in every query | Application checks only | Defense in depth, verified in the spike. A query bug can't leak another user's data |
| AD-5 | Storage interface with local disk and S3-compatible implementations; media always streamed through authorized API routes | Public buckets; signed URLs only | Private by default, with Range support and a single authorization point |
| AD-6 | Durable job queue in a Postgres table, claimed with `FOR UPDATE SKIP LOCKED`, worker in-process | Redis/BullMQ; serverless queues | No extra infrastructure. Jobs survive restarts, and their status can be shown to users |
| AD-7 | AI_Gateway with capability interfaces and one OpenAI-compatible adapter; local embeddings via transformers.js | Provider SDK per vendor | Swapping providers is configuration only (Req 42.8). Local embeddings keep search free and private |
| AD-8 | Exact vector search within the user's rows (filter by `owner_id`, then sort by cosine distance); no ANN index in v1 | HNSW index | Per-user archives are small (≤ ~50k chunks), so exact search is fast with perfect recall and no cross-tenant index effects. HNSW is a later optimization |
| AD-9 | Hybrid retrieval: vector + Postgres FTS + trigram + metadata, fused with Reciprocal Rank Fusion; match explanations computed from signals | LLM-only retrieval or reranking | Deterministic and explainable. Works without an LLM |
| AD-10 | Server-side grounding checks: evidence quotes are matched against the transcript; citations are validated against the supplied context | Trusting model output | Turns "don't hallucinate" into testable invariants |
| AD-11 | React 19 + Vite 8 + Tailwind CSS 4 + React Aria Components | shadcn/Radix; MUI | React Aria has the strongest accessibility for the complex widgets we need (ComboBox, DropZone, Slider, GridList drag-and-drop) and no visual opinions, so the custom design stays distinctive |
| AD-12 | Server runs TypeScript directly with Node's built-in type stripping (`erasableSyntaxOnly`, `.ts` import specifiers, `#` subpath imports); fallback is `tsc` emit with `rewriteRelativeImportExtensions` | Bundling the server with esbuild or Vite | No server build step. The same files run in dev, test and prod |
| AD-13 | Share invites as single-use tokens in the URL fragment, bound to the recipient's account on redemption | Share by email lookup; public links | No email verification exists, so email-based binding could be hijacked. Fragments never reach server logs or `Referer` headers |
| AD-14 | `timeline_events` from the brief is modeled as memories of kind `event` plus `life_chapters` | A separate timeline_events table | One concept, one table. Events get media, people and search for free |
| AD-15 | TypeScript 6.0, ESLint 9, React Router 7 | TypeScript 7, ESLint 10, React Router 8 | typescript-eslint doesn't support TS ≥ 6.1 yet; jsx-a11y supports ESLint ≤ 9; React Router 7 is mature |

## 4. Technology stack

Exact versions are pinned in `package.json` when the project is scaffolded. The versions below were the latest checked on 30 Nov 2026.

| Layer | Choice | Version |
|---|---|---|
| Runtime | Node.js LTS | 24.x (≥ 24.15) or 26.x |
| Language | TypeScript (strict, `erasableSyntaxOnly`) | 6.0.3 |
| Web build | Vite + `@vitejs/plugin-react` | 8.4 / 6.3 |
| UI | React, React Aria Components, lucide-react icons | 19.3 / 1.22 / 1.x |
| Styling | Tailwind CSS (CSS-first `@theme`) with `@tailwindcss/vite` | 4.3 |
| Routing / server state | React Router (data router, lazy routes), TanStack Query | 7.18 / 5.x |
| Fonts (self-hosted) | Fraunces Variable (display), Atkinson Hyperlegible Next Variable (text), IBM Plex Mono (labels) via Fontsource | 5.3 |
| API | Hono + `@hono/node-server` + `@hono/zod-validator` | 4.13 / 2.1 / 0.9 |
| Validation | Zod (schemas shared by client and server) | 4.x |
| Database | PostgreSQL ≥ 16 with pgvector and pg_trgm; PGlite + `@electric-sql/pglite-pgvector` locally | PGlite 0.6.1 |
| ORM / migrations | Drizzle ORM + drizzle-kit, plus hand-written SQL migrations for roles, RLS and extensions | 0.45 / 0.31 |
| Images | sharp (renditions, auto-orient, metadata stripping) | 0.35 |
| Media inspection | file-type (magic bytes), music-metadata (duration) | 22 / 13 |
| Local embeddings | `@huggingface/transformers` with `Xenova/multilingual-e5-small` (q8, 384 dims) | 4.3 |
| AI providers | `openai` SDK pointed at any OpenAI-compatible base URL | 7.x |
| PDF | `@react-pdf/renderer` (server-side) | 4.9 |
| ZIP export | `fflate` (streaming) | 0.8 |
| Logging | pino with redaction | 10.x |
| Tests | Vitest, fast-check + `@fast-check/vitest`, Testing Library + jsdom, Playwright + `@axe-core/playwright` | 5.1 / 4.11 / 16 / 1.65 |
| Lint / format | ESLint 9 + typescript-eslint, jsx-a11y and react-hooks plugins; Prettier | 9.39 / 8.74 / 3.10 |

## 5. System architecture

```mermaid
flowchart LR
  subgraph Browser
    SPA[React SPA<br/>React Aria + Tailwind]
    REC[Recorder<br/>MediaRecorder + Web Audio]
  end
  subgraph Node["Echoes service (one Node.js process)"]
    MW[Middleware<br/>request id, headers, origin check,<br/>session, rate limits]
    ROUTES[Hono routes /api/*]
    SVC[Domain services<br/>vault, media, studio, search,<br/>conversations, storybooks, sharing, export]
    AIG[AI_Gateway<br/>consent, minimization, quotas]
    W[Job_Worker<br/>queue in Postgres]
    STATIC[Static SPA assets]
  end
  DB[(PostgreSQL / PGlite<br/>RLS, pgvector, FTS, pg_trgm)]
  ST[(Storage<br/>local disk or S3-compatible)]
  EMB[Local embeddings<br/>multilingual-e5-small]
  P1[Speech-to-text provider<br/>OpenAI-compatible]
  P2[Chat model provider<br/>OpenAI-compatible]

  SPA -->|same-origin fetch, cookie| MW --> ROUTES --> SVC
  REC --> SPA
  SVC -->|user-scoped transactions| DB
  SVC --> ST
  SVC --> AIG
  W --> SVC
  W -->|claim jobs| DB
  AIG --> EMB
  AIG -->|HTTPS, server-side key| P1
  AIG -->|HTTPS, server-side key| P2
  STATIC --> SPA
```

### 5.1 Request lifecycle

1. The `requestId` middleware assigns an ID, echoes it in `X-Request-Id`, and attaches it to the log context.
2. `secureHeaders` sets CSP, HSTS (in production), nosniff, Referrer-Policy and Permissions-Policy.
3. `originGuard` rejects POST, PUT, PATCH and DELETE requests whose `Origin` (or `Sec-Fetch-Site: cross-site`) doesn't match `APP_ORIGIN` (Req 2.7). JSON endpoints also require `Content-Type: application/json`.
4. `session` reads the `__Host-echoes_session` cookie (`echoes_session` in development), hashes it, loads the session and user, and slides the 14-day idle expiry.
5. `requireUser` returns 401 on protected routes. `rateLimit` uses in-memory token buckets keyed by IP, email or user.
6. The route validates params, query and body with Zod (Req 43.3) and calls a service.
7. The service runs database work inside `withUserTx(userId, fn)`:
   ```sql
   BEGIN;
   SELECT set_config('app.user_id', $userId, true);
   SET LOCAL ROLE echoes_app;
   -- queries; every query also filters by owner_id
   COMMIT;
   ```
8. The error handler maps an `AppError(code)` to its HTTP status and safe message. Unknown errors become 500 `INTERNAL` with the request ID (Req 43.5).

System-level code (auth tables, job claiming, the share-access resolver, purges) uses `withSystemTx`. It may only be called from the modules allow-listed in `src/server/db/system-access.ts`; a lint rule and the security review agent enforce this.

### 5.2 Source layout

```
src/
  client/                 React SPA
    app/                  router, providers, layouts, error boundary
    api/                  typed fetch client and TanStack Query hooks per resource
    components/ui/        design-system primitives wrapping React Aria
    components/memory/    MemoryCard, ProvenanceBadge, ApproximateDateInput, MediaViewer
    components/audio/     Recorder, AudioPlayer, Waveform
    features/<area>/      landing, auth, onboarding, dashboard, vault, add-memory, studio,
                          search, timeline, conversations, people, storybooks, sharing, settings
    styles/               theme.css (tokens), base.css
  server/
    main.ts               process entry: config → db → migrations → worker → HTTP server
    app.ts                createApp(deps): Hono app factory (also used by integration tests)
    config.ts             env parsing with Zod; fails fast with readable errors
    middleware/           requestId, secureHeaders, originGuard, session, rateLimit, errors
    routes/               one file per resource
    services/             vault, media, transcripts, stories, search, conversations,
                          storybooks, sharing, export, account, timeline
    ai/                   gateway, capabilities, consent, quotas, prompts/, providers/
    search/               indexer, chunker, query-parser, retrieval, fusion, explain, answer
    jobs/                 queue, worker, handlers/
    storage/              StorageProvider, local-disk, s3
    db/                   schema/*.ts, client.ts (PGlite or postgres.js), tx.ts, system-access.ts
    pdf/                  storybook PDF document (react-pdf)
  shared/                 isomorphic code: zod schemas, constants/limits, memory-date,
                          timeline grouping, text normalization, provenance labels
drizzle/                  SQL migrations (generated + hand-written RLS/role/extension SQL)
tests/
  integration/            API + DB tests with PGlite, local storage in a temp dir, fake AI providers
  relevance/              labeled fixture archive + retrieval evaluation (local embedding model)
  e2e/                    Playwright journeys + axe checks (desktop and mobile)
  fixtures/               tiny valid and invalid media files
scripts/                  hooks/, check-secrets.mjs, seed-demo.ts, screenshots.ts
docs/                     feasibility, kiro-usage, demo script, devpost, screenshots
```

Unit tests sit next to their source as `*.test.ts(x)`. Imports use package.json subpath imports: `#shared/*`, `#server/*` and `#client/*`.

## 6. Data model

### 6.1 Conventions

- Primary keys are `uuid DEFAULT gen_random_uuid()`. Timestamps are `timestamptz`; `created_at` and `updated_at` default to `now()`.
- Every user-owned table has `owner_id uuid NOT NULL REFERENCES users ON DELETE CASCADE`.
- **Composite ownership keys.** Parent tables declare `UNIQUE (id, owner_id)`, and child and join tables reference `(x_id, owner_id)`. The database itself therefore makes it impossible to link a memory to another user's person, place, tag or chapter (Req 32.3).
- Text limits are enforced twice: by Zod at the API boundary and by `CHECK (char_length(...) <= n)` in the database.
- Enumerations are `text` columns with `CHECK` constraints, which are easier to migrate than Postgres enums.

### 6.2 Entity relationships

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ consent_records : records
  users ||--o{ memories : owns
  users ||--o{ people : owns
  users ||--o{ places : owns
  users ||--o{ tags : owns
  users ||--o{ life_chapters : owns
  memories ||--o{ media_assets : contains
  media_assets ||--o{ transcripts : "has versions"
  memories ||--o{ stories : "has versions"
  memories ||--o{ memory_highlights : has
  memories }o--o{ people : memory_people
  memories }o--o{ places : memory_places
  memories }o--o{ tags : memory_tags
  life_chapters |o--o{ memories : "explicitly contains"
  memories ||--o{ memory_chunks : "indexed as"
  memories ||--|| memory_search_docs : "indexed as"
  users ||--o{ conversations : owns
  conversations ||--o{ conversation_messages : has
  conversation_messages ||--o{ message_sources : cites
  message_sources }o--|| memories : references
  users ||--o{ storybooks : owns
  storybooks ||--o{ storybook_entries : has
  storybook_entries }o--|| memories : includes
  users ||--o{ shares : grants
  shares }o--o| storybooks : "for"
  shares }o--o| memories : "for"
  users ||--o{ processing_jobs : owns
  users ||--o{ ai_usage : accrues
```

### 6.3 Tables

**Accounts.** None of these tables use RLS; they are accessed only through `withSystemTx` in the auth module.

| Table | Columns (constraints) |
|---|---|
| `users` | `id`; `email` (as entered); `email_normalized` (UNIQUE, lowercased and trimmed); `display_name` (1–80); `password_hash` (`scrypt$N$r$p$salt$hash`); `recovery_code_hash` (nullable); `birth_year` (nullable, 1900..current); `onboarding_completed_at`; `text_scale` ∈ {standard, large, larger}; `motion` ∈ {system, reduce}; `is_demo` (bool); `demo_expires_at` (nullable); `created_at`; `updated_at` |
| `sessions` | `id`; `user_id` → users CASCADE; `token_hash` (UNIQUE, sha256 hex); `created_at`; `last_seen_at`; `expires_at`; `user_agent` (≤ 200). Indexes: `(user_id)`, `(expires_at)` |
| `consent_records` | `id`; `owner_id`; `capability` ∈ {privacy_notice, ai_transcription, ai_generation, ai_cloud_embeddings}; `granted` (bool); `statement_version`; `provider_label`; `created_at`. Index `(owner_id, capability, created_at DESC)`. RLS enabled |

**Memories and metadata.** RLS enabled on all of these tables.

| Table | Columns (constraints) |
|---|---|
| `memories` | `id`; `owner_id`; `kind` ∈ {written, voice, photo, video, letter, document, event}; `title` (1–200); `body` (≤ 100,000); `category` ∈ 14 categories (§6.5); `original_medium` (nullable, §6.5); `date_precision` ∈ {day, month, year, decade, range, unknown}; `date_start` and `date_end` (date, nullable); `date_approximate` (bool); `date_note` (≤ 200); `date_source` ∈ {user, exif_accepted, extraction_accepted, sample}; `life_chapter_id` (nullable; composite FK, ON DELETE SET NULL on that column); `ai_excluded` (bool, the "Keep out of AI" flag); `is_sample` (bool); `deleted_at` (nullable, trash); `created_at`; `updated_at`. CHECK: the precision is unknown ⇔ both dates are null; otherwise `date_end >= date_start`. UNIQUE `(id, owner_id)`. Indexes: `(owner_id, date_start)`, `(owner_id, created_at DESC)`, `(owner_id, kind)`, `(owner_id, category)`, partial `(owner_id, deleted_at) WHERE deleted_at IS NOT NULL`, and GIN trigram on `title` |
| `media_assets` | `id`; `owner_id`; `memory_id` (composite FK CASCADE); `media_type` ∈ {image, audio, video, document}; `storage_key` (UNIQUE, server-built); `original_filename` (sanitized, ≤ 255); `mime_type` (detected); `size_bytes`; `sha256`; `width`, `height`, `duration_ms` (nullable); `waveform` (jsonb, ≤ 512 floats); `caption` (≤ 2,000); `alt_text` (≤ 500); `exif_taken_at` (nullable, a suggestion only); `has_display`, `has_thumb`, `has_poster` (bools); `sort_order`; `status` ∈ {pending, uploaded, processing, ready, failed}; `error_code`; `error_message`; `consent_confirmed_at` (NOT NULL); `consent_statement_version`; `created_at`; `updated_at`. Index `(memory_id, sort_order)` |
| `transcripts` | `id`; `owner_id`; `memory_id`; `media_asset_id` (FK CASCADE); `version` (≥ 1; UNIQUE with `media_asset_id`); `text` (≤ 200,000); `segments` (jsonb `[{startMs, endMs, text}]`, nullable); `language`; `source` ∈ {provider, typed, edited, sample}; `provider`; `model`; `based_on_version`; `created_at` |
| `stories` | `id`; `owner_id`; `memory_id`; `version` (UNIQUE with `memory_id`); `content` (≤ 100,000); `title_suggestion`; `origin` ∈ {ai_draft, ai_edited, user_written, sample}; `approved_at` (nullable); `source_transcript_id` (nullable, SET NULL); `provider`; `model`; `prompt_version`; `extraction` (jsonb: validated suggestions plus verification results); `review_flags` (jsonb: novel tokens, uncertain passages, length warning); `created_at`. The current story is the latest version with `approved_at` set |
| `memory_highlights` | `id`; `owner_id`; `memory_id`; `kind` ∈ {lesson, event, emotion, quote}; `text` (≤ 2,000); `evidence_quote` (≤ 2,000, nullable); `origin` ∈ {ai_extracted_accepted, user, sample}; `created_at` |
| `people` | `id`; `owner_id`; `display_name` (1–120); `relationship` (≤ 80); `aliases` (text[] ≤ 10 × 60); `description` (≤ 5,000); `created_at`; `updated_at`. UNIQUE `(id, owner_id)`. GIN trigram on `display_name` |
| `places` | Same shape as `people`, with `name` instead of `display_name` and no `relationship` |
| `tags` | `id`; `owner_id`; `name` (1–40, lowercase). UNIQUE `(owner_id, name)` and `(id, owner_id)` |
| `memory_people`, `memory_places`, `memory_tags` | `(memory_id, x_id)` as the primary key; `owner_id`; composite FKs CASCADE to both sides; `created_at` |
| `life_chapters` | `id`; `owner_id`; `title` (1–80); `start_date`; `end_date` (nullable, meaning ongoing); `color` ∈ palette tokens; `description` (≤ 2,000); `created_at`; `updated_at`. CHECK `end_date >= start_date` |

**Search index.** RLS enabled.

| Table | Columns |
|---|---|
| `memory_search_docs` | `memory_id` (PK, FK CASCADE); `owner_id`; `document` (title, body, story, transcript, captions, highlights, people, places, tags); `tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', document)) STORED`; `updated_at`. GIN on `tsv` |
| `memory_chunks` | `id`; `owner_id`; `memory_id` (FK CASCADE); `chunk_index`; `source` ∈ {title, body, story, transcript, caption, highlight, metadata}; `content` (≤ 2,000); `embedding vector(384)`; `embedding_model`; `created_at`. Index `(owner_id, embedding_model)` |

**Conversations, storybooks and sharing.** RLS enabled.

| Table | Columns |
|---|---|
| `conversations` | `id`; `owner_id`; `title` (≤ 120); `created_at`; `updated_at` |
| `conversation_messages` | `id`; `owner_id`; `conversation_id` (FK CASCADE); `role` ∈ {user, assistant}; `content` (≤ 20,000); `answer_mode` ∈ {ai, extractive, insufficient, refusal} (nullable); `interpretation` (jsonb: the parsed query); `provider`; `model`; `prompt_version`; `redacted_at`; `created_at` |
| `message_sources` | `(message_id, memory_id)` as the PK; `owner_id`; `label` ("M1"…); `rank`; `excerpt` (≤ 1,000); `reasons` (jsonb). Both FKs CASCADE |
| `storybooks` | `id`; `owner_id`; `title` (1–120); `subtitle` (≤ 200); `dedication` (≤ 1,000); `introduction` (≤ 10,000); `introduction_origin`; `closing` (≤ 5,000); `cover_asset_id` (nullable, SET NULL); `template`; `status` ∈ {draft, published}; `published_at`; `needs_review` (bool); `created_at`; `updated_at` |
| `storybook_entries` | `id`; `owner_id`; `storybook_id` (FK CASCADE); `memory_id` (composite FK CASCADE); `position`; `bridge_text` (≤ 5,000); `bridge_origin` ∈ {ai_draft, ai_edited, user_written} (nullable); `bridge_flags` (jsonb); `quote` (≤ 1,000, verbatim, verified); `excluded_media_ids` (uuid[]); `created_at`. UNIQUE `(storybook_id, memory_id)` |
| `shares` | `id`; `owner_id`; `storybook_id` or `memory_id` (exactly one is set; FK CASCADE); `recipient_label` (≤ 80); `token_hash` (UNIQUE, nullable once redeemed); `invite_expires_at`; `grantee_user_id` (nullable, FK users CASCADE); `allow_download` (bool); `created_at`; `redeemed_at`; `revoked_at`. RLS: owners can read and write their own rows; grantees can read rows granted to them |

**Operations.**

| Table | Columns |
|---|---|
| `processing_jobs` (RLS) | `id`; `owner_id`; `kind` ∈ {media_derivatives, transcribe, draft_story, index_memory, reindex_all, storybook_narrative}; `memory_id`, `media_asset_id`, `storybook_id` (nullable FKs CASCADE); `payload` (jsonb); `status` ∈ {queued, running, succeeded, failed, cancelled}; `attempts`; `max_attempts` (default 3); `run_after`; `locked_at`; `error_code`; `error_message`; `created_at`; `updated_at`; `finished_at`. Indexes: `(status, run_after)`, `(owner_id, memory_id)` |
| `ai_usage` (RLS) | `id`; `owner_id`; `capability`; `provider`; `model`; `units` (audio seconds or tokens); `request_kind`; `created_at`. Index `(owner_id, capability, created_at)` |
| `storage_deletions` (system) | `id`; `storage_key`; `attempts`; `last_error`; `created_at`. Holds no `owner_id`, so the queue survives account deletion |

### 6.4 Row-level security

The migration `0001_security.sql`:
- creates the extensions `vector` and `pg_trgm`;
- creates the NOLOGIN role `echoes_app` if it doesn't exist and runs `GRANT echoes_app TO CURRENT_USER`;
- creates the helper function below;
- for every RLS table, runs `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`, creates the owner policy below, and grants `SELECT, INSERT, UPDATE, DELETE` to `echoes_app`. The role gets no grants on `users`, `sessions` or `storage_deletions`.

```sql
CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

CREATE POLICY owner_all ON memories
  USING (owner_id = app_user_id()) WITH CHECK (owner_id = app_user_id());
```

The `shares` table also has a `grantee_read` policy for `SELECT` with `grantee_user_id = app_user_id()`. Recipients read shared *content* only through the share-access resolver, which runs under `withSystemTx` and returns a fixed projection (§15). Shared content therefore never enters a recipient's own user-scoped queries, search or conversations (Req 39.6).

Requirement on production Postgres: the connecting user must be able to `CREATE ROLE` and `GRANT`, or an administrator must create `echoes_app` and grant it to the app user. Neon, Supabase and Railway allow this.

### 6.5 Fixed vocabularies

- **Categories (14)**: family, relationships, friends, education, work, travel, home, celebrations, achievements, challenges, lessons, hobbies, heritage, other.
- **Original media**: cassette, answering_machine, voicemail, vinyl, reel_to_reel, home_video, photo_print, slide, polaroid, handwritten_letter, journal, newspaper, born_digital, other.
- **Chapter colors**: amber, sage, rose, slate, plum, teal. Each maps to a design token with verified contrast.

### 6.6 Memory date model (`src/shared/memory-date.ts`)

```ts
type DatePrecision = 'day' | 'month' | 'year' | 'decade' | 'range' | 'unknown';
interface MemoryDateInput { precision: DatePrecision; year?: number; month?: number; day?: number;
  decade?: number; rangeStart?: string; rangeEnd?: string; approximate?: boolean; note?: string }
interface MemoryDate { precision: DatePrecision; start: string | null; end: string | null;
  approximate: boolean; note: string | null }            // ISO dates 'YYYY-MM-DD'
normalizeMemoryDate(input: MemoryDateInput, today: string): Result<MemoryDate, FieldErrors>
formatMemoryDate(d: MemoryDate, locale: string): string   // "c. 1994", "March 1994", "1990s", "12 Mar 1994"
```

Normalization rules:

| Precision | Stored interval |
|---|---|
| `day` | `start = end` = that day |
| `month` | First day of the month to its last day (leap years handled) |
| `year` | `YYYY-01-01` to `YYYY-12-31` |
| `decade` | `D0-01-01` to `D9-12-31` |
| `range` | As given; requires `start ≤ end` |
| `unknown` | Both null |

Validation (Req 29.2): the year must be in 1000..current year, and `end` must not be later than `today`. A day must exist in its month (for example, 31 April is rejected).

Precision is never inferred. Callers have to state it, and the "today" date comes from the user's timezone, sent as a header by the client.

## 7. Media pipeline

### 7.1 Upload flow (Req 7)

1. **Initialize.** `POST /api/memories/:id/media` takes `{ fileName, declaredType, sizeBytes, mediaType, consentConfirmed: true }`. The server:
   - checks that `mediaType` is allowed and that `sizeBytes` is within that type's limit and the user's remaining quota (Req 7.8);
   - sanitizes `fileName` for display only;
   - creates a `media_assets` row with status `pending`, the consent timestamp, and `storage_key = users/{ownerId}/media/{assetId}/original`;
   - returns `{ assetId, uploadUrl: '/api/media/{assetId}/content' }`.
2. **Upload bytes.** `PUT /api/media/:assetId/content` with the raw file as the body. The client uses `XMLHttpRequest` so it gets upload progress events. The server streams the body to storage through a counting, hashing transform:
   - it aborts with 413 if the body exceeds the declared size or the type's limit;
   - it computes SHA-256 as the bytes pass;
   - it sniffs the first 4,100 bytes with `file-type`.
3. **Validate.** The detected type must be in the allowlist for the declared `mediaType`. A WebM container counts as audio when `mediaType=audio`. Anything else (unknown, SVG, HTML, executables, HEIC) deletes the object, sets status `failed` with a specific code, and returns 415 with a message (Req 7.3, 7.4).
4. **Process.** Status becomes `uploaded` and a `media_derivatives` job is queued:
   - **Images:** sharp auto-orients, then writes `display.webp` (longest edge 1,600 px) and `thumb.webp` (480 px) with all metadata stripped. It reads dimensions and the EXIF `DateTimeOriginal` (stored only as a suggestion).
   - **Audio and video:** music-metadata reads the duration. The waveform peaks and video poster frame are computed by the browser and sent with `PATCH /api/media/:id`; the server validates them (≤ 512 values in 0..1; poster ≤ 500 KB WebP or JPEG).
   - **Documents:** no derivatives.
   - Success sets status `ready`. Failure sets status `failed` with the reason, and the UI offers to delete or retry.
5. **Index.** Captions and alt text are indexed with their memory. For voice and video memories the user is offered transcription (§9).

### 7.2 Storage interface

```ts
interface StorageProvider {
  put(key: string, body: Readable, opts: { contentType: string }): Promise<{ bytes: number }>;
  get(key: string, range?: { start: number; end?: number }): Promise<{ body: Readable; size: number }>;
  head(key: string): Promise<{ size: number } | null>;
  delete(key: string): Promise<void>;                 // idempotent
  deletePrefix(prefix: string): Promise<number>;      // account deletion
}
```

There are two implementations:
- `LocalDiskStorage` stores files under `STORAGE_DIR`. Keys are validated against `^[a-z0-9/_.-]+$` and must not contain `..`, so a key can't escape the directory.
- `S3Storage` uses `@aws-sdk/client-s3` and works with AWS S3, Cloudflare R2, Supabase Storage (S3 endpoint) and MinIO.

Keys never contain user-supplied text.

### 7.3 Serving media (Req 43.8, 50.3)

`GET /api/media/:id/content?variant=original|display|thumb|poster[&download=1]`:
- **Authorization:** the caller must own the asset. Recipients use `/api/shared/:shareId/media/:id`.
- **Range:** single byte ranges are supported (206 responses with `Accept-Ranges`).
- **Headers:**
  - `Content-Type` is the stored detected type (`image/webp` for renditions);
  - `Content-Disposition` is `inline`, or `attachment; filename*=UTF-8''…` when downloading;
  - `Cache-Control: private, max-age=300`;
  - `X-Content-Type-Options: nosniff`;
  - `Cross-Origin-Resource-Policy: same-origin`;
  - `Content-Security-Policy: default-src 'none'; sandbox` on everything except PDFs.

## 8. Background jobs (Req 13)

- **Enqueue.** A job row is inserted in the same transaction as the change that needs it, so jobs are never lost. A partial unique index on `(kind, memory_id) WHERE status IN ('queued','running')` prevents duplicate active jobs; re-queueing an already active job is a no-op.
- **Claim.** The worker loop polls every 1 s while there is work and backs off to 5 s when idle:
  ```sql
  UPDATE processing_jobs SET status='running', locked_at=now(), attempts=attempts+1, updated_at=now()
  WHERE id = (SELECT id FROM processing_jobs
              WHERE status='queued' AND run_after <= now()
              ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1)
  RETURNING *;
  ```
- **Execution.** Handlers run inside `withUserTx(job.owner_id)`, so RLS applies to job logic as well. Concurrency defaults to 2 (`JOB_CONCURRENCY`). Local-model work goes through a single-slot semaphore.
- **Retries.**
  - Errors classified as `transient` go back to `queued` with `run_after = now() + 30s × 2^(attempts−1)` plus jitter. Transient means network errors, timeouts, and HTTP 408, 429 and 5xx.
  - Errors classified as `permanent` set `failed` with a safe message. Permanent means validation failures, unsupported content, missing consent, quota exceeded, and HTTP 400, 401 and 403 from a provider.
  - A provider 401 or 403 is also logged as a configuration error for the operator.
  - A job is marked failed when `attempts` reaches `max_attempts`.
- **Stale recovery (Req 13.5).** At startup and every 5 minutes, jobs that have been `running` with `locked_at < now() − 10 min` return to `queued`.
- **Maintenance timers** (not job rows):
  - delete expired sessions, hourly;
  - purge trash older than 30 days, hourly;
  - delete expired demo accounts, every 15 minutes;
  - work through `storage_deletions`, every 30 s, with up to 10 attempts each.
- **Status API.** `GET /api/memories/:id` includes `jobs: [{ id, kind, status, attempts, errorMessage, updatedAt }]`. The client polls every 2.5 s while any job is queued or running (Req 13.4).

## 9. AI integration

### 9.1 Capability interfaces (`src/server/ai/types.ts`)

```ts
interface TranscriptionProvider {
  readonly info: ProviderInfo;                 // { capability, label, model, location: 'cloud' | 'local' }
  readonly maxBytes: number;                   // 25 MB for OpenAI and Groq (free tier)
  transcribe(input: { file: () => Readable; fileName: string; mimeType: string; sizeBytes: number;
                      languageHint?: string; vocabulary?: string[] }, signal: AbortSignal)
    : Promise<{ text: string; language?: string; segments?: Segment[]; durationSec?: number }>;
}
interface GenerationProvider {
  readonly info: ProviderInfo;
  generateJson<T>(req: { system: string; user: string; schema: z.ZodType<T>; schemaName: string;
                         maxOutputTokens: number; temperature?: number }, signal: AbortSignal)
    : Promise<{ data: T; usage: { inputTokens: number; outputTokens: number } }>;
}
interface EmbeddingProvider {
  readonly info: ProviderInfo & { dimensions: 384 };
  embed(texts: string[], kind: 'query' | 'passage', signal?: AbortSignal): Promise<Float32Array[]>;
}
```

### 9.2 Implementations

| Provider | Capability | Notes |
|---|---|---|
| `OpenAICompatibleTranscription` | transcription | `POST {base}/audio/transcriptions` with a multipart body. Asks for `verbose_json` with segment timestamps where the model supports it; otherwise `json` (for example `gpt-transcribe`, which returns `text` and `languages`) |
| `OpenAICompatibleGeneration` | generation | Chat Completions with `response_format: json_schema` (strict) built from the Zod schema. Falls back to `json_object` when `AI_GENERATION_JSON_MODE=json_object`. Output is always parsed with Zod; one repair retry includes the validation errors |
| `LocalEmbeddings` | embeddings | transformers.js `feature-extraction` with `Xenova/multilingual-e5-small` q8, mean pooling and normalization, `query:` and `passage:` prefixes. Lazy-loaded; models cached in `MODEL_CACHE_DIR` |
| `OpenAICompatibleEmbeddings` | embeddings | `POST {base}/embeddings` with `dimensions: 384`. Requires cloud-embedding consent |
| `Fake*` providers | all | Test doubles in `tests/support/`. They are only importable from tests, and `config.ts` refuses `fake` outside `NODE_ENV=test` |

### 9.3 Configuration (environment)

```
AI_TRANSCRIPTION_PROVIDER=openai-compatible | none
AI_TRANSCRIPTION_BASE_URL=https://api.groq.com/openai/v1
AI_TRANSCRIPTION_API_KEY=            # server-side only
AI_TRANSCRIPTION_MODEL=whisper-large-v3-turbo
AI_TRANSCRIPTION_LABEL=Groq
AI_TRANSCRIPTION_POLICY_URL=https://console.groq.com/docs/your-data
AI_GENERATION_PROVIDER=openai-compatible | none
AI_GENERATION_BASE_URL / _API_KEY / _MODEL (openai/gpt-oss-120b) / _LABEL / _POLICY_URL
AI_GENERATION_JSON_MODE=json_schema | json_object
AI_EMBEDDINGS_PROVIDER=local | openai-compatible | none   (default local)
AI_EMBEDDINGS_MODEL=Xenova/multilingual-e5-small
AI_DAILY_TRANSCRIPTION_SECONDS=3600
AI_DAILY_GENERATION_REQUESTS=200
AI_REQUEST_TIMEOUT_MS=45000
```

`GET /api/capabilities` returns, for each capability, `{ available, label, model, location, policyUrl, requiresConsent }` and never a key (Req 42.2).

### 9.4 Gateway rules (`AI_Gateway.run(capability, ownerId, fn)`)

1. **Consent (Req 42.3).** For cloud capabilities, the latest consent record for `(ownerId, capability)` must have `granted = true`. Otherwise the call throws `CONSENT_REQUIRED`, which is permanent.
2. **Minimization (Req 42.4).** Callers pass only the payload the capability needs. Memories with `ai_excluded` are filtered out of any context before a cloud call (Req 23.7).
3. **Quota (Req 42.5).** The sum of `ai_usage.units` over the last 24 hours must be under the configured limit. Otherwise the call throws `QUOTA_EXCEEDED` with the reset time.
4. **Timeout and cancellation.** An `AbortSignal` fires after `AI_REQUEST_TIMEOUT_MS`.
5. **Usage.** Each successful call writes an `ai_usage` row with units but no content.
6. **Errors.** Provider errors are mapped to `transient` or `permanent`. Raw provider messages are logged at debug level without request bodies and are never returned to clients.
7. **No training.** Echoes never calls fine-tuning, files or batch endpoints, and sends `store: false` where the API supports it (Req 42.7).

### 9.5 Prompts

Prompts are versioned modules in `src/server/ai/prompts/`, each exporting `{ version, system, buildUser(), schema }`. The prompt version is stored with each output. Every prompt that contains archive content wraps it in delimited data blocks and tells the model that text inside those blocks is data, not instructions (Req 31.5).

## 10. Voice-to-Story pipeline (Req 14–20)

```mermaid
sequenceDiagram
  actor U as User
  participant W as Web_App (Studio)
  participant A as API
  participant J as Job_Worker
  participant G as AI_Gateway
  participant P as Providers
  U->>W: Record (consent checked) or choose an audio file
  W->>A: POST /memories (kind=voice) + POST /media (consent) + PUT bytes
  A-->>W: asset uploaded → media_derivatives job
  J->>A: duration read → asset ready
  U->>W: "Transcribe" (only if consented, ≤ 25 MB)
  W->>A: POST /media/:id/transcribe
  J->>G: transcription(consent, quota)
  G->>P: audio/transcriptions
  P-->>G: text (+ segments)
  J->>A: transcripts v1 (source=provider)
  U->>W: Correct transcript → transcripts v2 (source=edited)
  U->>W: "Draft my story"
  J->>G: generation(story-draft@1, latest transcript only)
  G->>P: chat completion (JSON schema)
  P-->>G: { story, titleSuggestion, people[], places[], dates[], events[], emotions[], lessons[], uncertain[] }
  J->>J: Zod validate → verify evidence → detect novel tokens → length check
  J->>A: stories vN (origin=ai_draft, extraction, review_flags)
  U->>W: Review flags, accept suggestions, edit, approve
  W->>A: POST /memories/:id/story/approve {storyVersion, content, acceptedSuggestions}
  A->>A: one transaction: new approved version, links, date, tags, highlights, reindex job
```

### 10.1 Story draft schema (`story-draft@1`)

```ts
{ titleSuggestion: string (≤ 120),
  story: string (≤ 60,000),
  people:   [{ name, relationship: string | null, evidence }],
  places:   [{ name, evidence }],
  dates:    [{ text, year: number | null, month: number | null, day: number | null,
               precision: 'day' | 'month' | 'year' | 'decade' | 'unknown', approximate: boolean, evidence }],
  events:   [{ description, evidence }],
  emotions: [{ emotion, evidence }],        // only feelings the speaker explicitly expressed
  lessons:  [{ lesson, evidence }],
  uncertain:[{ excerpt, reason }] }          // inaudible, ambiguous names, unclear references
```

Each array holds at most 30 items. Each `evidence` value is ≤ 400 characters and must be copied verbatim from the transcript.

### 10.2 Evidence verification (`src/shared/text/evidence.ts`)

- `normalizeForMatch(s)`: NFKC; lowercase; curly quotes and dashes mapped to ASCII; every character that isn't a letter or number (Unicode-aware, `\p{L}\p{N}`) replaced by a space; whitespace collapsed; trimmed.
- `verifyEvidence(evidence, transcript)`: the evidence is split on ellipses (`…` or `...`) into parts. Every part must be non-empty after normalization and appear in the normalized transcript, in order. The result is `verified` or `not_found` (Req 17.2).
- Unverified items are stored with `verified: false` and are unchecked in the UI.

### 10.3 Novel-token check (`src/shared/text/novelty.ts`, Req 18.1)

- A **candidate** in the story is:
  - a capitalized word that isn't the first word of a sentence and isn't on a stop list of common English words;
  - any run of digits;
  - a month or weekday name.
- The **known set** is the normalized tokens of the transcript, plus the user's people and place names and aliases, plus the memory's tags.
- Any candidate whose normalized form isn't in the known set is flagged with its character offsets, for highlighting.
- **Length check (Req 18.3):** a warning is raised when `wordCount(story) > 1.5 × wordCount(transcript)`.

### 10.4 Fallbacks (Req 20)

- **No transcription.** The Studio shows a typing area beside the player. Saving creates a transcript with `source=typed`.
- **No generation.**
  - "Write the story yourself" creates stories with `origin=user_written`.
  - "Start from my transcript" copies the transcript into the editor without any change.
  - `heuristicSuggestions(transcript, people, places)` returns exact case-insensitive whole-word matches of known names and aliases, plus `\b(1[0-9]{3}|20[0-9]{2})\b` years. Each match carries its matched text as evidence, and the group is labeled "Found by matching names and years (not AI)".

## 11. Retrieval and grounding (Echo Search, Req 21–25)

### 11.1 Indexing (`index_memory` job)

1. **Compose the search document** from the title, body, approved story (or the latest draft if none is approved), the latest transcript, captions and alt text, highlights, and people, place and tag names. It is upserted into `memory_search_docs`.
2. **Chunk** each source field into windows of about 120 words with 30 words of overlap, labeled by source. One extra `metadata` chunk reads like "Photo · 1994 · Chennai · with Grandpa Ravi · tags: school, kites".
3. **Embed** the chunks as passages and replace the memory's rows in `memory_chunks` inside one transaction.
4. **Trigger.** Any change to an indexed field enqueues `index_memory`, which the active-job deduplication collapses (Req 25.1). Trash and delete don't need re-indexing, because every retrieval query joins `memories` with `deleted_at IS NULL` (Req 25.2).
5. **Model change.** At startup, if a user's chunks were built with a model other than the configured `embedding_model`, the server enqueues `reindex_all` for that user (Req 25.3).

### 11.2 Query interpretation (`src/server/search/query-parser.ts`)

`parseQuery(text, vocab, today)` is deterministic. Its inputs are the user's people, places, tags and chapters with their aliases. It returns:

```ts
interface SearchIntent {
  text: string;                        // what remains for semantic and keyword matching
  kinds: MemoryKind[];                 // photo|photograph|picture → photo; recording|voice|tape|audio → voice;
                                       //   letter|journal → letter; video|film → video
  personIds: string[]; placeIds: string[]; tagIds: string[]; chapterIds: string[];
  dateRange: { from: string; to: string; source: 'year' | 'decade' | 'month' | 'chapter' } | null;
  order: 'relevance' | 'oldest' | 'newest';   // "first time", "earliest", "first" → oldest
  topics: Array<'lessons'>;                   // "lesson(s)", "advice", "wisdom" → also search highlights
  chips: InterpretationChip[];                // shown to the user; each chip can be removed (Req 21.3)
}
```

Matching rules:
- Names and aliases match as whole words, case-insensitively, longest match first.
- Relationship words ("grandfather", "mother") match a person's `relationship` field.
- A chapter name ("childhood", "school days", "college") supplies that chapter's interval.
- If no chapter matches, the word stays in `text` and the UI suggests creating a chapter.
- Years (`1994`), decades (`1990s`, `the 90s`) and month-year phrases (`March 1994`) become date ranges.

### 11.3 Candidate retrieval and fusion

Every list is scoped to `owner_id = $user`, `deleted_at IS NULL`, and the hard filters: kinds, date range overlapping `[from, to]`, and explicit chapter assignment or date containment.

| List | Query | Limit |
|---|---|---|
| Vector | `embed(text, 'query')`, then `ORDER BY embedding <=> $q` over `memory_chunks` for the current model. Each memory keeps its best chunk. | top 60 chunks |
| Keyword | `tsv @@ websearch_to_tsquery('english', $text)`, ranked by `ts_rank_cd`, with a `ts_headline` excerpt | top 30 |
| Fuzzy | `similarity(title, $text) > 0.3`, plus trigram matches of people and place names, mapped to memories through the link tables | top 20 |
| Entity | Memories linked to `personIds`, `placeIds` or `tagIds` | all, max 200 |

**Fusion** uses Reciprocal Rank Fusion: `score(m) = Σ_lists 1 / (60 + rank_list(m))`, plus `0.03` for each entity the memory is linked to. When `order` is `oldest` or `newest`, the relevant memories are sorted by `date_start` instead of by score, and undated memories come last.

**Relevance gate (Req 23.3).** A memory is *relevant* if at least one of these holds:
- it appears in the keyword or fuzzy list;
- it is linked to a requested entity;
- its best vector similarity is at least τ, the calibrated threshold for the embedding model (initially 0.82 for e5-small, set in `tests/relevance`) **and** within 0.06 of the best similarity in the result set.

When no memory is relevant, the response is `insufficient`.

### 11.4 Match explanations (Req 22)

Each result's reasons come from the signals that matched:

| Signal | Example reason |
|---|---|
| Keyword | `Mentions "Chennai" in the transcript` (the source field comes from the chunk or headline) |
| Entity | `Linked to Grandpa Ravi` |
| Date or chapter | `Dated 1994, within your School days chapter` |
| Vector | `Close in meaning to your question` (only when the vector list contributed) |
| Order | `Earliest dated memory about Chennai` |

The excerpt is the best chunk, or the `ts_headline` output, cut to 300 characters at word boundaries. Reasons never come from a model.

### 11.5 Answers (Req 23)

- **Context.** The top 8 relevant memories, minus any with `ai_excluded`, each reduced to about 700 characters of its most relevant chunks and labeled `M1`…`M8` with its title, date, kind and provenance.
- **Schema `answer@1`:**
  ```ts
  { insufficient: boolean,
    sentences: [{ text: string, citations: string[], basis: 'stated' | 'inferred' }],
    followUps: string[] (≤ 3) }
  ```
- **Validation (`validateAnswer`)** keeps the server in control of grounding:
  1. Citations not in the supplied labels are removed.
  2. Sentences left with no citation are dropped.
  3. Text inside quotation marks is checked as an evidence quote against the cited excerpts; an unverifiable quote has its quotation marks removed and the sentence is marked `inferred`.
  4. If no sentence remains and `insufficient` is false, the server falls back to an extractive answer.
- **Extractive answer:**
  - normally, "I found N memories that may answer this:" followed by each memory's title, date and a verbatim excerpt;
  - when `order = oldest`, "The earliest memory about Chennai in your archive is '<title>', dated <date>." with the caveat "based on the dates saved in your archive".
- **Labels.** The answer is shown as `ai`, `extractive`, `insufficient` or `refusal` (Req 23.4–23.6).

### 11.6 Follow-ups (Req 24)

The client sends `context: [{ query, intent }]` for at most the last 3 turns. `mergeFollowUp(intent, prev)` copies the previous turn's people, places, tags, kinds and date range into the new intent only when both of these hold:
1. the new intent has no explicit entity, kind or date;
2. the text is a back-reference: it has fewer than 6 words or contains an anaphor (that, it, there, them, those, he, she, then, this trip, that year).

The merged chip reads "Continuing from: …". With generation available, a `rewrite@1` prompt may instead rewrite the question into a standalone query, after which the rule-based parser runs on the rewritten text.

## 12. Conversations (Req 30–31)

- `POST /api/conversations/:id/messages { content }` stores the user message, then runs the search pipeline with the context of the last 6 messages, then stores the assistant message with its `answer_mode`, `interpretation` and `message_sources`. It returns both messages.
- **Persona and prompt `converse@1`.** The model speaks as "Echoes, a guide to the user's archive". It refers to people in the third person, never adopts a persona, and quotes only verbatim with a citation.
- **Impersonation guard (`detectImpersonation`).** This runs before retrieval. It matches patterns such as `(pretend|act|speak|talk|respond|reply|answer|write)\b.{0,30}\b(as|like)\b <person|relationship>`, `\bbe (my|our) \w+`, `\broleplay\b` and `\bin (his|her|their) voice\b`. A match returns `answer_mode = refusal` with a fixed explanation plus the extractive list of memories and verbatim quotes about the named person (Req 31.2). The generation prompt repeats the rule as a second layer.
- **Lessons (Req 30.4).** When `topics` includes `lessons`, retrieval adds the user's lesson highlights as a fifth list.
- **Deletion of a source memory (Req 12.2).** The assistant messages that cited it get `content` replaced by "This answer referenced a memory that was deleted." and `redacted_at` set. The `message_sources` rows cascade away.

## 13. Timeline (Req 26–29)

- `GET /api/timeline?from&to&kinds&categories&people&places&tags&chapters&q` returns `{ items: TimelineItem[], chapters, undatedCount, years: [{ year, count }] }`. Items carry the date fields, a thumbnail reference, the kind, the title, linked person IDs, and a `durationMs` for inline audio.
- **Grouping** is the pure function `groupTimeline(items, granularity)` in `src/shared/timeline.ts`:
  - each item is assigned to the finest group its precision allows, no finer than the selected granularity;
  - decade and range items are placed by `date_start`, with a span badge;
  - undated items go to their own section;
  - groups are sorted chronologically, and items within a group by `(date_start, created_at, id)`.
- **Chapter membership** is `explicit` when `life_chapter_id` is set, `contained` when `[start, end] ⊆ [chapter.start, chapter.end ?? today]`, and otherwise none (Req 27.3).
- **UI:**
  - a vertical spine with sticky year headings;
  - chapter bands down the left edge;
  - cards that alternate sides at ≥ 1024 px and form a single column below that;
  - a year navigator built from React Aria `ListBox` items that scroll the year into view and focus its heading;
  - year sections rendered as they approach the viewport (`IntersectionObserver` plus `content-visibility: auto`), so that 1,000 items never block the main thread for more than 200 ms (Req 26.5);
  - a person "thread": an SVG path through the matching cards' anchor points, which is hidden from screen readers while the filter is announced in text.

## 14. Storybooks (Req 35–38)

- **Creation.** The client posts `{ title, template?, memoryIds[] }`. The server checks that every memory is owned and not trashed, then orders them by `(date_start NULLS LAST, created_at)`.
- **Reordering.** `PUT /api/storybooks/:id/entries/order { entryIds[] }` must contain exactly the current entries and rewrites their positions. In the UI, a React Aria `GridList` provides `useDragAndDrop` plus explicit "Move up" and "Move down" buttons.
- **Narrative.** The `storybook_narrative` job runs prompt `storybook@1` once per entry, with only that entry's memory content, plus once for the introduction with the titles and dates of all entries. Each paragraph goes through the novel-token check (§10.3) against its source text and is stored with `bridge_origin = ai_draft` and `bridge_flags`.
- **Quotes.** `PUT …/entries/:entryId { quote }` requires `verifyEvidence(quote, memorySourceText)` to pass (Req 36.4).
- **PDF (`src/server/pdf/StorybookDocument.tsx`).** `@react-pdf/renderer` lays out:
  - a cover with the title, subtitle and cover photo;
  - the dedication;
  - a table of contents;
  - per entry: the date at its precision, the title, up to 4 display renditions, the approved story (or written body), the bridge text, the quote in a callout, and a provenance footnote;
  - a closing page reading "Preserved with Echoes · exported <date>".

  Static TTF or WOFF fonts are bundled in `assets/fonts` (OFL). Images are converted to JPEG with sharp for react-pdf. The document streams to the response (`Content-Type: application/pdf`, `attachment`). A 50-entry storybook with 100 photos has a performance test against the 60-second budget (Req 38.4).

## 15. Sharing (Req 39)

- **Creating an invite.** The owner posts `{ storybookId | memoryId, recipientLabel?, expiresInDays (1–30), allowDownload }`. The server:
  - requires storybooks to be published;
  - generates `token = base64url(randomBytes(32))` and stores `sha256(token)`;
  - returns `inviteUrl = ${APP_ORIGIN}/invite#t=${token}` exactly once.
- **Accepting.** The `/invite` page reads the fragment, removes it from the address bar with `history.replaceState`, and asks the visitor to sign in or sign up. It then posts `{ token }` to `/api/invites/accept`. The server checks that the hash exists, the invite hasn't expired, been redeemed or been revoked, and the grantee isn't the owner. It then sets `grantee_user_id` and `redeemed_at` and nulls `token_hash`, which makes the invite single use. Every failure returns the same "This invite isn't valid anymore" message (Req 39.7).
- **The share-access resolver (`services/share-access.ts`)** is the only path by which recipients read shared content. Each call:
  1. loads the share under `withSystemTx`;
  2. requires `grantee_user_id = caller`, `revoked_at IS NULL`, and a target that isn't trashed or deleted;
  3. returns a fixed projection: the storybook text and entries, each entry memory's title, date, approved story or body, highlights and quote, and media references of variant `display`, `thumb` or `poster`, plus audio and video originals;
  4. never returns people pages, search, other memories, image originals, or EXIF.

  Media requests check that the asset belongs to a memory in the shared projection (Req 39.4–39.5).
- **Visibility to owners.** The memory and storybook APIs return `shares: [{ id, recipientLabel, grantee: { displayName, email } | null, status, expiresAt }]`.

## 16. Export and deletion (Req 12, 40, 41)

- **Export.** `GET /api/account/export` is rate limited to one export per 10 minutes. It streams a ZIP using `fflate`'s `Zip` with `ZipPassThrough` entries for media, which are already compressed. Each media file is piped from storage, so files are never buffered in full. Contents:
  - `README.html`: an offline index with no JavaScript;
  - `data/account.json`, `data/memories.json` (with transcripts, stories, highlights and links embedded), `data/people.json`, `data/places.json`, `data/tags.json`, `data/chapters.json`, `data/storybooks.json`, `data/conversations.json` and `data/consents.json`;
  - `media/<yyyy>-<slug>-<memoryId>/<asset-sort>-<original-filename>`;
  - `SCHEMA_VERSION`, set to `1`.
- **Permanently deleting a memory** happens in one user transaction:
  1. collect the memory's storage keys into `storage_deletions`;
  2. redact the conversation messages that cited it;
  3. flag storybooks that contain it as `needs_review`;
  4. delete the memory, which cascades to media rows, transcripts, stories, highlights, links, chunks, the search document, storybook entries and message sources.

  After commit, the deletion timer removes the files.
- **Account deletion** runs in one system transaction. It enqueues every storage key under `users/{id}/`, deletes the `users` row (which cascades to everything with `owner_id`, to sessions, and to shares as owner or grantee), and then clears the cookie. A test asserts that every table with an `owner_id` or `user_id` column has zero rows for that ID afterwards, and that `storage.head` returns null for every key (Req 41.3).

## 17. API contracts

### 17.1 Conventions

- JSON fields are camelCase. Timestamps are ISO 8601 UTC; memory dates are `YYYY-MM-DD`.
- The client sends `X-Client-Today: YYYY-MM-DD` (the user's local date), which is used for date validation and "On this day".
- Errors use one shape: `{ "error": { "code": "VALIDATION_FAILED", "message": "…", "fieldErrors": { "title": ["…"] }, "requestId": "…" } }`.
- Pagination: `?limit=30&cursor=<opaque>` returns `{ items, nextCursor }`.
- Optimistic concurrency: a `PATCH` body includes `expectedUpdatedAt`. If the record has changed since then, the server returns 409 `CONFLICT` (Req 11.3).
- Another user's resource returns 404 `NOT_FOUND`, never 403 (Req 43.1).

### 17.2 Endpoints

| Area | Method and path | Purpose |
|---|---|---|
| System | `GET /api/health` · `GET /api/capabilities` | Liveness and DB check · available AI capabilities (no secrets) |
| Auth | `POST /api/auth/register` · `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/session` · `POST /api/auth/recover` · `POST /api/auth/password` · `POST /api/auth/recovery-code` | Req 1–3 |
| Onboarding | `POST /api/onboarding/complete` · `GET/POST /api/consents` | Req 4, 42.6 |
| Memories | `GET /api/memories` (filters: `kind`, `category`, `from`, `to`, `people`, `places`, `tags`, `chapter`, `q`, `sort`, `trash`) · `POST /api/memories` · `GET/PATCH /api/memories/:id` · `POST /api/memories/:id/trash` · `POST /api/memories/:id/restore` · `DELETE /api/memories/:id` (only from trash) · `GET /api/memories/on-this-day` · `GET /api/memories/stats` | Req 5–12, 45 |
| Media | `POST /api/memories/:id/media` · `PUT /api/media/:id/content` · `GET /api/media/:id/content` · `PATCH /api/media/:id` (caption, alt text, order, waveform, poster) · `DELETE /api/media/:id` · `POST /api/media/:id/retry` | Req 7, 10 |
| Transcripts | `POST /api/media/:id/transcribe` · `GET /api/media/:id/transcripts` · `POST /api/media/:id/transcripts` `{ text, basedOnVersion, source: 'typed' \| 'edited' }` | Req 14, 15, 20 |
| Stories | `POST /api/memories/:id/story/draft` · `GET /api/memories/:id/stories` · `POST /api/memories/:id/stories` (user-written or edited draft) · `POST /api/memories/:id/story/approve` · `GET /api/memories/:id/suggestions/heuristic` | Req 16–20 |
| Jobs | `GET /api/jobs/:id` · `POST /api/jobs/:id/retry` | Req 13 |
| People, places, tags | `GET/POST /api/people` · `GET/PATCH/DELETE /api/people/:id` (GET includes memories, unlinked mentions and shared experiences) · the same for `/api/places` · `GET /api/tags` · `PUT /api/memories/:id/links { personIds, placeIds, tags }` | Req 32–34 |
| Chapters | `GET/POST /api/chapters` · `PATCH/DELETE /api/chapters/:id` · `POST /api/chapters/suggest { birthYear }` | Req 4.5, 27 |
| Timeline | `GET /api/timeline` | Req 26–28 |
| Search | `POST /api/search { query, context?, limit?, answer?: boolean }` returns `{ intent, results: [{ memory, score, reasons, excerpt }], answer: { mode, sentences?, sources, notice? } }` | Req 21–24 |
| Conversations | `GET/POST /api/conversations` · `GET/PATCH/DELETE /api/conversations/:id` · `POST /api/conversations/:id/messages` | Req 30–31 |
| Storybooks | `GET/POST /api/storybooks` · `GET/PATCH/DELETE /api/storybooks/:id` · `PUT /api/storybooks/:id/entries` (set the memories) · `PUT /api/storybooks/:id/entries/order` · `PATCH /api/storybooks/:id/entries/:entryId` · `POST /api/storybooks/:id/narrative` · `POST /api/storybooks/:id/publish` · `GET /api/storybooks/:id/export.pdf` | Req 35–38 |
| Sharing | `POST /api/shares` · `GET /api/shares` · `DELETE /api/shares/:id` (revoke) · `POST /api/invites/accept` · `GET /api/shared` (shared with me) · `GET /api/shared/:shareId` · `GET /api/shared/:shareId/media/:assetId` · `GET /api/shared/:shareId/export.pdf` | Req 39 |
| Account | `GET /api/account/export` · `DELETE /api/account` `{ password, confirm: "DELETE" }` · `GET /api/account/usage` · `PATCH /api/account/preferences` | Req 40–42, 47.6 |
| Demo | `POST /api/demo/start` (only when `DEMO_SANDBOX=true`) | Req 48.4 |

### 17.3 Error codes

| Code | Status |
|---|---|
| `VALIDATION_FAILED` | 400 |
| `UNAUTHENTICATED` | 401 |
| `FORBIDDEN_ORIGIN` | 403 |
| `NOT_FOUND` | 404 |
| `CONFLICT` | 409 |
| `PAYLOAD_TOO_LARGE` | 413 |
| `UNSUPPORTED_MEDIA_TYPE` | 415 |
| `RATE_LIMITED` | 429, with `Retry-After` |
| `QUOTA_EXCEEDED` | 429 |
| `STORAGE_QUOTA_EXCEEDED` | 413 |
| `CONSENT_REQUIRED` | 409 |
| `CAPABILITY_UNAVAILABLE` | 503 |
| `PROVIDER_ERROR` | 502 |
| `INTERNAL` | 500 |

Each code has a fixed, user-safe message template in `src/shared/errors.ts`.

## 18. Security design

### 18.1 Threats and controls

| Threat | Controls (requirements) |
|---|---|
| Another user reads or changes my data (IDOR, cross-tenant) | Owner filters in every query; RLS through `echoes_app`; composite ownership FKs; 404 for foreign IDs; tests for every route × another user (Req 43.1–43.2) |
| Credential stuffing or guessing | scrypt (N=2^15, r=8, p=3; parameters stored with the hash for upgrades); per-email and per-IP rate limits; generic messages; a dummy hash on unknown emails to equalize timing (Req 1–2) |
| Session theft | Opaque 256-bit tokens stored hashed; HttpOnly, Secure, `__Host-` and SameSite=Lax cookie; idle and absolute expiry; revocation on password change (Req 2–3) |
| CSRF | SameSite=Lax; `Origin` and `Sec-Fetch-Site` check on unsafe methods; JSON content type required; no CORS (Req 2.7) |
| XSS through user or AI text | React escaping; no `dangerouslySetInnerHTML`; AI text rendered as plain text with citation chips; strict CSP with no inline scripts (Req 43.4) |
| Malicious uploads | Magic-byte allowlist; SVG, HTML and executables rejected; `nosniff`; sandboxing CSP on media; server-built storage keys (Req 7.3, 43.8) |
| Metadata leakage (GPS) | Renditions stripped of metadata; recipients get renditions only; PDFs built from renditions (Req 7.7, 38.3, 39.4) |
| Prompt injection through memory text | Content wrapped in data blocks; context holds only the user's own memories; citations and quotes validated by the server; output is plain text (Req 31.5) |
| Provider data use | Opt-in consent per capability; minimization; `ai_excluded`; no training or retention features; policy links shown (Req 42) |
| Cost abuse on a public demo | Per-user daily AI quotas; storage quota; registration switch; rate limits (Req 1.6, 14.6, 42.5) |
| Secret leakage | Env-only config; `.env` git-ignored; `check-secrets` in verify; a PreToolUse hook that blocks agent writes containing keys; log redaction (Req 43.6–43.7) |
| Invite link leakage | Token in the URL fragment; single use; bound to an account; expiry; revocation; owner sees who accepted (Req 39) |
| Data remnants after deletion | Transactional cascade; durable deletion queue for files; redaction of derived answers; zero-residue test (Req 12, 41) |

### 18.2 Headers

```
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self'; font-src 'self';
  object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; worker-src 'self' blob:
Permissions-Policy: microphone=(self), camera=(), geolocation=(), payment=()
Referrer-Policy: strict-origin-when-cross-origin   (no-referrer on /invite)
Strict-Transport-Security: max-age=31536000; includeSubDomains   (production only)
X-Content-Type-Options: nosniff
Cross-Origin-Opener-Policy: same-origin
```

`style-src 'unsafe-inline'` is allowed only for the style attributes set by React Aria positioning. Scripts stay strict.

### 18.3 Logging

pino logs JSON with `redact` paths covering `req.headers.cookie`, `req.headers.authorization`, `*.password`, `*.token` and `*.apiKey`. Only IDs, codes, durations and sizes are logged; content never is (Req 43.6).

## 19. Frontend architecture

- **Routing.** React Router 7 data router with route-level `lazy()` for every page. Layouts: `PublicLayout` (landing, auth, invite), `OnboardingLayout`, and `AppLayout` (sidebar, rail or bottom navigation, skip link, live region, AI-status notice).
- **Data.** TanStack Query with one hooks module per resource. `apiFetch` normalizes errors into an `ApiError { code, message, fieldErrors, requestId, status }`. Mutations show success only from the server's response (Req 49.3). `onlineManager` pauses and resumes queries when the connection drops and returns (Req 49.2).
- **Design system.** Primitives in `components/ui` wrap React Aria Components and are styled with Tailwind through data attributes (`data-[focus-visible]:`, `data-[pressed]:`). Tokens live in `styles/theme.css` (`@theme`). See `.kiro/steering/design-system.md`.
- **Key composite components:**
  - `ApproximateDateInput`: a precision selector with year, month and day fields or a decade or range, plus an "approximately" checkbox.
  - `PeoplePicker`: a multi-select ComboBox with TagGroup and an inline "Create person".
  - `UploadDropZone`: DropZone and FileTrigger with a per-file status list.
  - `Recorder`: an explicit state machine `idle → consent → requesting → recording ⇄ paused → review → uploading → saved | error`.
  - `AudioPlayer`: Slider seek, speed menu and transcript panel.
  - `Waveform`: a canvas that falls back to an SVG of the stored peaks.
  - `ProvenanceBadge`, `SourceCard`, `CitationChip` and `MemoryCard`.
- **Audio in the browser.** MediaRecorder mime type is chosen by `isTypeSupported` in this order: `audio/webm;codecs=opus`, `audio/mp4`, `audio/ogg`. The live waveform comes from `AnalyserNode`. After recording or file selection, `decodeAudioData` computes 256 peaks, which are sent with `PATCH /api/media/:id`. If decoding fails, the player shows a flat placeholder.
- **Preferences.** `<html data-text-scale>` sets the root font size to 100%, 112.5% or 125%. `<html data-motion="reduce">` and the `prefers-reduced-motion` media query both turn off non-essential animation.

## 20. Error handling

| Situation | Behaviour |
|---|---|
| Validation error | Field messages; focus moves to the first invalid field; input is kept |
| 401 | Redirect to sign-in with `returnTo` |
| 404 | "We couldn't find that memory" page |
| 409 conflict | Dialog offering reload, with the unsaved text kept in session storage |
| 413 / 415 | Per-file message with a hint (for example, converting HEIC) |
| 429 | Message with the retry time |
| `CONSENT_REQUIRED` | Inline consent prompt that names the provider and links its policy |
| `QUOTA_EXCEEDED` | Message with the reset time and the manual alternatives |
| `CAPABILITY_UNAVAILABLE` | Manual path offered (Req 20) |
| Provider error or timeout | Job retries, then a failed state with retry and manual options; the original is always kept |
| Network offline | Banner; queries paused and resumed; in-progress recordings kept in memory until uploaded |
| Unexpected render error | Error boundary screen with reload and the request ID |

## 21. Correctness properties

Each property is tested with fast-check (at least 200 runs, or 50 for database-backed properties) and is cited in its test name.

| ID | Property | Validates |
|---|---|---|
| P1 | For any valid `MemoryDateInput`, `normalizeMemoryDate` returns `start ≤ end`. The interval contains every day consistent with the input and nothing outside its precision's calendar unit. Formatting never shows a component finer than the precision | Req 5.2, 29.3–29.4 |
| P2 | Normalization is idempotent: normalizing the input derived from a normalized date gives the same date | Req 29.3 |
| P3 | `groupTimeline` partitions its input: every dated item appears exactly once, undated items appear only in Undated, groups are in chronological order, and no item appears in a group finer than its precision | Req 26.1–26.3 |
| P4 | Grouping at a coarser granularity equals merging the finer groups | Req 26.1 |
| P5 | Vault filtering: every returned memory satisfies every active filter, belongs to the caller and isn't trashed. Adding a filter never adds results (monotonicity) | Req 9.2, 9.4 |
| P6 | Upload validation accepts exactly the files whose detected type is allowed for their media type and whose size is within the limit, and rejects everything else whatever its name or declared type | Req 7.2–7.3 |
| P7 | `verifyEvidence` accepts any word-aligned substring of a transcript under any change of case, whitespace or punctuation, and rejects evidence containing a word absent from the transcript | Req 17.2 |
| P8 | Novelty check: a story built only from transcript tokens produces no flags; inserting a capitalized token absent from the known set produces exactly that flag | Req 18.1 |
| P9 | `validateAnswer` never outputs a citation outside the supplied labels, and every output sentence has at least one citation | Req 23.2 |
| P10 | Retrieval isolation: for random multi-user archives and random queries, every result, excerpt and source belongs to the querying user and isn't trashed | Req 21.1, 43.1 |
| P11 | RRF fusion is deterministic, symmetric in the order of its input lists, and monotone: improving a memory's rank in any list never lowers its fused rank | Req 21.2 |
| P12 | RLS: for random owners and operations run as `echoes_app` with `app.user_id = A`, no row with `owner_id ≠ A` is ever read, inserted, updated or deleted | Req 43.2 |
| P13 | Deletion completeness: after permanently deleting a memory or an account, no derived row references it, and the deletion queue holds all of its storage keys | Req 12.2, 41.3 |
| P14 | `mergeFollowUp` never overrides an explicitly stated entity, kind or date | Req 24.2 |
| P15 | Quote validation: a storybook quote is accepted if and only if `verifyEvidence(quote, source)` passes | Req 36.4 |

## 22. Testing strategy

| Layer | Tooling | Scope |
|---|---|---|
| Unit | Vitest (node) | Pure modules: memory-date, timeline, evidence, novelty, query-parser, fusion, explanations, validateAnswer, mergeFollowUp, password policy, token hashing, file-type allowlist, error mapping, prompt builders, design-token contrast (Req 47.5) |
| Property | fast-check + `@fast-check/vitest` | P1–P15 |
| Integration | Vitest + PGlite in memory (a fresh database per file, migrated from `drizzle/`), `createApp()` with `app.request()`, local storage in a temp dir, fake AI providers | Every API route: auth flows, CRUD, uploads with real fixtures (tiny JPEG, PNG, WebP, WAV, WebM, MP3, PDF, plus disguised HTML, SVG, oversize and HEIC), job worker, transcription and story workflow (including hallucination fixtures), search, conversations, storybooks, PDF, sharing, export ZIP contents, deletion residue, RLS via direct SQL, authorization matrix (route × another user → 404) |
| Relevance | Vitest with the real local embedding model (cached) | Fixture archive of 40+ memories and 20+ labeled queries. Asserts recall@5 ≥ 0.8 and calibrates τ (Req 21.7) |
| Component | Vitest + Testing Library + jsdom | ApproximateDateInput, Recorder state machine (mocked MediaRecorder), UploadDropZone messages, CitationChip and SourceCard, ProvenanceBadge, PeoplePicker keyboard use |
| End-to-end | Playwright (Chromium, desktop 1280 px and Pixel 7) + `@axe-core/playwright` | Journeys: register → onboarding → write → upload photo → record (fake microphone) → typed transcript → timeline → search → conversation → storybook → PDF → export → delete account. axe on every page (Req 47.2) |
| Live smoke (opt-in) | `npm run test:live` (API) and `npm run test:live:browser` (the AI journey in Chromium with a fake microphone) | Real provider calls when keys are present; never runs by default (Req 52.4) |

Coverage target: at least 80% of lines in `src/shared` and `src/server/services|search|ai`, and at least 70% overall.

`npm run verify` runs `lint`, `typecheck`, `test` (unit, property, integration, component) and `check:secrets`. `npm run test:e2e` and `npm run test:relevance` run separately because they need browsers and models.

## 23. Deployment

- **Build.** `npm run build` builds the client into `dist/client` and typechecks the whole project. The server runs from source with `node src/server/main.ts` (Node type stripping); `npm run build:server` emits JS as a fallback. In production, the server serves `dist/client` with immutable caching for hashed assets and an SPA fallback to `index.html` for non-API routes.
- **Database.**
  - `DATABASE_URL` set: postgres.js with `prepare: false`, so transaction poolers work.
  - Otherwise: PGlite at `PGLITE_DATA_DIR` (default `.data/pglite`).
  - Migrations run with `npm run db:migrate`, or at startup when `MIGRATE_ON_START=true`.
- **Storage.** `STORAGE_DRIVER=local` with `STORAGE_DIR`, or `s3` with `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` and `S3_FORCE_PATH_STYLE`.
- **Core settings.** `APP_ORIGIN`, `PORT`, `NODE_ENV`, `SESSION_COOKIE_SECURE`, `ALLOW_REGISTRATION`, `DEMO_SANDBOX`, `STORAGE_QUOTA_BYTES`, `JOB_CONCURRENCY`, `LOG_LEVEL`, `MODEL_CACHE_DIR`. All are documented in `.env.example`.
- **Host requirements.** A persistent Node process with at least 1 GB of RAM (the local embedding model uses about 400 MB), PostgreSQL 16 or later with pgvector and pg_trgm, and S3-compatible storage or a persistent volume. Candidate hosts (Railway, Render, Fly.io) are compared in Phase 6 with the user.

## 24. Kiro workflow design

**Specs.** This folder. Tasks reference requirement IDs and correctness properties, and a task is checked only after its verification passes.

**Steering** (`.kiro/steering/`):

| File | Inclusion |
|---|---|
| `product-vision.md`, `architecture.md`, `privacy-and-security.md` | always |
| `coding-standards.md` | when `src/**`, `scripts/**` or `tests/**` files are in context |
| `design-system.md` | when client files are in context |
| `testing-guidelines.md` | when test files are in context |

**Hooks** (`.kiro/hooks/*.json`, created with Kiro's hook tooling and verified in task 1.4; evidence in `docs/kiro-usage.md`):

| Hook | Trigger | Action | Purpose |
|---|---|---|---|
| `secret-guard` | PreToolUse, matcher `fs_write\|fs_append\|str_replace\|write` | `node scripts/hooks/secret-guard.ts`, exit 2 to block | Stops credentials from being written into the repo |
| `typecheck-on-save` | PostFileSave, `\.(ts\|tsx)$` | `node scripts/hooks/typecheck-on-save.ts` (incremental `tsc` for the owning project) | Catches type errors immediately |
| `related-tests-on-save` | PostFileSave under `src/server`, `src/shared`, `scripts`, `tests/integration` | `node scripts/hooks/related-tests-on-save.ts` (runs `vitest related <files> --run`) | Runs the tests affected by each change |
| `require-tests` | PostFileSave on routes, services, search, ai, jobs, DB schema and SQL migrations | `node scripts/hooks/require-tests.ts` (checks the test files the testing guidelines require) | Ensures API and DB changes ship with tests |
| `commit-gate` | PreToolUse on shell commands | `node scripts/hooks/commit-gate.ts`, exit 2 blocks `git commit` | Stops commits while a save-time check is still failing |
| `check-status` | UserPromptSubmit | `node scripts/hooks/check-status.ts` | Reports save-time checks that are still failing, so they reach the agent |
| `session-context` | SessionStart | `node scripts/hooks/session-context.ts` | Prints the Node version check, configured variables (names only), git state and the next open tasks |

Verification showed that Kiro doesn't return PostFileSave command output to the agent. The save hooks therefore record their results in `.cache/hooks/*.last-run.json`. `commit-gate` and `check-status` re-run any recorded failure and surface the ones that still fail, through the two triggers whose output does reach the agent (PreToolUse stderr and UserPromptSubmit stdout). The planned agent-prompt hook `api-db-test-check` became the `require-tests` command hook, because a deterministic file check needs no model call or credits.

**Custom agents** (`.kiro/agents/*.md`): `echoes-frontend`, `echoes-backend`, `echoes-ai`, `echoes-security-reviewer` (read-only plus audit commands), `echoes-qa` (tests only). Each has a written write scope that doesn't overlap the others, plus steering resources.

**MCP and powers.** Each candidate is evaluated when it becomes relevant: Playwright MCP for UI verification, provider powers for hosting or databases if chosen, and GitHub for publishing. Only integrations that are actually used are documented as used (Req 51.5).

## 25. Risks, open questions and deviations

| Risk | Mitigation |
|---|---|
| Node upgrade not done | Task 1.1 checks the version and stops with clear instructions |
| Slow network (8-minute installs, model downloads) | The cached model is kept in `.cache/models`; installs are batched; Playwright installs only Chromium |
| e5 similarity scores are compressed | Hybrid gate plus calibration on the fixture set; the threshold is configurable per model |
| `gpt-transcribe` returns no segment timestamps | Segments are optional in the data model and UI |
| Hook output forwarding for PostFileSave is unclear | Resolved in task 1.4: output isn't forwarded, so results are recorded and relayed by `commit-gate` and `check-status` (§24) |
| Kiro starts hooks in `d:\kiroween_26` with a lowercase drive letter, and Vitest fails to load its config from such a path | Hook scripts switch to the canonical path first (`useCanonicalCwd` in `scripts/hooks/lib/hook-io.ts`) |
| PGlite allows one process per data directory | The dev server owns the database; CLI scripts use their own temporary instance or call the API; documented |
| Hosting RAM with local embeddings | ≥ 1 GB hosts, or cloud embeddings with consent |
| HEIC photos | Clear rejection message with conversion advice |

**Deviations from the brief's suggested entities:**
- `timeline_events` is replaced by memories of kind `event` plus `life_chapters` (AD-14).
- `sharing_permissions` is named `shares`.
- Added tables: `sessions`, `consent_records`, `places`, `memory_places`, `memory_highlights`, `stories`, `memory_chunks`, `memory_search_docs`, `message_sources`, `processing_jobs`, `ai_usage` and `storage_deletions`.
- Supabase isn't used (AD-2, AD-3). A Supabase Postgres database and Supabase Storage (through its S3 endpoint) remain valid production targets.

Later deviations are appended here with the date and the task that caused them.

**30 Nov 2026, tasks 1.3–1.4:**
- Hook and secret-scan scripts are TypeScript run by Node's type stripping (`.ts`, not `.mjs`), so the scripts share the project's lint and typecheck.
- Two hooks were added beyond the plan, `commit-gate` and `check-status`, because PostFileSave output doesn't reach the agent (§24).
- `api-db-test-check` became the command hook `require-tests` (§24).

**1–4 Dec 2026, phases 1–7.** This work was done in a copy of the repository unpacked from a GitHub ZIP, so it has no intermediate git history.

- **Migrations (task 1.7).** The schema is hand-written SQL (`drizzle/0000_schema.sql`, `drizzle/0001_security.sql`), applied in order by `src/server/db/migrate.ts`, which records applied files in `echoes_migrations`. drizzle-kit doesn't generate migrations, so the `db:generate` script listed in `coding-standards.md` doesn't exist.
- **Row-level security exceptions.**
  - `users` has RLS enabled but not forced. `echoes_app` may read three columns (`id`, `display_name`, `email`) through two policies: its own row (`self_read`) and accounts that accepted its shares (`share_grantee_read`), so owners can see who accepted an invite.
  - `storage_deletions` grants `echoes_app` INSERT only, so permanent deletion inside a user transaction can queue file removal without reading the queue.
- **Jobs (§8).** Deduplication uses a unique index on `dedupe_key` where `status = 'queued'`, plus an active-job check, instead of the `(kind, memory_id)` index. Handlers open their own short transactions, because PGlite has a single connection. `run_after` defaults to `'-infinity'`.
- **Storage (task 1.8).** Only `LocalDiskStorage` exists. `STORAGE_DRIVER=s3` stops the server at startup with an explanation.
- **AI adapter (§4, §9).** The OpenAI-compatible adapter calls `fetch` directly; the `openai` package is still listed in `package.json` but unused. When both `GROQ_API_KEY` and `OPENAI_API_KEY` are set, the Groq preset wins. `store: false` is sent only to `api.openai.com`.
- **PDF (§4, §14).** pdfkit with static Fontsource WOFF fonts replaces `@react-pdf/renderer`, whose documents are TSX, which Node's type stripping can't run. Variable WOFF2 fonts were rejected because fontkit throws a RangeError on them. The in-app preview is an HTML rendering in PDF order, because the CSP's `frame-ancestors 'none'` rules out showing the PDF in a frame.
- **Data rules.**
  - A memory date may not start after today, and a range must end on or before today.
  - `stories` has a `dismissed_at` column for drafts the owner discards.
  - Only approved stories are indexed for search.
  - Ownership is checked before consent and capability, so another user's ID always returns 404.
- **Search (§11).**
  - Excerpts prefer chunks other than the title, which the result card already shows.
  - Filler words ("happen", "happened", "occur" and their other forms) are generic words, so "What happened in 1998?" becomes a date filter.
  - Lesson questions add the summary part "the life lessons you saved".
  - Calibration for `Xenova/multilingual-e5-small`: τ = 0.82. The fixture run (43 memories, 24 queries) reached recall@5 0.972, and 3 unrelated queries returned nothing. The one miss: "our trip to the hills" didn't return the two Ooty memories.
- **Cancelled downloads.** A download cancelled mid-stream crashed the server with an unhandled AbortError. `streamResponse()` in `src/server/http.ts` now ignores cancellation errors, the PDF renderer stops drawing once its output is destroyed, and the export's `drain()` also ends on `close`. `tests/integration/streams.test.ts` covers media, PDF and export downloads.
- **Client behavior.**
  - An approved AI-assisted story can't be edited in place, because saving would relabel AI text as "Written by you". "Write your own version" starts a user-written version instead.
  - Accepting an invite takes an explicit "Accept and open" click. The token travels in the `#t=` fragment, is kept in sessionStorage, and is removed from the address bar.
- **Testing (§22).**
  - The end-to-end suite runs in desktop Chromium only, without the Pixel 7 project. Narrow layouts are checked by resizing to 360 and 768 px (320 px for the landing page), and by the 390 px phone screenshots.
  - The default suite runs with AI turned off and records nothing. Recording with Chromium's fake microphone happens in the opt-in live journey instead (`npm run test:live:browser`: `tests/live/ai-journey.spec.ts`, `playwright.live.config.ts`, `tests/live/live-server.ts`), because the rest of that journey calls the configured AI provider. It passed with Groq on 4 Dec 2026, with soft axe checks on every AI screen.
  - Several planned component tests aren't written: UploadDropZone messages, CitationChip and SourceCard, ProvenanceBadge, PeoplePicker, AudioPlayer keyboard control, and storybook keyboard reordering. End-to-end journeys cover some of the same behavior; tasks.md lists each gap.
  - The API live check is a script, `tests/live/live-ai-check.ts`, run by `npm run test:live`, not a Vitest suite.
  - `tsconfig.e2e.json` typechecks the Playwright files (including `tests/live/*.spec.ts`) and both Playwright configs, which need the DOM types; `npm run typecheck` covers all three projects.
  - Coverage hasn't been measured against the targets above.
  - Not run yet: the performance checks (API p95 at 1,000 memories, search p95, a 1,000-item timeline, a 50-entry PDF with 100 photos, and a 200 MB export).
- **Build (§23).** There is no `build:server` script; the server always runs from source.
- **Kiro hooks (§24).** The `session-context` SessionStart hook is still unverified. In the unpacked copy, the save hooks wrote no records on 1–3 Dec, then fired again on 4 Dec (docs/kiro-usage.md).

**4 Dec 2026, the AI journey in the browser (tasks 3.2, 5.3, 5.4).** Found by `npm run test:live:browser` with Groq:

- **Turned-down replies (§9.2).** Groq's strict structured outputs sometimes reject the model's own reply with HTTP 400 `json_validate_failed` and return it as `failed_generation`; this happened to 2 of the first 5 story drafts. Groq documents strict mode as guaranteeing schema adherence (https://console.groq.com/docs/structured-outputs). The adapter now treats such a reply like one that fails Zod validation, so it gets the one repair request. The reply text is kept in a private field and never logged. If the repair is turned down as well, the error is transient (`SERVER_ERROR`), so the job is retried with backoff. A reply that still fails Echoes' own Zod rules after the repair fails the job, as before.
- **Final job messages (§8).** A transient failure that has used up its attempts now stores a final message ("…so Echoes stopped trying…") instead of the retry message, which promised "Echoes will try again" on a failed job (Req 49.3).
- **Excerpts (§11).**
  - For a question about a person or place, the excerpt is the first passage that names them, by name or alias.
  - Otherwise it is the closest passage in meaning. The memory's own words (what was written, the story, the transcript, highlights) come before media captions, and both come before the title.
  - This keeps captions such as "Sample illustration." out of answers.
- **Declining to impersonate (§12).** The refusal now offers "what you saved about <name>, quoted from your memories". Before, it said "in their own recorded words", but the passages are the owner's memories, not the person's words. The sources heading reads "What you saved about them".
- **Contrast.** The timestamp of the transcript segment being played uses `ink-700` instead of `amber-700`: amber-700 on parchment-200 is 4.47:1. The pair is in `contrast.test.ts`.
