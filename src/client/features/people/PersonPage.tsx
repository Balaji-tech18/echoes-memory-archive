// A person's page (Req 32–33): the profile, every linked memory in date order with a small
// timeline, memories that mention them without a link, and the people they share memories with.
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, CalendarDays, Pencil, Trash2 } from 'lucide-react';
import type { PersonDto } from '#shared/api-types.ts';
import { groupTimeline } from '#shared/timeline.ts';
import { api, ApiError, errorMessage } from '../../api/client.ts';
import { invalidateArchive, keys, usePeople, usePerson } from '../../api/queries.ts';
import { Button, ButtonLink, TextLink } from '../../components/ui/Button.tsx';
import { ConfirmDialog, ModalDialog } from '../../components/ui/Dialog.tsx';
import { EmptyState, Notice, Skeleton } from '../../components/ui/Feedback.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { MemoryCard } from '../../components/memory/MemoryCard.tsx';
import { ProvenanceBadge } from '../../components/memory/Provenance.tsx';
import { plural } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { Mentions } from './Mentions.tsx';
import { ProfileEditor, type ProfileValues } from './ProfileEditor.tsx';

export default function PersonPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const query = usePerson(id);
  const people = usePeople();
  const p = query.data;
  useDocumentTitle(p?.displayName ?? 'Person');
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const years = useMemo(() => {
    const rows = (p?.memories ?? []).map((m) => ({ id: m.id, precision: m.date.precision, start: m.date.start, end: m.date.end, createdAt: m.createdAt, m }));
    return groupTimeline(rows, 'year');
  }, [p?.memories]);

  if (query.isPending) return <Skeleton className="h-64" />;
  if (query.isError || !p) {
    return (
      <EmptyState title={query.error instanceof ApiError && query.error.status === 404 ? 'We couldn’t find that person' : 'This page didn’t load'} action={<ButtonLink href="/people">See everyone</ButtonLink>}>
        {query.error instanceof ApiError && query.error.status === 404 ? 'The profile may have been deleted.' : errorMessage(query.error)}
      </EmptyState>
    );
  }

  const save = async (v: ProfileValues) => {
    await api<PersonDto>(`/api/people/${p.id}`, { method: 'PATCH', json: { displayName: v.name, relationship: v.relationship, aliases: v.aliases, description: v.description } });
    invalidateArchive(qc);
    void qc.invalidateQueries({ queryKey: keys.person(p.id) });
    toast('Profile saved.');
    setEditing(false);
  };
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/people/${p.id}`, { method: 'DELETE' });
      invalidateArchive(qc);
      toast(`${p.displayName}’s profile was deleted. Their memories are still in your archive.`);
      void navigate('/people');
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
      setDeleting(false);
    }
  };

  return (
    <article aria-labelledby="person-name" className="space-y-10">
      <nav aria-label="Breadcrumb" className="text-sm text-ink-700">
        <Link to="/people" className="text-amber-700 underline underline-offset-4 outline-none focus-visible:outline-2 focus-visible:outline-amber-700">
          People & places
        </Link>
        <span aria-hidden="true"> / </span>
        <span aria-current="page">{p.displayName}</span>
      </nav>
      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <p className="font-mono text-xs uppercase tracking-[0.14em] text-amber-700">{p.relationship || 'Person'}</p>
          <h1 id="person-name" className="mt-2 font-display text-3xl text-ink-900">
            {p.displayName}
          </h1>
          {p.aliases.length > 0 && <p className="mt-1 text-lg text-ink-700">Also called {p.aliases.join(', ')}</p>}
          <p className="mt-2 text-base text-ink-900">{plural(p.memoryCount, 'memory', 'memories')} together</p>
          {p.isSample && (
            <div className="mt-2">
              <ProvenanceBadge provenance="sample" />
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={`/timeline?people=${p.id}`} variant="secondary" icon={<CalendarDays aria-hidden="true" className="size-4" />}>
            Their golden thread
          </ButtonLink>
          {p.memories.length > 0 && (
            <ButtonLink href={`/storybooks?new=1&memoryIds=${p.memories.slice(0, 200).map((m) => m.id).join(',')}`} variant="secondary" icon={<BookOpen aria-hidden="true" className="size-4" />}>
              Make a storybook
            </ButtonLink>
          )}
          <Button variant="secondary" onPress={() => setEditing(true)} icon={<Pencil aria-hidden="true" className="size-4" />}>
            Edit
          </Button>
          <Button variant="quiet" onPress={() => setDeleting(true)} icon={<Trash2 aria-hidden="true" className="size-4" />}>
            Delete profile
          </Button>
        </div>
      </header>

      {error && <Notice tone="danger">{error}</Notice>}
      {p.duplicates.length > 0 && (
        <Notice tone="warning" title="This might be the same person as another profile">
          {p.duplicates.map((d, i) => (
            <span key={d.id}>
              {i > 0 ? ', ' : ''}
              <TextLink href={`/people/${d.id}`}>{d.name}</TextLink>
            </span>
          ))}{' '}
          share a name with {p.displayName}. If they are the same person, link the memories to one profile and delete the other.
        </Notice>
      )}
      {p.description && <p className="max-w-[70ch] whitespace-pre-wrap font-display text-lg leading-relaxed text-ink-900">{p.description}</p>}

      {p.memories.length === 0 ? (
        <EmptyState title={`No memories linked to ${p.displayName} yet`} action={<ButtonLink href="/vault">Open the vault</ButtonLink>}>
          Link {p.displayName} when you edit a memory, or use the suggestions below.
        </EmptyState>
      ) : (
        <div className="grid gap-10 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <nav aria-label={`A small timeline of ${p.displayName}`} className="lg:sticky lg:top-4 lg:self-start">
            <h2 className="mb-3 font-display text-lg text-ink-900">Through the years</h2>
            <ol className="relative space-y-3 border-l-2 border-amber-700 pl-4">
              {years.groups.map((g) => (
                <li key={g.key}>
                  <p className="font-mono text-xs uppercase tracking-[0.12em] text-amber-700">{g.level === 'decade' ? `${g.year}s` : g.year}</p>
                  <ul>
                    {g.items.map((r) => (
                      <li key={r.id}>
                        <Link to={`/memories/${r.id}`} className="text-base text-ink-900 underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-amber-700">
                          {r.m.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
              {years.undated.length > 0 && (
                <li>
                  <p className="font-mono text-xs uppercase tracking-[0.12em] text-ink-700">Undated</p>
                  <p className="text-base text-ink-700">{plural(years.undated.length, 'memory', 'memories')}</p>
                </li>
              )}
            </ol>
          </nav>
          <section aria-labelledby="memories-heading">
            <h2 id="memories-heading" className="mb-4 font-display text-xl text-ink-900">
              Memories with {p.displayName}
            </h2>
            <div className="grid gap-5 sm:grid-cols-2">
              {p.memories.map((m) => (
                <MemoryCard key={m.id} memory={m} />
              ))}
            </div>
          </section>
        </div>
      )}

      {p.sharedExperiences.length > 0 && (
        <section aria-labelledby="shared-heading">
          <h2 id="shared-heading" className="mb-2 font-display text-xl text-ink-900">
            Shared experiences
          </h2>
          <p className="mb-4 text-base text-ink-700">People who appear in memories with {p.displayName}, most shared first.</p>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {p.sharedExperiences.map((s) => (
              <li key={s.person.id} className="rounded-card border border-parchment-300 bg-parchment-100 p-4">
                <TextLink href={`/people/${s.person.id}`} className="font-display text-lg">
                  {s.person.name}
                </TextLink>
                <p className="text-sm text-ink-700">
                  {s.person.relationship ? `${s.person.relationship} · ` : ''}
                  {plural(s.count, 'memory', 'memories')} together
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Mentions memories={p.unlinkedMentions} profile={{ kind: 'person', id: p.id, name: p.displayName }} />

      <ModalDialog isOpen={editing} onOpenChange={setEditing} title={`Edit ${p.displayName}`} size="lg">
        <ProfileEditor
          noun="person"
          selfId={p.id}
          initial={{ name: p.displayName, relationship: p.relationship, aliases: p.aliases, description: p.description }}
          existing={(people.data ?? []).map((x) => ({ id: x.id, name: x.displayName, aliases: x.aliases }))}
          submitLabel="Save the profile"
          onSubmit={save}
          onCancel={() => setEditing(false)}
        />
      </ModalDialog>
      <ConfirmDialog isOpen={deleting} onOpenChange={setDeleting} title={`Delete ${p.displayName}’s profile?`} confirmLabel="Delete the profile" destructive isPending={busy} onConfirm={() => void remove()}>
        <p>The profile and its links are removed. Every memory with {p.displayName} stays in your archive.</p>
      </ConfirmDialog>
    </article>
  );
}
