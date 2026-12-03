import { ButtonLink } from '../components/ui/Button.tsx';
import { EchoMark } from '../components/ui/Feedback.tsx';
import { useDocumentTitle } from '../lib/hooks.ts';

export default function NotFoundPage() {
  useDocumentTitle('Not found');
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center px-6 text-center">
      <EchoMark className="mb-6 size-16 text-amber-700" />
      <h1 className="font-display text-2xl text-ink-900">This page has drifted out of reach</h1>
      <p className="mt-3 text-lg text-ink-700">The link may be old or mistyped. Your memories are safe.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <ButtonLink href="/home">Go to your archive</ButtonLink>
        <ButtonLink href="/" variant="secondary">
          Home page
        </ButtonLink>
      </div>
    </main>
  );
}
