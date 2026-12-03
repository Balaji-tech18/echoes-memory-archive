// The story side of the studio (Req 16, 19, 20.2–20.3): ask for an AI draft only with consent,
// review a pending draft, write the story yourself beside the transcript, switch between approved
// versions, and the non-AI name and year suggestions.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LoaderCircle, PenLine, Sparkles } from 'lucide-react';
import type { MemoryDetailDto, StoryDto, TranscriptDto } from '#shared/api-types.ts';
import { LIMITS } from '#shared/limits.ts';
import { api, errorMessage } from '../../api/client.ts';
import { invalidateArchive, keys, useCapabilities, useConsents, useHeuristics, useSetConsent } from '../../api/queries.ts';
import { Button } from '../../components/ui/Button.tsx';
import { Badge, Notice } from '../../components/ui/Feedback.tsx';
import { TextAreaField } from '../../components/ui/Field.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { isActive, latestJobs } from '../../components/memory/JobsPanel.tsx';
import { ProvenanceBadge } from '../../components/memory/Provenance.tsx';
import { formatTimestamp } from '../../lib/format.ts';
import { aiPlainDescription } from '../../lib/labels.ts';
import { DraftReview } from './DraftReview.tsx';

function WriteStory({ memory, transcript, startWith, onDone }: { memory: MemoryDetailDto; transcript: TranscriptDto | null; startWith: string; onDone?: () => void }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const [text, setText] = useState(startWith);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const detail = await api<MemoryDetailDto>(`/api/memories/${memory.id}/stories`, { method: 'POST', json: { content: text, sourceTranscriptId: transcript?.id ?? null } });
      qc.setQueryData(keys.memory(memory.id), detail);
      invalidateArchive(qc);
      toast('Your story is saved.');
      onDone?.();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <section aria-label="Your words (transcript)" className="rounded-card border border-parchment-300 bg-ivory-50 p-5">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h3 className="font-display text-lg text-ink-900">Your words (transcript)</h3>
          {transcript && <ProvenanceBadge provenance={transcript.provenance} />}
        </div>
        <p className="whitespace-pre-wrap text-base leading-relaxed text-ink-900">{transcript?.text ?? 'No transcript yet. You can still write the story from memory.'}</p>
      </section>
      <div className="space-y-3">
        {error && <Notice tone="danger">{error}</Notice>}
        <TextAreaField label="The story, in your words" value={text} onChange={setText} rows={16} maxLength={LIMITS.story.max} inputClassName="font-display text-lg" description="Saved as “Written by you”." />
        <div className="flex flex-wrap gap-3">
          <Button onPress={() => void save()} isDisabled={busy || !text.trim()}>
            {busy ? 'Saving…' : 'Save the story'}
          </Button>
          {transcript && (
            <Button variant="secondary" onPress={() => setText(transcript.text)} isDisabled={busy}>
              Start from my transcript
            </Button>
          )}
          {onDone && (
            <Button variant="quiet" onPress={onDone} isDisabled={busy}>
              Cancel
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function NonAiSuggestions({ memory, transcript }: { memory: MemoryDetailDto; transcript: TranscriptDto }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const query = useHeuristics(memory.id, transcript.id, true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const data = query.data;
  const people = (data?.people ?? []).filter((p) => !memory.people.some((x) => x.id === p.id));
  const places = (data?.places ?? []).filter((p) => !memory.places.some((x) => x.id === p.id));
  const years = (data?.years ?? []).filter((y) => !(memory.date.precision === 'year' && memory.date.start?.startsWith(String(y.year))));
  if (!data || (people.length === 0 && places.length === 0 && years.length === 0)) return null;

  const run = async (fn: () => Promise<MemoryDetailDto>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      const detail = await fn();
      qc.setQueryData(keys.memory(memory.id), detail);
      invalidateArchive(qc);
      toast(done);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const link = (personIds: string[], placeIds: string[], name: string) =>
    run(() => api<MemoryDetailDto>(`/api/memories/${memory.id}/links`, { method: 'PUT', json: { personIds: [...memory.people.map((p) => p.id), ...personIds], placeIds: [...memory.places.map((p) => p.id), ...placeIds], tags: memory.tags } }), `Linked ${name}.`);
  const setYear = (year: number) =>
    run(() => api<MemoryDetailDto>(`/api/memories/${memory.id}`, { method: 'PATCH', json: { expectedUpdatedAt: memory.updatedAt, date: { precision: 'year', year }, dateSource: 'user' } }), `The memory is now dated ${year}.`);

  return (
    <section aria-labelledby="heuristics-heading" className="space-y-3 rounded-card border border-parchment-300 bg-ivory-50 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="heuristics-heading" className="font-display text-lg text-ink-900">
          Suggestions from your transcript
        </h3>
        <Badge>Found by matching names and years (not AI)</Badge>
      </div>
      {error && <p className="text-base text-danger-700">{error}</p>}
      <ul className="space-y-2">
        {people.map((p) => (
          <li key={p.id} className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <span className="flex-1 text-base text-ink-900">
              Your recording mentions “{p.matched}”. Link <strong>{p.name}</strong>?
            </span>
            <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => void link([p.id], [], p.name)}>
              Link {p.name}
            </Button>
          </li>
        ))}
        {places.map((p) => (
          <li key={p.id} className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <span className="flex-1 text-base text-ink-900">
              Your recording mentions “{p.matched}”. Link the place <strong>{p.name}</strong>?
            </span>
            <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => void link([], [p.id], p.name)}>
              Link {p.name}
            </Button>
          </li>
        ))}
        {years.map((y) => (
          <li key={y.year} className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <span className="flex-1 text-base text-ink-900">
              The year <strong>{y.year}</strong> is mentioned: “{y.evidence}”
            </span>
            <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => void setYear(y.year)}>
              Date this memory {y.year}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function StoryVersions({ memory }: { memory: MemoryDetailDto }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const [viewing, setViewing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = memory.currentStory;
  const others = memory.stories.filter((s) => s.id !== current?.id && s.id !== memory.pendingDraft?.id).sort((a, b) => b.version - a.version);
  if (others.length === 0) return null;
  const restore = async (s: StoryDto) => {
    setBusy(true);
    setError(null);
    try {
      const detail = await api<MemoryDetailDto>(`/api/memories/${memory.id}/story/restore`, { method: 'POST', json: { version: s.version } });
      qc.setQueryData(keys.memory(memory.id), detail);
      invalidateArchive(qc);
      toast(`Version ${s.version} is the story again, saved as a new version.`);
      setViewing(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const shown = others.find((s) => s.version === viewing);
  return (
    <details className="rounded-card border border-parchment-300 bg-parchment-100 p-4">
      <summary className="cursor-pointer font-semibold text-ink-900">Story history ({others.length} other {others.length === 1 ? 'version' : 'versions'})</summary>
      {error && <p className="mt-2 text-base text-danger-700">{error}</p>}
      <ul className="mt-3 space-y-2">
        {others.map((s) => (
          <li key={s.id} className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <span className="flex-1 text-base text-ink-900">
              Version {s.version} <ProvenanceBadge provenance={s.provenance} />{' '}
              <span className="text-sm text-ink-700">
                {s.approvedAt ? `approved ${formatTimestamp(s.approvedAt)}` : `draft from ${formatTimestamp(s.createdAt)}, not used`}
              </span>
            </span>
            <span className="flex gap-2">
              <Button variant="quiet" size="sm" onPress={() => setViewing(viewing === s.version ? null : s.version)}>
                {viewing === s.version ? 'Hide' : 'Read'}
              </Button>
              {s.approvedAt && (
                <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => void restore(s)}>
                  Make this the story again
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {shown && <p className="mt-3 whitespace-pre-wrap rounded-input bg-ivory-50 p-3 font-display text-lg text-ink-900">{shown.content}</p>}
    </details>
  );
}

export function StoryPanel({ memory }: { memory: MemoryDetailDto }) {
  const qc = useQueryClient();
  const caps = useCapabilities();
  const consents = useConsents();
  const setConsent = useSetConsent();
  const { announce } = useAnnouncer();
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const transcript = memory.transcripts[0] ?? null;
  const job = latestJobs(memory.jobs).find((j) => j.kind === 'draft_story');
  const info = caps.data?.generation;
  const granted = consents.data?.consents.ai_generation?.granted ?? false;
  const canDraft = !!info?.available && granted && !memory.aiExcluded && !!transcript;
  const draft = memory.pendingDraft;
  const current = memory.currentStory;

  const requestDraft = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/memories/${memory.id}/story/draft`, { method: 'POST' });
      void qc.invalidateQueries({ queryKey: keys.memory(memory.id) });
      announce('Drafting your story. It appears here when it’s ready.');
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

  if (draft && !(job && isActive(job))) {
    return <DraftReview key={draft.id} memory={memory} draft={draft} transcript={memory.transcripts.find((t) => t.id === draft.sourceTranscriptId) ?? transcript} canRegenerate={canDraft} />;
  }

  const aiOffer = (() => {
    if (job && isActive(job)) {
      return (
        <div role="status" className="flex items-center gap-3 rounded-card border border-info-700/40 bg-ivory-50 p-4 text-base text-ink-900">
          <LoaderCircle aria-hidden="true" className="size-5 animate-spin text-info-700" />
          Drafting a story from your transcript{info?.label ? ` with ${info.label}` : ''}… You’ll review it here before anything is saved.
        </div>
      );
    }
    if (job?.status === 'failed') {
      return (
        <Notice tone="danger" title="The story draft didn’t work" action={<Button variant="secondary" size="sm" isDisabled={busy} onPress={() => void retry(job.id)}>Try again</Button>}>
          {job.errorMessage ?? 'The AI service didn’t answer properly.'} Your transcript is safe. You can also write the story yourself.
        </Notice>
      );
    }
    if (memory.aiExcluded) return <Notice tone="info">This memory is kept out of AI, so no AI draft is offered. Write the story yourself below.</Notice>;
    if (!info?.available) return <Notice tone="info">This server doesn’t offer AI story drafts. You can write the story yourself, with your transcript beside you.</Notice>;
    if (!granted) {
      return (
        <Notice
          tone="info"
          title="AI story drafts are off"
          action={
            <Button variant="secondary" size="sm" isDisabled={setConsent.isPending} onPress={() => setConsent.mutate({ capability: 'ai_generation', granted: true })}>
              Turn them on
            </Button>
          }
        >
          If you turn them on: {aiPlainDescription('generation', info)} Every draft waits for your review.
        </Notice>
      );
    }
    if (!transcript) return <Notice tone="info">A story is drafted from the transcript, so make or type the transcript first.</Notice>;
    return (
      <div className="space-y-2 rounded-card border border-info-700/40 bg-ivory-50 p-4">
        <p className="text-base text-ink-700">
          Echoes sends only this memory’s latest transcript to {info.label}. The draft keeps your voice and wording, and anything it adds is highlighted for you to check.
        </p>
        <Button onPress={() => void requestDraft()} isDisabled={busy} icon={<Sparkles aria-hidden="true" className="size-4" />}>
          {busy ? 'Asking…' : current ? 'Draft a new version with AI' : 'Draft a story with AI'}
        </Button>
      </div>
    );
  })();

  return (
    <section aria-labelledby="story-heading" className="space-y-6">
      <h2 id="story-heading" className="font-display text-xl text-ink-900">
        The story
      </h2>
      {error && <Notice tone="danger">{error}</Notice>}
      {setConsent.isError && <Notice tone="danger">{errorMessage(setConsent.error)}</Notice>}
      {current && !writing && (
        <section aria-label="The current story" className="rounded-card border border-parchment-300 bg-ivory-50 p-6">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <ProvenanceBadge provenance={current.provenance} long />
            {current.approvedAt && current.origin !== 'user_written' && current.origin !== 'sample' && <span className="text-sm text-ink-700">Approved by you on {formatTimestamp(current.approvedAt)}</span>}
          </div>
          <p className="max-w-[70ch] whitespace-pre-wrap font-display text-lg leading-relaxed text-ink-900">{current.content}</p>
        </section>
      )}
      {!writing && aiOffer}
      {writing ? (
        <WriteStory memory={memory} transcript={transcript} startWith={current?.origin === 'user_written' ? current.content : ''} onDone={() => setWriting(false)} />
      ) : current ? (
        <Button variant="secondary" onPress={() => setWriting(true)} icon={<PenLine aria-hidden="true" className="size-4" />}>
          {current.origin === 'user_written' ? 'Edit your story' : 'Write your own version'}
        </Button>
      ) : (
        <div className="space-y-3">
          <h3 className="font-display text-lg text-ink-900">Write the story yourself</h3>
          <WriteStory memory={memory} transcript={transcript} startWith="" />
        </div>
      )}
      {transcript && (!info?.available || !granted || memory.aiExcluded) && <NonAiSuggestions memory={memory} transcript={transcript} />}
      <StoryVersions memory={memory} />
    </section>
  );
}
