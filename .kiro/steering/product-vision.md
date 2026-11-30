---
inclusion: always
---

# Product vision: Echoes — A Living Memory Archive

**Tagline:** Technology changes. Memories shouldn't disappear with it.
**Context:** Kiroween 2026 hackathon, Resurrection category. The full spec lives in `.kiro/specs/echoes/` (requirements, design, tasks).

## What Echoes is

A private archive where people preserve voice recordings, photographs, letters, videos, documents and written memories. Echoes:
- turns spoken memories into readable stories that still sound like the speaker;
- links memories to people, places and life chapters on a timeline;
- answers questions using only the user's own saved memories, with sources.

It brings back the personal memory technologies people used to rely on (cassette voice diaries, answering-machine tapes, photo albums, handwritten letters) and makes their contents searchable, connected and shareable.

## Who it's for

- Individuals and families preserving their history.
- Parents recording stories and life lessons.
- People holding old photos, letters and tapes.
- Future generations exploring their family's past.

Design every screen so that a non-technical older adult can use it without help.

## Product rules (non-negotiable)

1. **Never fabricate.**
   - No invented memories, dates, names, quotes or conversations.
   - Generated text must cite source memories, and the server validates the citations and evidence.
   - If the archive doesn't contain the answer, say: "Your archive doesn't contain enough information to answer this."
2. **Never impersonate.** Echoes is a guide to an archive, not a simulation of a person. It refuses role-play as real people, living or deceased, and refers to people in the third person.
3. **Always show provenance.** Every text is labeled with where it came from: written by you, machine transcript, edited transcript, typed transcript, AI draft, AI-assisted (approved by you), or sample content. Original recordings, original writing and generated text look distinct.
4. **Originals are sacred.** Never modify or delete an original file during processing. Keep every transcript and story version.
5. **Honest status.**
   - Show "ready" or "done" only after the server confirms it.
   - Failed processing says so and offers a retry or a manual path.
   - Never present simulated output as real AI processing.
6. **Private by default.** Nothing is public. Sharing is explicit, revocable and limited to invited recipients.
7. **Graceful without AI.** Every AI feature has a manual or non-AI path, labeled for what it is: typed transcripts, self-written stories, name and year matching, extractive answers.
8. **Dates mean what the user said.** Never take a memory date from an upload timestamp. Keep the user's precision ("around 1994" stays a year).

## Experience principles

- **Tone:** warm, plain, respectful. Write "Your recording is saved", not "Upload succeeded (200)". Avoid jargon and hype.
- **Look:** a modern digital museum meets a private journal: ivory and parchment surfaces, midnight immersive sections, amber and antique-gold accents. It should not look like a SaaS dashboard or a Halloween novelty.
- **Resurrection theme:** told quietly through visual storytelling, such as memories that warm from sepia to color, cassette-label voice cards, photo-corner mounts, and a golden thread through the timeline.
- **Ease:** few steps, large type and targets, clear next actions, forgiving undo (a 30-day trash).

## Scope priorities

- **P0:** the final acceptance criteria in `requirements.md` (register and sign in; write, upload and record; transcribe; story; timeline; people; search; grounded conversations; storybook; export; privacy; responsive; tests; build; docs).
- **P1:** recovery codes, life chapters, follow-up questions, person and place pages, storybook narrative, sharing, performance.
- **P2:** stretch goals only after P0 and P1 are verified.

Don't add features outside the spec without asking. Record any deviation in design.md §25.
