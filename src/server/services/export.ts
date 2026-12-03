// Full account export (design.md §16, Req 40): a streamed ZIP with machine-readable JSON (schema
// version 1), every original file, and an offline README.html that works without Echoes. Files are
// piped from storage chunk by chunk; nothing large is held in memory.
import { once } from 'node:events';
import { PassThrough } from 'node:stream';
import { desc, eq, asc } from 'drizzle-orm';
import { Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import type { MemoryDetailDto } from '#shared/api-types.ts';
import { formatMemoryDate } from '#shared/memory-date.ts';
import { CATEGORY_LABELS, KIND_LABELS, PROVENANCE_LABELS } from '#shared/vocab.ts';
import { rows } from '../db/client.ts';
import { consentRecords, conversationMessages, conversations, lifeChapters, memories, people, places, tags } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { AppError } from '../errors.ts';
import { sql } from 'drizzle-orm';
import { getSessionUser } from './auth.ts';
import { memoryDetail } from './memories.ts';
import { listStorybooks, storybookDetail } from './storybooks.ts';
import { mediaKey } from '../storage/types.ts';

export const EXPORT_SCHEMA_VERSION = 1;
const encoder = new TextEncoder();

export function slugify(text: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || 'memory';
}

function safeName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '').trim();
  return (clean || 'file').slice(0, 120);
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface ExportedMemory {
  detail: MemoryDetailDto;
  files: { path: string; assetId: string; mediaType: string; caption: string; altText: string }[];
}

