// One storybook (Req 35–39): details, introduction, AI writing help with faithfulness flags, the
// order of entries (drag and drop or move up and down), each entry's words, a preview in PDF order,
// publishing, the PDF and sharing.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Download, Eye, GripVertical, ListPlus, PenLine, Send, Share2, Sparkles, Trash2, Undo2 } from 'lucide-react';
import { Button as AriaButton, GridList, GridListItem, Tab, TabList, TabPanel, Tabs, useDragAndDrop } from 'react-aria-components';
import type { StorybookDetailDto } from '#shared/api-types.ts';
import { entryText } from '#shared/entry-text.ts';
import { LIMITS } from '#shared/limits.ts';
import { textOriginProvenance } from '#shared/vocab.ts';
import { api, ApiError, errorMessage, mediaUrl } from '../../api/client.ts';
import { keys, useCapabilities, useConsents, useSession, useSetConsent, useStorybook } from '../../api/queries.ts';
import { Button, ButtonLink, IconButton, buttonClass } from '../../components/ui/Button.tsx';
import { ConfirmDialog, ModalDialog } from '../../components/ui/Dialog.tsx';
import { Badge, EmptyState, Notice, Skeleton } from '../../components/ui/Feedback.tsx';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { isActive, latestJobs, useJobAnnouncements } from '../../components/memory/JobsPanel.tsx';
import { MemoryPicker } from '../../components/memory/MemoryPicker.tsx';
import { ProvenanceBadge } from '../../components/memory/Provenance.tsx';
import { FlaggedText } from '../../components/memory/TextMarks.tsx';
import { ShareDialog } from '../../components/sharing/ShareDialog.tsx';
import { BookView, type BookModel } from '../../components/storybook/BookView.tsx';
import { dateLabel, formatTimestamp } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { aiPlainDescription } from '../../lib/labels.ts';
import { EntryEditor } from './EntryEditor.tsx';

const tabClass = 'flex min-h-11 cursor-pointer items-center gap-2 rounded-input px-4 text-base font-semibold text-ink-700 outline-none data-focus-visible:outline-2 data-focus-visible:outline-amber-700 data-hovered:bg-parchment-200 data-selected:bg-ink-900 data-selected:text-ivory-50';

export function bookModel(book: StorybookDetailDto, byline: string | null): BookModel {
  return {
    title: book.title,
    subtitle: book.subtitle,
    dedication: book.dedication,
    introduction: book.introduction,
    introductionProvenance: textOriginProvenance(book.introductionOrigin),
    closing: book.closing,
    coverSrc: book.coverAssetId ? mediaUrl(book.coverAssetId, 'display') : null,
    byline,
    entries: book.entries.map((e) => {
      const { text, provenance } = entryText(e.memory);
      const excluded = new Set(e.excludedMediaIds);
      return {
        id: e.id,
        title: e.memory.title,
        dateLabel: dateLabel(e.memory.date),
        text,
        textProvenance: provenance,
        bridgeText: e.bridgeText,
        bridgeProvenance: textOriginProvenance(e.bridgeOrigin),
        quote: e.quote,
        photos: e.memory.media.filter((m) => m.mediaType === 'image' && m.hasDisplay && !excluded.has(m.id)).map((m) => ({ id: m.id, src: mediaUrl(m.id, 'display'), alt: m.altText, caption: m.caption })),
        recordings: [],
        isSample: e.memory.isSample,
      };
    }),
  };
}

function useBookSave(book: StorybookDetailDto) {
  const qc = useQueryClient();
  return async (path: string, method: 'PATCH' | 'PUT' | 'POST', json: unknown) => {
    const detail = await api<StorybookDetailDto>(`/api/storybooks/${book.id}${path}`, { method, json });
    qc.setQueryData(keys.storybook(book.id), detail);
    void qc.invalidateQueries({ queryKey: keys.storybooks });
    return detail;
  };
}

