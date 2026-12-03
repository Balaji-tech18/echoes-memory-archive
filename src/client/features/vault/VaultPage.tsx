// Memory Vault (Req 9): cards, filters kept in the URL (bookmarkable), sorting, "Load more" with a
// cursor, empty states, and selection for storybooks (Req 35.2).
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { BookOpen, ListChecks, Plus, X } from 'lucide-react';
import { CATEGORIES, CATEGORY_LABELS, KIND_PLURALS, MEMORY_KINDS } from '#shared/vocab.ts';
import { errorMessage } from '../../api/client.ts';
import { useChapters, useMemoryList, usePeople, usePlaces, useTags } from '../../api/queries.ts';
import { Button, ButtonLink } from '../../components/ui/Button.tsx';
import { cn } from '../../components/ui/cn.ts';
import { CardSkeletonGrid, EmptyState, Notice, PageHeader } from '../../components/ui/Feedback.tsx';
import { SelectField, TextField } from '../../components/ui/Field.tsx';
import { MemoryCard } from '../../components/memory/MemoryCard.tsx';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { plural } from '../../lib/format.ts';

const SORTS = [
  { id: 'added_desc', label: 'Recently added' },
  { id: 'date_asc', label: 'Memory date, oldest first' },
  { id: 'date_desc', label: 'Memory date, newest first' },
  { id: 'title', label: 'Title A–Z' },
];

const list = (v: string | null) => (v ? v.split(',').filter(Boolean) : []);

