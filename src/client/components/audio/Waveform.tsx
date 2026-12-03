import { cn } from '../ui/cn.ts';

/** Stored peaks as bars; played bars take the active color. Decorative: the slider carries the state. */
export function Waveform({ peaks, progress = 0, className, activeClassName }: { peaks: readonly number[] | null; progress?: number; className?: string; activeClassName?: string }) {
  const values = peaks && peaks.length > 0 ? downsample(peaks, 96) : Array.from({ length: 96 }, (_, i) => 0.12 + 0.05 * Math.sin(i / 3));
  const played = Math.round(values.length * Math.min(1, Math.max(0, progress)));
  return (
    <svg viewBox={`0 0 ${values.length * 4} 40`} preserveAspectRatio="none" aria-hidden="true" className={cn(className)}>
      {values.map((v, i) => {
        const h = Math.max(2, v * 38);
        return <rect key={i} x={i * 4} y={20 - h / 2} width="2.4" height={h} rx="1.2" className={i < played ? activeClassName : undefined} fill="currentColor" />;
      })}
    </svg>
  );
}

export function downsample(values: readonly number[], count: number): number[] {
  if (values.length <= count) return [...values];
  const out: number[] = [];
  const step = values.length / count;
  for (let i = 0; i < count; i++) {
    const slice = values.slice(Math.floor(i * step), Math.floor((i + 1) * step));
    out.push(slice.length ? Math.max(...slice) : 0);
  }
  return out;
}

/** 256 peaks (0..1) from recorded audio, sent with the recording (design.md §19). */
export async function computePeaks(blob: Blob, count = 256): Promise<number[] | null> {
  try {
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = new AudioCtx();
    const buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
    void ctx.close();
    const data = buffer.getChannelData(0);
    const size = Math.max(1, Math.floor(data.length / count));
    const peaks: number[] = [];
    for (let i = 0; i < count; i++) {
      let max = 0;
      for (let j = i * size; j < Math.min(data.length, (i + 1) * size); j++) max = Math.max(max, Math.abs(data[j] ?? 0));
      peaks.push(max);
    }
    const top = Math.max(...peaks, 0.001);
    return peaks.map((p) => Math.round((p / top) * 1000) / 1000);
  } catch {
    return null;
  }
}
