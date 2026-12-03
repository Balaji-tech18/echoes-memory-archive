// The fields of a memory, shared by "Add a memory" and the edit form (Req 5, 6, 32.2).
import { useQueryClient } from '@tanstack/react-query';
import type { MemoryDateInput } from '#shared/memory-date.ts';
import type { FieldErrors } from '#shared/errors.ts';
import { LIMITS } from '#shared/limits.ts';
import { CATEGORIES, CATEGORY_LABELS, ORIGINAL_MEDIA, ORIGINAL_MEDIUM_LABELS, type Category, type MemoryKind, type OriginalMedium } from '#shared/vocab.ts';
import { api } from '../../api/client.ts';
import { keys, useChapters, usePeople, usePlaces, useTags } from '../../api/queries.ts';
import { SelectField, Switch, TextAreaField, TextField } from '../ui/Field.tsx';
import { ApproximateDateInput } from './ApproximateDateInput.tsx';
import { ProfilePicker, TagInput } from './ProfilePicker.tsx';
import type { PersonDto, PlaceDto } from '#shared/api-types.ts';

export interface MemoryFormState {
  kind: MemoryKind;
  title: string;
  body: string;
  category: Category;
  originalMedium: OriginalMedium | null;
  date: MemoryDateInput;
  lifeChapterId: string | null;
  aiExcluded: boolean;
  personIds: string[];
  placeIds: string[];
  tags: string[];
}

export const emptyMemoryForm = (kind: MemoryKind = 'written'): MemoryFormState => ({
  kind,
  title: '',
  body: '',
  category: 'other',
  originalMedium: null,
  date: { precision: 'unknown' },
  lifeChapterId: null,
  aiExcluded: false,
  personIds: [],
  placeIds: [],
  tags: [],
});

export function MemoryFields({
  value,
  onChange,
  errors,
  kinds,
  showBody = true,
  bodyLabel = 'Your memory',
  showLinks = true,
}: {
  value: MemoryFormState;
  onChange: (v: MemoryFormState) => void;
  errors: FieldErrors;
  kinds?: readonly { id: MemoryKind; label: string }[];
  showBody?: boolean;
  bodyLabel?: string;
  showLinks?: boolean;
}) {
  const qc = useQueryClient();
  const people = usePeople();
  const places = usePlaces();
  const chapters = useChapters();
  const tags = useTags();
  const set = <K extends keyof MemoryFormState>(k: K, v: MemoryFormState[K]) => onChange({ ...value, [k]: v });

  const createPerson = async (name: string) => {
    const res = await api<{ person: PersonDto }>('/api/people', { method: 'POST', json: { displayName: name } });
    await qc.invalidateQueries({ queryKey: keys.people });
    return res.person.id;
  };
  const createPlace = async (name: string) => {
    const place = await api<PlaceDto>('/api/places', { method: 'POST', json: { name } });
    await qc.invalidateQueries({ queryKey: keys.places });
    return place.id;
  };

  return (
    <div className="space-y-6">
      {kinds && <SelectField label="What kind of memory is this?" value={value.kind} onChange={(v) => set('kind', v as MemoryKind)} options={kinds} className="max-w-sm" />}
      <TextField label="Title" value={value.title} onChange={(v) => set('title', v)} errors={errors['title']} isRequired maxLength={LIMITS.memoryTitle.max} description="A few words you’d use to find it again, like “Kites on Marina Beach”." />
      {showBody && <TextAreaField label={bodyLabel} value={value.body} onChange={(v) => set('body', v)} errors={errors['body']} rows={10} maxLength={LIMITS.memoryBody.max} inputClassName="font-display text-lg" />}
      <ApproximateDateInput value={value.date} onChange={(d) => set('date', d)} errors={errors} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="Category" value={value.category} onChange={(v) => set('category', v as Category)} options={CATEGORIES.map((c) => ({ id: c, label: CATEGORY_LABELS[c] }))} />
        <SelectField
          label="Where did this come from? (optional)"
          value={value.originalMedium ?? 'none'}
          onChange={(v) => set('originalMedium', v === 'none' ? null : (v as OriginalMedium))}
          options={[{ id: 'none', label: 'Not saying' }, ...ORIGINAL_MEDIA.map((m) => ({ id: m, label: ORIGINAL_MEDIUM_LABELS[m] }))]}
        />
      </div>
      {showLinks && (
        <>
          <ProfilePicker
            label="People in this memory"
            noun="person"
            options={(people.data ?? []).map((p) => ({ id: p.id, name: p.displayName, aliases: p.aliases, ...(p.relationship ? { hint: p.relationship } : {}) }))}
            selected={value.personIds}
            onChange={(ids) => set('personIds', ids)}
            onCreate={createPerson}
            description="Echoes never recognizes faces. You choose who appears in your memories."
          />
          <ProfilePicker label="Places" noun="place" options={(places.data ?? []).map((p) => ({ id: p.id, name: p.name, aliases: p.aliases }))} selected={value.placeIds} onChange={(ids) => set('placeIds', ids)} onCreate={createPlace} />
          <TagInput value={value.tags} onChange={(t) => set('tags', t)} suggestions={(tags.data ?? []).map((t) => t.name)} />
        </>
      )}
      <SelectField
        label="Life chapter (optional)"
        value={value.lifeChapterId ?? 'auto'}
        onChange={(v) => set('lifeChapterId', v === 'auto' ? null : v)}
        options={[{ id: 'auto', label: 'Decide from the date' }, ...(chapters.data ?? []).map((c) => ({ id: c.id, label: c.title }))]}
        description="Memories also join a chapter automatically when their date falls inside it."
        className="max-w-md"
      />
      <Switch isSelected={value.aiExcluded} onChange={(v) => set('aiExcluded', v)}>
        Keep this memory out of AI — it will never be sent to an AI service
      </Switch>
    </div>
  );
}

/** The body the API expects for a create. */
export function toCreateBody(v: MemoryFormState) {
  return {
    kind: v.kind,
    title: v.title,
    body: v.body,
    category: v.category,
    originalMedium: v.originalMedium,
    date: v.date,
    lifeChapterId: v.lifeChapterId,
    aiExcluded: v.aiExcluded,
    personIds: v.personIds,
    placeIds: v.placeIds,
    tags: v.tags,
  };
}
