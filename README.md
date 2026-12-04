# Echoes: A Living Memory Archive

> Technology changes. Memories shouldn't disappear with it.

Echoes is a private archive for family memories: voice recordings, photographs, letters, videos, documents and written stories. It turns a spoken memory into a readable story that keeps the speaker's own words. It links memories to people, places and life chapters on a timeline. And it answers questions using only what you saved, with a source for every sentence.

Built for **Kiroween 2026**, Resurrection category. MIT License.

![The Echoes landing page](docs/screenshots/01-landing.png)

## The problem

Families kept their lives on cassette voice diaries, answering-machine tapes, photo albums and handwritten letters. The players are disappearing, tapes degrade, and nobody can search a shoebox. Today's tools store files, but they don't know that "Thatha" is your grandfather, that a recording is from "around 1965", or which letter mentions the bicycle.

Echoes brings those formats back as an archive you can keep safely, understand, search by asking, and pass on to the people you choose.

## What it does

| Area | What you can do |
|---|---|
| Preserve | Write a memory; upload photos, recordings, videos, letters and PDFs; or record in the browser (up to 30 minutes, with pause and a listen-back step). Dates can be a day, a month, a year, a decade, a period, or "not sure". Echoes never takes a memory date from an upload time. |
| Voice to Story | After you opt in, a recording is transcribed and drafted into a readable story in your own words. Echoes highlights every name, number or date word that the draft added and you never said. Each extracted person, place, date or lesson must be backed by a verbatim quote from the transcript. Nothing becomes a story until you approve it. |
| Connect | People (with aliases such as "Thatha" or "Amma"), places, tags and life chapters. Person pages show shared experiences and mentions you haven't linked yet. |
| Timeline | Year or decade view, chapter bands, filters, and a golden thread through every memory of one person. |
| Echo Search | Ask "When did I visit Chennai for the first time?". Echoes shows how it read the question as removable chips, why each memory matched, and a short answer in which every sentence cites a memory. |
| Conversations | Ongoing question threads over your archive. Echoes refuses to speak as a person, living or deceased, and quotes what you saved about them instead. |
| Storybooks | Choose memories, edit every text, pick verbatim quotes, optionally draft bridging paragraphs, preview in print order, and download a PDF. |
| Share | Invite one person to a memory or a published storybook. Invites are single-use, bound to the account that accepts them, expire, and can be withdrawn. |
| Own your data | Export everything as a ZIP (originals, JSON and an offline `index.html`). The trash keeps memories for 30 days. Deleting the account leaves no rows or files behind. |

Every text carries a provenance label: written by you, machine transcript, edited transcript, typed transcript, AI draft, AI-assisted (approved by you), or sample content.

Every AI feature has a manual path, labeled for what it is: typed transcripts, stories you write yourself, name and year matching marked "not AI", and answers built from verbatim excerpts.

## Screenshots

All screenshots come from the real app running the sample archive, with AI providers turned off, so they show the non-AI paths. `npm run screenshots` regenerates them.

| | |
|---|---|
| ![Dashboard](docs/screenshots/02-dashboard.png) Dashboard | ![Memory Vault](docs/screenshots/03-vault.png) Memory Vault |
| ![A voice memory](docs/screenshots/04-memory-voice.png) A voice memory with its transcript | ![Voice to Story](docs/screenshots/05-voice-to-story.png) Voice to Story |
| ![Echo Search](docs/screenshots/06-echo-search.png) Echo Search, answering without AI | ![Timeline](docs/screenshots/07-timeline.png) Timeline with chapter bands |
| ![Conversations](docs/screenshots/08-conversations.png) Conversations | ![Storybook preview](docs/screenshots/09-storybook-preview.png) Storybook preview |
| ![Person page](docs/screenshots/10-person.png) A person page | ![Settings](docs/screenshots/11-settings.png) Settings and AI choices |
| ![Phone home](docs/screenshots/12-phone-home.png) Phone layout | ![Phone recorder](docs/screenshots/13-phone-record.png) Recording on a phone |

