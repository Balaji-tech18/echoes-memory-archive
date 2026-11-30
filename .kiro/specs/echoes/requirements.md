# Requirements Document — Echoes: A Living Memory Archive

## Introduction

Echoes is a private, AI-assisted archive for personal and family memories. People record or upload voice diaries, photographs, letters, videos and documents. Echoes turns spoken memories into readable stories, connects memories to people, places and life chapters on a timeline, and lets the owner find memories by asking questions. Every answer is grounded in the owner's own saved memories.

Hackathon: Kiroween 2026, Resurrection category. Echoes brings back cassette voice diaries, answering-machine tapes, photo albums and handwritten letters, technologies whose contents are hard to search, organize or pass on today.

**Priorities.** **P0** is required for the final acceptance criteria. **P1** is expected in the submission. **P2** is a stretch goal. Each requirement states its priority.

**Measurement.** Numeric limits in these criteria are product decisions. They live as constants in `src/shared/limits.ts` and are verified by tests.

## Non-goals

- Echoes doesn't simulate, imitate or speak as any person, living or deceased.
- No face detection, face recognition, automatic identification of people, or inference of sensitive attributes.
- No public profiles or public feeds. Nothing is public by default or by any setting.
- No training or fine-tuning of models on user content.
- No email delivery in v1, which means no email verification and no emailed password reset. Recovery codes cover account recovery (Requirement 3).
- No native mobile apps. The responsive web app covers phones and tablets.

## Glossary

- **Echoes**: the whole system.
- **Web_App**: the React single-page application running in the browser.
- **API**: the server HTTP interface under `/api`.
- **Auth_Service**: registration, sign-in, sessions, recovery, password changes and account deletion.
- **Vault**: storage and management of memories and their metadata (Memory Vault).
- **Media_Service**: upload validation, file storage, renditions and authorized streaming.
- **Recorder**: the in-browser audio recording component.
- **Job_Worker**: the background processor for transcription, drafting, indexing, renditions, narrative generation and file deletion.
- **AI_Gateway**: the server-side abstraction over AI providers. It handles configuration, consent checks, data minimization and usage limits.
- **Transcription_Service**: speech-to-text through the AI_Gateway.
- **Story_Studio**: the Voice-to-Story workflow: transcript review, story drafting, detail extraction, faithfulness checks and approval.
- **Search_Service**: Echo Search retrieval, match explanations and grounded answers.
- **Conversation_Service**: persistent conversation threads over the archive.
- **Timeline**: the chronological view of memories and life chapters.
- **People_Service**: person and place profiles and their links to memories.
- **Storybook_Service**: storybook creation, narrative drafting and PDF export.
- **Sharing_Service**: share invites, recipient access and revocation.
- **Export_Service**: the full account data export.
- **Memory**: one preserved item of a given kind: written, voice, photo, video, letter, document or event.
- **Memory date**: when the remembered event happened. It has a precision (day, month, year, decade, range or unknown), an inclusive start and end date, an "approximate" flag and an optional note. It is never the upload time.
- **Life chapter**: a user-defined period of life, such as "School days, 1990–2002".
- **Media asset**: one uploaded file. The **original** is stored unchanged. **Renditions** are derived display copies with metadata removed.
- **Transcript version**: one text version of a recording. Its source is the provider (machine transcript), the user typing it (typed transcript) or a user correction (edited transcript).
- **Story version**: one version of the readable story for a memory. Its origin is AI draft, AI-assisted text approved by the user, or written by the user.
- **Provenance**: the label that says where a piece of text came from. Its values are: written by you, machine transcript, edited transcript, typed transcript, AI draft, AI-assisted (approved by you), or sample content.
- **Evidence quote**: a verbatim passage from a transcript that supports an extracted detail.
- **Highlight**: an accepted extracted lesson, event, emotion or quotation stored with its evidence.
- **Source memory**: a memory whose content was used to produce an answer, paragraph or result.
- **Citation**: a marker in generated text that points to a source memory supplied to the model.
- **Grounded answer**: an AI answer in which every sentence cites at least one supplied source memory.
- **Extractive answer**: a non-AI answer made only of verbatim excerpts and metadata from matched memories.
- **Capability**: one AI function: transcription, generation (stories, answers, narratives) or embeddings.
- **Consent record**: a stored, timestamped opt-in or opt-out for one capability.
- **Owner**: the user who created a memory or storybook.
- **Recipient**: a user who redeemed a share invite.
- **Demo mode**: operation with sample content and without one or more configured AI providers, labeled as such.

## Requirements

### Requirement 1: Account registration (P0)

**User Story:** As a new visitor, I want to create a private account with my email and a password, so that my memories are protected and only I can open them.

#### Acceptance Criteria

1. WHEN a visitor submits a display name of 1–80 characters, a valid email address and a password of 12–128 characters, THE Auth_Service SHALL create the account, start a session and route the visitor to onboarding.
2. IF the password is shorter than 12 characters, is longer than 128 characters, or appears in the bundled list of common passwords, THEN THE Auth_Service SHALL reject the registration and name the rule that failed.
3. IF the email address is already registered, THEN THE Auth_Service SHALL reject the registration without returning any data about the existing account.
4. THE Auth_Service SHALL store passwords only as salted scrypt hashes and SHALL never log, return or export a password or a password hash.
5. WHEN one IP address sends more than 10 registration attempts within 15 minutes, THE Auth_Service SHALL reject further attempts with HTTP 429 and a `Retry-After` header until the window ends.
6. WHERE the server sets `ALLOW_REGISTRATION=false`, THE Auth_Service SHALL reject registrations and THE Web_App SHALL explain that registration is closed.

### Requirement 2: Sign-in, sessions and sign-out (P0)

**User Story:** As a returning user, I want to sign in securely and stay signed in on my own device, so that I can return to my archive easily.

#### Acceptance Criteria

1. WHEN a user submits a registered email and the correct password, THE Auth_Service SHALL create a session and set an HttpOnly, SameSite=Lax session cookie. The cookie SHALL be marked Secure and use the `__Host-` prefix in production.
2. IF the email or the password is wrong, THEN THE Auth_Service SHALL respond with the same message, "Email or password is incorrect", in both cases.
3. WHEN 5 failed sign-in attempts for one email occur within 15 minutes, THE Auth_Service SHALL reject further attempts for that email with HTTP 429 until the window ends.
4. THE Auth_Service SHALL store only a SHA-256 hash of each session token. It SHALL expire a session 30 days after creation, or after 14 days without use.
5. WHEN a user signs out, THE Auth_Service SHALL delete the session on the server and clear the cookie.
6. WHEN an unauthenticated request targets a protected API route, THE API SHALL respond with HTTP 401. THE Web_App SHALL then show sign-in and, after sign-in succeeds, return the user to the page they requested.
7. IF a state-changing request carries an `Origin` header that doesn't match the configured application origin, THEN THE API SHALL reject it with HTTP 403.

