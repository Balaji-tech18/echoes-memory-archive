// One storybook entry (Req 36.3–36.4, 37.1): its bridging paragraph with provenance and flagged
// words, a quotation chosen only from the memory's own words, and which photos appear.
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Quote, X } from 'lucide-react';
import type { StorybookDetailDto, StorybookEntryDto } from '#shared/api-types.ts';
import { entryText } from '#shared/entry-text.ts';
import { LIMITS } from '#shared/limits.ts';
import { KIND_LABELS, textOriginProvenance } from '#shared/vocab.ts';
import { api, ApiError, errorMessage, mediaUrl } from '../../api/client.ts';
import { keys } from '../../api/queries.ts';
import { Button, TextLink } from '../../components/ui/Button.tsx';
import { Notice } from '../../components/ui/Feedback.tsx';
import { Checkbox, SelectField, TextAreaField } from '../../components/ui/Field.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { ProvenanceBadge } from '../../components/memory/Provenance.tsx';
import { FlaggedText } from '../../components/memory/TextMarks.tsx';
import { dateLabel } from '../../lib/format.ts';

export function useEntryPatch(book: StorybookDetailDto) {
  const qc = useQueryClient();
  return async (entryId: string, json: Record<string, unknown>) => {
    const detail = await api<StorybookDetailDto>(`/api/storybooks/${book.id}/entries/${entryId}`, { method: 'PATCH', json });
    qc.setQueryData(keys.storybook(book.id), detail);
    void qc.invalidateQueries({ queryKey: keys.storybooks });
    return detail;
  };
}

function sentencesOf(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/(?<=[.!?…])\s+|\n+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 8 && s.length <= LIMITS.quote.max),
    ),
  ].slice(0, 80);
}

