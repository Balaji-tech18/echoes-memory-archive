---
inclusion: fileMatch
fileMatchPattern: ["**/*.test.ts", "**/*.test.tsx", "tests/**/*", "vitest.config.ts", "playwright.config.ts", "src/server/routes/**/*.ts", "src/server/services/**/*.ts", "src/server/db/**/*.ts"]
---

# Testing guidelines

The strategy is described in design.md §22. The correctness properties P1–P15 are in design.md §21.

## Definition of done for a task

1. The behavior matches the acceptance criteria the task references in `requirements.md`.
2. Tests covering those criteria exist and pass. Test names cite the requirement or property, for example `it('rejects SVG disguised as JPEG (Req 7.3)')` or `test.prop(...)('P7: evidence verification …')`.
3. `npm run verify` passes: lint, typecheck, unit, property, integration and component tests, and the secret scan.
4. The task is checked off in `tasks.md` only after steps 1–3 pass. If the design changed, design.md §25 records the deviation.

## Where tests live

| Kind | Location | Environment |
|---|---|---|
| Unit and property | Next to the source: `src/**/x.test.ts` | Vitest `node` project |
| Component | `src/client/**/X.test.tsx` | Vitest `jsdom` project with Testing Library |
| Integration | `tests/integration/<area>.test.ts` | Vitest `node` project, in-memory PGlite, `createApp()` |
| Relevance | `tests/relevance/` | Real local embedding model; run with `npm run test:relevance` |
| End-to-end | `tests/e2e/*.spec.ts` | Playwright with Chromium, desktop and Pixel 7, plus axe |
| Live providers | `tests/live/` | Run only by `npm run test:live` (API) or `npm run test:live:browser` (Playwright with a fake microphone) when keys are present |

## Rules

- **No real AI calls in default tests.** Use the fakes in `tests/support/fake-providers.ts`. They are deterministic and can return crafted outputs: hallucinated names, invalid JSON, uncited sentences, timeouts, 429 and 401.
- **Real database semantics.** Integration tests run the real migrations, RLS included, on PGlite. Don't mock the database in integration tests.
- **Isolation by default.** Every integration file creates at least two users. Any test that creates data for user A also asserts that user B gets 404 or an empty result for it.
- **Every new or changed route** needs tests for: success; validation failure (400 with `fieldErrors`); unauthenticated (401); another user's resource (404); and its specific error codes. Add the route to the authorization matrix test in `tests/integration/authz-matrix.test.ts`.
- **Every new or changed table** needs an RLS test in `tests/integration/rls.test.ts` and an entry in the deletion-residue test (`deletion.test.ts`).
- **Upload tests** use real tiny fixture files in `tests/fixtures/media/`, never mocked buffers that only pretend to be images. Disguised and malicious fixtures must be included.
- **Honesty tests.** Assert that the UI and API never report success before the job or server confirms it, and that fallback content is labeled with the right provenance.
- **Determinism.** Inject the clock (`today`, `now`), random sources and IDs. Never rely on wall-clock time, test order or network access.
- **Property tests** use `@fast-check/vitest` with `fc.configureGlobal({ numRuns: 200 })`, lowered to 50 for database-backed properties. When a property fails, the shrunk counterexample becomes a named regression unit test.
- **Accessibility.** E2E specs run `new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa'])` on each page and fail on serious or critical violations. Component tests query by role and accessible name (`getByRole('button', { name: 'Record' })`), never by CSS class.
- **Fixtures never contain real personal data or real secrets.** Use obviously fake names and placeholder keys such as `test-key-not-real`.

## Running tests

| Command | What it runs |
|---|---|
| `npm test` | Unit, property, component and integration tests (watch mode is off in scripts) |
| `npx vitest related <file> --run` | Only the tests affected by a file; used by the `related-tests-on-save` hook |
| `npm run test:e2e` | Builds, starts the server on a temporary PGlite and storage directory, then runs Playwright |
| `npm run test:relevance` | Uses the cached model in `.cache/models` (first run downloads about 129 MB) |
