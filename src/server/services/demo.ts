// Demo accounts and the sample archive (Req 48). `npm run seed:demo` creates a demo account for
// judges; with DEMO_SANDBOX=true visitors can start a private demo archive that is deleted after
// 24 hours. Every sample item is marked is_sample and shown as "Sample content".
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { and, eq } from 'drizzle-orm';
import { normalizeMemoryDate } from '#shared/memory-date.ts';
import { CONSENT_STATEMENT_VERSION, UPLOAD_CONSENT_VERSION } from '#shared/vocab.ts';
import { consentRecords, lifeChapters, mediaAssets, memories, memoryHighlights, people, places, sessions, storybookEntries, storybooks, users } from '../db/schema.ts';
import { withSystemTx, withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { enqueueJob } from '../jobs/queue.ts';
import { hashPassword } from '../security/passwords.ts';
import { randomToken, sha256Hex } from '../security/tokens.ts';
import { mediaKey } from '../storage/types.ts';
import { toSessionUser, normalizeEmail, SESSION_IDLE_MS, type SessionUser } from './auth.ts';
import { dateColumns, replaceLinks } from './memories.ts';
import { insertStory } from './stories.ts';
import { insertTranscript } from './transcripts.ts';
import { SAMPLE_CHAPTERS, SAMPLE_MEMORIES, SAMPLE_PEOPLE, SAMPLE_PLACES, SAMPLE_STORYBOOK } from './demo-content.ts';

export const DEMO_ASSETS_DIR = fileURLToPath(new URL('../../../scripts/demo-assets/', import.meta.url));

/** Fills an account with the sample archive. Media are stored and queued for normal processing. */
export async function createSampleArchive(deps: AppDeps, ownerId: string, today: string): Promise<{ memories: number }> {
  const now = deps.clock.now();
  const files = new Map<string, Buffer>();
  for (const m of SAMPLE_MEMORIES) {
    if (!m.media) continue;
    try {
      files.set(m.key, readFileSync(`${DEMO_ASSETS_DIR}${m.media.file}`));
    } catch {
      deps.logger.warn({ file: m.media.file }, 'sample media file missing; the sample memory is created without it');
    }
  }
  const assetIds = new Map<string, string>();
  for (const key of files.keys()) assetIds.set(key, randomUUID());
  // Files first: an asset row must never point at bytes that aren't there.
  for (const [key, data] of files) {
    await deps.storage.put(mediaKey(ownerId, assetIds.get(key) ?? '', 'original'), Readable.from(data), { contentType: 'application/octet-stream' });
  }
  const count = await withUserTx(deps.db, ownerId, async (tx) => {
    const personIds = new Map<string, string>();
    for (const p of SAMPLE_PEOPLE) {
      const [row] = await tx.insert(people).values({ ownerId, displayName: p.displayName, relationship: p.relationship, aliases: p.aliases, description: p.description, isSample: true }).returning({ id: people.id });
      if (row) personIds.set(p.key, row.id);
    }
    const placeIds = new Map<string, string>();
    for (const p of SAMPLE_PLACES) {
      const [row] = await tx.insert(places).values({ ownerId, name: p.name, aliases: p.aliases, description: p.description, isSample: true }).returning({ id: places.id });
      if (row) placeIds.set(p.key, row.id);
    }
    const chapterIds = new Map<string, string>();
    for (const c of SAMPLE_CHAPTERS) {
      const [row] = await tx.insert(lifeChapters).values({ ownerId, title: c.title, startDate: c.startDate, endDate: c.endDate, color: c.color, description: c.description, isSample: true }).returning({ id: lifeChapters.id });
      if (row) chapterIds.set(c.key, row.id);
    }
    const memoryIds = new Map<string, string>();
    for (const [index, m] of SAMPLE_MEMORIES.entries()) {
      const date = normalizeMemoryDate(m.date, today);
      if (!date.ok) throw new Error(`sample date for ${m.key} is invalid`);
      const createdAt = new Date(now.getTime() - (SAMPLE_MEMORIES.length - index) * 60_000);
      const [row] = await tx
        .insert(memories)
        .values({
          ownerId,
          kind: m.kind,
          title: m.title,
          body: m.body,
          category: m.category,
          originalMedium: m.originalMedium,
          ...dateColumns(date.value, 'sample'),
          lifeChapterId: m.chapter ? (chapterIds.get(m.chapter) ?? null) : null,
          isSample: true,
          createdAt,
          updatedAt: createdAt,
        })
        .returning({ id: memories.id });
      if (!row) continue;
      memoryIds.set(m.key, row.id);
      await replaceLinks(tx, ownerId, row.id, {
        personIds: m.people.map((k) => personIds.get(k)).filter((v): v is string => !!v),
        placeIds: m.places.map((k) => placeIds.get(k)).filter((v): v is string => !!v),
        tags: m.tags,
      });
      const data = files.get(m.key);
      const assetId = assetIds.get(m.key);
      let asset: { id: string; memoryId: string } | null = null;
      if (m.media && data && assetId) {
        await tx.insert(mediaAssets).values({
          id: assetId,
          ownerId,
          memoryId: row.id,
          mediaType: m.media.mediaType,
          storageKey: mediaKey(ownerId, assetId, 'original'),
          originalFilename: m.media.file,
          declaredType: m.media.mimeType,
          mimeType: m.media.mimeType,
          declaredSize: data.length,
          sizeBytes: data.length,
          sha256: createHash('sha256').update(data).digest('hex'),
          caption: m.media.caption ?? '',
          altText: m.media.altText ?? '',
          status: 'uploaded',
          consentConfirmedAt: now,
          consentStatementVersion: UPLOAD_CONSENT_VERSION,
          isSample: true,
        });
        asset = { id: assetId, memoryId: row.id };
        await enqueueJob(tx, { ownerId, kind: 'media_derivatives', memoryId: row.id, mediaAssetId: assetId });
      }
      if (m.transcript && asset) await insertTranscript(tx, ownerId, asset, { text: m.transcript, source: 'sample' });
      if (m.story) await insertStory(tx, ownerId, row.id, { content: m.story, origin: 'sample', approvedAt: now });
      for (const h of m.highlights ?? []) {
        await tx.insert(memoryHighlights).values({ ownerId, memoryId: row.id, kind: h.kind, text: h.text, evidenceQuote: h.evidence ?? null, origin: 'sample' });
      }
      await enqueueJob(tx, { ownerId, kind: 'index_memory', memoryId: row.id });
    }
    const [book] = await tx
      .insert(storybooks)
      .values({
        ownerId,
        title: SAMPLE_STORYBOOK.title,
        subtitle: SAMPLE_STORYBOOK.subtitle,
        dedication: SAMPLE_STORYBOOK.dedication,
        introduction: SAMPLE_STORYBOOK.introduction,
        introductionOrigin: 'user_written',
        template: SAMPLE_STORYBOOK.template,
        status: 'published',
        publishedAt: now,
        isSample: true,
      })
      .returning({ id: storybooks.id });
    if (book) {
      for (const [position, key] of SAMPLE_STORYBOOK.memories.entries()) {
        const memoryId = memoryIds.get(key);
        if (!memoryId) continue;
        await tx.insert(storybookEntries).values({ ownerId, storybookId: book.id, memoryId, position, quote: SAMPLE_STORYBOOK.quotes[key] ?? null });
      }
      const photo = assetIds.get('class-photo');
      if (photo) await tx.update(storybooks).set({ coverAssetId: photo }).where(and(eq(storybooks.id, book.id), eq(storybooks.ownerId, ownerId)));
    }
    return memoryIds.size;
  });
  deps.wakeWorker();
  return { memories: count };
}

export interface DemoUserInput {
  email: string;
  displayName: string;
  password: string;
  isDemo: boolean;
  expiresAt: Date | null;
}

/** Creates an account that has already finished onboarding (privacy explanation acknowledged). */
export async function createDemoUser(deps: AppDeps, input: DemoUserInput): Promise<SessionUser> {
  const passwordHash = await hashPassword(input.password, deps.scrypt);
  const now = deps.clock.now();
  const [row] = await withSystemTx(deps.db, async (tx) => {
    const created = await tx
      .insert(users)
      .values({
        email: input.email,
        emailNormalized: normalizeEmail(input.email),
        displayName: input.displayName,
        passwordHash,
        onboardingCompletedAt: now,
        birthYear: 1958,
        isDemo: input.isDemo,
        demoExpiresAt: input.expiresAt,
      })
      .returning();
    const user = created[0];
    if (user) await tx.insert(consentRecords).values({ ownerId: user.id, capability: 'privacy_notice', granted: true, statementVersion: CONSENT_STATEMENT_VERSION, providerLabel: null });
    return created;
  });
  if (!row) throw new Error('could not create the demo user');
  return toSessionUser(row);
}

/** A private demo archive for one visitor, deleted after 24 hours (Req 48.4). */
export async function startDemoSession(deps: AppDeps, userAgent: string): Promise<{ user: SessionUser; token: string }> {
  const now = deps.clock.now();
  const expiresAt = new Date(now.getTime() + 24 * 3600 * 1000);
  const id = randomUUID().slice(0, 12);
  const user = await createDemoUser(deps, { email: `visitor-${id}@demo.echoes.invalid`, displayName: 'Meera (demo)', password: randomToken(24), isDemo: true, expiresAt });
  await createSampleArchive(deps, user.id, now.toISOString().slice(0, 10));
  const token = randomToken(32);
  await withSystemTx(deps.db, (tx) =>
    tx.insert(sessions).values({ userId: user.id, tokenHash: sha256Hex(token), createdAt: now, lastSeenAt: now, expiresAt: new Date(Math.min(expiresAt.getTime(), now.getTime() + SESSION_IDLE_MS)), userAgent: userAgent.slice(0, 200) }),
  );
  return { user, token };
}
