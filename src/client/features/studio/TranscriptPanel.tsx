// The transcript side of the studio (Req 14, 15, 20.1): request a machine transcript only with
// consent, type one by hand, correct it as a new version, and view or restore earlier versions.
import { useState, type RefObject } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FileText, LoaderCircle } from 'lucide-react';
import type { MediaAssetDto, MemoryDetailDto, TranscriptDto } from '#shared/api-types.ts';
import { LIMITS } from '#shared/limits.ts';
import { api, errorMessage } from '../../api/client.ts';
import { invalidateArchive, keys, useCapabilities, useConsents, useSetConsent } from '../../api/queries.ts';
import { Button } from '../../components/ui/Button.tsx';
import { Notice } from '../../components/ui/Feedback.tsx';
import { TextAreaField } from '../../components/ui/Field.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { isActive, latestJobs } from '../../components/memory/JobsPanel.tsx';
import { MediaStatusNote } from '../../components/memory/MediaViews.tsx';
import { ProvenanceBadge } from '../../components/memory/Provenance.tsx';
import { TranscriptView, transcriptMeta } from '../../components/memory/TranscriptView.tsx';
import { aiPlainDescription } from '../../lib/labels.ts';

function TypedTranscript({ asset, label, basedOn, onDone }: { asset: MediaAssetDto; label: string; basedOn: TranscriptDto | null; onDone?: () => void }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const [text, setText] = useState(basedOn?.text ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/media/${asset.id}/transcripts`, { method: 'POST', json: { text, source: basedOn ? 'edited' : 'typed', basedOnVersion: basedOn?.version ?? null } });
      invalidateArchive(qc);
      void qc.invalidateQueries({ queryKey: keys.memory(asset.memoryId) });
      toast(basedOn ? `Saved as version ${basedOn.version + 1}. Earlier versions are kept.` : 'Your transcript is saved.');
      onDone?.();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      {error && <Notice tone="danger">{error}</Notice>}
      <TextAreaField
        label={label}
        value={text}
        onChange={setText}
        rows={12}
        maxLength={LIMITS.transcript.max}
        description={basedOn ? 'Fix names and places the way your family spells them. This saves a new version labeled “Edited by you”; every earlier version is kept.' : 'Play the recording and type what is said. It will be labeled “Transcript typed by you”.'}
      />
      <div className="flex flex-wrap gap-3">
        <Button onPress={() => void save()} isDisabled={busy || !text.trim() || (basedOn !== null && text.trim() === basedOn.text.trim())}>
          {busy ? 'Saving…' : basedOn ? 'Save the corrected transcript' : 'Save the transcript'}
        </Button>
        {onDone && (
          <Button variant="secondary" onPress={onDone} isDisabled={busy}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}

function Versions({ asset, versions, latest }: { asset: MediaAssetDto; versions: readonly TranscriptDto[]; latest: TranscriptDto }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const [viewing, setViewing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const restore = async (version: number) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/media/${asset.id}/transcripts/restore`, { method: 'POST', json: { version } });
      invalidateArchive(qc);
      toast(`Version ${version} is the current transcript again, saved as a new version.`);
      setViewing(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const older = versions.filter((v) => v.id !== latest.id);
  if (older.length === 0) return null;
  const shown = older.find((v) => v.version === viewing);
  return (
    <details className="rounded-card border border-parchment-300 bg-parchment-100 p-4">
      <summary className="cursor-pointer font-semibold text-ink-900">Earlier versions ({older.length})</summary>
      {error && <p className="mt-2 text-base text-danger-700">{error}</p>}
      <ul className="mt-3 space-y-2">
        {older.map((v) => (
          <li key={v.id} className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <span className="flex-1 text-base text-ink-900">
              <ProvenanceBadge provenance={v.provenance} /> <span className="text-sm text-ink-700">{transcriptMeta(v)}</span>
            </span>
            <span className="flex gap-2">
              <Button variant="quiet" size="sm" onPress={() => setViewing(viewing === v.version ? null : v.version)}>
                {viewing === v.version ? 'Hide' : 'View'}
              </Button>
              <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => void restore(v.version)}>
                Restore as a new version
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {shown && <p className="mt-3 whitespace-pre-wrap rounded-input bg-ivory-50 p-3 text-base text-ink-900">{shown.text}</p>}
    </details>
  );
}

export function TranscriptPanel({ memory, asset, mediaRef }: { memory: MemoryDetailDto; asset: MediaAssetDto; mediaRef: RefObject<HTMLMediaElement | null> }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const caps = useCapabilities();
  const consents = useConsents();
  const setConsent = useSetConsent();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const versions = memory.transcripts.filter((t) => t.mediaAssetId === asset.id);
  const latest = versions[0] ?? null;
  const job = latestJobs(memory.jobs).find((j) => j.kind === 'transcribe' && j.mediaAssetId === asset.id);
  const info = caps.data?.transcription;
  const granted = consents.data?.consents.ai_transcription?.granted ?? false;

  const transcribe = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/media/${asset.id}/transcribe`, { method: 'POST' });
      void qc.invalidateQueries({ queryKey: keys.memory(memory.id) });
      toast('Transcribing. This usually takes under a minute; the page updates by itself.', { tone: 'info' });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const retry = async (jobId: string) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/jobs/${jobId}/retry`, { method: 'POST' });
      void qc.invalidateQueries({ queryKey: keys.memory(memory.id) });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (asset.status !== 'ready') return <MediaStatusNote asset={asset} />;

  if (latest && !editing) {
    return (
      <div className="space-y-3">
        <TranscriptView transcript={latest} mediaRef={mediaRef} heading="Your words (transcript)" />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onPress={() => setEditing(true)} icon={<FileText aria-hidden="true" className="size-4" />}>
            Correct the transcript
          </Button>
        </div>
        <Versions asset={asset} versions={versions} latest={latest} />
      </div>
    );
  }
  if (latest && editing) return <TypedTranscript asset={asset} label="Correct the transcript" basedOn={latest} onDone={() => setEditing(false)} />;

  return (
    <div className="space-y-4">
      <h3 className="font-display text-lg text-ink-900">Your words (transcript)</h3>
      {error && <Notice tone="danger">{error}</Notice>}
      {job && isActive(job) ? (
        <div role="status" className="flex items-center gap-3 rounded-card border border-parchment-300 bg-parchment-100 p-4 text-base text-ink-900">
          <LoaderCircle aria-hidden="true" className="size-5 animate-spin text-amber-700" />
          Transcribing the recording{info?.label ? ` with ${info.label}` : ''}… The page updates by itself.
        </div>
      ) : job?.status === 'failed' ? (
        <Notice tone="danger" title="The transcript couldn’t be made" action={<Button variant="secondary" size="sm" isDisabled={busy} onPress={() => void retry(job.id)}>Try again</Button>}>
          {job.errorMessage ?? 'The transcription service didn’t answer.'} Your recording is safe and unchanged. You can also type the transcript below.
        </Notice>
      ) : memory.aiExcluded ? (
        <Notice tone="info">This memory is kept out of AI, so the recording isn’t sent for transcription. You can type what is said below.</Notice>
      ) : info?.available ? (
        granted ? (
          <div className="space-y-2 rounded-card border border-parchment-300 bg-ivory-50 p-4">
            <p className="text-base text-ink-700">{aiPlainDescription('transcription', info)}</p>
            <Button onPress={() => void transcribe()} isDisabled={busy}>
              {busy ? 'Sending…' : 'Transcribe this recording'}
            </Button>
          </div>
        ) : (
          <Notice
            tone="info"
            title="Automatic transcription is off"
            action={
              <Button size="sm" variant="secondary" isDisabled={setConsent.isPending} onPress={() => setConsent.mutate({ capability: 'ai_transcription', granted: true })}>
                Turn it on
              </Button>
            }
          >
            You haven’t turned on transcription, so this recording hasn’t been sent anywhere. If you turn it on: {aiPlainDescription('transcription', info)} Or type the transcript yourself below.
          </Notice>
        )
      ) : (
        <Notice tone="info">This server doesn’t offer automatic transcription. Type what is said below; it will be labeled “Transcript typed by you”.</Notice>
      )}
      {setConsent.isError && <p className="text-base text-danger-700">{errorMessage(setConsent.error)}</p>}
      {!(job && isActive(job)) && <TypedTranscript asset={asset} label="Type the transcript yourself" basedOn={null} />}
    </div>
  );
}
