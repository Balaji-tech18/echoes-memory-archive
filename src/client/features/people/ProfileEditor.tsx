// Create or edit a person or place profile (Req 32.1, 32.5, 34.1), with a duplicate warning that
// still allows creating the profile.
import { useRef, useState, type FormEvent } from 'react';
import type { FieldErrors } from '#shared/errors.ts';
import { LIMITS } from '#shared/limits.ts';
import { normalizeForMatch } from '#shared/text/normalize.ts';
import { ApiError, errorMessage } from '../../api/client.ts';
import { Button } from '../../components/ui/Button.tsx';
import { Notice } from '../../components/ui/Feedback.tsx';
import { focusFirstInvalid, TextAreaField, TextField } from '../../components/ui/Field.tsx';

export interface ProfileValues {
  name: string;
  relationship: string;
  aliases: string[];
  description: string;
}

export interface ExistingProfile {
  id: string;
  name: string;
  aliases: string[];
}

export function findDuplicates(values: Pick<ProfileValues, 'name' | 'aliases'>, existing: readonly ExistingProfile[], selfId?: string): ExistingProfile[] {
  const keys = new Set([values.name, ...values.aliases].map(normalizeForMatch).filter(Boolean));
  return existing.filter((p) => p.id !== selfId && [p.name, ...p.aliases].some((n) => keys.has(normalizeForMatch(n))));
}

const splitAliases = (s: string) =>
  s
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);

export function ProfileEditor({
  noun,
  initial,
  existing,
  selfId,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  noun: 'person' | 'place';
  initial: ProfileValues;
  existing: readonly ExistingProfile[];
  selfId?: string;
  submitLabel: string;
  onSubmit: (values: ProfileValues) => Promise<void>;
  onCancel?: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [name, setName] = useState(initial.name);
  const [relationship, setRelationship] = useState(initial.relationship);
  const [aliases, setAliases] = useState(initial.aliases.join(', '));
  const [description, setDescription] = useState(initial.description);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmedDuplicate, setConfirmedDuplicate] = useState(false);

  const values: ProfileValues = { name: name.trim(), relationship: relationship.trim(), aliases: splitAliases(aliases), description };
  const duplicates = name.trim() ? findDuplicates(values, existing, selfId) : [];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!values.name) {
      setErrors({ [noun === 'person' ? 'displayName' : 'name']: ['A name is required.'] });
      focusFirstInvalid(form.current);
      return;
    }
    if (duplicates.length > 0 && !confirmedDuplicate && !selfId) {
      setConfirmedDuplicate(true);
      setMessage(null);
      return;
    }
    setBusy(true);
    setErrors({});
    setMessage(null);
    try {
      await onSubmit(values);
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fieldErrors).length) {
        setErrors(error.fieldErrors);
        focusFirstInvalid(form.current);
      } else setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form ref={form} onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
      {message && <Notice tone="danger">{message}</Notice>}
      <TextField label="Name" value={name} onChange={(v) => { setName(v); setConfirmedDuplicate(false); }} errors={errors[noun === 'person' ? 'displayName' : 'name']} isRequired maxLength={noun === 'person' ? LIMITS.personName.max : LIMITS.placeName.max} />
      {duplicates.length > 0 && (
        <Notice tone="warning" title={`You already have ${duplicates.length === 1 ? `“${duplicates[0]?.name ?? ''}”` : 'profiles with this name'}`}>
          {selfId
            ? 'Another profile uses this name. That’s fine if they are different, but check it isn’t the same ' + noun + '.'
            : confirmedDuplicate
              ? `Choose “${submitLabel}” again to create a separate ${noun} anyway.`
              : `Is this the same ${noun}? If so, use the existing profile instead. You can still create a new one.`}
        </Notice>
      )}
      {noun === 'person' && <TextField label="Relationship (optional)" value={relationship} onChange={setRelationship} errors={errors['relationship']} maxLength={LIMITS.personRelationship.max} placeholder="Grandfather" />}
      <TextField
        label="Other names (optional)"
        value={aliases}
        onChange={setAliases}
        errors={errors['aliases']}
        description={noun === 'person' ? 'Separate with commas, like “Thatha, Ravi Uncle”. Echoes uses these to find mentions in your memories.' : 'Separate with commas, like “Madras”.'}
      />
      <TextAreaField label="Description (optional)" value={description} onChange={setDescription} errors={errors['description']} rows={4} maxLength={LIMITS.description.max} />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" isDisabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </Button>
        {onCancel && (
          <Button variant="secondary" onPress={onCancel} isDisabled={busy}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
