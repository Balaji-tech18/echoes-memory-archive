# Echoes — Technical Feasibility Assessment

Date: 30 November 2026. Scope: environment inspection and spikes run before any application code was written.

## 1. Environment found

| Item | Finding | Impact |
|---|---|---|
| Workspace | `d:\kiroween_26` was empty: no git repo, no code, no `.kiro` config | Greenfield project |
| OS | Windows 11 (NT 10.0.26200), PowerShell, 12 cores, 7.7 GB RAM, 183 GB free | Fine for development |
| Node.js | **v22.9.0** | **Blocker.** Vite 8, Vitest 5, jsdom 31 and ESLint 10 need Node ≥ 22.12 (jsdom ≥ 22.22). Upgrade to Node 24 LTS (v24.22.3) or 26 LTS |
| npm / git / Python | npm 11.12.1, git 2.47 (identity configured), Python 3.12.6 | OK |
| winget | Available | Easiest way to upgrade Node |
| Docker, PostgreSQL, Supabase CLI | Not installed | No local Supabase stack (it needs Docker); no local Postgres server |
| gh, vercel, netlify CLIs | Not installed | Creating the GitHub repo and deploying need the user |
| Network | Slow: 46 npm packages took 8 min; a 129 MB model took ~6 min | Budget time for installs, model and browser downloads |
| Kiro user config | No user `mcp.json`, no powers installed | Nothing to inherit or conflict with |

## 2. Spike results (run in `.spike/`, then removed)

### PGlite (embedded PostgreSQL) with pgvector, full-text search, trigram, and row-level security
PGlite 0.6.1 reports **PostgreSQL 19.0**. pgvector now ships as the separate package `@electric-sql/pglite-pgvector` (the old `@electric-sql/pglite/vector` import path is gone).

All 10 checks passed:
- RLS through a non-login role (`SET LOCAL ROLE echoes_app`) plus a per-transaction `app.user_id` setting: user A saw only A's 2 rows; user B saw only B's 1 row; a missing user context saw 0 rows.
- An insert that forged another owner was rejected by the policy; cross-user UPDATE and DELETE affected 0 rows.
- The role reset to `postgres` after each transaction.
- pgvector cosine ordering, `websearch_to_tsquery` full-text search, and `pg_trgm` fuzzy matching (`'Childhod Madras'` matched at similarity 0.71) all worked.

Conclusion: local development and the full integration test suite can run against real PostgreSQL semantics, including RLS, with no Docker and no cloud account.

### Local embeddings with transformers.js (no API key)
Model `Xenova/multilingual-e5-small`, 8-bit quantized, 384 dimensions, running in onnxruntime-node on Windows.

| Measurement | Result |
|---|---|
| First load, including the 129 MB download | 387 s |
| Embed 5 texts (model warm) | 45 ms |
| Embed 32 passages | 107 ms |
| Process memory (RSS) | 406 MB |

Ranking for the English query "memories from my childhood in Chennai":

| Score | Passage |
|---|---|
| 0.912 | A Tamil sentence about flying kites with grandfather in Chennai |
| 0.852 | English childhood memory near Marina Beach, Madras |
| 0.794 | First job interview in Bangalore |
| 0.730 | A rice recipe (irrelevant) |

Conclusions:
- Cross-lingual semantic search (English ↔ Tamil) works locally, so Echo Search works even when no AI provider is configured.
- e5 cosine scores fall in a narrow band (an irrelevant passage still scored 0.73), so a raw-similarity cut-off can't decide relevance. "Not enough information" has to come from hybrid signals plus a threshold calibrated on a labeled fixture set.
- About 400 MB of RAM rules out 512 MB free hosting tiers when embeddings run locally. Use a host with ≥ 1 GB RAM or configure cloud embeddings.

## 3. AI provider facts (checked 30 Nov 2026)

