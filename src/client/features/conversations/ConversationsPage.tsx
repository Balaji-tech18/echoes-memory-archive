// Memory Conversations (Req 30, 31): talk with your archive. Echoes speaks only as itself, answers
// from your memories with sources, labels every reply as AI or not, and declines to impersonate
// anyone. Threads can be renamed and deleted.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { MessageSquarePlus, Pencil, Send, Trash2 } from 'lucide-react';
import type { ConversationDetailDto, ConversationMessageDto, ConversationSummaryDto } from '#shared/api-types.ts';
import { LIMITS } from '#shared/limits.ts';
import { api, ApiError, errorMessage } from '../../api/client.ts';
import { keys, useCapabilities, useConsents, useConversation, useConversations } from '../../api/queries.ts';
import { Button } from '../../components/ui/Button.tsx';
import { cn } from '../../components/ui/cn.ts';
import { ConfirmDialog, ModalDialog } from '../../components/ui/Dialog.tsx';
import { EchoMark, Notice, Skeleton } from '../../components/ui/Feedback.tsx';
import { TextField } from '../../components/ui/Field.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { AnswerPanel, answerHeading } from '../../components/search/AnswerPanel.tsx';
import { formatTimestamp } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/hooks.ts';

const STARTERS = ['What life lessons did I save?', 'Show me memories involving my family', 'What happened in 1998?', 'Tell me about the trip I recorded'];

function Message({ m }: { m: ConversationMessageDto }) {
  if (m.role === 'user') {
    return (
      <li className="flex justify-end">
        <div className="max-w-[85%] rounded-card rounded-br-sm bg-midnight-800 px-4 py-3 text-lg text-ivory-100">
          <span className="sr-only">You asked: </span>
          {m.content}
        </div>
      </li>
    );
  }
  return (
    <li className="max-w-full">
      <div className="rounded-card border border-midnight-800 bg-midnight-900 p-4 sm:p-5">
        <p className="mb-3 flex items-center gap-2 font-mono text-xs uppercase tracking-[0.14em] text-mist-300">
          <EchoMark className="size-5 text-gold-300" /> Echoes
        </p>
        {m.redacted ? (
          <p className="text-base text-mist-300">This answer mentioned a memory that has since been deleted, so its text was removed.</p>
        ) : m.answer ? (
          <AnswerPanel answer={m.answer} dark />
        ) : (
          <p className="whitespace-pre-wrap text-base text-ivory-100">{m.content}</p>
        )}
      </div>
    </li>
  );
}

function Thread({ id, pending }: { id: string; pending: string | null }) {
  const query = useConversation(id);
  const end = useRef<HTMLDivElement>(null);
  const count = query.data?.messages.length ?? 0;
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [count, pending]);
  if (query.isPending) {
    return (
      <div role="status" aria-label="Loading the conversation" className="space-y-4">
        <Skeleton dark className="h-16" />
        <Skeleton dark className="h-40" />
      </div>
    );
  }
  if (query.isError) {
    return <Notice tone="danger">{query.error instanceof ApiError && query.error.status === 404 ? 'This conversation doesn’t exist anymore.' : errorMessage(query.error)}</Notice>;
  }
  return (
    <>
      <ol aria-label="Messages" className="space-y-5">
        {query.data.messages.map((m) => (
          <Message key={m.id} m={m} />
        ))}
      </ol>
      <div ref={end} />
    </>
  );
}

