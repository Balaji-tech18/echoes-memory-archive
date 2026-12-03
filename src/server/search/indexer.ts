// Builds a memory's search index (design.md §11.1, Req 25): one full-text document and labeled,
// embedded chunks. Only text the person wrote, said or approved is indexed: unapproved AI drafts are
// not (design.md §25), so search never surfaces text nobody approved.
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { formatMemoryDate } from '#shared/memory-date.ts';
import { KIND_LABELS } from '#shared/vocab.ts';
import type { Tx } from '../db/client.ts';
import {
  mediaAssets,
  memories,
  memoryChunks,
  memoryHighlights,
  memoryPeople,
  memoryPlaces,
  memorySearchDocs,
  memoryTags,
  people,
  places,
  stories,
  tags,
  transcripts,
} from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { currentStoryOf, latestTranscriptOf, memoryDateOf } from '../services/memory-views.ts';
import { chunkText, type Chunk } from './chunker.ts';

export interface ComposedIndex {
  document: string;
  chunks: Chunk[];
}

export async function composeIndex(tx: Tx, ownerId: string, memoryId: string): Promise<ComposedIndex | null> {
  const [m] = await tx
    .select()
    .from(memories)
    .where(and(eq(memories.id, memoryId), eq(memories.ownerId, ownerId), isNull(memories.deletedAt)));
  if (!m) return null;
  const [storyRows, transcriptRows, mediaRows, highlightRows, personRows, placeRows, tagRows] = await Promise.all([
    tx.select().from(stories).where(and(eq(stories.ownerId, ownerId), eq(stories.memoryId, memoryId))).orderBy(desc(stories.version)),
    tx.select().from(transcripts).where(and(eq(transcripts.ownerId, ownerId), eq(transcripts.memoryId, memoryId))).orderBy(desc(transcripts.createdAt)),
    tx.select().from(mediaAssets).where(and(eq(mediaAssets.ownerId, ownerId), eq(mediaAssets.memoryId, memoryId))).orderBy(asc(mediaAssets.sortOrder)),
    tx.select().from(memoryHighlights).where(and(eq(memoryHighlights.ownerId, ownerId), eq(memoryHighlights.memoryId, memoryId))),
    tx
      .select({ name: people.displayName, aliases: people.aliases, relationship: people.relationship })
      .from(memoryPeople)
      .innerJoin(people, and(eq(people.id, memoryPeople.personId), eq(people.ownerId, ownerId)))
      .where(and(eq(memoryPeople.ownerId, ownerId), eq(memoryPeople.memoryId, memoryId))),
    tx
      .select({ name: places.name, aliases: places.aliases })
      .from(memoryPlaces)
      .innerJoin(places, and(eq(places.id, memoryPlaces.placeId), eq(places.ownerId, ownerId)))
      .where(and(eq(memoryPlaces.ownerId, ownerId), eq(memoryPlaces.memoryId, memoryId))),
    tx
      .select({ name: tags.name })
      .from(memoryTags)
      .innerJoin(tags, and(eq(tags.id, memoryTags.tagId), eq(tags.ownerId, ownerId)))
      .where(and(eq(memoryTags.ownerId, ownerId), eq(memoryTags.memoryId, memoryId))),
  ]);
  const story = currentStoryOf(storyRows);
  const transcript = latestTranscriptOf(transcriptRows);
  const captions = mediaRows.flatMap((a) => [a.caption, a.altText]).filter((t) => t.trim() !== '');
  const date = memoryDateOf(m);
  const personText = personRows.map((p) => [p.name, ...p.aliases, p.relationship].filter(Boolean).join(' '));
  const placeText = placeRows.map((p) => [p.name, ...p.aliases].join(' '));
  const metadata = [
    KIND_LABELS[m.kind],
    date.start ? formatMemoryDate(date, 'en-GB') : null,
    m.dateNote || null,
    placeRows.length ? placeRows.map((p) => p.name).join(', ') : null,
    personRows.length ? `with ${personRows.map((p) => p.name).join(', ')}` : null,
    tagRows.length ? `tags: ${tagRows.map((t) => t.name).join(', ')}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const document = [m.title, m.body, story?.content ?? '', transcript?.text ?? '', ...captions, ...highlightRows.map((h) => h.text), ...personText, ...placeText, ...tagRows.map((t) => t.name), m.dateNote]
    .filter((t) => t && t.trim() !== '')
    .join('\n');
  const all: Chunk[] = [
    { source: 'title', content: m.title },
    ...chunkText(m.body, 'body'),
    ...(story && story.content.trim() !== m.body.trim() ? chunkText(story.content, 'story') : []),
    ...(transcript ? chunkText(transcript.text, 'transcript') : []),
    ...captions.flatMap((c) => chunkText(c, 'caption')),
    ...highlightRows.flatMap((h) => chunkText(h.text, 'highlight')),
    { source: 'metadata', content: metadata.slice(0, 2_000) },
  ];
  const chunks = all.filter((c) => c.content.trim() !== '');
  return { document, chunks: chunks.slice(0, 400) };
}

/** Rebuilds one memory's index entries (the index_memory job). */
export async function indexMemory(deps: AppDeps, ownerId: string, memoryId: string): Promise<'indexed' | 'gone'> {
  const composed = await withUserTx(deps.db, ownerId, (tx) => composeIndex(tx, ownerId, memoryId));
  if (!composed) return 'gone';
  let vectors: Float32Array[] | null = null;
  const model = deps.ai.embeddingModel();
  try {
    vectors = await deps.ai.embed(
      ownerId,
      composed.chunks.map((c) => c.content),
      'passage',
    );
  } catch (error) {
    // Keyword search still works; the startup check re-indexes once the model is available.
    deps.logger.warn({ memoryId, err: (error as Error).name }, 'embedding failed; indexed for keyword search only');
    vectors = null;
  }
  await withUserTx(deps.db, ownerId, async (tx) => {
    const [exists] = await tx
      .select({ id: memories.id })
      .from(memories)
      .where(and(eq(memories.id, memoryId), eq(memories.ownerId, ownerId)));
    if (!exists) return;
    await tx
      .insert(memorySearchDocs)
      .values({ memoryId, ownerId, document: composed.document, updatedAt: deps.clock.now() })
      .onConflictDoUpdate({ target: memorySearchDocs.memoryId, set: { document: composed.document, updatedAt: deps.clock.now() } });
    await tx.delete(memoryChunks).where(and(eq(memoryChunks.ownerId, ownerId), eq(memoryChunks.memoryId, memoryId)));
    if (composed.chunks.length > 0) {
      await tx.insert(memoryChunks).values(
        composed.chunks.map((c, i) => {
          const v = vectors?.[i];
          return { ownerId, memoryId, chunkIndex: i, source: c.source, content: c.content, embedding: v ? Array.from(v) : null, embeddingModel: v ? model : null };
        }),
      );
    }
  });
  return 'indexed';
}
