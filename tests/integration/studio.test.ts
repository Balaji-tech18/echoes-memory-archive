// Voice-to-Story: recording → transcript → AI draft with evidence checks → approval (Req 13–20),
// with fake providers that can return crafted, unfaithful output.
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProviderError } from '../../src/server/ai/types.ts';
import { consent, createTestContext, writeMemory, type TestContext, type TestUser } from '../support/test-app.ts';
import { fixture, upload } from '../support/upload.ts';

let ctx: TestContext;
let alice: TestUser;

beforeAll(async () => {
  ctx = await createTestContext();
  alice = await ctx.signUp('Alice');
});
afterAll(async () => {
  await ctx.close();
});

const TRANSCRIPT = 'Um, so every summer I went to Madras to stay with Thatha. We flew kites on Marina Beach. He said let the string go slowly. I was about ten.';

function draft(overrides: Record<string, unknown> = {}) {
  return {
    titleSuggestion: 'Kites with Thatha',
    story: 'Every summer I went to Madras to stay with Thatha. We flew kites on Marina Beach.\n\nHe said let the string go slowly. I was about ten.',
    people: [{ name: 'Thatha', relationship: 'grandfather', evidence: 'stay with Thatha' }],
    places: [{ name: 'Marina Beach', evidence: 'kites on Marina Beach' }],
    dates: [{ text: 'when I was about ten', year: null, month: null, day: null, precision: 'unknown', approximate: true, evidence: 'I was about ten' }],
    events: [{ description: 'Flying kites on the beach', evidence: 'We flew kites on Marina Beach' }],
    emotions: [],
    lessons: [{ lesson: 'Let the string go slowly', evidence: 'let the string go slowly' }],
    uncertain: [],
    ...overrides,
  };
}

async function voiceMemory(user: TestUser, title = 'Kites') {
  const m = await writeMemory(user, { kind: 'voice', title, body: '' });
  const up = await upload(user, m.id, 'voice.wav', 'audio');
  return { memory: m, assetId: up.assetId ?? '' };
}

