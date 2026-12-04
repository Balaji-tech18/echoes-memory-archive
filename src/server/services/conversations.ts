// Memory Conversations (design.md §12, Req 30–31). A conversational interface to the archive, not a
// simulation of anyone: Echoes speaks only as itself, refers to people in the third person, quotes
// only verbatim text, and refuses to impersonate. Every answer keeps references to its sources.
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { AnswerDto, ConversationDetailDto, ConversationMessageDto, ConversationSummaryDto, SearchIntentDto } from '#shared/api-types.ts';
import type { SearchContextTurn } from '#shared/schemas.ts';
import { clipText } from '#shared/text/normalize.ts';
import { rows } from '../db/client.ts';
import { conversationMessages, conversations, messageSources } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';
import type { AppDeps } from '../deps.ts';
import { notFound } from '../errors.ts';
import { detectImpersonation } from '../search/grounding.ts';
import { parseQuery } from '../search/query-parser.ts';
import { CONVERSE_VERSION, extractiveAnswer, runSearch } from './search.ts';
import { searchVocabulary } from './people.ts';

const CONTEXT_MESSAGES = 6;

function messageDto(m: typeof conversationMessages.$inferSelect): ConversationMessageDto {
  return {
    id: m.id,
    role: m.role,
    content: m.content,
    answer: m.redactedAt ? null : ((m.payload as AnswerDto | null) ?? null),
    redacted: m.redactedAt !== null,
    createdAt: m.createdAt.toISOString(),
  };
}

export async function listConversations(deps: AppDeps, ownerId: string): Promise<ConversationSummaryDto[]> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const list = await rows<{ id: string; title: string; created_at: string; updated_at: string; n: number }>(
      tx,
      sql`select c.id, c.title, to_json(c.created_at)#>>'{}' as created_at, to_json(c.updated_at)#>>'{}' as updated_at, count(m.id)::int as n
          from conversations c left join conversation_messages m on m.conversation_id = c.id and m.owner_id = ${ownerId}
          where c.owner_id = ${ownerId} group by c.id order by c.updated_at desc limit 200`,
    );
    return list.map((c) => ({ id: c.id, title: c.title || 'New conversation', createdAt: new Date(c.created_at).toISOString(), updatedAt: new Date(c.updated_at).toISOString(), messageCount: c.n }));
  });
}

export async function createConversation(deps: AppDeps, ownerId: string, title: string): Promise<ConversationSummaryDto> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const [row] = await tx.insert(conversations).values({ ownerId, title }).returning();
    if (!row) throw new Error('insert returned nothing');
    return { id: row.id, title: row.title || 'New conversation', createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), messageCount: 0 };
  });
}

export async function getConversation(deps: AppDeps, ownerId: string, conversationId: string): Promise<ConversationDetailDto> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const [c] = await tx
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.ownerId, ownerId)));
    if (!c) throw notFound('that conversation');
    const messages = await tx
      .select()
      .from(conversationMessages)
      .where(and(eq(conversationMessages.ownerId, ownerId), eq(conversationMessages.conversationId, conversationId)))
      .orderBy(asc(conversationMessages.createdAt));
    return {
      id: c.id,
      title: c.title || 'New conversation',
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      messageCount: messages.length,
      messages: messages.map(messageDto),
    };
  });
}

export async function renameConversation(deps: AppDeps, ownerId: string, conversationId: string, title: string): Promise<ConversationSummaryDto> {
  return withUserTx(deps.db, ownerId, async (tx) => {
    const [row] = await tx
      .update(conversations)
      .set({ title, updatedAt: deps.clock.now() })
      .where(and(eq(conversations.id, conversationId), eq(conversations.ownerId, ownerId)))
      .returning();
    if (!row) throw notFound('that conversation');
    return { id: row.id, title: row.title, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), messageCount: 0 };
  });
}

/** Deleting a conversation deletes all its messages (Req 30.5). */
export async function deleteConversation(deps: AppDeps, ownerId: string, conversationId: string): Promise<void> {
  await withUserTx(deps.db, ownerId, async (tx) => {
    const deleted = await tx
      .delete(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.ownerId, ownerId)))
      .returning({ id: conversations.id });
    if (deleted.length === 0) throw notFound('that conversation');
  });
}

function refusalLead(name: string | null): string {
  const who = name ?? 'anyone';
  // The passages come from the owner's memories, so they are offered as that, not as the person's own words.
  return `I can’t speak as ${who}. Echoes never imitates real people, living or deceased, or puts words in their mouths. Here is what you saved about ${name ?? 'them'}, quoted from your memories:`;
}

/**
 * Answers one message (Req 30.2): the user message is stored, the archive is searched with the
 * thread's recent context, and the reply is stored with its sources.
 */
