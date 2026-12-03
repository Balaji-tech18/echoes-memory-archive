// People, places and tags (Req 32–34). Echoes never recognizes faces: the person chooses who and
// where each memory is about.
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { MapPin, Plus, Tag, Trash2, UserRound } from 'lucide-react';
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components';
import type { PersonDto, PlaceDto, TagDto } from '#shared/api-types.ts';
import { api, errorMessage } from '../../api/client.ts';
import { invalidateArchive, keys, usePeople, usePlaces, useTags } from '../../api/queries.ts';
import { Button, ButtonLink, IconButton } from '../../components/ui/Button.tsx';
import { ConfirmDialog } from '../../components/ui/Dialog.tsx';
import { CardSkeletonGrid, EmptyState, Notice, PageHeader } from '../../components/ui/Feedback.tsx';
import { useAnnouncer } from '../../components/ui/LiveRegion.tsx';
import { ProvenanceBadge } from '../../components/memory/Provenance.tsx';
import { plural } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/hooks.ts';
import { ProfileEditor, type ProfileValues } from './ProfileEditor.tsx';

const tabClass = 'flex min-h-11 cursor-pointer items-center gap-2 rounded-input px-4 text-base font-semibold text-ink-700 outline-none data-focus-visible:outline-2 data-focus-visible:outline-amber-700 data-hovered:bg-parchment-200 data-selected:bg-ink-900 data-selected:text-ivory-50';
const emptyProfile: ProfileValues = { name: '', relationship: '', aliases: [], description: '' };

