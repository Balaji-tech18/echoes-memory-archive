import { useEffect, useRef, useState } from 'react';

export function useDocumentTitle(title: string): void {
  useEffect(() => {
    document.title = title ? `${title} · Echoes` : 'Echoes — A Living Memory Archive';
  }, [title]);
}

/** Saves an unsent draft to session storage every few seconds and offers it back after a reload (Req 6.2). */
export function useSessionDraft<T>(key: string, value: T, intervalMs = 5_000): { restorable: T | null; clear: () => void; dismiss: () => void } {
  const storageKey = `echoes-draft:${key}`;
  const [restorable, setRestorable] = useState<T | null>(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  });
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  });
  useEffect(() => {
    const id = setInterval(() => {
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(latest.current));
      } catch {
        // Storage can be full or disabled; drafts are a convenience.
      }
    }, intervalMs);
    return () => clearInterval(id);
  }, [storageKey, intervalMs]);
  return {
    restorable,
    clear: () => {
      sessionStorage.removeItem(storageKey);
      setRestorable(null);
    },
    dismiss: () => setRestorable(null),
  };
}

export function clearAllDrafts(): void {
  for (let i = sessionStorage.length - 1; i >= 0; i--) {
    const k = sessionStorage.key(i);
    if (k?.startsWith('echoes-draft:')) sessionStorage.removeItem(k);
  }
}

/** The current time, read once when the component mounts and refreshed every minute. */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}
