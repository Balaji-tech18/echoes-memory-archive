// Landing page (Req 44): the problem, how Echoes works, the privacy promises, and the Resurrection
// idea told through the formats that faded. Light on JavaScript: no data components beyond the
// session and capability checks.
import { useState } from 'react';
import { ArrowRight, BookOpen, Lock, MessagesSquare, Mic, Search, ShieldCheck, Sparkles } from 'lucide-react';
import { api } from '../../api/client.ts';
import { useCapabilities, useSession } from '../../api/queries.ts';
import { ButtonLink, Button } from '../../components/ui/Button.tsx';
import { EchoMark } from '../../components/ui/Feedback.tsx';
import { useDocumentTitle } from '../../lib/hooks.ts';

const FORMATS = [
  {
    then: 'Cassette voice diaries',
    problem: 'Tapes stretch, demagnetize and wait for a player nobody owns any more.',
    now: 'Record in the browser. Echoes keeps your voice, writes a transcript, and drafts a readable story you approve.',
    art: (
      <svg viewBox="0 0 120 80" aria-hidden="true" className="h-20 w-28">
        <rect x="4" y="8" width="112" height="64" rx="8" fill="#27211C" stroke="#E8C77A" strokeWidth="2" />
        <rect x="16" y="16" width="88" height="20" rx="3" fill="#F6E7C8" />
        <text x="60" y="30" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="8" fill="#4A4038">
          SIDE A · 1987
        </text>
        <circle cx="38" cy="52" r="10" fill="none" stroke="#C9BBA8" strokeWidth="2" />
        <circle cx="82" cy="52" r="10" fill="none" stroke="#C9BBA8" strokeWidth="2" />
        <path d="M48 52h24" stroke="#C9BBA8" strokeWidth="2" strokeDasharray="3 3" />
      </svg>
    ),
  },
  {
    then: 'Answering-machine tapes',
    problem: 'The last message from someone you love, on a micro-cassette in a drawer.',
    now: 'Upload the recording, keep it safe, and find it again by asking “the message from Amma about rasam”.',
    art: (
      <svg viewBox="0 0 120 80" aria-hidden="true" className="h-20 w-28">
        <rect x="8" y="18" width="104" height="52" rx="10" fill="#27211C" stroke="#E8C77A" strokeWidth="2" />
        <rect x="20" y="28" width="40" height="22" rx="3" fill="#12100E" />
        <circle cx="30" cy="39" r="5" fill="none" stroke="#C9BBA8" strokeWidth="2" />
        <circle cx="50" cy="39" r="5" fill="none" stroke="#C9BBA8" strokeWidth="2" />
        <circle cx="92" cy="34" r="6" fill="#D9A441" />
        <rect x="72" y="50" width="30" height="8" rx="2" fill="#C9BBA8" />
        <path d="M60 10c0 6 8 6 8 0" fill="none" stroke="#C9BBA8" strokeWidth="2" />
      </svg>
    ),
  },
  {
    then: 'Photo albums',
    problem: 'Prints fade, captions get lost, and nobody remembers who stood in the back row.',
    now: 'Photos are kept as originals, shown without hidden location data, and linked to the people and years in them.',
    art: (
      <svg viewBox="0 0 120 80" aria-hidden="true" className="h-20 w-28">
        <rect x="6" y="6" width="108" height="68" rx="4" fill="#F5EEE1" stroke="#E8C77A" strokeWidth="2" />
        <rect x="16" y="16" width="40" height="30" fill="#C9BBA8" />
        <rect x="64" y="24" width="40" height="30" fill="#D8C8AE" />
        <path d="M16 16l8 0-8 8zM104 54l-8 0 8-8z" fill="#8A5A14" />
        <path d="M22 40l8-10 8 8 6-5 8 7" fill="none" stroke="#6B5F55" strokeWidth="2" />
      </svg>
    ),
  },
  {
    then: 'Handwritten letters',
    problem: 'Words that only exist on one fragile page, in handwriting fewer people can read.',
    now: 'Scan the pages, keep the letter whole, and quote it word for word in a storybook for the family.',
    art: (
      <svg viewBox="0 0 120 80" aria-hidden="true" className="h-20 w-28">
        <path d="M10 14h100v58H10z" fill="#F3E6C4" stroke="#E8C77A" strokeWidth="2" />
        <path d="M22 30c10-4 20 4 30 0s20-4 30 0M22 42c12-4 24 4 36 0s18-4 26 0M22 54c8-3 18 3 28 0" fill="none" stroke="#2F5D73" strokeWidth="2" strokeLinecap="round" />
        <path d="M84 62c6-6 14 0 18-6" fill="none" stroke="#2F5D73" strokeWidth="2" />
      </svg>
    ),
  },
];

