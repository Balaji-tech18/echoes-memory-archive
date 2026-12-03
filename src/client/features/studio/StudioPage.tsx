// Voice to Story (Req 14–20): pick a recording, get or type its transcript, then draft, review and
// approve its story. Without AI the same page works by hand, and says so.
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { Mic } from 'lucide-react';
import { mediaUrl, errorMessage, ApiError } from '../../api/client.ts';
import { useMemory, useMemoryList } from '../../api/queries.ts';
import { AudioPlayer } from '../../components/audio/AudioPlayer.tsx';
import { ButtonLink } from '../../components/ui/Button.tsx';
import { CardSkeletonGrid, EmptyState, Notice, PageHeader, Skeleton } from '../../components/ui/Feedback.tsx';
import { SelectField } from '../../components/ui/Field.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { JobsPanel } from '../../components/memory/JobsPanel.tsx';
import { MediaStatusNote, VideoView } from '../../components/memory/MediaViews.tsx';
import { MemoryCard } from '../../components/memory/MemoryCard.tsx';
import { dateLabel } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { StoryPanel } from './StoryPanel.tsx';
import { TranscriptPanel } from './TranscriptPanel.tsx';

function StudioIndex() {
  useDocumentTitle('Voice to Story');
  const list = useMemoryList({ kind: ['voice', 'video'], sort: 'added_desc' });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <div>
      <PageHeader
        eyebrow="Voice to Story"
        title="Turn a recording into a story"
        description="Echoes keeps the original recording, makes or takes a transcript, and helps you shape a readable story that still sounds like you. You approve every word."
        actions={
          <ButtonLink href="/add?mode=record" icon={<Mic aria-hidden="true" className="size-5" />}>
            Record a new memory
          </ButtonLink>
        }
      />
      {list.isError && <Notice tone="danger">{errorMessage(list.error)}</Notice>}
      {list.isPending ? (
        <CardSkeletonGrid count={3} />
      ) : items.length === 0 ? (
        <EmptyState title="No recordings yet" action={<ButtonLink href="/add?mode=record">Record a memory</ButtonLink>}>
          Tell a story out loud, or upload an old cassette, voicemail or home video, and it will appear here.
        </EmptyState>
      ) : (
        <>
          <h2 className="mb-4 font-display text-xl text-ink-900">Choose a recording</h2>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((m) => (
              <MemoryCard key={m.id} memory={m} href={`/studio/${m.id}`} />
            ))}
          </div>
          {list.hasNextPage && (
            <div className="mt-8 flex justify-center">
              <ButtonLink href="/vault?kind=voice,video" variant="secondary">
                See all recordings in the vault
              </ButtonLink>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Studio({ id }: { id: string }) {
  const query = useMemory(id);
  const memory = query.data;
  useDocumentTitle(memory ? `Voice to Story: ${memory.title}` : 'Voice to Story');
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useAnnouncer();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [assetId, setAssetId] = useState<string | null>(null);
  const savedShown = useRef(false);

  useEffect(() => {
    const state = location.state as { saved?: boolean } | null;
    if (state?.saved && !savedShown.current) {
      savedShown.current = true;
      toast('Your recording is saved. The original is kept exactly as it was recorded.');
      void navigate({ pathname: location.pathname }, { replace: true, state: null });
    }
  }, [location, navigate, toast]);

  if (query.isPending) {
    return (
      <div role="status" aria-label="Loading the studio" className="space-y-6">
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-40" />
        <Skeleton className="h-72" />
      </div>
    );
  }
  if (query.isError || !memory) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <EmptyState title={notFound ? 'We couldn’t find that recording' : 'The studio didn’t load'} action={<ButtonLink href="/studio">Choose another recording</ButtonLink>}>
        {notFound ? 'It may have been moved to the trash.' : errorMessage(query.error)}
      </EmptyState>
    );
  }

  const recordings = memory.media.filter((a) => a.mediaType === 'audio' || a.mediaType === 'video');
  const asset = recordings.find((a) => a.id === assetId) ?? recordings[0] ?? null;

  return (
    <div className="space-y-10">
      <header>
        <nav aria-label="Breadcrumb" className="mb-3 text-sm text-ink-700">
          <Link to="/studio" className="text-amber-700 underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-amber-700">
            Voice to Story
          </Link>
          <span aria-hidden="true"> / </span>
          <span aria-current="page">{memory.title}</span>
        </nav>
        <p className="font-mono text-xs uppercase tracking-[0.14em] text-amber-700">Voice to Story · {dateLabel(memory.date)}</p>
        <h1 className="mt-2 font-display text-2xl text-ink-900 md:text-3xl">{memory.title}</h1>
        <ol aria-label="Steps" className="mt-4 flex flex-wrap gap-2 text-sm">
          <li className="rounded-full bg-parchment-200 px-3 py-1 text-ink-900">1. Listen and check the transcript</li>
          <li className="rounded-full bg-parchment-200 px-3 py-1 text-ink-900">2. Draft or write the story</li>
          <li className="rounded-full bg-parchment-200 px-3 py-1 text-ink-900">3. Review and approve</li>
        </ol>
        <p className="mt-3">
          <Link to={`/memories/${memory.id}`} className="text-base text-amber-700 underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-amber-700">
            Open the whole memory
          </Link>
        </p>
      </header>

      <JobsPanel memoryId={memory.id} jobs={memory.jobs.filter((j) => j.kind !== 'transcribe' && j.kind !== 'draft_story')} media={[]} />

      {!asset ? (
        <EmptyState title="This memory has no recording yet" action={<ButtonLink href={`/memories/${memory.id}`}>Add a recording on the memory page</ButtonLink>}>
          Voice to Story works with voice recordings and videos. You can still write a story on the memory page.
        </EmptyState>
      ) : (
        <section aria-labelledby="recording-heading" className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 id="recording-heading" className="font-display text-xl text-ink-900">
              The original recording
            </h2>
            {recordings.length > 1 && (
              <SelectField label="Recording" value={asset.id} onChange={setAssetId} options={recordings.map((r) => ({ id: r.id, label: r.originalFilename }))} className="w-full max-w-xs" />
            )}
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <div className="space-y-3">
              {asset.status !== 'ready' ? (
                <MediaStatusNote asset={asset} />
              ) : asset.mediaType === 'audio' ? (
                <AudioPlayer key={asset.id} src={mediaUrl(asset.id)} title={memory.title} durationMs={asset.durationMs} peaks={asset.waveform} audioRef={audioRef} />
              ) : (
                <VideoView key={asset.id} src={mediaUrl(asset.id)} poster={asset.hasPoster ? mediaUrl(asset.id, 'poster') : undefined} title={memory.title} segments={memory.transcripts.find((t) => t.mediaAssetId === asset.id)?.segments ?? null} videoRef={videoRef} />
              )}
              <p className="text-sm text-ink-700">The original is never changed or deleted by transcription or story drafting.</p>
            </div>
            <TranscriptPanel key={asset.id} memory={memory} asset={asset} mediaRef={asset.mediaType === 'audio' ? audioRef : videoRef} />
          </div>
        </section>
      )}

      <StoryPanel memory={memory} />
    </div>
  );
}

export default function StudioPage() {
  const { id } = useParams();
  return id ? <Studio key={id} id={id} /> : <StudioIndex />;
}