export default function ConversationsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { announce, toast } = useAnnouncer();
  const list = useConversations();
  const caps = useCapabilities();
  const consents = useConsents();
  const current = list.data?.find((c) => c.id === id);
  useDocumentTitle(current?.title || 'Conversations');
  const [text, setText] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const aiOn = !!caps.data?.generation.available && !!consents.data?.consents.ai_generation?.granted;

  const send = async (content: string) => {
    const message = content.trim();
    if (!message || pending) return;
    setPending(message);
    setError(null);
    try {
      let conversationId = id;
      if (!conversationId) {
        const created = await api<ConversationSummaryDto>('/api/conversations', { method: 'POST', json: { title: '' } });
        conversationId = created.id;
      }
      const reply = await api<{ user: ConversationMessageDto; assistant: ConversationMessageDto }>(`/api/conversations/${conversationId}/messages`, { method: 'POST', json: { content: message } });
      qc.setQueryData<ConversationDetailDto>(keys.conversation(conversationId), (old) => (old ? { ...old, messages: [...old.messages, reply.user, reply.assistant] } : old));
      void qc.invalidateQueries({ queryKey: keys.conversations });
      void qc.invalidateQueries({ queryKey: keys.conversation(conversationId) });
      setText('');
      const a = reply.assistant.answer;
      announce(`Echoes replied. ${a ? answerHeading(a).text + '. ' : ''}${a?.lead ?? ''}`);
      if (!id) void navigate(`/conversations/${conversationId}`);
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'RATE_LIMITED' ? 'You’ve sent a lot of messages in the last minute. Please wait a moment.' : errorMessage(e));
    } finally {
      setPending(null);
      input.current?.focus();
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(text);
  };

  const rename = async () => {
    if (!id || !title.trim()) return;
    setBusy(true);
    try {
      await api(`/api/conversations/${id}`, { method: 'PATCH', json: { title: title.trim() } });
      void qc.invalidateQueries({ queryKey: keys.conversations });
      void qc.invalidateQueries({ queryKey: keys.conversation(id) });
      toast('Conversation renamed.');
      setRenaming(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!id) return;
    setBusy(true);
    try {
      await api(`/api/conversations/${id}`, { method: 'DELETE' });
      qc.removeQueries({ queryKey: keys.conversation(id) });
      void qc.invalidateQueries({ queryKey: keys.conversations });
      toast('The conversation and all its messages were deleted.');
      void navigate('/conversations');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setDeleting(false);
    }
  };

  return (
    <div className="theme-dark -mx-4 rounded-none bg-midnight-950 px-4 py-6 sm:mx-0 sm:rounded-card sm:p-6 lg:p-8">
      <div className="grid gap-8 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside aria-label="Your conversations" className="space-y-4">
          <Button variant="dark" className="w-full" onPress={() => void navigate('/conversations')} icon={<MessageSquarePlus aria-hidden="true" className="size-5" />}>
            New conversation
          </Button>
          {list.isPending ? (
            <Skeleton dark className="h-24" />
          ) : (list.data ?? []).length === 0 ? (
            <p className="text-base text-mist-300">Your conversations will be listed here.</p>
          ) : (
            <ul className="space-y-1">
              {(list.data ?? []).map((c) => (
                <li key={c.id}>
                  <NavLink to={`/conversations/${c.id}`} className={({ isActive }) => cn('block rounded-input px-3 py-2 outline-none focus-visible:outline-2 focus-visible:outline-gold-300', isActive ? 'bg-midnight-800 text-gold-300' : 'text-ivory-100 hover:bg-midnight-900')}>
                    <span className="line-clamp-2 text-base">{c.title || 'Untitled conversation'}</span>
                    <span className="block text-sm text-mist-300">
                      {formatTimestamp(c.updatedAt)} · {c.messageCount} {c.messageCount === 1 ? 'message' : 'messages'}
                    </span>
                  </NavLink>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section aria-labelledby="thread-heading" className="flex min-h-[60dvh] min-w-0 flex-col">
          <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.16em] text-gold-300">Memory conversations</p>
              <h1 id="thread-heading" className="mt-2 font-display text-2xl text-ivory-100 md:text-3xl">
                {id ? current?.title || 'Conversation' : 'Talk with your archive'}
              </h1>
            </div>
            {id && (
              <div className="flex gap-2">
                <Button
                  variant="onDark"
                  size="sm"
                  onPress={() => {
                    setTitle(current?.title ?? '');
                    setRenaming(true);
                  }}
                  icon={<Pencil aria-hidden="true" className="size-4" />}
                >
                  Rename
                </Button>
                <Button variant="onDark" size="sm" onPress={() => setDeleting(true)} icon={<Trash2 aria-hidden="true" className="size-4" />}>
                  Delete
                </Button>
              </div>
            )}
          </div>

          <div className="flex-1 space-y-5">
            {!id && (
              <div className="space-y-5">
                <p className="max-w-2xl text-lg text-mist-300">
                  Ask about your memories in your own words. Echoes answers only from what you’ve saved, shows where each answer came from, and never speaks as anyone else. People are always described, never imitated.
                </p>
                <p className="text-base text-mist-300">{aiOn ? 'Answers are summarized by AI from your matching memories, and labeled that way.' : 'AI answers are off, so replies list your matching memories directly, without AI.'}</p>
                <div>
                  <h2 className="mb-3 font-mono text-xs uppercase tracking-[0.14em] text-mist-300">Start with</h2>
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {STARTERS.map((q) => (
                      <li key={q}>
                        <button type="button" disabled={!!pending} onClick={() => void send(q)} className="min-h-14 w-full rounded-card border border-midnight-800 bg-midnight-900 px-4 py-3 text-left font-display text-lg text-ivory-100 outline-none hover:border-gold-300 focus-visible:outline-2 focus-visible:outline-gold-300 disabled:opacity-60">
                          {q}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
            {id && <Thread key={id} id={id} pending={pending} />}
            {pending && (
              <ol aria-label="Sending" className="space-y-5">
                <li className="flex justify-end">
                  <div className="max-w-[85%] rounded-card rounded-br-sm bg-midnight-800 px-4 py-3 text-lg text-ivory-100">{pending}</div>
                </li>
                <li role="status" className="flex items-center gap-3 text-base text-mist-300">
                  <EchoMark className="size-6 text-gold-300" animated />
                  Echoes is looking through your memories…
                </li>
              </ol>
            )}
          </div>

          {error && (
            <Notice tone="danger" className="mt-4">
              {error}
            </Notice>
          )}
          <form onSubmit={submit} className="sticky bottom-20 mt-6 rounded-card border border-midnight-800 bg-midnight-900 p-3 md:bottom-4">
            <label htmlFor="message" className="sr-only">
              Ask about your memories
            </label>
            <div className="flex items-end gap-3">
              <textarea
                id="message"
                ref={input}
                rows={2}
                value={text}
                maxLength={LIMITS.searchQuery.max}
                placeholder="Ask about your memories…"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send(text);
                  }
                }}
                className="min-h-14 flex-1 resize-y rounded-input border border-mist-300 bg-midnight-950 px-3 py-2 text-lg text-ivory-100 placeholder:text-mist-300 outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-gold-300"
              />
              <Button type="submit" variant="dark" size="lg" isDisabled={!text.trim() || !!pending} icon={<Send aria-hidden="true" className="size-5" />}>
                Ask
              </Button>
            </div>
            <p className="mt-2 text-sm text-mist-300">Press Enter to send, Shift + Enter for a new line.</p>
          </form>
        </section>
      </div>

      <ModalDialog isOpen={renaming} onOpenChange={setRenaming} title="Rename this conversation">
        <div className="space-y-4">
          <TextField label="Title" value={title} onChange={setTitle} maxLength={LIMITS.conversationTitle.max} isRequired />
          <div className="flex gap-3">
            <Button onPress={() => void rename()} isDisabled={busy || !title.trim()}>
              Save
            </Button>
            <Button variant="secondary" onPress={() => setRenaming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      </ModalDialog>
      <ConfirmDialog isOpen={deleting} onOpenChange={setDeleting} title={`Delete “${current?.title || 'this conversation'}”?`} confirmLabel="Delete the conversation" destructive isPending={busy} onConfirm={() => void remove()}>
        <p>This deletes the conversation and every message in it. Your memories aren’t affected.</p>
      </ConfirmDialog>
    </div>
  );
}
