import { useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { SessionUserDto } from '#shared/api-types.ts';
import { LIMITS } from '#shared/limits.ts';
import { registerSchema, fieldErrorsFrom } from '#shared/schemas.ts';
import { api, ApiError, errorMessage } from '../../api/client.ts';
import { keys, useCapabilities, useSession } from '../../api/queries.ts';
import { Button, TextLink } from '../../components/ui/Button.tsx';
import { focusFirstInvalid, TextField } from '../../components/ui/Field.tsx';
import { Notice } from '../../components/ui/Feedback.tsx';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { AuthShell } from './AuthShell.tsx';
import { destinationFor, safeReturnTo } from './SignInPage.tsx';

export default function SignUpPage() {
  useDocumentTitle('Create your archive');
  const [params] = useSearchParams();
  const returnTo = safeReturnTo(params.get('returnTo'));
  const navigate = useNavigate();
  const qc = useQueryClient();
  const session = useSession();
  const caps = useCapabilities();
  const form = useRef<HTMLFormElement>(null);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (session.data?.user) return <Navigate to={destinationFor(session.data.user, returnTo)} replace />;
  if (caps.data && !caps.data.registrationOpen) {
    return (
      <AuthShell title="Registration is closed" footer={<TextLink href="/sign-in">Sign in instead</TextLink>}>
        <Notice tone="info">The person who runs this Echoes server has closed new sign-ups. If you already have an account, you can sign in.</Notice>
      </AuthShell>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = registerSchema.safeParse({ displayName, email, password });
    if (!parsed.success) {
      setErrors(fieldErrorsFrom(parsed.error));
      focusFirstInvalid(form.current);
      return;
    }
    setBusy(true);
    setMessage(null);
    setErrors({});
    try {
      const { user } = await api<{ user: SessionUserDto }>('/api/auth/register', { method: 'POST', json: parsed.data });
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
    <AuthShell title="Create your private archive" footer={<p>Already have an archive? <TextLink href="/sign-in">Sign in</TextLink></p>}>
      {message && (
        <Notice tone="danger" className="mb-4">
          {message}
        </Notice>
      )}
      <form ref={form} onSubmit={(e) => void submit(e)} className="space-y-5" noValidate>
        <TextField label="Your name" autoComplete="name" value={displayName} onChange={setDisplayName} errors={errors['displayName']} isRequired maxLength={LIMITS.displayName.max} description="How Echoes greets you. Only you see it, and the people you share with." />
        <TextField label="Email address" type="email" autoComplete="email" value={email} onChange={setEmail} errors={errors['email']} isRequired />
        <TextField
          label="Password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={setPassword}
          errors={errors['password']}
          isRequired
          description={`At least ${LIMITS.password.min} characters. A short sentence you’ll remember works well.`}
        />
        <Button type="submit" size="lg" className="w-full" isDisabled={busy}>
          {busy ? 'Creating your archive…' : 'Create my archive'}
        </Button>
      </form>
      <p className="mt-4 text-sm text-ink-700">Echoes sends no emails. During setup you’ll get a recovery code to keep somewhere safe.</p>
    </AuthShell>
  );
}
