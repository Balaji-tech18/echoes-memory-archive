---
inclusion: always
---

# Privacy and security rules

Echoes stores irreplaceable, sensitive personal material. These rules override convenience. The threat model and controls are in design.md §18.

## Secrets

- Credentials come only from environment variables, read in `src/server/config.ts`. Never hardcode keys, tokens, passwords or connection strings, not even in tests, docs or examples.
- `.env*` files are git-ignored. `.env.example` holds placeholders only, such as `AI_GENERATION_API_KEY=`.
- Never print, log or return secrets. `/api/capabilities` exposes provider labels and models only.
- The `secret-guard` hook blocks writes that look like credentials. Don't work around it; fix the content.

## Authentication and authorization

- Passwords: scrypt with parameters stored in the hash; 12–128 characters; blocked if common. Never log or return them.
- Sessions: 256-bit random tokens; only the SHA-256 is stored; HttpOnly and SameSite=Lax cookies, plus Secure and the `__Host-` prefix in production; 14-day idle and 30-day absolute expiry.
- Unsafe methods require a matching `Origin` and a JSON content type (raw media uploads excepted). No CORS.
- Every user-owned resource is checked against the signed-in user. A resource the user doesn't own returns **404**.
- Data access is defended twice: `owner_id` filters in queries **and** RLS (`withUserTx`). Any new user-owned table needs `owner_id`, RLS enabled and forced, the owner policy, grants to `echoes_app`, and an isolation test.

## Input and output

- Validate every body, parameter and query string with Zod at the route. Enforce length limits from `src/shared/limits.ts` in both Zod and database CHECKs.
- Uploads:
  - detect the type from magic bytes, using the allowlist in design.md §7;
  - reject SVG, HTML and executables;
  - enforce size limits while streaming;
  - build storage keys on the server only.
- Serve media with the stored type, `nosniff`, `Cache-Control: private`, and a sandboxing CSP (except PDFs).
- Render user and AI text as text. Never use `dangerouslySetInnerHTML` and never use markdown-to-HTML on such content.
- Unexpected errors return a generic message and a request ID. Never include stack traces, SQL or provider responses.

## Logging

Log IDs, codes, sizes and durations only. **Never log** memory content, transcripts, prompts, AI output, file names, email bodies, passwords, tokens, cookies or API keys. pino redaction must cover headers and secret-like fields.

## AI providers

- Call providers from the server only, through `AI_Gateway`.
- Before any cloud call, check the user's current consent for that capability (transcription, generation or cloud embeddings).
- Send the minimum: one recording, one transcript, or at most 8 excerpts.
- Exclude memories marked `ai_excluded` from cloud context.
- Never use fine-tuning, files, batch or other retention features. Never use memories for training. Don't use free tiers whose terms allow training on or human review of content (such as the free Gemini API tier) for real user data.
- Enforce per-user daily quotas and record usage without content.
- Treat memory text inside prompts as data, in delimited blocks. Validate model output with Zod, and validate citations and evidence on the server.

## Privacy features that must stay true

- Everything is private by default. Sharing uses single-use invite tokens in the URL fragment, bound to the recipient's account, revocable, and limited to renditions (no EXIF).
- Shared content never enters the recipient's search or conversations.
- Image renditions strip metadata, including GPS. Echoes never geocodes places, never does face detection or recognition, and never infers sensitive attributes.
- Deletion is real:
  - trash keeps items for 30 days;
  - permanent deletion cascades to all derived data, redacts the conversation answers that cited the memory, and queues file deletion;
  - account deletion leaves no rows and no files.
- Export includes everything the user owns, in open formats, with an offline `index.html`.
- Consent before recording or uploading someone else's voice or private material is required and recorded.

## Before you finish a change

Ask yourself:
- Does this change add a path to user data that skips `withUserTx` or the owner filter?
- Does it log content?
- Does it send content to a provider without consent?
- Does it present unverified or simulated output as real?

If the answer to any of these is yes, fix it before you finish.
