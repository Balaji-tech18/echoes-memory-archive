// Audio player with accessible controls (Req 10.2): play/pause, a seek slider, playback speed from
// 0.75× to 1.5×, and the stored waveform. Cassette reels turn only while playing (and never when
// motion is reduced, via CSS).
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { Label, Slider, SliderOutput, SliderThumb, SliderTrack } from 'react-aria-components';
import { formatDuration } from '../../lib/format.ts';
import { Button } from '../ui/Button.tsx';
import { cn } from '../ui/cn.ts';
import { Reels } from '../memory/MemoryCard.tsx';
import { Waveform } from './Waveform.tsx';

const SPEEDS = [0.75, 1, 1.25, 1.5];

export function AudioPlayer({
  src,
  title,
  durationMs,
  peaks,
  audioRef,
  dark = true,
  label,
}: {
  src: string;
  title: string;
  durationMs: number | null;
  peaks: readonly number[] | null;
  audioRef?: RefObject<HTMLAudioElement | null>;
  dark?: boolean;
  label?: string;
}) {
  const ownRef = useRef<HTMLAudioElement | null>(null);
  const ref = audioRef ?? ownRef;
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState((durationMs ?? 0) / 1000);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    const onTime = () => setTime(a.currentTime);
    const onMeta = () => {
      if (Number.isFinite(a.duration) && a.duration > 0) setDuration(a.duration);
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    a.addEventListener('timeupdate', onTime);
    a.addEventListener('loadedmetadata', onMeta);
    a.addEventListener('durationchange', onMeta);
    a.addEventListener('play', onPlay);
    a.addEventListener('pause', onPause);
    a.addEventListener('ended', onPause);
    return () => {
      a.removeEventListener('timeupdate', onTime);
      a.removeEventListener('loadedmetadata', onMeta);
      a.removeEventListener('durationchange', onMeta);
      a.removeEventListener('play', onPlay);
      a.removeEventListener('pause', onPause);
      a.removeEventListener('ended', onPause);
    };
  }, [ref, src]);

  useEffect(() => {
    if (ref.current) ref.current.playbackRate = speed;
  }, [speed, ref]);

  const toggle = () => {
    const a = ref.current;
    if (!a) return;
    if (a.paused) void a.play();
    else a.pause();
  };
  const total = duration || (durationMs ?? 0) / 1000;

  return (
    <section aria-label={label ?? `Recording: ${title}`} className={cn('rounded-card p-4 sm:p-5', dark ? 'theme-dark bg-midnight-900 text-ivory-100' : 'bg-parchment-100 text-ink-900')}>
      {/* The element itself stays in the page so the browser can stream with Range requests. Audio
          has no caption track: its transcript is shown beside the player instead (Req 10.5, 47.7). */}
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <audio ref={ref} src={src} preload="metadata" className="hidden" />
      <div className="flex items-center gap-4">
        <Button variant={dark ? 'dark' : 'primary'} onPress={toggle} aria-label={playing ? 'Pause' : 'Play'} className="size-14 rounded-full px-0">
          {playing ? <Pause aria-hidden="true" className="size-6" /> : <Play aria-hidden="true" className="size-6 translate-x-0.5" />}
        </Button>
        <div className="min-w-0 flex-1">
          <Waveform peaks={peaks} progress={total ? time / total : 0} className={cn('h-12 w-full', dark ? 'text-mist-300' : 'text-ink-500')} activeClassName={dark ? 'text-gold-300' : 'text-amber-700'} />
          <Slider
            minValue={0}
            maxValue={Math.max(1, Math.round(total))}
            value={Math.round(time)}
            onChange={(v) => {
              if (ref.current) ref.current.currentTime = v;
            }}
            className="mt-1"
            formatOptions={{ style: 'unit', unit: 'second' }}
          >
            <div className="sr-only">
              <Label>Position in the recording</Label>
              <SliderOutput />
            </div>
            <SliderTrack className="relative h-6 w-full">
              {({ state }) => (
                <>
                  <div className={cn('absolute top-1/2 h-1 w-full -translate-y-1/2 rounded-full', dark ? 'bg-midnight-800' : 'bg-parchment-300')} />
                  <div className={cn('absolute top-1/2 h-1 -translate-y-1/2 rounded-full', dark ? 'bg-gold-300' : 'bg-amber-700')} style={{ width: `${state.getThumbPercent(0) * 100}%` }} />
                  <SliderThumb className={cn('top-1/2 size-5 rounded-full border-2 outline-none data-focus-visible:outline-2 data-focus-visible:outline-offset-2', dark ? 'border-midnight-950 bg-gold-300 data-focus-visible:outline-gold-300' : 'border-ivory-50 bg-amber-700 data-focus-visible:outline-amber-700')} />
                </>
              )}
            </SliderTrack>
          </Slider>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
            <span>
              {formatDuration(time * 1000)} / {formatDuration(total * 1000)}
            </span>
            <span className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (ref.current) ref.current.currentTime = Math.max(0, ref.current.currentTime - 10);
                }}
                className="flex min-h-11 items-center gap-1 rounded-input px-2 outline-none focus-visible:outline-2 focus-visible:outline-current"
              >
                <RotateCcw aria-hidden="true" className="size-4" /> 10 s back
              </button>
              <label className="flex items-center gap-1">
                <span>Speed</span>
                <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className={cn('min-h-11 rounded-input border px-2 font-mono text-xs outline-none focus-visible:outline-2', dark ? 'border-mist-300 bg-midnight-800 text-ivory-100' : 'border-ink-500 bg-ivory-50 text-ink-900')}>
                  {SPEEDS.map((s) => (
                    <option key={s} value={s}>
                      {s}×
                    </option>
                  ))}
                </select>
              </label>
            </span>
          </div>
        </div>
        <Reels spinning={playing} className={cn('hidden h-10 w-28 shrink-0 sm:block', dark ? 'text-mist-300' : 'text-ink-500')} />
      </div>
    </section>
  );
}