| Provider | Relevant facts | Source |
|---|---|---|
| OpenAI | `gpt-transcribe` is the recommended file-transcription model. `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe` and `gpt-4o-transcribe-diarize` are deprecated and shut down on 26 Feb 2027. 25 MB file limit; flac, mp3, mp4, mpeg, mpga, m4a, ogg, wav, webm. `gpt-6-luna` costs $0.10 / $0.50 per 1M tokens and supports Chat Completions with structured outputs. API data isn't used for training unless the customer opts in. Abuse-monitoring logs are kept up to 30 days for chat completions and embeddings; the transcription endpoint has none. | [Speech to text](https://developers.openai.com/api/docs/guides/speech-to-text), [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna.md), [Your data](https://developers.openai.com/api/docs/guides/your-data.md) |
| Groq | OpenAI-compatible API at `https://api.groq.com/openai/v1`. `whisper-large-v3-turbo` costs $0.04 per audio hour, has a 25 MB file limit on the free tier, and returns segment/word timestamps (`verbose_json`). Text models include `openai/gpt-oss-120b`. Groq doesn't retain inference data by default (reliability/abuse logs up to 30 days, which any customer can turn off with Zero Data Retention) and doesn't train on customer data. A third-party summary lists free-tier Whisper limits of 2,000 requests and 28,800 audio seconds per day. | [Speech to text](https://console.groq.com/docs/speech-to-text), [Models](https://console.groq.com/docs/models), [Your data](https://console.groq.com/docs/your-data), [quota summary](https://dev.to/unicodefawn/free-speech-to-text-and-text-to-speech-api-quotas-oct-2026-with-the-catches-17hg) |
| Google Gemini | OpenAI-compatible endpoint supporting chat, structured output, audio input and images. **On the free tier ("Unpaid Services"), prompts and responses may be used to improve Google products and read by human reviewers.** | [OpenAI compatibility](https://aistudio.google.com/docs/openai), [logging policy](https://ai.google.dev/gemini-api/docs/logs-policy) |

Conclusion: the free Gemini tier is not acceptable for private family memories, because the brief forbids using memories to train external models without explicit informed consent. A billed Gemini project would be acceptable.

## 4. Package compatibility findings

- **TypeScript.** 7.0.2 (the native compiler) is `latest`, but `typescript-eslint` 8.74 supports TypeScript only below 6.1. Use **TypeScript 6.0.3**.
- **ESLint.** `eslint-plugin-jsx-a11y` supports ESLint only up to 9. Use **ESLint 9.39** so accessibility linting stays.
- **Vite.** `@vitejs/plugin-react` 6.3 requires Vite 8; `@tailwindcss/vite` 4.3.5 supports Vite 8.
- **Vitest.** `@fast-check/vitest` 0.6 supports Vitest 4.1 and 5.
- **React 19.** React Aria Components 1.22, @react-pdf/renderer 4.9, TanStack Query 5 and Testing Library 16 all support it.
- **Drizzle.** Drizzle ORM 0.45.4 supports PGlite ≥ 0.2 and postgres.js ≥ 3.
- **React Router.** 8.x needs Node ≥ 22.22; 7.18.7 is the mature alternative.
- **Fonts.** Fraunces (variable), Atkinson Hyperlegible Next and IBM Plex Mono are available as self-hosted Fontsource packages, so no third-party font CDN is needed.

## 5. Feasibility verdict

| Capability | Feasible? | How |
|---|---|---|
| Auth, vault, uploads, timeline, people, storybooks, export, deletion | Yes | Node server + PostgreSQL. PGlite locally, managed Postgres in production |
| Row-level security for user data | Yes (verified) | Restricted role + per-transaction user context, plus explicit owner filters in code |
| Semantic search with no API key | Yes (verified) | Local multilingual-e5-small embeddings + pgvector + full-text + trigram |
| Real transcription | Needs a key | Groq (free tier, no retention by default) or OpenAI `gpt-transcribe` |
| Story drafting, grounded summaries | Needs a key | Any OpenAI-compatible chat model with JSON output (Groq `openai/gpt-oss-120b`, OpenAI `gpt-6-luna`) |
| Without keys | Yes | Typed transcripts, self-written stories, name/year matching labeled "not AI", extractive answers quoting real memories |
| PDF export | Yes | @react-pdf/renderer on the server |
| Supabase-native stack | Possible but not recommended now | Needs a cloud project before any local work or test can run (no Docker for a local stack) |

## 6. Decisions needed from the project owner

1. **Upgrade Node.js** to 24 LTS (`winget install OpenJS.NodeJS.LTS` installs the current LTS, 26.x, which also works) or install v24.22.3 from nodejs.org. Restart Kiro afterwards.
2. **Approve the stack**: self-contained Node + PostgreSQL (PGlite locally) rather than Supabase.
3. **AI keys** (optional; the app works without them in a clearly labeled reduced mode): a Groq API key (recommended, free) and/or an OpenAI API key.
4. **Later (Phase 6)**: hosting account (≥ 1 GB RAM), production Postgres with pgvector, S3-compatible storage or a persistent volume, and a public GitHub repository.
