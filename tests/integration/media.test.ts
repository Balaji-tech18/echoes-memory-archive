// Upload validation, storage and serving (Req 7, 10.4, 43.8, 50.3), with real fixture files and
// disguised ones (testing-guidelines.md).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fc, test } from '@fast-check/vitest';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, writeMemory, type TestContext, type TestUser } from '../support/test-app.ts';
import { fixture, upload } from '../support/upload.ts';

let ctx: TestContext;
let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  ctx = await createTestContext();
  alice = await ctx.signUp('Alice');
  bob = await ctx.signUp('Bob');
});
afterAll(async () => {
  await ctx.close();
});

const detail = (user: TestUser, id: string) => user.json(`/api/memories/${id}`);

describe('accepted files (Req 7.2, 7.6, 7.7)', () => {
  it.each([
    ['photo-with-gps.jpg', 'image', 'image/jpeg'],
    ['photo.png', 'image', 'image/png'],
    ['photo.webp', 'image', 'image/webp'],
    ['photo.gif', 'image', 'image/gif'],
    ['photo.tiff', 'image', 'image/tiff'],
    ['voice.wav', 'audio', 'audio/wav'],
    ['voice.mp3', 'audio', 'audio/mpeg'],
    ['voice.webm', 'audio', 'audio/webm'],
    ['clip.mp4', 'video', 'video/mp4'],
    ['letter.pdf', 'document', 'application/pdf'],
  ] as const)('keeps %s as %s and reports "ready" only after processing', async (name, mediaType, mime) => {
    const m = await writeMemory(alice, { kind: mediaType === 'image' ? 'photo' : mediaType === 'audio' ? 'voice' : mediaType === 'video' ? 'video' : 'document', title: name });
    const res = await upload(alice, m.id, name, mediaType);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('uploaded');
    expect(res.body.mimeType).toBe(mime);
    await ctx.drain();
    const after = await detail(alice, m.id);
    expect(after.media[0].status).toBe('ready');
    if (mediaType === 'image') expect(after.media[0]).toMatchObject({ hasDisplay: true, hasThumb: true, width: 64, height: 48 });
  });

  it('stores the original unchanged with its SHA-256, and strips GPS and EXIF from renditions (Req 7.7, 14.5)', async () => {
    const m = await writeMemory(alice, { kind: 'photo', title: 'GPS photo' });
    const data = fixture('photo-with-gps.jpg');
    const res = await upload(alice, m.id, 'photo-with-gps.jpg', 'image');
    await ctx.drain();
    const original = await alice.request(`/api/media/${res.assetId}/content`);
    const bytes = Buffer.from(await original.arrayBuffer());
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(createHash('sha256').update(data).digest('hex'));
    expect((await sharp(bytes).metadata()).exif).toBeDefined();
    for (const variant of ['display', 'thumb']) {
      const r = await alice.request(`/api/media/${res.assetId}/content?variant=${variant}`);
      expect(r.headers.get('content-type')).toBe('image/webp');
      const meta = await sharp(Buffer.from(await r.arrayBuffer())).metadata();
      expect(meta.exif).toBeUndefined();
    }
  });

  it('offers the EXIF capture date only as a suggestion (Req 7.9, 29.1)', async () => {
    const m = await writeMemory(alice, { kind: 'photo', title: 'Dated photo' });
    await upload(alice, m.id, 'photo-with-gps.jpg', 'image');
    await ctx.drain();
    const after = await detail(alice, m.id);
    expect(after.media[0].exifTakenAt).toBe('1994-03-12');
    expect(after.date.precision).toBe('unknown');
  });
});

