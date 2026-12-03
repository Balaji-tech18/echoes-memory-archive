// A storybook laid out in the same order as its PDF (Req 37.2, 38.1–38.2): cover, dedication,
// contents, entries, closing page. Used for the owner's preview and for share recipients.
import type { ReactNode } from 'react';
import { PROVENANCE_LABELS, type Provenance } from '#shared/vocab.ts';
import { cn } from '../ui/cn.ts';
import { AudioPlayer } from '../audio/AudioPlayer.tsx';
import { VideoView } from '../memory/MediaViews.tsx';
import { ProvenanceBadge } from '../memory/Provenance.tsx';

export interface BookEntry {
  id: string;
  title: string;
  dateLabel: string;
  text: string;
  textProvenance: Provenance;
  bridgeText: string;
  bridgeProvenance: Provenance | null;
  quote: string | null;
  photos: { id: string; src: string; alt: string; caption: string }[];
  recordings: { id: string; src: string; durationMs: number | null }[];
  videos?: { id: string; src: string }[];
  isSample: boolean;
}

export interface BookModel {
  title: string;
  subtitle: string;
  dedication: string;
  introduction: string;
  introductionProvenance: Provenance | null;
  closing: string;
  coverSrc: string | null;
  byline: string | null;
  entries: BookEntry[];
}

const AI: readonly Provenance[] = ['ai_draft', 'ai_assisted', 'ai_assisted_edited'];

function Page({ children, className, label }: { children: ReactNode; className?: string; label: string }) {
  return (
    <section aria-label={label} className={cn('paper mx-auto w-full max-w-[44rem] rounded-card border border-parchment-300 px-6 py-10 shadow-soft sm:px-12 sm:py-14', className)}>
      {children}
    </section>
  );
}

export function BookView({ book, footer }: { book: BookModel; footer?: string }) {
  return (
    <div className="space-y-8">
      <Page label="Cover" className="text-center">
        {book.coverSrc && (
          <div className="photo-mount mx-auto mb-8 max-w-sm bg-ivory-50 p-3 shadow-soft">
            <img src={book.coverSrc} alt="" className="w-full rounded-photo object-cover" />
          </div>
        )}
        <h2 className="font-display text-3xl text-ink-900">{book.title}</h2>
        {book.subtitle && <p className="mt-3 font-display text-xl italic text-ink-700">{book.subtitle}</p>}
        {book.byline && <p className="mt-6 font-mono text-xs uppercase tracking-[0.16em] text-ink-700">{book.byline}</p>}
      </Page>

      {book.dedication && (
        <Page label="Dedication" className="flex min-h-64 items-center justify-center text-center">
          <p className="whitespace-pre-wrap font-display text-xl italic text-ink-900">{book.dedication}</p>
        </Page>
      )}

      <Page label="Contents">
        <h2 className="mb-6 font-display text-2xl text-ink-900">Contents</h2>
        <ol className="space-y-2">
          {book.introduction && <li className="font-display text-lg text-ink-900">Introduction</li>}
          {book.entries.map((e, i) => (
            <li key={e.id} className="flex items-baseline gap-3 font-display text-lg text-ink-900">
              <span className="font-mono text-sm text-ink-700">{i + 1}.</span>
              <span className="flex-1">{e.title}</span>
              <span className="text-sm text-ink-700">{e.dateLabel}</span>
            </li>
          ))}
        </ol>
      </Page>

      {book.introduction && (
        <Page label="Introduction">
          <h2 className="mb-4 font-display text-2xl text-ink-900">Introduction</h2>
          {book.introductionProvenance && (
            <div className="mb-4">
              <ProvenanceBadge provenance={book.introductionProvenance} long />
            </div>
          )}
          <p className="whitespace-pre-wrap font-display text-lg leading-relaxed text-ink-900">{book.introduction}</p>
        </Page>
      )}

      {book.entries.map((e, i) => (
        <Page key={e.id} label={`Entry ${i + 1}: ${e.title}`}>
          {e.bridgeText && (
            <div className="mb-8 border-l-2 border-parchment-300 pl-4">
              <p className="whitespace-pre-wrap font-display text-base italic leading-relaxed text-ink-700">{e.bridgeText}</p>
              {e.bridgeProvenance && (
                <div className="mt-2">
                  <ProvenanceBadge provenance={e.bridgeProvenance} />
                </div>
              )}
            </div>
          )}
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-amber-700">
            {i + 1} · {e.dateLabel}
          </p>
          <h2 className="mt-2 font-display text-2xl text-ink-900">{e.title}</h2>
          {e.isSample && (
            <div className="mt-2">
              <ProvenanceBadge provenance="sample" />
            </div>
          )}
          {e.photos.map((p) => (
            <figure key={p.id} className="photo-mount my-6 bg-ivory-50 p-3 shadow-soft">
              <img src={p.src} alt={p.alt || `Photograph in “${e.title}”`} loading="lazy" className="w-full rounded-photo object-contain" />
              {p.caption && <figcaption className="mt-2 text-center font-display text-base italic text-ink-700">{p.caption}</figcaption>}
            </figure>
          ))}
          {e.recordings.map((r) => (
            <div key={r.id} className="my-6">
              <AudioPlayer src={r.src} title={e.title} durationMs={r.durationMs} peaks={null} label={`Recording: ${e.title}`} />
            </div>
          ))}
          {(e.videos ?? []).map((v) => (
            <div key={v.id} className="my-6">
              <VideoView src={v.src} title={e.title} />
            </div>
          ))}
          {e.text && <p className="mt-6 whitespace-pre-wrap font-display text-lg leading-relaxed text-ink-900">{e.text}</p>}
          {e.quote && (
            <blockquote className="my-6 border-l-4 border-amber-700 pl-4 font-display text-xl italic text-ink-900">
              “{e.quote}”
            </blockquote>
          )}
          {AI.includes(e.textProvenance) && <p className="mt-6 text-sm text-ink-700">Provenance: {PROVENANCE_LABELS[e.textProvenance]}.</p>}
        </Page>
      ))}

      <Page label="Closing" className="text-center">
        {book.closing && <p className="whitespace-pre-wrap font-display text-lg italic text-ink-900">{book.closing}</p>}
        {footer && <p className="mt-8 text-sm text-ink-700">{footer}</p>}
      </Page>
    </div>
  );
}
