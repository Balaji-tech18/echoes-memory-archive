// Trash (Req 12.1): restore within 30 days, delete forever, or empty the trash.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Trash2 } from 'lucide-react';
import { LIMITS } from '#shared/limits.ts';
import { api, errorMessage } from '../../api/client.ts';
import { invalidateArchive, useMemoryList } from '../../api/queries.ts';
import { Button } from '../../components/ui/Button.tsx';
import { ConfirmDialog } from '../../components/ui/Dialog.tsx';
import { CardSkeletonGrid, EmptyState, Notice, PageHeader } from '../../components/ui/Feedback.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { KindIcon } from '../../components/memory/KindIcon.tsx';
import { dateLabel, formatTimestamp } from '../../lib/format.ts';
import { useDocumentTitle, useNow } from '../../lib/hooks.ts';
import type { MemorySummaryDto } from '#shared/api-types.ts';

export default function TrashPage() {
  useDocumentTitle('Trash');
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const query = useMemoryList({ trash: true, sort: 'added_desc' });
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const [forever, setForever] = useState<MemorySummaryDto | null>(null);
  const [emptying, setEmptying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = useNow();

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      invalidateArchive(qc);
      toast(done);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setForever(null);
      setEmptying(false);
    }
  };

  const daysLeft = (deletedAt: string | null) => {
    if (!deletedAt) return LIMITS.trashRetentionDays;
    const ms = new Date(deletedAt).getTime() + LIMITS.trashRetentionDays * 86400000 - now;
    return Math.max(0, Math.ceil(ms / 86400000));
  };

  return (
    <div>
      <PageHeader
        eyebrow="Trash"
        title="Recently deleted"
        description={`Memories stay here for ${LIMITS.trashRetentionDays} days, then they and everything made from them are deleted for good.`}
        actions={items.length > 0 ? <Button variant="destructive" onPress={() => setEmptying(true)} icon={<Trash2 aria-hidden="true" className="size-5" />}>Empty the trash</Button> : undefined}
      />
      {error && <Notice tone="danger" className="mb-4">{error}</Notice>}
      {query.isPending ? (
        <CardSkeletonGrid count={3} />
      ) : items.length === 0 ? (
        <EmptyState title="The trash is empty">Deleted memories wait here for {LIMITS.trashRetentionDays} days, so you can change your mind.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {items.map((m) => (
            <li key={m.id} className="flex flex-col gap-3 rounded-card border border-parchment-300 bg-parchment-100 p-4 sm:flex-row sm:items-center">
              <KindIcon kind={m.kind} className="size-6 shrink-0 text-amber-700" />
              <div className="min-w-0 flex-1">
                <p className="font-display text-lg text-ink-900">{m.title}</p>
                <p className="text-sm text-ink-700">
                  {dateLabel(m.date)} · deleted {m.deletedAt ? formatTimestamp(m.deletedAt) : ''} · {daysLeft(m.deletedAt)} days left
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" isDisabled={busy} onPress={() => void run(() => api(`/api/memories/${m.id}/restore`, { method: 'POST' }), `“${m.title}” is back in your vault.`)} icon={<RotateCcw aria-hidden="true" className="size-4" />}>
                  Restore
                </Button>
                <Button variant="destructive" size="sm" isDisabled={busy} onPress={() => setForever(m)}>
                  Delete forever
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog isOpen={!!forever} onOpenChange={(o) => !o && setForever(null)} title={`Delete “${forever?.title ?? ''}” forever?`} confirmLabel="Delete forever" destructive isPending={busy} onConfirm={() => forever && void run(() => api(`/api/memories/${forever.id}`, { method: 'DELETE' }), 'The memory was deleted for good.')}>
        <p>This deletes the memory, its files, transcripts, stories and highlights. Conversation answers that mentioned it will be cleared. This can’t be undone.</p>
      </ConfirmDialog>
      <ConfirmDialog isOpen={emptying} onOpenChange={setEmptying} title="Empty the trash?" confirmLabel={`Delete ${items.length} forever`} destructive isPending={busy} onConfirm={() => void run(() => api('/api/trash/empty', { method: 'POST' }), 'The trash is empty.')}>
        <p>Every memory in the trash, with all its files and everything made from it, will be deleted for good. This can’t be undone.</p>
      </ConfirmDialog>
    </div>
  );
}
