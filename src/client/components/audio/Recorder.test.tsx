// The Recorder state machine (Req 8): consent first, then permission, recording, review and save,
// with a plain-language message and alternatives for every way the microphone can fail.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RECORDING_CONSENT_TEXT } from '#shared/vocab.ts';
import { pickMimeType, Recorder } from './Recorder.tsx';

class FakeMediaRecorder {
  static isTypeSupported = (t: string) => t === 'audio/webm;codecs=opus' || t === 'audio/webm';
  state: 'inactive' | 'recording' | 'paused' = 'inactive';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  readonly stream: unknown;
  readonly options: { mimeType: string };
  constructor(stream: unknown, options: { mimeType: string }) {
    this.stream = stream;
    this.options = options;
  }
  start() {
    this.state = 'recording';
  }
  pause() {
    this.state = 'paused';
  }
  resume() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['fake audio'], { type: 'audio/webm' }) });
    this.onstop?.();
  }
}

class FakeAudioContext {
  createAnalyser() {
    return { fftSize: 0, frequencyBinCount: 8, getByteTimeDomainData: () => undefined };
  }
  createMediaStreamSource() {
    return { connect: () => undefined };
  }
  decodeAudioData() {
    return Promise.reject(new Error('not real audio'));
  }
  close() {
    return Promise.resolve();
  }
}

const stream = { getTracks: () => [{ stop: vi.fn() }] };
let getUserMedia: ReturnType<typeof vi.fn>;

beforeEach(() => {
  getUserMedia = vi.fn(async () => stream);
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
  URL.createObjectURL = vi.fn(() => 'blob:recording');
  URL.revokeObjectURL = vi.fn();
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as unknown as HTMLCanvasElement['getContext'];
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function startRecording() {
  const user = userEvent.setup();
  const onSave = vi.fn();
  const onAlternative = vi.fn();
  render(<Recorder onSave={onSave} onAlternative={onAlternative} />);
  const start = screen.getByRole('button', { name: 'Start recording' });
  // Nothing is recorded before the person confirms everyone agreed (Req 8.1).
  expect(start).toHaveProperty('disabled', true);
  await user.click(screen.getByText(RECORDING_CONSENT_TEXT));
  await user.click(start);
  return { user, onSave, onAlternative };
}

describe('Recorder (Req 8)', () => {
  it('picks the first recording format the browser supports', () => {
    expect(pickMimeType((t) => t === 'audio/mp4')).toBe('audio/mp4');
    expect(pickMimeType(() => false)).toBeNull();
  });

  it('records, pauses, resumes, stops and hands the recording over for saving', async () => {
    const { user, onSave } = await startRecording();
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(await screen.findByRole('timer')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByText('Paused')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    const save = await screen.findByRole('button', { name: 'Save this recording' });
    await user.click(save);
    expect(onSave).toHaveBeenCalledOnce();
    const recording = onSave.mock.calls[0]?.[0] as { blob: Blob; mimeType: string; durationMs: number; peaks: number[] | null };
    expect(recording.mimeType).toBe('audio/webm');
    expect(recording.blob.size).toBeGreaterThan(0);
    expect(recording.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('asks before discarding a recording that was not saved', async () => {
    const { user, onSave } = await startRecording();
    await user.click(await screen.findByRole('button', { name: 'Stop' }));
    await user.click(await screen.findByRole('button', { name: 'Discard and start again' }));
    expect(screen.getByRole('alertdialog', { name: 'Discard this recording?' })).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Discard recording' }));
    expect(await screen.findByRole('button', { name: 'Start recording' })).toBeDefined();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('explains a refused microphone and offers the alternatives (Req 8.5)', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'));
    const { user, onAlternative } = await startRecording();
    expect(await screen.findByText('Echoes isn’t allowed to use the microphone')).toBeDefined();
    await user.click(screen.getByRole('button', { name: 'Type it instead' }));
    expect(onAlternative).toHaveBeenCalledWith('write');
  });

  it('says when there is no microphone', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('none', 'NotFoundError'));
    await startRecording();
    expect(await screen.findByText('No microphone was found')).toBeDefined();
  });

  it('says when the browser cannot record at all', async () => {
    vi.stubGlobal('MediaRecorder', undefined);
    await startRecording();
    expect(await screen.findByText('This browser can’t record audio')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Upload a recording' })).toBeDefined();
  });
});