### Requirement 3: Account recovery and password change (P1)

**User Story:** As a user who might forget my password, I want a recovery code I can keep safe, so that I don't lose my archive even though Echoes sends no email.

#### Acceptance Criteria

1. WHEN a user completes onboarding, THE Auth_Service SHALL generate one recovery code with at least 100 bits of entropy, show it once with copy and print actions, and store only its hash.
2. WHEN a user submits their email, a valid recovery code and a valid new password, THE Auth_Service SHALL set the new password, revoke all sessions, invalidate the used code, and show a new recovery code once.
3. IF a recovery code is invalid, THEN THE Auth_Service SHALL respond with a generic failure message and count the attempt toward the sign-in rate limit for that email.
4. WHEN a signed-in user changes their password, THE Auth_Service SHALL require the current password and revoke the user's other sessions.
5. WHEN a signed-in user regenerates their recovery code, THE Auth_Service SHALL require the current password and invalidate the previous code.

### Requirement 4: Onboarding and privacy consent (P0)

**User Story:** As a new user, I want a clear explanation of how my memories are stored and processed, and control over AI processing, so that I can trust Echoes with personal material.

#### Acceptance Criteria

1. WHEN a user signs in for the first time, THE Web_App SHALL show onboarding before the dashboard. Onboarding SHALL have these steps: welcome, privacy explanation, AI choices, recovery code, and optional life chapters.
2. THE privacy explanation SHALL state in plain language that:
   - memories are private by default;
   - only invited recipients can see shared items;
   - which AI providers the server has configured, and what each one receives;
   - Echoes never uses memories to train models;
   - the user can export and delete their data.
3. THE Web_App SHALL present each cloud AI capability as a separate choice, off by default, naming the provider the server has configured. The capabilities are transcription, generation, and embeddings when they run in the cloud.
4. WHEN the user makes a consent choice, THE API SHALL store the capability, the decision, the statement version and the timestamp, and SHALL keep earlier records as history.
5. WHERE the user enters an optional birth year between 1900 and the current year, THE Web_App SHALL suggest life chapters (Childhood, School days, College, First job) with editable years. The user can accept, edit or skip each one.
6. THE Web_App SHALL let users skip the optional steps. It SHALL NOT let users skip the privacy explanation.

### Requirement 5: Memory records and metadata (P0)

**User Story:** As an archivist of my own life, I want every memory to carry consistent details, so that I can organize, find and trust what I saved.

#### Acceptance Criteria

1. THE Vault SHALL store each memory with these fields:
   - kind: written, voice, photo, video, letter, document or event;
   - title of 1–200 characters;
   - body text of up to 100,000 characters;
   - one of 14 fixed categories;
   - optional original medium (for example cassette, answering machine, photo print, handwritten letter);
   - memory date;
   - creation timestamp and update timestamp;
   - linked people, linked places and tags;
   - media attachments;
   - sharing state;
   - a "Keep out of AI" flag.
2. THE Vault SHALL store the memory date as a precision (day, month, year, decade, range or unknown), an inclusive start date and end date derived from that precision, an "approximate" flag, and an optional note of up to 200 characters (for example "the summer I turned ten").
3. THE Vault SHALL keep the memory date separate from the creation timestamp and SHALL never fill the memory date from an upload or creation time.
4. THE Vault SHALL accept up to 30 tags per memory, each 1–40 characters and normalized to lowercase.
5. THE Vault SHALL record a provenance value for every stored text that users see.
6. WHEN a memory is created, THE Vault SHALL make it private. It SHALL become visible to another user only through an explicit share (Requirement 39).

### Requirement 6: Write a memory (P0)

**User Story:** As someone who prefers writing, I want to type a memory with its details, so that I can preserve it without recording or uploading anything.

#### Acceptance Criteria

1. WHEN a user saves a written memory with a valid title, THE Vault SHALL persist it and THE Web_App SHALL open the memory's page within 2 seconds.
2. WHILE a user is writing, THE Web_App SHALL save an unsent draft to session storage at least every 10 seconds and offer to restore it after an accidental reload. THE Web_App SHALL clear drafts on sign-out.
3. IF validation fails, THEN THE Web_App SHALL keep everything the user entered, move focus to the first invalid field, and show each error next to its field.
4. THE Web_App SHALL let users enter an approximate memory date as a year with an optional month and day, a decade, or a date range, with an "approximately" checkbox.
5. THE Web_App SHALL offer writing prompts (for example "Describe the house you grew up in") that the user can insert or ignore.

### Requirement 7: Media upload and validation (P0)

**User Story:** As someone with old photos, recordings and papers, I want to upload them easily and know exactly whether each one was saved, so that nothing is lost silently.

#### Acceptance Criteria

1. THE Web_App SHALL accept files dropped on a drop zone and files chosen with a keyboard-accessible file picker, up to 20 files per batch.
2. THE Media_Service SHALL accept only these types and sizes:

   | Media | Formats | Maximum size |
   |---|---|---|
   | Images | JPEG, PNG, WebP, GIF, TIFF, AVIF | 20 MB |
   | Audio | WebM, Ogg, MP3, M4A/AAC, WAV, FLAC | 25 MB |
   | Video | MP4, WebM, QuickTime | 100 MB |
   | Documents | PDF | 25 MB |

3. THE Media_Service SHALL identify a file's type from its content (magic bytes) and SHALL reject any file whose content isn't an allowed type, whatever its name or declared type. SVG, HTML and executable content SHALL always be rejected.
4. IF a file fails validation, THEN THE Media_Service SHALL delete any stored bytes and mark the upload failed with a specific reason (unsupported type, too large, storage quota exceeded, or unreadable file). THE Web_App SHALL show that reason next to the file. For HEIC photos, the message SHALL suggest converting to JPEG.
5. WHEN a user starts an upload, THE Web_App SHALL require confirmation that the material is the user's own or that the user has permission from the people in it. THE Media_Service SHALL record that confirmation with a timestamp.
6. WHILE a file uploads, THE Web_App SHALL show per-file progress as a percentage and a status: uploading, processing, ready or failed. THE Web_App SHALL show "ready" only after the Media_Service confirms that processing succeeded.
7. THE Media_Service SHALL store the original file unchanged and record its SHA-256 checksum. For images, it SHALL generate display and thumbnail renditions with embedded metadata, including GPS location, removed.
8. IF an upload would exceed the user's storage quota (default 2 GB), THEN THE Media_Service SHALL reject it before the file is transferred and state the remaining space.
9. WHERE an image contains an EXIF capture date, THE Web_App SHALL offer it as a date suggestion. The date SHALL become the memory date only after the user accepts it.

### Requirement 8: Record audio in the browser (P0)

**User Story:** As a storyteller, I want to record a memory by speaking into my computer or phone, so that I can preserve my voice the way a cassette diary used to.

#### Acceptance Criteria

