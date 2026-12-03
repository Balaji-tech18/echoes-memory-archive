// A memory card (Req 9.1) with the quiet Resurrection motifs from design-system.md: photo mounts
// that warm from sepia to color, cassette-label voice cards, parchment letters.
import { Link } from 'react-aria-components';
import { CircleAlert, Users } from 'lucide-react';
import type { MemorySummaryDto } from '#shared/api-types.ts';
import { CATEGORY_LABELS, KIND_LABELS } from '#shared/vocab.ts';
import { mediaUrl } from '../../api/client.ts';
import { dateLabelShort, formatDuration } from '../../lib/format.ts';
import { cn } from '../ui/cn.ts';
import { Badge } from '../ui/Feedback.tsx';
import { Checkbox } from '../ui/Field.tsx';
import { KindIcon } from './KindIcon.tsx';
import { ProvenanceBadge } from './Provenance.tsx';

export function CassetteLabel({ memory, side = 'A' }: { memory: Pick<MemorySummaryDto, 'date' | 'cover'>; side?: string }) {
  const year = memory.date.start ? (memory.date.precision === 'decade' ? `${memory.date.start.slice(0, 3)}0s` : memory.date.start.slice(0, 4)) : 'UNDATED';
  return (
    <span className="font-mono text-xs uppercase tracking-[0.18em] text-ink-700">
      Side {side} · {year} · {formatDuration(memory.cover?.durationMs)}
    </span>
  );
}

export function Reels({ spinning = false, className }: { spinning?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 120 40" aria-hidden="true" className={className}>
      <rect x="1" y="1" width="118" height="38" rx="6" fill="none" stroke="currentColor" strokeWidth="2" />
      {[34, 86].map((cx) => (
        <g key={cx} className={spinning ? 'reel-spin' : undefined} style={{ transformOrigin: `${cx}px 20px` }}>
          <circle cx={cx} cy="20" r="11" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d={`M${cx} 9v6M${cx} 25v6M${cx - 11} 20h6M${cx + 5} 20h6`} stroke="currentColor" strokeWidth="2" />
        </g>
      ))}
      <path d="M45 20h30" stroke="currentColor" strokeWidth="2" strokeDasharray="3 3" />
    </svg>
  );
}

function Cover({ memory }: { memory: MemorySummaryDto }) {
  const c = memory.cover;
  if (c?.mediaType === 'image' && c.hasThumb) {
    return (
      <div className="photo-mount relative m-3 mb-0 bg-ivory-50 p-2 shadow-soft">
        <img src={mediaUrl(c.assetId, 'thumb')} alt={c.altText} loading="lazy" decoding="async" className="restore aspect-[4/3] w-full rounded-photo object-cover" />
      </div>
    );
  }
  if (memory.kind === 'voice' || c?.mediaType === 'audio') {
    return (
      <div className="m-3 mb-0 rounded-input bg-midnight-900 px-4 py-5 text-gold-300">
        <div className="rounded-sm bg-chapter-amber px-3 py-2">
          <CassetteLabel memory={memory} />
        </div>
        <Reels className="mx-auto mt-4 h-10 w-32 text-mist-300" />
      </div>
    );
  }
  if (memory.kind === 'letter') {
    return (
      <div className="deckled m-3 mb-0 bg-parchment-200 px-5 pb-4 pt-6">
        <p className="line-clamp-4 font-display text-base italic leading-relaxed text-ink-700">{memory.excerpt || 'A letter'}</p>
      </div>
    );
  }
  return (
    <div className="m-3 mb-0 flex aspect-[5/2] items-center justify-center rounded-input bg-parchment-200 text-amber-700">
      <KindIcon kind={memory.kind} className="size-10" />
    </div>
  );
}

export interface MemoryCardProps {
  memory: MemorySummaryDto;
  selectable?: boolean;
  selected?: boolean;
  onSelectedChange?: (selected: boolean) => void;
  href?: string;
  compact?: boolean;
}

export function MemoryCard({ memory, selectable = false, selected = false, onSelectedChange, href, compact = false }: MemoryCardProps) {
  const to = href ?? `/memories/${memory.id}`;
  return (
    <article className={cn('memory-card group relative flex flex-col overflow-hidden rounded-card border border-parchment-300 bg-parchment-100 shadow-soft transition-shadow focus-within:shadow-lifted hover:shadow-lifted', selected && 'ring-2 ring-amber-700')}>
      {!compact && <Cover memory={memory} />}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <p className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.12em] text-ink-700">
          <KindIcon kind={memory.kind} className="size-4 text-amber-700" />
          <span>{KIND_LABELS[memory.kind]}</span>
          <span aria-hidden="true">·</span>
          <span>{dateLabelShort(memory.date)}</span>
        </p>
        <h3 className="font-display text-lg leading-snug text-ink-900">
          <Link href={to} className="outline-none after:absolute after:inset-0 after:content-[''] data-focus-visible:underline data-hovered:underline">
            {memory.title}
          </Link>
        </h3>
        {memory.kind !== 'letter' && memory.excerpt && !compact && <p className="line-clamp-2 text-sm text-ink-700">{memory.excerpt}</p>}
        <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
          <Badge>{CATEGORY_LABELS[memory.category]}</Badge>
          {memory.needsAttention && (
            <Badge tone="danger" icon={<CircleAlert />}>
              Needs attention
            </Badge>
          )}
          {memory.provenance
            .filter((p) => p === 'sample' || p === 'ai_draft' || p === 'ai_assisted' || p === 'ai_assisted_edited')
            .map((p) => (
              <ProvenanceBadge key={p} provenance={p} />
            ))}
          {memory.people.length > 0 && (
            <Badge icon={<Users />} tone="neutral">
              {memory.people
                .slice(0, 2)
                .map((p) => p.name)
                .join(', ')}
              {memory.people.length > 2 ? ` +${memory.people.length - 2}` : ''}
            </Badge>
          )}
        </div>
      </div>
      {selectable && (
        <div className="relative z-10 border-t border-parchment-300 bg-ivory-50 px-4">
          <Checkbox isSelected={selected} onChange={(v) => onSelectedChange?.(v)}>
            Select “{memory.title}”
          </Checkbox>
        </div>
      )}
    </article>
  );
}