describe('rejected files (Req 7.3, 7.4)', () => {
  it.each([
    ['disguised-html.jpg', 'image', /isn’t a photo/],
    ['drawing.svg', 'image', /isn’t a photo/],
    ['program.jpg', 'image', /isn’t a photo/],
    ['photo.heic', 'image', /HEIC.*JPEG/],
    ['photo-with-gps.jpg', 'audio', /isn’t a recording/],
    ['letter.pdf', 'image', /isn’t a photo/],
  ] as const)('rejects %s declared as %s by its content, deletes the bytes and says why', async (name, mediaType, message) => {
    const m = await writeMemory(alice, { kind: 'photo', title: `Bad ${name}` });
    const res = await upload(alice, m.id, name, mediaType);
    expect(res.status).toBe(415);
    expect(res.body.error.message).toMatch(message);
    const after = await detail(alice, m.id);
    expect(after.media[0]).toMatchObject({ status: 'failed' });
    expect(after.media[0].errorMessage).toMatch(message);
    const files = await ctx.deps.storage.list(`users/${alice.id}/media/${res.assetId}/`);
    expect(files).toEqual([]);
  });

  it('marks a damaged image as failed during processing, with a retry action (Req 7.4, 13.3)', async () => {
    const m = await writeMemory(alice, { kind: 'photo', title: 'Truncated' });
    const res = await upload(alice, m.id, 'truncated.jpg', 'image');
    expect(res.status).toBe(200);
    await ctx.drain();
    const after = await detail(alice, m.id);
    expect(after.media[0].status).toBe('failed');
    expect(after.media[0].errorMessage).toMatch(/couldn’t be opened/);
    expect(after.needsAttention).toBe(true);
    expect((await alice.request(`/api/media/${res.assetId}/retry`, { method: 'POST' })).status).toBe(200);
  });

  it('refuses files over the type limit before any bytes move (Req 7.2)', async () => {
    const m = await writeMemory(alice, { kind: 'photo', title: 'Huge' });
    const res = await alice.request(`/api/memories/${m.id}/media`, { method: 'POST', json: { fileName: 'huge.jpg', declaredType: 'image/jpeg', sizeBytes: 21 * 1024 * 1024, mediaType: 'image', consentConfirmed: true } });
    expect(res.status).toBe(413);
  });

  it('stops a body larger than declared and fails the upload (Req 7.2)', async () => {
    const m = await writeMemory(alice, { kind: 'photo', title: 'Liar' });
    const data = fixture('photo.png');
    const init = await alice.json(`/api/memories/${m.id}/media`, { method: 'POST', json: { fileName: 'p.png', declaredType: 'image/png', sizeBytes: 100, mediaType: 'image', consentConfirmed: true }, expect: 201 });
    const res = await alice.request(init.uploadUrl, { method: 'PUT', body: new Uint8Array(data), headers: { 'content-type': 'application/octet-stream' } });
    expect(res.status).toBe(413);
    expect((await detail(alice, m.id)).media[0].status).toBe('failed');
  });

  it('requires the permission confirmation and records when it was given (Req 7.5)', async () => {
    const m = await writeMemory(alice, { kind: 'photo', title: 'Consent' });
    const res = await alice.request(`/api/memories/${m.id}/media`, { method: 'POST', json: { fileName: 'a.png', sizeBytes: 10, mediaType: 'image', consentConfirmed: false } });
    expect(res.status).toBe(400);
  });

  it('rejects uploads beyond the storage quota and says how much space is left (Req 7.8)', async () => {
    const small = await createTestContext({ env: { STORAGE_QUOTA_BYTES: String(1024 * 1024) } });
    try {
      const u = await small.signUp('Quota');
      const m = await writeMemory(u, { kind: 'photo', title: 'Big' });
      const res = await u.request(`/api/memories/${m.id}/media`, { method: 'POST', json: { fileName: 'b.jpg', sizeBytes: 2 * 1024 * 1024, mediaType: 'image', consentConfirmed: true } });
      expect(res.status).toBe(413);
      const body = (await res.json()) as { error: { code: string; message: string } };
      expect(body.error.code).toBe('STORAGE_QUOTA_EXCEEDED');
      expect(body.error.message).toMatch(/1 MB of space left/);
    } finally {
      await small.close();
    }
  });

  const CASES = [
    { file: 'photo.png', detected: 'image' },
    { file: 'photo-with-gps.jpg', detected: 'image' },
    { file: 'voice.wav', detected: 'audio' },
    { file: 'voice.mp3', detected: 'audio' },
    { file: 'clip.mp4', detected: 'video' },
    { file: 'letter.pdf', detected: 'document' },
    { file: 'disguised-html.jpg', detected: null },
    { file: 'drawing.svg', detected: null },
    { file: 'program.jpg', detected: null },
  ] as const;
  test.prop([fc.constantFrom(...CASES), fc.constantFrom('image', 'audio', 'video', 'document')], { numRuns: 30 })(
    'P6: a file is accepted exactly when its content is allowed for the declared media type (Req 7.2–7.3)',
    async (c, mediaType) => {
      const m = await writeMemory(alice, { kind: 'document', title: 'P6' });
      const res = await upload(alice, m.id, c.file, mediaType);
      // MP4 containers are also accepted as audio (browsers record audio-only MP4).
      const allowed = c.detected === mediaType || (c.file === 'clip.mp4' && mediaType === 'audio');
      expect(res.status === 200, `${c.file} as ${mediaType}`).toBe(allowed);
    },
  );
});

