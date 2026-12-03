import { useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { SessionUserDto } from '#shared/api-types.ts';
import { api, ApiError, errorMessage } from '../../api/client.ts';
import { keys, useSession } from '../../api/queries.ts';
import { Button, TextLink } from '../../components/ui/Button.tsx';
import { focusFirstInvalid, TextField } from '../../components/ui/Field.tsx';
import { Notice } from '../../components/ui/Feedback.tsx';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { AuthShell } from './AuthShell.tsx';

/** Only same-site paths are accepted as a place to return to. */
export function safeReturnTo(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/home';
}

/** Where a signed-in person goes next: setup first if it isn't finished (Req 4.6), then back. */
export function destinationFor(user: Pick<SessionUserDto, 'onboardingCompleted'>, returnTo: string): string {
  if (user.onboardingCompleted) return returnTo;
  return `/onboarding${returnTo !== '/home' ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`;
}

export default function SignInPage() {
  useDocumentTitle('Sign in');
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get('returnTo'));
  const navigate = useNavigate();
  const qc = useQueryClient();
  const session = useSession();
  const form = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (session.data?.user) return <Navigate to={destinationFor(session.data.user, returnTo)} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    setErrors({});
    try {
      const { user } = await api<{ user: SessionUserDto }>('/api/auth/login', { method: 'POST', json: { email, password } });
      qc.setQueryData(keys.session, { user });
      void navigate(destinationFor(user, returnTo), { replace: true });
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fieldErrors).length) {
        setErrors(error.fieldErrors);
        focusFirstInvalid(form.current);
      } else setMessage(errorMessage(error));
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Welcome back"
      footer={
        <p>
          New to Echoes? <TextLink href={`/sign-up${returnTo !== '/home' ? `?returnTo=${encodeURIComponent(returnTo)}` : ''}`}>Create your archive</TextLink>
        </p>
      }
    >
      {message && (
        <Notice tone="danger" className="mb-4">
          {message}
        </Notice>
      )}
      <form ref={form} onSubmit={(e) => void submit(e)} className="space-y-5" noValidate>
        <TextField label="Email address" type="email" autoComplete="email" value={email} onChange={setEmail} errors={errors['email']} isRequired />
        <TextField label="Password" type="password" autoComplete="current-password" value={password} onChange={setPassword} errors={errors['password']} isRequired />
        <Button type="submit" size="lg" className="w-full" isDisabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <p className="mt-6 text-base text-ink-700">
        Forgot your password? <TextLink href="/recover">Use your recovery code</TextLink>
      </p>
    </AuthShell>
  );
}
