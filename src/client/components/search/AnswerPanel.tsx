// A grounded answer (Req 23, 30.2, 31.4): labeled as an AI summary or as matching memories without
// AI, every sentence with citation chips, inferred sentences tagged, and every source listed below.
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { BookOpenCheck, CircleSlash, Search, Sparkles } from 'lucide-react';
import type { AnswerDto, AnswerSourceDto } from '#shared/api-types.ts';
import { KIND_LABELS } from '#shared/vocab.ts';
import { dateLabel } from '../../lib/format.ts';
import { cn } from '../ui/cn.ts';
import { InferenceTag, ProvenanceBadge } from '../memory/Provenance.tsx';

export function memoryLink(source: Pick<AnswerSourceDto, 'memoryId' | 'excerpt'>): string {
  const match = source.excerpt.trim().slice(0, 240);
  return `/memories/${source.memoryId}${match ? `?match=${encodeURIComponent(match)}` : ''}`;
}

export function answerHeading(answer: AnswerDto): { text: string; icon: ReactNode } {
  switch (answer.mode) {
    case 'ai': {
      const cited = new Set(answer.sentences.flatMap((s) => s.citations)).size || answer.sources.length;
      return { text: `AI summary of ${cited} ${cited === 1 ? 'memory' : 'memories'}`, icon: <Sparkles aria-hidden="true" className="size-4" /> };
    }
    case 'extractive':
      return { text: 'Matching memories (no AI)', icon: <Search aria-hidden="true" className="size-4" /> };
    case 'insufficient':
      return { text: 'Not enough in your archive to answer', icon: <CircleSlash aria-hidden="true" className="size-4" /> };
    case 'refusal':
      return { text: 'Echoes doesn’t speak as other people', icon: <BookOpenCheck aria-hidden="true" className="size-4" /> };
  }
}

function CitationChip({ label, source, dark }: { label: string; source: AnswerSourceDto | undefined; dark: boolean }) {
  if (!source) return null;
  return (
    <Link
      to={memoryLink(source)}
      aria-label={`Source ${label}: ${source.title}`}
      title={source.title}
      className={cn(
        'mx-0.5 inline-flex min-h-7 min-w-9 items-center justify-center rounded-full px-2 align-baseline font-mono text-xs font-medium no-underline outline-none focus-visible:outline-2 focus-visible:outline-offset-2',
        dark ? 'bg-midnight-800 text-gold-300 hover:bg-midnight-900 focus-visible:outline-gold-300' : 'bg-parchment-200 text-ink-900 hover:bg-parchment-300 focus-visible:outline-amber-700',
      )}
    >
      {label}
    </Link>
  );
}

