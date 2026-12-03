// Echo Search (Req 21–25): ask in your own words, see how Echoes understood the question as
// removable chips, read a grounded answer with citations, and open each result at the passage that
// matched. Follow-up questions keep the last three questions as context until a new search starts.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { BookOpen, RotateCcw, Search, X } from 'lucide-react';
import type { InterpretationChip, SearchResponseDto, SearchResultDto } from '#shared/api-types.ts';
import { LIMITS } from '#shared/limits.ts';
import type { SearchContextTurn } from '#shared/schemas.ts';
import { KIND_LABELS } from '#shared/vocab.ts';
import { api, ApiError, errorMessage, mediaUrl } from '../../api/client.ts';
import { Button } from '../../components/ui/Button.tsx';
import { cn } from '../../components/ui/cn.ts';
import { EmptyState, Notice, PageHeader, Skeleton } from '../../components/ui/Feedback.tsx';
import { Checkbox } from '../../components/ui/Field.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { KindIcon } from '../../components/memory/KindIcon.tsx';
import { ProvenanceBadge } from '../../components/memory/Provenance.tsx';
import { AnswerPanel, memoryLink } from '../../components/search/AnswerPanel.tsx';
import { dateLabelShort, plural } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/hooks.ts';

const EXAMPLES = ['When did I visit Chennai for the first time?', 'Find the photographs of my old school', 'What did Amma say about patience?', 'Voice recordings from the 1990s'];
const CONTEXT_KEY = 'echoes-search-context';

interface Turn {
  query: string;
  response: SearchResponseDto;
}

function toContext(t: Turn): SearchContextTurn {
  const i = t.response.intent;
  return { query: t.query, intent: { kinds: i.kinds, personIds: i.personIds, placeIds: i.placeIds, tagIds: i.tagIds, chapterIds: i.chapterIds, dateRange: i.dateRange, summary: i.summary } };
}

function readContext(): SearchContextTurn[] {
  try {
    const raw = sessionStorage.getItem(CONTEXT_KEY);
    return raw ? (JSON.parse(raw) as SearchContextTurn[]).slice(-3) : [];
  } catch {
    return [];
  }
}