export function readmeHtml(owner: { displayName: string }, list: readonly ExportedMemory[], exportedAt: string): string {
  const items = list
    .map(({ detail: m, files }) => {
      const text = m.currentStory?.content || m.body || m.transcripts[0]?.text || '';
      const fileLinks = files.map((f) => `<li><a href="${escapeHtml(encodeURI(f.path))}">${escapeHtml(f.path.split('/').pop() ?? f.path)}</a>${f.caption ? ` — ${escapeHtml(f.caption)}` : ''}</li>`).join('');
      return `<article id="m-${m.id}">
<h2>${escapeHtml(m.title)}</h2>
<p class="meta">${escapeHtml(formatMemoryDate(m.date))} · ${escapeHtml(KIND_LABELS[m.kind])} · ${escapeHtml(CATEGORY_LABELS[m.category])}${m.people.length ? ` · with ${escapeHtml(m.people.map((p) => p.name).join(', '))}` : ''}${m.places.length ? ` · ${escapeHtml(m.places.map((p) => p.name).join(', '))}` : ''}</p>
${m.provenance.length ? `<p class="prov">${escapeHtml(m.provenance.map((p) => PROVENANCE_LABELS[p]).join(' · '))}</p>` : ''}
${text ? `<div class="text">${escapeHtml(text).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')}</div>` : ''}
${fileLinks ? `<ul class="files">${fileLinks}</ul>` : ''}
</article>`;
    })
    .join('\n');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(owner.displayName)}'s archive — exported from Echoes</title>
<style>body{font-family:Georgia,serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1f1a16;background:#fcf9f3;line-height:1.6}
h1{font-size:2rem}h2{font-size:1.35rem;margin-bottom:.2rem}.meta,.prov{color:#4a4038;font-family:system-ui,sans-serif;font-size:.9rem;margin:.2rem 0}
article{border-top:1px solid #d8c8ae;padding:1rem 0}a{color:#8a5a14}</style></head>
<body><h1>${escapeHtml(owner.displayName)}'s memory archive</h1>
<p>Exported from Echoes on ${escapeHtml(exportedAt.slice(0, 10))}. This page works offline. Every memory is listed below with links to its original files in the <code>media</code> folder. The complete data, including every transcript and story version, is in the <code>data</code> folder as JSON (schema version ${EXPORT_SCHEMA_VERSION}).</p>
<p>${list.length} ${list.length === 1 ? 'memory' : 'memories'}.</p>
${items}
</body></html>`;
}

/** Starts an export; at most one per person every 10 minutes (Req 40.4). */
export async function exportArchive(deps: AppDeps, ownerId: string, today: string): Promise<{ stream: PassThrough; fileName: string }> {
  const gate = deps.limiter.hit(`export:${ownerId}`, 1, 10 * 60 * 1000);
  if (!gate.allowed) throw new AppError('RATE_LIMITED', { message: 'You can download your archive once every 10 minutes. Please try again shortly.', retryAfterSeconds: gate.retryAfterSeconds });
  const user = await getSessionUser(deps, ownerId);
  const out = new PassThrough();
  const zip = new Zip((error, chunk, final) => {
    if (error) {
      out.destroy(error);
      return;
    }
    out.write(chunk);
    if (final) out.end();
  });
  const exportedAt = deps.clock.now().toISOString();
  const addJson = (path: string, value: unknown) => {
    const file = new ZipDeflate(path, { level: 6 });
    zip.add(file);
    file.push(encoder.encode(JSON.stringify(value, null, 2)), true);
  };
  // Waits while the browser catches up. A cancelled download closes `out`, which stops the export
  // instead of waiting for a "drain" that never comes. Both waits are settled promises, so a late
  // stream error can't become an unhandled rejection.
  const cancelled = () => Object.assign(new Error('The download was cancelled.'), { name: 'AbortError' });
  const settled = (p: Promise<unknown>) => p.then(
    () => undefined,
    () => undefined,
  );
  const drain = async () => {
    if (out.destroyed) throw cancelled();
    if (out.writableNeedDrain) await Promise.race([settled(once(out, 'drain')), settled(once(out, 'close'))]);
    if (out.destroyed) throw cancelled();
  };

  void (async () => {
    try {
      const textFile = new ZipPassThrough('SCHEMA_VERSION');
      zip.add(textFile);
      textFile.push(encoder.encode(`${EXPORT_SCHEMA_VERSION}\n`), true);
      // Account data without password or recovery hashes, sessions or search embeddings (Req 40.3).
      addJson('data/account.json', {
        schemaVersion: EXPORT_SCHEMA_VERSION,
        exportedAt,
        account: { email: user.email, displayName: user.displayName, birthYear: user.birthYear, preferences: { textScale: user.textScale, motion: user.motion } },
      });
      const ids = await withUserTx(deps.db, ownerId, async (tx) =>
        (await tx.select({ id: memories.id }).from(memories).where(eq(memories.ownerId, ownerId)).orderBy(asc(memories.createdAt))).map((r) => r.id),
      );
      const exported: ExportedMemory[] = [];
      const memoriesFile = new ZipDeflate('data/memories.json', { level: 6 });
      zip.add(memoriesFile);
      memoriesFile.push(encoder.encode('[\n'));
      for (let i = 0; i < ids.length; i += 25) {
        const batch = ids.slice(i, i + 25);
        const details = await withUserTx(deps.db, ownerId, async (tx) => {
          const out: MemoryDetailDto[] = [];
          for (const id of batch) out.push(await memoryDetail(tx, ownerId, id, today, { includeTrashed: true }));
          return out;
        });
        for (const [j, d] of details.entries()) {
          const year = d.date.start?.slice(0, 4) ?? 'undated';
          const folder = `media/${year}-${slugify(d.title)}-${d.id.slice(0, 8)}`;
          const files = d.media
            .filter((m) => m.status !== 'pending' && m.sizeBytes > 0)
            .map((m, k) => ({ path: `${folder}/${String(k + 1).padStart(2, '0')}-${exportFileName(d, m.id)}`, assetId: m.id, mediaType: m.mediaType, caption: m.caption, altText: m.altText }));
          exported.push({ detail: d, files });
          const record = { ...d, exportFiles: files.map((f) => ({ assetId: f.assetId, path: f.path })) };
          memoriesFile.push(encoder.encode(`${i + j === 0 ? '' : ',\n'}${JSON.stringify(record, null, 2)}`));
        }
        await drain();
      }
      memoriesFile.push(encoder.encode('\n]\n'), true);

      const other = await withUserTx(deps.db, ownerId, async (tx) => ({
        people: await tx.select().from(people).where(eq(people.ownerId, ownerId)),
        places: await tx.select().from(places).where(eq(places.ownerId, ownerId)),
        tags: await tx.select({ id: tags.id, name: tags.name, createdAt: tags.createdAt }).from(tags).where(eq(tags.ownerId, ownerId)),
        chapters: await tx.select().from(lifeChapters).where(eq(lifeChapters.ownerId, ownerId)),
        consents: await tx.select().from(consentRecords).where(eq(consentRecords.ownerId, ownerId)).orderBy(desc(consentRecords.createdAt)),
        conversations: await tx.select().from(conversations).where(eq(conversations.ownerId, ownerId)),
        messages: await tx.select().from(conversationMessages).where(eq(conversationMessages.ownerId, ownerId)).orderBy(asc(conversationMessages.createdAt)),
        usage: await rows<{ capability: string; units: number; n: number }>(tx, sql`select capability, sum(units)::int as units, count(*)::int as n from ai_usage where owner_id = ${ownerId} group by capability`),
      }));
      addJson('data/people.json', other.people.map(({ ownerId: _o, ...p }) => p));
      addJson('data/places.json', other.places.map(({ ownerId: _o, ...p }) => p));
      addJson('data/tags.json', other.tags);
      addJson('data/chapters.json', other.chapters.map(({ ownerId: _o, ...c }) => c));
      addJson('data/consents.json', other.consents.map(({ ownerId: _o, ...c }) => c));
      addJson('data/ai-usage-summary.json', other.usage);
      addJson(
        'data/conversations.json',
        other.conversations.map((c) => ({
          id: c.id,
          title: c.title,
          createdAt: c.createdAt,
          messages: other.messages.filter((m) => m.conversationId === c.id).map((m) => ({ role: m.role, content: m.content, answer: m.payload, answerMode: m.answerMode, provider: m.provider, model: m.model, redactedAt: m.redactedAt, createdAt: m.createdAt })),
        })),
      );
      const books = await listStorybooks(deps, ownerId);
      const bookDetails = [];
      for (const b of books) bookDetails.push(await withUserTx(deps.db, ownerId, (tx) => storybookDetail(tx, ownerId, b.id, today)));
      addJson(
        'data/storybooks.json',
        bookDetails.map((b) => ({ ...b, entries: b.entries.map(({ memory, ...e }) => ({ ...e, memoryTitle: memory.title })) })),
      );

      for (const { files } of exported) {
        for (const f of files) {
          const key = mediaKey(ownerId, f.assetId, 'original');
          if (!(await deps.storage.head(key))) continue;
          const entry = new ZipPassThrough(f.path);
          zip.add(entry);
          const { body } = await deps.storage.get(key);
          for await (const chunk of body) {
            entry.push(new Uint8Array(chunk as Buffer));
            await drain();
          }
          entry.push(new Uint8Array(0), true);
        }
      }
      const readme = new ZipDeflate('README.html', { level: 6 });
      zip.add(readme);
      readme.push(encoder.encode(readmeHtml(user, exported, exportedAt)), true);
      zip.end();
    } catch (error) {
      // A download the browser cancelled ends the stream on purpose; anything else is a failure.
      if (out.destroyed && (error as Error).name === 'AbortError') deps.logger.info('export download cancelled');
      else deps.logger.error({ err: (error as Error).name }, 'export failed');
      out.destroy(error as Error);
    }
  })();
  return { stream: out, fileName: `echoes-archive-${today}.zip` };
}

/** The original file name, with the extension of the detected type when the name lacks it. */
export function exportFileName(detail: MemoryDetailDto, assetId: string): string {
  const asset = detail.media.find((m) => m.id === assetId);
  const ext = asset?.mimeType ? (MIME_EXT[asset.mimeType] ?? '') : '';
  const base = safeName(asset?.originalFilename || slugify(detail.title));
  return ext && !base.toLowerCase().endsWith(ext) && !(ext === '.jpg' && /\.jpe?g$/i.test(base)) ? `${base}${ext}` : base;
}

const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/tiff': '.tif',
  'image/avif': '.avif',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/aac': '.aac',
  'audio/wav': '.wav',
  'audio/flac': '.flac',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'application/pdf': '.pdf',
};