## Quick start (no accounts needed)

You need Node.js 24.15 or later; the project is developed on Node 26 (`.nvmrc`). Nothing else is required: the database (PGlite, an embedded PostgreSQL), file storage and the search embedding model all run locally.

```bash
git clone https://github.com/Balaji-tech18/echoes-memory-archive.git
cd echoes-memory-archive
npm install
npm run dev
```

Open <http://localhost:5173>. Vite serves the app and proxies `/api` to the API server on port 8787. Data is stored in `.data/`. The first time a memory is indexed, the embedding model (about 130 MB) downloads into `.cache/models`.

Without AI keys, transcription and story drafting are off and the app says so. Meaning-based search still works, because embeddings run on the server.

**Sample archive.** Stop the dev server first, because PGlite allows only one process per data directory. Then run:

```bash
npm run seed:demo
```

This creates Meera's sample archive: 14 memories across all 7 kinds, 5 people, 3 places, 4 life chapters and a storybook, all labeled "Sample content". It prints the email (`demo@echoes.example`) and a generated password. Set `DEMO_EMAIL` and `DEMO_PASSWORD` to choose your own.

Alternatively, with `DEMO_SANDBOX=true` the landing page offers **Explore a demo archive**: a private sample archive for each visitor, deleted after 24 hours.

**Turning on AI.** Copy `.env.example` to `.env`, set `GROQ_API_KEY` (or `OPENAI_API_KEY`) and restart. Then opt in to each capability during onboarding or in Settings. Nothing is sent to a provider before you opt in.

## Configuration

Every variable is optional for local development. All of them are documented in [`.env.example`](.env.example), which contains no real values. The main ones:

| Variable | Default | Purpose |
|---|---|---|
| `APP_ORIGIN` | `http://localhost:5173` | The browser origin. Required in production, and must be https |
| `PORT` | `8787` | API port |
| `DATABASE_URL` | empty: PGlite at `PGLITE_DATA_DIR` (`.data/pglite`) | PostgreSQL 16+ with the `vector` and `pg_trgm` extensions |
| `MIGRATE_ON_START` | `true` | Apply migrations at startup. `npm run db:migrate` does the same on demand |
| `STORAGE_DRIVER`, `STORAGE_DIR` | `local`, `.data/storage` | Media files on disk |
| `GROQ_API_KEY`, `OPENAI_API_KEY` | empty | One key configures transcription and generation |
| `AI_TRANSCRIPTION_*`, `AI_GENERATION_*`, `AI_EMBEDDINGS_*` | from the key above | Any OpenAI-compatible provider, chosen per capability |
| `AI_DAILY_TRANSCRIPTION_SECONDS`, `AI_DAILY_GENERATION_REQUESTS` | `3600`, `200` | Per-user daily limits |
| `ALLOW_REGISTRATION`, `DEMO_SANDBOX`, `TRUST_PROXY` | `true`, `false`, `false` | Sign-ups, per-visitor demo archives, trusting proxy headers |

## Architecture

Echoes is one Node.js service. It serves the API, runs the background worker, and serves the built React app.

```mermaid
flowchart LR
  B["Browser: React 19 app"] -- "/api, JSON + session cookie" --> H["Hono API"]
  H --> S["Services"]
  S --> DB[("PostgreSQL or PGlite: row-level security, pgvector, full-text, trigram")]
  S --> F["Local file storage"]
  S --> Q["Job queue (a Postgres table)"]
  Q --> W["Worker: renditions, transcription, drafts, indexing, narratives, purges"]
  W --> G["AI gateway: consent, data minimization, limits, usage"]
  G --> P["OpenAI-compatible provider (Groq or OpenAI)"]
  G --> E["Local embeddings (multilingual-e5-small)"]
```