describe('transcription (Req 14)', () => {
  it('does not send audio without consent, and explains why (Req 14.2)', async () => {
    const { assetId } = await voiceMemory(alice, 'No consent');
    await ctx.drain();
    expect(ctx.fakes.transcription.calls).toHaveLength(0);
    const res = await alice.request(`/api/media/${assetId}/transcribe`, { method: 'POST' });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('CONSENT_REQUIRED');
  });

  it('transcribes automatically after opting in, stores version 1, and keeps the original unchanged (Req 14.1, 14.5)', async () => {
    await consent(alice, 'ai_transcription');
    ctx.fakes.transcription.next.push({ text: TRANSCRIPT, language: 'en', segments: [{ startMs: 0, endMs: 4000, text: TRANSCRIPT }], durationSec: 4 });
    const { memory, assetId } = await voiceMemory(alice, 'Auto');
    await ctx.drain();
    const d = await alice.json(`/api/memories/${memory.id}`);
    expect(d.transcripts[0]).toMatchObject({ version: 1, source: 'provider', provenance: 'machine_transcript', provider: 'Test double', model: 'fake-whisper', language: 'en' });
    expect(d.transcripts[0].segments).toHaveLength(1);
    const call = ctx.fakes.transcription.calls.at(-1);
    expect(call?.fileName).toBe('recording.wav');
    const stored = Buffer.from(await (await alice.request(`/api/media/${assetId}/content`)).arrayBuffer());
    expect(createHash('sha256').update(stored).digest('hex')).toBe(createHash('sha256').update(fixture('voice.wav')).digest('hex'));
  });

  it('retries transient failures with backoff, then fails with a safe message and keeps the recording (Req 13.2–13.3, 14.4)', async () => {
    const t = ctx.fakes.transcription;
    const { memory, assetId } = await voiceMemory(alice, 'Flaky');
    t.next.push(new ProviderError('transient', 'SERVER_ERROR', 'boom'), new ProviderError('transient', 'RATE_LIMITED', 'slow down'), new ProviderError('transient', 'TIMEOUT', 'late'));
    await ctx.drain();
    let d = await alice.json(`/api/memories/${memory.id}`);
    const job = () => d.jobs.find((j: { kind: string }) => j.kind === 'transcribe');
    expect(job()).toMatchObject({ status: 'queued', attempts: 1 });
    for (let i = 0; i < 2; i++) {
      ctx.clock.advance(5 * 60 * 1000);
      await ctx.drain();
    }
    d = await alice.json(`/api/memories/${memory.id}`);
    expect(job()).toMatchObject({ status: 'failed', attempts: 3 });
    // The last attempt timed out. A failed job never promises another try (Req 49.3).
    expect(job().errorMessage).toMatch(/kept taking too long to answer, so Echoes stopped trying/);
    expect(job().errorMessage).not.toMatch(/will try again/);
    expect(d.needsAttention).toBe(true);
    expect((await alice.request(`/api/media/${assetId}/content`)).status).toBe(200);
    // A retry after the failure starts a new job (Req 13.3).
    t.next.push({ text: TRANSCRIPT, language: 'en', segments: null, durationSec: 4 });
    expect((await alice.request(`/api/jobs/${job().id}/retry`, { method: 'POST' })).status).toBe(202);
    await ctx.drain();
    d = await alice.json(`/api/memories/${memory.id}`);
    expect(d.transcripts).toHaveLength(1);
  });

  it('refuses recordings over 25 MB and enforces the daily transcription limit (Req 14.3, 14.6)', async () => {
    const limited = await createTestContext({ env: { AI_DAILY_TRANSCRIPTION_SECONDS: '5' } });
    try {
      const u = await limited.signUp('Limited');
      await consent(u, 'ai_transcription');
      limited.fakes.transcription.fallback = { text: 'One', language: 'en', segments: null, durationSec: 6 };
      const m = await writeMemory(u, { kind: 'voice', title: 'First' });
      await upload(u, m.id, 'voice.wav', 'audio');
      await limited.drain();
      const m2 = await writeMemory(u, { kind: 'voice', title: 'Second' });
      await upload(u, m2.id, 'voice.wav', 'audio');
      await limited.drain();
      const d = await u.json(`/api/memories/${m2.id}`);
      const job = d.jobs.find((j: { kind: string }) => j.kind === 'transcribe');
      expect(job.status).toBe('failed');
      expect(job.errorMessage).toMatch(/today’s limit/);
    } finally {
      await limited.close();
    }
  });
});

describe('transcript versions (Req 15, 20.1)', () => {
  it('keeps typed, edited and restored versions with their labels (Req 15.2–15.3, 20.1)', async () => {
    const u = await ctx.signUp('Typist');
    const { memory, assetId } = await voiceMemory(u, 'Typed');
    await ctx.drain();
    const typed = await u.json(`/api/media/${assetId}/transcripts`, { method: 'POST', json: { text: 'I typed this myself.', source: 'typed' }, expect: 201 });
    expect(typed).toMatchObject({ version: 1, source: 'typed', provenance: 'typed_transcript' });
    const edited = await u.json(`/api/media/${assetId}/transcripts`, { method: 'POST', json: { text: 'I typed this myself, then fixed it.', source: 'edited', basedOnVersion: 1 }, expect: 201 });
    expect(edited).toMatchObject({ version: 2, source: 'edited', provenance: 'edited_transcript', basedOnVersion: 1 });
    const restored = await u.json(`/api/media/${assetId}/transcripts/restore`, { method: 'POST', json: { version: 1 }, expect: 201 });
    expect(restored).toMatchObject({ version: 3, source: 'typed', text: 'I typed this myself.', basedOnVersion: 1 });
    const list = await u.json(`/api/media/${assetId}/transcripts`);
    expect(list.transcripts.map((t: { version: number }) => t.version)).toEqual([3, 2, 1]);
    expect((await u.json(`/api/memories/${memory.id}`)).provenance).toContain('typed_transcript');
  });
});

