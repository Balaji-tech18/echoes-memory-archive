// Reviewing an AI draft (Req 16.4–16.5, 17, 18, 19): the transcript and the draft side by side,
// flagged words highlighted and re-checked as the person edits, the model's uncertain passages, and
// every extracted detail with its evidence. Only accepted suggestions are applied on approval.
import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CircleCheck, Pencil, RefreshCw, TriangleAlert } from 'lucide-react';
import type { MemoryDetailDto, StoryDto, StoryExtractionDto, TranscriptDto } from '#shared/api-types.ts';
import { LIMITS } from '#shared/limits.ts';
import { extractedDateToInput, normalizeMemoryDate } from '#shared/memory-date.ts';
import { reviewGeneratedText } from '#shared/text/novelty.ts';
import type { HighlightKind } from '#shared/vocab.ts';
import { api, ApiError, errorMessage, localToday } from '../../api/client.ts';
import { invalidateArchive, keys, usePeople, usePlaces, useTags } from '../../api/queries.ts';
import { Button } from '../../components/ui/Button.tsx';
import { ConfirmDialog } from '../../components/ui/Dialog.tsx';
import { Badge, Notice } from '../../components/ui/Feedback.tsx';
import { Checkbox, RadioGroup, SelectField, TextAreaField, TextField } from '../../components/ui/Field.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { ProvenanceBadge } from '../../components/memory/Provenance.tsx';
import { FlaggedText } from '../../components/memory/TextMarks.tsx';
import { dateLabel } from '../../lib/format.ts';
import { HIGHLIGHT_LABELS } from '../../lib/labels.ts';

interface ProfileChoice {
  include: boolean;
  name: string;
  relationship: string;
  /** An existing profile to link, or 'new' to create one. */
  target: string;
  evidence: string;
  verified: boolean;
  suggested: string;
}

interface HighlightChoice {
  include: boolean;
  kind: HighlightKind;
  text: string;
  evidence: string;
  verified: boolean;
  editing: boolean;
}

function initialPeople(x: StoryExtractionDto | null, linked: ReadonlySet<string>): ProfileChoice[] {
  return (x?.people ?? [])
    .filter((p) => !(p.value.matchId && linked.has(p.value.matchId)))
    .map((p) => ({ include: p.verified, name: p.value.name, relationship: p.value.relationship ?? '', target: p.value.matchId ?? 'new', evidence: p.evidence, verified: p.verified, suggested: p.value.name }));
}
function initialPlaces(x: StoryExtractionDto | null, linked: ReadonlySet<string>): ProfileChoice[] {
  return (x?.places ?? [])
    .filter((p) => !(p.value.matchId && linked.has(p.value.matchId)))
    .map((p) => ({ include: p.verified, name: p.value.name, relationship: '', target: p.value.matchId ?? 'new', evidence: p.evidence, verified: p.verified, suggested: p.value.name }));
}
function initialHighlights(x: StoryExtractionDto | null): HighlightChoice[] {
  const make = (kind: HighlightKind) => (h: { value: string; evidence: string; verified: boolean }) => ({ include: h.verified, kind, text: h.value, evidence: h.evidence, verified: h.verified, editing: false });
  return [...(x?.events ?? []).map(make('event')), ...(x?.emotions ?? []).map(make('emotion')), ...(x?.lessons ?? []).map(make('lesson'))];
}

function Evidence({ quote, verified }: { quote: string; verified: boolean }) {
  return (
    <p className="mt-1 flex flex-wrap items-start gap-2 text-sm text-ink-700">
      {verified ? (
        <Badge tone="success" icon={<CircleCheck />}>
          Found in your recording
        </Badge>
      ) : (
        <Badge tone="danger" icon={<TriangleAlert />}>
          Couldn’t verify in your recording
        </Badge>
      )}
      <span className="font-display italic">“{quote}”</span>
    </p>
  );
}

