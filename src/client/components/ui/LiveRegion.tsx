// Screen-reader announcements for asynchronous changes (Req 47.8) and on-screen toasts. Toasts that
// hold an action stay until dismissed (design-system.md).
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { IconButton } from './Button.tsx';
import { cn } from './cn.ts';

interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'danger';
  action?: { label: string; onAction: () => void } | undefined;
}

interface Announcer {
  /** Polite screen-reader announcement only. */
  announce: (message: string) => void;
  /** Visible toast, also announced. */
  toast: (message: string, opts?: { tone?: Toast['tone']; action?: Toast['action'] }) => void;
}

const AnnouncerContext = createContext<Announcer>({ announce: () => undefined, toast: () => undefined });

export function useAnnouncer(): Announcer {
  return useContext(AnnouncerContext);
}

export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const counter = useRef(0);

  const announce = useCallback((text: string) => {
    // Clearing first makes repeated identical messages announce again.
    setMessage('');
    requestAnimationFrame(() => setMessage(text));
  }, []);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const toast = useCallback<Announcer['toast']>(
    (text, opts = {}) => {
      const id = ++counter.current;
      setToasts((t) => [...t.slice(-3), { id, message: text, tone: opts.tone ?? 'success', action: opts.action }]);
      announce(text);
      if (!opts.action) setTimeout(() => dismiss(id), 6_000);
    },
    [announce, dismiss],
  );

  const value = useMemo(() => ({ announce, toast }), [announce, toast]);
  return (
    <AnnouncerContext.Provider value={value}>
      {children}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {message}
      </div>
      <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6 md:items-end">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cn(
              'pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-card px-4 py-3 text-base shadow-lifted',
              t.tone === 'danger' ? 'bg-danger-700 text-ivory-50' : t.tone === 'info' ? 'bg-midnight-900 text-ivory-100' : 'bg-ink-900 text-ivory-50',
            )}
          >
            <span className="flex-1">{t.message}</span>
            {t.action && (
              <button
                type="button"
                className="min-h-11 rounded-input px-3 font-semibold text-gold-300 underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-gold-300"
                onClick={() => {
                  t.action?.onAction();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
            <IconButton label="Dismiss" icon={<X className="size-4" />} onPress={() => dismiss(t.id)} variant="plain" />
          </div>
        ))}
      </div>
    </AnnouncerContext.Provider>
  );
}
