// Answer labels and citations (Req 23.4–23.6, 31.2, 31.4): every answer says whether AI wrote it,
// inferred sentences are tagged, and every citation chip opens its source memory.
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { AnswerDto, AnswerSourceDto } from '#shared/api-types.ts';
import { AnswerPanel } from './AnswerPanel.tsx';

const source = (label: string, title: string): AnswerSourceDto => ({
  label,
  memoryId: `00000000-0000-4000-8000-00000000000${label.slice(1)}`,
  title,
  date: { precision: 'year', start: '1994-01-01', end: '1994-12-31', approximate: false, note: null },
  kind: 'voice',
  excerpt: 'Let the string go slowly.',
  provenance: ['original_recording', 'machine_transcript'],
  reasons: ['Linked to Grandpa Ravi'],
});

const base: AnswerDto = { mode: 'ai', sentences: [], sources: [source('M1', 'Kites on Marina Beach'), source('M2', 'The black bicycle')], notice: null, followUps: [], provider: 'Groq', model: 'openai/gpt-oss-120b' };

const show = (answer: AnswerDto) =>
  render(
    <MemoryRouter>
      <AnswerPanel answer={answer} />
    </MemoryRouter>,
  );

describe('AnswerPanel', () => {
  it('labels an AI answer with the number of memories it cites and the provider', () => {
    show({
      ...base,
      sentences: [
        { text: 'Your grandfather taught you to fly kites on Marina Beach.', citations: ['M1'], basis: 'stated' },
        { text: 'He seems to have been patient.', citations: ['M1', 'M2'], basis: 'inferred' },
      ],
    });
    expect(screen.getByText('AI summary of 2 memories')).toBeDefined();
    expect(screen.getByText(/Written by Groq \(openai\/gpt-oss-120b\)/)).toBeDefined();
    expect(screen.getAllByText('Inference')).toHaveLength(1);
    const chip = screen.getAllByRole('link', { name: 'Source M1: Kites on Marina Beach' })[0];
    expect(chip?.getAttribute('href')).toBe('/memories/00000000-0000-4000-8000-000000000001?match=Let%20the%20string%20go%20slowly.');
    const sources = screen.getByRole('heading', { name: 'Sources' }).parentElement;
    expect(within(sources as HTMLElement).getByRole('link', { name: 'The black bicycle' })).toBeDefined();
    expect(within(sources as HTMLElement).getAllByText('Machine transcript').length).toBeGreaterThan(0);
  });

  it('labels answers made without AI', () => {
    show({ ...base, mode: 'extractive', sentences: [{ text: 'I found 2 memories that may answer this.', citations: ['M1'], basis: 'stated' }], provider: null, model: null });
    expect(screen.getByText('Matching memories (no AI)')).toBeDefined();
    expect(screen.queryByText(/AI summary/)).toBeNull();
    expect(screen.queryByText(/Written by/)).toBeNull();
  });

  it('says plainly when the archive does not hold the answer', () => {
    show({ ...base, mode: 'insufficient', sources: [], notice: 'Your archive doesn’t contain enough information to answer this. I looked for “the moon landing”.', provider: null, model: null });
    expect(screen.getByText('Not enough in your archive to answer')).toBeDefined();
    expect(screen.getByText(/I looked for “the moon landing”/)).toBeDefined();
  });

  it('shows a refusal to impersonate with the person’s own saved words', () => {
    show({ ...base, mode: 'refusal', lead: 'Echoes doesn’t speak as Grandpa Ravi or anyone else. Here is what you saved about him, in his own words.', sentences: [{ text: '“Let the string go slowly.” — Kites on Marina Beach, 1994', citations: ['M1'], basis: 'stated' }] });
    expect(screen.getByText('Echoes doesn’t speak as other people')).toBeDefined();
    expect(screen.getByRole('heading', { name: 'Their saved memories and words' })).toBeDefined();
  });
});