export default function VaultPage() {
  useDocumentTitle('Memory Vault');
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const people = usePeople();
  const places = usePlaces();
  const tags = useTags();
  const chapters = useChapters();
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [q, setQ] = useState(params.get('q') ?? '');

  const filters = useMemo(
    () => ({
      kind: list(params.get('kind')),
      category: list(params.get('category')),
      people: list(params.get('people')),
      places: list(params.get('places')),
      tags: list(params.get('tags')),
      chapter: params.get('chapter') ?? undefined,
      from: params.get('fromYear') ? `${params.get('fromYear')}-01-01` : undefined,
      to: params.get('toYear') ? `${params.get('toYear')}-12-31` : undefined,
      q: params.get('q') ?? undefined,
      sort: params.get('sort') ?? 'added_desc',
    }),
    [params],
  );
  const query = useMemoryList(filters);
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const toggleIn = (key: string, value: string) => {
    const current = list(params.get(key));
    setParam(key, (current.includes(value) ? current.filter((v) => v !== value) : [...current, value]).join(',') || null);
  };
  const active: { key: string; value: string; label: string }[] = [
    ...filters.kind.map((k) => ({ key: 'kind', value: k, label: KIND_PLURALS[k as keyof typeof KIND_PLURALS] ?? k })),
    ...filters.category.map((c) => ({ key: 'category', value: c, label: CATEGORY_LABELS[c as keyof typeof CATEGORY_LABELS] ?? c })),
    ...filters.people.map((p) => ({ key: 'people', value: p, label: people.data?.find((x) => x.id === p)?.displayName ?? 'A person' })),
    ...filters.places.map((p) => ({ key: 'places', value: p, label: places.data?.find((x) => x.id === p)?.name ?? 'A place' })),
    ...filters.tags.map((t) => ({ key: 'tags', value: t, label: `#${t}` })),
    ...(filters.chapter ? [{ key: 'chapter', value: filters.chapter, label: chapters.data?.find((c) => c.id === filters.chapter)?.title ?? 'A chapter' }] : []),
    ...(params.get('fromYear') ? [{ key: 'fromYear', value: params.get('fromYear') ?? '', label: `From ${params.get('fromYear')}` }] : []),
    ...(params.get('toYear') ? [{ key: 'toYear', value: params.get('toYear') ?? '', label: `To ${params.get('toYear')}` }] : []),
    ...(filters.q ? [{ key: 'q', value: filters.q, label: `“${filters.q}”` }] : []),
  ];
  const removeFilter = (f: { key: string; value: string }) => (['kind', 'category', 'people', 'places', 'tags'].includes(f.key) ? toggleIn(f.key, f.value) : setParam(f.key, null));
  const clearAll = () => setParams(new URLSearchParams(params.get('sort') ? { sort: params.get('sort') ?? '' } : {}), { replace: true });

  return (
    <div>
      <PageHeader
        eyebrow="Memory Vault"
        title="Everything you’ve preserved"
        description="Filter by what, when and who. Your filters stay in the address, so you can bookmark a view."
        actions={
          <>
            <Button variant={selecting ? 'primary' : 'secondary'} onPress={() => { setSelecting((v) => !v); setSelected([]); }} icon={<ListChecks aria-hidden="true" className="size-5" />}>
              {selecting ? 'Done selecting' : 'Select for a storybook'}
            </Button>
            <ButtonLink href="/add" icon={<Plus aria-hidden="true" className="size-5" />}>
              Add a memory
            </ButtonLink>
          </>
        }
      />

      <section aria-label="Filters" className="mb-6 space-y-4 rounded-card border border-parchment-300 bg-parchment-100 p-4 sm:p-5">
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setParam('q', q.trim() || null);
          }}
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
        >
          <TextField label="Find words in your memories" value={q} onChange={setQ} className="flex-1" type="search" />
          <Button type="submit" variant="secondary">
            Find
          </Button>
        </form>
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-ink-900">Kind</legend>
          <div className="flex flex-wrap gap-2">
            {MEMORY_KINDS.map((k) => {
              const on = filters.kind.includes(k);
              return (
                <button key={k} type="button" aria-pressed={on} onClick={() => toggleIn('kind', k)} className={cn('min-h-11 rounded-full border px-4 text-sm font-semibold outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700', on ? 'border-amber-700 bg-amber-700 text-ivory-50' : 'border-ink-500 bg-ivory-50 text-ink-900 hover:bg-parchment-200')}>
                  {KIND_PLURALS[k]}
                </button>
              );
            })}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField label="Category" value={filters.category[0] ?? null} onChange={(v) => setParam('category', v === 'all' ? null : v)} options={[{ id: 'all', label: 'Any category' }, ...CATEGORIES.map((c) => ({ id: c, label: CATEGORY_LABELS[c] }))]} />
          <SelectField label="Person" value={filters.people[0] ?? null} onChange={(v) => setParam('people', v === 'all' ? null : v)} options={[{ id: 'all', label: 'Anyone' }, ...(people.data ?? []).map((p) => ({ id: p.id, label: p.displayName }))]} />
          <SelectField label="Place" value={filters.places[0] ?? null} onChange={(v) => setParam('places', v === 'all' ? null : v)} options={[{ id: 'all', label: 'Anywhere' }, ...(places.data ?? []).map((p) => ({ id: p.id, label: p.name }))]} />
          <SelectField label="Life chapter" value={filters.chapter ?? null} onChange={(v) => setParam('chapter', v === 'all' ? null : v)} options={[{ id: 'all', label: 'Any chapter' }, ...(chapters.data ?? []).map((c) => ({ id: c.id, label: c.title }))]} />
          <SelectField label="Tag" value={filters.tags[0] ?? null} onChange={(v) => setParam('tags', v === 'all' ? null : v)} options={[{ id: 'all', label: 'Any tag' }, ...(tags.data ?? []).map((t) => ({ id: t.name, label: `#${t.name}` }))]} />
          <TextField label="From year" inputMode="numeric" value={params.get('fromYear') ?? ''} onChange={(v) => (/^\d{4}$/.test(v) || v === '') && setParam('fromYear', v || null)} />
          <TextField label="To year" inputMode="numeric" value={params.get('toYear') ?? ''} onChange={(v) => (/^\d{4}$/.test(v) || v === '') && setParam('toYear', v || null)} />
          <SelectField label="Sort by" value={filters.sort} onChange={(v) => setParam('sort', v)} options={SORTS} />
        </div>
        {active.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" aria-label="Active filters">
            {active.map((f) => (
              <button key={`${f.key}:${f.value}`} type="button" onClick={() => removeFilter(f)} className="flex min-h-11 items-center gap-1 rounded-full bg-ink-900 px-3 text-sm font-semibold text-ivory-50 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700">
                {f.label}
                <X aria-hidden="true" className="size-4" />
                <span className="sr-only">(remove filter)</span>
              </button>
            ))}
            <Button variant="quiet" size="sm" onPress={clearAll}>
              Clear all filters
            </Button>
          </div>
        )}
      </section>

      {selecting && (
        <div className="sticky top-2 z-20 mb-4 flex flex-wrap items-center justify-between gap-3 rounded-card bg-ink-900 px-4 py-3 text-ivory-50 shadow-lifted" role="region" aria-label="Selection">
          <span aria-live="polite">{selected.length === 0 ? 'Select memories to gather into a storybook.' : `${plural(selected.length, 'memory', 'memories')} selected.`}</span>
          <Button variant="dark" isDisabled={selected.length === 0} onPress={() => void navigate(`/storybooks?new=1&memoryIds=${selected.join(',')}`)} icon={<BookOpen aria-hidden="true" className="size-5" />}>
            Make a storybook
          </Button>
        </div>
      )}

      {query.isError && <Notice tone="danger">{errorMessage(query.error)}</Notice>}
      {query.isPending ? (
        <CardSkeletonGrid />
      ) : items.length === 0 ? (
        active.length > 0 ? (
          <EmptyState title="No memories match these filters" action={<Button onPress={clearAll}>Clear all filters</Button>}>
            You filtered by {active.map((f) => f.label).join(', ')}. Try removing one.
          </EmptyState>
        ) : (
          <EmptyState
            title="Your vault is waiting"
            action={
              <>
                <ButtonLink href="/add?mode=write">Write a memory</ButtonLink>
                <ButtonLink href="/add?mode=record" variant="secondary">
                  Record one
                </ButtonLink>
                <ButtonLink href="/add?mode=upload" variant="secondary">
                  Upload photos
                </ButtonLink>
              </>
            }
          >
            Everything you preserve appears here, safe and private.
          </EmptyState>
        )
      ) : (
        <>
          <p className="mb-3 text-sm text-ink-700" aria-live="polite">
            Showing {plural(items.length, 'memory', 'memories')}
            {query.hasNextPage ? ' so far' : ''}.
          </p>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((m) => (
              <MemoryCard key={m.id} memory={m} selectable={selecting} selected={selected.includes(m.id)} onSelectedChange={(v) => setSelected((s) => (v ? [...s, m.id] : s.filter((x) => x !== m.id)))} />
            ))}
          </div>
          {query.hasNextPage && (
            <div className="mt-8 flex justify-center">
              <Button variant="secondary" onPress={() => void query.fetchNextPage()} isDisabled={query.isFetchingNextPage}>
                {query.isFetchingNextPage ? 'Loading…' : 'Load more memories'}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