function ResultCard({ result, selected, onSelect, selecting }: { result: SearchResultDto; selected: boolean; onSelect: (v: boolean) => void; selecting: boolean }) {
  const m = result.memory;
  const thumb = m.cover?.mediaType === 'image' && m.cover.hasThumb ? mediaUrl(m.cover.assetId, 'thumb') : null;
  return (
    <li className="memory-card relative flex flex-col gap-4 rounded-card border border-parchment-300 bg-parchment-100 p-4 shadow-soft focus-within:shadow-lifted sm:flex-row">
      <div className="shrink-0">
        {thumb ? (
          <img src={thumb} alt={m.cover?.altText ?? ''} loading="lazy" className="restore size-24 rounded-photo object-cover" />
        ) : (
          <span className="flex size-24 items-center justify-center rounded-input bg-parchment-200 text-amber-700">
            <KindIcon kind={m.kind} className="size-8" />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-mono text-xs uppercase tracking-[0.12em] text-ink-700">
          {KIND_LABELS[m.kind]} · {dateLabelShort(m.date)}
        </p>
        <h3 className="mt-1 font-display text-lg text-ink-900">
          <Link to={memoryLink({ memoryId: m.id, excerpt: result.excerpt })} className="outline-none after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:underline">
            {m.title}
          </Link>
        </h3>
        {result.excerpt && (
          <p className="mt-1 text-base text-ink-700">
            <span className="font-display italic">“{result.excerpt}”</span> <span className="text-sm">— from {result.excerptSource}</span>
          </p>
        )}
        <ul aria-label="Why it matched" className="mt-2 flex flex-wrap gap-1.5">
          {result.reasons.map((r) => (
            <li key={r} className="rounded-full bg-ivory-50 px-2.5 py-0.5 text-sm text-ink-900 ring-1 ring-parchment-300">
              {r}
            </li>
          ))}
        </ul>
        {m.provenance.some((p) => p === 'sample' || p.startsWith('ai')) && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {m.provenance
              .filter((p) => p === 'sample' || p.startsWith('ai'))
              .map((p) => (
                <ProvenanceBadge key={p} provenance={p} />
              ))}
          </div>
        )}
      </div>
      {selecting && (
        <div className="relative z-10 self-start">
          <Checkbox isSelected={selected} onChange={onSelect}>
            <span className="sr-only">Select “{m.title}” for a storybook</span>
            <span aria-hidden="true">Select</span>
          </Checkbox>
        </div>
      )}
    </li>
  );
}

export default function SearchPage() {
  useDocumentTitle('Echo Search');
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { announce } = useAnnouncer();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(params.get('q') ?? '');
  const [turn, setTurn] = useState<Turn | null>(null);
  const [context, setContext] = useState<SearchContextTurn[]>(readContext);
  const [removed, setRemoved] = useState<string[]>([]);
  const [limit, setLimit] = useState<number>(LIMITS.searchResults.default);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const ran = useRef<string | null>(null);

  const run = async (query: string, opts: { removedChips?: string[]; limit?: number; contextTurns?: SearchContextTurn[]; keepAnswer?: boolean } = {}) => {
    const q = query.trim();
    if (!q) return;
    setBusy(true);
    setError(null);
    const removedChips = opts.removedChips ?? [];
    const contextTurns = opts.contextTurns ?? context;
    try {
      const response = await api<SearchResponseDto>('/api/search', {
        method: 'POST',
        json: { query: q, context: contextTurns, limit: opts.limit ?? LIMITS.searchResults.default, answer: !opts.keepAnswer, removedChips },
      });
      const next: Turn = { query: q, response: opts.keepAnswer && turn ? { ...response, answer: turn.response.answer } : response };
      setTurn(next);
      setRemoved(removedChips);
      setLimit(opts.limit ?? LIMITS.searchResults.default);
      // The context keeps the last three questions (Req 24.1). A refinement of the current question
      // was sent without its own turn, so it replaces that turn instead of adding a new one.
      const nextContext = [...contextTurns, toContext(next)].slice(-3);
      setContext(nextContext);
      sessionStorage.setItem(CONTEXT_KEY, JSON.stringify(nextContext));
      ran.current = q;
      if (params.get('q') !== q) setParams({ q }, { replace: true });
      announce(response.results.length ? `${plural(response.results.length, 'memory', 'memories')} found.` : 'No memories matched.');
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'RATE_LIMITED' ? 'You’ve searched a lot in the last minute. Please wait a moment and try again.' : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // A question in the address (a bookmark, a reload or the browser's Back button) runs on arrival.
  // Searches started on this page record their question first, so they don't run twice.
  const initial = params.get('q');
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  useEffect(() => {
    if (!initial || ran.current === initial) return;
    const timer = setTimeout(() => {
      ran.current = initial;
      setText(initial);
      void runRef.current(initial, { contextTurns: [] });
    }, 0);
    return () => clearTimeout(timer);
  }, [initial]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(text);
  };
  const newSearch = () => {
    setContext([]);
    sessionStorage.removeItem(CONTEXT_KEY);
    setTurn(null);
    setText('');
    setRemoved([]);
    setSelected([]);
    ran.current = null;
    setParams({}, { replace: true });
    announce('Started a new search. Earlier questions are forgotten.');
    inputRef.current?.focus();
  };
  const removeChip = (chip: InterpretationChip) => {
    if (!turn) return;
    void run(turn.query, { removedChips: [...removed, chip.id], contextTurns: context.slice(0, -1) });
  };
  const followUp = (q: string) => {
    setText(q);
    void run(q);
  };

  const response = turn?.response;
  const chips = response?.intent.chips ?? [];

  return (
    <div>
      <PageHeader eyebrow="Echo Search" title="Ask your archive" description="Ask the way you’d ask a friend who knows your memories: “When did I first visit Chennai?” Echoes shows how it understood you, and why each memory matched." />

      <form role="search" onSubmit={submit} className="mb-6 space-y-3 rounded-card border border-parchment-300 bg-parchment-100 p-4 sm:p-5">
        <label htmlFor="search-q" className="block text-sm font-semibold text-ink-900">
          Your question or keywords
        </label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <textarea
            id="search-q"
            ref={inputRef}
            rows={2}
            value={text}
            maxLength={LIMITS.searchQuery.max}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void run(text);
              }
            }}
            className="min-h-14 flex-1 resize-y rounded-input border border-ink-500 bg-ivory-50 px-3 py-2 text-lg text-ink-900 outline-none focus-visible:border-amber-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-700"
          />
          <div className="flex gap-2 sm:flex-col">
            <Button type="submit" size="lg" isDisabled={busy || !text.trim()} icon={<Search aria-hidden="true" className="size-5" />}>
              {busy ? 'Searching…' : 'Search'}
            </Button>
            {(turn || context.length > 0) && (
              <Button variant="quiet" onPress={newSearch} icon={<RotateCcw aria-hidden="true" className="size-4" />}>
                New search
              </Button>
            )}
          </div>
        </div>
        {!turn && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-ink-700">Try:</span>
            {EXAMPLES.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => {
                  setText(q);
                  void run(q, { contextTurns: [] });
                }}
                className="min-h-11 rounded-full border border-ink-500 bg-ivory-50 px-4 text-sm text-ink-900 outline-none hover:bg-parchment-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700"
              >
                {q}
              </button>
            ))}
          </div>
        )}
        {context.length > 0 && turn && <p className="text-sm text-ink-700">Follow-up questions use {context.length === 1 ? 'your last question' : `your last ${Math.min(context.length, 3)} questions`} as context. Choose “New search” to start fresh.</p>}
      </form>

      {error && (
        <Notice tone="danger" className="mb-6">
          {error}
        </Notice>
      )}

      {busy && !response && (
        <div role="status" aria-label="Searching" className="space-y-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      )}

      {response && (
        <div className={cn('space-y-8', busy && 'opacity-60')} aria-busy={busy}>
          <section aria-label="How Echoes understood your question" className="space-y-2">
            <p className="text-base text-ink-900">
              Looking for <strong>{response.intent.summary || `“${turn?.query}”`}</strong>
            </p>
            {chips.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label="Interpreted filters. Remove one to search without it.">
                {chips.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => removeChip(c)}
                      className={cn(
                        'flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700',
                        c.kind === 'followup' ? 'border border-dashed border-ink-500 bg-ivory-50 text-ink-900' : 'bg-ink-900 text-ivory-50',
                      )}
                    >
                      {c.label}
                      <X aria-hidden="true" className="size-4" />
                      <span className="sr-only">(remove)</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {response.intent.unmatchedChapterWords.length > 0 && <p className="text-sm text-ink-700">You don’t have a life chapter called “{response.intent.unmatchedChapterWords.join(' ')}”, so it was searched as words.</p>}
            {response.semanticSearch === 'off' && <p className="text-sm text-ink-700">Meaning-based search is off on this server, so results come from words, names, dates and details.</p>}
            {response.semanticSearch === 'warming' && <p className="text-sm text-ink-700">Meaning-based search is still starting up; these results use words, names, dates and details.</p>}
          </section>

          {response.answer && (
            <section aria-labelledby="answer-heading" className="rounded-card border border-parchment-300 bg-ivory-50 p-5 shadow-soft sm:p-6">
              <h2 id="answer-heading" className="sr-only">
                Answer
              </h2>
              <AnswerPanel answer={response.answer} onFollowUp={followUp} showSources={response.answer.mode === 'ai'} />
            </section>
          )}

          <section aria-labelledby="results-heading">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 id="results-heading" className="font-display text-xl text-ink-900">
                {response.results.length ? `${plural(response.results.length, 'matching memory', 'matching memories')}` : 'No matching memories'}
              </h2>
              {response.results.length > 0 && (
                <Button
                  variant={selecting ? 'primary' : 'secondary'}
                  size="sm"
                  onPress={() => {
                    setSelecting((v) => !v);
                    setSelected([]);
                  }}
                  icon={<BookOpen aria-hidden="true" className="size-4" />}
                >
                  {selecting ? 'Done selecting' : 'Select for a storybook'}
                </Button>
              )}
            </div>
            {selecting && (
              <div className="sticky top-2 z-20 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-card bg-ink-900 px-4 py-3 text-ivory-50 shadow-lifted" role="region" aria-label="Selection">
                <span aria-live="polite">{selected.length === 0 ? 'Choose memories to gather into a storybook.' : `${plural(selected.length, 'memory', 'memories')} selected.`}</span>
                <Button variant="dark" size="sm" isDisabled={selected.length === 0} onPress={() => void navigate(`/storybooks?new=1&memoryIds=${selected.join(',')}`)}>
                  Make a storybook
                </Button>
              </div>
            )}
            {response.results.length === 0 ? (
              <EmptyState title="Nothing in your archive matched" action={<Button onPress={newSearch}>Start a new search</Button>}>
                Try fewer words, a name you’ve saved, or a year. Remove a filter above to widen the search.
              </EmptyState>
            ) : (
              <ol className="space-y-3">
                {response.results.map((r) => (
                  <ResultCard key={r.memory.id} result={r} selecting={selecting} selected={selected.includes(r.memory.id)} onSelect={(v) => setSelected((s) => (v ? [...s, r.memory.id] : s.filter((x) => x !== r.memory.id)))} />
                ))}
              </ol>
            )}
            {response.results.length >= limit && limit < LIMITS.searchResults.max && turn && (
              <div className="mt-6 flex justify-center">
                <Button variant="secondary" isDisabled={busy} onPress={() => void run(turn.query, { limit: LIMITS.searchResults.max, removedChips: removed, contextTurns: context.slice(0, -1), keepAnswer: true })}>
                  Show more results
                </Button>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
