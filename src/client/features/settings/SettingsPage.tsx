// Settings and privacy (Req 3, 40–42, 47.6): profile, reading comfort, AI choices with what each
// service receives, memories kept out of AI, usage against limits, sharing, password and recovery
// code, the full export, and deleting the account.
import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, KeyRound, ShieldOff, Trash2 } from 'lucide-react';
import type { CapabilityInfoDto, SessionUserDto, ShareSummaryDto } from '#shared/api-types.ts';
import { LIMITS } from '#shared/limits.ts';
import { normalizeForMatch } from '#shared/text/normalize.ts';
import { api, ApiError, errorMessage } from '../../api/client.ts';
import { invalidateArchive, keys, useCapabilities, useConsentHistory, useConsents, useSession, useSetConsent, useShares, useTimeline, useUsage } from '../../api/queries.ts';
import { Button, buttonClass, TextLink } from '../../components/ui/Button.tsx';
import { ModalDialog } from '../../components/ui/Dialog.tsx';
import { Notice, PageHeader, ProgressBar, Skeleton } from '../../components/ui/Feedback.tsx';
import { RadioGroup, Switch, TextField } from '../../components/ui/Field.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { ShareList } from '../../components/sharing/ShareDialog.tsx';
import { formatBytes, formatTimestamp } from '../../lib/format.ts';
import { clearAllDrafts, useDocumentTitle } from '../../lib/hooks.ts';
import { aiPlainDescription } from '../../lib/labels.ts';
import { RecoveryCodeCard } from './RecoveryCodeCard.tsx';

const SECTIONS = [
  { id: 'profile', label: 'Profile' },
  { id: 'comfort', label: 'Reading comfort' },
  { id: 'ai', label: 'AI choices' },
  { id: 'usage', label: 'Usage' },
  { id: 'sharing', label: 'Sharing' },
  { id: 'security', label: 'Password and recovery' },
  { id: 'export', label: 'Download everything' },
  { id: 'delete', label: 'Delete your account' },
];

const CAPABILITY_NAMES = { transcription: 'Transcription', generation: 'Story drafts and answers', embeddings: 'Meaning-based search' } as const;
const CONSENT_KEYS = { transcription: 'ai_transcription', generation: 'ai_generation', embeddings: 'ai_cloud_embeddings' } as const;
const CONSENT_LABELS: Record<string, string> = { privacy_notice: 'Privacy explanation', ai_transcription: 'Transcription', ai_generation: 'Story drafts and answers', ai_cloud_embeddings: 'Meaning-based search' };

function Card({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-6 space-y-4 rounded-card border border-parchment-300 bg-ivory-50 p-5 sm:p-6">
      <h2 id={`${id}-heading`} className="font-display text-xl text-ink-900">
        {title}
      </h2>
      {children}
    </section>
  );
}

function usePreferences() {
  const qc = useQueryClient();
  return async (json: Record<string, unknown>) => {
    const { user } = await api<{ user: SessionUserDto }>('/api/account/preferences', { method: 'PATCH', json });
    qc.setQueryData(keys.session, { user });
    return user;
  };
}

