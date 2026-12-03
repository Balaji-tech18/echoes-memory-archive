// Timeline (Req 26–28): dated memories in order, grouped by decade, year, month or day at no finer
// precision than each date has; life-chapter bands; a year navigator that moves focus; the golden
// thread through one person's memories; an Undated section; and adding events or fixing dates.
// Long timelines render in slices so no single task blocks the page (Req 26.5).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { CalendarPlus, ChevronDown, ChevronUp, Layers, X } from 'lucide-react';
import type { ChapterDto, TimelineItemDto } from '#shared/api-types.ts';
import { MONTH_NAMES, formatMemoryDate } from '#shared/memory-date.ts';
import { groupTimeline, spansBeyondGroup, type Granularity, type TimelineGroup } from '#shared/timeline.ts';
import { CATEGORIES, CATEGORY_LABELS, KIND_LABELS, KIND_PLURALS, MEMORY_KINDS } from '#shared/vocab.ts';
import { errorMessage, localToday, mediaUrl } from '../../api/client.ts';
import { useChapters, usePeople, usePlaces, useTags, useTimeline } from '../../api/queries.ts';
import { AudioPlayer } from '../../components/audio/AudioPlayer.tsx';
import { Button, ButtonLink } from '../../components/ui/Button.tsx';
import { cn } from '../../components/ui/cn.ts';
import { Badge, EmptyState, Notice, PageHeader, Skeleton } from '../../components/ui/Feedback.tsx';
import { RadioGroup, SelectField, TextField } from '../../components/ui/Field.tsx';
import { KindIcon } from '../../components/memory/KindIcon.tsx';
import { ProvenanceBadge } from '../../components/memory/Provenance.tsx';
import { dateLabelShort, plural } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { CHAPTER_TINTS } from '../../lib/labels.ts';
import { ChapterManager, chapterYears } from './ChapterManager.tsx';
import { AddEventDialog, EditDateDialog } from './DateDialogs.tsx';

const STEP = 120;
const GRANULARITY_OPTIONS: { id: Granularity; label: string }[] = [
  { id: 'decade', label: 'Decade' },
  { id: 'year', label: 'Year' },
  { id: 'month', label: 'Month' },
  { id: 'day', label: 'Day' },
];

interface Row {
  id: string;
  precision: TimelineItemDto['date']['precision'];
  start: string | null;
  end: string | null;
  createdAt: string;
  item: TimelineItemDto;
}

interface Section {
  key: string;
  label: string;
  start: string;
  end: string;
  groups: TimelineGroup<Row>[];
  count: number;
}

const list = (v: string | null) => (v ? v.split(',').filter(Boolean) : []);

function groupHeading(g: TimelineGroup<Row>): string {
  if (g.level === 'decade') return `${g.year}s`;
  if (g.level === 'year') return `Sometime in ${g.year}`;
  if (g.level === 'month') return `${MONTH_NAMES[(g.month ?? 1) - 1] ?? ''} ${g.year}`;
  return `${g.day} ${MONTH_NAMES[(g.month ?? 1) - 1] ?? ''} ${g.year}`;
}

/** Buckets groups into navigable sections: one per decade, or one per year (with decade-only memories in their decade). */
function toSections(groups: TimelineGroup<Row>[], by: Granularity): Section[] {
  const sections: Section[] = [];
  for (const g of groups) {
    const decade = by === 'decade' || g.level === 'decade';
    const key = decade ? `decade-${g.year - (g.year % 10)}` : `year-${g.year}`;
    let s = sections.at(-1);
    if (!s || s.key !== key) {
      const y = decade ? g.year - (g.year % 10) : g.year;
      s = { key, label: decade ? (by === 'decade' ? `${y}s` : `The ${y}s`) : String(y), start: `${y}-01-01`, end: decade ? `${y + 9}-12-31` : `${y}-12-31`, groups: [], count: 0 };
      sections.push(s);
    }
    s.groups.push(g);
    s.count += g.items.length;
  }
  return sections;
}

function chaptersIn(chapters: readonly ChapterDto[], s: Pick<Section, 'start' | 'end'>, today: string): ChapterDto[] {
  return chapters.filter((c) => c.startDate <= s.end && (c.endDate ?? today) >= s.start);
}