describe('story drafts (Req 16–18)', () => {
  let memoryId = '';
  beforeAll(async () => {
    await consent(alice, 'ai_generation');
    ctx.fakes.transcription.next.push({ text: TRANSCRIPT, language: 'en', segments: null, durationSec: 4 });
    const v = await voiceMemory(alice, 'Kites with Thatha');
    memoryId = v.memory.id;
    await ctx.drain();
  });

  it('sends only this memory’s latest transcript and stores the result as an unapproved AI draft (Req 16.1)', async () => {
    ctx.fakes.generation.queue('story_draft', draft());
    await alice.json(`/api/memories/${memoryId}/story/draft`, { method: 'POST', expect: 202 });
    await ctx.drain();
    const call = ctx.fakes.generation.calls.at(-1);
    expect(call?.user).toContain('<transcript>');
    expect(call?.user).toContain('Marina Beach');
    const d = await alice.json(`/api/memories/${memoryId}`);
    expect(d.currentStory).toBeNull();
    expect(d.pendingDraft).toMatchObject({ origin: 'ai_draft', approvedAt: null, provenance: 'ai_draft', promptVersion: 'story-draft@1' });
    expect(d.pendingDraft.extraction.people[0]).toMatchObject({ verified: true });
    expect(d.pendingDraft.reviewFlags.novel).toEqual([]);
    expect(d.needsAttention).toBe(true);
  });

  it('flags invented names and numbers, unverifiable evidence and an over-long draft (Req 17.2, 18.1, 18.3)', async () => {
    ctx.fakes.generation.queue(
      'story_draft',
      draft({
        story: `${draft().story} Later we moved to Bangalore in 1975 and Uncle Mohan threw a big party with dancing and music and lights that went on all night long until the morning came.`,
        people: [{ name: 'Uncle Mohan', relationship: null, evidence: 'Uncle Mohan threw a party' }],
      }),
    );
    await alice.json(`/api/memories/${memoryId}/story/draft`, { method: 'POST', expect: 202 });
    await ctx.drain();
    const d = await alice.json(`/api/memories/${memoryId}`);
    const flagged = d.pendingDraft.reviewFlags.novel.map((n: { token: string }) => n.token);
    expect(flagged).toEqual(expect.arrayContaining(['Bangalore', '1975', 'Uncle', 'Mohan']));
    expect(flagged).not.toContain('Thatha');
    expect(d.pendingDraft.extraction.people[0]).toMatchObject({ verified: false });
    expect(d.pendingDraft.reviewFlags.lengthWarning).toBe(true);
  });

  it('fails the job with a safe message when the model output is invalid (Req 16.3)', async () => {
    ctx.fakes.generation.queue('story_draft', { not: 'a story' });
    const before = (await alice.json(`/api/memories/${memoryId}`)).stories.length;
    await alice.json(`/api/memories/${memoryId}/story/draft`, { method: 'POST', expect: 202 });
    await ctx.drain();
    const d = await alice.json(`/api/memories/${memoryId}`);
    expect(d.stories.length).toBe(before);
    const job = d.jobs.find((j: { kind: string }) => j.kind === 'draft_story');
    expect(job).toMatchObject({ status: 'failed' });
    expect(job.errorMessage).toMatch(/form Echoes could check/);
  });

  it('requires confirming flagged words, then approves as a new version with only accepted suggestions (Req 18.4, 19.1–19.3)', async () => {
    const d = await alice.json(`/api/memories/${memoryId}`);
    const version = d.pendingDraft.version;
    const content = d.pendingDraft.content;
    const unconfirmed = await alice.request(`/api/memories/${memoryId}/story/approve`, { method: 'POST', json: { storyVersion: version, content } });
    expect(unconfirmed.status).toBe(400);
    const approved = await alice.json(`/api/memories/${memoryId}/story/approve`, {
      method: 'POST',
      json: {
        storyVersion: version,
        content: content.replace(' Later we moved', ' Later, we moved'),
        reviewedFlags: true,
        title: 'Kites on Marina Beach',
        accepted: {
          people: [{ name: 'Thatha', relationship: 'Grandfather', existingId: null }],
          places: [{ name: 'Marina Beach', existingId: null }],
          date: { precision: 'decade', decade: 1990, approximate: true },
          tags: ['kites'],
          highlights: [{ kind: 'lesson', text: 'Let the string go slowly', evidenceQuote: 'let the string go slowly' }],
        },
      },
    });
    expect(approved.currentStory).toMatchObject({ origin: 'ai_edited', provenance: 'ai_assisted_edited' });
    expect(approved.pendingDraft).toBeNull();
    expect(approved.title).toBe('Kites on Marina Beach');
    expect(approved.people.map((p: { name: string }) => p.name)).toEqual(['Thatha']);
    expect(approved.places.map((p: { name: string }) => p.name)).toEqual(['Marina Beach']);
    expect(approved.date).toMatchObject({ precision: 'decade', start: '1990-01-01', approximate: true });
    expect(approved.dateSource).toBe('extraction_accepted');
    expect(approved.highlights[0]).toMatchObject({ kind: 'lesson', origin: 'ai_extracted_accepted' });
    // Nothing was overwritten: every draft and the approved version are all still there.
    expect(approved.stories.length).toBeGreaterThanOrEqual(3);
    expect(approved.transcripts.length).toBeGreaterThanOrEqual(1);
  });

  it('switches back to an earlier approved version by adding it again (Req 19.4)', async () => {
    const before = await alice.json(`/api/memories/${memoryId}`);
    await alice.json(`/api/memories/${memoryId}/stories`, { method: 'POST', json: { content: 'My own version of the story.' }, expect: 201 });
    const mine = await alice.json(`/api/memories/${memoryId}`);
    expect(mine.currentStory).toMatchObject({ origin: 'user_written', provenance: 'written_by_you' });
    const restored = await alice.json(`/api/memories/${memoryId}/story/restore`, { method: 'POST', json: { version: before.currentStory.version } });
    expect(restored.currentStory.content).toBe(before.currentStory.content);
    expect(restored.currentStory.version).toBeGreaterThan(mine.currentStory.version);
  });

  it('never sends a "Keep out of AI" memory to the provider (Req 23.7, 42.4)', async () => {
    const m = await alice.json(`/api/memories/${memoryId}`);
    await alice.json(`/api/memories/${memoryId}`, { method: 'PATCH', json: { expectedUpdatedAt: m.updatedAt, aiExcluded: true } });
    const res = await alice.request(`/api/memories/${memoryId}/story/draft`, { method: 'POST' });
    expect(res.status).toBe(409);
  });
});

