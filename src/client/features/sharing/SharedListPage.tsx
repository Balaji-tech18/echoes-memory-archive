// Shared with me (Req 39.4): the storybooks and memories other people shared with this account.
import { Link } from 'react-router';
import { BookOpen, FileHeart } from 'lucide-react';
import { errorMessage } from '../../api/client.ts';
import { useSharedWithMe } from '../../api/queries.ts';
import { CardSkeletonGrid, EmptyState, Notice, PageHeader } from '../../components/ui/Feedback.tsx';
import { formatTimestamp } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/hooks.ts';

export default function SharedListPage() {
  useDocumentTitle('Shared with me');
  const shared = useSharedWithMe();
  const items = shared.data ?? [];
  return (
    <div>
      <PageHeader eyebrow="Shared with me" title="From the people who share with you" description="Read-only storybooks and memories. They never appear in your own vault, searches or conversations." />
      {shared.isError && <Notice tone="danger">{errorMessage(shared.error)}</Notice>}
      {shared.isPending ? (
        <CardSkeletonGrid count={2} />
      ) : items.length === 0 ? (
        <EmptyState title="Nothing has been shared with you yet" illustration={<FileHeart className="size-14" />}>
          When someone sends you an Echoes invite link, open it while you’re signed in, and what they shared appears here.
        </EmptyState>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((i) => (
            <li key={i.shareId} className="relative rounded-card border border-parchment-300 bg-parchment-100 p-5 shadow-soft focus-within:shadow-lifted hover:shadow-lifted">
              <p className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.12em] text-amber-700">
                {i.kind === 'storybook' ? <BookOpen aria-hidden="true" className="size-4" /> : <FileHeart aria-hidden="true" className="size-4" />}
                {i.kind === 'storybook' ? 'Storybook' : 'Memory'} from {i.ownerName}
              </p>
              <p className="mt-2 font-display text-xl text-ink-900">
                <Link to={`/shared/${i.shareId}`} className="outline-none after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:underline">
                  {i.title}
                </Link>
              </p>
              <p className="mt-2 text-sm text-ink-700">
                Shared {formatTimestamp(i.grantedAt)}
                {i.allowDownload ? ' · you may download the PDF' : ''}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
