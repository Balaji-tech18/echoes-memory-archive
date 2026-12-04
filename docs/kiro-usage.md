# How Kiro is used to build Echoes

This file records which Kiro features the project uses and how each one was verified. It lists only what was actually used (Req 51.5). Features still to be set up are marked as pending.

## Specs

`.kiro/specs/echoes/` holds `requirements.md` (53 requirements with EARS acceptance criteria), `design.md` (architecture, data model, API contracts, security, 15 correctness properties) and `tasks.md` (phased tasks that cite requirement IDs).

- The Kiro agent wrote the spec in chat after inspecting the workspace and running feasibility spikes (`docs/feasibility-assessment.md`). It follows Kiro's spec folder layout, so the IDE's Specs panel can show it.
- A task is checked only after its verification step passes. Deviations are logged in design.md §25.

## Steering

`.kiro/steering/` holds six documents:

| File | Inclusion | Evidence it loads |
|---|---|---|
| `product-vision.md`, `architecture.md`, `privacy-and-security.md` | `always` | Kiro injected all three as included rules on every turn after they were created |
| `coding-standards.md` | `fileMatch` on `src/**`, `scripts/**`, `tests/**`, configs, `drizzle/**` | Injected when the agent first wrote files under `src/` and `tests/` |
| `testing-guidelines.md` | `fileMatch` on test files, routes, services and the DB layer | Injected when the agent first wrote test files |
| `design-system.md` | `fileMatch` on client files | Injected when the agent first wrote `src/client/` files |

## Agent hooks

All hooks are v1 JSON files in `.kiro/hooks/`, created with Kiro's hook tool. Each command hook runs a TypeScript script in `scripts/hooks/` with unit tests in `scripts/hooks/*.test.ts`.

| Hook | Trigger | Verification performed (30 Nov 2026) | Observed result | Output reaches the agent? |
|---|---|---|---|---|
| `secret-guard` | PreToolUse on every tool (since the security review; previously file-write tools only) | The agent tried an `fs_write` and then a `str_replace` whose new text contained a synthetic Groq-style key | Both were blocked (exit 2). The target file stayed unchanged. The message named the rule and a redacted preview, never the key | Yes, as a hook instruction attached to the blocked tool call |
| `typecheck-on-save` | PostFileSave on `.ts`/`.tsx` | The agent saved `scripts/zz-hook-verify.ts` with a deliberate type error | `.cache/hooks/typecheck-server.last-run.json` recorded `ok: false` with `TS2322` at line 2 | No. Kiro doesn't forward PostFileSave output, so results are recorded and relayed (below) |
| `related-tests-on-save` | PostFileSave under `src/server`, `src/shared`, `scripts`, `tests/integration` | The agent saved hook scripts that have tests | The record showed the related Vitest files running and passing | No (recorded and relayed) |
| `require-tests` | PostFileSave on routes, services, search, AI, jobs, DB schema and migrations | The agent saved `src/server/services/zz-hook-verify.ts`, which has no tests | Recorded `ok: false`, listing the expected test file paths | No (recorded and relayed) |
| `commit-gate` | PreToolUse on shell commands | The agent ran `git commit --dry-run` while a type error was recorded | Blocked (exit 2); the message listed the failing check and the error | Yes, as a hook instruction |
| `check-status` | UserPromptSubmit | (1) Every user message since the hook was created arrives with an empty output block, which shows the command runs on each prompt. (2) The script was run with two recorded failures, then again after the faulty files were removed | (2) First run listed both failures; second run re-checked them, printed nothing and marked the records `ok: true` | Yes, appended to the user's message |
| `session-context` | SessionStart | **Not verified.** It fires only when a new Kiro session starts. Each run writes `.cache/hooks/session-context.last-run.json`, and that file has never appeared | The script's output was checked by running it manually | Not verified |

**Status in this copy of the workspace.** The project later moved from `d:\kiroween_26` to a folder unpacked from a ZIP download, without its git history or its git-ignored `.cache/`.

- **1–3 Dec:** no hook wrote a record to `.cache/hooks/`, although the agent saved many `.ts` and `.tsx` files.
- **4 Dec:** the hooks fired for the agent's saves.
  - `typecheck-on-save` recorded runs for the client, server and e2e projects. The e2e mapping was new that day.
  - `related-tests-on-save` and `require-tests` recorded runs, and `secret-guard` recorded its events.
  - `require-tests` flagged four changed modules whose test files didn't exist: the job queue, the job handlers, retrieval and conversations. `check-status` relayed that to the agent with the next prompt, and the agent added `queue.test.ts`, `handlers.test.ts`, `retrieval.test.ts` and `conversations.test.ts`.

`session-context` still has no record. To check it, start a new Kiro session and look for `.cache/hooks/session-context.last-run.json`.

Findings from verification:

