// The Recorder (Req 8, design.md §19): consent → microphone permission → recording ⇄ paused →
// review → save. Live waveform from an AnalyserNode, a warning at 29 minutes and a stop at 30,
// keyboard operable, with state changes announced to screen readers.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Circle, Mic, Pause, Square, Trash2 } from 'lucide-react';
import { LIMITS } from '#shared/limits.ts';
import { RECORDING_CONSENT_TEXT } from '#shared/vocab.ts';
import { formatDuration } from '../../lib/format.ts';
import { Button } from '../ui/Button.tsx';
import { ConfirmDialog } from '../ui/Dialog.tsx';
import { Checkbox } from '../ui/Field.tsx';
import { Notice } from '../ui/Feedback.tsx';
import { useAnnouncer } from '../ui/LiveRegion.tsx';
import { computePeaks } from './Waveform.tsx';

export type RecorderState = 'idle' | 'requesting' | 'recording' | 'paused' | 'review' | 'error';
export type RecorderError = 'denied' | 'no-device' | 'unsupported' | 'failed';

export interface Recording {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  peaks: number[] | null;
}

/** The first format the browser can record, in the order design.md §19 prefers. */
export function pickMimeType(isSupported: (type: string) => boolean): string | null {
  for (const type of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg']) if (isSupported(type)) return type;
  return null;
}

const ERROR_TEXT: Record<RecorderError, { title: string; body: string }> = {
  denied: {
    title: 'Echoes isn’t allowed to use the microphone',
    body: 'Open your browser’s site settings (the padlock or settings icon next to the address) and allow the microphone for this site, then try again. You can also upload a recording you already have, or type the memory instead.',
  },
  'no-device': {
    title: 'No microphone was found',
    body: 'Connect a microphone or headset and try again. You can also upload a recording you already have, or type the memory instead.',
  },
  unsupported: {
    title: 'This browser can’t record audio',
    body: 'Try a recent version of Chrome, Edge, Firefox or Safari. You can still upload a recording or type the memory.',
  },
  failed: { title: 'The recording stopped unexpectedly', body: 'Please try again. If it keeps happening, upload a recording instead.' },
};

/** Draws the live input level as a waveform every frame, until the frame in `frame` is cancelled. */
function startWaveform(analyser: AnalyserNode, canvas: HTMLCanvasElement, frame: { current: number }): void {
  const g = canvas.getContext('2d');
  if (!g) return;
  const data = new Uint8Array(analyser.frequencyBinCount);
  const loop = () => {
    analyser.getByteTimeDomainData(data);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.lineWidth = 3;
    g.strokeStyle = '#E8C77A';
    g.beginPath();
    const step = canvas.width / data.length;
    data.forEach((v, i) => {
      const y = (v / 255) * canvas.height;
      if (i === 0) g.moveTo(0, y);
      else g.lineTo(i * step, y);
    });
    g.stroke();
    frame.current = requestAnimationFrame(loop);
  };
  loop();
}

export function Recorder({ onSave, saving = false, onAlternative }: { onSave: (r: Recording) => void; saving?: boolean; onAlternative?: (kind: 'upload' | 'write') => void }) {
  const { announce } = useAnnouncer();
  const [state, setState] = useState<RecorderState>('idle');
  const [error, setError] = useState<RecorderError | null>(null);
  const [consented, setConsented] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [warned, setWarned] = useState(false);
  const media = useRef<{ recorder: MediaRecorder; stream: MediaStream; ctx: AudioContext; analyser: AnalyserNode; chunks: Blob[]; mime: string } | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const clock = useRef<{ startedAt: number; accumulated: number }>({ startedAt: 0, accumulated: 0 });
  const frame = useRef<number>(0);

  const elapsedMs = useCallback(() => clock.current.accumulated + (state === 'recording' ? performance.now() - clock.current.startedAt : 0), [state]);

  const cleanup = useCallback(() => {
    cancelAnimationFrame(frame.current);
    const m = media.current;
    if (m) {
      for (const t of m.stream.getTracks()) t.stop();
      void m.ctx.close().catch(() => undefined);
    }
    media.current = null;
  }, []);

  useEffect(() => () => cleanup(), [cleanup]);
  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const stop = useCallback(() => {
    const m = media.current;
    if (!m || m.recorder.state === 'inactive') return;
    clock.current.accumulated = elapsedMs();
    m.recorder.stop();
  }, [elapsedMs]);

  // Elapsed time, the 29-minute warning and the 30-minute limit (Req 8.4).
  useEffect(() => {
    if (state !== 'recording') return;
    const id = setInterval(() => {
      const ms = elapsedMs();
      setElapsed(ms);
      if (!warned && ms >= LIMITS.recordingWarnSeconds * 1000) {
        setWarned(true);
        announce('One minute left. Recordings stop at 30 minutes.');
      }
      if (ms >= LIMITS.recordingMaxSeconds * 1000) {
        announce('The recording reached 30 minutes and stopped. You can save it and record another part.');
        stop();
      }
    }, 250);
    return () => clearInterval(id);
  }, [state, elapsedMs, warned, announce, stop]);

  const start = async () => {
    setError(null);
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('unsupported');
      setState('error');
      return;
    }
    const mime = pickMimeType((t) => MediaRecorder.isTypeSupported(t));
    if (!mime) {
      setError('unsupported');
      setState('error');
      return;
    }
    setState('requesting');
    announce('Asking for permission to use the microphone.');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      const name = (e as DOMException).name;
      setError(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'no-device' : 'failed');
      setState('error');
      announce('The microphone could not be used.');
      return;
    }
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = async () => {
      const blob = new Blob(chunks, { type: mime.split(';')[0] ?? 'audio/webm' });
      const durationMs = Math.round(clock.current.accumulated);
      cleanup();
      setPreviewUrl(URL.createObjectURL(blob));
      setRecording({ blob, mimeType: blob.type, durationMs, peaks: await computePeaks(blob) });
      setElapsed(durationMs);
      setState('review');
      announce(`Recording stopped at ${formatDuration(durationMs)}. Listen back, then save it or record again.`);
    };
    media.current = { recorder, stream, ctx, analyser, chunks, mime };
    clock.current = { startedAt: performance.now(), accumulated: 0 };
    recorder.start(1000);
    setWarned(false);
    setState('recording');
    announce('Recording. Press Pause or Stop when you are ready.');
    // The canvas appears with the recording state, so the waveform starts on the next frame.
    frame.current = requestAnimationFrame(() => {
      if (canvas.current) startWaveform(analyser, canvas.current, frame);
    });
  };

  const pause = () => {
    const m = media.current;
    if (!m) return;
    m.recorder.pause();
    clock.current.accumulated += performance.now() - clock.current.startedAt;
    setState('paused');
    announce('Recording paused.');
  };
  const resume = () => {
    const m = media.current;
    if (!m) return;
    m.recorder.resume();
    clock.current.startedAt = performance.now();
    setState('recording');
    announce('Recording again.');
  };
  const discard = () => {
    cleanup();
    setRecording(null);
    setPreviewUrl(null);
    setElapsed(0);
    setState('idle');
    setConfirmDiscard(false);
    announce('The recording was discarded.');
  };

  return (
    <div className="theme-dark rounded-card bg-midnight-950 p-5 text-ivory-100 sm:p-8">
      {state === 'idle' && (
        <div className="space-y-5">
          <p className="max-w-prose text-lg text-mist-300">Speak the way you would to someone you love. You can pause whenever you like; recordings can be up to 30 minutes long.</p>
          <div className="rounded-card bg-midnight-800 p-4">
            <Checkbox isSelected={consented} onChange={setConsented} className="text-ivory-100">
              {RECORDING_CONSENT_TEXT}
            </Checkbox>
          </div>
          <Button variant="dark" size="lg" onPress={() => void start()} isDisabled={!consented} icon={<Mic aria-hidden="true" className="size-6" />}>
            Start recording
          </Button>
          {!consented && <p className="text-sm text-mist-300">Please confirm first: Echoes only records with everyone’s agreement.</p>}
        </div>
      )}

      {state === 'requesting' && <p className="text-lg text-mist-300">Waiting for the microphone. Your browser may ask you to allow it.</p>}

      {(state === 'recording' || state === 'paused') && (
        <div className="space-y-5">
          <div className="flex items-center gap-3" aria-live="off">
            <span className={state === 'recording' ? 'rec-dot size-3 rounded-full bg-[#e5484d]' : 'size-3 rounded-full bg-mist-300'} aria-hidden="true" />
            <span className="font-mono text-2xl tabular-nums" role="timer" aria-label={`Recorded ${formatDuration(elapsed)}`}>
              {formatDuration(elapsed)}
            </span>
            <span className="text-sm text-mist-300">{state === 'recording' ? 'Recording…' : 'Paused'}</span>
          </div>
          <canvas ref={canvas} width={800} height={120} aria-hidden="true" className="h-24 w-full rounded-input bg-midnight-900" />
          {warned && <Notice tone="warning" title="One minute left">Recordings stop at 30 minutes. You can save this one and record the next part afterwards.</Notice>}
          <div className="flex flex-wrap gap-3">
            {state === 'recording' ? (
              <Button variant="onDark" size="lg" onPress={pause} icon={<Pause aria-hidden="true" className="size-5" />}>
                Pause
              </Button>
            ) : (
              <Button variant="onDark" size="lg" onPress={resume} icon={<Circle aria-hidden="true" className="size-5" />}>
                Resume
              </Button>
            )}
            <Button variant="dark" size="lg" onPress={stop} icon={<Square aria-hidden="true" className="size-5" />}>
              Stop
            </Button>
          </div>
        </div>
      )}

      {state === 'review' && recording && previewUrl && (
        <div className="space-y-5">
          <p className="text-lg">
            Your recording is <span className="font-mono">{formatDuration(recording.durationMs)}</span> long. Listen back before saving if you like.
          </p>
          <audio controls src={previewUrl} className="w-full">
            <track kind="captions" />
          </audio>
          <div className="flex flex-wrap gap-3">
            <Button variant="dark" size="lg" onPress={() => onSave(recording)} isDisabled={saving} icon={<Check aria-hidden="true" className="size-5" />}>
              {saving ? 'Saving…' : 'Save this recording'}
            </Button>
            <Button variant="onDark" onPress={() => setConfirmDiscard(true)} isDisabled={saving} icon={<Trash2 aria-hidden="true" className="size-5" />}>
              Discard and start again
            </Button>
          </div>
          <p className="text-sm text-mist-300">The recording stays in this browser until Echoes confirms it is stored.</p>
        </div>
      )}

      {state === 'error' && error && (
        <div className="space-y-4">
          <Notice tone="warning" title={ERROR_TEXT[error].title}>
            {ERROR_TEXT[error].body}
          </Notice>
          <div className="flex flex-wrap gap-3">
            <Button variant="dark" onPress={() => setState('idle')}>
              Try again
            </Button>
            {onAlternative && (
              <>
                <Button variant="onDark" onPress={() => onAlternative('upload')}>
                  Upload a recording
                </Button>
                <Button variant="onDark" onPress={() => onAlternative('write')}>
                  Type it instead
                </Button>
              </>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog isOpen={confirmDiscard} onOpenChange={setConfirmDiscard} title="Discard this recording?" confirmLabel="Discard recording" destructive onConfirm={discard}>
        <p>This recording hasn’t been saved. If you discard it, it can’t be recovered.</p>
      </ConfirmDialog>
    </div>
  );
}