const STEPS = [
  { icon: Mic, title: 'Preserve', body: 'Record your voice, write a memory, or upload photos, letters, videos and documents. Originals are never changed.' },
  { icon: Sparkles, title: 'Understand', body: 'Spoken memories become transcripts and readable stories in your own words. Every AI suggestion is labeled and waits for your approval.' },
  { icon: Search, title: 'Find', body: 'Ask “When did I first visit Chennai?” and get your own memories back, each with the reason it matched.' },
  { icon: MessagesSquare, title: 'Explore', body: 'Talk with your archive. Echoes answers only from what you saved, cites its sources, and never pretends to be anyone.' },
  { icon: BookOpen, title: 'Pass on', body: 'Gather memories into a storybook, export it as a PDF, and share it only with the people you invite.' },
];

const PROMISES = [
  'Private by default. Nothing is ever public; sharing is by personal invitation only, and you can take it back.',
  'AI is off until you turn it on, one feature at a time, and you can see which service would receive what.',
  'Your memories are never used to train AI models.',
  'Every piece of text says where it came from: your writing, your recording, a machine transcript, or an AI draft you approved.',
  'Export everything in open formats, or delete your account and every file, whenever you choose.',
];

export default function LandingPage() {
  useDocumentTitle('');
  const session = useSession();
  const caps = useCapabilities();
  const [starting, setStarting] = useState(false);
  const [demoError, setDemoError] = useState<string | null>(null);
  const signedIn = !!session.data?.user;

  const startDemo = async () => {
    setStarting(true);
    setDemoError(null);
    try {
      await api('/api/demo/start', { method: 'POST' });
      window.location.assign('/home');
    } catch {
      setDemoError('The demo couldn’t start just now. Please try again in a minute.');
      setStarting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-ivory-50">
      <a href="#main" className="sr-only z-50 rounded-input bg-amber-700 px-4 py-3 font-semibold text-ivory-50 focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        Skip to content
      </a>
      <header className="theme-dark relative overflow-hidden bg-midnight-950">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between px-6 py-5">
          <span className="flex items-center gap-3 text-ivory-100">
            <EchoMark className="size-9 text-gold-300" />
            <span className="font-display text-xl">Echoes</span>
          </span>
          <nav aria-label="Account" className="flex gap-2">
            {signedIn ? (
              <ButtonLink href="/home" variant="dark" size="sm">
                Open your archive
              </ButtonLink>
            ) : (
              <>
                <ButtonLink href="/sign-in" variant="onDark" size="sm" className="whitespace-nowrap">
                  Sign in
                </ButtonLink>
                {/* On phones the hero's own button is the sign-up action, so the header stays on one line. */}
                <span className="hidden sm:block">
                  <ButtonLink href="/sign-up" variant="dark" size="sm" className="whitespace-nowrap">
                    Start your archive
                  </ButtonLink>
                </span>
              </>
            )}
          </nav>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="outline-none">
      <section aria-labelledby="hero-heading" className="theme-dark relative overflow-hidden bg-midnight-950">
        <div className="mx-auto grid max-w-[1200px] items-center gap-10 px-6 pb-20 pt-10 md:grid-cols-[1.2fr_1fr] md:pb-28 md:pt-16">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-gold-300">A living memory archive</p>
            <h1 id="hero-heading" className="mt-4 font-display text-[2.5rem] leading-[1.05] text-ivory-100 sm:text-6xl">
              Technology changes. <span className="text-gold-300">Memories shouldn’t disappear with it.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg text-mist-300">
              The voices on old cassettes, the faces in albums, the letters in a shoebox: Echoes brings them back. Preserve them, understand them, find them again, and pass them on, privately.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {!signedIn && (
                <ButtonLink href="/sign-up" variant="dark" size="lg" icon={<ArrowRight aria-hidden="true" className="size-5" />}>
                  Start your archive
                </ButtonLink>
              )}
              {caps.data?.demoSandbox && !signedIn && (
                <Button variant="onDark" size="lg" onPress={() => void startDemo()} isDisabled={starting}>
                  {starting ? 'Preparing a sample archive…' : 'Explore a demo archive'}
                </Button>
              )}
            </div>
            {demoError && <p className="mt-3 text-sm text-gold-300">{demoError}</p>}
            {caps.data?.demoSandbox && !signedIn && <p className="mt-3 text-sm text-mist-300">The demo creates a private sample archive just for you. It is deleted after 24 hours.</p>}
          </div>
          <div className="relative mx-auto aspect-square w-full max-w-sm text-gold-300" aria-hidden="true">
            <EchoMark animated className="absolute inset-0 size-full" />
          </div>
        </div>
      </section>

      <section aria-labelledby="faded" className="mx-auto max-w-[1200px] px-6 py-20">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-amber-700">The formats that faded</p>
        <h2 id="faded" className="mt-3 max-w-3xl font-display text-3xl text-ink-900">People always found ways to keep their lives. The machines that held them are disappearing.</h2>
        <div className="mt-10 grid gap-6 md:grid-cols-2">
          {FORMATS.map((f) => (
            <article key={f.then} className="paper flex flex-col gap-5 rounded-card border border-parchment-300 p-6 shadow-soft sm:flex-row">
              <div className="shrink-0">{f.art}</div>
              <div className="min-w-0">
                <h3 className="font-display text-xl text-ink-900">{f.then}</h3>
                <p className="mt-2 text-base text-ink-700">{f.problem}</p>
                <p className="mt-3 border-l-2 border-amber-700 pl-3 text-base text-ink-900">
                  <span className="font-semibold">With Echoes: </span>
                  {f.now}
                </p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="how" className="bg-parchment-100 py-20">
        <div className="mx-auto max-w-[1200px] px-6">
          <h2 id="how" className="font-display text-3xl text-ink-900">
            How Echoes works
          </h2>
          <ol className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-5">
            {STEPS.map((s, i) => (
              <li key={s.title} className="rounded-card bg-ivory-50 p-5 shadow-soft">
                <s.icon aria-hidden="true" className="size-7 text-amber-700" />
                <p className="mt-3 font-mono text-xs text-ink-700">Step {i + 1}</p>
                <h3 className="font-display text-lg text-ink-900">{s.title}</h3>
                <p className="mt-2 text-sm text-ink-700">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="promises" className="mx-auto max-w-[1200px] px-6 py-20">
        <div className="grid gap-10 md:grid-cols-[1fr_1.4fr]">
          <div>
            <ShieldCheck aria-hidden="true" className="size-10 text-amber-700" />
            <h2 id="promises" className="mt-4 font-display text-3xl text-ink-900">
              Our privacy promises
            </h2>
            <p className="mt-3 text-lg text-ink-700">These memories may be the only copies in the world. Echoes treats them that way.</p>
          </div>
          <ul className="space-y-4">
            {PROMISES.map((p) => (
              <li key={p} className="flex gap-3 text-lg text-ink-900">
                <Lock aria-hidden="true" className="mt-1 size-5 shrink-0 text-amber-700" />
                {p}
              </li>
            ))}
          </ul>
        </div>
      </section>
      </main>

      <footer className="theme-dark bg-midnight-950 py-10">
        <div className="mx-auto flex max-w-[1200px] flex-col gap-4 px-6 text-sm text-mist-300 sm:flex-row sm:items-center sm:justify-between">
          <p>Echoes — a Kiroween 2026 project. Every voice has a story.</p>
          <nav aria-label="Footer" className="flex gap-4">
            <a className="underline underline-offset-4 hover:text-ivory-100" href="/privacy">
              Privacy
            </a>
            <a className="underline underline-offset-4 hover:text-ivory-100" href="/sign-in">
              Sign in
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