1. **PostFileSave command output isn't shown to the agent.** To make save-time failures count, the save hooks write their results to `.cache/hooks/*.last-run.json`. The `commit-gate` and `check-status` hooks re-run any recorded failure and report the ones that still fail. Stale failures (for example, from a deleted file) clear themselves.
2. **Kiro starts hook commands in `d:\kiroween_26`, with a lowercase drive letter.** Vitest fails to load its config from such a path ("Cannot read properties of undefined (reading 'config')"). Every hook script now switches to the canonical path first (`useCanonicalCwd`).
3. **Hooks run for each agent file write, sometimes several at once.** The typecheck and related-test hooks queue saved files and drain the queue under a lock, so a burst of saves costs at most two runs.
4. **The planned agent-prompt hook `api-db-test-check` became the command hook `require-tests`.** Checking that test files exist is deterministic, so it needs no model call and costs no credits.
5. **The PostFileSave event arrives on stdin as `{ session_id, hook_event_name, cwd, file_path }`** (recorded in `.cache/hooks/*.last-event.json`, values omitted). The hooks read the path from there instead of interpolating `{{filePath}}` into the command, which the security review showed could be exploited with a crafted file name.

## Sub-agents

- `introspect` (built in) read the kiro.dev documentation for the current spec, steering, hook, custom-agent, MCP, powers and skills formats before any `.kiro` file was written.
- Custom agents in `.kiro/agents/`: `echoes-frontend`, `echoes-backend`, `echoes-ai`, `echoes-qa` and `echoes-security-reviewer`.
  - Each is Markdown with YAML front matter. It loads the steering files as `file://` resources and has `permissions` rules that give it a write scope no other agent shares. Sub-agents can't commit, push, install packages, write through shell redirection or cmdlets, or read `.env`.
  - `scripts/agents.test.ts` (31 tests) parses the files and evaluates the rules the way Kiro documents them (deny overrides allow; shell `*` matches any characters). The tests prove that every repository area has at most one writer and that destructive commands are denied.
  - **Verified delegation (30 Nov 2026):** the main agent delegated a security review of the dev tooling to `echoes-security-reviewer`. It wrote only `docs/reviews/security-2026-11-30-dev-tooling.md` (confirmed with `git status`) and reported 2 high, 4 medium and 3 low findings. All were fixed in commit `88326f8`; the resolution table is at the end of the report.

## MCP servers and powers

No MCP server and no Kiro power was used to build Echoes.

| Candidate | Status | Reason |
|---|---|---|
| Playwright MCP | Evaluated, not used | The agent drove the real app through `@playwright/test` from the shell instead: the end-to-end suite, the axe checks and the screenshots are ordinary test files that anyone can re-run, which an MCP session wouldn't leave behind |
| GitHub MCP | Not used | The repository hasn't been published from this workspace yet; the plan is the git CLI with the owner's existing sign-in |
| Any other MCP server | Not configured | No task needed one |
| Kiro powers | None installed | Hosting and database powers depend on a host, and none has been chosen (task 6.3) |

## Testing work done by the agent

- **End-to-end suite** (`tests/e2e/`): the agent wrote 22 Playwright journeys with axe-core checks, ran them against a production build, and fixed what they found. That included a server crash: a download cancelled mid-stream raised an error nothing handled, and Node exited. `tests/integration/streams.test.ts` now reproduces each case.
- **Relevance suite** (`tests/relevance/`): a fictional 43-memory archive with 24 labeled questions, run with the real embedding model. Recall@5 rose from 0.931 to 0.972 after its misses showed that filler words such as "happened" were being searched as content. Each run writes `.cache/relevance-report.json` with the model, the relevance threshold (0.82) and every query's top five.
- **Screenshots** (`npm run screenshots`): generated from the running app into `docs/screenshots/`.
- **Live provider checks**, never part of the default tests: `npm run test:live` calls the API with one synthetic recording, and `npm run test:live:browser` (`tests/live/ai-journey.spec.ts`) clicks through the AI journey in Chromium with a fake microphone. Both ran with the owner's Groq key, at the owner's request. The browser run found four problems the AI-off suite couldn't, each now fixed and covered by a default test:
  - Groq's strict JSON mode turned down its own story-draft reply (HTTP 400 `json_validate_failed`), and Echoes failed the draft for good. That reply now goes through the normal repair step.
  - A job that had used up its retries still said "Echoes will try again".
  - The timestamp of the transcript segment being played had 4.47:1 contrast, below the 4.5:1 that axe requires.
  - Declining to speak as a person offered photo captions as "their own recorded words". It now quotes passages from the owner's memories that name the person.

## Other agent tools used

- Web search and fetch to check current provider documentation: OpenAI transcription deprecations, Groq models and data retention, Gemini free-tier data terms.
- Shell spikes to prove PGlite RLS, pgvector, full-text and trigram search, and local embeddings before committing to the architecture.
