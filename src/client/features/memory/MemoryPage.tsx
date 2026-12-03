// Memory detail (Req 10–13): media with accessible players and the transcript beside the recording,
// every text section labeled with its provenance, processing status with retry, editing with
// conflict handling (409), the camera-date suggestion, highlights, sharing and the trash.
import { useEffect, useRef, useState, type ComponentProps, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, BookOpen, CalendarCheck, Mic, Pencil, Plus, Share2, ShieldOff, Trash2, X } from 'lucide-react';
import type { MediaAssetDto, MemoryDetailDto } from '#shared/api-types.ts';
import type { FieldErrors } from '#shared/errors.ts';
import { LIMITS } from '#shared/limits.ts';
import { MONTH_NAMES, memoryDateToInput, parseIsoDate } from '#shared/memory-date.ts';
import { CATEGORY_LABELS, HIGHLIGHT_KINDS, KIND_LABELS, MEMORY_KINDS, ORIGINAL_MEDIUM_LABELS, type HighlightKind } from '#shared/vocab.ts';
import { api, ApiError, errorMessage, mediaUrl } from '../../api/client.ts';
import { invalidateArchive, keys, useMemory } from '../../api/queries.ts';
import { AudioPlayer } from '../../components/audio/AudioPlayer.tsx';
import { Button, ButtonLink, IconButton, TextLink } from '../../components/ui/Button.tsx';
import { cn } from '../../components/ui/cn.ts';
import { ConfirmDialog } from '../../components/ui/Dialog.tsx';
import { Badge, EmptyState, Notice, Skeleton } from '../../components/ui/Feedback.tsx';
import { focusFirstInvalid, SelectField, TextAreaField } from '../../components/ui/Field.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { JobsPanel } from '../../components/memory/JobsPanel.tsx';
import { DocumentView, MediaStatusNote, PhotoView, VideoView } from '../../components/memory/MediaViews.tsx';
import { MemoryFields, type MemoryFormState } from '../../components/memory/MemoryForm.tsx';
import { ProvenanceBadge } from '../../components/memory/Provenance.tsx';
import { MatchText } from '../../components/memory/TextMarks.tsx';
import { TranscriptView } from '../../components/memory/TranscriptView.tsx';
import { UploadDropZone, UploadList, mediaTypeOf, uploadFile, useUploads } from '../../components/memory/Uploads.tsx';
import { ShareDialog } from '../../components/sharing/ShareDialog.tsx';
import { dateLabel, formatTimestamp } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { DATE_SOURCE_LABELS, HIGHLIGHT_LABELS, HIGHLIGHT_ORIGIN_LABELS, hasRecording } from '../../lib/labels.ts';

function photoSrc(a: MediaAssetDto): string {
  return mediaUrl(a.id, a.hasDisplay ? 'display' : a.hasThumb ? 'thumb' : 'original');
}