- **Client** (`src/client`): React 19, React Router 7 with a lazy route per page, TanStack Query, React Aria Components and Tailwind CSS 4.
- **Server** (`src/server`): Hono 4 on Node, run from TypeScript source with Node's type stripping, so there is no server build step. Drizzle ORM, Zod validation and pino logging.
- **Shared** (`src/shared`): limits, schemas, the approximate-date model, timeline grouping, and the evidence and novelty checks. Client and server use the same code.
- **Database**: hand-written SQL migrations in `drizzle/`. Every user-owned table has forced row-level security. Each request runs in a transaction as the restricted role `echoes_app`, with the user's ID set for that transaction only.
- **Jobs**: a Postgres-backed queue with deduplication, retries with backoff, and recovery of stale jobs, run by an in-process worker.
- **Search**: full-text, trigram, vector and metadata-filter candidate lists, combined with reciprocal rank fusion and a relevance threshold, so unrelated questions return nothing.
- **Files**: pdfkit with bundled open-license fonts for storybook PDFs; fflate for the streamed ZIP export; sharp for photo renditions without metadata.

The full design is in [`.kiro/specs/echoes/design.md`](.kiro/specs/echoes/design.md).

## AI integrations and data handling

| Capability | Provider | What is sent | When |
|---|---|---|---|
| Transcription | Groq `whisper-large-v3-turbo`, or OpenAI `gpt-transcribe` with `OPENAI_API_KEY` | The one recording being transcribed (25 MB at most) | Only after you opt in to transcription |
| Generation | Groq `openai/gpt-oss-120b`, or OpenAI `gpt-6-luna` | Story drafts: that memory's latest transcript. Answers: excerpts of the matched memories. Storybook paragraphs: the storybook's own memories | Only after you opt in to generation |
| Embeddings | `Xenova/multilingual-e5-small`, running on the Echoes server | Nothing leaves the server | Whenever a memory is indexed |

When both keys are set, Groq is used. Safeguards:

