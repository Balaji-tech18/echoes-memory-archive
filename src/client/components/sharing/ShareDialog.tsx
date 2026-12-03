// Share one memory or one published storybook with a specific person (Req 39.1–39.3). The invite
// link is shown once; existing invites list who accepted and can be withdrawn.
import { useState } from 'react';
import { Copy, Link2, UserX } from 'lucide-react';
import type { ShareCreatedDto, ShareSummaryDto } from '#shared/api-types.ts';
import { LIMITS } from '#shared/limits.ts';
import { api, ApiError, errorMessage } from '../../api/client.ts';
import { formatTimestamp } from '../../lib/format.ts';
import { Button } from '../ui/Button.tsx';
import { ModalDialog } from '../ui/Dialog.tsx';
import { Badge, Notice } from '../ui/Feedback.tsx';
import { Checkbox, SelectField, TextField } from '../ui/Field.tsx';
import { useAnnouncer } from '../ui/LiveRegion.tsx';

const EXPIRY = [1, 3, 7, 14, 30].map((d) => ({ id: String(d), label: d === 1 ? '1 day' : `${d} days` }));

const STATUS: Record<ShareSummaryDto['status'], { label: string; tone: 'neutral' | 'success' | 'danger' | 'warning' }> = {
  pending: { label: 'Not opened yet', tone: 'warning' },
  accepted: { label: 'Accepted', tone: 'success' },
  revoked: { label: 'Withdrawn', tone: 'neutral' },
  expired: { label: 'Expired', tone: 'neutral' },
};

export function ShareList({ shares, onChanged }: { shares: readonly ShareSummaryDto[]; onChanged: () => void }) {
  const { toast } = useAnnouncer();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const revoke = async (s: ShareSummaryDto) => {
    setBusy(s.id);
    setError(null);
    try {
      await api(`/api/shares/${s.id}`, { method: 'DELETE' });
      toast(s.grantee ? `${s.grantee.displayName} can no longer open it.` : 'The invite was withdrawn.');
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  if (shares.length === 0) return <p className="text-base text-ink-700">Not shared with anyone yet.</p>;
  return (
    <>
      {error && <p className="mb-2 text-base text-danger-700">{error}</p>}
      <ul className="space-y-2">
        {shares.map((s) => (
          <li key={s.id} className="flex flex-col gap-2 rounded-card border border-parchment-300 bg-ivory-50 p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-ink-900">
                {s.grantee ? `${s.grantee.displayName} (${s.grantee.email})` : s.recipientLabel || 'Unnamed invite'}
                {s.grantee && s.recipientLabel ? <span className="font-normal text-ink-700"> · {s.recipientLabel}</span> : null}
              </p>
              <p className="text-sm text-ink-700">
                Created {formatTimestamp(s.createdAt)}
                {s.status === 'pending' ? ` · link expires ${formatTimestamp(s.expiresAt)}` : ''}
                {s.redeemedAt ? ` · accepted ${formatTimestamp(s.redeemedAt)}` : ''}
                {s.allowDownload ? ' · may download the PDF' : ''}
              </p>
            </div>
            <Badge tone={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge>
            {(s.status === 'pending' || s.status === 'accepted') && (
              <Button variant="secondary" size="sm" isDisabled={busy !== null} onPress={() => void revoke(s)} icon={<UserX aria-hidden="true" className="size-4" />}>
                {busy === s.id ? 'Withdrawing…' : 'Withdraw access'}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export function ShareDialog({
  isOpen,
  onOpenChange,
  target,
  shares,
  onChanged,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  target: { kind: 'memory' | 'storybook'; id: string; title: string };
  shares: readonly ShareSummaryDto[];
  onChanged: () => void;
}) {
  const { announce } = useAnnouncer();
  const [label, setLabel] = useState('');
  const [days, setDays] = useState(String(LIMITS.shareExpiryDays.default));
  const [allowDownload, setAllowDownload] = useState(false);
  const [created, setCreated] = useState<ShareCreatedDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const close = (open: boolean) => {
    if (!open) {
      setCreated(null);
      setCopied(false);
      setError(null);
      setLabel('');
    }
    onOpenChange(open);
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const share = await api<ShareCreatedDto>('/api/shares', {
        method: 'POST',
        json: {
          storybookId: target.kind === 'storybook' ? target.id : null,
          memoryId: target.kind === 'memory' ? target.id : null,
          recipientLabel: label.trim(),
          expiresInDays: Number(days),
          allowDownload: target.kind === 'storybook' && allowDownload,
        },
      });
      setCreated(share);
      announce('Invite link created. Copy it and send it yourself.');
      onChanged();
    } catch (e) {
      setError(e instanceof ApiError && e.fieldErrors['recipientLabel'] ? (e.fieldErrors['recipientLabel'][0] ?? e.message) : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.inviteUrl);
      setCopied(true);
      announce('Invite link copied.');
    } catch {
      announce('Copying didn’t work. Select the link and copy it by hand.');
    }
  };

  return (
    <ModalDialog isOpen={isOpen} onOpenChange={close} title={`Share “${target.title}”`} size="lg">
      <div className="space-y-6">
        <p className="text-base text-ink-700">
          Only the person who opens the link while signed in to their own Echoes account can see this {target.kind === 'storybook' ? 'storybook' : 'memory'}, read-only. The link works once and expires. Nothing becomes public.
        </p>
        {created ? (
          <div className="space-y-3 rounded-card border-2 border-dashed border-amber-700 bg-chapter-amber p-4">
            <p className="font-semibold text-ink-900">Send this link to {created.recipientLabel || 'them'} yourself</p>
            <p className="select-all break-all rounded-input bg-ivory-50 p-3 font-mono text-sm text-ink-900">{created.inviteUrl}</p>
            <div className="flex flex-wrap gap-3">
              <Button onPress={() => void copy()} icon={<Copy aria-hidden="true" className="size-4" />}>
                {copied ? 'Copied' : 'Copy link'}
              </Button>
              <Button variant="secondary" onPress={() => setCreated(null)}>
                Make another invite
              </Button>
            </div>
            <p className="text-sm text-ink-700">Echoes shows this link only once and doesn’t send emails. It expires on {formatTimestamp(created.expiresAt)}.</p>
          </div>
        ) : (
          <div className="space-y-4">
            {error && <Notice tone="danger">{error}</Notice>}
            <TextField label="Who is this for? (only you see this)" value={label} onChange={setLabel} maxLength={LIMITS.recipientLabel.max} placeholder="Priya, my daughter" />
            <SelectField label="The link expires after" value={days} onChange={setDays} options={EXPIRY} className="max-w-xs" />
            {target.kind === 'storybook' && (
              <Checkbox isSelected={allowDownload} onChange={setAllowDownload}>
                Let them download the storybook as a PDF
              </Checkbox>
            )}
            <Button onPress={() => void create()} isDisabled={busy} icon={<Link2 aria-hidden="true" className="size-4" />}>
              {busy ? 'Creating…' : 'Create invite link'}
            </Button>
          </div>
        )}
        <div>
          <h3 className="mb-2 font-display text-lg text-ink-900">People with access</h3>
          <ShareList shares={shares} onChanged={onChanged} />
        </div>
      </div>
    </ModalDialog>
  );
}
