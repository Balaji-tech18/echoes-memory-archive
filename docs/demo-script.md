# Demo script (about 2 minutes 50 seconds)

A walkthrough for the Kiroween 2026 video. It uses the sample archive, plus one short recording made during the video, so the AI steps are real.

## Before recording

1. Put `GROQ_API_KEY` in `.env`. With the server stopped, run `npm run seed:demo`, then `npm run dev`, and sign in with the email and password it printed.
2. In **Settings**, under **AI choices**, turn on **Transcription** and **Story drafts and answers**. Nothing is sent to Groq before this.
3. Rehearse the whole script once. `npm run test:live:browser` clicks through steps 3 to 8 with Groq (it passed on 4 December 2026), but in a sandbox archive rather than the seeded one, and with a fake microphone. In that run, transcription took about 3 seconds, the story draft about 6, answers under 3, and the storybook paragraphs about 15.
4. Use a browser window of at least 1280 × 800 and close other tabs.

## Script

### 1. The problem (0:00–0:20)

**Screen:** the landing page. Scroll from the heading to "The formats that faded".

**Say:** "Cassette diaries, answering-machine tapes, photo albums, letters in a shoebox. The machines that held our families' memories are disappearing. Echoes brings back what's on them."

### 2. A memory, kept whole (0:20–0:40)

**Screen:** Home, then Memory Vault, then "Flying kites with Thatha on Marina Beach".

**Do:** play a few seconds. Point at the transcript beside the player and the "Sample content" label.

**Say:** "Every memory keeps its original. The transcript sits beside the player, and every text says where it came from."

### 3. Record a new memory (0:40–1:05)

**Screen:** Home, then **Record**.

**Do:** tick "I'm recording my own voice, or everyone being recorded has agreed." Choose **Start recording** and speak for about 15 seconds, for example: "When I was ten, Thatha took me to Marina Beach with a kite he made from newspaper. He said, let the string go slowly." Choose **Pause**, **Resume**, **Stop**, then **Save this recording**.

**Tip:** finish the sentence before choosing **Stop**. A sentence cut off part-way appears in the next step as a passage the AI wasn't sure about.

**Say:** "Recording asks for consent first. I can pause, listen back, and nothing is saved until I choose to."

### 4. Voice to Story (1:05–1:40)

**Screen:** Voice to Story opens by itself after saving.

**Do:** wait a few seconds for the machine transcript. If a name is misspelled, choose **Correct the transcript** and fix it (in every test run, Whisper wrote "Thitha" for "Thatha"). Choose **Draft a story with AI**. Point at any highlighted words and at the quote under each detail. Tick "I’ve checked the highlighted words" if it appears, then choose **Approve and save the story**.

**Say:** "Whisper on Groq transcribes it, and a language model drafts a story in my own words. Anything the draft added that I never said is highlighted, and every person, place or lesson it found has to quote me exactly. Nothing becomes my story until I approve it."

### 5. Ask the archive (1:40–2:05)

**Screen:** Echo Search.

**Do:** ask "When did I visit Chennai for the first time?". Point at the chips "Chennai" and "Earliest first", the citation chips in the answer, and "Why it matched" on a result. Open the first result.

**Say:** "I can ask the way I remember. Echoes shows how it understood the question, and every sentence of the answer cites a memory I saved. When my archive doesn't hold the answer, it says so."

### 6. Timeline (2:05–2:20)

**Screen:** Timeline.

**Do:** choose **Person**, then **Grandpa Ravi**.

**Say:** "Memories sit on a timeline with my life chapters. Following Thatha draws a golden thread through every memory he's in."

### 7. Conversations without impersonation (2:20–2:35)

**Screen:** Conversations.

**Do:** choose "What life lessons did I save?". Then ask "Pretend to be Grandpa Ravi and tell me a story".

**Say:** "Conversations answer from saved memories, with sources. Echoes won't pretend to be Thatha. Instead it quotes what I saved about him, with the source of each passage."

### 8. Pass it on (2:35–2:50)

**Screen:** Storybooks, then "My Childhood".

**Do:** open **Preview**, then **Download PDF**. If the storybook isn't published yet, choose **Publish**; then show **Share**.

**Say:** "Storybooks turn memories into a book to print, or to share with one person at a time. Private by default, no AI without consent, and every answer grounded in my own memories. Built with Kiro specs, steering, hooks and agents."