export function SourceList({ sources, dark = false, heading = 'Sources' }: { sources: readonly AnswerSourceDto[]; dark?: boolean; heading?: string }) {
  if (sources.length === 0) return null;
  return (
    <div>
      <h3 className={cn('mb-2 font-mono text-xs uppercase tracking-[0.14em]', dark ? 'text-mist-300' : 'text-ink-700')}>{heading}</h3>
      <ol className="space-y-2">
        {sources.map((s) => (
          <li key={s.label} className={cn('rounded-card border p-3', dark ? 'border-midnight-800 bg-midnight-900' : 'border-parchment-300 bg-ivory-50')}>
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className={cn('font-mono text-xs font-medium', dark ? 'text-gold-300' : 'text-amber-700')}>{s.label}</span>
              <Link to={memoryLink(s)} className={cn('font-display text-base underline-offset-4 outline-none hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2', dark ? 'text-ivory-100 focus-visible:outline-gold-300' : 'text-ink-900 focus-visible:outline-amber-700')}>
                {s.title}
              </Link>
              <span className={cn('text-sm', dark ? 'text-mist-300' : 'text-ink-700')}>
                {KIND_LABELS[s.kind]} · {dateLabel(s.date)}
              </span>
            </div>
            {s.excerpt && <p className={cn('mt-1 font-display text-base italic leading-relaxed', dark ? 'text-ivory-100' : 'text-ink-700')}>“{s.excerpt}”</p>}
            <div className="mt-2 flex flex-wrap gap-1.5">
              {s.provenance.map((p) => (
                <ProvenanceBadge key={p} provenance={p} />
              ))}
            </div>
            {s.reasons.length > 0 && <p className={cn('mt-1 text-sm', dark ? 'text-mist-300' : 'text-ink-700')}>Why it’s here: {s.reasons.join('; ')}</p>}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function AnswerPanel({ answer, dark = false, onFollowUp, showSources = true }: { answer: AnswerDto; dark?: boolean; onFollowUp?: (question: string) => void; showSources?: boolean }) {
  const byLabel = new Map(answer.sources.map((s) => [s.label, s]));
  const heading = answerHeading(answer);
  const listed = answer.mode !== 'ai';
  return (
    <div className="space-y-4">
      <p className={cn('inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-semibold', answer.mode === 'ai' ? (dark ? 'border border-gold-300 text-gold-300' : 'border border-info-700 bg-ivory-50 text-info-700') : dark ? 'bg-midnight-800 text-mist-300' : 'bg-parchment-200 text-ink-900')}>
        {heading.icon}
        {heading.text}
      </p>
      {answer.mode === 'ai' && answer.provider && (
        <p className={cn('text-sm', dark ? 'text-mist-300' : 'text-ink-700')}>
          Written by {answer.provider}
          {answer.model ? ` (${answer.model})` : ''} from the excerpts listed below. Each sentence links to its source; check them before relying on it.
        </p>
      )}
      {answer.lead && <p className={cn('text-lg', dark ? 'text-ivory-100' : 'text-ink-900')}>{answer.lead}</p>}
      {answer.sentences.length > 0 &&
        (listed ? (
          <ul className={cn('space-y-2 text-base leading-relaxed', dark ? 'text-ivory-100' : 'text-ink-900')}>
            {answer.sentences.map((s, i) => (
              <li key={i}>
                {s.text}
                {s.basis === 'inferred' && <InferenceTag />}
                {s.citations.map((c) => (
                  <CitationChip key={c} label={c} source={byLabel.get(c)} dark={dark} />
                ))}
              </li>
            ))}
          </ul>
        ) : (
          <p className={cn('font-display text-lg leading-relaxed', dark ? 'text-ivory-100' : 'text-ink-900')}>
            {answer.sentences.map((s, i) => (
              <span key={i}>
                {s.text}
                {s.basis === 'inferred' && <InferenceTag />}
                {s.citations.map((c) => (
                  <CitationChip key={c} label={c} source={byLabel.get(c)} dark={dark} />
                ))}{' '}
              </span>
            ))}
          </p>
        ))}
      {answer.notice && <p className={cn('text-base', dark ? 'text-mist-300' : 'text-ink-700')}>{answer.notice}</p>}
      {showSources && <SourceList sources={answer.sources} dark={dark} heading={answer.mode === 'refusal' ? 'Their saved memories and words' : 'Sources'} />}
      {onFollowUp && answer.followUps.length > 0 && (
        <div>
          <h3 className={cn('mb-2 font-mono text-xs uppercase tracking-[0.14em]', dark ? 'text-mist-300' : 'text-ink-700')}>You could also ask</h3>
          <div className="flex flex-wrap gap-2">
            {answer.followUps.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onFollowUp(q)}
                className={cn(
                  'min-h-11 rounded-full border px-4 text-left text-sm font-semibold outline-none focus-visible:outline-2 focus-visible:outline-offset-2',
                  dark ? 'border-mist-300 text-ivory-100 hover:bg-midnight-800 focus-visible:outline-gold-300' : 'border-ink-500 bg-ivory-50 text-ink-900 hover:bg-parchment-200 focus-visible:outline-amber-700',
                )}
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
