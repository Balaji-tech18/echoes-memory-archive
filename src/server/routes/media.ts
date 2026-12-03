// /api/media/* (Req 7, 10, 14, 15, 43.8, 50.3): raw uploads, authorized streaming with Range,
// file edits, processing retry, transcription and transcript versions.
import type { Context } from 'hono';
import type { Hono } from 'hono';
import { z } from 'zod';
import { mediaPatchSchema, transcriptCreateSchema } from '#shared/schemas.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { idParam, streamResponse, userId, validate, type AppEnv } from '../http.ts';
import { requireUser } from '../middleware.ts';
import type { MediaAssetRow } from '../db/schema.ts';
import { deleteAsset, openAssetStream, ownedAsset, receiveUpload, retryAsset, updateAsset } from '../services/media.ts';
import { addTranscript, listTranscripts, requestTranscription, restoreTranscript } from '../services/transcripts.ts';
import { MEDIA_VARIANTS, type MediaVariant } from '../storage/types.ts';

const variantQuery = z.object({
  variant: z.enum(MEDIA_VARIANTS).default('original'),
  download: z.enum(['1', '0']).optional(),
});

/** Streams a file the caller is authorized to read, with the headers from design.md §7.3. */
export async function serveAsset(c: Context<AppEnv>, deps: AppDeps, asset: MediaAssetRow, variant: MediaVariant, download: boolean): Promise<Response> {
  const opened = await openAssetStream(deps, asset, variant, c.req.header('range'));
  if (opened === 'range-invalid') {
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */*', 'Cache-Control': 'private, no-store' } });
  }
  const headers = new Headers({
    'Content-Type': opened.contentType,
    'Content-Length': String(opened.end - opened.start + 1),
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Disposition': download ? `attachment; filename*=UTF-8''${encodeURIComponent(opened.fileName)}` : 'inline',
  });
  // Uploaded files can never run as a page in Echoes' origin (Req 43.8). PDFs are exempt so the
  // browser's own viewer can open them (a sandbox blocks it); they still get the app's strict CSP.
  if (opened.contentType !== 'application/pdf') headers.set('Content-Security-Policy', "default-src 'none'; sandbox");
  if (opened.partial) headers.set('Content-Range', `bytes ${opened.start}-${opened.end}/${opened.size}`);
  return streamResponse(opened.body, { status: opened.partial ? 206 : 200, headers }, (error) => deps.logger.warn({ err: error.name }, 'a media stream failed'));
}

export function mediaRoutes(app: Hono<AppEnv>, deps: AppDeps): void {
  app.use('/api/media/*', requireUser);

  app.put('/api/media/:id/content', async (c) => c.json(await receiveUpload(deps, userId(c), idParam(c, 'id'), c.req.raw.body)));

  app.get('/api/media/:id/content', validate('query', variantQuery), async (c) => {
    const owner = userId(c);
    const { variant, download } = c.req.valid('query');
    const asset = await withUserTx(deps.db, owner, (tx) => ownedAsset(tx, owner, idParam(c, 'id')));
    return serveAsset(c, deps, asset, variant, download === '1');
  });

  app.patch('/api/media/:id', validate('json', mediaPatchSchema.extend({ durationMs: z.number().int().min(1).max(4 * 3600 * 1000).optional() })), async (c) =>
    c.json(await updateAsset(deps, userId(c), idParam(c, 'id'), c.req.valid('json'))),
  );

  app.delete('/api/media/:id', async (c) => {
    await deleteAsset(deps, userId(c), idParam(c, 'id'));
    return c.json({ ok: true });
  });

  app.post('/api/media/:id/retry', async (c) => c.json(await retryAsset(deps, userId(c), idParam(c, 'id'))));

  app.post('/api/media/:id/transcribe', async (c) => c.json({ job: await requestTranscription(deps, userId(c), idParam(c, 'id')) }, 202));

  app.get('/api/media/:id/transcripts', async (c) => c.json({ transcripts: await listTranscripts(deps, userId(c), idParam(c, 'id')) }));

  app.post('/api/media/:id/transcripts', validate('json', transcriptCreateSchema), async (c) => c.json(await addTranscript(deps, userId(c), idParam(c, 'id'), c.req.valid('json')), 201));

  app.post('/api/media/:id/transcripts/restore', validate('json', z.strictObject({ version: z.number().int().min(1) })), async (c) =>
    c.json(await restoreTranscript(deps, userId(c), idParam(c, 'id'), c.req.valid('json').version), 201),
  );
}