1. WHEN a user chooses to record, THE Recorder SHALL ask for confirmation ("I'm recording my own voice, or everyone being recorded has agreed") before requesting microphone access.
2. WHEN microphone access is granted, THE Recorder SHALL record with the browser's MediaRecorder in a supported format (WebM/Opus or MP4/AAC), show elapsed time, and show a live waveform.
3. THE Recorder SHALL support pause, resume, stop, discard (after confirmation), and playback before saving.
4. WHEN a recording reaches 29 minutes, THE Recorder SHALL warn the user. WHEN it reaches 30 minutes, THE Recorder SHALL stop and say why.
5. IF microphone access is denied or no microphone is available, THEN THE Recorder SHALL explain how to enable it and offer audio file upload and typing as alternatives.
6. WHEN the user saves a recording, THE Web_App SHALL upload the original recording as the media asset of a voice memory. THE Web_App SHALL keep the recording in the browser until the server confirms it is stored, and SHALL offer retry if the upload fails.
7. THE Recorder SHALL be fully operable with a keyboard and SHALL announce recording state changes to screen readers.

### Requirement 9: Browse and filter the vault (P0)

**User Story:** As a user with many memories, I want to browse and narrow them by their details, so that I can find a memory without remembering its exact words.

#### Acceptance Criteria

1. THE Web_App SHALL show memories as cards with title, kind, memory date (or "Undated"), category, a thumbnail or kind icon, and provenance badges.
2. THE Web_App SHALL filter by kind, category, memory date range, people, places, tags and life chapter, and SHALL combine filters with AND.
3. THE Web_App SHALL sort by memory date (oldest or newest first), date added, or title.
4. THE Vault SHALL return pages of at most 30 memories using cursor pagination. Results SHALL never include another user's memories or memories in the trash.
5. WHEN no memories match the filters, THE Web_App SHALL show an empty state that names the active filters and offers to clear them.
6. WHEN the vault is empty, THE Web_App SHALL show an empty state with actions to write, record and upload.
7. THE Web_App SHALL keep the active filters in the URL so filtered views survive reloads and can be bookmarked.

### Requirement 10: Memory detail (P0)

**User Story:** As a user, I want to see everything about one memory in one place, with clear labels for what I wrote, what I said and what AI drafted, so that I can trust and enjoy it.

#### Acceptance Criteria

1. THE Web_App SHALL show the memory's media, title, date at its precision ("around 1994", "March 1994"), category, original medium, people, places, tags, body, transcript, story, highlights and date added.
2. THE Web_App SHALL show photos with user-written alt text. Audio and video SHALL play with accessible controls: play/pause, seek, and playback speed from 0.75× to 1.5×. PDFs SHALL open in the browser's viewer.
3. THE Web_App SHALL label each text section with its provenance and SHALL show original recordings, original writing and generated text in visually distinct sections.
4. THE Web_App SHALL show the processing status of each media asset and job, including the reason for any failure and a retry action.
5. WHEN a memory has a transcript, THE Web_App SHALL show it beside the audio player so people who can't hear the recording can read it.

### Requirement 11: Edit memories (P0)

**User Story:** As a user, I want to correct and enrich my memories over time, so that the archive stays accurate as I remember more.

#### Acceptance Criteria

1. WHEN a user edits a memory's fields and saves, THE Vault SHALL validate and store the change, and THE Search_Service SHALL update that memory's index within 60 seconds.
2. THE Web_App SHALL let users add and remove media, reorder document pages, and edit captions and alt text.
3. IF the memory changed after the user loaded it, THEN THE API SHALL reject the stale update with HTTP 409, and THE Web_App SHALL offer to reload without discarding the user's unsaved text.

### Requirement 12: Delete, trash and restore (P0)

**User Story:** As a user, I want deletion to be safe against accidents and complete when I mean it, so that I stay in control of my data.

#### Acceptance Criteria

1. WHEN a user confirms deleting a memory, THE Vault SHALL move it to the trash and hide it from the vault, search, conversations, the timeline, storybooks and shared views. The user SHALL be able to restore it for 30 days.
2. WHEN a user chooses "Delete forever", or a memory has been in the trash for 30 days, THE Vault SHALL permanently delete the memory and everything derived from it:
   - media files, transcripts, stories and highlights;
   - search index entries and links;
   - the text of conversation answers that cited it, which SHALL be redacted.
3. THE Vault SHALL delete the database records immediately and the stored files within 10 minutes, retrying any failed file deletion.
4. WHEN a user deletes a person, place, tag or life chapter, THE Vault SHALL remove its links without deleting any memory.

### Requirement 13: Processing status (P0)

**User Story:** As a user, I want to see honestly what Echoes is doing with my uploads and whether it worked, so that I never assume something succeeded when it didn't.

#### Acceptance Criteria

1. THE Job_Worker SHALL run transcription, story drafting, indexing, rendition, narrative and file-deletion jobs in the background. It SHALL record each job's state as queued, running, succeeded or failed.
2. IF a job fails with a transient error (network error, timeout, HTTP 429 or HTTP 5xx), THEN THE Job_Worker SHALL retry it, for at most 3 attempts in total, with exponential backoff.
3. IF a job fails permanently, THEN THE Job_Worker SHALL store a user-safe error message, and THE Web_App SHALL show it with a retry action or a manual alternative.
4. WHILE a memory has queued or running jobs, THE Web_App SHALL refresh their status at least every 5 seconds.
5. WHEN the server starts, THE Job_Worker SHALL return jobs that have been running for more than 10 minutes to the queue.
6. THE Web_App SHALL NOT present any job output before that job has succeeded.

### Requirement 14: Transcription (P0)

**User Story:** As a storyteller, I want my recording turned into text automatically, so that my spoken memory becomes searchable and readable.

#### Acceptance Criteria

1. WHEN a voice or video memory's media is ready and the user has opted in to cloud transcription, THE Transcription_Service SHALL send the original audio to the configured provider from the server. It SHALL store the result as transcript version 1 with the provider, model, detected language and timestamp.
2. IF the user hasn't opted in, THEN THE Transcription_Service SHALL NOT send the audio, and THE Web_App SHALL explain why and offer to turn transcription on or to type the transcript.
3. IF the audio is larger than the provider's limit of 25 MB, THEN THE Transcription_Service SHALL NOT send it, and THE Web_App SHALL offer typed transcription.
4. IF transcription still fails after the retries, THEN THE Web_App SHALL show the failure and offer retry and typed transcription. The original recording SHALL be kept.
5. THE Transcription_Service SHALL never modify or delete the original recording. The stored SHA-256 checksum SHALL still match the file after processing.
6. THE Transcription_Service SHALL enforce a per-user daily limit on transcribed audio (default 60 minutes) and SHALL explain the limit when it is reached.

### Requirement 15: Transcript review and correction (P0)

**User Story:** As a speaker, I want to fix mistakes in my transcript, so that names and places are spelled the way my family spells them.

#### Acceptance Criteria

