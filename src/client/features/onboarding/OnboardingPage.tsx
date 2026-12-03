// Onboarding (Req 4): welcome, a privacy explanation that can't be skipped, AI choices (each off by
// default, naming the provider), the recovery code, and optional life chapters.
import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import type { SessionUserDto } from '#shared/api-types.ts';
import type { ChapterColor } from '#shared/vocab.ts';
import { api, errorMessage } from '../../api/client.ts';
import { keys, useCapabilities, useConsents, useSession, useSetConsent } from '../../api/queries.ts';
import { Button } from '../../components/ui/Button.tsx';
import { Checkbox, Switch, TextField } from '../../components/ui/Field.tsx';
import { EchoMark, Notice } from '../../components/ui/Feedback.tsx';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { aiPlainDescription } from '../../lib/labels.ts';
import { RecoveryCodeCard } from '../settings/RecoveryCodeCard.tsx';
import { safeReturnTo } from '../auth/SignInPage.tsx';

const STEPS = ['Welcome', 'Your privacy', 'AI choices', 'Recovery code', 'Life chapters'] as const;

interface ChapterRow {
  title: string;
  startDate: string;
  endDate: string | null;
  color: ChapterColor;
  description: string;
  keep: boolean;
}

export default function OnboardingPage() {
  useDocumentTitle('Welcome');
  const session = useSession();
  const caps = useCapabilities();
  const consents = useConsents();
  const setConsent = useSetConsent();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [step, setStep] = useState(0);
  const [understood, setUnderstood] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [birthYear, setBirthYear] = useState('');
  const [chapters, setChapters] = useState<ChapterRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const user = session.data?.user;

  useEffect(() => {
    if (step !== 3 || code || codeError || !user || user.hasRecoveryCode) return;
    api<{ recoveryCode: string }>('/api/onboarding/recovery-code', { method: 'POST' })
      .then((r) => setCode(r.recoveryCode))
      .catch((e: unknown) => setCodeError(errorMessage(e)));
  }, [step, code, codeError, user]);

  useEffect(() => {
    document.getElementById('step-heading')?.focus();
  }, [step]);

  if (session.isPending) return null;
  if (!user) return <Navigate to={`/sign-in?returnTo=${encodeURIComponent(`/onboarding${params.get('returnTo') ? `?returnTo=${encodeURIComponent(params.get('returnTo') ?? '')}` : ''}`)}`} replace />;
  // Finishing updates the session before the navigation below runs, so this guard must send the
  // person to the same place; otherwise it would win the race and drop them on the dashboard.
  if (user.onboardingCompleted) return <Navigate to={safeReturnTo(params.get('returnTo'))} replace />;

  const year = Number(birthYear);
  const validYear = /^\d{4}$/.test(birthYear) && year >= 1900 && year <= new Date().getFullYear();

  const acknowledgePrivacy = async () => {
    setBusy(true);
    setError(null);
    try {
      await setConsent.mutateAsync({ capability: 'privacy_notice', granted: true });
      setStep(2);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const suggest = async () => {
    if (!validYear) return;
    const res = await api<{ suggestions: Omit<ChapterRow, 'keep'>[] }>('/api/chapters/suggest', { method: 'POST', json: { birthYear: year } });
    setChapters(res.suggestions.map((s) => ({ ...s, keep: true })));
  };

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      for (const c of chapters.filter((c) => c.keep)) {
        await api('/api/chapters', { method: 'POST', json: { title: c.title, startDate: c.startDate, endDate: c.endDate, color: c.color, description: c.description } });
      }
      const { user: updated } = await api<{ user: SessionUserDto }>('/api/onboarding/complete', { method: 'POST', json: { birthYear: validYear ? year : null } });
      qc.setQueryData(keys.session, { user: updated });
      void navigate(safeReturnTo(params.get('returnTo')), { replace: true });
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  const cloud = (['transcription', 'generation', 'embeddings'] as const).filter((c) => caps.data?.[c].available && caps.data[c].requiresConsent);
  const consentKey = { transcription: 'ai_transcription', generation: 'ai_generation', embeddings: 'ai_cloud_embeddings' } as const;

  return (
    <div className="min-h-dvh bg-ivory-50">
      <header className="theme-dark bg-midnight-950 px-6 py-5">
        <div className="mx-auto flex max-w-3xl items-center gap-3 text-ivory-100">
          <EchoMark className="size-8 text-gold-300" />
          <span className="font-display text-lg">Setting up your archive</span>
        </div>
      </header>
      <main id="main" className="mx-auto max-w-3xl px-6 py-10">
        <ol aria-label="Setup steps" className="mb-8 flex flex-wrap gap-2">
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === step ? 'step' : undefined} className={i === step ? 'rounded-full bg-amber-700 px-3 py-1 text-sm font-semibold text-ivory-50' : i < step ? 'rounded-full bg-parchment-200 px-3 py-1 text-sm text-ink-900' : 'rounded-full border border-parchment-300 px-3 py-1 text-sm text-ink-700'}>
              {i + 1}. {s}
            </li>
          ))}
        </ol>
        {error && (
          <Notice tone="danger" className="mb-6">
            {error}
          </Notice>
        )}

        {step === 0 && (
          <section aria-labelledby="step-heading" className="space-y-5">
            <h1 id="step-heading" tabIndex={-1} className="font-display text-3xl text-ink-900 outline-none">
              Welcome, {user.displayName}.
            </h1>
            <p className="text-lg text-ink-700">Echoes is a private home for the memories that matter: the voice recordings, photographs, letters and stories of your life and your family’s.</p>
            <p className="text-lg text-ink-700">Setting up takes about two minutes. First, here is exactly how your memories are kept.</p>
            <Button size="lg" onPress={() => setStep(1)}>
              Continue
            </Button>
          </section>
        )}

        {step === 1 && (
          <section aria-labelledby="step-heading" className="space-y-5">
            <h1 id="step-heading" tabIndex={-1} className="font-display text-3xl text-ink-900 outline-none">
              How Echoes looks after your memories
            </h1>
            <ul className="space-y-3 text-lg text-ink-900">
              <li>• Everything you add is <strong>private</strong>. Nothing is ever public.</li>
              <li>• Only people you invite can see what you share, and you can withdraw an invitation at any time.</li>
              <li>• Echoes <strong>never uses your memories to train AI models</strong>.</li>
              <li>• You can download everything you saved, or delete your account and every file, whenever you choose.</li>
            </ul>
            <div className="rounded-card border border-parchment-300 bg-parchment-100 p-5">
              <h2 className="font-display text-xl text-ink-900">AI services on this server</h2>
              <p className="mt-1 text-base text-ink-700">AI features are optional and off until you turn them on in the next step. Here is what each one would receive:</p>
              <dl className="mt-4 space-y-3">
                {(['transcription', 'generation', 'embeddings'] as const).map((c) => (
                  <div key={c}>
                    <dt className="font-semibold text-ink-900">{c === 'transcription' ? 'Transcription' : c === 'generation' ? 'Story drafts and answers' : 'Meaning-based search'}</dt>
                    <dd className="text-base text-ink-700">{caps.data ? aiPlainDescription(c, caps.data[c]) : 'Checking…'}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <Checkbox isSelected={understood} onChange={setUnderstood}>
              I’ve read how Echoes keeps my memories private.
            </Checkbox>
            <Button size="lg" onPress={() => void acknowledgePrivacy()} isDisabled={!understood || busy}>
              Continue
            </Button>
          </section>
        )}

        {step === 2 && (
          <section aria-labelledby="step-heading" className="space-y-5">
            <h1 id="step-heading" tabIndex={-1} className="font-display text-3xl text-ink-900 outline-none">
              Choose your AI helpers
            </h1>
            <p className="text-lg text-ink-700">Each is off until you switch it on. You can change these at any time in Settings, and every AI result is labeled and waits for your approval.</p>
            {cloud.length === 0 && <Notice tone="info">This server doesn’t use any cloud AI services, so there is nothing to choose. You can type transcripts and write stories yourself.</Notice>}
            {cloud.map((c) => {
              const info = caps.data?.[c];
              const granted = consents.data?.consents[consentKey[c]]?.granted ?? false;
              return (
                <div key={c} className="rounded-card border border-parchment-300 bg-ivory-50 p-5">
                  <Switch isSelected={granted} onChange={(v) => setConsent.mutate({ capability: consentKey[c], granted: v })}>
                    <span className="font-semibold">{c === 'transcription' ? 'Turn my recordings into text' : c === 'generation' ? 'Draft stories and answer questions with AI' : 'Meaning-based search in the cloud'}</span>
                  </Switch>
                  <p className="mt-2 text-base text-ink-700">{info ? aiPlainDescription(c, info) : ''}</p>
                  {info?.policyUrl && (
                    <a href={info.policyUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-base text-amber-700 underline underline-offset-4">
                      How {info.label} handles data <ExternalLink aria-hidden="true" className="size-4" />
                      <span className="sr-only">(opens in a new tab)</span>
                    </a>
                  )}
                </div>
              );
            })}
            <Button size="lg" onPress={() => setStep(3)}>
              Continue
            </Button>
          </section>
        )}

        {step === 3 && (
          <section aria-labelledby="step-heading" className="space-y-5">
            <h1 id="step-heading" tabIndex={-1} className="font-display text-3xl text-ink-900 outline-none">
              Keep this recovery code safe
            </h1>
            <p className="text-lg text-ink-700">Echoes sends no emails, so this code is how you get back in if you forget your password.</p>
            {code && <RecoveryCodeCard code={code} />}
            {user.hasRecoveryCode && !code && <Notice tone="info">You already have a recovery code. You can make a new one in Settings.</Notice>}
            {codeError && <Notice tone="danger">{codeError}</Notice>}
            <div className="flex flex-wrap gap-3">
              <Button size="lg" onPress={() => setStep(4)}>
                I’ve saved it
              </Button>
              <Button variant="quiet" onPress={() => setStep(4)}>
                Skip for now
              </Button>
            </div>
          </section>
        )}

        {step === 4 && (
          <section aria-labelledby="step-heading" className="space-y-5">
            <h1 id="step-heading" tabIndex={-1} className="font-display text-3xl text-ink-900 outline-none">
              The chapters of your life (optional)
            </h1>
            <p className="text-lg text-ink-700">Chapters such as “Childhood” or “First job” help you explore your timeline. Tell us the year you were born and we’ll suggest a few you can change.</p>
            <div className="flex flex-wrap items-end gap-3">
              <TextField label="Year you were born" inputMode="numeric" value={birthYear} onChange={setBirthYear} className="w-48" />
              <Button variant="secondary" onPress={() => void suggest()} isDisabled={!validYear}>
                Suggest chapters
              </Button>
            </div>
            {chapters.length > 0 && (
              <ul className="space-y-3">
                {chapters.map((c, i) => (
                  <li key={c.title} className="grid gap-3 rounded-card border border-parchment-300 bg-ivory-50 p-4 sm:grid-cols-[auto_1fr_8rem_8rem] sm:items-end">
                    <Checkbox isSelected={c.keep} onChange={(v) => setChapters((list) => list.map((x, j) => (j === i ? { ...x, keep: v } : x)))}>
                      Keep
                    </Checkbox>
                    <TextField label="Chapter" value={c.title} onChange={(v) => setChapters((list) => list.map((x, j) => (j === i ? { ...x, title: v } : x)))} />
                    <TextField label="From year" inputMode="numeric" value={c.startDate.slice(0, 4)} onChange={(v) => /^\d{0,4}$/.test(v) && v.length === 4 && setChapters((list) => list.map((x, j) => (j === i ? { ...x, startDate: `${v}-01-01` } : x)))} />
                    <TextField label="To year" inputMode="numeric" value={c.endDate?.slice(0, 4) ?? ''} onChange={(v) => /^\d{4}$/.test(v) && setChapters((list) => list.map((x, j) => (j === i ? { ...x, endDate: `${v}-12-31` } : x)))} />
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-3">
              <Button size="lg" onPress={() => void finish()} isDisabled={busy}>
                {busy ? 'Opening your archive…' : chapters.some((c) => c.keep) ? 'Save chapters and finish' : 'Finish'}
              </Button>
              {chapters.length > 0 && (
                <Button variant="quiet" onPress={() => setChapters([])}>
                  Skip chapters
                </Button>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
