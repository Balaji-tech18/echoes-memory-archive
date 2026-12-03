// Life chapters (Req 27.1): create, edit and delete chapters with a title, a start date, an optional
// end date and a color from the palette. Deleting a chapter keeps its memories (Req 12.4).
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { ChapterDto } from '#shared/api-types.ts';
import type { FieldErrors } from '#shared/errors.ts';
import { LIMITS } from '#shared/limits.ts';
import { CHAPTER_COLORS, type ChapterColor } from '#shared/vocab.ts';
import { api, ApiError, errorMessage } from '../../api/client.ts';
import { invalidateArchive, useChapters } from '../../api/queries.ts';
import { Button } from '../../components/ui/Button.tsx';
import { cn } from '../../components/ui/cn.ts';
import { ConfirmDialog, ModalDialog } from '../../components/ui/Dialog.tsx';
import { Notice } from '../../components/ui/Feedback.tsx';
import { TextAreaField, TextField } from '../../components/ui/Field.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { plural } from '../../lib/format.ts';
import { CHAPTER_COLOR_NAMES, CHAPTER_TINTS } from '../../lib/labels.ts';

interface Draft {
  title: string;
  startDate: string;
  endDate: string;
  color: ChapterColor;
  description: string;
}

const empty: Draft = { title: '', startDate: '', endDate: '', color: 'amber', description: '' };
const fromChapter = (c: ChapterDto): Draft => ({ title: c.title, startDate: c.startDate, endDate: c.endDate ?? '', color: c.color, description: c.description });

export function chapterYears(c: Pick<ChapterDto, 'startDate' | 'endDate'>): string {
  return `${c.startDate.slice(0, 4)}–${c.endDate ? c.endDate.slice(0, 4) : 'now'}`;
}

function DateInput({ label, value, onChange, errors, description }: { label: string; value: string; onChange: (v: string) => void; errors?: string[] | undefined; description?: string }) {
  return (
    <label className="flex flex-col gap-1 text-sm font-semibold text-ink-900">
      {label}
      <input type="date" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={errors?.length ? true : undefined} className="min-h-11 rounded-input border border-ink-500 bg-ivory-50 px-3 text-base font-normal text-ink-900 outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-700" />
      {description && <span className="font-normal text-ink-700">{description}</span>}
      {errors?.map((e) => (
        <span key={e} className="font-normal text-danger-700">
          {e}
        </span>
      ))}
    </label>
  );
}

