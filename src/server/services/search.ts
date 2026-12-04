// Echo Search and grounded answers (design.md §11, Req 21–25). Searches only the caller's own,
// non-trashed memories; shared content never enters it (Req 39.6). Answers come either from the
// generation provider, validated against the cited excerpts, or verbatim from the memories.
import { and, eq, inArray } from 'drizzle-orm';
import type { AnswerDto, AnswerSourceDto, SearchIntentDto, SearchResponseDto, SearchResultDto } from '#shared/api-types.ts';
import { formatMemoryDate } from '#shared/memory-date.ts';
import type { SearchContextTurn } from '#shared/schemas.ts';
import { clipText, normalizeForMatch } from '#shared/text/normalize.ts';
import { KIND_LABELS, PROVENANCE_LABELS } from '#shared/vocab.ts';
import { ANSWER_SYSTEM, ANSWER_VERSION, answerSchema, buildAnswerUser, CONVERSE_SYSTEM, CONVERSE_VERSION, type ContextExcerpt } from '../ai/prompts/answer.ts';
import { ProviderError } from '../ai/types.ts';
import type { Tx } from '../db/client.ts';
import { lifeChapters, memories, type MemoryRow } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { AppError } from '../errors.ts';
import { chunksFor, explain, retrieve, type Candidate } from '../search/retrieval.ts';
import { validateAnswer } from '../search/grounding.ts';
import { mergeFollowUp, parseQuery, type PreviousTurn } from '../search/query-parser.ts';
import { summarize } from './memory-views.ts';
import { searchVocabulary } from './people.ts';

export const INSUFFICIENT = 'Your archive doesn’t contain enough information to answer this.';
const QUERY_EMBED_TIMEOUT_MS = 6_000;

export interface SearchRequest {
  query: string;
  context: readonly SearchContextTurn[];
  limit: number;
  answer: boolean;
  removedChips: readonly string[];
}

export interface SearchRun {
  response: SearchResponseDto;
  /** Context excerpts by label, kept for conversations. */
  sourceIds: string[];
}

async function embedQuery(deps: AppDeps, ownerId: string, text: string): Promise<{ vector: Float32Array | null; state: SearchResponseDto['semanticSearch'] }> {
  if (!deps.ai.available('embeddings') || text.trim().length < 2) return { vector: null, state: deps.ai.available('embeddings') ? 'on' : 'off' };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), QUERY_EMBED_TIMEOUT_MS);
    });
    const result = await Promise.race([deps.ai.embed(ownerId, [text], 'query'), timeout]);
    if (result === 'timeout') return { vector: null, state: 'warming' };
    if (result === null) return { vector: null, state: 'off' };
    return { vector: result[0] ?? null, state: 'on' };
  } catch {
    return { vector: null, state: 'warming' };
  } finally {
    clearTimeout(timer);
  }
}

export async function interpret(tx: Tx, ownerId: string, query: string, context: readonly SearchContextTurn[], removedChips: readonly string[], today: string): Promise<SearchIntentDto> {
  const vocab = await searchVocabulary(tx, ownerId);
  const chapters = await tx
    .select({ id: lifeChapters.id, title: lifeChapters.title, startDate: lifeChapters.startDate, endDate: lifeChapters.endDate })
    .from(lifeChapters)
    .where(eq(lifeChapters.ownerId, ownerId));
  const intent = parseQuery(query, { ...vocab, chapters }, today, { removedChips });
  const last = context[context.length - 1];
  if (removedChips.includes('followup') || !last) return intent;
  // Context comes from the client; keep only IDs that belong to this person.
  const own = <T extends { id: string }>(list: readonly T[]) => new Set(list.map((x) => x.id));
  const peopleIds = own(vocab.people);
  const placeIds = own(vocab.places);
  const tagIds = own(vocab.tags);
  const chapterIds = own(chapters);
  const previous: PreviousTurn = {
    query: last.query,
    intent: {
      ...last.intent,
      personIds: last.intent.personIds.filter((i) => peopleIds.has(i)),
      placeIds: last.intent.placeIds.filter((i) => placeIds.has(i)),
      tagIds: last.intent.tagIds.filter((i) => tagIds.has(i)),
      chapterIds: last.intent.chapterIds.filter((i) => chapterIds.has(i)),
    },
  };
  return mergeFollowUp(intent, query, previous);
}

