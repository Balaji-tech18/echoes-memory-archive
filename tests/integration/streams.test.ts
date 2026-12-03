// A browser that stops reading a streamed response (seeking in a recording, leaving the page,
// cancelling a download) must never stop the server (Req 50.3). Found by the end-to-end suite:
// the cancelled stream emitted an AbortError that nothing listened for, and Node exited.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { serve, type ServerType } from '@hono/node-server';
import { createTestContext, writeMemory, type TestContext, type TestUser } from '../support/test-app.ts';
import { upload } from '../support/upload.ts';

/** About three megabytes of silence as a valid 16 kHz mono WAV file. */
function silentWav(seconds: number): Buffer {
  const rate = 16_000;
  const data = rate * 2 * seconds;
  const b = Buffer.alloc(44 + data);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + data, 4);
  b.write('WAVE', 8);
  b.write('fmt ', 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(data, 40);
  return b;
}

let ctx: TestContext;
let server: ServerType;
let base: string;
let user: TestUser;
let assetId: string;
let bookId: string;

beforeAll(async () => {
  ctx = await createTestContext();
  user = await ctx.signUp('Streamer');
  const memory = await writeMemory(user, { kind: 'voice', title: 'A long recording' });
  const up = await upload(user, memory.id, 'long.wav', 'audio', silentWav(95));
  expect(up.status).toBe(200);
  assetId = up.assetId ?? '';
  // Photos make the PDF renderer wait while it prepares each image, which is when a cancelled
  // download used to reject a promise nobody was listening to yet.
  const photoIds: string[] = [];
  for (let i = 0; i < 4; i++) {
    const photo = await writeMemory(user, { kind: 'photo', title: `Photo ${i + 1}` });
    expect((await upload(user, photo.id, 'photo.png', 'image')).status).toBe(200);
    photoIds.push(photo.id);
  }
  await ctx.drain();
  const book = await user.json('/api/storybooks', { method: 'POST', json: { title: 'A book to download', memoryIds: [memory.id, ...photoIds] }, expect: 201 });
  bookId = book.id;
  server = serve({ fetch: ctx.app.fetch, port: 0 });
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await ctx.close();
});

async function readOneChunkThenHangUp(path: string, headers: Record<string, string> = {}): Promise<number> {
  const controller = new AbortController();
  const res = await fetch(`${base}${path}`, { headers: { cookie: user.cookie, ...headers }, signal: controller.signal });
  const reader = res.body?.getReader();
  await reader?.read();
  controller.abort();
  await reader?.cancel().catch(() => undefined);
  return res.status;
}

describe('cancelled streams (Req 50.3)', () => {
  it('keeps serving after a browser abandons a recording, whole or by range', async () => {
    expect(await readOneChunkThenHangUp(`/api/media/${assetId}/content`)).toBe(200);
    expect(await readOneChunkThenHangUp(`/api/media/${assetId}/content`, { range: 'bytes=0-' })).toBe(206);
    await new Promise((r) => setTimeout(r, 300));
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });

  it('keeps serving after a PDF download is cancelled', async () => {
    expect(await readOneChunkThenHangUp(`/api/storybooks/${bookId}/export.pdf`)).toBe(200);
    await new Promise((r) => setTimeout(r, 300));
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });

  it('keeps serving after an archive export is cancelled (Req 40.4)', async () => {
    expect(await readOneChunkThenHangUp('/api/account/export')).toBe(200);
    await new Promise((r) => setTimeout(r, 500));
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
  });
});