function toForm(m: MemoryDetailDto): MemoryFormState {
  return {
    kind: m.kind,
    title: m.title,
    body: m.body,
    category: m.category,
    originalMedium: m.originalMedium,
    date: memoryDateToInput(m.date),
    lifeChapterId: m.lifeChapterId,
    aiExcluded: m.aiExcluded,
    personIds: m.people.map((p) => p.id),
    placeIds: m.places.map((p) => p.id),
    tags: m.tags,
  };
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join('\u0000') === [...b].sort().join('\u0000');

// --- Editing ------------------------------------------------------------------------------------

function EditMemory({ memory, onDone }: { memory: MemoryDetailDto; onDone: () => void }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const query = useMemory(memory.id);
  const form = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState<MemoryFormState>(() => toForm(memory));
  const [original] = useState(() => toForm(memory));
  const [baseUpdatedAt, setBaseUpdatedAt] = useState(memory.updatedAt);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [conflict, setConflict] = useState<MemoryDetailDto | 'pending' | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setMessage(null);
    try {
      const dateChanged = JSON.stringify(value.date) !== JSON.stringify(original.date);
      let detail = await api<MemoryDetailDto>(`/api/memories/${memory.id}`, {
        method: 'PATCH',
        json: {
          expectedUpdatedAt: baseUpdatedAt,
          kind: value.kind,
          title: value.title,
          body: value.body,
          category: value.category,
          originalMedium: value.originalMedium,
          lifeChapterId: value.lifeChapterId,
          aiExcluded: value.aiExcluded,
          ...(dateChanged ? { date: value.date, dateSource: 'user' } : {}),
        },
      });
      if (!sameList(value.personIds, original.personIds) || !sameList(value.placeIds, original.placeIds) || !sameList(value.tags, original.tags)) {
        detail = await api<MemoryDetailDto>(`/api/memories/${memory.id}/links`, { method: 'PUT', json: { personIds: value.personIds, placeIds: value.placeIds, tags: value.tags } });
      }
      qc.setQueryData(keys.memory(memory.id), detail);
      invalidateArchive(qc);
      toast('Your changes are saved.');
      onDone();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'CONFLICT') setConflict('pending');
      else if (error instanceof ApiError && Object.keys(error.fieldErrors).length) {
        setErrors(error.fieldErrors);
        focusFirstInvalid(form.current);
      } else setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const loadLatest = async () => {
    const fresh = await query.refetch();
    if (fresh.data) {
      setBaseUpdatedAt(fresh.data.updatedAt);
      setConflict(fresh.data);
    }
  };

  return (
    <form ref={form} onSubmit={(e) => void save(e)} noValidate className="space-y-6" aria-labelledby="edit-heading">
      <h2 id="edit-heading" className="font-display text-xl text-ink-900">
        Edit this memory
      </h2>
      {conflict === 'pending' && (
        <Notice tone="warning" title="This memory changed since you opened it" action={<Button variant="secondary" size="sm" onPress={() => void loadLatest()}>Load the latest version</Button>}>
          Someone or something saved a newer version (for example in another tab). Your unsaved text stays in the form below.
        </Notice>
      )}
      {conflict && conflict !== 'pending' && (
        <Notice tone="info" title="The latest version is loaded">
          <p>
            It is titled “{conflict.title}” and was saved {formatTimestamp(conflict.updatedAt)}. Your edits are still in the form. Saving now replaces the latest version with what you see below.
          </p>
          {conflict.body !== value.body && (
            <details className="mt-2">
              <summary className="cursor-pointer font-semibold text-ink-900">Show the latest saved text</summary>
              <p className="mt-2 whitespace-pre-wrap font-display text-base">{conflict.body || '(empty)'}</p>
            </details>
          )}
        </Notice>
      )}
      {message && <Notice tone="danger">{message}</Notice>}
      <MemoryFields value={value} onChange={setValue} errors={errors} kinds={MEMORY_KINDS.map((k) => ({ id: k, label: KIND_LABELS[k] }))} bodyLabel={memory.kind === 'letter' ? 'The letter’s text' : 'What you wrote'} />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="lg" isDisabled={busy}>
          {busy ? 'Saving…' : 'Save changes'}
        </Button>
        <Button variant="secondary" size="lg" onPress={onDone} isDisabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

// --- Media --------------------------------------------------------------------------------------

function MediaEditor({ asset, onClose }: { asset: MediaAssetDto; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const [caption, setCaption] = useState(asset.caption);
  const [altText, setAltText] = useState(asset.altText);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/media/${asset.id}`, { method: 'PATCH', json: { caption, ...(asset.mediaType === 'image' ? { altText } : {}) } });
      void qc.invalidateQueries({ queryKey: keys.memory(asset.memoryId) });
      toast('Description saved.');
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4 rounded-card border border-parchment-300 bg-ivory-50 p-4">
      {error && <Notice tone="danger">{error}</Notice>}
      {asset.mediaType === 'image' && (
        <TextAreaField label="Describe the photo for people who can’t see it" description="For example: “Four children on a beach holding a red kite, the sea behind them.”" value={altText} onChange={setAltText} rows={3} maxLength={LIMITS.altText.max} />
      )}
      <TextAreaField label="Caption" description="Shown under the file, and searchable." value={caption} onChange={setCaption} rows={2} maxLength={LIMITS.caption.max} />
      <div className="flex gap-3">
        <Button onPress={() => void save()} isDisabled={busy}>
          {busy ? 'Saving…' : 'Save description'}
        </Button>
        <Button variant="secondary" onPress={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function ExifSuggestion({ memory, asset }: { memory: MemoryDetailDto; asset: MediaAssetDto }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const day = asset.exifTakenAt ? parseIsoDate(asset.exifTakenAt.slice(0, 10)) : null;
  if (!day || hidden || memory.dateSource === 'exif_accepted') return null;
  const iso = asset.exifTakenAt?.slice(0, 10) ?? '';
  if (memory.date.precision === 'day' && memory.date.start === iso) return null;
  const label = `${day.day} ${MONTH_NAMES[day.month - 1] ?? ''} ${day.year}`;
  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      const detail = await api<MemoryDetailDto>(`/api/memories/${memory.id}`, {
        method: 'PATCH',
        json: { expectedUpdatedAt: memory.updatedAt, date: { precision: 'day', year: day.year, month: day.month, day: day.day }, dateSource: 'exif_accepted' },
      });
      qc.setQueryData(keys.memory(memory.id), detail);
      invalidateArchive(qc);
      toast(`The memory is now dated ${label}.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Notice
      tone="info"
      title={`The camera recorded this photo on ${label}`}
      action={
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onPress={() => void accept()} isDisabled={busy} icon={<CalendarCheck aria-hidden="true" className="size-4" />}>
            Use this date
          </Button>
          <Button variant="quiet" size="sm" onPress={() => setHidden(true)}>
            No thanks
          </Button>
        </div>
      }
    >
      Use it as the memory’s date? Cameras are sometimes set wrong, so it only becomes the date if you accept it.
      {error && <span className="mt-1 block text-danger-700">{error}</span>}
    </Notice>
  );
}

function MediaItem({ memory, asset, index, match }: { memory: MemoryDetailDto; asset: MediaAssetDto; index: number; match: string | null }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const transcript = memory.transcripts.find((t) => t.mediaAssetId === asset.id) ?? null;
  const count = memory.media.length;
  const refresh = () => void qc.invalidateQueries({ queryKey: keys.memory(memory.id) });

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      refresh();
      toast(done);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setRemoving(false);
    }
  };
  const move = (delta: number) => {
    const ids = memory.media.map((m) => m.id);
    const to = index + delta;
    if (to < 0 || to >= ids.length) return;
    [ids[index], ids[to]] = [ids[to] ?? '', ids[index] ?? ''];
    void run(() => api(`/api/memories/${memory.id}/media/order`, { method: 'PUT', json: { assetIds: ids } }), `Moved “${asset.originalFilename}” ${delta < 0 ? 'earlier' : 'later'}.`);
  };

  return (
    <li className="space-y-3">
      {asset.status !== 'ready' ? (
        <MediaStatusNote asset={asset} retrying={busy} onRetry={() => void run(() => api(`/api/media/${asset.id}/retry`, { method: 'POST' }), 'Trying again. The status updates by itself.')} />
      ) : asset.mediaType === 'image' ? (
        <>
          <PhotoView src={photoSrc(asset)} alt={asset.altText || `Photograph from “${memory.title}” (no description written yet)`} caption={asset.caption} />
          <ExifSuggestion memory={memory} asset={asset} />
        </>
      ) : asset.mediaType === 'audio' ? (
        <div className="grid gap-4 xl:grid-cols-2">
          <div className="space-y-2">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink-700">
              <Mic aria-hidden="true" className="size-4 text-amber-700" /> Original recording, kept exactly as it was saved
            </p>
            <AudioPlayer src={mediaUrl(asset.id)} title={memory.title} durationMs={asset.durationMs} peaks={asset.waveform} audioRef={audioRef} />
            {asset.caption && <p className="font-display italic text-ink-700">{asset.caption}</p>}
          </div>
          {transcript ? (
            <TranscriptView transcript={transcript} mediaRef={audioRef} match={match} />
          ) : (
            <div className="rounded-card border border-dashed border-parchment-300 bg-ivory-50 p-5 text-base text-ink-700">
              <p className="font-semibold text-ink-900">No transcript yet</p>
              <p className="mt-1">A transcript lets people who can’t hear the recording read it, and makes it searchable.</p>
              <ButtonLink href={`/studio/${memory.id}`} variant="secondary" size="sm" className="mt-3">
                Transcribe or type it
              </ButtonLink>
            </div>
          )}
        </div>
      ) : asset.mediaType === 'video' ? (
        <div className="space-y-4">
          <VideoView src={mediaUrl(asset.id)} poster={asset.hasPoster ? mediaUrl(asset.id, 'poster') : undefined} title={memory.title} segments={transcript?.segments ?? null} videoRef={videoRef} />
          {transcript && <TranscriptView transcript={transcript} mediaRef={videoRef} match={match} />}
        </div>
      ) : (
        <DocumentView href={mediaUrl(asset.id)} downloadHref={mediaUrl(asset.id, 'original', true)} name={asset.originalFilename} sizeBytes={asset.sizeBytes} caption={asset.caption} />
      )}
      {error && <p className="text-base text-danger-700">{error}</p>}
      {editing ? (
        <MediaEditor asset={asset} onClose={() => setEditing(false)} />
      ) : (
        <div className="flex flex-wrap items-center gap-1">
          {asset.status === 'ready' && (
            <Button variant="quiet" size="sm" onPress={() => setEditing(true)} icon={<Pencil aria-hidden="true" className="size-4" />}>
              {asset.mediaType === 'image' ? 'Edit description and caption' : 'Edit caption'}
            </Button>
          )}
          {count > 1 && (
            <>
              <IconButton label={`Move “${asset.originalFilename}” earlier`} icon={<ArrowUp className="size-4" />} isDisabled={index === 0 || busy} onPress={() => move(-1)} />
              <IconButton label={`Move “${asset.originalFilename}” later`} icon={<ArrowDown className="size-4" />} isDisabled={index === count - 1 || busy} onPress={() => move(1)} />
            </>
          )}
          <Button variant="quiet" size="sm" onPress={() => setRemoving(true)} icon={<X aria-hidden="true" className="size-4" />}>
            Remove this file
          </Button>
        </div>
      )}
      <ConfirmDialog
        isOpen={removing}
        onOpenChange={setRemoving}
        title={`Remove “${asset.originalFilename}”?`}
        confirmLabel="Remove the file"
        destructive
        isPending={busy}
        onConfirm={() => void run(() => api(`/api/media/${asset.id}`, { method: 'DELETE' }), 'The file was removed.')}
      >
        <p>This deletes the file{asset.mediaType === 'audio' || asset.mediaType === 'video' ? ' and its transcripts' : ''} for good. The rest of the memory stays.</p>
      </ConfirmDialog>
    </li>
  );
}

function AddFiles({ memoryId }: { memoryId: string }) {
  const qc = useQueryClient();
  const uploads = useUploads();
  const [consented, setConsented] = useState(false);
  const onFiles = async (files: File[]) => {
    for (const f of files) {
      const key = uploads.add(f);
      const type = mediaTypeOf(f);
      if (!type) {
        uploads.update(key, { status: 'failed', error: 'Echoes can’t keep this kind of file. Use photos, recordings, videos or PDFs.' });
        continue;
      }
      await uploadFile(memoryId, f, f.name, type, (p) => uploads.update(key, p));
    }
    invalidateArchive(qc);
  };
  return (
    <div className="space-y-3">
      <UploadDropZone onFiles={(f) => void onFiles(f)} consented={consented} onConsentedChange={setConsented} label="Drop more photos, recordings, videos or PDF pages here" />
      <UploadList items={uploads.items} />
    </div>
  );
}

// --- Highlights ---------------------------------------------------------------------------------

function Highlights({ memory }: { memory: MemoryDetailDto }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const [kind, setKind] = useState<HighlightKind>('lesson');
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<MemoryDetailDto>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      const detail = await fn();
      qc.setQueryData(keys.memory(memory.id), detail);
      void qc.invalidateQueries({ queryKey: ['memories'] });
      toast(done);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const add = async () => {
    if (!text.trim()) return;
    const ok = await run(() => api<MemoryDetailDto>(`/api/memories/${memory.id}/highlights`, { method: 'POST', json: { kind, text: text.trim() } }), 'Highlight saved.');
    if (ok) {
      setText('');
      setAdding(false);
    }
  };
  return (
    <section aria-labelledby="highlights-heading" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="highlights-heading" className="font-display text-xl text-ink-900">
          Highlights
        </h2>
        {!adding && (
          <Button variant="quiet" size="sm" onPress={() => setAdding(true)} icon={<Plus aria-hidden="true" className="size-4" />}>
            Add a highlight
          </Button>
        )}
      </div>
      {memory.highlights.length === 0 && !adding && <p className="text-base text-ink-700">Save the lessons, moments and feelings in this memory, so you can find them again.</p>}
      {error && <p className="text-base text-danger-700">{error}</p>}
      <ul className="grid gap-3 sm:grid-cols-2">
        {memory.highlights.map((h) => (
          <li key={h.id} className="rounded-card border border-parchment-300 bg-parchment-100 p-4">
            <div className="flex items-start justify-between gap-2">
              <p className="font-mono text-xs uppercase tracking-[0.12em] text-amber-700">{HIGHLIGHT_LABELS[h.kind]}</p>
              <IconButton label={`Delete the highlight “${h.text.slice(0, 40)}”`} icon={<X className="size-4" />} isDisabled={busy} onPress={() => void run(() => api<MemoryDetailDto>(`/api/memories/${memory.id}/highlights/${h.id}`, { method: 'DELETE' }), 'Highlight deleted.')} />
            </div>
            <p className="font-display text-lg text-ink-900">{h.text}</p>
            {h.evidenceQuote && <p className="mt-1 text-sm text-ink-700">From your words: “{h.evidenceQuote}”</p>}
            <p className="mt-2 text-sm text-ink-700">{HIGHLIGHT_ORIGIN_LABELS[h.origin]}</p>
          </li>
        ))}
      </ul>
      {adding && (
        <div className="space-y-3 rounded-card border border-parchment-300 bg-ivory-50 p-4">
          <SelectField label="Kind of highlight" value={kind} onChange={(v) => setKind(v as HighlightKind)} options={HIGHLIGHT_KINDS.map((k) => ({ id: k, label: HIGHLIGHT_LABELS[k] }))} className="max-w-xs" />
          <TextAreaField label="The highlight, in your words" value={text} onChange={setText} rows={3} maxLength={LIMITS.highlight.max} />
          <div className="flex gap-3">
            <Button onPress={() => void add()} isDisabled={busy || !text.trim()}>
              {busy ? 'Saving…' : 'Save highlight'}
            </Button>
            <Button variant="secondary" onPress={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

// --- Details ------------------------------------------------------------------------------------

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="py-2">
      <dt className="text-sm font-semibold text-ink-700">{term}</dt>
      <dd className="mt-0.5 text-base text-ink-900">{children}</dd>
    </div>
  );
}

function DetailsAside({ memory, onShare }: { memory: MemoryDetailDto; onShare: () => void }) {
  const accepted = memory.shares.filter((s) => s.status === 'accepted').length;
  const pending = memory.shares.filter((s) => s.status === 'pending').length;
  return (
    <aside aria-label="Details" className="space-y-6">
      <dl className="divide-y divide-parchment-300 rounded-card border border-parchment-300 bg-parchment-100 px-5 py-2">
        <Detail term="When">
          {dateLabel(memory.date)}
          {memory.date.note && <span className="block text-sm text-ink-700">“{memory.date.note}”</span>}
          {memory.dateSource && memory.date.precision !== 'unknown' && <span className="block text-sm text-ink-700">{DATE_SOURCE_LABELS[memory.dateSource]}</span>}
        </Detail>
        <Detail term="Category">{CATEGORY_LABELS[memory.category]}</Detail>
        {memory.originalMedium && <Detail term="Originally">{ORIGINAL_MEDIUM_LABELS[memory.originalMedium]}</Detail>}
        <Detail term="People">
          {memory.people.length ? (
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              {memory.people.map((p) => (
                <TextLink key={p.id} href={`/people/${p.id}`}>
                  {p.name}
                </TextLink>
              ))}
            </span>
          ) : (
            <span className="text-ink-700">No one linked yet</span>
          )}
        </Detail>
        <Detail term="Places">
          {memory.places.length ? (
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              {memory.places.map((p) => (
                <TextLink key={p.id} href={`/places/${p.id}`}>
                  {p.name}
                </TextLink>
              ))}
            </span>
          ) : (
            <span className="text-ink-700">No place linked yet</span>
          )}
        </Detail>
        {memory.tags.length > 0 && (
          <Detail term="Tags">
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              {memory.tags.map((t) => (
                <TextLink key={t} href={`/vault?tags=${encodeURIComponent(t)}`}>
                  #{t}
                </TextLink>
              ))}
            </span>
          </Detail>
        )}
        {memory.chapter && (
          <Detail term="Life chapter">
            <TextLink href={`/timeline?chapter=${memory.chapter.id}`}>{memory.chapter.title}</TextLink>
            <span className="block text-sm text-ink-700">{memory.chapter.membership === 'explicit' ? 'You placed it in this chapter' : 'Its date falls within this chapter'}</span>
          </Detail>
        )}
        <Detail term="Added">{formatTimestamp(memory.createdAt)}</Detail>
        {memory.updatedAt !== memory.createdAt && <Detail term="Last changed">{formatTimestamp(memory.updatedAt)}</Detail>}
        {memory.storybooks.length > 0 && (
          <Detail term="In storybooks">
            <span className="flex flex-col gap-1">
              {memory.storybooks.map((b) => (
                <TextLink key={b.id} href={`/storybooks/${b.id}`}>
                  {b.name}
                </TextLink>
              ))}
            </span>
          </Detail>
        )}
        <Detail term="Sharing">
          {accepted || pending ? `Shared with ${accepted} ${accepted === 1 ? 'person' : 'people'}${pending ? `, ${pending} invite${pending === 1 ? '' : 's'} not opened yet` : ''}` : 'Private. Only you can see it.'}
          <Button variant="quiet" size="sm" onPress={onShare} className="mt-1 -ml-3">
            Manage sharing
          </Button>
        </Detail>
        {memory.aiExcluded && (
          <Detail term="AI">
            <span className="flex items-start gap-2">
              <ShieldOff aria-hidden="true" className="mt-1 size-4 shrink-0 text-info-700" /> Kept out of AI. It’s never sent to an AI service.
            </span>
          </Detail>
        )}
      </dl>
    </aside>
  );
}

// --- Page ---------------------------------------------------------------------------------------

function TextSection({ title, provenance, children, tone = 'parchment', note }: { title: string; provenance: ComponentProps<typeof ProvenanceBadge>['provenance']; children: ReactNode; tone?: 'parchment' | 'letter' | 'story'; note?: ReactNode | undefined }) {
  return (
    <section aria-label={title} className={cn('p-6 sm:p-8', tone === 'letter' ? 'deckled bg-parchment-200 pt-9' : tone === 'story' ? 'rounded-card border border-parchment-300 bg-ivory-50' : 'paper rounded-card border border-parchment-300')}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="font-display text-xl text-ink-900">{title}</h2>
        <ProvenanceBadge provenance={provenance} long />
      </div>
      {note && <p className="mb-3 text-sm text-ink-700">{note}</p>}
      <div className={cn('max-w-[70ch] whitespace-pre-wrap font-display text-lg leading-relaxed text-ink-900', tone === 'letter' && 'italic')}>{children}</div>
    </section>
  );
}

export default function MemoryPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const match = params.get('match');
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast, announce } = useAnnouncer();
  const query = useMemory(id);
  const memory = query.data;
  useDocumentTitle(memory?.title ?? 'Memory');
  const [editing, setEditing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [trashing, setTrashing] = useState(false);
  const [addingFiles, setAddingFiles] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savedShown = useRef(false);

  // A memory that was just created arrives with `saved` in the history state (Req 49.3: the
  // server already confirmed it). Say so once, then clear the state so Back doesn't repeat it.
  useEffect(() => {
    const state = location.state as { saved?: boolean } | null;
    if (state?.saved && !savedShown.current) {
      savedShown.current = true;
      toast('Saved. This memory is safe in your vault.');
      void navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
    }
  }, [location, navigate, toast]);

  // Opening a search result scrolls to the passage that matched (Req 22.3).
  const loadedId = memory?.id;
  useEffect(() => {
    if (!loadedId || !match) return;
    const frame = requestAnimationFrame(() => {
      const mark = document.querySelector('[data-match]');
      if (mark) {
        mark.scrollIntoView({ block: 'center' });
        announce('The passage that matched your search is highlighted.');
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [loadedId, match, announce]);

  if (query.isPending) {
    return (
      <div role="status" aria-label="Loading the memory" className="space-y-6">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-72" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  if (query.isError || !memory) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <EmptyState
        title={notFound ? 'We couldn’t find that memory' : 'This memory didn’t load'}
        action={
          <>
            <ButtonLink href="/vault">Go to the vault</ButtonLink>
            {notFound ? (
              <ButtonLink href="/trash" variant="secondary">
                Look in the trash
              </ButtonLink>
            ) : (
              <Button variant="secondary" onPress={() => void query.refetch()}>
                Try again
              </Button>
            )}
          </>
        }
      >
        {notFound ? 'It may have been moved to the trash or deleted.' : errorMessage(query.error)}
      </EmptyState>
    );
  }

  const trash = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/memories/${memory.id}/trash`, { method: 'POST' });
      invalidateArchive(qc);
      toast(`“${memory.title}” is in the trash for ${LIMITS.trashRetentionDays} days.`, {
        action: {
          label: 'Undo',
          onAction: () => {
            void api(`/api/memories/${memory.id}/restore`, { method: 'POST' }).then(() => {
              invalidateArchive(qc);
              announce('The memory is back in your vault.');
            });
          },
        },
      });
      void navigate('/vault');
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
      setTrashing(false);
    }
  };

  const story = memory.currentStory;
  const recording = hasRecording(memory);

  return (
    <article aria-labelledby="memory-title">
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-ink-700">
        <Link to="/vault" className="text-amber-700 underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-amber-700">
          Memory Vault
        </Link>
        <span aria-hidden="true"> / </span>
        <span aria-current="page">{memory.title}</span>
      </nav>

      <header className="mb-8 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-amber-700">
            {KIND_LABELS[memory.kind]} · {dateLabel(memory.date)}
          </p>
          <h1 id="memory-title" className="mt-2 font-display text-2xl text-ink-900 md:text-3xl">
            {memory.title}
          </h1>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {memory.isSample && <ProvenanceBadge provenance="sample" />}
            {memory.aiExcluded && (
              <Badge tone="info" icon={<ShieldOff />}>
                Kept out of AI
              </Badge>
            )}
            {memory.needsAttention && <Badge tone="danger">Needs attention</Badge>}
          </div>
        </div>
        {!editing && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onPress={() => setEditing(true)} icon={<Pencil aria-hidden="true" className="size-4" />}>
              Edit
            </Button>
            {recording && (
              <ButtonLink href={`/studio/${memory.id}`} variant="secondary" icon={<Mic aria-hidden="true" className="size-4" />}>
                Voice to Story
              </ButtonLink>
            )}
            <Button variant="secondary" onPress={() => setSharing(true)} icon={<Share2 aria-hidden="true" className="size-4" />}>
              Share
            </Button>
            <ButtonLink href={`/storybooks?new=1&memoryIds=${memory.id}`} variant="secondary" icon={<BookOpen aria-hidden="true" className="size-4" />}>
              Start a storybook
            </ButtonLink>
            <Button variant="quiet" onPress={() => setTrashing(true)} icon={<Trash2 aria-hidden="true" className="size-4" />}>
              Move to trash
            </Button>
          </div>
        )}
      </header>

      {error && (
        <Notice tone="danger" className="mb-6">
          {error}
        </Notice>
      )}

      {editing ? (
        <EditMemory memory={memory} onDone={() => setEditing(false)} />
      ) : (
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-10">
            <JobsPanel memoryId={memory.id} jobs={memory.jobs} media={memory.media} studioHref={recording ? `/studio/${memory.id}` : null} />

            {memory.pendingDraft && (
              <Notice tone="info" title="An AI draft of this story is waiting for your review" action={<ButtonLink href={`/studio/${memory.id}`} size="sm">Review the draft</ButtonLink>}>
                It isn’t part of your archive until you approve it.
              </Notice>
            )}

            {(memory.media.length > 0 || addingFiles) && (
              <section aria-labelledby="media-heading" className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id="media-heading" className="font-display text-xl text-ink-900">
                    {memory.media.length === 1 ? 'The original' : 'The originals'}
                  </h2>
                  <Button variant="quiet" size="sm" onPress={() => setAddingFiles((v) => !v)} icon={<Plus aria-hidden="true" className="size-4" />}>
                    {addingFiles ? 'Done adding files' : 'Add files'}
                  </Button>
                </div>
                <ul className="space-y-8">
                  {memory.media.map((a, i) => (
                    <MediaItem key={a.id} memory={memory} asset={a} index={i} match={match} />
                  ))}
                </ul>
                {addingFiles && <AddFiles memoryId={memory.id} />}
              </section>
            )}

            {memory.body.trim() && (
              <TextSection title={memory.kind === 'letter' ? 'The letter' : 'In your words'} provenance={memory.isSample ? 'sample' : 'written_by_you'} tone={memory.kind === 'letter' ? 'letter' : 'parchment'}>
                <MatchText text={memory.body} match={match} />
              </TextSection>
            )}

            {story && (
              <TextSection
                title="The story"
                provenance={story.provenance}
                tone="story"
                note={story.approvedAt && story.origin !== 'user_written' && story.origin !== 'sample' ? `Approved by you on ${formatTimestamp(story.approvedAt)}${story.provider ? `. Drafted with ${story.provider}` : ''}.` : undefined}
              >
                <MatchText text={story.content} match={match} />
              </TextSection>
            )}

            {!memory.body.trim() && !story && memory.media.length === 0 && (
              <EmptyState
                title="This memory is waiting for its story"
                action={
                  <>
                    <Button onPress={() => setEditing(true)}>Write it down</Button>
                    <Button variant="secondary" onPress={() => setAddingFiles(true)}>
                      Add a photo or recording
                    </Button>
                  </>
                }
              >
                Add the words, photos or recordings that belong to it.
              </EmptyState>
            )}

            {recording && !story && !memory.pendingDraft && memory.transcripts.length > 0 && (
              <Notice tone="info" title="Turn this recording into a story" action={<ButtonLink href={`/studio/${memory.id}`} size="sm" variant="secondary">Open Voice to Story</ButtonLink>}>
                Echoes can draft a readable story from the transcript for you to review, or you can write it yourself beside the transcript.
              </Notice>
            )}

            <Highlights memory={memory} />
          </div>
          <DetailsAside memory={memory} onShare={() => setSharing(true)} />
        </div>
      )}

      <ShareDialog
        isOpen={sharing}
        onOpenChange={setSharing}
        target={{ kind: 'memory', id: memory.id, title: memory.title }}
        shares={memory.shares}
        onChanged={() => {
          void qc.invalidateQueries({ queryKey: keys.memory(memory.id) });
          void qc.invalidateQueries({ queryKey: keys.shares });
        }}
      />
      <ConfirmDialog isOpen={trashing} onOpenChange={setTrashing} title={`Move “${memory.title}” to the trash?`} confirmLabel="Move to trash" destructive isPending={busy} onConfirm={() => void trash()}>
        <p>
          It disappears from your vault, search, the timeline, storybooks and anything you shared. You can restore it from the trash for {LIMITS.trashRetentionDays} days; after that it’s deleted for good.
        </p>
      </ConfirmDialog>
    </article>
  );
}
