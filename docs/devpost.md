# Echoes: A Living Memory Archive

**Tagline:** Technology changes. Memories shouldn't disappear with it.

**Category:** Resurrection, Kiroween 2026

**Code:** <https://github.com/Balaji-tech18/echoes-memory-archive> (MIT License)

## Inspiration

Every family has a drawer of fading formats: cassette voice diaries, a micro-cassette holding the last message from someone they loved, photo albums, letters in a shoebox. The machines that play them are disappearing, and nothing on them can be searched. Echoes brings those formats back, without pretending to bring back the people in them.

## What it does

Echoes is a private archive for family memories.

- **Preserve.** Record in the browser, or upload recordings, photos, videos, letters and documents, or write a memory. Dates can be as vague as memory is: "around 1965", "the 1970s", "not sure".
- **Voice to Story.** After the owner opts in, a recording is transcribed and drafted into a readable story in the speaker's own words. Words the draft added that the speaker never said are highlighted. Every extracted person, place, date or lesson must quote the transcript exactly. Nothing becomes a story until the owner approves it.
- **Connect.** People with nicknames ("Thatha", "Amma"), places, tags and life chapters, shown on a timeline with a golden thread for each person.
- **Echo Search.** Ask "When did I visit Chennai for the first time?". Echoes shows how it understood the question, why each memory matched, and a short answer in which every sentence cites a saved memory. If the archive doesn't hold the answer, it says so.
- **Conversations.** Question threads over the archive. Echoes refuses to speak as a real person, living or deceased, and quotes what the owner saved about them instead.
- **Storybooks.** Gather memories into a book, edit every word, preview it and download a PDF.
- **Share and own.** Invite one person at a time with a single-use, expiring invite. Export everything as a ZIP, or delete the account and leave nothing behind.

Every text is labeled with where it came from: written by you, machine transcript, edited or typed transcript, AI draft, AI-assisted (approved by you), or sample content. Every AI feature has a manual path, so Echoes stays useful with no AI keys at all.

## How it was built

- **One Node.js service.** A Hono API, a Postgres-backed job worker and a React 19 app (React Router 7, TanStack Query, React Aria Components, Tailwind CSS 4).
- **No accounts needed to run it.** PGlite (embedded PostgreSQL with pgvector and pg_trgm), local file storage, and local multilingual embeddings (`multilingual-e5-small` through Transformers.js).
- **Data isolation.** Forced row-level security on every user-owned table. Each request runs as a restricted database role scoped to one user, and a test runs every route as a second user.
- **AI through one adapter** for any OpenAI-compatible API. Groq is the default: Whisper large v3 turbo for transcription, gpt-oss-120b with strict JSON-schema output for drafts and answers.
- **Search.** Full-text, trigram, vector and metadata candidate lists, fused with reciprocal rank fusion and a relevance threshold calibrated on a labeled fixture archive.
- **Kiro, spec first.** The spec has 53 requirements with EARS acceptance criteria, a design with 15 correctness properties, and phased tasks that are checked only when their verification passes. Six steering documents carry the product rules (never fabricate, never impersonate, always show provenance). Seven hooks guard secrets and run checks, and five custom agents have write scopes that a test proves don't overlap.

## Challenges

- **Keeping AI honest.** Prompts alone don't stop invented details, so the server checks them. It drops uncited sentences and citations to memories that weren't supplied, unquotes anything that isn't verbatim, and flags names, numbers and dates that the speaker never said.
- **Approximate dates.** "Around 1965" must stay a year. Every date is stored as a precision with a start and an end, so the timeline, filters and "first time" questions never invent precision.
- **One database connection.** PGlite has a single connection, so background jobs open their own short transactions instead of holding one open.
- **PDFs under Node's type stripping.** The planned React-based PDF renderer needs TSX, which Node's type stripping can't run, and variable fonts crashed the font parser. Storybooks are built with pdfkit and static open-license fonts instead.
- **A crash found by the browser tests.** Cancelling a download mid-stream raised an error that nothing handled, and Node exited. Streams now treat a cancelled download as normal, and a regression test covers media, PDF and export downloads.
- **A provider that breaks its own guarantee.** Groq's strict JSON mode is documented to always match the schema, yet it turned down its own story-draft reply in 2 of our first 5 tries. Echoes now treats that like any invalid reply: one repair request, then a later retry, and nothing saved until the reply passes Echoes' own checks.
- **Hook output.** Kiro doesn't show save-time hook output to the agent, so save hooks record their results, and two hooks whose output does arrive report what is still failing.

## Accomplishments

- 493 unit, property, integration and component tests, and 22 browser journeys with no serious or critical axe violations.
- Search recall@5 of 0.972 on a 43-memory fixture archive with 24 labeled questions; unrelated questions return nothing.
- An opt-in browser run with Groq records through a fake microphone, then transcribes, drafts and approves a story, answers questions with citations, and drafts storybook paragraphs. Every screen passes the same axe checks.
- Works fully without AI keys, and says plainly which features are off.

## What we learned

- Grounding has to be enforced in code. The prompt asks for citations, but only the server's checks guarantee that every citation points to a memory that was actually supplied.
- In a family archive, names, nicknames and years matter as much as meaning, so keyword, trigram and metadata matches sit beside vector search.
- A spec with a verification step for each task makes "done" checkable, and keeps unfinished work visible.

## What's next

- Deploy to a host with Postgres and pgvector, and add S3-compatible storage.
- Benchmark the performance targets at 1,000 memories.
- Read handwritten letters with a vision model, using the same review flow as transcripts.
- On-device transcription for families who want no cloud AI at all.

## Built with

TypeScript, Node.js, React, React Router, TanStack Query, React Aria Components, Tailwind CSS, Vite, Hono, Drizzle ORM, PostgreSQL, PGlite, pgvector, pg_trgm, Zod, sharp, pdfkit, fflate, Transformers.js, Groq, Whisper, gpt-oss-120b, Vitest, fast-check, Playwright, axe-core, Kiro.
