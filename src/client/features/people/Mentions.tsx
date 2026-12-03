// Memories that mention a person's or place's name without being linked (Req 33.1, 34.2), each with
// a one-click link action. Found by matching names and aliases, not by AI.
import { useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { MemorySummaryDto } from '#shared/api-types.ts';
import { KIND_LABELS } from '#shared/vocab.ts';
import { api, errorMessage } from '../../api/client.ts';
import { invalidateArchive } from '../../api/queries.ts';
import { Button } from '../../components/ui/Button.tsx';
import { Badge } from '../../components/ui/Feedback.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { dateLabelShort } from '../../lib/format.ts';

export function Mentions({ memories, profile }: { memories: readonly MemorySummaryDto[]; profile: { kind: 'person' | 'place'; id: string; name: string } }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (memories.length === 0) return null;
  const link = async (m: MemorySummaryDto) => {
    setBusy(m.id);
    setError(null);
    try {
      const personIds = m.people.map((p) => p.id);
      const placeIds = m.places.map((p) => p.id);
      await api(`/api/memories/${m.id}/links`, {
        method: 'PUT',
        json: { personIds: profile.kind === 'person' ? [...personIds, profile.id] : personIds, placeIds: profile.kind === 'place' ? [...placeIds, profile.id] : placeIds, tags: m.tags },
      });
      invalidateArchive(qc);
      toast(`“${m.title}” is now linked to ${profile.name}.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <section aria-labelledby="mentions-heading" className="space-y-3 rounded-card border border-dashed border-parchment-300 bg-parchment-100/60 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="mentions-heading" className="font-display text-xl text-ink-900">
          Mentioned but not linked
        </h2>
        <Badge>Found by matching names (not AI)</Badge>
      </div>
      <p className="text-base text-ink-700">These memories use the name {profile.name} or one of its other names. Link the ones that are about them.</p>
      {error && <p className="text-base text-danger-700">{error}</p>}
      <ul className="space-y-2">
        {memories.map((m) => (
          <li key={m.id} className="flex flex-col gap-2 rounded-card bg-ivory-50 p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <Link to={`/memories/${m.id}`} className="font-display text-lg text-ink-900 underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-amber-700">
                {m.title}
              </Link>
              <p className="text-sm text-ink-700">
                {KIND_LABELS[m.kind]} · {dateLabelShort(m.date)}
              </p>
            </div>
            <Button variant="secondary" size="sm" isDisabled={busy !== null} onPress={() => void link(m)}>
              {busy === m.id ? 'Linking…' : `Link to ${profile.name}`}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
