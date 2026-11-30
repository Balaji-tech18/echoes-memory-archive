---
inclusion: fileMatch
fileMatchPattern: ["src/**/*.ts", "src/**/*.tsx", "scripts/**/*", "tests/**/*", "*.config.ts", "drizzle/**/*"]
---

# Coding standards

## TypeScript

- Strict mode with `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax` and `erasableSyntaxOnly`.
- No `any`. Use `unknown` and narrow it. Parse every external input with Zod: request bodies, environment variables, provider responses, files, `localStorage`.
- Use only erasable syntax, because the server runs through Node's type stripping:
  - no `enum`; use `as const` objects plus union types;
  - no `namespace`;
  - no constructor parameter properties;
  - no decorators.
- Relative imports include the extension (`./memory-date.ts`). Cross-area imports use `#shared/*`, `#server/*` and `#client/*`. Type-only imports use `import type`.
- Prefer pure functions and plain data. Use classes only for stateful adapters, such as providers and storage.
- Return `Result`-style values for expected failures in pure code (`{ ok: true, value } | { ok: false, errors }`). Throw `AppError(code, details)` only across service and route boundaries.
- Name things after the domain, in the reader's words (`memoryDate`, `transcriptVersion`, `shareInvite`), not after abstractions (`dataItem`, `handler2`).
- Keep files focused. Split a module once it holds more than one responsibility or grows past about 300 lines.

## Server

- Routes are thin: validate with `@hono/zod-validator`, call a service, map the result. Business rules live in `src/server/services`, `search`, `ai` and `jobs`.
- Every service function that touches user data takes `userId` and runs inside `withUserTx(userId, …)`. Its queries also filter by `owner_id`.
- Use Drizzle's query builder or tagged `sql` templates. **Never concatenate strings into SQL.** Identifiers that come from code use `sql.identifier`.
- Limits come from `#shared/limits.ts`. Error codes and messages come from `#shared/errors.ts`. Don't scatter literals.
- Enqueue any job in the same transaction as the change that needs it.
- Stream large data (uploads, media, exports). Never buffer a whole media file.
- Wrap every provider call in `AI_Gateway.run`. Give every external call an `AbortSignal` with a timeout.
- Log with the request-scoped pino logger, using IDs and codes only (see `privacy-and-security.md`).

## Client

- Function components and hooks. Server state lives in TanStack Query and nowhere else. Keep local UI state local; don't add a global store.
- Each feature folder (`src/client/features/<area>`) owns its routes, components and hooks. Shared UI goes in `components/ui`; shared domain UI goes in `components/memory` and `components/audio`.
- Build interactive elements from React Aria Components through our `components/ui` wrappers. Don't make clickable `div`s. Every icon-only button needs an `aria-label`.
- Show success only from server responses. Handle the loading, empty, error and success states for every query.
- Never render user or AI text as HTML.
- Format dates only with `formatMemoryDate` and the `Intl` APIs. Use the user's locale and keep the stored precision.

## Shared code

`src/shared` is isomorphic and pure: no `fs`, no `process`, no `window`, no `document`. It holds the Zod schemas used by both client and server, plus the domain logic that tests rely on (memory dates, timeline grouping, text normalization, evidence and novelty checks).

## Style and tooling

- Prettier formats; ESLint (typescript-eslint, jsx-a11y, react-hooks) must pass with no warnings in CI. Don't silence rules inline without a comment that explains why.
- Comments explain *why*, not *what*. Mark known follow-ups with `TODO(task-x.y):` and the spec task number.
- Use `npm` scripts as the interface:
  - `dev`, `build`, `start`;
  - `lint`, `typecheck`, `test`, `test:e2e`, `test:relevance`, `test:live`;
  - `check:secrets`, `verify`, `db:generate`, `db:migrate`, `seed:demo`.

## Git

- Use small commits with conventional prefixes (`feat:`, `fix:`, `test:`, `docs:`, `chore:`, `refactor:`), and mention the spec task (`feat(vault): approximate date input (task 2.7)`).
- Never commit `.env` files, data directories, model caches or build output.