function PeopleTab() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useAnnouncer();
  const people = usePeople();
  const [adding, setAdding] = useState(false);
  const list = people.data ?? [];
  const create = async (v: ProfileValues) => {
    const res = await api<{ person: PersonDto; duplicates: { id: string; name: string }[] }>('/api/people', { method: 'POST', json: { displayName: v.name, relationship: v.relationship, aliases: v.aliases, description: v.description } });
    void qc.invalidateQueries({ queryKey: keys.people });
    setAdding(false);
    toast(`${res.person.displayName} was added.`, { action: { label: 'Open', onAction: () => void navigate(`/people/${res.person.id}`) } });
  };
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-2xl text-base text-ink-700">Echoes never recognizes faces or guesses who someone is. You choose the people in each memory.</p>
        {!adding && (
          <Button onPress={() => setAdding(true)} icon={<Plus aria-hidden="true" className="size-5" />}>
            Add a person
          </Button>
        )}
      </div>
      {adding && (
        <section aria-label="Add a person" className="rounded-card border border-parchment-300 bg-ivory-50 p-5">
          <ProfileEditor noun="person" initial={emptyProfile} existing={list.map((p) => ({ id: p.id, name: p.displayName, aliases: p.aliases }))} submitLabel="Add the person" onSubmit={create} onCancel={() => setAdding(false)} />
        </section>
      )}
      {people.isError && <Notice tone="danger">{errorMessage(people.error)}</Notice>}
      {people.isPending ? (
        <CardSkeletonGrid count={3} />
      ) : list.length === 0 ? (
        <EmptyState title="No one here yet" illustration={<UserRound className="size-14" />} action={<Button onPress={() => setAdding(true)}>Add a person</Button>}>
          Add the people in your memories: family, friends, teachers. Then every memory with them is one click away.
        </EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((p) => (
            <li key={p.id} className="relative rounded-card border border-parchment-300 bg-parchment-100 p-5 shadow-soft focus-within:shadow-lifted hover:shadow-lifted">
              <p className="font-display text-xl text-ink-900">
                <Link to={`/people/${p.id}`} className="outline-none after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:underline">
                  {p.displayName}
                </Link>
              </p>
              {p.relationship && <p className="text-base text-ink-700">{p.relationship}</p>}
              {p.aliases.length > 0 && <p className="mt-1 text-sm text-ink-700">Also called {p.aliases.join(', ')}</p>}
              <p className="mt-3 text-sm font-semibold text-ink-900">{plural(p.memoryCount, 'memory', 'memories')}</p>
              {p.isSample && (
                <div className="mt-2">
                  <ProvenanceBadge provenance="sample" />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PlacesTab() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { toast } = useAnnouncer();
  const places = usePlaces();
  const [adding, setAdding] = useState(false);
  const list = places.data ?? [];
  const create = async (v: ProfileValues) => {
    const place = await api<PlaceDto>('/api/places', { method: 'POST', json: { name: v.name, aliases: v.aliases, description: v.description } });
    void qc.invalidateQueries({ queryKey: keys.places });
    setAdding(false);
    toast(`${place.name} was added.`, { action: { label: 'Open', onAction: () => void navigate(`/places/${place.id}`) } });
  };
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-2xl text-base text-ink-700">Places are names you choose. Echoes doesn’t look up maps or copy GPS locations from photos.</p>
        {!adding && (
          <Button onPress={() => setAdding(true)} icon={<Plus aria-hidden="true" className="size-5" />}>
            Add a place
          </Button>
        )}
      </div>
      {adding && (
        <section aria-label="Add a place" className="rounded-card border border-parchment-300 bg-ivory-50 p-5">
          <ProfileEditor noun="place" initial={emptyProfile} existing={list.map((p) => ({ id: p.id, name: p.name, aliases: p.aliases }))} submitLabel="Add the place" onSubmit={create} onCancel={() => setAdding(false)} />
        </section>
      )}
      {places.isError && <Notice tone="danger">{errorMessage(places.error)}</Notice>}
      {places.isPending ? (
        <CardSkeletonGrid count={3} />
      ) : list.length === 0 ? (
        <EmptyState title="No places yet" illustration={<MapPin className="size-14" />} action={<Button onPress={() => setAdding(true)}>Add a place</Button>}>
          Add the towns, homes and schools in your memories, so you can ask where and when things happened.
        </EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((p) => (
            <li key={p.id} className="relative rounded-card border border-parchment-300 bg-parchment-100 p-5 shadow-soft focus-within:shadow-lifted hover:shadow-lifted">
              <p className="font-display text-xl text-ink-900">
                <Link to={`/places/${p.id}`} className="outline-none after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:underline">
                  {p.name}
                </Link>
              </p>
              {p.aliases.length > 0 && <p className="text-sm text-ink-700">Also called {p.aliases.join(', ')}</p>}
              <p className="mt-3 text-sm font-semibold text-ink-900">
                {plural(p.memoryCount, 'memory', 'memories')}
                {p.firstMemoryDate ? ` · first in ${p.firstMemoryDate.slice(0, 4)}` : ''}
              </p>
              {p.isSample && (
                <div className="mt-2">
                  <ProvenanceBadge provenance="sample" />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TagsTab() {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const tags = useTags();
  const [deleting, setDeleting] = useState<TagDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async (t: TagDto) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/tags/${t.id}`, { method: 'DELETE' });
      invalidateArchive(qc);
      toast(`The tag #${t.name} was deleted. Its memories stay.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  };
  const list = tags.data ?? [];
  return (
    <div className="space-y-4">
      {error && <Notice tone="danger">{error}</Notice>}
      {tags.isPending ? (
        <CardSkeletonGrid count={2} />
      ) : list.length === 0 ? (
        <EmptyState title="No tags yet" illustration={<Tag className="size-14" />} action={<ButtonLink href="/vault">Open the vault</ButtonLink>}>
          Add tags such as “recipes” or “school” when you edit a memory.
        </EmptyState>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {list.map((t) => (
            <li key={t.id} className="flex items-center gap-1 rounded-full border border-parchment-300 bg-ivory-50 py-0.5 pl-4 pr-1">
              <Link to={`/vault?tags=${encodeURIComponent(t.name)}`} className="rounded-sm text-base text-ink-900 underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-amber-700">
                #{t.name} <span className="text-sm text-ink-700">({t.memoryCount})</span>
              </Link>
              <IconButton label={`Delete the tag ${t.name}`} icon={<Trash2 className="size-4" />} onPress={() => setDeleting(t)} />
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog isOpen={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} title={`Delete the tag #${deleting?.name ?? ''}?`} confirmLabel="Delete the tag" destructive isPending={busy} onConfirm={() => deleting && void remove(deleting)}>
        <p>The tag is removed from {plural(deleting?.memoryCount ?? 0, 'memory', 'memories')}. The memories themselves stay.</p>
      </ConfirmDialog>
    </div>
  );
}

export default function PeoplePage() {
  useDocumentTitle('People & places');
  const [params, setParams] = useSearchParams();
  const tab = (['people', 'places', 'tags'] as const).find((t) => t === params.get('tab')) ?? 'people';
  return (
    <div>
      <PageHeader eyebrow="People & places" title="Who and where" description="The people and places in your memories, and the tags you’ve used." />
      <Tabs selectedKey={tab} onSelectionChange={(k) => setParams(k === 'people' ? {} : { tab: String(k) }, { replace: true })}>
        <TabList aria-label="People, places and tags" className="mb-8 flex flex-wrap gap-2 rounded-card bg-parchment-100 p-1.5">
          <Tab id="people" className={tabClass}>
            <UserRound aria-hidden="true" className="size-5" /> People
          </Tab>
          <Tab id="places" className={tabClass}>
            <MapPin aria-hidden="true" className="size-5" /> Places
          </Tab>
          <Tab id="tags" className={tabClass}>
            <Tag aria-hidden="true" className="size-5" /> Tags
          </Tab>
        </TabList>
        <TabPanel id="people" className="outline-none">
          <PeopleTab />
        </TabPanel>
        <TabPanel id="places" className="outline-none">
          <PlacesTab />
        </TabPanel>
        <TabPanel id="tags" className="outline-none">
          <TagsTab />
        </TabPanel>
      </Tabs>
    </div>
  );
}