function QuotePicker({ text, current, onSave, busy }: { text: string; current: string | null; onSave: (quote: string | null) => void; busy: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState('');
  // Text selected with the mouse or keyboard inside the memory's words becomes the candidate.
  useEffect(() => {
    const onChange = () => {
      const sel = document.getSelection();
      const el = box.current;
      if (!sel || !el || sel.rangeCount === 0 || !sel.anchorNode || !sel.focusNode) return;
      if (!el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return;
      const value = sel.toString().replace(/\s+/g, ' ').trim();
      if (value) setPicked(value.slice(0, LIMITS.quote.max));
    };
    document.addEventListener('selectionchange', onChange);
    return () => document.removeEventListener('selectionchange', onChange);
  }, []);
  const sentences = sentencesOf(text);
  if (!text.trim()) return <p className="text-base text-ink-700">This memory has no words to quote yet.</p>;
  return (
    <div className="space-y-3">
      {current && (
        <div className="flex flex-col gap-2 rounded-card bg-parchment-100 p-3 sm:flex-row sm:items-start">
          <blockquote className="flex-1 border-l-4 border-amber-700 pl-3 font-display text-lg italic text-ink-900">“{current}”</blockquote>
          <Button variant="quiet" size="sm" isDisabled={busy} onPress={() => onSave(null)} icon={<X aria-hidden="true" className="size-4" />}>
            Remove the quotation
          </Button>
        </div>
      )}
      <p className="text-sm text-ink-700">A quotation must be the memory’s own words. Select words in the text below, or pick a sentence.</p>
      <div ref={box} className="select-text whitespace-pre-wrap rounded-input border border-parchment-300 bg-ivory-50 p-3 font-display text-base leading-relaxed text-ink-900">
        {text}
      </div>
      {sentences.length > 0 && <SelectField label="Or pick a sentence" value={sentences.includes(picked) ? picked : null} onChange={setPicked} options={sentences.map((s) => ({ id: s, label: s.length > 90 ? `${s.slice(0, 88)}…` : s }))} placeholder="Choose a sentence…" />}
      {picked && (
        <p className="text-base text-ink-900">
          Chosen: <span className="font-display italic">“{picked}”</span>
        </p>
      )}
      <Button variant="secondary" size="sm" isDisabled={busy || !picked || picked === current} onPress={() => onSave(picked)} icon={<Quote aria-hidden="true" className="size-4" />}>
        Use these words as the quotation
      </Button>
    </div>
  );
}

export function EntryEditor({ book, entry, index, onRemove, canRemove }: { book: StorybookDetailDto; entry: StorybookEntryDto; index: number; onRemove: () => void; canRemove: boolean }) {
  const { toast } = useAnnouncer();
  const patch = useEntryPatch(book);
  const [bridge, setBridge] = useState(entry.bridgeText);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const m = entry.memory;
  const { text, provenance } = entryText(m);
  const bridgeProvenance = textOriginProvenance(entry.bridgeOrigin);
  const excluded = new Set(entry.excludedMediaIds);
  const photos = m.media.filter((a) => a.mediaType === 'image' && a.status === 'ready');

  const run = async (json: Record<string, unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await patch(entry.id, json);
      toast(done);
    } catch (e) {
      setError(e instanceof ApiError && e.fieldErrors['quote'] ? (e.fieldErrors['quote'][0] ?? e.message) : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article aria-labelledby={`entry-${entry.id}`} className="space-y-5 rounded-card border border-parchment-300 bg-ivory-50 p-5 sm:p-6">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.12em] text-amber-700">
            {index + 1} · {KIND_LABELS[m.kind]} · {dateLabel(m.date)}
          </p>
          <h3 id={`entry-${entry.id}`} className="mt-1 font-display text-xl text-ink-900">
            {m.title}
          </h3>
          <TextLink href={`/memories/${m.id}`} className="text-sm">
            Open the memory
          </TextLink>
        </div>
        {canRemove && (
          <Button variant="quiet" size="sm" onPress={onRemove} isDisabled={busy} icon={<X aria-hidden="true" className="size-4" />}>
            Take out of this storybook
          </Button>
        )}
      </header>
      {error && <Notice tone="danger">{error}</Notice>}

      <section aria-label="Bridging paragraph" className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="font-semibold text-ink-900">Bridging paragraph (optional)</h4>
          {bridgeProvenance && <ProvenanceBadge provenance={bridgeProvenance} long />}
        </div>
        {entry.bridgeFlags?.needsReview && <Notice tone="warning">A memory this paragraph drew on was deleted. Check that it still fits.</Notice>}
        {entry.bridgeOrigin === 'ai_draft' && entry.bridgeText === bridge && (entry.bridgeFlags?.novel.length ?? 0) > 0 && (
          <div className="rounded-input border-l-4 border-dashed border-info-700 bg-parchment-100 p-3 font-display text-base leading-relaxed text-ink-900">
            <p className="mb-1 font-sans text-sm text-ink-700">Highlighted words aren’t in this memory. Check them:</p>
            <FlaggedText text={entry.bridgeText} flags={entry.bridgeFlags?.novel ?? []} />
          </div>
        )}
        {entry.bridgeFlags?.lengthWarning && entry.bridgeOrigin === 'ai_draft' && <p className="text-sm text-ink-700">This paragraph is long compared with the memory. Details may have been added.</p>}
        <TextAreaField label={`Words that lead into “${m.title}”`} value={bridge} onChange={setBridge} rows={3} maxLength={LIMITS.bridgeText.max} />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" isDisabled={busy || bridge === entry.bridgeText} onPress={() => void run({ bridgeText: bridge }, 'Bridging paragraph saved.')}>
            Save the paragraph
          </Button>
          {entry.bridgeOrigin === 'ai_draft' && bridge === entry.bridgeText && (
            <Button variant="quiet" size="sm" isDisabled={busy} onPress={() => void run({ approveBridge: true }, 'Approved as written.')}>
              Approve as written
            </Button>
          )}
        </div>
      </section>

      <section aria-label="The memory’s text" className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="font-semibold text-ink-900">Text in the book</h4>
          <ProvenanceBadge provenance={provenance} />
        </div>
        <p className="text-sm text-ink-700">The approved story is used when there is one, then what you wrote, then the transcript. Change it on the memory’s page or in Voice to Story.</p>
      </section>

      <section aria-label="Quotation" className="space-y-2">
        <h4 className="font-semibold text-ink-900">A quotation (optional)</h4>
        <QuotePicker text={text} current={entry.quote} busy={busy} onSave={(q) => void run({ quote: q }, q ? 'Quotation saved.' : 'Quotation removed.')} />
      </section>

      {photos.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="font-semibold text-ink-900">Photos in the book</legend>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {photos.map((p) => (
              <li key={p.id} className="rounded-card border border-parchment-300 bg-parchment-100 p-2">
                {p.hasThumb && <img src={mediaUrl(p.id, 'thumb')} alt={p.altText || ''} loading="lazy" className="mb-2 aspect-[4/3] w-full rounded-photo object-cover" />}
                <Checkbox
                  isSelected={!excluded.has(p.id)}
                  isDisabled={busy}
                  onChange={(include) => void run({ excludedMediaIds: include ? entry.excludedMediaIds.filter((x) => x !== p.id) : [...entry.excludedMediaIds, p.id] }, include ? 'The photo will appear in the book.' : 'The photo is left out of the book.')}
                >
                  Include {p.caption ? `“${p.caption.slice(0, 40)}”` : p.originalFilename}
                </Checkbox>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
    </article>
  );
}
