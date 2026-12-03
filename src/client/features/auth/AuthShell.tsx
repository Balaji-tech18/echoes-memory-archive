import type { ReactNode } from 'react';
import { EchoMark } from '../../components/ui/Feedback.tsx';

export function AuthShell({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-ivory-50 md:flex-row">
      <aside className="theme-dark flex flex-col justify-between bg-midnight-950 px-8 py-8 md:w-[40%] md:py-12">
        <a href="/" className="flex items-center gap-3 text-ivory-100 outline-none focus-visible:outline-2 focus-visible:outline-gold-300">
          <EchoMark className="size-9 text-gold-300" />
          <span className="font-display text-xl">Echoes</span>
        </a>
        <p className="mt-8 hidden max-w-sm font-display text-2xl leading-snug text-ivory-100 md:block">Every voice has a story. Every photograph holds a moment. Every memory deserves to be preserved.</p>
        <p className="mt-8 hidden text-sm text-mist-300 md:block">Private by default. Your memories are never used to train AI.</p>
      </aside>
      <main id="main" className="flex flex-1 items-center justify-center px-6 py-10">
        <div className="w-full max-w-md">
          <h1 className="font-display text-2xl text-ink-900">{title}</h1>
          <div className="mt-6">{children}</div>
          {footer && <div className="mt-8 text-base text-ink-700">{footer}</div>}
        </div>
      </main>
    </div>
  );
}