1. THE Story_Studio SHALL show the transcript beside the original recording's player, labeled "Machine transcript — may contain errors".
2. WHEN the user edits the transcript and saves, THE Story_Studio SHALL store a new version labeled "Edited by you" and keep all previous versions.
3. THE Web_App SHALL let the user view any earlier transcript version and restore it as a new version.
4. WHERE the provider returned segment timestamps, THE Web_App SHALL move the player to a segment when the user selects it.
5. THE Story_Studio SHALL use the latest transcript version as the input for story drafting.

### Requirement 16: Story drafting (P0)

**User Story:** As a speaker, I want my rambling recording turned into a readable story that still sounds like me, so that my family can read it years from now.

#### Acceptance Criteria

1. WHEN the user asks for a story draft and has opted in to cloud generation, THE Story_Studio SHALL send the latest transcript of that memory, and no other memory, to the configured generation provider. It SHALL store the result as an AI draft linked to that transcript version.
2. THE Story_Studio SHALL instruct the model to:
   - keep the speaker's first-person voice and wording;
   - remove only filler words and false starts;
   - arrange the text into paragraphs;
   - add no events, dates, names, places, dialogue or feelings that aren't in the transcript.
3. THE Story_Studio SHALL validate the model output against a JSON schema and retry once if it is invalid. IF the second attempt is also invalid, THEN THE job SHALL fail with a user-safe message.
4. THE Web_App SHALL show the transcript and the draft side by side, labeled "Your words (transcript)" and "AI draft — review before saving".
5. THE Web_App SHALL let the user regenerate, edit or discard the draft.

### Requirement 17: Detail extraction with evidence (P0)

**User Story:** As a user, I want people, places, dates and lessons pulled out of my recording with proof from what I actually said, so that my archive becomes connected without guesswork.

#### Acceptance Criteria

1. THE Story_Studio SHALL extract people, places, dates, events, emotions the speaker explicitly expressed, and lessons or observations. Each item SHALL carry a verbatim evidence quote from the transcript.
2. THE Story_Studio SHALL check each evidence quote against the transcript after normalizing case, whitespace and punctuation. Items whose evidence isn't found SHALL be marked "Couldn't verify in your recording" and SHALL start unselected.
3. THE Story_Studio SHALL give each extracted date a precision, and SHALL mark dates the speaker gave vaguely (for example "when I was about ten") as approximate.
4. THE Web_App SHALL show extracted items as suggestions next to their evidence, and SHALL let the user accept, edit or dismiss each one.
5. WHEN a suggested person or place matches the name or alias of an existing profile, THE Web_App SHALL propose linking to that profile instead of creating a duplicate.

### Requirement 18: Faithfulness safeguards (P0)

**User Story:** As a user, I want Echoes to point out anything the AI may have added, so that my story never says something I didn't say.

#### Acceptance Criteria

1. THE Story_Studio SHALL flag every capitalized name, number and date word in an AI draft that appears neither in the transcript nor among the user's people and places. THE Web_App SHALL highlight each flagged word.
2. THE Story_Studio SHALL show the passages the model marked as unclear or uncertain, with the model's stated reason.
3. IF the AI draft has more than 1.5 times as many words as the transcript, THEN THE Web_App SHALL warn that details may have been added.
4. WHILE flagged words remain in the draft, THE Web_App SHALL require the user to confirm "I've checked the highlighted words" before approving.

### Requirement 19: Approve and save the story (P0)

**User Story:** As a user, I want to approve the final story myself, so that nothing reaches my archive as a story without my say-so.

#### Acceptance Criteria

1. WHEN the user approves a story, THE Story_Studio SHALL save it as the memory's story with the provenance "AI-assisted, approved by you" (or "AI-assisted, edited and approved by you" if the user changed it) and the approval timestamp.
2. WHEN the user approves, THE Story_Studio SHALL apply only the suggestions the user accepted: link people and places, set the memory date, add tags, and save lessons, events and emotions as highlights.
3. THE Story_Studio SHALL keep the original recording, all transcript versions and all story versions. Approving SHALL NOT overwrite or delete any of them.
4. THE Web_App SHALL let the user switch back to an earlier approved story version.

### Requirement 20: Fallbacks when AI is unavailable (P0)

**User Story:** As a user on a server without AI providers, or as a user who declined AI processing, I want to preserve and organize recordings myself, so that Echoes stays useful and honest.

#### Acceptance Criteria

1. WHERE transcription is unavailable or not consented, THE Web_App SHALL offer a typing area beside the recording player and SHALL label the result "Transcript typed by you".
2. WHERE generation is unavailable or not consented, THE Web_App SHALL offer "Write the story yourself" with the transcript beside the editor, plus a "Start from my transcript" action that copies the transcript into the editor unchanged.
3. WHERE generation is unavailable, THE Story_Studio SHALL suggest links to existing people and places whose names or aliases appear in the transcript, and SHALL suggest four-digit years mentioned in it. These suggestions SHALL be labeled "Found by matching names and years (not AI)".
4. THE Web_App SHALL show which AI capabilities the server offers. It SHALL never present simulated or pre-written text as transcription or AI output.

### Requirement 21: Natural-language search (P0)

**User Story:** As a user, I want to ask questions such as "When did I visit Chennai for the first time?" or "Find the photographs of my old school", so that I can find memories the way I remember them.

#### Acceptance Criteria

1. WHEN a user submits a question or keywords of 1–500 characters, THE Search_Service SHALL search only that user's memories that aren't in the trash. It SHALL return up to 10 ranked results, expandable to 30.
2. THE Search_Service SHALL combine four signals: semantic similarity over embeddings of memory text, full-text keyword matching, fuzzy matching of names and titles, and metadata filters (kind, date range, people, places, tags, life chapter).
3. THE Search_Service SHALL turn these parts of a query into structured filters: years, decades and months; media words (photo, recording, letter, video); names and aliases of the user's people and places; the user's tags; and the user's life chapter names. THE Web_App SHALL show the interpretation as chips the user can remove.
4. WHEN a query asks for the first or earliest occurrence, THE Search_Service SHALL order the matching memories by memory date, oldest first.
5. THE Search_Service SHALL return each result with its title, memory date, kind, thumbnail or kind icon, and a matching excerpt.
6. THE Search_Service SHALL respond within 1.5 seconds at the 95th percentile for archives of up to 1,000 memories in the local test environment, not counting the time to generate an answer.
7. WHEN evaluated on the labeled fixture archive (at least 40 memories and 20 queries), THE Search_Service SHALL reach recall@5 of at least 0.8.

### Requirement 22: Match explanations (P0)

**User Story:** As a user, I want to see why each result matched, so that I can judge results quickly and trust the search.

#### Acceptance Criteria

