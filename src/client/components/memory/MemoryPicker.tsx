// Choose memories for a storybook (Req 35.1–35.2): a searchable checklist of the whole archive,
// in date order with undated memories last. The list comes from the timeline endpoint, which
// returns every memory that isn't in the trash.
import { useMemo, useState } from 'react';
import type { TimelineItemDto } from '#shared/api-types.ts';
import { KIND_LABELS, MEMORY_KINDS, KIND_PLURALS } from '#shared/vocab.ts';
import { normalizeForMatch } from '#shared/text/normalize.ts';
import { useTimeline } from '../../api/queries.ts';
import { dateLabelShort, plural } from '../../lib/format.ts';
import { Button } from '../ui/Button.tsx';
import { Checkbox, SelectField, TextField } from '../ui/Field.tsx';
import { Skeleton } from '../ui/Feedback.tsx';

const PAGE = 60;

function matches(m: TimelineItemDto, q: string): boolean {
  if (!q) return true;
  const hay = normalizeForMatch([m.title, m.excerpt, ...m.people.map((p) => p.name), ...m.places.map((p) => p.name), ...m.tags].join(' '));
  return q.split(' ').every((w) => hay.includes(w));
}

export function MemoryPicker({ selected, onChange, max = 200, label = 'Memories in this storybook' }: { selected: readonly string[]; onChange: (ids: string[]) => void; max?: number; label?: string }) {
  const timeline = useTimeline({});
  const [text, setText] = useState('');
  const [kind, setKind] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const [onlySelected, setOnlySelected] = useState(false);
  const all = useMemo(() => timeline.data?.items ?? [], [timeline.data]);
  const q = normalizeForMatch(text);
  const filtered = all.filter((m) => (kind === 'all' || m.kind === kind) && matches(m, q) && (!onlySelected || selected.includes(m.id)));
  const full = selected.length >= max;

  const toggle = (id: string, on: boolean) => onChange(on ? [...selected, id] : selected.filter((s) => s !== id));

  return (
    <fieldset className="space-y-4">
      <legend className="text-sm font-semibold text-ink-900">{label}</legend>
      <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
        <TextField label="Find memories" type="search" value={text} onChange={(v) => { setText(v); setShown(PAGE); }} />
        <SelectField label="Kind" value={kind} onChange={(v) => { setKind(v); setShown(PAGE); }} options={[{ id: 'all', label: 'Every kind' }, ...MEMORY_KINDS.map((k) => ({ id: k, label: KIND_PLURALS[k] }))]} />
      </div>
      <div className="flex flex-wrap items-center gap-3" aria-live="polite">
        <span className="text-base text-ink-900">{plural(selected.length, 'memory', 'memories')} chosen{full ? ` (the most a storybook can hold is ${max})` : ''}.</span>
        <Checkbox isSelected={onlySelected} onChange={setOnlySelected}>
          Show only chosen
        </Checkbox>
        {selected.length > 0 && (
          <Button variant="quiet" size="sm" onPress={() => onChange([])}>
            Clear the selection
          </Button>
        )}
      </div>
      {timeline.isPending ? (
        <div className="space-y-2" role="status" aria-label="Loading memories">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : filtered.length === 0 ? (
        <p className="rounded-card bg-parchment-100 p-4 text-base text-ink-700">{all.length === 0 ? 'Your archive has no memories yet.' : 'No memories match. Try other words.'}</p>
      ) : (
        <ul className="max-h-[26rem] divide-y divide-parchment-300 overflow-y-auto rounded-card border border-parchment-300 bg-ivory-50 px-3">
          {filtered.slice(0, shown).map((m) => {
            const on = selected.includes(m.id);
            return (
              <li key={m.id} className="py-1">
                <Checkbox isSelected={on} isDisabled={!on && full} onChange={(v) => toggle(m.id, v)}>
                  <span className="font-semibold">{m.title}</span>
                  <span className="block text-sm text-ink-700">
                    {KIND_LABELS[m.kind]} · {dateLabelShort(m.date)}
                    {m.people.length ? ` · ${m.people.map((p) => p.name).join(', ')}` : ''}
                  </span>
                </Checkbox>
              </li>
            );
          })}
        </ul>
      )}
      {filtered.length > shown && (
        <Button variant="secondary" size="sm" onPress={() => setShown((n) => n + PAGE)}>
          Show more ({filtered.length - shown} more)
        </Button>
      )}
    </fieldset>
  );
}
