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
| `session-context` | SessionStart | **Pending.** It fires only when a new Kiro session starts, and none has started since the hook was created. Each run writes `.cache/hooks/session-context.last-run.json` | The script's output was checked by running it manually | Pending verification |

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

| Candidate | Status | Reason |
|---|---|---|
| Any MCP server | Not configured | No task has needed one yet |
| GitHub MCP | Not used | Publishing uses the git CLI with the user's existing Git Credential Manager sign-in |
| Playwright MCP | To be evaluated in Phase 5 | Could help with UI checks; the test suite uses Playwright directly either way |
| Kiro powers | None installed | Hosting and database powers will be evaluated when a host is chosen (Phase 6) |

## Other agent tools used

- Web search and fetch to check current provider documentation: OpenAI transcription deprecations, Groq models and data retention, Gemini free-tier data terms.
- Shell spikes to prove PGlite RLS, pgvector, full-text and trigram search, and local embeddings before committing to the architecture.