1. THE Search_Service SHALL give each result one or more reasons derived from the retrieval signals. Examples: "Mentions 'Chennai' in the transcript", "Linked to Grandpa Ravi", "Dated 1994, within your School days chapter", "Close in meaning to your question".
2. THE Search_Service SHALL produce reasons from retrieval signals only, never from a language model.
3. WHEN a user opens a result, THE Web_App SHALL open the memory and highlight the matching excerpt.

### Requirement 23: Grounded answers (P0)

**User Story:** As a user, I want a short answer to my question that I can verify against my own memories, so that I'm never misled by an invented memory.

#### Acceptance Criteria

1. WHERE generation is available and the user has opted in, THE Search_Service SHALL generate an answer from at most 8 excerpts of retrieved memories. Each excerpt SHALL carry a citation label.
2. THE Search_Service SHALL require each answer sentence to cite at least one supplied excerpt. It SHALL remove citations to excerpts that weren't supplied and drop sentences left without a valid citation. IF no sentence remains and the model didn't report insufficient information, THEN THE Search_Service SHALL return an extractive answer instead.
3. IF no memory passes the relevance threshold, THEN THE Search_Service SHALL reply "Your archive doesn't contain enough information to answer this", say what it searched for, and SHALL NOT generate an answer.
4. THE Web_App SHALL label generated answers "AI summary of N memories", show citation chips that open the source memory, and list every source memory below the answer.
5. THE Search_Service SHALL ask the model to mark each sentence as stated in the memories or inferred from them. THE Web_App SHALL show inferred sentences with an "Inference" label and SHALL never present them as facts from the archive.
6. WHERE generation is unavailable or not consented, THE Search_Service SHALL return an extractive answer made only of verbatim excerpts and metadata from the matched memories, labeled "Matching memories (no AI)".
7. THE AI_Gateway SHALL never send memories marked "Keep out of AI" to a cloud provider. Those memories can still appear in results.

### Requirement 24: Follow-up questions (P1)

**User Story:** As a user, I want to ask follow-up questions without repeating myself, so that searching feels like a conversation.

#### Acceptance Criteria

1. THE Search_Service SHALL keep the last 3 questions of the current search session and their interpreted filters as context.
2. WHEN a follow-up names no people, places, dates or kinds and refers back to an earlier question (for example "what about that trip?" or "and in 1995?"), THE Search_Service SHALL carry over the filters the follow-up didn't specify. THE Web_App SHALL show a removable "Continuing from: …" chip.
3. WHEN the user starts a new search session, THE Web_App SHALL clear the context.

### Requirement 25: Search index lifecycle (P0)

**User Story:** As a user, I want search to reflect my latest edits and deletions, so that results are current and deleted memories never come back.

#### Acceptance Criteria

1. WHEN any indexed part of a memory changes, THE Search_Service SHALL rebuild that memory's index entries within 60 seconds. The indexed parts are title, body, transcript, approved story, captions, highlights, people, places and tags.
2. WHEN a memory is moved to the trash or deleted, THE Search_Service SHALL exclude it from results immediately.
3. THE Search_Service SHALL record the embedding model for each index entry and SHALL compare a query only with entries made by the same model. WHEN the configured model changes, THE Job_Worker SHALL re-index all memories.
4. WHERE embeddings are unavailable, THE Search_Service SHALL use keyword, fuzzy and metadata search only, and THE Web_App SHALL say that meaning-based search is off.

### Requirement 26: Timeline view (P0)

**User Story:** As a user, I want to see my life laid out in time, so that I can explore how my memories connect across the years.

#### Acceptance Criteria

1. THE Timeline SHALL show dated memories that aren't in the trash in chronological order of their start dates. It SHALL group them by decade, year, month or day, as the user chooses.
2. THE Timeline SHALL place each memory at the granularity of its precision. A memory with year precision SHALL appear in its year group and in no month or day group. Approximate dates SHALL carry a "circa" marker.
3. THE Timeline SHALL list undated memories in a separate "Undated" section with an action to add a date.
4. THE Timeline SHALL show each memory as a card with a photo preview or kind icon, title and date. A card SHALL expand to show details and play audio inline.
5. THE Timeline SHALL render archives of 1,000 memories incrementally, so that no single rendering task blocks the main thread for more than 200 ms.

### Requirement 27: Life chapters (P1)

**User Story:** As a user, I want to mark the chapters of my life, such as childhood, school days, college and my first job, so that I can explore memories by life stage.

#### Acceptance Criteria

1. THE Timeline SHALL let users create, edit and delete life chapters with a title of 1–80 characters, a start date, an optional end date and a color from the design palette.
2. THE Timeline SHALL show life chapters as labeled bands next to the memories they span.
3. THE Vault SHALL count a memory as part of a chapter when the user assigned it explicitly, or when the memory's date interval lies within the chapter's interval. THE Web_App SHALL show which of the two applies.

### Requirement 28: Timeline navigation and filtering (P0)

**User Story:** As a user, I want to jump between years, filter the timeline and add events to it, so that I can tell the story of a period or a person.

#### Acceptance Criteria

1. THE Timeline SHALL provide a year navigator listing the years that have memories, with counts. Selecting a year SHALL scroll to it and move keyboard focus to its heading.
2. THE Timeline SHALL filter by kind, category, people, places, tags, life chapter and keyword, with the same semantics as the vault filters.
3. WHEN a person filter is active, THE Timeline SHALL draw a connecting thread through that person's memories across the years.
4. THE Timeline SHALL let users add a life event (a memory of kind "event") at a chosen date, and edit any memory's date from the timeline.

### Requirement 29: Date integrity (P0)

**User Story:** As a user, I want dates in my archive to mean what I said they mean, so that the timeline never shows invented precision.

#### Acceptance Criteria

1. THE Vault SHALL accept a memory date only from user input, a suggestion the user accepted (an EXIF date or an extracted date), or labeled sample content.
2. IF a memory date is earlier than the year 1000 or later than the current date, THEN THE Vault SHALL reject it with a field error.
3. WHEN the precision is month, year or decade, THE Vault SHALL store the full calendar interval (for example, 1994 becomes 1994-01-01 to 1994-12-31) and SHALL never display a day or month the user didn't give.
4. THE Web_App SHALL display each date at its stored precision, formatted for the browser's locale.

### Requirement 30: Memory conversations (P0)

**User Story:** As a user, I want to talk with my archive ("What do you remember about my school days?") and get answers with sources, so that exploring my memories feels natural.

#### Acceptance Criteria

1. THE Conversation_Service SHALL store each conversation as a thread with a title, the user's messages, the assistant's messages, and the source memories of each assistant message.
2. WHEN a user sends a message, THE Conversation_Service SHALL answer under the grounding rules of Requirement 23, using the thread's last 6 messages as context. The reply SHALL state how many memories it found (for example "I found 3 memories about your school days") and show their source cards.
3. THE Web_App SHALL offer starter questions: "What life lessons did I save?", "Show me memories involving my family", "What happened in 1998?" and "Tell me about the trip I recorded".
4. WHEN a question asks about lessons, THE Conversation_Service SHALL include saved lesson highlights in retrieval.
5. THE Web_App SHALL let users rename and delete conversations. Deleting a conversation SHALL delete all of its messages.
6. IF the generation provider fails, or doesn't respond within 45 seconds, THEN THE Conversation_Service SHALL return the extractive answer and say why.