function orderCandidates(candidates: Candidate[], rowsById: Map<string, MemoryRow>, order: SearchIntentDto['order']): Candidate[] {
  if (order === 'relevance') return candidates;
  const dated = candidates.filter((c) => rowsById.get(c.memoryId)?.dateStart);
  const undated = candidates.filter((c) => !rowsById.get(c.memoryId)?.dateStart);
  dated.sort((a, b) => {
    const da = rowsById.get(a.memoryId)?.dateStart ?? '';
    const db = rowsById.get(b.memoryId)?.dateStart ?? '';
    return order === 'oldest' ? da.localeCompare(db) || b.score - a.score : db.localeCompare(da) || b.score - a.score;
  });
  return [...dated, ...undated];
}

export function extractiveAnswer(sources: readonly AnswerSourceDto[], intent: SearchIntentDto, notice: string | null): AnswerDto {
  if (sources.length === 0) return { mode: 'insufficient', sentences: [], sources: [], notice: `${INSUFFICIENT} I looked for ${intent.summary}.`, followUps: [], provider: null, model: null };
  const first = sources[0];
  const lead =
    intent.order === 'oldest' && first?.date.start
      ? `The earliest memory about ${intent.summary} in your archive is “${first.title}”, dated ${formatMemoryDate(first.date)}.`
      : `I found ${sources.length} ${sources.length === 1 ? 'memory' : 'memories'} that may answer this.`;
  return {
    mode: 'extractive',
    sentences: [
      { text: lead, citations: first ? [first.label] : [], basis: 'stated' },
      ...sources.slice(0, 5).map((s) => ({ text: `“${s.excerpt}” — ${s.title}, ${formatMemoryDate(s.date)}`, citations: [s.label], basis: 'stated' as const })),
    ],
    sources: [...sources],
    notice: [intent.order === 'oldest' ? 'Based on the dates saved in your archive.' : null, notice].filter(Boolean).join(' ') || null,
    followUps: [],
    provider: null,
    model: null,
  };
}

export interface AnswerOptions {
  conversation?: { history: { role: 'user' | 'assistant'; content: string }[] };
}

/**
 * Runs a search and, when asked, an answer. The caller's ID scopes every query; trashed memories,
 * other people's memories and content shared with the caller are never candidates (P10).
 */
export async function runSearch(deps: AppDeps, ownerId: string, req: SearchRequest, today: string, options: AnswerOptions = {}): Promise<SearchRun> {
  const intent = await withUserTx(deps.db, ownerId, (tx) => interpret(tx, ownerId, req.query, req.context, req.removedChips, today));
  const embedded = await embedQuery(deps, ownerId, intent.text || req.query);
  const model = deps.ai.embeddingModel();
  const built = await withUserTx(deps.db, ownerId, async (tx) => {
    const { candidates } = await retrieve(tx, {
      ownerId,
      intent,
      queryVector: embedded.vector,
      embeddingModel: model,
      today,
      includeLessons: intent.topics.includes('lessons'),
    });
    const relevant = candidates.filter((c) => c.relevant);
    const ids = relevant.slice(0, 60).map((c) => c.memoryId);
    const memoryRows = ids.length ? await tx.select().from(memories).where(and(eq(memories.ownerId, ownerId), inArray(memories.id, ids))) : [];
    const byId = new Map(memoryRows.map((m) => [m.id, m]));
    const ordered = orderCandidates(relevant.filter((c) => byId.has(c.memoryId)), byId, intent.order).slice(0, req.limit);
    const chunkRows = await chunksFor(
      tx,
      ownerId,
      ordered.map((c) => c.memoryId),
      embedded.vector,
      model,
    );
    const vocab = await searchVocabulary(tx, ownerId);
    const asked = [...vocab.people.filter((p) => intent.personIds.includes(p.id)), ...vocab.places.filter((p) => intent.placeIds.includes(p.id))];
    const names = {
      people: new Map(vocab.people.map((p) => [p.id, p.name])),
      places: new Map(vocab.places.map((p) => [p.id, p.name])),
      tags: new Map(vocab.tags.map((t) => [t.id, t.name])),
      mentions: [...new Set(asked.flatMap((e) => [e.name, ...e.aliases]).map(normalizeForMatch).filter(Boolean))],
    };
    const summaries = await summarize(
      tx,
      ownerId,
      ordered.map((c) => byId.get(c.memoryId)).filter((m): m is MemoryRow => m !== undefined),
    );
    const firstDatedId = ordered.find((c) => byId.get(c.memoryId)?.dateStart)?.memoryId;
    const results: (SearchResultDto & { context: string; aiExcluded: boolean })[] = ordered.map((c, i) => {
      const memory = summaries[i];
      if (!memory) throw new Error('summary missing');
      const ex = explain(c, chunkRows, intent, names, memory, { isFirstDated: c.memoryId === firstDatedId });
      return { memory, score: Math.round(c.score * 10_000) / 10_000, reasons: ex.reasons, excerpt: ex.excerpt, excerptSource: ex.excerptSource, context: ex.context, aiExcluded: byId.get(c.memoryId)?.aiExcluded ?? false };
    });
    return results;
  });

  let answer: AnswerDto | null = null;
  if (req.answer) {
    const sources: AnswerSourceDto[] = built.slice(0, 8).map((r, i) => ({
      label: `M${i + 1}`,
      memoryId: r.memory.id,
      title: r.memory.title,
      date: r.memory.date,
      kind: r.memory.kind,
      excerpt: r.excerpt,
      provenance: r.memory.provenance,
      reasons: r.reasons,
    }));
    if (built.length === 0) answer = extractiveAnswer([], intent, null);
    else answer = await answerFrom(deps, ownerId, req.query, intent, built, sources, options);
  }
  return {
    response: {
      intent,
      results: built.map((r) => ({ memory: r.memory, score: r.score, reasons: r.reasons, excerpt: r.excerpt, excerptSource: r.excerptSource })),
      answer,
      semanticSearch: embedded.state,
    },
    sourceIds: built.map((r) => r.memory.id),
  };
}

