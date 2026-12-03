// The privacy page (Req 4.2, 42.2): how Echoes keeps memories, in plain words, with the AI
// services this server actually uses read from /api/capabilities.
import { ExternalLink } from 'lucide-react';
import { useCapabilities, useSession } from '../../api/queries.ts';
import { ButtonLink } from '../../components/ui/Button.tsx';
import { EchoMark, Skeleton } from '../../components/ui/Feedback.tsx';
import { formatBytes } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { aiPlainDescription } from '../../lib/labels.ts';

const NAMES = { transcription: 'Transcription', generation: 'Story drafts and answers', embeddings: 'Meaning-based search' } as const;

export default function PrivacyPage() {
  useDocumentTitle('Privacy');
  const caps = useCapabilities();
  const session = useSession();
  const signedIn = !!session.data?.user;
  return (
    <div className="min-h-dvh bg-ivory-50">
      <header className="theme-dark bg-midnight-950 px-6 py-5">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <a href="/" className="flex items-center gap-3 text-ivory-100 outline-none focus-visible:outline-2 focus-visible:outline-gold-300">
            <EchoMark className="size-8 text-gold-300" />
            <span className="font-display text-lg">Echoes</span>
          </a>
          <ButtonLink href={signedIn ? '/settings' : '/sign-in'} variant="onDark" size="sm">
            {signedIn ? 'Your settings' : 'Sign in'}
          </ButtonLink>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-3xl space-y-10 px-6 py-10 text-lg text-ink-700">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-amber-700">Privacy</p>
          <h1 className="mt-2 font-display text-3xl text-ink-900">How Echoes looks after your memories</h1>
          <p className="mt-3">Echoes keeps the voices, photographs, letters and stories of your life. They are personal, so here is exactly what happens to them.</p>
        </div>

        <section aria-labelledby="private" className="space-y-3">
          <h2 id="private" className="font-display text-2xl text-ink-900">
            Private by default
          </h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>Everything you add is visible only to you. Nothing in Echoes is ever public.</li>
            <li>The database itself keeps each person’s rows apart, so one account’s requests can’t read another’s.</li>
            <li>You can share one memory or one published storybook with a specific person. They must open your invite while signed in to their own account, they can only read it, and you can withdraw it at any time.</li>
            <li>Content shared with you is never mixed into your own searches or conversations.</li>
          </ul>
        </section>

        <section aria-labelledby="stored" className="space-y-3">
          <h2 id="stored" className="font-display text-2xl text-ink-900">
            What is stored
          </h2>
          <p>Your account (name, email, a scrambled form of your password), your memories and their files, transcripts, stories, highlights, people, places, chapters, storybooks and conversations, and a record of each privacy choice you make. Original files are kept exactly as you uploaded them; photos shown in the app and in PDFs are copies with the camera’s hidden details removed.</p>
          {caps.data && <p>Each account can store up to {formatBytes(caps.data.limits.storageQuotaBytes)}.</p>}
          <p>Echoes uses one cookie, to keep you signed in. There are no advertising or tracking cookies, and fonts and images are served from this server, not from other companies.</p>
        </section>

        <section aria-labelledby="ai" className="space-y-3">
          <h2 id="ai" className="font-display text-2xl text-ink-900">
            AI services on this server
          </h2>
          <p>AI features are optional and off until you turn them on. Each is sent only what a single request needs, and every result is labeled and waits for your approval. Memories you mark “Keep out of AI” are never sent.</p>
          {caps.isPending ? (
            <Skeleton className="h-32" />
          ) : caps.data ? (
            <dl className="space-y-4 rounded-card border border-parchment-300 bg-parchment-100 p-5">
              {(['transcription', 'generation', 'embeddings'] as const).map((c) => (
                <div key={c}>
                  <dt className="font-semibold text-ink-900">{NAMES[c]}</dt>
                  <dd className="text-base">
                    {aiPlainDescription(c, caps.data[c])}
                    {caps.data[c].policyUrl && (
                      <>
                        {' '}
                        <a href={caps.data[c].policyUrl ?? undefined} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-amber-700 underline underline-offset-4">
                          Their data policy <ExternalLink aria-hidden="true" className="size-4" />
                          <span className="sr-only">(opens in a new tab)</span>
                        </a>
                      </>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          {caps.data && (
            <p className="text-base">
              Daily limits per account: {Math.round(caps.data.limits.transcriptionSecondsPerDay / 60)} minutes of transcription and {caps.data.limits.generationRequestsPerDay} AI drafts or answers.
            </p>
          )}
        </section>

        <section aria-labelledby="never" className="space-y-3">
          <h2 id="never" className="font-display text-2xl text-ink-900">
            What Echoes never does
          </h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>It never uses your memories to train or improve AI models, and never turns on provider features that keep data for training.</li>
            <li>It never recognizes faces, and never guesses things about people such as their health, religion or politics.</li>
            <li>It never looks up places on a map or copies GPS locations from photos into your memories.</li>
            <li>It never pretends to be a person, living or not, and never puts words in anyone’s mouth. Quotes are always someone’s real words, with their source.</li>
            <li>It never shows text as AI output, or as a transcript, unless an AI service or you really produced it.</li>
          </ul>
        </section>

        <section aria-labelledby="control" className="space-y-3">
          <h2 id="control" className="font-display text-2xl text-ink-900">
            You stay in control
          </h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>Change your AI choices at any time in Settings; you can see each decision you made.</li>
            <li>Download everything as a ZIP of open formats, with a page that works without Echoes.</li>
            <li>Deleted memories wait in the trash for 30 days, then are erased with everything made from them.</li>
            <li>Deleting your account erases every record and file you own, and every share you made or received.</li>
          </ul>
        </section>

        <div className="flex flex-wrap gap-3 border-t border-parchment-300 pt-8">
          {signedIn ? <ButtonLink href="/settings">Open your settings</ButtonLink> : <ButtonLink href="/sign-up">Create your private archive</ButtonLink>}
          <ButtonLink href="/" variant="secondary">
            Back to the home page
          </ButtonLink>
        </div>
      </main>
    </div>
  );
}