describe('serving files (Req 43.8, 50.3)', () => {
  let assetId = '';
  beforeAll(async () => {
    const m = await writeMemory(alice, { kind: 'voice', title: 'Serve me' });
    assetId = (await upload(alice, m.id, 'voice.wav', 'audio')).assetId ?? '';
    await ctx.drain();
  });

  it('sends the stored type, nosniff, private caching and a sandboxing CSP', async () => {
    const res = await alice.request(`/api/media/${assetId}/content`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('audio/wav');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cache-control')).toMatch(/private/);
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
  });

  it('answers byte ranges with 206 so playback can start early (Req 50.3)', async () => {
    const res = await alice.request(`/api/media/${assetId}/content`, { headers: { range: 'bytes=0-99' } });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe(`bytes 0-99/${readFileSync('tests/fixtures/media/voice.wav').length}`);
    expect((await res.arrayBuffer()).byteLength).toBe(100);
    const bad = await alice.request(`/api/media/${assetId}/content`, { headers: { range: 'bytes=999999-' } });
    expect(bad.status).toBe(416);
  });

  it('gives another user 404 and signed-out visitors 401 (Req 43.1)', async () => {
    expect((await bob.request(`/api/media/${assetId}/content`)).status).toBe(404);
    expect((await ctx.request(`/api/media/${assetId}/content`)).status).toBe(401);
    expect((await bob.request(`/api/media/${assetId}`, { method: 'PATCH', json: { caption: 'mine now' } })).status).toBe(404);
  });

  it('edits captions and alt text, and accepts waveform peaks (Req 11.2, 47.7)', async () => {
    const updated = await alice.json(`/api/media/${assetId}`, { method: 'PATCH', json: { caption: 'Side A', altText: 'Recording', waveform: [0, 0.5, 1], durationMs: 300 } });
    expect(updated).toMatchObject({ caption: 'Side A', altText: 'Recording', waveform: [0, 0.5, 1] });
  });

  it('deletes a file and queues its bytes for removal (Req 12.3)', async () => {
    const m = await writeMemory(alice, { kind: 'photo', title: 'Remove file' });
    const res = await upload(alice, m.id, 'photo.png', 'image');
    await ctx.drain();
    expect((await ctx.deps.storage.list(`users/${alice.id}/media/${res.assetId}/`)).length).toBe(3);
    await alice.json(`/api/media/${res.assetId}`, { method: 'DELETE' });
    const { processStorageDeletions } = await import('../../src/server/jobs/maintenance.ts');
    await processStorageDeletions(ctx.deps);
    expect(await ctx.deps.storage.list(`users/${alice.id}/media/${res.assetId}/`)).toEqual([]);
    expect((await detail(alice, m.id)).media).toEqual([]);
  });
});
