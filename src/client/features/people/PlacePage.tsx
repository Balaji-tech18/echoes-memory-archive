// A place's page (Req 34): linked memories in date order with the earliest one identified, and
// memories that mention the place without a link. No maps and no GPS (Req 34.3).
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Flag, Pencil, Trash2 } from 'lucide-react';
import type { PlaceDto } from '#shared/api-types.ts';
import { api, ApiError, errorMessage } from '../../api/client.ts';
import { invalidateArchive, keys, usePlace, usePlaces } from '../../api/queries.ts';
import { Button, ButtonLink } from '../../components/ui/Button.tsx';
import { ConfirmDialog, ModalDialog } from '../../components/ui/Dialog.tsx';
import { Badge, EmptyState, Notice, Skeleton } from '../../components/ui/Feedback.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { MemoryCard } from '../../components/memory/MemoryCard.tsx';
import { ProvenanceBadge } from '../../components/memory/Provenance.tsx';
import { dateLabel, plural } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { Mentions } from './Mentions.tsx';
import { ProfileEditor, type ProfileValues } from './ProfileEditor.tsx';

export default function PlacePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const query = usePlace(id);
  const places = usePlaces();
  const p = query.data;
  useDocumentTitle(p?.name ?? 'Place');
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (query.isPending) return <Skeleton className="h-64" />;
  if (query.isError || !p) {
    const notFound = query.error instanceof ApiError && query.error.status === 404;
    return (
      <EmptyState title={notFound ? 'We couldn’t find that place' : 'This page didn’t load'} action={<ButtonLink href="/people?tab=places">See all places</ButtonLink>}>
        {notFound ? 'It may have been deleted.' : errorMessage(query.error)}
      </EmptyState>
    );
  }
  const earliest = p.memories.find((m) => m.id === p.earliestMemoryId) ?? null;

  const save = async (v: ProfileValues) => {
    await api<PlaceDto>(`/api/places/${p.id}`, { method: 'PATCH', json: { name: v.name, aliases: v.aliases, description: v.description } });
    invalidateArchive(qc);
    void qc.invalidateQueries({ queryKey: keys.place(p.id) });
    toast('Place saved.');
    setEditing(false);
  };
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/places/${p.id}`, { method: 'DELETE' });
      invalidateArchive(qc);
      toast(`${p.name} was deleted. Its memories are still in your archive.`);
      void navigate('/people?tab=places');
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
      setDeleting(false);
    }
  };

  return (
    <article aria-labelledby="place-name" className="space-y-10">
      <nav aria-label="Breadcrumb" className="text-sm text-ink-700">
        <Link to="/people?tab=places" className="text-amber-700 underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-amber-700">
          Places
        </Link>
        <span aria-hidden="true"> / </span>
        <span aria-current="page">{p.name}</span>
      </nav>
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-amber-700">Place</p>
          <h1 id="place-name" className="mt-2 font-display text-3xl text-ink-900">
            {p.name}
          </h1>
          {p.aliases.length > 0 && <p className="mt-1 text-lg text-ink-700">Also called {p.aliases.join(', ')}</p>}
          <p className="mt-2 text-base text-ink-900">{plural(p.memoryCount, 'memory', 'memories')} here</p>
          {p.isSample && (
            <div className="mt-2">
              <ProvenanceBadge provenance="sample" />
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={`/timeline?places=${p.id}`} variant="secondary" icon={<CalendarDays aria-hidden="true" className="size-4" />}>
            On the timeline
          </ButtonLink>
          <Button variant="secondary" onPress={() => setEditing(true)} icon={<Pencil aria-hidden="true" className="size-4" />}>
            Edit
          </Button>
          <Button variant="quiet" onPress={() => setDeleting(true)} icon={<Trash2 aria-hidden="true" className="size-4" />}>
            Delete place
          </Button>
        </div>
      </header>
      {error && <Notice tone="danger">{error}</Notice>}
      {p.description && <p className="max-w-[70ch] whitespace-pre-wrap font-display text-lg leading-relaxed text-ink-900">{p.description}</p>}
      {earliest && (
        <Notice tone="info" title="Your earliest memory here">
          “{earliest.title}”, {dateLabel(earliest.date)}. Based on the dates saved in your archive.
        </Notice>
      )}
      {p.memories.length === 0 ? (
        <EmptyState title={`No memories linked to ${p.name} yet`} action={<ButtonLink href="/vault">Open the vault</ButtonLink>}>
          Link {p.name} when you edit a memory, or use the suggestions below.
        </EmptyState>
      ) : (
        <section aria-labelledby="place-memories">
          <h2 id="place-memories" className="mb-4 font-display text-xl text-ink-900">
            Memories at {p.name}, in date order
          </h2>
          <ol className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {p.memories.map((m) => (
              <li key={m.id} className="relative">
                {m.id === p.earliestMemoryId && (
                  <div className="mb-2">
                    <Badge tone="gold" icon={<Flag />}>
                      Earliest memory here
                    </Badge>
                  </div>
                )}
                <MemoryCard memory={m} />
              </li>
            ))}
          </ol>
        </section>
      )}
      <Mentions memories={p.unlinkedMentions} profile={{ kind: 'place', id: p.id, name: p.name }} />

      <ModalDialog isOpen={editing} onOpenChange={setEditing} title={`Edit ${p.name}`} size="lg">
        <ProfileEditor
          noun="place"
          selfId={p.id}
          initial={{ name: p.name, relationship: '', aliases: p.aliases, description: p.description }}
          existing={(places.data ?? []).map((x) => ({ id: x.id, name: x.name, aliases: x.aliases }))}
          submitLabel="Save the place"
          onSubmit={save}
          onCancel={() => setEditing(false)}
        />
      </ModalDialog>
      <ConfirmDialog isOpen={deleting} onOpenChange={setDeleting} title={`Delete the place “${p.name}”?`} confirmLabel="Delete the place" destructive isPending={busy} onConfirm={() => void remove()}>
        <p>The place and its links are removed. Every memory linked to it stays in your archive.</p>
      </ConfirmDialog>
    </article>
  );
}
