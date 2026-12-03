// Approximate dates (Req 6.4, 29.3): each precision asks only for what it needs, so a year never
// gains a month or a day the person didn't give.
import { describe, expect, it } from 'vitest';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MemoryDateInput } from '#shared/memory-date.ts';
import { ApproximateDateInput } from './ApproximateDateInput.tsx';

let latest: MemoryDateInput = { precision: 'unknown' };
function Harness({ initial }: { initial: MemoryDateInput }) {
  const [value, setValue] = useState(initial);
  return (
    <ApproximateDateInput
      value={value}
      onChange={(v) => {
        latest = v;
        setValue(v);
      }}
      errors={{ 'date.year': value.precision === 'year' && value.year === 3000 ? ['Enter a year between 1000 and 2026.'] : [] }}
    />
  );
}

describe('ApproximateDateInput', () => {
  it('starts at “Not sure” with nothing to fill in but a note', () => {
    render(<Harness initial={{ precision: 'unknown' }} />);
    expect(screen.getByRole('radio', { name: 'Not sure' })).toHaveProperty('checked', true);
    expect(screen.queryByRole('textbox', { name: 'Year' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /Approximately/ })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'A note about when (optional)' })).toBeDefined();
  });

  it('asks only for a year at year precision, and keeps the precision', async () => {
    const user = userEvent.setup();
    render(<Harness initial={{ precision: 'unknown' }} />);
    await user.click(screen.getByRole('radio', { name: 'Year' }));
    expect(screen.queryByRole('button', { name: /Month/ })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Day' })).toBeNull();
    await user.type(screen.getByRole('textbox', { name: 'Year' }), '1994');
    expect(latest).toMatchObject({ precision: 'year', year: 1994 });
    expect(latest.month ?? null).toBeNull();
    expect(latest.day ?? null).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: /Approximately/ }));
    expect(latest).toMatchObject({ precision: 'year', year: 1994, approximate: true });
  });

  it('asks for year, month and day for an exact day', async () => {
    const user = userEvent.setup();
    render(<Harness initial={{ precision: 'unknown' }} />);
    await user.click(screen.getByRole('radio', { name: 'Exact day' }));
    expect(screen.getByRole('textbox', { name: 'Year' })).toBeDefined();
    expect(screen.getByRole('button', { name: /Month/ })).toBeDefined();
    expect(screen.getByRole('textbox', { name: 'Day' })).toBeDefined();
  });

  it('offers a decade list and a period with two dates', async () => {
    const user = userEvent.setup();
    render(<Harness initial={{ precision: 'unknown' }} />);
    await user.click(screen.getByRole('radio', { name: 'Decade' }));
    expect(screen.getByRole('button', { name: /Decade/ })).toBeDefined();
    await user.click(screen.getByRole('radio', { name: 'A period' }));
    expect(screen.getByLabelText('From')).toBeDefined();
    expect(screen.getByLabelText('To')).toBeDefined();
  });

  it('shows field errors next to the field they belong to', () => {
    render(<Harness initial={{ precision: 'year', year: 3000 }} />);
    expect(screen.getByText('Enter a year between 1000 and 2026.')).toBeDefined();
  });
});