- **Consent.** Each capability is opt-in. Every choice is stored with the version of the statement you agreed to, and can be withdrawn in Settings.
- **Keep out of AI.** Memories marked this way are never sent to a provider. They still appear in search results.
- **Prompt injection.** Archive content is wrapped as data, and the prompt tells the model never to follow instructions inside it. Every response is validated against a schema (strict JSON-schema output, with one repair retry).
- **Grounded answers.** The server drops every sentence without a citation, removes citations to memories that weren't supplied, and unquotes any "quotation" that isn't verbatim. If nothing grounded remains, you get an answer built from excerpts, or "Your archive doesn't contain enough information to answer this."
- **Faithful stories.** A novelty check flags capitalized names, numbers and date words that appear in neither the transcript nor your saved people and places. Evidence quotes that can't be found verbatim start unselected. Drafts much longer than the transcript get a warning. You must confirm "I've checked the highlighted words" before approving.
- **Provider retention.** Requests to OpenAI carry `store: false`. Groq states that it doesn't retain inference data by default and doesn't train on customer data ([Groq: Your data](https://console.groq.com/docs/your-data)). If a capability points at the Gemini API, Echoes warns at startup to use a billed project only, because on the free tier Google may use prompts to improve its products ([Gemini logging policy](https://ai.google.dev/gemini-api/docs/logs-policy)).
- **Limits.** Per-user daily limits on transcribed audio and generation requests, with usage shown in Settings.
- **Provider hiccups.** Groq sometimes turns down its own reply in strict JSON mode (HTTP 400 `json_validate_failed`), although its documentation says strict mode prevents that. It happened to 2 of the first 5 story drafts in testing. Echoes treats the turned-down reply like any reply that fails validation: it asks once for a corrected one, and if that is turned down too, the job is retried later. Nothing is saved until a reply passes Echoes' own checks.

**Live checks.** Both are opt-in and send only synthetic or fictional sample content.

- `npm run test:live` calls the API directly: one transcription, one story draft and one answer. With Groq on 3 December 2026: 6 timed segments for 38 seconds of audio in 12.5 s; a story draft in 3.2 s with no flagged words; an answer citing the recording in 1.3 s.
- `npm run test:live:browser` clicks through the app in Chromium. A fake microphone plays the synthetic recording into the recorder. The run then transcribes and corrects the transcript, drafts and approves the story, asks Echo Search and Conversations, and drafts storybook paragraphs, with an axe check on each screen. The run on 4 December 2026 passed every step: transcription in 3 s, story draft in 6.5 s, answers in under 3 s, five storybook paragraphs in 15 s.

Whisper heard "Thatha" as "Thitha" in every run. That is why transcripts can be corrected before a story is drafted.

## Privacy and security

- **Private by default.** There are no public pages or feeds. Sharing is per item and per person, and can be withdrawn.
- **Accounts.** Passwords are hashed with scrypt (N=2^15, r=8, p=3) and checked against a common-password list. Sessions use HttpOnly, SameSite=Lax cookies (Secure, with the `__Host-` prefix, in production). Only a SHA-256 hash of each session token is stored. Sessions end after 14 idle days or 30 days in total. Sign-in locks an email for 15 minutes after 5 failures, and registrations are limited per IP address. Recovery codes replace emailed password resets.
- **Isolation.** Every query filters by owner, and forced row-level security means a missed filter still returns nothing. Another user's IDs always get 404. A test runs every route as a second user.
- **Requests.** State changes must come from the app's own origin and carry JSON. Zod validation rejects unknown fields. Rate limits answer with `Retry-After`. Errors carry a request ID and no internal details.
- **Headers.** A strict Content Security Policy (`script-src 'self'`, `frame-ancestors 'none'`), `nosniff`, and referrer and permissions policies. Media is served with its stored type, private caching and a sandboxing CSP.
- **Uploads.** The file type is detected from the file's content and checked against an allowlist. Size limits apply while the file streams in. Originals are stored unchanged with their SHA-256. Photo renditions have EXIF and GPS data removed, and share recipients only receive those renditions, never the original photo.
- **Secrets.** `.env` is git-ignored. `npm run check:secrets` scans the repository, and the `secret-guard` Kiro hook is set to block any agent tool call that contains a credential.
- **Logs.** Logs contain IDs, codes, durations and sizes, never memory content. Cookies and keys are redacted.
- **Dependencies.** `npm audit --omit=dev` reported 0 vulnerabilities on 4 December 2026.

## Built with Kiro

- **Spec** (`.kiro/specs/echoes/`): 53 requirements with EARS acceptance criteria, a design with 15 correctness properties, and a phased task list with a verification step for each task.
- **Steering** (`.kiro/steering/`): product vision, architecture, coding standards, design system, privacy and security, and testing guidelines.
- **Hooks** (`.kiro/hooks/`): a secret guard on every tool call, typecheck and related tests on save, a check that API and database changes ship with tests, a commit gate, a status relay, and session context.
- **Custom agents** (`.kiro/agents/`): frontend, backend, AI and retrieval, security review, and QA, with write scopes that a test proves don't overlap.
- **MCP servers and powers**: none used.

What was used, how each hook was verified, and what didn't work is in [`docs/kiro-usage.md`](docs/kiro-usage.md). Task status and every deviation from the design are in [`tasks.md`](.kiro/specs/echoes/tasks.md) and [design.md §25](.kiro/specs/echoes/design.md).

## Testing

| Command | What it runs | Last result |
|---|---|---|
| `npm run verify` | ESLint; TypeScript for the server, client and end-to-end projects; 512 unit, property, integration and component tests in 36 files; the secret scan | Passed (4 Dec 2026) |
| `npm run build` | Typecheck and production build | Passed (4 Dec 2026) |
| `npm run test:e2e` | 22 Playwright journeys in Chromium against a production build, with an axe-core check (WCAG 2.2 AA rules; serious or critical violations fail) on every page the suite visits, and layout checks at 360 and 768 px (320 px for the landing page) | 22 passed (4 Dec 2026) |
| `npm run test:relevance` | A fictional 43-memory archive with 24 labeled questions, using the real embedding model | recall@5 0.972 against a target of 0.8; 3 unrelated questions returned nothing (4 Dec 2026) |
| `npm run test:live` | Opt-in only: one transcription, one story draft and one answer from your configured provider | All three worked with Groq (3 Dec 2026) |
| `npm run test:live:browser` | Opt-in only: the AI journey in Chromium with a fake microphone, against your configured provider; screenshots go to `.cache/live` | Passed with Groq (4 Dec 2026) |
| `npm run screenshots` | Regenerates `docs/screenshots/` | 13 images (3 Dec 2026) |

Before the first end-to-end run, install the browser with `npx playwright install chromium`.

Integration tests run against an in-memory PGlite database, with real media fixtures and fake AI providers. No default test calls a real provider. Property-based tests (fast-check) cover date normalization, timeline grouping, vault filters, upload validation, evidence checks, the novelty check, citation validation, retrieval isolation, rank fusion, row-level security, follow-up questions and storybook quotes.

## Deployment

Echoes isn't deployed yet: choosing a host is the owner's decision. It runs as one Node process:

```bash
npm ci
npm run build          # typecheck, then build the app into dist/client
NODE_ENV=production APP_ORIGIN=https://memories.example.org npm start
```

The host needs:

- Node 24.15 or later and at least 1 GB of RAM (the local embedding model uses about 400 MB).
- PostgreSQL 16 or later with `vector` and `pg_trgm`, through `DATABASE_URL`. Alternatively, PGlite on a persistent volume (`PGLITE_DATA_DIR`), which supports a single instance only.
- A persistent volume for `STORAGE_DIR`.
- HTTPS in front of the app. Set `TRUST_PROXY=true` only behind a proxy you control.

Migrations run at startup (`MIGRATE_ON_START=true`) or with `npm run db:migrate`. The health check is `GET /api/health`.

## Limitations

- **Not deployed.** There is no public URL yet.
- **S3 storage isn't implemented.** `STORAGE_DRIVER=s3` stops the server at startup with an explanation. Use a persistent volume.
- **Managed PostgreSQL is untested.** The `DATABASE_URL` path uses the same SQL and migrations, but every test and run so far used PGlite.
- **Performance targets aren't benchmarked.** The spec sets targets for 1,000 memories (API p95 under 300 ms, search p95 under 1.5 s, a smooth timeline), a 50-entry PDF with 100 photos in under 60 s, and bounded memory for a 200 MB export. None has been measured yet.
- **Browser coverage.** The browser tests run in desktop Chromium, with phone and tablet widths checked by resizing. They haven't run on real phones, Firefox or Safari. Recording with a (fake) microphone and the AI screens are covered only by the opt-in `npm run test:live:browser`, because that run calls a real AI service; the default suite runs with AI turned off.
- **Accessibility.** Automated axe checks and component tests pass, but there has been no manual screen-reader or keyboard audit, so this README makes no claim of full WCAG 2.2 AA conformance.
- **English interface only.** Transcription and embeddings are multilingual.
- **File limits.** HEIC photos are rejected, with advice to export them as JPEG. Audio files are limited to 25 MB, the transcription providers' limit. Videos up to 100 MB are accepted, but only those up to 25 MB can be transcribed; type the transcript for longer ones.
- **Stretch goals not built:** reading handwritten letters with AI, rewriting follow-up questions with an LLM, and on-device transcription.

## License and credits

MIT, see [LICENSE](LICENSE). Every sample photo, recording, video and document was made for the demo; the sources are in [`scripts/demo-assets/SOURCES.md`](scripts/demo-assets/SOURCES.md). Fonts: Fraunces, Atkinson Hyperlegible Next and IBM Plex Mono, under the SIL Open Font License, through Fontsource.
