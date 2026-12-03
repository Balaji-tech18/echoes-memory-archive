// Dashboard (Req 45): quick actions, a rotating story prompt, what needs attention, on this day,
// recent memories and counts by kind. An empty archive gets a guide to the first memory.
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Camera, CircleAlert, Mic, PenLine, RefreshCw } from 'lucide-react';
import { KIND_PLURALS, MEMORY_KINDS } from '#shared/vocab.ts';
import { useDashboard, useSession, useStats } from '../../api/queries.ts';
import { ButtonLink, Button } from '../../components/ui/Button.tsx';
import { CardSkeletonGrid, EmptyState, Notice } from '../../components/ui/Feedback.tsx';
import { KindIcon } from '../../components/memory/KindIcon.tsx';
import { MemoryCard } from '../../components/memory/MemoryCard.tsx';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { errorMessage } from '../../api/client.ts';

export const STORY_PROMPTS = [
  'Describe the house you grew up in. What did it smell like?',
  'Who taught you to ride a bicycle, cook, or swim?',
  'What did a normal Sunday look like when you were ten?',
  'Tell the story of how you met your closest friend.',
  'What was your first job, and what did you buy with your first wages?',
  'Which festival or celebration do you remember most clearly, and why?',
  'What is a piece of advice someone gave you that you still follow?',
  'Describe a journey you will never forget.',
  'What songs were playing in your home when you were young?',
  'Is there a family recipe you would like to keep? Who made it best?',
];

export default function DashboardPage() {
  useDocumentTitle('Home');
  const session = useSession();
  const dash = useDashboard();
  const stats = useStats();
  const [promptIndex, setPromptIndex] = useState(() => new Date().getDate() % STORY_PROMPTS.length);
  const prompt = STORY_PROMPTS[promptIndex] ?? STORY_PROMPTS[0];
  const greeting = useMemo(() => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  }, []);
  const empty = stats.data?.total === 0;

  return (
    <div className="space-y-12">
      <header className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.16em] text-amber-700">Your archive</p>
          <h1 className="mt-2 font-display text-3xl text-ink-900">
            {greeting}, {session.data?.user?.displayName}.
          </h1>
          {stats.data && !empty && (
            <p className="mt-2 text-lg text-ink-700">
              {stats.data.total} {stats.data.total === 1 ? 'memory' : 'memories'} preserved so far.
            </p>
          )}
        </div>
        <nav aria-label="Quick actions" className="flex flex-wrap gap-3">
          <ButtonLink href="/add?mode=record" size="lg" icon={<Mic aria-hidden="true" className="size-5" />}>
            Record
          </ButtonLink>
          <ButtonLink href="/add?mode=write" variant="secondary" size="lg" icon={<PenLine aria-hidden="true" className="size-5" />}>
            Write
          </ButtonLink>
          <ButtonLink href="/add?mode=upload" variant="secondary" size="lg" icon={<Camera aria-hidden="true" className="size-5" />}>
            Upload photos
          </ButtonLink>
        </nav>
      </header>

      <section aria-labelledby="prompt-heading" className="theme-dark relative overflow-hidden rounded-card bg-midnight-900 p-6 sm:p-8">
        <h2 id="prompt-heading" className="font-mono text-xs uppercase tracking-[0.16em] text-gold-300">
          A story to tell today
        </h2>
        <p className="mt-3 max-w-2xl font-display text-2xl leading-snug text-ivory-100" aria-live="polite">
          “{prompt}”
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <ButtonLink href={`/add?mode=record&prompt=${encodeURIComponent(prompt ?? '')}`} variant="dark" icon={<Mic aria-hidden="true" className="size-5" />}>
            Tell it out loud
          </ButtonLink>
          <ButtonLink href={`/add?mode=write&prompt=${encodeURIComponent(prompt ?? '')}`} variant="onDark" icon={<PenLine aria-hidden="true" className="size-5" />}>
            Write it down
          </ButtonLink>
          <Button variant="onDark" onPress={() => setPromptIndex((i) => (i + 1) % STORY_PROMPTS.length)} icon={<RefreshCw aria-hidden="true" className="size-5" />}>
            Another question
          </Button>
        </div>
      </section>

      {dash.isError && <Notice tone="danger">{errorMessage(dash.error)}</Notice>}

      {empty && (
        <EmptyState
          title="Your archive is ready for its first memory"
          action={
            <>
              <ButtonLink href="/add?mode=record">Record a memory</ButtonLink>
              <ButtonLink href="/add?mode=write" variant="secondary">
                Write one
              </ButtonLink>
              <ButtonLink href="/add?mode=upload" variant="secondary">
                Upload photos or letters
              </ButtonLink>
            </>
          }
        >
          Start with anything: a photograph from a drawer, a story you tell at every family gathering, or a few minutes of your own voice.
        </EmptyState>
      )}

      {dash.data && dash.data.attention.length > 0 && (
        <section aria-labelledby="attention-heading">
          <h2 id="attention-heading" className="mb-4 flex items-center gap-2 font-display text-xl text-ink-900">
            <CircleAlert aria-hidden="true" className="size-5 text-danger-700" /> Needs your attention
          </h2>
          <p className="mb-4 text-base text-ink-700">Drafts waiting for your review, and files that couldn’t be processed.</p>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {dash.data.attention.map((m) => (
              <MemoryCard key={m.id} memory={m} compact />
            ))}
          </div>
        </section>
      )}

      {dash.data && dash.data.onThisDay.length > 0 && (
        <section aria-labelledby="otd-heading">
          <h2 id="otd-heading" className="mb-4 font-display text-xl text-ink-900">
            On this day
          </h2>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {dash.data.onThisDay.map((m) => (
              <MemoryCard key={m.id} memory={m} />
            ))}
          </div>
        </section>
      )}

      {!empty && (
        <section aria-labelledby="recent-heading">
          <div className="mb-4 flex items-baseline justify-between gap-4">
            <h2 id="recent-heading" className="font-display text-xl text-ink-900">
              Recently added
            </h2>
            <ButtonLink href="/vault" variant="quiet">
              See all memories
            </ButtonLink>
          </div>
          {dash.isPending ? (
            <CardSkeletonGrid count={3} />
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {dash.data?.recent.map((m) => (
                <MemoryCard key={m.id} memory={m} />
              ))}
            </div>
          )}
        </section>
      )}

      {stats.data && !empty && (
        <section aria-labelledby="counts-heading">
          <h2 id="counts-heading" className="mb-4 font-display text-xl text-ink-900">
            What your archive holds
          </h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {MEMORY_KINDS.map((k) => (
              <li key={k}>
                <Link to={`/vault?kind=${k}`} className="flex flex-col items-start gap-1 rounded-card border border-parchment-300 bg-parchment-100 p-4 outline-none hover:bg-parchment-200 focus-visible:outline-2 focus-visible:outline-amber-700">
                  <KindIcon kind={k} className="size-5 text-amber-700" />
                  <span className="font-display text-2xl text-ink-900">{stats.data.byKind[k]}</span>
                  <span className="text-sm text-ink-700">{KIND_PLURALS[k]}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
