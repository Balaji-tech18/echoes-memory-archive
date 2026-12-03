// Approximate dates (Req 6.4, 29): an exact day, a month, a year, a decade, a period, or "not sure",
// with an "approximately" checkbox and a note such as "the summer I turned ten". The person's
// precision is kept: choosing a year never stores a month or day.
import { MONTH_NAMES, type MemoryDateInput } from '#shared/memory-date.ts';
import type { DatePrecision } from '#shared/vocab.ts';
import type { FieldErrors } from '#shared/errors.ts';
import { Checkbox, SelectField, TextField } from '../ui/Field.tsx';
import { cn } from '../ui/cn.ts';

const PRECISIONS: { id: DatePrecision; label: string }[] = [
  { id: 'day', label: 'Exact day' },
  { id: 'month', label: 'Month' },
  { id: 'year', label: 'Year' },
  { id: 'decade', label: 'Decade' },
  { id: 'range', label: 'A period' },
  { id: 'unknown', label: 'Not sure' },
];

const num = (s: string): number | null => (/^\d{1,4}$/.test(s.trim()) ? Number(s.trim()) : null);

export function ApproximateDateInput({ value, onChange, errors = {}, legend = 'When did this happen?' }: { value: MemoryDateInput; onChange: (v: MemoryDateInput) => void; errors?: FieldErrors; legend?: string }) {
  const thisYear = new Date().getFullYear();
  const decades = Array.from({ length: Math.floor(thisYear / 10) - 189 }, (_, i) => String(thisYear - (thisYear % 10) - i * 10));
  const set = (patch: Partial<MemoryDateInput>) => onChange({ ...value, ...patch });
  const err = (k: string) => errors[`date.${k}`];
  return (
    <fieldset className="space-y-4 rounded-card border border-parchment-300 bg-ivory-50 p-4">
      <legend className="px-1 text-sm font-semibold text-ink-900">{legend}</legend>
      <div role="radiogroup" aria-label="How precisely do you know the date?" className="flex flex-wrap gap-2">
        {PRECISIONS.map((p) => (
          <label
            key={p.id}
            className={cn(
              'flex min-h-11 cursor-pointer items-center rounded-full border px-4 text-sm font-semibold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-amber-700',
              value.precision === p.id ? 'border-amber-700 bg-amber-700 text-ivory-50' : 'border-ink-500 bg-ivory-50 text-ink-900 hover:bg-parchment-100',
            )}
          >
            <input type="radio" name="date-precision" className="sr-only" checked={value.precision === p.id} onChange={() => onChange({ precision: p.id, approximate: value.approximate ?? false, note: value.note ?? null, year: value.year ?? null })} />
            {p.label}
          </label>
        ))}
      </div>

      {(value.precision === 'day' || value.precision === 'month' || value.precision === 'year') && (
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField label="Year" inputMode="numeric" value={value.year ? String(value.year) : ''} onChange={(v) => set({ year: num(v) })} errors={err('year')} placeholder="1994" />
          {(value.precision === 'day' || value.precision === 'month') && (
            <SelectField
              label="Month"
              value={value.month ? String(value.month) : null}
              onChange={(v) => set({ month: Number(v) })}
              options={MONTH_NAMES.map((m, i) => ({ id: String(i + 1), label: m }))}
              errors={err('month')}
            />
          )}
          {value.precision === 'day' && <TextField label="Day" inputMode="numeric" value={value.day ? String(value.day) : ''} onChange={(v) => set({ day: num(v) })} errors={err('day')} placeholder="12" />}
        </div>
      )}
      {value.precision === 'decade' && (
        <SelectField label="Decade" value={value.decade ? String(value.decade) : null} onChange={(v) => set({ decade: Number(v) })} options={decades.map((d) => ({ id: d, label: `${d}s` }))} errors={err('decade')} className="max-w-xs" />
      )}
      {value.precision === 'range' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-900">
            From
            <input type="date" className="min-h-11 rounded-input border border-ink-500 bg-ivory-50 px-3 text-base font-normal" value={value.rangeStart ?? ''} onChange={(e) => set({ rangeStart: e.target.value || null })} aria-invalid={!!err('rangeStart')} />
            {err('rangeStart')?.map((e) => (
              <span key={e} className="text-sm font-normal text-danger-700">
                {e}
              </span>
            ))}
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-900">
            To
            <input type="date" className="min-h-11 rounded-input border border-ink-500 bg-ivory-50 px-3 text-base font-normal" value={value.rangeEnd ?? ''} onChange={(e) => set({ rangeEnd: e.target.value || null })} aria-invalid={!!err('rangeEnd')} />
            {err('rangeEnd')?.map((e) => (
              <span key={e} className="text-sm font-normal text-danger-700">
                {e}
              </span>
            ))}
          </label>
        </div>
      )}
      {value.precision !== 'unknown' && (
        <Checkbox isSelected={value.approximate ?? false} onChange={(v) => set({ approximate: v })}>
          Approximately — I’m not completely sure
        </Checkbox>
      )}
      <TextField label="A note about when (optional)" description="For example: “the summer I turned ten”" value={value.note ?? ''} onChange={(v) => set({ note: v })} errors={err('note')} maxLength={200} />
    </fieldset>
  );
}
