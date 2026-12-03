// Status and feedback primitives: badges, notices, empty states, skeletons, progress.
import type { ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { ProgressBar as AriaProgressBar, Label } from 'react-aria-components';
import { cn } from './cn.ts';

export function Badge({ children, tone = 'neutral', icon, className }: { children: ReactNode; tone?: 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'gold' | 'dark'; icon?: ReactNode; className?: string }) {
  const tones = {
    neutral: 'bg-parchment-200 text-ink-900',
    info: 'border border-info-700 bg-ivory-50 text-info-700',
    success: 'bg-[#e3eddf] text-success-700',
    warning: 'bg-chapter-amber text-ink-900',
    danger: 'bg-[#f6e0dd] text-danger-700',
    gold: 'bg-gold-300 text-ink-900',
    dark: 'bg-midnight-800 text-gold-300',
  } as const;
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold leading-6', tones[tone], className)}>
      {icon && <span aria-hidden="true" className="shrink-0 [&>svg]:size-3.5">{icon}</span>}
      <span className="truncate">{children}</span>
    </span>
  );
}

export function Notice({ tone = 'info', title, children, action, className }: { tone?: 'info' | 'success' | 'warning' | 'danger'; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  const style = {
    info: 'border-info-700/40 bg-[#eef3f5] text-ink-900',
    success: 'border-success-700/40 bg-[#edf3ea] text-ink-900',
    warning: 'border-amber-700/40 bg-chapter-amber text-ink-900',
    danger: 'border-danger-700/50 bg-[#f8e8e5] text-ink-900',
  }[tone];
  const Icon = { info: Info, success: CircleCheck, warning: TriangleAlert, danger: CircleAlert }[tone];
  const iconColor = { info: 'text-info-700', success: 'text-success-700', warning: 'text-amber-700', danger: 'text-danger-700' }[tone];
  return (
    <div className={cn('flex flex-col gap-3 rounded-card border p-4 sm:flex-row sm:items-start', style, className)}>
      <Icon aria-hidden="true" className={cn('size-5 shrink-0', iconColor)} />
      <div className="min-w-0 flex-1 space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-base text-ink-700">{children}</div>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** Every list has an empty state: a small illustration, one warm sentence, one primary action. */
export function EmptyState({ title, children, action, illustration }: { title: ReactNode; children?: ReactNode; action?: ReactNode; illustration?: ReactNode }) {
  return (
    <div className="flex flex-col items-center rounded-card border border-dashed border-parchment-300 bg-parchment-100/60 px-6 py-12 text-center">
      <div aria-hidden="true" className="mb-4 text-amber-700">
        {illustration ?? <EchoMark className="size-16" />}
      </div>
      <h2 className="font-display text-xl text-ink-900">{title}</h2>
      {children && <div className="mt-2 max-w-prose text-base text-ink-700">{children}</div>}
      {action && <div className="mt-6 flex flex-wrap justify-center gap-3">{action}</div>}
    </div>
  );
}

export function Skeleton({ className, dark = false }: { className?: string; dark?: boolean }) {
  return <div aria-hidden="true" className={cn('animate-pulse rounded-card', dark ? 'bg-midnight-800' : 'bg-parchment-200', className)} />;
}

export function CardSkeletonGrid({ count = 6 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading" className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="space-y-3 rounded-card bg-parchment-100 p-4">
          <Skeleton className="h-40" />
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      ))}
    </div>
  );
}

export function ProgressBar({ label, value, className, tone = 'amber' }: { label: string; value: number; className?: string; tone?: 'amber' | 'danger' | 'success' }) {
  return (
    <AriaProgressBar value={value} minValue={0} maxValue={100} className={cn('flex flex-col gap-1', className)}>
      {({ percentage, valueText }) => (
        <>
          <div className="flex justify-between gap-2 text-sm text-ink-700">
            <Label>{label}</Label>
            <span>{valueText}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-parchment-200">
            <div className={cn('h-full rounded-full transition-[width]', tone === 'danger' ? 'bg-danger-700' : tone === 'success' ? 'bg-success-700' : 'bg-amber-700')} style={{ width: `${percentage ?? 0}%` }} />
          </div>
        </>
      )}
    </AriaProgressBar>
  );
}

/** The brand mark: concentric arcs, like a sound wave or ripples (design-system.md, Echo rings). */
export function EchoMark({ className, animated = false }: { className?: string; animated?: boolean }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round">
      <circle cx="32" cy="32" r="5" fill="currentColor" stroke="none" />
      <path d="M22 22a14 14 0 0 0 0 20M42 22a14 14 0 0 1 0 20" strokeWidth="3.5" className={animated ? 'echo-ring echo-ring-1' : undefined} />
      <path d="M15 15a24 24 0 0 0 0 34M49 15a24 24 0 0 1 0 34" strokeWidth="3" opacity="0.7" className={animated ? 'echo-ring echo-ring-2' : undefined} />
      <path d="M8 8a34 34 0 0 0 0 48M56 8a34 34 0 0 1 0 48" strokeWidth="2.5" opacity="0.4" className={animated ? 'echo-ring echo-ring-3' : undefined} />
    </svg>
  );
}

export function PageHeader({ title, eyebrow, description, actions }: { title: ReactNode; eyebrow?: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="max-w-3xl">
        {eyebrow && <p className="mb-2 font-mono text-xs uppercase tracking-[0.14em] text-amber-700">{eyebrow}</p>}
        <h1 className="font-display text-2xl text-ink-900 md:text-3xl">{title}</h1>
        {description && <div className="mt-2 text-lg text-ink-700">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-3">{actions}</div>}
    </header>
  );
}