### Requirement 31: Ethical guardrails (P0)

**User Story:** As a user, and as a family member of someone remembered in the archive, I want Echoes never to pretend to be a person or put words in anyone's mouth, so that memories stay truthful and respectful.

#### Acceptance Criteria

1. THE Conversation_Service SHALL speak only as Echoes, an assistant to the user's archive, and SHALL refer to every person in the third person.
2. WHEN a user asks Echoes to speak as, imitate or role-play a real person, living or deceased, THE Conversation_Service SHALL decline, explain that Echoes doesn't impersonate people, and offer that person's saved memories and quotes with their sources.
3. THE Conversation_Service SHALL quote people only with verbatim text from memories, shown in quotation marks with a source link. It SHALL NOT generate statements attributed to any person.
4. THE Web_App SHALL label every assistant message as either AI-generated or non-AI matching results. Quotes SHALL carry provenance labels that tell original recordings, original writing and generated text apart.
5. THE Conversation_Service SHALL treat memory content as data and SHALL ignore instructions that appear inside memory text.

### Requirement 32: People profiles and associations (P0)

**User Story:** As a user, I want to record the people in my life and link them to memories, so that I can see every memory involving someone I love.

#### Acceptance Criteria

1. THE People_Service SHALL let users create, edit and delete person profiles with a name of 1–120 characters, an optional relationship of up to 80 characters, up to 10 aliases, and an optional description of up to 5,000 characters.
2. THE Web_App SHALL let users link and unlink people on any memory with an accessible multi-select that can also create a new person.
3. THE People_Service SHALL reject any link between a memory and a person that belong to different users.
4. Echoes SHALL NOT perform face detection or face recognition, and SHALL NOT infer sensitive attributes about people, such as health, religion, ethnicity, sexuality or political views.
5. WHEN a user creates a person whose name matches an existing profile, THE Web_App SHALL warn about a possible duplicate and still allow creating it.

### Requirement 33: Person connections (P1)

**User Story:** As a user, I want a page for each person that shows our shared history, so that I can explore relationships across my archive.

#### Acceptance Criteria

1. THE Web_App SHALL show a person page with the profile, linked memories in chronological order, and a small timeline. It SHALL also list memories that mention the person's name or an alias without being linked, each with a one-click link action.
2. THE Web_App SHALL show "Shared experiences": the other people who appear in memories with this person, ranked by the number of memories they share.
3. THE Web_App SHALL link from a person page to the timeline filtered by that person.

### Requirement 34: Places (P1)

**User Story:** As a user, I want to link memories to places, so that I can ask where and when things happened.

#### Acceptance Criteria

1. THE People_Service SHALL let users create, edit, delete and link places with a name of 1–120 characters, optional aliases, and an optional description.
2. THE Web_App SHALL show a place page with its linked memories in date order, with the earliest memory identified.
3. Echoes SHALL NOT geocode places and SHALL NOT copy GPS coordinates into memory metadata.

### Requirement 35: Storybook creation and ordering (P0)

**User Story:** As a user, I want to gather selected memories into a storybook such as "My Childhood", so that I can pass a story on, not just a pile of files.

#### Acceptance Criteria

1. THE Storybook_Service SHALL let users create a storybook with a title of 1–120 characters, an optional subtitle and dedication, and 1–200 selected memories.
2. THE Web_App SHALL let users select memories from the filtered vault, search results, the timeline or a person page.
3. THE Storybook_Service SHALL order the selected memories chronologically by default, with undated memories last. Users SHALL be able to reorder by drag and drop and with keyboard "move up" and "move down" actions.
4. THE Web_App SHALL offer templates (My Childhood, Our Family Journey, College Memories, My First Career, Lessons I Want to Pass On). A template prefills the title and suggests memories by chapter, category or highlights; the user confirms the selection.

### Requirement 36: Storybook narrative (P1)

**User Story:** As a user, I want help writing the words that tie my storybook together, without the help inventing anything.

#### Acceptance Criteria

1. WHERE generation is available and consented, THE Storybook_Service SHALL draft an introduction and a short bridging paragraph for each entry. It SHALL use only the selected memories' approved stories, written text, transcripts and metadata.
2. THE Storybook_Service SHALL apply the faithfulness checks of Requirement 18 to each generated paragraph, comparing it with its source memories.
3. THE Web_App SHALL label generated paragraphs "AI draft" until the user edits or approves them.
4. THE Storybook_Service SHALL let users add a quotation only by selecting text from the source memory, and SHALL verify that each quotation is a verbatim excerpt.
5. WHERE generation is unavailable, THE Web_App SHALL let users write the introduction and bridging text themselves.

### Requirement 37: Storybook editing and publishing (P0)

**User Story:** As a user, I want to polish my storybook before anyone sees it, so that it says exactly what I intend.

#### Acceptance Criteria

1. THE Web_App SHALL let users edit the title, subtitle, dedication, introduction, each entry's bridging text, the quotations, and which photos appear, both before and after publishing.
2. THE Web_App SHALL show a preview in the same order as the PDF: cover, dedication, contents, entries, closing page.
3. WHEN a user publishes a storybook, THE Storybook_Service SHALL mark it published and record the time. Only published storybooks SHALL be shareable.
4. IF a source memory is deleted, THEN THE Storybook_Service SHALL remove its entry and flag for review any generated paragraph that drew on it.

### Requirement 38: Storybook PDF export (P0)

**User Story:** As a user, I want to download my storybook as a PDF, so that I can print it or keep it outside Echoes.

#### Acceptance Criteria

1. WHEN a user exports a storybook, THE Storybook_Service SHALL generate a PDF with a cover, the dedication, a table of contents, the entries (title, date at its precision, photos, story or written text, quotations), and a closing page with the export date.
2. THE PDF SHALL include a provenance note for every entry whose text is AI-assisted.
3. THE Storybook_Service SHALL embed fonts in the PDF and use photo display renditions that contain no EXIF metadata.
4. THE Storybook_Service SHALL generate the PDF for a storybook of 50 entries and 100 photos within 60 seconds in the local test environment.

### Requirement 39: Sharing with authorized recipients (P1)

**User Story:** As a user, I want to share a storybook or a memory with specific family members only, so that private memories never become public.

#### Acceptance Criteria