function DetailsForm({ book }: { book: StorybookDetailDto }) {
  const save = useBookSave(book);
  const { toast } = useAnnouncer();
  const [title, setTitle] = useState(book.title);
  const [subtitle, setSubtitle] = useState(book.subtitle);
  const [dedication, setDedication] = useState(book.dedication);
  const [closing, setClosing] = useState(book.closing);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const covers = book.entries.flatMap((e) => e.memory.media.filter((m) => m.mediaType === 'image' && m.hasDisplay).map((m) => ({ id: m.id, label: `${e.memory.title}${m.caption ? ` — ${m.caption.slice(0, 40)}` : ''}` })));
  const changed = title !== book.title || subtitle !== book.subtitle || dedication !== book.dedication || closing !== book.closing;
  const submit = async () => {
    setBusy(true);
    setErrors({});
    setError(null);
    try {
      await save('', 'PATCH', { title, subtitle, dedication, closing });
      toast('Storybook details saved.');
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const setCover = async (id: string) => {
    setError(null);
    try {
      await save('', 'PATCH', { coverAssetId: id === 'none' ? null : id });
      toast(id === 'none' ? 'The cover has no photo now.' : 'Cover photo chosen.');
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <section aria-labelledby="details-heading" className="space-y-4 rounded-card border border-parchment-300 bg-ivory-50 p-5 sm:p-6">
      <h2 id="details-heading" className="font-display text-xl text-ink-900">
        Cover and dedication
      </h2>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Title" value={title} onChange={setTitle} errors={errors['title']} isRequired maxLength={LIMITS.storybookTitle.max} />
        <TextField label="Subtitle (optional)" value={subtitle} onChange={setSubtitle} errors={errors['subtitle']} maxLength={LIMITS.storybookSubtitle.max} />
      </div>
      {covers.length > 0 && <SelectField label="Cover photo" value={book.coverAssetId ?? 'none'} onChange={(v) => void setCover(v)} options={[{ id: 'none', label: 'No photo on the cover' }, ...covers]} className="max-w-xl" />}
      <TextAreaField label="Dedication (optional)" value={dedication} onChange={setDedication} errors={errors['dedication']} rows={2} maxLength={LIMITS.storybookDedication.max} placeholder="For Priya and Arjun, so you know where you come from." />
      <TextAreaField label="Closing words (optional)" value={closing} onChange={setClosing} errors={errors['closing']} rows={3} maxLength={LIMITS.storybookClosing.max} description="Printed on the last page, with the date you download the PDF." />
      <Button onPress={() => void submit()} isDisabled={busy || !changed || !title.trim()}>
        {busy ? 'Saving…' : 'Save details'}
      </Button>
    </section>
  );
}

function Introduction({ book }: { book: StorybookDetailDto }) {
  const save = useBookSave(book);
  const { toast } = useAnnouncer();
  const [text, setText] = useState(book.introduction);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const provenance = textOriginProvenance(book.introductionOrigin);
  const flags = book.introductionFlags;
  const run = async (json: Record<string, unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await save('', 'PATCH', json);
      toast(done);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="intro-heading" className="space-y-3 rounded-card border border-parchment-300 bg-ivory-50 p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="intro-heading" className="font-display text-xl text-ink-900">
          Introduction
        </h2>
        {provenance && <ProvenanceBadge provenance={provenance} long />}
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {flags?.needsReview && <Notice tone="warning">A memory this introduction drew on was deleted. Read it again and change anything that no longer fits.</Notice>}
      {book.introductionOrigin === 'ai_draft' && text === book.introduction && (flags?.novel.length ?? 0) > 0 && (
        <div className="rounded-input border-l-4 border-dashed border-info-700 bg-parchment-100 p-3 font-display text-base leading-relaxed text-ink-900">
          <p className="mb-1 font-sans text-sm text-ink-700">Highlighted words aren’t in the storybook’s memories. Check them:</p>
          <FlaggedText text={book.introduction} flags={flags?.novel ?? []} />
        </div>
      )}
      {flags?.lengthWarning && book.introductionOrigin === 'ai_draft' && <p className="text-sm text-ink-700">This introduction is long compared with the memories it draws on. Details may have been added.</p>}
      <TextAreaField label="The words that open the book" value={text} onChange={setText} rows={6} maxLength={LIMITS.storybookIntroduction.max} inputClassName="font-display text-lg" />
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" isDisabled={busy || text === book.introduction} onPress={() => void run({ introduction: text }, 'Introduction saved.')}>
          Save the introduction
        </Button>
        {book.introductionOrigin === 'ai_draft' && text === book.introduction && (
          <Button variant="quiet" size="sm" isDisabled={busy} onPress={() => void run({ approveIntroduction: true }, 'Approved as written.')}>
            Approve as written
          </Button>
        )}
      </div>
    </section>
  );
}

function WritingHelp({ book }: { book: StorybookDetailDto }) {
  const qc = useQueryClient();
  const save = useBookSave(book);
  const caps = useCapabilities();
  const consents = useConsents();
  const setConsent = useSetConsent();
  const { announce } = useAnnouncer();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const job = latestJobs(book.jobs).find((j) => j.kind === 'storybook_narrative');
  useJobAnnouncements(book.jobs);
  const info = caps.data?.generation;
  const granted = consents.data?.consents.ai_generation?.granted ?? false;
  const request = async () => {
    setBusy(true);
    setError(null);
    try {
      await save('/narrative', 'POST', {});
      announce('Drafting the introduction and bridging paragraphs. They appear here when they’re ready.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const retry = async (id: string) => {
    setBusy(true);
    try {
      await api(`/api/jobs/${id}/retry`, { method: 'POST' });
      void qc.invalidateQueries({ queryKey: keys.storybook(book.id) });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  let body;
  if (job && isActive(job)) body = <p role="status">Drafting the introduction and bridging paragraphs{info?.label ? ` with ${info.label}` : ''}… They’ll be labeled “AI draft” until you edit or approve them.</p>;
  else if (!info?.available) body = <p>This server doesn’t offer AI writing help. Write the introduction and the bridging paragraphs yourself; they’ll be labeled “Written by you”.</p>;
  else if (!granted)
    body = (
      <>
        <p>AI writing help is off. If you turn it on: {aiPlainDescription('generation', info)} Only the storybook’s own memories are used, never ones marked “Keep out of AI”.</p>
        <Button variant="secondary" size="sm" className="mt-3" isDisabled={setConsent.isPending} onPress={() => setConsent.mutate({ capability: 'ai_generation', granted: true })}>
          Turn on AI writing help
        </Button>
      </>
    );
  else
    body = (
      <>
        <p>Echoes can draft an introduction and a short paragraph leading into each memory, using only this storybook’s memories. Anything that isn’t in them is highlighted. Paragraphs you wrote are never replaced.</p>
        <Button className="mt-3" onPress={() => void request()} isDisabled={busy} icon={<Sparkles aria-hidden="true" className="size-4" />}>
          {busy ? 'Asking…' : 'Draft the introduction and paragraphs'}
        </Button>
      </>
    );
  return (
    <section aria-labelledby="help-heading" className="space-y-2 rounded-card border border-info-700/40 bg-ivory-50 p-5 text-base text-ink-700">
      <h2 id="help-heading" className="font-display text-lg text-ink-900">
        Writing help
      </h2>
      {job?.status === 'failed' && !isActive(job) && (
        <Notice tone="danger" title="The last draft didn’t work" action={<Button variant="secondary" size="sm" isDisabled={busy} onPress={() => void retry(job.id)}>Try again</Button>}>
          {job.errorMessage ?? 'The AI service didn’t answer properly.'}
        </Notice>
      )}
      {error && <Notice tone="danger">{error}</Notice>}
      {body}
    </section>
  );
}

function OrderList({ book }: { book: StorybookDetailDto }) {
  const save = useBookSave(book);
  const { announce } = useAnnouncer();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const entries = book.entries;
  const saveOrder = async (ids: string[], message: string) => {
    setBusy(true);
    setError(null);
    try {
      await save('/entries/order', 'PUT', { entryIds: ids });
      announce(message);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const move = (index: number, delta: number) => {
    const ids = entries.map((e) => e.id);
    const to = index + delta;
    if (to < 0 || to >= ids.length) return;
    const [moved] = ids.splice(index, 1);
    if (!moved) return;
    ids.splice(to, 0, moved);
    void saveOrder(ids, `Moved “${entries[index]?.memory.title ?? ''}” to position ${to + 1}.`);
  };
  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (dragKeys) => [...dragKeys].map((k) => ({ 'text/plain': entries.find((e) => e.id === k)?.memory.title ?? String(k) })),
    onReorder: (e) => {
      const ids = entries.map((x) => x.id);
      const moving = ids.filter((id) => e.keys.has(id));
      const rest = ids.filter((id) => !e.keys.has(id));
      const at = rest.indexOf(String(e.target.key));
      if (at < 0) return;
      rest.splice(e.target.dropPosition === 'before' ? at : at + 1, 0, ...moving);
      void saveOrder(rest, 'The order was changed.');
    },
  });
  return (
    <section aria-labelledby="order-heading" className="space-y-3">
      <h2 id="order-heading" className="font-display text-xl text-ink-900">
        Order
      </h2>
      <p className="text-base text-ink-700">Drag a memory by its handle, or use the arrows. The book and the PDF follow this order.</p>
      {error && <Notice tone="danger">{error}</Notice>}
      <GridList aria-label="Order of the memories in this storybook" items={entries} dragAndDropHooks={dragAndDropHooks} className="space-y-1.5 rounded-card border border-parchment-300 bg-parchment-100 p-2 outline-none data-focus-visible:outline-2 data-focus-visible:outline-amber-700">
        {(e) => {
          const index = entries.findIndex((x) => x.id === e.id);
          return (
            <GridListItem id={e.id} textValue={e.memory.title} className="flex items-center gap-2 rounded-input bg-ivory-50 px-2 py-1 outline-none data-dragging:opacity-50 data-focus-visible:outline-2 data-focus-visible:outline-amber-700 data-drop-target:ring-2 data-drop-target:ring-amber-700">
              <AriaButton slot="drag" aria-label={`Drag “${e.memory.title}”`} className="flex size-11 shrink-0 cursor-grab items-center justify-center rounded-input text-ink-700 outline-none data-focus-visible:outline-2 data-focus-visible:outline-amber-700">
                <GripVertical aria-hidden="true" className="size-5" />
              </AriaButton>
              <span className="w-8 shrink-0 font-mono text-sm text-ink-700">{index + 1}.</span>
              <span className="min-w-0 flex-1 truncate text-base text-ink-900">{e.memory.title}</span>
              <span className="hidden text-sm text-ink-700 sm:inline">{dateLabel(e.memory.date)}</span>
              <IconButton label={`Move “${e.memory.title}” up`} icon={<ArrowUp className="size-4" />} isDisabled={busy || index === 0} onPress={() => move(index, -1)} />
              <IconButton label={`Move “${e.memory.title}” down`} icon={<ArrowDown className="size-4" />} isDisabled={busy || index === entries.length - 1} onPress={() => move(index, 1)} />
            </GridListItem>
          );
        }}
      </GridList>
    </section>
  );
}

function EntriesDialog({ book, onClose }: { book: StorybookDetailDto; onClose: () => void }) {
  const save = useBookSave(book);
  const { toast } = useAnnouncer();
  const [selected, setSelected] = useState(() => book.entries.map((e) => e.memoryId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await save('/entries', 'PUT', { memoryIds: selected });
      toast('The storybook’s memories were updated. New ones are placed by date.');
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <ModalDialog isOpen onOpenChange={(o) => !o && onClose()} title="Choose the memories" size="lg">
      <div className="space-y-4">
        {error && <Notice tone="danger">{error}</Notice>}
        <MemoryPicker selected={selected} onChange={setSelected} />
        <p className="text-sm text-ink-700">Memories you keep stay where they are, with their paragraphs and quotations. Taking one out removes its paragraph from the book, not the memory from your archive.</p>
        <div className="flex gap-3">
          <Button onPress={() => void submit()} isDisabled={busy || selected.length === 0}>
            {busy ? 'Saving…' : 'Save the selection'}
          </Button>
          <Button variant="secondary" onPress={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}

export default function StorybookPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const session = useSession();
  const query = useStorybook(id);
  const book = query.data;
  useDocumentTitle(book?.title ?? 'Storybook');
  const [tab, setTab] = useState<'edit' | 'preview'>('edit');
  const [sharing, setSharing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (query.isPending) return <Skeleton className="h-72" />;
  if (query.isError || !book) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <EmptyState title={notFound ? 'We couldn’t find that storybook' : 'This storybook didn’t load'} action={<ButtonLink href="/storybooks">See your storybooks</ButtonLink>}>
        {notFound ? 'It may have been deleted.' : errorMessage(query.error)}
      </EmptyState>
    );
  }
  const published = book.status === 'published';

  const publish = async (value: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const detail = await api<StorybookDetailDto>(`/api/storybooks/${book.id}/publish`, { method: 'POST', json: { published: value } });
      qc.setQueryData(keys.storybook(book.id), detail);
      void qc.invalidateQueries({ queryKey: keys.storybooks });
      toast(value ? 'Published. You can share it now; you can still edit it.' : 'Back to draft. Existing shares stop working until you publish again.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const removeEntry = async (entryId: string) => {
    setError(null);
    try {
      const detail = await api<StorybookDetailDto>(`/api/storybooks/${book.id}/entries`, { method: 'PUT', json: { memoryIds: book.entries.filter((e) => e.id !== entryId).map((e) => e.memoryId) } });
      qc.setQueryData(keys.storybook(book.id), detail);
      void qc.invalidateQueries({ queryKey: keys.storybooks });
      toast('Taken out of the storybook. The memory is still in your archive.');
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await api(`/api/storybooks/${book.id}`, { method: 'DELETE' });
      qc.removeQueries({ queryKey: keys.storybook(book.id) });
      void qc.invalidateQueries({ queryKey: keys.storybooks });
      toast(`“${book.title}” was deleted. Its memories are still in your archive.`);
      void navigate('/storybooks');
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
      setDeleting(false);
    }
  };

  return (
    <article aria-labelledby="book-title" className="space-y-8">
      <nav aria-label="Breadcrumb" className="text-sm text-ink-700">
        <Link to="/storybooks" className="text-amber-700 underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-amber-700">
          Storybooks
        </Link>
        <span aria-hidden="true"> / </span>
        <span aria-current="page">{book.title}</span>
      </nav>
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-amber-700">Storybook · {book.entries.length} {book.entries.length === 1 ? 'memory' : 'memories'}</p>
          <h1 id="book-title" className="mt-2 font-display text-3xl text-ink-900">
            {book.title}
          </h1>
          {book.subtitle && <p className="mt-1 font-display text-xl italic text-ink-700">{book.subtitle}</p>}
          <div className="mt-3 flex flex-wrap gap-1.5">
            <Badge tone={published ? 'success' : 'neutral'}>{published ? `Published ${book.publishedAt ? formatTimestamp(book.publishedAt) : ''}` : 'Draft'}</Badge>
            {book.needsReview && <Badge tone="danger">Needs review</Badge>}
            {book.isSample && <ProvenanceBadge provenance="sample" />}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/storybooks/${book.id}/export.pdf`} download className={buttonClass('secondary', 'md', 'no-underline')}>
            <Download aria-hidden="true" className="size-4" /> Download PDF
          </a>
          {published ? (
            <Button variant="secondary" onPress={() => void publish(false)} isDisabled={busy} icon={<Undo2 aria-hidden="true" className="size-4" />}>
              Back to draft
            </Button>
          ) : (
            <Button onPress={() => void publish(true)} isDisabled={busy || book.entries.length === 0} icon={<Send aria-hidden="true" className="size-4" />}>
              Publish
            </Button>
          )}
          <Button variant="secondary" onPress={() => setSharing(true)} isDisabled={!published} icon={<Share2 aria-hidden="true" className="size-4" />}>
            Share
          </Button>
          <Button variant="quiet" onPress={() => setDeleting(true)} icon={<Trash2 aria-hidden="true" className="size-4" />}>
            Delete
          </Button>
        </div>
      </header>
      {!published && <p className="text-base text-ink-700">Only published storybooks can be shared. Publishing doesn’t make it public: you still choose exactly who sees it.</p>}
      {book.needsReview && <Notice tone="warning" title="Something changed since this was written">A memory in this storybook was deleted, so its entry was removed. Check the introduction and the paragraphs around it, then publish again.</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}

      <Tabs selectedKey={tab} onSelectionChange={(k) => setTab(k === 'preview' ? 'preview' : 'edit')}>
        <TabList aria-label="Edit or preview" className="flex flex-wrap gap-2 rounded-card bg-parchment-100 p-1.5">
          <Tab id="edit" className={tabClass}>
            <PenLine aria-hidden="true" className="size-5" /> Edit
          </Tab>
          <Tab id="preview" className={tabClass}>
            <Eye aria-hidden="true" className="size-5" /> Preview
          </Tab>
        </TabList>
        <TabPanel id="edit" className="mt-8 space-y-8 outline-none">
          <DetailsForm key={`details-${book.title}-${book.subtitle}-${book.dedication.length}-${book.closing.length}`} book={book} />
          <WritingHelp book={book} />
          <Introduction key={`intro-${book.introductionOrigin ?? 'none'}-${book.introduction.length}`} book={book} />
          {book.entries.length === 0 ? (
            <EmptyState title="This storybook has no memories" action={<Button onPress={() => setChoosing(true)}>Choose memories</Button>}>
              Choose the memories it should hold.
            </EmptyState>
          ) : (
            <>
              <OrderList book={book} />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-xl text-ink-900">The memories</h2>
                <Button variant="secondary" onPress={() => setChoosing(true)} icon={<ListPlus aria-hidden="true" className="size-4" />}>
                  Add or remove memories
                </Button>
              </div>
              <ol className="space-y-6">
                {book.entries.map((e, i) => (
                  <li key={`${e.id}-${e.bridgeOrigin ?? 'none'}-${e.bridgeText.length}`}>
                    <EntryEditor book={book} entry={e} index={i} canRemove={book.entries.length > 1} onRemove={() => void removeEntry(e.id)} />
                  </li>
                ))}
              </ol>
            </>
          )}
        </TabPanel>
        <TabPanel id="preview" className="mt-8 outline-none">
          <p className="mb-6 text-base text-ink-700">This is the order of the PDF: cover, dedication, contents, entries and the closing page, which adds the date you download it.</p>
          <BookView book={bookModel(book, session.data?.user?.displayName ? `Memories of ${session.data.user.displayName}` : null)} footer="Made with Echoes." />
        </TabPanel>
      </Tabs>

      {choosing && <EntriesDialog book={book} onClose={() => setChoosing(false)} />}
      <ShareDialog
        isOpen={sharing}
        onOpenChange={setSharing}
        target={{ kind: 'storybook', id: book.id, title: book.title }}
        shares={book.shares}
        onChanged={() => {
          void qc.invalidateQueries({ queryKey: keys.storybook(book.id) });
          void qc.invalidateQueries({ queryKey: keys.shares });
        }}
      />
      <ConfirmDialog isOpen={deleting} onOpenChange={setDeleting} title={`Delete the storybook “${book.title}”?`} confirmLabel="Delete the storybook" destructive isPending={busy} onConfirm={() => void remove()}>
        <p>The storybook, its introduction and paragraphs are deleted, and anyone you shared it with loses access. The memories in it stay in your archive.</p>
      </ConfirmDialog>
    </article>
  );
}
