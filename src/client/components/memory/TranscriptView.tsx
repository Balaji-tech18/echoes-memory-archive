// A transcript shown beside its recording (Req 10.5, 15.1, 15.4): labeled with its provenance, and
// with timestamped segments that move the player when selected.
import { useEffect, useState, type RefObject } from 'react';
import type { TranscriptDto } from '#shared/api-types.ts';
import { formatDuration, formatTimestamp } from '../../lib/format.ts';
import { cn } from '../ui/cn.ts';
import { ProvenanceBadge } from './Provenance.tsx';
import { findMatch, MatchText } from './TextMarks.tsx';

/** The playback position of a media element, in milliseconds. */
export function useMediaTime(ref: RefObject<HTMLMediaElement | null> | undefined): number {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    const el = ref?.current;
    if (!el) return;
    const on = () => setMs(el.currentTime * 1000);
    el.addEventListener('timeupdate', on);
    el.addEventListener('seeked', on);
    return () => {
      el.removeEventListener('timeupdate', on);
      el.removeEventListener('seeked', on);
    };
  }, [ref]);
  return ms;
}

/** Moves a player to a moment and plays from there (Req 15.4). */
function seekAndPlay(el: HTMLMediaElement | null | undefined, ms: number): void {
  if (!el) return;
  el.currentTime = ms / 1000;
  void el.play().catch(() => undefined);
}

export function transcriptMeta(t: TranscriptDto): string {
  const parts = [`Version ${t.version}`, formatTimestamp(t.createdAt)];
  if (t.source === 'provider' && t.provider) parts.push(`made by ${t.provider}${t.model ? ` (${t.model})` : ''}`);
  if (t.language) parts.push(`language: ${t.language}`);
  return parts.join(' · ');
}

export function TranscriptView({
  transcript,
  mediaRef,
  match,
  className,
  heading = 'Transcript',
}: {
  transcript: TranscriptDto;
  mediaRef?: RefObject<HTMLMediaElement | null>;
  match?: string | null;
  className?: string;
  heading?: string;
}) {
  const time = useMediaTime(mediaRef);
  const segments = transcript.segments ?? [];
  const matchedSegment = match ? segments.findIndex((s) => findMatch(s.text, match) !== null) : -1;
  const seek = (ms: number) => seekAndPlay(mediaRef?.current, ms);

  return (
    <section aria-label={heading} className={cn('rounded-card border border-parchment-300 bg-ivory-50 p-5', className)}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="font-display text-lg text-ink-900">{heading}</h3>
        <ProvenanceBadge provenance={transcript.provenance} long />
      </div>
      <p className="mb-4 text-sm text-ink-700">{transcriptMeta(transcript)}</p>
      {segments.length > 0 && mediaRef ? (
        <ol aria-label="Transcript segments. Choose one to play the recording from there." className="max-h-[28rem] space-y-1 overflow-y-auto pr-1">
          {segments.map((s, i) => {
            const active = time >= s.startMs && time < s.endMs;
            return (
              <li key={`${s.startMs}-${i}`}>
                <button
                  type="button"
                  onClick={() => seek(s.startMs)}
                  aria-current={active ? 'true' : undefined}
                  className={cn(
                    'flex w-full gap-3 rounded-input px-2 py-1.5 text-left text-base leading-relaxed outline-none transition-colors hover:bg-parchment-100 focus-visible:outline-2 focus-visible:outline-amber-700',
                    active && 'bg-parchment-200',
                  )}
                >
                  {/* amber-700 reaches only 4.47:1 on the parchment-200 of the row being played. */}
                  <span className={cn('mt-1 shrink-0 font-mono text-xs', active ? 'text-ink-700' : 'text-amber-700')}>{formatDuration(s.startMs)}</span>
                  <span className="text-ink-900">{i === matchedSegment ? <MatchText text={s.text} match={match} /> : s.text}</span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="whitespace-pre-wrap text-base leading-relaxed text-ink-900">
          <MatchText text={transcript.text} match={match} />
        </p>
      )}
    </section>
  );
}
