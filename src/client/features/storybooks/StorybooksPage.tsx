// Storybooks (Req 35): the list, and making a new one from a template or from memories chosen in
// the vault, search, the timeline or a person page (they arrive as `?new=1&memoryIds=…`).
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, Plus } from 'lucide-react';
import type { StorybookDetailDto, StorybookSummaryDto } from '#shared/api-types.ts';
import { LIMITS } from '#shared/limits.ts';
import { STORYBOOK_TEMPLATES, STORYBOOK_TEMPLATE_INFO, type StorybookTemplate } from '#shared/vocab.ts';
import { api, ApiError, errorMessage, mediaUrl } from '../../api/client.ts';
import { keys, useStorybooks } from '../../api/queries.ts';
import { Button } from '../../components/ui/Button.tsx';
import { cn } from '../../components/ui/cn.ts';
import { Badge, CardSkeletonGrid, EmptyState, Notice, PageHeader } from '../../components/ui/Feedback.tsx';
import { TextField } from '../../components/ui/Field.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { MemoryPicker } from '../../components/memory/MemoryPicker.tsx';
import { ProvenanceBadge } from '../../components/memory/Provenance.tsx';
import { formatTimestamp, plural } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/hooks.ts';

function CreateStorybook({ initialIds, onCancel }: { initialIds: string[]; onCancel: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { announce } = useAnnouncer();
  const [template, setTemplate] = useState<StorybookTemplate | null>(null);
  const [title, setTitle] = useState('');
  const [selected, setSelected] = useState<string[]>(initialIds);
  const [basis, setBasis] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string[] | undefined>(undefined);

  const chooseTemplate = async (t: StorybookTemplate | null) => {
    setTemplate(t);
    setError(null);
    if (!t) {
      setBasis(null);
      return;
    }
    try {
      const s = await api<{ title: string; memoryIds: string[]; basis: string }>('/api/storybooks/suggest', { method: 'POST', json: { template: t } });
      setTitle(s.title);
      setSelected(s.memoryIds.slice(0, LIMITS.storybookEntries.max));
      setBasis(s.basis);
      announce(s.memoryIds.length ? `${plural(s.memoryIds.length, 'memory', 'memories')} suggested. Check the selection below.` : 'No memories matched this template yet. Choose them below.');
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const create = async () => {
    if (!title.trim()) {
      setTitleError(['Give the storybook a title.']);
      return;
    }
    setTitleError(undefined);
    setBusy(true);
    setError(null);
    try {
      const book = await api<StorybookDetailDto>('/api/storybooks', { method: 'POST', json: { title: title.trim(), template, memoryIds: selected } });
      void qc.invalidateQueries({ queryKey: keys.storybooks });
      qc.setQueryData(keys.storybook(book.id), book);
      void navigate(`/storybooks/${book.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors['title']) setTitleError(e.fieldErrors['title']);
      else setError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="create-heading" className="mb-10 space-y-6 rounded-card border border-parchment-300 bg-ivory-50 p-5 sm:p-6">
      <h2 id="create-heading" className="font-display text-xl text-ink-900">
        Make a storybook
      </h2>
      <fieldset>
        <legend className="mb-3 text-sm font-semibold text-ink-900">Start from</legend>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[null, ...STORYBOOK_TEMPLATES].map((t) => {
            const on = template === t;
            const info = t ? STORYBOOK_TEMPLATE_INFO[t] : { title: initialIds.length ? 'The memories you chose' : 'A blank storybook', description: initialIds.length ? `${plural(initialIds.length, 'memory', 'memories')} from your selection.` : 'Choose every memory yourself.' };
            return (
              <label key={t ?? 'none'} className={cn('flex cursor-pointer flex-col rounded-card border p-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-amber-700', on ? 'border-amber-700 bg-parchment-100 ring-1 ring-amber-700' : 'border-parchment-300 bg-ivory-50 hover:bg-parchment-100')}>
                <input type="radio" name="template" className="sr-only" checked={on} onChange={() => void chooseTemplate(t)} />
                <span className="font-display text-lg text-ink-900">{info.title}</span>
                <span className="text-sm text-ink-700">{info.description}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      {basis && <p className="text-base text-ink-700">Suggested from {basis}. Add or remove memories before you make it.</p>}
      {error && <Notice tone="danger">{error}</Notice>}
      <TextField label="Title" value={title} onChange={setTitle} errors={titleError} isRequired maxLength={LIMITS.storybookTitle.max} className="max-w-xl" placeholder="My Childhood" />
      <MemoryPicker selected={selected} onChange={setSelected} />
      <p className="text-sm text-ink-700">Memories are placed in date order, with undated ones last. You can rearrange them afterwards.</p>
      <div className="flex flex-wrap gap-3">
        <Button size="lg" onPress={() => void create()} isDisabled={busy || selected.length === 0} icon={<BookOpen aria-hidden="true" className="size-5" />}>
          {busy ? 'Making it…' : `Make the storybook${selected.length ? ` (${plural(selected.length, 'memory', 'memories')})` : ''}`}
        </Button>
        <Button variant="secondary" size="lg" onPress={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}

function BookCard({ book }: { book: StorybookSummaryDto }) {
  return (
    <li className="relative flex flex-col overflow-hidden rounded-card border border-parchment-300 bg-parchment-100 shadow-soft focus-within:shadow-lifted hover:shadow-lifted">
      <div className="flex aspect-[4/3] items-center justify-center bg-midnight-900 p-6">
        {book.coverAssetId ? (
          <img src={mediaUrl(book.coverAssetId, 'thumb')} alt="" loading="lazy" className="restore h-full w-full rounded-photo object-cover" />
        ) : (
          <span className="text-center font-display text-2xl text-gold-300">{book.title}</span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <p className="font-display text-lg text-ink-900">
          <Link to={`/storybooks/${book.id}`} className="outline-none after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:underline">
            {book.title}
          </Link>
        </p>
        {book.subtitle && <p className="text-sm text-ink-700">{book.subtitle}</p>}
        <p className="text-sm text-ink-700">
          {plural(book.entryCount, 'memory', 'memories')} · changed {formatTimestamp(book.updatedAt)}
        </p>
        <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
          <Badge tone={book.status === 'published' ? 'success' : 'neutral'}>{book.status === 'published' ? 'Published' : 'Draft'}</Badge>
          {book.needsReview && <Badge tone="danger">Needs review</Badge>}
          {book.isSample && <ProvenanceBadge provenance="sample" />}
        </div>
      </div>
    </li>
  );
}

export default function StorybooksPage() {
  useDocumentTitle('Storybooks');
  const [params, setParams] = useSearchParams();
  const books = useStorybooks();
  const creating = params.get('new') === '1';
  const initialIds = (params.get('memoryIds') ?? '').split(',').filter(Boolean).slice(0, LIMITS.storybookEntries.max);
  const close = () => setParams({}, { replace: true });
  const list = books.data ?? [];
  return (
    <div>
      <PageHeader
        eyebrow="Storybooks"
        title="Stories to pass on"
        description="Gather memories into a book with an introduction, your stories and photos, ready to share with family or print as a PDF."
        actions={
          !creating ? (
            <Button onPress={() => setParams({ new: '1' }, { replace: true })} icon={<Plus aria-hidden="true" className="size-5" />}>
              New storybook
            </Button>
          ) : undefined
        }
      />
      {creating && <CreateStorybook key={params.get('memoryIds') ?? ''} initialIds={initialIds} onCancel={close} />}
      {books.isError && <Notice tone="danger">{errorMessage(books.error)}</Notice>}
      {books.isPending ? (
        <CardSkeletonGrid count={3} />
      ) : list.length === 0 ? (
        !creating && (
          <EmptyState title="No storybooks yet" action={<Button onPress={() => setParams({ new: '1' }, { replace: true })}>Make your first storybook</Button>}>
            Start from a template such as “My Childhood”, or select memories in the vault and gather them here.
          </EmptyState>
        )
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((b) => (
            <BookCard key={b.id} book={b} />
          ))}
        </ul>
      )}
    </div>
  );
}
