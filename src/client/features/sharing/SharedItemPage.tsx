// A shared storybook or memory, read-only (Req 39.4–39.5). Recipients get photo renditions (never
// originals with their metadata) and the recordings, and nothing else from the owner's archive.
import { Link, useParams } from 'react-router';
import { Download } from 'lucide-react';
import type { SharedItemDto, SharedMemoryDto } from '#shared/api-types.ts';
import { errorMessage } from '../../api/client.ts';
import { useSharedItem } from '../../api/queries.ts';
import { AudioPlayer } from '../../components/audio/AudioPlayer.tsx';
import { buttonClass, ButtonLink } from '../../components/ui/Button.tsx';
import { EmptyState, Skeleton } from '../../components/ui/Feedback.tsx';
import { PhotoView, VideoView } from '../../components/memory/MediaViews.tsx';
import { ProvenanceBadge } from '../../components/memory/Provenance.tsx';
import { BookView, type BookModel } from '../../components/storybook/BookView.tsx';
import { dateLabel } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { HIGHLIGHT_LABELS } from '../../lib/labels.ts';

const src = (shareId: string, assetId: string, variant: 'display' | 'thumb' | 'original' | 'poster') => `/api/shared/${shareId}/media/${assetId}?variant=${variant}`;

function toBook(item: SharedItemDto): BookModel {
  const s = item.storybook;
  return {
    title: s?.title ?? '',
    subtitle: s?.subtitle ?? '',
    dedication: s?.dedication ?? '',
    introduction: s?.introduction ?? '',
    introductionProvenance: s?.introductionProvenance ?? null,
    closing: s?.closing ?? '',
    coverSrc: null,
    byline: `Shared by ${item.ownerName}`,
    entries: item.entries.map((e) => ({
      id: e.id,
      title: e.title,
      dateLabel: dateLabel(e.date),
      text: e.text,
      textProvenance: e.textProvenance,
      bridgeText: e.bridgeText,
      bridgeProvenance: e.bridgeProvenance,
      quote: e.quote,
      photos: e.media.filter((m) => m.mediaType === 'image').map((m) => ({ id: m.id, src: src(item.shareId, m.id, m.hasDisplay ? 'display' : 'thumb'), alt: m.altText, caption: m.caption })),
      recordings: e.media.filter((m) => m.mediaType === 'audio').map((m) => ({ id: m.id, src: src(item.shareId, m.id, 'original'), durationMs: m.durationMs })),
      videos: e.media.filter((m) => m.mediaType === 'video').map((m) => ({ id: m.id, src: src(item.shareId, m.id, 'original') })),
      isSample: false,
    })),
  };
}

function SharedMemory({ shareId, memory, ownerName }: { shareId: string; memory: SharedMemoryDto; ownerName: string }) {
  return (
    <article aria-labelledby="shared-title" className="space-y-8">
      <header>
        <p className="font-mono text-xs uppercase tracking-[0.14em] text-amber-700">Shared by {ownerName} · {dateLabel(memory.date)}</p>
        <h1 id="shared-title" className="mt-2 font-display text-3xl text-ink-900">
          {memory.title}
        </h1>
        <p className="mt-2 text-base text-ink-700">Read-only. Only you can see this, because {ownerName} invited you.</p>
      </header>
      {memory.media.map((m) =>
        m.mediaType === 'image' ? (
          <PhotoView key={m.id} src={src(shareId, m.id, m.hasDisplay ? 'display' : 'thumb')} alt={m.altText || `Photograph in “${memory.title}”`} caption={m.caption} />
        ) : m.mediaType === 'audio' ? (
          <AudioPlayer key={m.id} src={src(shareId, m.id, 'original')} title={memory.title} durationMs={m.durationMs} peaks={null} />
        ) : m.mediaType === 'video' ? (
          <VideoView key={m.id} src={src(shareId, m.id, 'original')} title={memory.title} />
        ) : null,
      )}
      {memory.text && (
        <section aria-label="The memory" className="paper rounded-card border border-parchment-300 p-6 sm:p-8">
          <div className="mb-3">
            <ProvenanceBadge provenance={memory.textProvenance} long />
          </div>
          <p className="max-w-[70ch] whitespace-pre-wrap font-display text-lg leading-relaxed text-ink-900">{memory.text}</p>
        </section>
      )}
      {memory.transcript && (
        <section aria-label="Transcript" className="rounded-card border border-parchment-300 bg-ivory-50 p-6">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg text-ink-900">Transcript</h2>
            <ProvenanceBadge provenance={memory.transcript.provenance} long />
          </div>
          <p className="whitespace-pre-wrap text-base leading-relaxed text-ink-900">{memory.transcript.text}</p>
        </section>
      )}
      {memory.highlights.length > 0 && (
        <section aria-labelledby="shared-highlights">
          <h2 id="shared-highlights" className="mb-3 font-display text-xl text-ink-900">
            Highlights
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {memory.highlights.map((h, i) => (
              <li key={i} className="rounded-card border border-parchment-300 bg-parchment-100 p-4">
                <p className="font-mono text-xs uppercase tracking-[0.12em] text-amber-700">{HIGHLIGHT_LABELS[h.kind]}</p>
                <p className="font-display text-lg text-ink-900">{h.text}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}

export default function SharedItemPage() {
  const { shareId } = useParams();
  const query = useSharedItem(shareId);
  const item = query.data;
  useDocumentTitle(item?.storybook?.title ?? item?.entries[0]?.title ?? 'Shared with you');

  if (query.isPending) return <Skeleton className="h-72" />;
  if (query.isError || !item || !shareId) {
    return (
      <EmptyState title="This isn’t available anymore" action={<ButtonLink href="/shared">See what’s shared with you</ButtonLink>}>
        {query.isError ? errorMessage(query.error) : 'The person who shared it may have withdrawn it.'}
      </EmptyState>
    );
  }

  return (
    <div className="space-y-6">
      <nav aria-label="Breadcrumb" className="text-sm text-ink-700">
        <Link to="/shared" className="text-amber-700 underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-amber-700">
          Shared with me
        </Link>
      </nav>
      {item.kind === 'storybook' && item.storybook ? (
        <>
          <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.14em] text-amber-700">A storybook shared by {item.ownerName}</p>
              <h1 className="mt-2 font-display text-3xl text-ink-900">{item.storybook.title}</h1>
              <p className="mt-1 text-base text-ink-700">Read-only. Only you can see this, because {item.ownerName} invited you.</p>
            </div>
            {item.allowDownload && (
              <a href={`/api/shared/${item.shareId}/export.pdf`} download className={buttonClass('secondary', 'md', 'no-underline')}>
                <Download aria-hidden="true" className="size-4" /> Download PDF
              </a>
            )}
          </header>
          <BookView book={toBook(item)} />
        </>
      ) : item.entries[0] ? (
        <SharedMemory shareId={item.shareId} memory={item.entries[0]} ownerName={item.ownerName} />
      ) : (
        <EmptyState title="This shared memory is empty">There is nothing to show.</EmptyState>
      )}
    </div>
  );
}