async function answerFrom(
  deps: AppDeps,
  ownerId: string,
  question: string,
  intent: SearchIntentDto,
  results: readonly (SearchResultDto & { context: string; aiExcluded: boolean })[],
  sources: AnswerSourceDto[],
  options: AnswerOptions,
): Promise<AnswerDto> {
  // Memories marked "Keep out of AI" can be results but never reach a provider (Req 23.7).
  const allowed = sources.filter((_s, i) => !results[i]?.aiExcluded);
  const canGenerate = deps.ai.available('generation') && (await deps.ai.allowed(ownerId, 'generation'));
  if (!canGenerate) {
    const why = deps.ai.available('generation') ? 'AI answers are off in your settings, so these are your matching memories.' : null;
    return extractiveAnswer(sources, intent, why);
  }
  if (allowed.length === 0) return extractiveAnswer(sources, intent, 'These memories are marked “Keep out of AI”, so no AI summary was made.');
  const excerpts: ContextExcerpt[] = allowed.map((s) => {
    const r = results[sources.indexOf(s)];
    return {
      label: s.label,
      title: s.title,
      date: formatMemoryDate(s.date),
      kind: KIND_LABELS[s.kind],
      provenance: s.provenance.map((p) => PROVENANCE_LABELS[p]).join(', ') || 'Written by you',
      text: clipText(r?.context ?? s.excerpt, 700),
    };
  });
  try {
    const { data, provider, model } = await deps.ai.generate(ownerId, options.conversation ? 'converse' : 'answer', {
      system: options.conversation ? CONVERSE_SYSTEM : ANSWER_SYSTEM,
      user: buildAnswerUser(question, excerpts, options.conversation?.history ?? []),
      schema: answerSchema,
      schemaName: 'grounded_answer',
      maxOutputTokens: 4_000,
      temperature: 0.1,
    });
    const validated = validateAnswer(data, new Map(excerpts.map((e) => [e.label, e.text])));
    if (validated.fallback) return extractiveAnswer(sources, intent, 'The AI summary couldn’t be checked against your memories, so here they are directly.');
    if (validated.insufficient) {
      return { mode: 'insufficient', sentences: [], sources, notice: `${INSUFFICIENT} These memories came closest to ${intent.summary}.`, followUps: validated.followUps, provider, model };
    }
    const citedLabels = new Set(validated.sentences.flatMap((s) => s.citations));
    return {
      mode: 'ai',
      sentences: validated.sentences,
      sources: sources.filter((s) => citedLabels.has(s.label)).concat(sources.filter((s) => !citedLabels.has(s.label))),
      notice: null,
      followUps: validated.followUps,
      provider,
      model,
    };
  } catch (error) {
    if (error instanceof AppError && (error.code === 'QUOTA_EXCEEDED' || error.code === 'CONSENT_REQUIRED')) {
      return extractiveAnswer(sources, intent, error.publicMessage);
    }
    const reason = error instanceof ProviderError && error.code === 'TIMEOUT' ? 'The AI service took too long to answer' : 'The AI service didn’t answer';
    deps.logger.warn({ err: error instanceof ProviderError ? error.code : 'unknown' }, 'answer generation failed; using extractive answer');
    // Req 30.6: on provider failure or timeout, answer from the memories directly and say why.
    return extractiveAnswer(sources, intent, `${reason}, so here are your matching memories instead.`);
  }
}

export { ANSWER_VERSION, CONVERSE_VERSION };
