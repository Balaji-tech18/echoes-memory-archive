// Honest processing status (Req 13.3–13.6): each file and background job with its state, the
// server's reason for any failure, a retry action and a manual alternative. Changes are announced.
import { useEffect, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, LoaderCircle } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import type { JobDto, MediaAssetDto } from '#shared/api-types.ts';
import { JOB_LABELS } from '#shared/vocab.ts';
import { api, errorMessage } from '../../api/client.ts';
import { invalidateArchive } from '../../api/queries.ts';
import { Button, ButtonLink } from '../ui/Button.tsx';
import { useAnnouncer } from '../ui/LiveRegion.tsx';

/** The newest job for each kind and file; older attempts stay in the history but aren't shown. */
export function latestJobs(jobs: readonly JobDto[]): JobDto[] {
  const byKey = new Map<string, JobDto>();
  for (const j of jobs) {
    const key = `${j.kind}:${j.mediaAssetId ?? ''}`;
    const current = byKey.get(key);
    if (!current || current.createdAt < j.createdAt) byKey.set(key, j);
  }
  return [...byKey.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export const isActive = (j: Pick<JobDto, 'status'>) => j.status === 'queued' || j.status === 'running';

/** Announces when a job finishes or fails, so screen-reader users hear asynchronous changes (Req 47.8). */
export function useJobAnnouncements(jobs: readonly JobDto[]): void {
  const { announce } = useAnnouncer();
  const seen = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    const previous = seen.current;
    const next = new Map(jobs.map((j) => [j.id, j.status]));
    seen.current = next;
    if (!previous) return;
    for (const j of jobs) {
      const before = previous.get(j.id);
      if (!before || before === j.status) continue;
      if (j.status === 'succeeded') announce(`${JOB_LABELS[j.kind]}: done.`);
      if (j.status === 'failed') announce(`${JOB_LABELS[j.kind]} failed. ${j.errorMessage ?? ''}`);
    }
  }, [jobs, announce]);
}

export function JobsPanel({ memoryId, jobs, media, studioHref }: { memoryId: string; jobs: readonly JobDto[]; media: readonly MediaAssetDto[]; studioHref?: string | null }) {
  const qc = useQueryClient();
  const { toast } = useAnnouncer();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useJobAnnouncements(jobs);

  const latest = latestJobs(jobs).filter((j) => j.kind !== 'media_derivatives' && (j.status === 'failed' || (isActive(j) && j.kind !== 'index_memory')));
  const files = media.filter((m) => m.status !== 'ready');
  if (latest.length === 0 && files.length === 0) return null;
  const fileName = (assetId: string | null) => media.find((m) => m.id === assetId)?.originalFilename;

  const retry = async (key: string, path: string) => {
    setBusy(key);
    setError(null);
    try {
      await api(path, { method: 'POST' });
      invalidateArchive(qc);
      toast('Trying again. The status below updates by itself.', { tone: 'info' });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby={`jobs-${memoryId}`} className="rounded-card border border-parchment-300 bg-parchment-100 p-5">
      <h2 id={`jobs-${memoryId}`} className="mb-3 font-display text-lg text-ink-900">
        What Echoes is doing
      </h2>
      {error && <p className="mb-3 text-base text-danger-700">{error}</p>}
      <ul className="space-y-3">
        {files.map((f) => (
          <li key={f.id} className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {f.status === 'failed' ? <CircleAlert aria-hidden="true" className="size-5 shrink-0 text-danger-700" /> : <LoaderCircle aria-hidden="true" className="size-5 shrink-0 animate-spin text-amber-700" />}
            <p className="flex-1 text-base text-ink-900">
              {f.status === 'failed' ? (
                <>
                  <span className="font-semibold">“{f.originalFilename}” couldn’t be processed.</span> {f.errorMessage ?? ''}
                </>
              ) : f.status === 'pending' ? (
                `“${f.originalFilename}” is waiting for its upload to finish.`
              ) : (
                `Preparing “${f.originalFilename}”…`
              )}
            </p>
            {f.status === 'failed' && (
              <Button variant="secondary" size="sm" isDisabled={busy !== null} onPress={() => void retry(f.id, `/api/media/${f.id}/retry`)}>
                {busy === f.id ? 'Trying again…' : 'Try again'}
              </Button>
            )}
          </li>
        ))}
        {latest.map((j) => {
          const name = fileName(j.mediaAssetId);
          return (
            <li key={j.id} className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {j.status === 'failed' ? <CircleAlert aria-hidden="true" className="size-5 shrink-0 text-danger-700" /> : j.status === 'succeeded' ? <CircleCheck aria-hidden="true" className="size-5 shrink-0 text-success-700" /> : <LoaderCircle aria-hidden="true" className="size-5 shrink-0 animate-spin text-amber-700" />}
              <p className="flex-1 text-base text-ink-900">
                <span className="font-semibold">
                  {JOB_LABELS[j.kind]}
                  {name ? ` (“${name}”)` : ''}
                </span>
                {j.status === 'queued' && ' — waiting to start.'}
                {j.status === 'running' && ` — working${j.attempts > 1 ? `, attempt ${j.attempts} of ${j.maxAttempts}` : ''}…`}
                {j.status === 'failed' && <> — didn’t work. {j.errorMessage ?? 'Please try again.'}</>}
              </p>
              {j.status === 'failed' && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" isDisabled={busy !== null} onPress={() => void retry(j.id, `/api/jobs/${j.id}/retry`)}>
                    {busy === j.id ? 'Trying again…' : 'Try again'}
                  </Button>
                  {studioHref && (j.kind === 'transcribe' || j.kind === 'draft_story') && (
                    <ButtonLink href={studioHref} variant="quiet" size="sm">
                      {j.kind === 'transcribe' ? 'Type the transcript yourself' : 'Write the story yourself'}
                    </ButtonLink>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