export async function sendMessage(deps: AppDeps, ownerId: string, conversationId: string, content: string, today: string): Promise<{ user: ConversationMessageDto; assistant: ConversationMessageDto }> {
  const prepared = await withUserTx(deps.db, ownerId, async (tx) => {
    const [c] = await tx
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.ownerId, ownerId)));
    if (!c) throw notFound('that conversation');
    const recent = await tx
      .select()
      .from(conversationMessages)
      .where(and(eq(conversationMessages.ownerId, ownerId), eq(conversationMessages.conversationId, conversationId)))
      .orderBy(desc(conversationMessages.createdAt))
      .limit(CONTEXT_MESSAGES);
    const [userMessage] = await tx.insert(conversationMessages).values({ ownerId, conversationId, role: 'user', content }).returning();
    if (!userMessage) throw new Error('insert returned nothing');
    const vocab = await searchVocabulary(tx, ownerId);
    return { conversation: c, recent: recent.reverse(), userMessage, vocab };
  });

  const history = prepared.recent.map((m) => ({ role: m.role, content: clipText(m.redactedAt ? '(an answer about a deleted memory)' : m.content, 600) }));
  const previousTurns: SearchContextTurn[] = prepared.recent
    .filter((m) => m.role === 'user' && m.interpretation)
    .slice(-3)
    .map((m) => {
      const i = m.interpretation as SearchIntentDto;
      return {
        query: m.content.slice(0, 500),
        intent: { kinds: i.kinds, personIds: i.personIds, placeIds: i.placeIds, tagIds: i.tagIds, chapterIds: i.chapterIds, dateRange: i.dateRange, summary: i.summary },
      };
    });

  let answer: AnswerDto;
  let intent: SearchIntentDto;
  let assistantContent: string;
  const impersonation = detectImpersonation(content);
  if (impersonation.matched) {
    // Refuse first, then offer the person's saved memories and quotes with sources (Req 31.2).
    const parsed = parseQuery(content, { ...prepared.vocab, chapters: [] }, today);
    const named = parsed.personIds.length ? (prepared.vocab.people.find((p) => p.id === parsed.personIds[0])?.name ?? null) : null;
    const personName = named ?? impersonation.who?.replace(/^(my|our)\s+/i, 'your ') ?? null;
    const search = await runSearch(deps, ownerId, { query: named ?? impersonation.who ?? content, context: [], limit: 6, answer: false, removedChips: [] }, today);
    intent = search.response.intent;
    const sources = search.response.results.slice(0, 6).map((r, i) => ({
      label: `M${i + 1}`,
      memoryId: r.memory.id,
      title: r.memory.title,
      date: r.memory.date,
      kind: r.memory.kind,
      excerpt: r.excerpt,
      provenance: r.memory.provenance,
      reasons: r.reasons,
    }));
    const listed = extractiveAnswer(sources, intent, null);
    answer = { ...listed, mode: 'refusal', lead: refusalLead(personName), sentences: listed.sentences.slice(1), notice: sources.length ? null : 'No saved memories about them were found.' };
    assistantContent = [answer.lead, ...answer.sentences.map((s) => s.text)].join('\n');
  } else {
    const search = await runSearch(deps, ownerId, { query: content, context: previousTurns, limit: 8, answer: true, removedChips: [] }, today, { conversation: { history } });
    intent = search.response.intent;
    const base = search.response.answer ?? extractiveAnswer([], intent, null);
    const n = search.response.results.length;
    const lead = n === 0 ? null : `I found ${n} ${n === 1 ? 'memory' : 'memories'} about ${intent.summary}.`;
    answer = { ...base, lead };
    assistantContent = [lead, ...base.sentences.map((s) => s.text), base.notice].filter(Boolean).join('\n');
  }

  const stored = await withUserTx(deps.db, ownerId, async (tx) => {
    await tx
      .update(conversationMessages)
      .set({ interpretation: intent })
      .where(and(eq(conversationMessages.id, prepared.userMessage.id), eq(conversationMessages.ownerId, ownerId)));
    const [assistant] = await tx
      .insert(conversationMessages)
      .values({
        ownerId,
        conversationId,
        role: 'assistant',
        content: assistantContent.slice(0, 20_000),
        answerMode: answer.mode,
        payload: answer,
        interpretation: intent,
        provider: answer.provider,
        model: answer.model,
        promptVersion: answer.mode === 'ai' ? CONVERSE_VERSION : null,
      })
      .returning();
    if (!assistant) throw new Error('insert returned nothing');
    // Sources that still exist get a row; deleting one later redacts this answer (Req 12.2).
    const existing = answer.sources.length
      ? await rows<{ id: string }>(tx, sql`select id from memories where owner_id = ${ownerId} and id in (${sql.join(answer.sources.map((s) => sql`${s.memoryId}::uuid`), sql`, `)})`)
      : [];
    const ok = new Set(existing.map((e) => e.id));
    const sourceRows = answer.sources
      .filter((s) => ok.has(s.memoryId))
      .map((s, i) => ({ messageId: assistant.id, memoryId: s.memoryId, ownerId, label: s.label, rank: i + 1, excerpt: s.excerpt.slice(0, 1_000), reasons: s.reasons }));
    if (sourceRows.length) await tx.insert(messageSources).values(sourceRows).onConflictDoNothing();
    const title = prepared.conversation.title || clipText(content, 60);
    await tx
      .update(conversations)
      .set({ title, updatedAt: deps.clock.now() })
      .where(and(eq(conversations.id, conversationId), eq(conversations.ownerId, ownerId)));
    const [userRow] = await tx.select().from(conversationMessages).where(and(eq(conversationMessages.id, prepared.userMessage.id), eq(conversationMessages.ownerId, ownerId)));
    return { user: userRow ?? prepared.userMessage, assistant };
  });
  return { user: messageDto(stored.user), assistant: messageDto(stored.assistant) };
}
