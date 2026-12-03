// Accessible multi-select for people and places (Req 32.2), with inline "create" and a duplicate
// warning (Req 32.5). Chosen items show as removable chips; the input filters existing profiles.
import { useId, useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { ComboBox, Input, Label, ListBox, ListBoxItem, Popover, Text, type Key } from 'react-aria-components';
import { normalizeForMatch } from '#shared/text/normalize.ts';
import { inputClass } from '../ui/Field.tsx';

export interface ProfileOption {
  id: string;
  name: string;
  hint?: string;
  aliases?: string[];
}

const CREATE = '__create__';

export function ProfilePicker({
  label,
  options,
  selected,
  onChange,
  onCreate,
  noun,
  description,
}: {
  label: string;
  options: readonly ProfileOption[];
  selected: readonly string[];
  onChange: (ids: string[]) => void;
  onCreate?: (name: string) => Promise<string | null>;
  noun: string;
  description?: string;
}) {
  const [input, setInput] = useState('');
  const [creating, setCreating] = useState(false);
  const chipsId = useId();
  const byId = useMemo(() => new Map(options.map((o) => [o.id, o])), [options]);
  const available = options.filter((o) => !selected.includes(o.id));
  const query = normalizeForMatch(input);
  const matches = query ? available.filter((o) => [o.name, ...(o.aliases ?? [])].some((n) => normalizeForMatch(n).includes(query))) : available;
  const exact = options.find((o) => [o.name, ...(o.aliases ?? [])].some((n) => normalizeForMatch(n) === query));
  const items = [...matches.slice(0, 30).map((o) => ({ id: o.id, label: o.name, hint: o.hint })), ...(onCreate && input.trim() && !exact ? [{ id: CREATE, label: `Add “${input.trim()}” as a new ${noun}`, hint: undefined }] : [])];

  const choose = async (key: Key | null) => {
    if (key === null) return;
    if (key === CREATE && onCreate) {
      setCreating(true);
      const id = await onCreate(input.trim());
      setCreating(false);
      if (id) onChange([...selected, id]);
    } else if (typeof key === 'string' && !selected.includes(key)) onChange([...selected, key]);
    setInput('');
  };

  return (
    <div className="flex flex-col gap-1">
      <ComboBox
        inputValue={input}
        onInputChange={setInput}
        onSelectionChange={(k) => void choose(k)}
        selectedKey={null}
        items={items}
        menuTrigger="focus"
        allowsEmptyCollection
        aria-describedby={chipsId}
        className="flex flex-col gap-1"
      >
        <Label className="text-sm font-semibold text-ink-900">{label}</Label>
        <Input className={inputClass} placeholder={`Type a name to find or add a ${noun}`} />
        {description && (
          <Text slot="description" className="text-sm text-ink-700">
            {description}
          </Text>
        )}
        <Popover className="min-w-(--trigger-width) rounded-card border border-parchment-300 bg-ivory-50 shadow-lifted">
          <ListBox className="max-h-72 overflow-auto p-1 outline-none" renderEmptyState={() => <p className="px-3 py-2 text-sm text-ink-700">No matches. Type a name to add one.</p>}>
            {(item: { id: string; label: string; hint: string | undefined }) => (
              <ListBoxItem id={item.id} textValue={item.label} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-input px-3 text-base outline-none data-focused:bg-parchment-200">
                {item.id === CREATE && <Plus aria-hidden="true" className="size-4 text-amber-700" />}
                <span>{item.label}</span>
                {item.hint && <span className="text-sm text-ink-700">· {item.hint}</span>}
              </ListBoxItem>
            )}
          </ListBox>
        </Popover>
      </ComboBox>
      {creating && <p className="text-sm text-ink-700">Adding…</p>}
      {exact && input.trim() && !selected.includes(exact.id) && onCreate && (
        <p className="text-sm text-ink-700">You already have “{exact.name}”. Choose it above to avoid a duplicate.</p>
      )}
      <ul id={chipsId} aria-label={`Chosen ${noun}s`} className="mt-1 flex flex-wrap gap-2">
        {selected.map((id) => (
          <li key={id} className="flex items-center gap-1 rounded-full bg-parchment-200 py-0.5 pl-3 pr-1 text-sm font-semibold text-ink-900">
            {byId.get(id)?.name ?? '…'}
            <button
              type="button"
              aria-label={`Remove ${byId.get(id)?.name ?? noun}`}
              onClick={() => onChange(selected.filter((s) => s !== id))}
              className="flex size-8 items-center justify-center rounded-full outline-none hover:bg-parchment-300 focus-visible:outline-2 focus-visible:outline-amber-700"
            >
              <X aria-hidden="true" className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Free-text tags, lowercase, at most 30 (Req 5.4). */
export function TagInput({ value, onChange, suggestions = [] }: { value: readonly string[]; onChange: (tags: string[]) => void; suggestions?: readonly string[] }) {
  const [text, setText] = useState('');
  const id = useId();
  const add = (raw: string) => {
    const tags = raw
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length > 0 && t.length <= 40 && !value.includes(t));
    if (tags.length) onChange([...value, ...tags].slice(0, 30));
    setText('');
  };
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-semibold text-ink-900">
        Tags
      </label>
      <input
        id={id}
        list={`${id}-list`}
        className="min-h-11 rounded-input border border-ink-500 bg-ivory-50 px-3 text-base text-ink-900 outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-amber-700"
        value={text}
        placeholder="Type a tag and press Enter"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add(text);
          }
        }}
        onBlur={() => text.trim() && add(text)}
      />
      <datalist id={`${id}-list`}>
        {suggestions.filter((s) => !value.includes(s)).map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <ul aria-label="Chosen tags" className="mt-1 flex flex-wrap gap-2">
        {value.map((t) => (
          <li key={t} className="flex items-center gap-1 rounded-full border border-parchment-300 bg-ivory-50 py-0.5 pl-3 pr-1 text-sm text-ink-900">
            #{t}
            <button type="button" aria-label={`Remove tag ${t}`} onClick={() => onChange(value.filter((x) => x !== t))} className="flex size-8 items-center justify-center rounded-full outline-none hover:bg-parchment-200 focus-visible:outline-2 focus-visible:outline-amber-700">
              <X aria-hidden="true" className="size-4" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