function TimelineCard({ item, threaded, onEditDate }: { item: TimelineItemDto; threaded: boolean; onEditDate: (m: TimelineItemDto) => void }) {
  const [open, setOpen] = useState(false);
  const panelId = `tl-${item.id}`;
  const c = item.cover;
  // A decade memory already sits under its decade's heading; the badge is for periods that cross one.
  const span = item.date.precision === 'range' && spansBeyondGroup({ precision: item.date.precision, start: item.date.start, end: item.date.end });
  return (
    <li className="relative">
      <span aria-hidden="true" className={cn('absolute -left-[1.6rem] top-6 size-3.5 rounded-full border-2', threaded ? 'border-amber-700 bg-gold-300' : 'border-ink-500 bg-ivory-50')} />
      <div className="memory-card rounded-card border border-parchment-300 bg-parchment-100 shadow-soft">
        <div className="flex gap-4 p-4">
          {c?.mediaType === 'image' && c.hasThumb ? (
            <img src={mediaUrl(c.assetId, 'thumb')} alt={c.altText} loading="lazy" decoding="async" className="restore size-20 shrink-0 rounded-photo object-cover" />
          ) : (
            <span className="flex size-20 shrink-0 items-center justify-center rounded-input bg-parchment-200 text-amber-700">
              <KindIcon kind={item.kind} className="size-7" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-2 font-mono text-xs uppercase tracking-[0.12em] text-ink-700">
              <span>{KIND_LABELS[item.kind]}</span>
              <span aria-hidden="true">·</span>
              <span>{dateLabelShort(item.date)}</span>
            </p>
            <p className="mt-1 font-display text-lg leading-snug text-ink-900">
              <Link to={`/memories/${item.id}`} className="outline-none hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700">
                {item.title}
              </Link>
            </p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {item.date.approximate && <Badge tone="neutral">circa</Badge>}
              {span && <Badge tone="neutral">Spans {formatMemoryDate(item.date)}</Badge>}
              {item.isSample && <ProvenanceBadge provenance="sample" />}
            </div>
          </div>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((v) => !v)}
            className="flex size-11 shrink-0 items-center justify-center self-start rounded-input text-ink-700 outline-none hover:bg-parchment-200 focus-visible:outline-2 focus-visible:outline-amber-700"
          >
            {open ? <ChevronUp aria-hidden="true" className="size-5" /> : <ChevronDown aria-hidden="true" className="size-5" />}
            <span className="sr-only">{open ? 'Hide details' : 'Show details'} for “{item.title}”</span>
          </button>
        </div>
        {open && (
          <div id={panelId} className="space-y-3 border-t border-parchment-300 px-4 py-4">
            {c?.mediaType === 'image' && c.hasDisplay && <img src={mediaUrl(c.assetId, 'display')} alt={c.altText} className="max-h-80 rounded-photo object-contain" />}
            {c?.mediaType === 'audio' && c.status === 'ready' && <AudioPlayer src={mediaUrl(c.assetId)} title={item.title} durationMs={c.durationMs} peaks={c.waveform} dark={false} />}
            {item.excerpt && <p className="font-display text-base italic text-ink-700">“{item.excerpt}”</p>}
            {(item.people.length > 0 || item.places.length > 0) && (
              <p className="text-sm text-ink-700">
                {item.people.map((p) => p.name).join(', ')}
                {item.people.length && item.places.length ? ' · ' : ''}
                {item.places.map((p) => p.name).join(', ')}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <ButtonLink href={`/memories/${item.id}`} size="sm" variant="secondary">
                Open the memory
              </ButtonLink>
              <Button size="sm" variant="quiet" onPress={() => onEditDate(item)}>
                Change the date
              </Button>
            </div>
          </div>
        )}
      </div>
    </li>
  );
}

function TimelineBody({ sections, undated, chapters, threadName, onEditDate }: { sections: Section[]; undated: TimelineItemDto[]; chapters: ChapterDto[]; threadName: string | null; onEditDate: (m: TimelineItemDto) => void }) {
  const today = localToday();
  const total = sections.reduce((n, s) => n + s.count, 0);
  const [budget, setBudget] = useState(STEP);
  const pending = useRef<string | null>(null);

  // Render the next slice after each paint until everything is on the page.
  useEffect(() => {
    if (budget >= total) return;
    const timer = setTimeout(() => setBudget((b) => b + STEP), 30);
    return () => clearTimeout(timer);
  }, [budget, total]);

  // After a jump to a section that wasn't rendered yet, move focus once it exists (Req 28.1).
  useEffect(() => {
    if (!pending.current) return;
    const el = document.getElementById(pending.current);
    if (el) {
      pending.current = null;
      el.scrollIntoView({ block: 'start' });
      el.focus({ preventScroll: true });
    }
  });

  const jump = (key: string, needed: number) => {
    const el = document.getElementById(key);
    if (el) {
      el.scrollIntoView({ block: 'start' });
      el.focus({ preventScroll: true });
      return;
    }
    pending.current = key;
    setBudget((b) => Math.max(b, needed));
  };

  let used = 0;
  const visible: Section[] = [];
  for (const s of sections) {
    if (used >= budget) break;
    visible.push(s);
    used += s.count;
  }
  const offsets = sections.reduce<number[]>((acc, s) => [...acc, (acc.at(-1) ?? 0) + s.count], []);

  return (
    <div className="grid gap-8 lg:grid-cols-[11rem_minmax(0,1fr)]">
      <nav aria-label="Jump to a year" className="lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:self-start lg:overflow-y-auto">
        <h2 className="mb-2 font-mono text-xs uppercase tracking-[0.14em] text-ink-700">Years</h2>
        <ul className="flex flex-wrap gap-1.5 lg:flex-col">
          {sections.map((s, i) => (
            <li key={s.key}>
              <button type="button" onClick={() => jump(s.key, offsets[i] ?? total)} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-input px-3 text-left text-base text-ink-900 outline-none hover:bg-parchment-200 focus-visible:outline-2 focus-visible:outline-amber-700">
                <span>{s.label}</span>
                <span className="font-mono text-xs text-ink-700">
                  {s.count}
                  <span className="sr-only"> {s.count === 1 ? 'memory' : 'memories'}</span>
                </span>
              </button>
            </li>
          ))}
          {undated.length > 0 && (
            <li>
              <button type="button" onClick={() => jump('undated', total)} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-input px-3 text-left text-base text-ink-900 outline-none hover:bg-parchment-200 focus-visible:outline-2 focus-visible:outline-amber-700">
                <span>Undated</span>
                <span className="font-mono text-xs text-ink-700">{undated.length}</span>
              </button>
            </li>
          )}
        </ul>
      </nav>

      <div className="min-w-0">
        {threadName && (
          <p className="mb-4 flex items-center gap-2 text-base text-ink-900">
            <span aria-hidden="true" className="golden-thread inline-block h-1 w-10 rounded-full" />
            The golden thread follows {threadName} through {plural(total, 'dated memory', 'dated memories')}.
          </p>
        )}
        <ol className="space-y-10">
          {visible.map((s) => {
            const bands = chaptersIn(chapters, s, today);
            return (
              <li key={s.key} className="cv-auto">
                <section aria-labelledby={s.key} className="flex gap-3">
                  {bands.length > 0 && (
                    <div aria-hidden="true" className="flex shrink-0 gap-1">
                      {bands.map((c) => (
                        <span key={c.id} className={cn('w-2 rounded-full border border-ink-500/40', CHAPTER_TINTS[c.color])} />
                      ))}
                    </div>
                  )}
                  <div className="relative min-w-0 flex-1 pl-8">
                    <span aria-hidden="true" className={cn('golden-thread absolute bottom-0 left-3 top-2 rounded-full', threadName ? 'w-1' : 'w-0.5')} />
                    <h2 id={s.key} tabIndex={-1} className="font-display text-2xl text-ink-900 outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-700">
                      {s.label}
                    </h2>
                    {bands.length > 0 && (
                      <ul aria-label="Life chapters in this period" className="mt-2 flex flex-wrap gap-1.5">
                        {bands.map((c) => (
                          <li key={c.id} className={cn('rounded-full px-3 py-0.5 text-sm text-ink-900', CHAPTER_TINTS[c.color])}>
                            {c.title} · {chapterYears(c)}
                          </li>
                        ))}
                      </ul>
                    )}
                    {s.groups.map((g) => (
                      <div key={g.key} className="mt-4">
                        {(g.level !== 'year' || s.groups.length > 1) && g.level !== 'decade' ? <h3 className="mb-2 text-base font-semibold text-ink-700">{groupHeading(g)}</h3> : null}
                        {g.level === 'decade' && s.groups.length > 1 && <h3 className="mb-2 text-base font-semibold text-ink-700">Sometime in the {g.year}s</h3>}
                        <ul className="space-y-3">
                          {g.items.map((r) => (
                            <TimelineCard key={r.id} item={r.item} threaded={!!threadName} onEditDate={onEditDate} />
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </section>
              </li>
            );
          })}
        </ol>
        {visible.length < sections.length && (
          <p role="status" className="mt-6 text-sm text-ink-700">
            Loading more of your timeline…
          </p>
        )}
        {undated.length > 0 && visible.length === sections.length && (
          <section aria-labelledby="undated" className="mt-12 rounded-card border border-dashed border-parchment-300 bg-parchment-100/60 p-5">
            <h2 id="undated" tabIndex={-1} className="font-display text-2xl text-ink-900 outline-none focus-visible:outline-2 focus-visible:outline-amber-700">
              Undated
            </h2>
            <p className="mt-1 text-base text-ink-700">These memories don’t have a date yet. Add even a rough one, like “the 1980s”, and they join the timeline.</p>
            <ul className="mt-4 space-y-2">
              {undated.map((m) => (
                <li key={m.id} className="flex flex-col gap-2 rounded-card bg-ivory-50 p-3 sm:flex-row sm:items-center">
                  <KindIcon kind={m.kind} className="size-5 shrink-0 text-amber-700" />
                  <Link to={`/memories/${m.id}`} className="flex-1 font-display text-lg text-ink-900 outline-none hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-amber-700">
                    {m.title}
                  </Link>
                  <Button size="sm" variant="secondary" onPress={() => onEditDate(m)}>
                    Add a date<span className="sr-only"> to “{m.title}”</span>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

export default function TimelinePage() {
  useDocumentTitle('Timeline');
  const [params, setParams] = useSearchParams();
  const people = usePeople();
  const places = usePlaces();
  const tags = useTags();
  const chapterList = useChapters();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [editing, setEditing] = useState<TimelineItemDto | null>(null);
  const [addingEvent, setAddingEvent] = useState(false);
  const [managing, setManaging] = useState(false);
  const by = (GRANULARITY_OPTIONS.find((g) => g.id === params.get('by'))?.id ?? 'year') as Granularity;

  const filters = useMemo(
    () => ({
      kind: list(params.get('kind')),
      category: list(params.get('category')),
      people: list(params.get('people')),
      places: list(params.get('places')),
      tags: list(params.get('tags')),
      chapter: params.get('chapter') ?? undefined,
      q: params.get('q') ?? undefined,
    }),
    [params],
  );
  const timeline = useTimeline(filters);
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const toggleKind = (k: string) => setParam('kind', (filters.kind.includes(k) ? filters.kind.filter((x) => x !== k) : [...filters.kind, k]).join(',') || null);

  const grouped = useMemo(() => {
    const items = timeline.data?.items ?? [];
    const rows: Row[] = items.map((item) => ({ id: item.id, precision: item.date.precision, start: item.date.start, end: item.date.end, createdAt: item.createdAt, item }));
    const g = groupTimeline(rows, by);
    return { sections: toSections(g.groups, by), undated: g.undated.map((r) => r.item) };
  }, [timeline.data, by]);

  const threadPerson = filters.people.length === 1 ? (people.data?.find((p) => p.id === filters.people[0])?.displayName ?? 'this person') : null;
  const active = filters.kind.length + filters.category.length + filters.people.length + filters.places.length + filters.tags.length + (filters.chapter ? 1 : 0) + (filters.q ? 1 : 0);
  const chapters = timeline.data?.chapters ?? chapterList.data ?? [];
  const filterKey = JSON.stringify([filters, by]);

  return (
    <div>
      <PageHeader
        eyebrow="Timeline"
        title="Your life, in time"
        description="Every dated memory in order, placed no more precisely than you know it."
        actions={
          <>
            <Button variant="secondary" onPress={() => setManaging(true)} icon={<Layers aria-hidden="true" className="size-5" />}>
              Life chapters
            </Button>
            <Button onPress={() => setAddingEvent(true)} icon={<CalendarPlus aria-hidden="true" className="size-5" />}>
              Add a life event
            </Button>
          </>
        }
      />

      <section aria-label="Timeline filters" className="mb-8 space-y-4 rounded-card border border-parchment-300 bg-parchment-100 p-4 sm:p-5">
        <RadioGroup label="Group by" orientation="horizontal" value={by} onChange={(v) => setParam('by', v === 'year' ? null : v)} options={GRANULARITY_OPTIONS} />
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-ink-900">Kind</legend>
          <div className="flex flex-wrap gap-2">
            {MEMORY_KINDS.map((k) => {
              const on = filters.kind.includes(k);
              return (
                <button key={k} type="button" aria-pressed={on} onClick={() => toggleKind(k)} className={cn('min-h-11 rounded-full border px-4 text-sm font-semibold outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-700', on ? 'border-amber-700 bg-amber-700 text-ivory-50' : 'border-ink-500 bg-ivory-50 text-ink-900 hover:bg-parchment-200')}>
                  {KIND_PLURALS[k]}
                </button>
              );
            })}
          </div>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <SelectField label="Person" value={filters.people[0] ?? 'all'} onChange={(v) => setParam('people', v === 'all' ? null : v)} options={[{ id: 'all', label: 'Anyone' }, ...(people.data ?? []).map((p) => ({ id: p.id, label: p.displayName }))]} description="Choose someone to follow their golden thread." />
          <SelectField label="Place" value={filters.places[0] ?? 'all'} onChange={(v) => setParam('places', v === 'all' ? null : v)} options={[{ id: 'all', label: 'Anywhere' }, ...(places.data ?? []).map((p) => ({ id: p.id, label: p.name }))]} />
          <SelectField label="Life chapter" value={filters.chapter ?? 'all'} onChange={(v) => setParam('chapter', v === 'all' ? null : v)} options={[{ id: 'all', label: 'Any chapter' }, ...(chapterList.data ?? []).map((c) => ({ id: c.id, label: c.title }))]} />
          <SelectField label="Category" value={filters.category[0] ?? 'all'} onChange={(v) => setParam('category', v === 'all' ? null : v)} options={[{ id: 'all', label: 'Any category' }, ...CATEGORIES.map((c) => ({ id: c, label: CATEGORY_LABELS[c] }))]} />
          <SelectField label="Tag" value={filters.tags[0] ?? 'all'} onChange={(v) => setParam('tags', v === 'all' ? null : v)} options={[{ id: 'all', label: 'Any tag' }, ...(tags.data ?? []).map((t) => ({ id: t.name, label: `#${t.name}` }))]} />
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              setParam('q', q.trim() || null);
            }}
            className="flex items-end gap-2"
          >
            <TextField label="Words" type="search" value={q} onChange={setQ} className="flex-1" />
            <Button type="submit" variant="secondary">
              Find
            </Button>
          </form>
        </div>
        {active > 0 && (
          <Button
            variant="quiet"
            size="sm"
            onPress={() => {
              setQ('');
              setParams(by === 'year' ? {} : { by }, { replace: true });
            }}
            icon={<X aria-hidden="true" className="size-4" />}
          >
            Clear all filters
          </Button>
        )}
      </section>

      {timeline.isError && <Notice tone="danger">{errorMessage(timeline.error)}</Notice>}
      {timeline.isPending ? (
        <div role="status" aria-label="Loading the timeline" className="space-y-4">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : grouped.sections.length === 0 && grouped.undated.length === 0 ? (
        active > 0 ? (
          <EmptyState title="Nothing on the timeline matches these filters" action={<Button onPress={() => setParams(by === 'year' ? {} : { by }, { replace: true })}>Clear all filters</Button>}>
            Try removing a filter.
          </EmptyState>
        ) : (
          <EmptyState title="Your timeline is waiting" action={<ButtonLink href="/add">Add a memory</ButtonLink>}>
            Give your memories dates, even rough ones like “around 1994”, and they’ll line up here.
          </EmptyState>
        )
      ) : (
        <>
          {grouped.sections.length === 0 && <Notice tone="info" className="mb-6">None of these memories has a date yet. Add one below and it joins the timeline.</Notice>}
          <TimelineBody key={filterKey} sections={grouped.sections} undated={grouped.undated} chapters={chapters} threadName={threadPerson} onEditDate={setEditing} />
        </>
      )}

      {editing && <EditDateDialog memory={editing} onClose={() => setEditing(null)} />}
      {addingEvent && <AddEventDialog onClose={() => setAddingEvent(false)} />}
      {managing && <ChapterManager onClose={() => setManaging(false)} />}
    </div>
  );
}