function ProfileRows({ noun, rows, options, onChange }: { noun: 'person' | 'place'; rows: ProfileChoice[]; options: { id: string; label: string }[]; onChange: (rows: ProfileChoice[]) => void }) {
  const set = (i: number, patch: Partial<ProfileChoice>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <ul className="space-y-3">
      {rows.map((r, i) => (
        <li key={`${r.suggested}-${i}`} className="rounded-card border border-parchment-300 bg-ivory-50 p-4">
          <Checkbox isSelected={r.include} onChange={(v) => set(i, { include: v })}>
            <span className="font-semibold">{r.suggested}</span>
            {r.relationship && noun === 'person' ? <span className="text-ink-700"> · {r.relationship}</span> : null}
          </Checkbox>
          <Evidence quote={r.evidence} verified={r.verified} />
          {r.include && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <SelectField
                label={noun === 'person' ? 'Who is this?' : 'Which place is this?'}
                value={r.target}
                onChange={(v) => set(i, { target: v })}
                options={[{ id: 'new', label: `A new ${noun} named “${r.name || r.suggested}”` }, ...options]}
              />
              {r.target === 'new' && <TextField label="Name" value={r.name} onChange={(v) => set(i, { name: v })} maxLength={noun === 'person' ? LIMITS.personName.max : LIMITS.placeName.max} />}
              {r.target === 'new' && noun === 'person' && <TextField label="Relationship (optional)" value={r.relationship} onChange={(v) => set(i, { relationship: v })} maxLength={LIMITS.personRelationship.max} />}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export function DraftReview({ memory, draft, transcript, canRegenerate }: { memory: MemoryDetailDto; draft: StoryDto; transcript: TranscriptDto | null; canRegenerate: boolean }) {
  const qc = useQueryClient();
  const { toast, announce } = useAnnouncer();
  const people = usePeople();
  const places = usePlaces();
  const tags = useTags();
  const x = draft.extraction;
  const [content, setContent] = useState(draft.content);
  const [editingText, setEditingText] = useState(false);
  const [title, setTitle] = useState(memory.title);
  const [checked, setChecked] = useState(false);
  const [peopleRows, setPeopleRows] = useState(() => initialPeople(x, new Set(memory.people.map((p) => p.id))));
  const [placeRows, setPlaceRows] = useState(() => initialPlaces(x, new Set(memory.places.map((p) => p.id))));
  const [highlights, setHighlights] = useState(() => initialHighlights(x));
  const dates = x?.dates ?? [];
  const [dateChoice, setDateChoice] = useState(() => {
    const first = dates.findIndex((d) => d.verified && extractedDateToInput(d.value));
    return memory.date.precision === 'unknown' && first >= 0 ? String(first) : 'keep';
  });
  const [busy, setBusy] = useState<'approve' | 'dismiss' | 'regenerate' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);

  const source = transcript?.text ?? '';
  const names = useMemo(
    () => [
      ...(people.data ?? []).flatMap((p) => [p.displayName, ...p.aliases]),
      ...(places.data ?? []).flatMap((p) => [p.name, ...p.aliases]),
      ...(tags.data ?? []).map((t) => t.name),
      ...peopleRows.filter((r) => r.include).map((r) => r.name),
      ...placeRows.filter((r) => r.include).map((r) => r.name),
    ],
    [people.data, places.data, tags.data, peopleRows, placeRows],
  );
  const review = useMemo(() => reviewGeneratedText(content, [source], names), [content, source, names]);
  const flagged = [...new Set(review.novel.map((n) => n.token))];
  const today = localToday();
  const dateOptions = dates.map((d, i) => {
    const input = extractedDateToInput(d.value);
    const normalized = input ? normalizeMemoryDate(input, today) : null;
    const label = normalized?.ok ? dateLabel(normalized.value) : null;
    return { i, d, input, label };
  });

  const done = (detail: MemoryDetailDto, message: string) => {
    qc.setQueryData(keys.memory(memory.id), detail);
    invalidateArchive(qc);
    toast(message);
  };

  const approve = async () => {
    setBusy('approve');
    setError(null);
    const chosenDate = dateChoice === 'keep' ? null : (dateOptions[Number(dateChoice)]?.input ?? null);
    try {
      const detail = await api<MemoryDetailDto>(`/api/memories/${memory.id}/story/approve`, {
        method: 'POST',
        json: {
          storyVersion: draft.version,
          content,
          title: title.trim() && title.trim() !== memory.title ? title.trim() : null,
          reviewedFlags: checked,
          accepted: {
            people: peopleRows.filter((r) => r.include).map((r) => (r.target === 'new' ? { name: r.name.trim() || r.suggested, relationship: r.relationship.trim(), existingId: null } : { name: r.name.trim() || r.suggested, relationship: '', existingId: r.target })),
            places: placeRows.filter((r) => r.include).map((r) => (r.target === 'new' ? { name: r.name.trim() || r.suggested, existingId: null } : { name: r.name.trim() || r.suggested, existingId: r.target })),
            date: chosenDate,
            tags: [],
            highlights: highlights.filter((h) => h.include && h.text.trim()).map((h) => ({ kind: h.kind, text: h.text.trim(), evidenceQuote: h.evidence })),
          },
        },
      });
      done(detail, 'Approved. The story is saved in your archive, with your recording and every transcript kept.');
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors['reviewedFlags']) setError(e.fieldErrors['reviewedFlags'][0] ?? e.message);
      else setError(errorMessage(e));
      setBusy(null);
    }
  };

  const dismiss = async () => {
    setBusy('dismiss');
    setError(null);
    try {
      const detail = await api<MemoryDetailDto>(`/api/memories/${memory.id}/story/dismiss`, { method: 'POST', json: { version: draft.version } });
      done(detail, 'The draft was set aside. It stays in the story history.');
    } catch (e) {
      setError(errorMessage(e));
      setBusy(null);
      setDiscarding(false);
    }
  };

  const regenerate = async () => {
    setBusy('regenerate');
    setError(null);
    try {
      await api(`/api/memories/${memory.id}/story/draft`, { method: 'POST' });
      void qc.invalidateQueries({ queryKey: keys.memory(memory.id) });
      announce('Drafting again. The new draft appears here when it’s ready.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const personOptions = (people.data ?? []).map((p) => ({ id: p.id, label: p.relationship ? `${p.displayName} (${p.relationship})` : p.displayName }));
  const placeOptions = (places.data ?? []).map((p) => ({ id: p.id, label: p.name }));
  const needsCheck = review.novel.length > 0;

  return (
    <section aria-labelledby="review-heading" className="space-y-8">
      <div>
        <h2 id="review-heading" className="font-display text-xl text-ink-900">
          Review the AI draft
        </h2>
        <p className="mt-1 text-base text-ink-700">
          Nothing is saved as your story until you approve it. Compare the draft with your words, check the highlighted words, and choose which details to keep.
          {draft.provider ? ` Drafted by ${draft.provider}${draft.model ? ` (${draft.model})` : ''}.` : ''}
        </p>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <section aria-label="Your words (transcript)" className="rounded-card border border-parchment-300 bg-ivory-50 p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h3 className="font-display text-lg text-ink-900">Your words (transcript)</h3>
            {transcript && <ProvenanceBadge provenance={transcript.provenance} />}
          </div>
          <p className="whitespace-pre-wrap text-base leading-relaxed text-ink-900">{source || 'The transcript this draft came from is no longer available.'}</p>
        </section>

        <section aria-label="AI draft — review before saving" className="rounded-card border border-info-700/40 border-l-4 border-l-info-700 bg-ivory-50 p-5 [border-left-style:dashed]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <ProvenanceBadge provenance="ai_draft" long />
            <Button variant="quiet" size="sm" onPress={() => setEditingText((v) => !v)} icon={<Pencil aria-hidden="true" className="size-4" />}>
              {editingText ? 'Done editing' : 'Edit the text'}
            </Button>
          </div>
          {editingText ? (
            <TextAreaField label="The draft (your edits are checked again as you type)" value={content} onChange={setContent} rows={18} maxLength={LIMITS.story.max} inputClassName="font-display text-lg" />
          ) : (
            <div className="whitespace-pre-wrap font-display text-lg leading-relaxed text-ink-900">
              <FlaggedText text={content} flags={review.novel} />
            </div>
          )}
        </section>
      </div>

      <div className="space-y-4" aria-live="polite">
        {needsCheck ? (
          <Notice tone="warning" title={`${flagged.length} ${flagged.length === 1 ? 'word' : 'words'} to check`}>
            These names, numbers or dates are in the draft but not in your recording or among your people, places and tags: <strong>{flagged.join(', ')}</strong>. Edit them out, or confirm below that they’re right.
          </Notice>
        ) : (
          <Notice tone="success" title="No added names, numbers or dates found">
            Every name, number and date word in the draft also appears in your words or your archive.
          </Notice>
        )}
        {review.lengthWarning && (
          <Notice tone="warning" title="The draft is much longer than your recording">
            The draft has {review.generatedWords} words; your transcript has {review.sourceWords}. Details may have been added, so read it carefully.
          </Notice>
        )}
        {(draft.reviewFlags?.uncertain.length ?? 0) > 0 && (
          <Notice tone="info" title="Passages the AI wasn’t sure about">
            <ul className="mt-1 space-y-2">
              {draft.reviewFlags?.uncertain.map((u, i) => (
                <li key={i}>
                  <span className="font-display italic">“{u.excerpt}”</span> — {u.reason}
                </li>
              ))}
            </ul>
          </Notice>
        )}
      </div>

      {(peopleRows.length > 0 || placeRows.length > 0 || dateOptions.length > 0 || highlights.length > 0) && (
        <section aria-labelledby="suggestions-heading" className="space-y-6">
          <div>
            <h3 id="suggestions-heading" className="font-display text-xl text-ink-900">
              Details found in your recording
            </h3>
            <p className="mt-1 text-base text-ink-700">Each comes with the words it was found in. Anything that couldn’t be verified starts unticked.</p>
          </div>
          {peopleRows.length > 0 && (
            <div>
              <h4 className="mb-2 font-semibold text-ink-900">People</h4>
              <ProfileRows noun="person" rows={peopleRows} options={personOptions} onChange={setPeopleRows} />
            </div>
          )}
          {placeRows.length > 0 && (
            <div>
              <h4 className="mb-2 font-semibold text-ink-900">Places</h4>
              <ProfileRows noun="place" rows={placeRows} options={placeOptions} onChange={setPlaceRows} />
            </div>
          )}
          {dateOptions.length > 0 && (
            <RadioGroup
              label="The memory’s date"
              value={dateChoice}
              onChange={setDateChoice}
              options={[
                { id: 'keep', label: `Keep the current date (${dateLabel(memory.date)})` },
                ...dateOptions
                  .filter((o) => o.input && o.label)
                  .map((o) => ({
                    id: String(o.i),
                    label: `${o.label}${o.d.value.approximate ? ' (approximate)' : ''}`,
                    description: <Evidence quote={o.d.evidence} verified={o.d.verified} />,
                  })),
              ]}
            />
          )}
          {highlights.length > 0 && (
            <div>
              <h4 className="mb-2 font-semibold text-ink-900">Moments, feelings and lessons to save as highlights</h4>
              <ul className="space-y-3">
                {highlights.map((h, i) => (
                  <li key={i} className="rounded-card border border-parchment-300 bg-ivory-50 p-4">
                    <Checkbox isSelected={h.include} onChange={(v) => setHighlights((list) => list.map((x2, j) => (j === i ? { ...x2, include: v } : x2)))}>
                      <span className="font-mono text-xs uppercase tracking-[0.12em] text-amber-700">{HIGHLIGHT_LABELS[h.kind]}</span>
                      <span className="block">{h.text}</span>
                    </Checkbox>
                    <Evidence quote={h.evidence} verified={h.verified} />
                    {h.include &&
                      (h.editing ? (
                        <TextField label="Wording" value={h.text} onChange={(v) => setHighlights((list) => list.map((x2, j) => (j === i ? { ...x2, text: v } : x2)))} className="mt-3" maxLength={LIMITS.highlight.max} />
                      ) : (
                        <Button variant="quiet" size="sm" className="mt-2" onPress={() => setHighlights((list) => list.map((x2, j) => (j === i ? { ...x2, editing: true } : x2)))}>
                          Change the wording
                        </Button>
                      ))}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <section aria-labelledby="approve-heading" className="space-y-4 rounded-card border border-parchment-300 bg-parchment-100 p-5">
        <h3 id="approve-heading" className="font-display text-xl text-ink-900">
          Approve the story
        </h3>
        <TextField
          label="Title"
          value={title}
          onChange={setTitle}
          maxLength={LIMITS.memoryTitle.max}
          description={draft.titleSuggestion && draft.titleSuggestion !== title ? `The AI suggested “${draft.titleSuggestion}”.` : undefined}
        />
        {draft.titleSuggestion && draft.titleSuggestion !== title && (
          <Button variant="quiet" size="sm" onPress={() => setTitle(draft.titleSuggestion ?? title)}>
            Use the suggested title
          </Button>
        )}
        {needsCheck && (
          <Checkbox isSelected={checked} onChange={setChecked}>
            I’ve checked the highlighted words
          </Checkbox>
        )}
        {error && <Notice tone="danger">{error}</Notice>}
        <div className="flex flex-wrap gap-3">
          <Button size="lg" onPress={() => void approve()} isDisabled={busy !== null || !content.trim() || (needsCheck && !checked)}>
            {busy === 'approve' ? 'Saving…' : 'Approve and save the story'}
          </Button>
          {canRegenerate && (
            <Button variant="secondary" size="lg" onPress={() => void regenerate()} isDisabled={busy !== null} icon={<RefreshCw aria-hidden="true" className="size-4" />}>
              {busy === 'regenerate' ? 'Asking…' : 'Draft it again'}
            </Button>
          )}
          <Button variant="quiet" size="lg" onPress={() => setDiscarding(true)} isDisabled={busy !== null}>
            Discard this draft
          </Button>
        </div>
        <p className="text-sm text-ink-700">Approving keeps your original recording and every transcript and story version. Nothing is overwritten.</p>
      </section>

      <ConfirmDialog isOpen={discarding} onOpenChange={setDiscarding} title="Discard this AI draft?" confirmLabel="Discard the draft" isPending={busy === 'dismiss'} onConfirm={() => void dismiss()}>
        <p>The draft is set aside and kept in the story history. Your recording and transcript are unchanged. You can draft again or write the story yourself.</p>
      </ConfirmDialog>
    </section>
  );
}
