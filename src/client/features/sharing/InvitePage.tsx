// Opening an invite (Req 39.2–39.3, 39.7). The token arrives in the URL fragment, which never
// reaches the server's logs. It is kept in this tab only while the person signs in, removed from
// the address bar at once, and sent only in the body of the accept request.
import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../../api/client.ts';
import { keys, useSession } from '../../api/queries.ts';
import { Button, ButtonLink } from '../../components/ui/Button.tsx';
import { Notice } from '../../components/ui/Feedback.tsx';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { AuthShell } from '../auth/AuthShell.tsx';

const TOKEN_KEY = 'echoes-invite-token';
const TOKEN_PATTERN = /(?:^#|&)t=([A-Za-z0-9_-]{20,200})(?:&|$)/;

function readToken(hash: string): string | null {
  const fromHash = TOKEN_PATTERN.exec(hash)?.[1] ?? null;
  try {
    if (fromHash) sessionStorage.setItem(TOKEN_KEY, fromHash);
    return fromHash ?? sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return fromHash;
  }
}

export default function InvitePage() {
  useDocumentTitle('Open an invite');
  const location = useLocation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const session = useSession();
  const [token] = useState(() => readToken(location.hash));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const user = session.data?.user;

  // Take the token out of the address bar and the history entry straight away.
  useEffect(() => {
    if (location.hash) void navigate({ pathname: '/invite', search: '', hash: '' }, { replace: true });
  }, [location.hash, navigate]);

  const accept = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const { shareId } = await api<{ shareId: string }>('/api/invites/accept', { method: 'POST', json: { token } });
      sessionStorage.removeItem(TOKEN_KEY);
      void qc.invalidateQueries({ queryKey: keys.shared });
      void navigate(`/shared/${shareId}`, { replace: true });
    } catch (e) {
      // Expired, withdrawn and used invites get the same message, revealing nothing (Req 39.7).
      sessionStorage.removeItem(TOKEN_KEY);
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  const signOut = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    qc.setQueryData(keys.session, { user: null });
  };

  if (session.isPending) return <AuthShell title="Opening your invite…">{null}</AuthShell>;

  if (!token) {
    return (
      <AuthShell title="This invite link is incomplete">
        <Notice tone="info">The link may have been cut short when it was copied. Ask the person who sent it to send it again.</Notice>
        <div className="mt-6">
          <ButtonLink href={user ? '/shared' : '/'}>{user ? 'See what’s shared with you' : 'Go to the home page'}</ButtonLink>
        </div>
      </AuthShell>
    );
  }

  if (error) {
    return (
      <AuthShell title="This invite can’t be opened">
        <Notice tone="danger">{error}</Notice>
        <div className="mt-6 flex flex-wrap gap-3">
          <ButtonLink href={user ? '/shared' : '/'}>{user ? 'See what’s shared with you' : 'Go to the home page'}</ButtonLink>
        </div>
      </AuthShell>
    );
  }

  // Setup, with its privacy explanation, comes first; the invite waits in this tab meanwhile.
  if (user && !user.onboardingCompleted) return <Navigate to="/onboarding?returnTo=%2Finvite" replace />;

  if (!user) {
    return (
      <AuthShell title="Someone shared a memory with you">
        <div className="space-y-4 text-lg text-ink-700">
          <p>To keep it private, shared memories open only inside your own Echoes account. Sign in, or create a free account, and it will open straight away.</p>
          <p className="text-base">Your invite is kept in this browser tab until you’re signed in.</p>
        </div>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <ButtonLink href="/sign-in?returnTo=%2Finvite" size="lg">
            Sign in
          </ButtonLink>
          <ButtonLink href="/sign-up?returnTo=%2Finvite" size="lg" variant="secondary">
            Create an account
          </ButtonLink>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Open what was shared with you">
      <div className="space-y-4 text-lg text-ink-700">
        <p>
          You’re signed in as <strong className="text-ink-900">{user.displayName}</strong> ({user.email}). The invite works once, and binds what was shared to this account.
        </p>
        <p className="text-base">You’ll be able to read it and see its photos and recordings. You can’t change it, and it won’t appear in your own searches.</p>
      </div>
      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <Button size="lg" onPress={() => void accept()} isDisabled={busy}>
          {busy ? 'Opening…' : 'Accept and open'}
        </Button>
        <Button size="lg" variant="secondary" onPress={() => void signOut()} isDisabled={busy}>
          Use another account
        </Button>
      </div>
    </AuthShell>
  );
}