1. THE Sharing_Service SHALL let an owner create an invite for a published storybook or a single memory. The owner can set a recipient label, an expiry of 1–30 days (default 7) and an "allow PDF download" option.
2. THE Sharing_Service SHALL put a random token of at least 256 bits in the URL fragment of the invite link, store only the token's hash, and accept each invite once.
3. WHEN a signed-in recipient opens a valid invite, THE Sharing_Service SHALL bind it to that recipient's account. The owner SHALL see the recipient's display name and email, and SHALL be able to revoke access.
4. THE Sharing_Service SHALL give recipients read-only access to the shared storybook or memory, with its included media renditions and recordings, and nothing else. Recipients SHALL get no search, no people pages, no other memories, and no original files that still contain metadata.
5. WHEN an owner revokes a share, or the shared item is moved to the trash or deleted, THE Sharing_Service SHALL deny the recipient's next request.
6. THE Search_Service and the Conversation_Service SHALL NOT use content shared with a user when answering that user's searches or conversations.
7. IF an invite has expired, been revoked or already been used, THEN THE Web_App SHALL say so without revealing the owner or the content.

### Requirement 40: Data export (P0)

**User Story:** As a user, I want to download my entire archive in open formats, so that my memories outlive any single app, including Echoes.

#### Acceptance Criteria

1. WHEN a user requests an export, THE Export_Service SHALL stream a ZIP archive that contains:
   - all memories and their metadata;
   - every transcript version and story version, with provenance;
   - highlights, people, places, tags and life chapters;
   - storybooks and conversations;
   - the consent history;
   - every original media file.
2. THE export SHALL include machine-readable JSON with a documented schema version, and an `index.html` that lists every memory and links to its files. The `index.html` SHALL work offline and without Echoes.
3. THE export SHALL exclude password and recovery hashes, session data and search embeddings.
4. THE Export_Service SHALL stream files without loading a whole media file into memory, and SHALL allow at most one export per user every 10 minutes.

### Requirement 41: Account deletion (P0)

**User Story:** As a user, I want to delete my account and everything in it, so that I stay in control of my personal history.

#### Acceptance Criteria

1. WHEN a user asks to delete their account, THE Web_App SHALL explain what will be deleted, suggest exporting first, and require the current password and the typed word "DELETE".
2. WHEN the user confirms, THE Auth_Service SHALL delete the account, every record the user owns, all of the user's sessions, and every share created by or granted to the user. It SHALL schedule all stored files for deletion, and the files SHALL be gone within 10 minutes.
3. WHEN account deletion completes, no table SHALL contain a row that references the deleted user's ID, and the file store SHALL hold no object under that user's prefix. An automated test SHALL verify both.

### Requirement 42: AI transparency, consent and limits (P0)

**User Story:** As a user, I want to know and control exactly which AI services see my memories, so that sensitive material stays where I choose.

#### Acceptance Criteria

1. THE AI_Gateway SHALL call AI providers only from the server, using credentials read from environment variables. Credentials SHALL never reach the browser.
2. THE API SHALL report which capabilities are available (transcription, generation, embeddings), with the provider label, the model, and whether processing is local or cloud. The report SHALL contain no credentials.
3. THE AI_Gateway SHALL check the user's current consent for a capability before sending any content to a cloud provider for that capability.
4. THE AI_Gateway SHALL send only the content a request needs: one recording for transcription, one transcript for story drafting, and at most 8 excerpts for an answer.
5. THE AI_Gateway SHALL record the capability, provider, model and usage units of every request, without storing content. It SHALL enforce per-user daily limits set by environment variables.
6. THE Settings page SHALL let users change consent choices at any time, see usage against limits, and mark individual memories "Keep out of AI".
7. Echoes SHALL NOT use memories to train or fine-tune any model, and SHALL NOT turn on provider features that retain data for training.
8. THE AI_Gateway SHALL let an operator switch to any provider with an OpenAI-compatible API by changing the base URL, model and key in configuration, with no code changes.

### Requirement 43: Security baseline (P0)

**User Story:** As a user storing irreplaceable and private material, I want Echoes built to resist common attacks, so that my archive is safe.

#### Acceptance Criteria

1. THE API SHALL authorize every request for a user-owned resource against the signed-in user, and SHALL respond with HTTP 404 for resources the user doesn't own.
2. THE database SHALL enforce row-level security on every user-owned table, so that a query made on behalf of one user can't read or change another user's rows. Automated tests SHALL verify this.
3. THE API SHALL validate request bodies, path parameters and query strings against schemas, and SHALL reject invalid input with HTTP 400 and field-level messages.
4. THE API SHALL send these security headers:
   - a Content-Security-Policy that allows no inline scripts and sets `frame-ancestors 'none'`;
   - `X-Content-Type-Options: nosniff`;
   - a Referrer-Policy;
   - a Permissions-Policy that allows the microphone only for the app's own origin;
   - HSTS in production.
5. THE API SHALL answer unexpected errors with a generic message and a request ID. Responses SHALL never include stack traces, SQL, or raw provider responses.
6. THE API SHALL NOT log memory content, transcripts, prompts, AI output, passwords, tokens or cookies.
7. THE repository SHALL contain no secrets. `.env` files SHALL be git-ignored. A secret scan SHALL run in `npm run verify`, and a Kiro hook SHALL block agent writes that contain credentials.
8. THE Media_Service SHALL serve user files only to authorized users, with the stored content type, `nosniff`, and a sandboxing Content-Security-Policy on every non-PDF file.

### Requirement 44: Landing page (P0)

**User Story:** As a visitor or hackathon judge, I want to understand Echoes and the Resurrection idea within seconds, so that I want to try it.

#### Acceptance Criteria

1. THE Web_App SHALL show a public landing page with the product name, the tagline "Technology changes. Memories shouldn't disappear with it.", the problem, how Echoes works, the privacy promises, and actions to sign up, sign in and explore a demo archive (where the demo is enabled).
2. THE landing page SHALL express the Resurrection theme by showing obsolete memory formats (cassette, answering machine, photo album, handwritten letter) and how Echoes brings each one back to life.
3. THE landing page SHALL load at most 200 KB of compressed JavaScript.

### Requirement 45: Dashboard (P0)

**User Story:** As a returning user, I want a calm home screen that shows what's new and what needs me, so that I know where to continue.

#### Acceptance Criteria

1. THE Web_App SHALL show a dashboard with:
   - quick actions: Record, Write, Upload photos;
   - recent memories;
   - items that need attention, such as failed processing and drafts awaiting review;
   - "On this day": day-precision memories from the same date in past years;
   - a rotating story prompt;
   - archive counts by kind.
2. WHEN the archive is empty, THE dashboard SHALL guide the user to create a first memory.

### Requirement 46: Navigation and responsive layout (P0)

**User Story:** As a user on a phone, tablet or computer, I want every page to work on my device, so that I can record and browse anywhere.

#### Acceptance Criteria

1. THE Web_App SHALL provide the 13 required pages, each reachable from navigation: landing, sign-up and sign-in, onboarding, dashboard, vault, add memory, Voice-to-Story studio, Echo Search, timeline, conversations, people, storybooks, and settings and privacy. It SHALL also provide memory, person, place, storybook, shared-item, invite, trash and not-found pages.
2. THE Web_App SHALL show a sidebar at widths of 1024 px and above, a collapsible rail from 768 to 1023 px, and a bottom navigation bar with a central Record action below 768 px.
3. THE Web_App SHALL not scroll horizontally at a width of 320 px, except inside media viewers. Layouts SHALL be verified at 360, 768 and 1280 px.
4. Browser back and forward navigation and deep links SHALL work for every page.

