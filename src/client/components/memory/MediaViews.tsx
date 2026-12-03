// Viewers for a memory's files (Req 10.2, 47.7): photos with the person's alt text, video with
// captions built from timestamped transcripts, PDFs in the browser's own viewer. The caller supplies
// the URLs, so the same viewers serve the owner and share recipients.
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { CircleAlert, ExternalLink, FileText, LoaderCircle } from 'lucide-react';
import type { MediaAssetDto, TranscriptSegmentDto } from '#shared/api-types.ts';
import { formatBytes } from '../../lib/format.ts';
import { buttonClass } from '../ui/Button.tsx';
import { cn } from '../ui/cn.ts';

const pad = (n: number, w = 2) => String(n).padStart(w, '0');
function vttTime(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  return `${pad(Math.floor(total / 3_600_000))}:${pad(Math.floor((total % 3_600_000) / 60_000))}:${pad(Math.floor((total % 60_000) / 1000))}.${pad(total % 1000, 3)}`;
}

/** WebVTT captions from transcript segments. */
export function segmentsToVtt(segments: readonly TranscriptSegmentDto[]): string {
  const cues = segments.map((s, i) => `${i + 1}\n${vttTime(s.startMs)} --> ${vttTime(Math.max(s.endMs, s.startMs + 500))}\n${s.text.replace(/-->/g, '→').trim()}\n`);
  return `WEBVTT\n\n${cues.join('\n')}`;
}

/** Processing state of one file, with the server's reason when it failed (Req 7.6, 13.3). */
export function MediaStatusNote({ asset, onRetry, retrying = false }: { asset: Pick<MediaAssetDto, 'status' | 'errorMessage' | 'originalFilename'>; onRetry?: () => void; retrying?: boolean }) {
  if (asset.status === 'ready') return null;
  if (asset.status === 'failed') {
    return (
      <div role="status" className="flex flex-col gap-3 rounded-card border border-danger-700/50 bg-[#f8e8e5] p-4 sm:flex-row sm:items-center">
        <CircleAlert aria-hidden="true" className="size-5 shrink-0 text-danger-700" />
        <p className="flex-1 text-base text-ink-900">
          <span className="font-semibold">“{asset.originalFilename}” couldn’t be processed.</span> {asset.errorMessage ?? 'Echoes couldn’t read this file.'}
        </p>
        {onRetry && (
          <button type="button" onClick={onRetry} disabled={retrying} className={buttonClass('secondary', 'sm')}>
            {retrying ? 'Trying again…' : 'Try again'}
          </button>
        )}
      </div>
    );
  }
  return (
    <div role="status" className="flex items-center gap-3 rounded-card border border-parchment-300 bg-parchment-100 p-4 text-base text-ink-700">
      <LoaderCircle aria-hidden="true" className="size-5 shrink-0 animate-spin text-amber-700" />
      {asset.status === 'pending' ? `“${asset.originalFilename}” hasn’t finished uploading.` : `Preparing “${asset.originalFilename}”…`}
    </div>
  );
}

export function PhotoView({ src, alt, caption, className }: { src: string; alt: string; caption?: string; className?: string }) {
  return (
    <figure className={cn('photo-mount bg-ivory-50 p-3 shadow-soft', className)}>
      <img src={src} alt={alt} loading="lazy" decoding="async" className="mx-auto max-h-[70vh] w-auto max-w-full rounded-photo object-contain" />
      {caption && <figcaption className="mt-3 text-center font-display text-base italic text-ink-700">{caption}</figcaption>}
    </figure>
  );
}

const SPEEDS = [0.75, 1, 1.25, 1.5];

/** Video with native controls, a speed choice and captions when the transcript has timestamps. */
export function VideoView({ src, poster, title, segments, videoRef }: { src: string; poster?: string | undefined; title: string; segments?: readonly TranscriptSegmentDto[] | null | undefined; videoRef?: RefObject<HTMLVideoElement | null> }) {
  const own = useRef<HTMLVideoElement | null>(null);
  const ref = videoRef ?? own;
  const [speed, setSpeed] = useState(1);
  useEffect(() => {
    if (ref.current) ref.current.playbackRate = speed;
  }, [speed, ref]);
  const vtt = useMemo(() => (segments && segments.length > 0 ? segmentsToVtt(segments) : null), [segments]);
  const [trackUrl, setTrackUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!vtt) return;
    const url = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
    // The URL only exists after the blob is created, so it is stored from this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTrackUrl(url);
    return () => {
      URL.revokeObjectURL(url);
      setTrackUrl(null);
    };
  }, [vtt]);
  return (
    <div className="overflow-hidden rounded-card bg-midnight-950">
      {/* The caption track is added below once the transcript has timestamps (Req 47.7). */}
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <video
        ref={ref}
        src={src}
        poster={poster}
        controls
        preload="metadata"
        className="max-h-[70vh] w-full bg-midnight-950"
        aria-label={`Video: ${title}`}
      >
        {trackUrl && <track kind="captions" src={trackUrl} srcLang="und" label="Captions from the transcript" default />}
      </video>
      <div className="theme-dark flex flex-wrap items-center justify-between gap-3 px-4 py-2 text-sm text-mist-300">
        <span>{trackUrl ? 'Captions come from the transcript.' : 'No timestamped transcript yet, so no captions.'}</span>
        <label className="flex items-center gap-2">
          Speed
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="min-h-11 rounded-input border border-mist-300 bg-midnight-800 px-2 font-mono text-xs text-ivory-100 outline-none focus-visible:outline-2">
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
}

/** PDFs open in the browser's own viewer, in a new tab (Req 10.2). */
export function DocumentView({ href, downloadHref, name, sizeBytes, caption }: { href: string; downloadHref?: string; name: string; sizeBytes?: number; caption?: string }) {
  return (
    <div className="flex flex-col gap-4 rounded-card border border-parchment-300 bg-ivory-50 p-5 sm:flex-row sm:items-center">
      <FileText aria-hidden="true" className="size-10 shrink-0 text-amber-700" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-ink-900">{name}</p>
        <p className="text-sm text-ink-700">
          PDF document{sizeBytes ? ` · ${formatBytes(sizeBytes)}` : ''}
        </p>
        {caption && <p className="mt-1 font-display italic text-ink-700">{caption}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <a href={href} target="_blank" rel="noopener noreferrer" className={buttonClass('secondary', 'sm', 'no-underline')}>
          <ExternalLink aria-hidden="true" className="size-4" /> Open the PDF<span className="sr-only"> (opens in a new tab)</span>
        </a>
        {downloadHref && (
          <a href={downloadHref} className={buttonClass('quiet', 'sm')}>
            Download
          </a>
        )}
      </div>
    </div>
  );
}