function Profile({ user }: { user: SessionUserDto }) {
  const save = usePreferences();
  const { toast } = useAnnouncer();
  const [name, setName] = useState(user.displayName);
  const [year, setYear] = useState(user.birthYear ? String(user.birthYear) : '');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const birthYear = year.trim() ? Number(year) : null;
    if (birthYear !== null && (!/^\d{4}$/.test(year.trim()) || birthYear < LIMITS.birthYearMin || birthYear > new Date().getFullYear())) {
      setErrors({ birthYear: [`Enter a year between ${LIMITS.birthYearMin} and ${new Date().getFullYear()}, or leave it empty.`] });
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      await save({ displayName: name, birthYear });
      toast('Profile saved.');
    } catch (e) {
      setErrors(e instanceof ApiError && Object.keys(e.fieldErrors).length ? e.fieldErrors : { _: [errorMessage(e)] });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card id="profile" title="Profile">
      {errors['_'] && <Notice tone="danger">{errors['_'][0]}</Notice>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Your name" value={name} onChange={setName} errors={errors['displayName']} maxLength={LIMITS.displayName.max} isRequired />
        <TextField label="Year you were born (optional)" inputMode="numeric" value={year} onChange={setYear} errors={errors['birthYear']} description="Used only to suggest life chapters." />
      </div>
      <p className="text-base text-ink-700">Email: {user.email}</p>
      <Button onPress={() => void submit()} isDisabled={busy || !name.trim()}>
        {busy ? 'Saving…' : 'Save profile'}
      </Button>
    </Card>
  );
}

function Comfort({ user }: { user: SessionUserDto }) {
  const save = usePreferences();
  const { announce } = useAnnouncer();
  const [error, setError] = useState<string | null>(null);
  const update = async (json: Record<string, unknown>, done: string) => {
    setError(null);
    try {
      await save(json);
      announce(done);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Card id="comfort" title="Reading comfort">
      {error && <Notice tone="danger">{error}</Notice>}
      <RadioGroup
        label="Text size"
        orientation="horizontal"
        value={user.textScale}
        onChange={(v) => void update({ textScale: v }, 'Text size changed.')}
        options={[
          { id: 'standard', label: 'Standard (100%)' },
          { id: 'large', label: 'Large (112.5%)' },
          { id: 'larger', label: 'Larger (125%)' },
        ]}
      />
      <RadioGroup
        label="Motion"
        value={user.motion}
        onChange={(v) => void update({ motion: v }, v === 'reduce' ? 'Motion reduced.' : 'Motion follows your device setting.')}
        options={[
          { id: 'system', label: 'Follow my device', description: 'Animations are calm, and turn off if your device asks for less motion.' },
          { id: 'reduce', label: 'Reduce motion', description: 'No turning reels, pulsing rings or fading photos.' },
        ]}
      />
    </Card>
  );
}

function AiChoice({ capability, info }: { capability: 'transcription' | 'generation' | 'embeddings'; info: CapabilityInfoDto }) {
  const consents = useConsents();
  const setConsent = useSetConsent();
  const granted = consents.data?.consents[CONSENT_KEYS[capability]]?.granted ?? false;
  const decided = consents.data?.consents[CONSENT_KEYS[capability]]?.decidedAt;
  return (
    <li className="rounded-card border border-parchment-300 bg-parchment-100 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-ink-900">{CAPABILITY_NAMES[capability]}</h3>
        <span className="text-sm text-ink-700">{info.available ? `${info.label ?? 'Provider'}${info.model ? ` · ${info.model}` : ''} · ${info.location === 'local' ? 'on this server' : 'cloud service'}` : 'Not available on this server'}</span>
      </div>
      <p className="mt-1 text-base text-ink-700">{aiPlainDescription(capability, info)}</p>
      {info.available && info.requiresConsent && (
        <div className="mt-2">
          <Switch isSelected={granted} isDisabled={setConsent.isPending || consents.isPending} onChange={(v) => setConsent.mutate({ capability: CONSENT_KEYS[capability], granted: v })}>
            {granted ? 'On' : 'Off'}
            <span className="sr-only"> — {CAPABILITY_NAMES[capability]}</span>
          </Switch>
          {decided && <p className="text-sm text-ink-700">Last changed {formatTimestamp(decided)}</p>}
        </div>
      )}
      {info.policyUrl && (
        <a href={info.policyUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-base text-amber-700 underline underline-offset-4">
          How {info.label} handles data <ExternalLink aria-hidden="true" className="size-4" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      )}
      {setConsent.isError && <p className="mt-2 text-base text-danger-700">{errorMessage(setConsent.error)}</p>}
    </li>
  );
}

function KeptOutOfAi() {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const timeline = useTimeline({});
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const items = useMemo(() => timeline.data?.items ?? [], [timeline.data]);
  const excluded = items.filter((m) => m.aiExcluded);
  const q = normalizeForMatch(text);
  const matches = q ? items.filter((m) => !m.aiExcluded && normalizeForMatch(m.title).includes(q)).slice(0, 8) : [];
  const set = async (id: string, updatedAt: string, aiExcluded: boolean, title: string) => {
    setBusy(id);
    setError(null);
    try {
      await api(`/api/memories/${id}`, { method: 'PATCH', json: { expectedUpdatedAt: updatedAt, aiExcluded } });
      invalidateArchive(qc);
      toast(aiExcluded ? `“${title}” is kept out of AI.` : `“${title}” can be used with your AI choices again.`);
      setText('');
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'CONFLICT' ? 'That memory changed a moment ago. Try again.' : errorMessage(e));
      invalidateArchive(qc);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-3 rounded-card border border-parchment-300 bg-parchment-100 p-4">
      <h3 className="flex items-center gap-2 font-semibold text-ink-900">
        <ShieldOff aria-hidden="true" className="size-5 text-info-700" /> Memories kept out of AI
      </h3>
      <p className="text-base text-ink-700">These are never sent to an AI service, whatever your choices above. They still appear in your own searches.</p>
      {error && <p className="text-base text-danger-700">{error}</p>}
      {timeline.isPending ? (
        <Skeleton className="h-12" />
      ) : excluded.length === 0 ? (
        <p className="text-base text-ink-900">None yet.</p>
      ) : (
        <ul className="space-y-2">
          {excluded.map((m) => (
            <li key={m.id} className="flex flex-col gap-2 rounded-input bg-ivory-50 p-3 sm:flex-row sm:items-center">
              <Link to={`/memories/${m.id}`} className="flex-1 text-base text-ink-900 underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-amber-700">
                {m.title}
              </Link>
              <Button variant="secondary" size="sm" isDisabled={busy !== null} onPress={() => void set(m.id, m.updatedAt, false, m.title)}>
                Allow AI again
              </Button>
            </li>
          ))}
        </ul>
      )}
      <TextField label="Keep another memory out of AI" type="search" value={text} onChange={setText} placeholder="Type part of its title" />
      {matches.length > 0 && (
        <ul className="space-y-2" aria-label="Matching memories">
          {matches.map((m) => (
            <li key={m.id} className="flex flex-col gap-2 rounded-input bg-ivory-50 p-3 sm:flex-row sm:items-center">
              <span className="flex-1 text-base text-ink-900">{m.title}</span>
              <Button variant="secondary" size="sm" isDisabled={busy !== null} onPress={() => void set(m.id, m.updatedAt, true, m.title)}>
                Keep out of AI
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AiChoices() {
  const caps = useCapabilities();
  const history = useConsentHistory();
  return (
    <Card id="ai" title="AI choices">
      <p className="text-base text-ink-700">Every AI feature is optional. Echoes never uses your memories to train AI models, and every AI result is labeled and waits for your approval.</p>
      {caps.isPending ? (
        <Skeleton className="h-32" />
      ) : caps.data ? (
        <ul className="space-y-3">
          {(['transcription', 'generation', 'embeddings'] as const).map((c) => (
            <AiChoice key={c} capability={c} info={caps.data[c]} />
          ))}
        </ul>
      ) : null}
      <KeptOutOfAi />
      <details className="rounded-card border border-parchment-300 p-4">
        <summary className="cursor-pointer font-semibold text-ink-900">Your consent history</summary>
        {history.data && history.data.length > 0 ? (
          <ul className="mt-3 space-y-1 text-base text-ink-900">
            {history.data.map((h, i) => (
              <li key={i}>
                {formatTimestamp(h.createdAt)}: {CONSENT_LABELS[h.capability] ?? h.capability} — {h.granted ? (h.capability === 'privacy_notice' ? 'read and confirmed' : 'turned on') : 'turned off'}
                {h.providerLabel ? ` (${h.providerLabel})` : ''}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-base text-ink-700">No decisions recorded yet.</p>
        )}
      </details>
    </Card>
  );
}

function Usage() {
  const usage = useUsage();
  const u = usage.data;
  return (
    <Card id="usage" title="Usage today">
      {!u ? (
        <Skeleton className="h-24" />
      ) : (
        <div className="space-y-4">
          <ProgressBar label={`Transcription: ${Math.round(u.transcriptionSeconds / 60)} of ${Math.round(u.limits.transcriptionSeconds / 60)} minutes`} value={u.limits.transcriptionSeconds ? Math.min(100, (u.transcriptionSeconds / u.limits.transcriptionSeconds) * 100) : 0} />
          <ProgressBar label={`Story drafts and answers: ${u.generationRequests} of ${u.limits.generationRequests} requests`} value={u.limits.generationRequests ? Math.min(100, (u.generationRequests / u.limits.generationRequests) * 100) : 0} />
          <ProgressBar label={`Storage: ${formatBytes(u.storageBytes)} of ${formatBytes(u.storageQuotaBytes)}`} value={u.storageQuotaBytes ? Math.min(100, (u.storageBytes / u.storageQuotaBytes) * 100) : 0} tone={u.storageBytes > 0.9 * u.storageQuotaBytes ? 'danger' : 'amber'} />
          <p className="text-sm text-ink-700">AI limits reset every day. Echoes records how much was used, never what was sent.</p>
        </div>
      )}
    </Card>
  );
}

function Sharing() {
  const qc = useQueryClient();
  const shares = useShares();
  const groups = useMemo(() => {
    const map = new Map<string, { target: { kind: 'storybook' | 'memory'; id: string; title: string }; shares: ShareSummaryDto[] }>();
    for (const s of shares.data ?? []) {
      const key = `${s.target.kind}:${s.target.id}`;
      const g = map.get(key) ?? { target: s.target, shares: [] };
      g.shares.push(s);
      map.set(key, g);
    }
    return [...map.values()];
  }, [shares.data]);
  return (
    <Card id="sharing" title="Sharing">
      <p className="text-base text-ink-700">Everything you shared, with whom, and the invites not opened yet. Withdrawing access takes effect at once.</p>
      {shares.isPending ? (
        <Skeleton className="h-20" />
      ) : groups.length === 0 ? (
        <p className="text-base text-ink-900">You haven’t shared anything. Everything in your archive is private.</p>
      ) : (
        <ul className="space-y-5">
          {groups.map((g) => (
            <li key={`${g.target.kind}:${g.target.id}`}>
              <p className="mb-2 font-semibold text-ink-900">
                {g.target.kind === 'storybook' ? 'Storybook' : 'Memory'}: <TextLink href={g.target.kind === 'storybook' ? `/storybooks/${g.target.id}` : `/memories/${g.target.id}`}>{g.target.title}</TextLink>
              </p>
              <ShareList shares={g.shares} onChanged={() => void qc.invalidateQueries({ queryKey: keys.shares })} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Security({ user }: { user: SessionUserDto }) {
  const { toast } = useAnnouncer();
  const qc = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [codePassword, setCodePassword] = useState('');
  const [codeErrors, setCodeErrors] = useState<Record<string, string[]>>({});
  const [code, setCode] = useState<string | null>(null);

  const changePassword = async () => {
    setBusy(true);
    setErrors({});
    setMessage(null);
    try {
      await api('/api/auth/password', { method: 'POST', json: { currentPassword: current, newPassword: next } });
      setCurrent('');
      setNext('');
      toast('Password changed. Every other device was signed out.');
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const newCode = async () => {
    setBusy(true);
    setCodeErrors({});
    try {
      const res = await api<{ recoveryCode: string }>('/api/auth/recovery-code', { method: 'POST', json: { currentPassword: codePassword } });
      setCode(res.recoveryCode);
      setCodePassword('');
      void qc.invalidateQueries({ queryKey: keys.session });
    } catch (e) {
      setCodeErrors(e instanceof ApiError && Object.keys(e.fieldErrors).length ? e.fieldErrors : { _: [errorMessage(e)] });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card id="security" title="Password and recovery">
      <div className="space-y-4">
        <h3 className="font-semibold text-ink-900">Change your password</h3>
        {message && <Notice tone="danger">{message}</Notice>}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Current password" type="password" autoComplete="current-password" value={current} onChange={setCurrent} errors={errors['currentPassword']} />
          <TextField label="New password" type="password" autoComplete="new-password" value={next} onChange={setNext} errors={errors['newPassword']} description={`At least ${LIMITS.password.min} characters.`} />
        </div>
        <Button onPress={() => void changePassword()} isDisabled={busy || !current || !next} icon={<KeyRound aria-hidden="true" className="size-4" />}>
          Change password
        </Button>
      </div>
      <div className="space-y-4 border-t border-parchment-300 pt-5">
        <h3 className="font-semibold text-ink-900">Recovery code</h3>
        <p className="text-base text-ink-700">{user.hasRecoveryCode ? 'You have a recovery code. Making a new one stops the old one from working.' : 'You don’t have a recovery code yet. Without one, a forgotten password can’t be recovered, because Echoes sends no emails.'}</p>
        {code ? (
          <RecoveryCodeCard code={code} />
        ) : (
          <>
            {codeErrors['_'] && <Notice tone="danger">{codeErrors['_'][0]}</Notice>}
            <TextField label="Your password, to confirm" type="password" autoComplete="current-password" value={codePassword} onChange={setCodePassword} errors={codeErrors['currentPassword']} className="max-w-sm" />
            <Button variant="secondary" onPress={() => void newCode()} isDisabled={busy || !codePassword}>
              Make a new recovery code
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

function DeleteAccount() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    setBusy(true);
    setErrors({});
    setMessage(null);
    try {
      await api('/api/account', { method: 'DELETE', json: { password, confirm } });
      clearAllDrafts();
      qc.clear();
      window.location.assign('/');
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErrors(e.fieldErrors);
      else setMessage(errorMessage(e));
      setBusy(false);
    }
  };
  return (
    <Card id="delete" title="Delete your account">
      <p className="text-base text-ink-700">
        This deletes your account and everything in it: every memory, recording, photo, transcript, story, storybook and conversation, and every share you made or received. Files are erased within 10 minutes. It can’t be undone, so download everything first.
      </p>
      <Button variant="destructive" onPress={() => setOpen(true)} icon={<Trash2 aria-hidden="true" className="size-4" />}>
        Delete my account…
      </Button>
      <ModalDialog isOpen={open} onOpenChange={setOpen} title="Delete your account and every memory in it?" role="alertdialog">
        <div className="space-y-4">
          <p className="text-base text-ink-700">Everything you saved in Echoes is deleted for good. People you shared with lose access. This can’t be undone.</p>
          <p className="text-base text-ink-700">
            Haven’t downloaded your archive yet?{' '}
            <a href="/api/account/export" className="text-amber-700 underline underline-offset-4">
              Download everything first
            </a>
            .
          </p>
          {message && <Notice tone="danger">{message}</Notice>}
          <TextField label="Your password" type="password" autoComplete="current-password" value={password} onChange={setPassword} errors={errors['password']} />
          <TextField label="Type DELETE to confirm" value={confirm} onChange={setConfirm} errors={errors['confirm']} autoComplete="off" />
          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button variant="secondary" onPress={() => setOpen(false)} isDisabled={busy}>
              Keep my account
            </Button>
            <Button variant="destructive" onPress={() => void remove()} isDisabled={busy || !password || confirm !== 'DELETE'}>
              {busy ? 'Deleting…' : 'Delete everything'}
            </Button>
          </div>
        </div>
      </ModalDialog>
    </Card>
  );
}

export default function SettingsPage() {
  useDocumentTitle('Settings & privacy');
  const session = useSession();
  const user = session.data?.user;
  if (!user) return null;
  return (
    <div>
      <PageHeader eyebrow="Settings & privacy" title="Your archive, your choices" description={<>How Echoes looks after your memories is explained in plain words on the <TextLink href="/privacy">privacy page</TextLink>.</>} />
      <div className="grid gap-8 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="lg:sticky lg:top-4 lg:self-start">
          <ul className="flex flex-wrap gap-1.5 lg:flex-col">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="flex min-h-11 items-center rounded-input px-3 text-base text-ink-900 outline-none hover:bg-parchment-200 focus-visible:outline-2 focus-visible:outline-amber-700">
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 space-y-8">
          <Profile key={`${user.displayName}-${user.birthYear ?? ''}`} user={user} />
          <Comfort user={user} />
          <AiChoices />
          <Usage />
          <Sharing />
          <Security user={user} />
          <Card id="export" title="Download everything">
            <p className="text-base text-ink-700">
              A ZIP file with every memory and its details, every transcript and story version, your people, places, chapters, storybooks and conversations, your consent history, and every original file. It includes an <span className="font-mono text-sm">index.html</span> that opens in any browser, without Echoes. Passwords and search data are never included.
            </p>
            <a href="/api/account/export" className={buttonClass('primary', 'md', 'no-underline')}>
              <Download aria-hidden="true" className="size-4" /> Download my archive
            </a>
            <p className="text-sm text-ink-700">Large archives take a while to download. You can download once every 10 minutes.</p>
          </Card>
          <DeleteAccount />
        </div>
      </div>
    </div>
  );
}
