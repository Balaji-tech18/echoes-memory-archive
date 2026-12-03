// Dialogs used by the timeline (Req 28.4): change any memory's date, and add a life event.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { MemoryDetailDto, MemorySummaryDto } from '#shared/api-types.ts';
import type { FieldErrors } from '#shared/errors.ts';
import { LIMITS } from '#shared/limits.ts';
import { memoryDateToInput, normalizeMemoryDate, type MemoryDateInput } from '#shared/memory-date.ts';
import { CATEGORIES, CATEGORY_LABELS, type Category } from '#shared/vocab.ts';
import { api, ApiError, errorMessage, localToday } from '../../api/client.ts';
import { invalidateArchive } from '../../api/queries.ts';
import { Button } from '../../components/ui/Button.tsx';
import { ModalDialog } from '../../components/ui/Dialog.tsx';
import { Notice } from '../../components/ui/Feedback.tsx';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { ApproximateDateInput } from '../../components/memory/ApproximateDateInput.tsx';
import { dateLabel } from '../../lib/format.ts';

function useSave() {
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (date: MemoryDateInput, send: () => Promise<MemoryDetailDto>): Promise<MemoryDetailDto | null> => {
    setErrors({});
    setMessage(null);
    // The same rules as the server, checked first so mistakes show at once (Req 29.2).
    const checked = normalizeMemoryDate(date, localToday());
    if (!checked.ok) {
      setErrors(checked.errors);
      return null;
    }
    setBusy(true);
    try {
      return await send();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'CONFLICT') setMessage('This memory changed since the timeline loaded. Close this, and the timeline will show the latest version.');
      else if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else setMessage(errorMessage(e));
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { errors, message, busy, save };
}

export function EditDateDialog({ memory, onClose }: { memory: MemorySummaryDto; onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const [date, setDate] = useState<MemoryDateInput>(() => memoryDateToInput(memory.date));
  const { errors, message, busy, save } = useSave();
  const submit = async () => {
    const detail = await save(date, () => api<MemoryDetailDto>(`/api/memories/${memory.id}`, { method: 'PATCH', json: { expectedUpdatedAt: memory.updatedAt, date, dateSource: 'user' } }));
    if (detail) {
      invalidateArchive(qc);
      toast(`“${detail.title}” is now dated ${dateLabel(detail.date)}.`);
      onClose();
    }
  };
  return (
    <ModalDialog isOpen onOpenChange={(open) => !open && onClose()} title={`When did “${memory.title}” happen?`}>
      <div className="space-y-5">
        {message && <Notice tone="danger">{message}</Notice>}
        <ApproximateDateInput value={date} onChange={setDate} errors={errors} />
        <div className="flex flex-wrap gap-3">
          <Button onPress={() => void submit()} isDisabled={busy}>
            {busy ? 'Saving…' : 'Save the date'}
          </Button>
          <Button variant="secondary" onPress={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}

export function AddEventDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<Category>('other');
  const [date, setDate] = useState<MemoryDateInput>({ precision: 'year', year: null });
  const [titleError, setTitleError] = useState<string[] | undefined>(undefined);
  const { errors, message, busy, save } = useSave();
  const submit = async () => {
    if (!title.trim()) {
      setTitleError(['Give the event a title, like “Moved to Bengaluru”.']);
      return;
    }
    setTitleError(undefined);
    const detail = await save(date, () => api<MemoryDetailDto>('/api/memories', { method: 'POST', json: { kind: 'event', title: title.trim(), body, category, date } }));
    if (detail) {
      invalidateArchive(qc);
      toast(`“${detail.title}” is on your timeline, ${dateLabel(detail.date)}.`);
      onClose();
    }
  };
  return (
    <ModalDialog isOpen onOpenChange={(open) => !open && onClose()} title="Add a life event" size="lg">
      <div className="space-y-5">
        {message && <Notice tone="danger">{message}</Notice>}
        <TextField label="What happened?" value={title} onChange={setTitle} errors={titleError ?? errors['title']} isRequired maxLength={LIMITS.memoryTitle.max} placeholder="Our wedding" />
        <ApproximateDateInput value={date} onChange={setDate} errors={errors} />
        <SelectField label="Category" value={category} onChange={(v) => setCategory(v as Category)} options={CATEGORIES.map((c) => ({ id: c, label: CATEGORY_LABELS[c] }))} className="max-w-sm" />
        <TextAreaField label="A few words about it (optional)" value={body} onChange={setBody} rows={4} maxLength={LIMITS.memoryBody.max} />
        <div className="flex flex-wrap gap-3">
          <Button onPress={() => void submit()} isDisabled={busy}>
            {busy ? 'Saving…' : 'Add to the timeline'}
          </Button>
          <Button variant="secondary" onPress={onClose}>
            Cancel
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}