function ChapterForm({ initial, onSave, onCancel, busy, errors }: { initial: Draft; onSave: (d: Draft) => void; onCancel: () => void; busy: boolean; errors: FieldErrors }) {
  const [d, setD] = useState(initial);
  return (
    <div className="space-y-4 rounded-card border border-parchment-300 bg-ivory-50 p-4">
      <TextField label="Chapter title" value={d.title} onChange={(v) => setD({ ...d, title: v })} errors={errors['title']} isRequired maxLength={LIMITS.chapterTitle.max} placeholder="School days" />
      <div className="grid gap-3 sm:grid-cols-2">
        <DateInput label="Starts" value={d.startDate} onChange={(v) => setD({ ...d, startDate: v })} errors={errors['startDate']} />
        <DateInput label="Ends (leave empty if it’s still going)" value={d.endDate} onChange={(v) => setD({ ...d, endDate: v })} errors={errors['endDate']} />
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-ink-900">Color</legend>
        <div className="flex flex-wrap gap-2">
          {CHAPTER_COLORS.map((c) => (
            <label key={c} className={cn('flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm font-semibold text-ink-900 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-amber-700', CHAPTER_TINTS[c], d.color === c ? 'border-ink-900 ring-2 ring-ink-900' : 'border-ink-500')}>
              <input type="radio" name="chapter-color" className="sr-only" checked={d.color === c} onChange={() => setD({ ...d, color: c })} />
              {CHAPTER_COLOR_NAMES[c]}
            </label>
          ))}
        </div>
      </fieldset>
      <TextAreaField label="Description (optional)" value={d.description} onChange={(v) => setD({ ...d, description: v })} rows={3} maxLength={LIMITS.chapterDescription.max} errors={errors['description']} />
      <div className="flex gap-3">
        <Button onPress={() => onSave(d)} isDisabled={busy || !d.title.trim() || !d.startDate}>
          {busy ? 'Saving…' : 'Save chapter'}
        </Button>
        <Button variant="secondary" onPress={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function ChapterManager({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const chapters = useChapters();
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ChapterDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);

  const save = async (d: Draft, id: string | null) => {
    setBusy(true);
    setErrors({});
    setError(null);
    try {
      const json = { title: d.title.trim(), startDate: d.startDate, endDate: d.endDate || null, color: d.color, description: d.description };
      await api(id ? `/api/chapters/${id}` : '/api/chapters', { method: id ? 'PATCH' : 'POST', json });
      invalidateArchive(qc);
      toast(id ? 'Chapter saved.' : `“${json.title}” was added to your life chapters.`);
      setEditing(null);
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async (c: ChapterDto) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/chapters/${c.id}`, { method: 'DELETE' });
      invalidateArchive(qc);
      toast(`“${c.title}” was deleted. Its memories are still in your archive.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };

  return (
    <ModalDialog isOpen onOpenChange={(open) => !open && onClose()} title="Life chapters" size="lg">
      <div className="space-y-4">
        <p className="text-base text-ink-700">Chapters such as “Childhood” or “First job” appear as colored bands on your timeline. A memory belongs to a chapter when you place it there, or when its date falls inside the chapter.</p>
        {error && <Notice tone="danger">{error}</Notice>}
        <ul className="space-y-3">
          {(chapters.data ?? []).map((c) =>
            editing === c.id ? (
              <li key={c.id}>
                <ChapterForm initial={fromChapter(c)} busy={busy} errors={errors} onSave={(d) => void save(d, c.id)} onCancel={() => setEditing(null)} />
              </li>
            ) : (
              <li key={c.id} className={cn('flex flex-col gap-2 rounded-card p-4 sm:flex-row sm:items-center', CHAPTER_TINTS[c.color])}>
                <div className="min-w-0 flex-1 text-ink-900">
                  <p className="font-display text-lg">{c.title}</p>
                  <p className="text-sm">
                    {chapterYears(c)} · {plural(c.memoryCount, 'memory', 'memories')}
                    {c.isSample ? ' · sample' : ''}
                  </p>
                  {c.description && <p className="mt-1 text-sm">{c.description}</p>}
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onPress={() => setEditing(c.id)} icon={<Pencil aria-hidden="true" className="size-4" />}>
                    Edit<span className="sr-only"> {c.title}</span>
                  </Button>
                  <Button variant="secondary" size="sm" onPress={() => setDeleting(c)} icon={<Trash2 aria-hidden="true" className="size-4" />}>
                    Delete<span className="sr-only"> {c.title}</span>
                  </Button>
                </div>
              </li>
            ),
          )}
        </ul>
        {(chapters.data?.length ?? 0) === 0 && editing !== 'new' && <p className="rounded-card bg-parchment-100 p-4 text-base text-ink-700">No chapters yet. Add the first one, such as the years you were at school.</p>}
        {editing === 'new' ? (
          <ChapterForm initial={empty} busy={busy} errors={errors} onSave={(d) => void save(d, null)} onCancel={() => setEditing(null)} />
        ) : (
          <Button onPress={() => { setErrors({}); setEditing('new'); }} icon={<Plus aria-hidden="true" className="size-4" />}>
            Add a chapter
          </Button>
        )}
      </div>
      <ConfirmDialog isOpen={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} title={`Delete the chapter “${deleting?.title ?? ''}”?`} confirmLabel="Delete the chapter" destructive isPending={busy} onConfirm={() => deleting && void remove(deleting)}>
        <p>The chapter and its band on the timeline go away. Every memory in it stays in your archive.</p>
      </ConfirmDialog>
    </ModalDialog>
  );
}
