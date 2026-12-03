import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SessionUserDto } from '#shared/api-types.ts';
import { api, ApiError, errorMessage } from '../../api/client.ts';
import { keys } from '../../api/queries.ts';
import { Button, ButtonLink, TextLink } from '../../components/ui/Button.tsx';
import { focusFirstInvalid, TextField } from '../../components/ui/Field.tsx';
import { Notice } from '../../components/ui/Feedback.tsx';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { RecoveryCodeCard } from '../settings/RecoveryCodeCard.tsx';
import { AuthShell } from './AuthShell.tsx';

export default function RecoverPage() {
  useDocumentTitle('Recover your account');
  const qc = useQueryClient();
  const form = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newCode, setNewCode] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setMessage(null);
    try {
      const res = await api<{ user: SessionUserDto; recoveryCode: string }>('/api/auth/recover', { method: 'POST', json: { email, recoveryCode: code, newPassword: password } });
      qc.setQueryData(keys.session, { user: res.user });
      setNewCode(res.recoveryCode);
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fieldErrors).length) {
        setErrors(error.fieldErrors);
        focusFirstInvalid(form.current);
      } else setMessage(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  if (newCode) {
    return (
      <AuthShell title="Your password is changed">
        <p className="mb-4 text-lg text-ink-700">You’re signed in, and every other session was signed out. Your old recovery code no longer works; here is your new one. It is shown only once.</p>
        <RecoveryCodeCard code={newCode} />
        <ButtonLink href="/home" size="lg" className="mt-6 w-full">
          Go to my archive
        </ButtonLink>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Recover your account" footer={<TextLink href="/sign-in">Back to sign in</TextLink>}>
      <p className="mb-5 text-base text-ink-700">Enter the recovery code you saved when you set up Echoes, and choose a new password.</p>
      {message && (
        <Notice tone="danger" className="mb-4">
          {message}
        </Notice>
      )}
      <form ref={form} onSubmit={(e) => void submit(e)} className="space-y-5" noValidate>
        <TextField label="Email address" type="email" autoComplete="email" value={email} onChange={setEmail} errors={errors['email']} isRequired />
        <TextField label="Recovery code" autoComplete="off" value={code} onChange={setCode} errors={errors['recoveryCode']} isRequired placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" inputClassName="font-mono uppercase" />
        <TextField label="New password" type="password" autoComplete="new-password" value={password} onChange={setPassword} errors={errors['newPassword']} isRequired description="At least 12 characters." />
        <Button type="submit" size="lg" className="w-full" isDisabled={busy}>
          {busy ? 'Checking…' : 'Set new password'}
        </Button>
      </form>
    </AuthShell>
  );
}