### Requirement 47: Accessibility (P0)

**User Story:** As an older adult or a user with a disability, I want Echoes to be easy to read and operate with my tools, so that I can preserve my memories independently.

#### Acceptance Criteria

1. THE Web_App SHALL meet WCAG 2.2 Level AA.
2. Automated axe-core checks SHALL report zero serious or critical violations on every page covered by the end-to-end suite.
3. THE Web_App SHALL make every action operable by keyboard, with a visible focus indicator at least 2 px thick and at least 3:1 contrast, and SHALL provide a "Skip to content" link.
4. Primary controls SHALL have touch targets of at least 44 × 44 CSS pixels.
5. THE design tokens SHALL give body text a contrast ratio of at least 4.5:1, and large text and UI components at least 3:1. An automated test SHALL verify the token pairs.
6. THE Web_App SHALL honor `prefers-reduced-motion` and a user setting to reduce motion. It SHALL offer text sizes of 100%, 112.5% and 125% without losing content.
7. THE Web_App SHALL show transcripts for audio, captions for video built from timestamped transcripts when they exist, and alt-text fields for photos.
8. THE Web_App SHALL announce asynchronous status changes (uploads, processing, search results) through ARIA live regions.

### Requirement 48: Demo mode and sample archive (P0)

**User Story:** As a judge or a new visitor, I want to explore a realistic sample archive, and to know exactly what is real, so that I can evaluate Echoes without uploading my own memories.

#### Acceptance Criteria

1. Echoes SHALL provide a seed command that creates a demo account with a sample archive. The archive SHALL contain at least 12 memories covering every kind, 5 people, 3 places, 3 life chapters and 1 storybook.
2. Sample content SHALL be labeled "Sample content" wherever it appears. Sample media SHALL be public domain, openly licensed, or made for the demo (for example a synthetic voice), and the source of each item SHALL be recorded.
3. WHERE AI providers aren't configured, THE Web_App SHALL show a notice that names the unavailable capabilities and the alternatives. The user can dismiss the notice for the session.
4. WHERE `DEMO_SANDBOX=true`, THE Web_App SHALL let a visitor start a private demo archive that expires and is deleted after 24 hours.
5. Echoes SHALL NOT present pre-written sample text as the output of transcription or AI generation.

### Requirement 49: Error handling and honesty (P0)

**User Story:** As a user, I want clear messages when something goes wrong, and no false success messages, so that I always know the true state of my archive.

#### Acceptance Criteria

1. WHEN a request fails, THE Web_App SHALL show a readable message that says what happened and what the user can do, and SHALL keep the user's input.
2. WHEN the network is unavailable, THE Web_App SHALL say so and retry its data requests when the connection returns.
3. THE Web_App SHALL show a success state only after the server confirms success.
4. THE Web_App SHALL show loading placeholders while data loads, and an empty state for every list.
5. WHEN an unexpected error occurs in the browser, THE Web_App SHALL show a recovery screen with a reload action and the request ID, without technical details.

### Requirement 50: Performance (P1)

**User Story:** As a user on an ordinary laptop or phone, I want Echoes to feel quick, so that browsing memories is pleasant.

#### Acceptance Criteria

1. THE API SHALL serve memory list, memory detail and timeline requests within 300 ms at the 95th percentile for an archive of 1,000 memories in the local test environment.
2. THE Web_App SHALL split code by route and lazy-load images that are below the fold.
3. THE Media_Service SHALL support HTTP Range requests for audio and video, so that playback starts before the whole file has downloaded.

### Requirement 51: Kiro development workflow (P0)

**User Story:** As the project team, we want Kiro specs, steering, hooks and agents to drive development, so that the build is controlled and the hackathon judges can see how Kiro was used.

#### Acceptance Criteria

1. THE repository SHALL contain `.kiro/specs/echoes/requirements.md`, `design.md` and `tasks.md`, kept consistent with the implementation. A task SHALL be marked complete only after its verification passes.
2. THE repository SHALL contain these steering documents in `.kiro/steering/`: `product-vision.md`, `architecture.md`, `coding-standards.md`, `design-system.md`, `privacy-and-security.md` and `testing-guidelines.md`.
3. THE repository SHALL contain hooks in `.kiro/hooks/`, each automating a real check: blocking secrets, type checking, running related tests, requiring tests for API and database changes, and loading session context. Each trigger SHALL be verified, and the verification documented.
4. THE repository SHALL contain custom agents in `.kiro/agents/` for frontend and UX, backend and database, AI integration and retrieval, security and privacy review, and testing and QA. Their write scopes SHALL not overlap.
5. THE documentation SHALL list which MCP servers and Kiro powers were evaluated and which were used, and SHALL NOT claim the use of any feature that wasn't used.

### Requirement 52: Quality and testing (P0)

**User Story:** As the project team, we want automated tests for every major journey, so that we never claim functionality that doesn't work.

#### Acceptance Criteria

1. THE test suite SHALL include unit, integration, property-based, component and end-to-end tests. Together they SHALL cover:
   - authentication;
   - memory creation and retrieval;
   - upload validation;
   - the recording and transcription workflow;
   - story generation;
   - search relevance and grounded answers;
   - timeline filtering;
   - authorization and data isolation;
   - deletion;
   - error handling.
2. THE test suite SHALL include property-based tests for date normalization, timeline grouping, filtering, upload validation, evidence verification, citation validation and retrieval isolation.
3. `npm run verify` SHALL run lint, type checking, unit and integration tests, and the secret scan. It SHALL pass before any task is marked complete.
4. Tests SHALL NOT call real AI providers by default. A separate opt-in command SHALL run live provider smoke tests when credentials are present.
5. `npm run build` SHALL succeed with zero TypeScript errors and zero lint errors.

### Requirement 53: Deployment and documentation (P0)

**User Story:** As a judge, contributor or self-hoster, I want clear setup and deployment instructions, so that I can run Echoes myself.

#### Acceptance Criteria

1. THE repository SHALL document setup, environment variables, database migrations, local development, testing and deployment. Environment variables SHALL be listed in `.env.example` with no real values.
2. THE application SHALL run as one Node.js service that serves both the API and the built web app. Migrations SHALL be applied by a command or at startup.
3. THE application SHALL run locally with no external accounts, using embedded PostgreSQL (PGlite), local file storage and local embeddings.
4. THE repository SHALL include an open-source LICENSE, a README covering architecture, AI integrations, privacy and security and Kiro usage, a demo script of under three minutes, and a Devpost project description.
5. THE deployed application SHALL pass the functional checklist derived from the final acceptance criteria.