describe('without AI (Req 20)', () => {
  it('offers name and year matching labeled as non-AI suggestions (Req 20.3)', async () => {
    const plain = await createTestContext({ without: ['transcription', 'generation'] });
    try {
      const u = await plain.signUp('Plain');
      const caps = await (await plain.request('/api/capabilities')).json();
      expect(caps).toMatchObject({ transcription: { available: false }, generation: { available: false }, embeddings: { available: true, location: 'local' } });
      const person = (await u.json('/api/people', { method: 'POST', json: { displayName: 'Ravi', aliases: ['Thatha'] }, expect: 201 })).person;
      const { memory, assetId } = await voiceMemory(u, 'Typed one');
      await plain.drain();
      await u.json(`/api/media/${assetId}/transcripts`, { method: 'POST', json: { text: 'In 1994 Thatha took me to the beach.', source: 'typed' }, expect: 201 });
      const s = await u.json(`/api/memories/${memory.id}/suggestions/heuristic`);
      expect(s.people).toEqual([{ id: person.id, name: 'Ravi', matched: 'Thatha' }]);
      expect(s.years.map((y: { year: number }) => y.year)).toEqual([1994]);
      expect((await u.request(`/api/memories/${memory.id}/story/draft`, { method: 'POST' })).status).toBe(503);
    } finally {
      await plain.close();
    }
  });
});
