// Uploads with honest status (Req 7.1, 7.4–7.6): per-file progress, then "processing", and "ready"
// only after the server confirms processing succeeded. Failures show the server's reason.
import { useCallback, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, LoaderCircle, Upload } from 'lucide-react';
import { DropZone, FileTrigger, Button as AriaButton } from 'react-aria-components';
import type { MediaAssetDto, MemoryDetailDto } from '#shared/api-types.ts';
import { MEDIA_LIMITS, type MediaType } from '#shared/limits.ts';
import { UPLOAD_CONSENT_TEXT } from '#shared/vocab.ts';
import { api, ApiError, errorMessage, uploadWithProgress } from '../../api/client.ts';
import { formatBytes } from '../../lib/format.ts';
import { buttonClass } from '../ui/Button.tsx';
import { cn } from '../ui/cn.ts';
import { Checkbox } from '../ui/Field.tsx';
import { ProgressBar } from '../ui/Feedback.tsx';
import { useAnnouncer } from '../ui/LiveRegion.tsx';

export type UploadStatus = 'waiting' | 'uploading' | 'processing' | 'ready' | 'failed';

export interface UploadItem {
  key: string;
  name: string;
  size: number;
  mediaType: MediaType | null;
  status: UploadStatus;
  progress: number;
  error: string | null;
  memoryId: string | null;
  assetId: string | null;
}

export function mediaTypeOf(file: { type: string; name: string }): MediaType | null {
  const t = file.type;
  if (t.startsWith('image/')) return 'image';
  if (t.startsWith('audio/')) return 'audio';
  if (t.startsWith('video/')) return 'video';
  if (t === 'application/pdf') return 'document';
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'tif', 'tiff', 'avif', 'heic', 'heif'].includes(ext)) return 'image';
  if (['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'opus', 'flac', 'weba'].includes(ext)) return 'audio';
  if (['mp4', 'mov', 'webm', 'm4v'].includes(ext)) return 'video';
  if (ext === 'pdf') return 'document';
  return null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForProcessing(memoryId: string, assetId: string): Promise<MediaAssetDto | null> {
  for (let i = 0; i < 120; i++) {
    const d = await api<MemoryDetailDto>(`/api/memories/${memoryId}`).catch(() => null);
    const a = d?.media.find((m) => m.id === assetId);
    if (a && (a.status === 'ready' || a.status === 'failed')) return a;
    await sleep(i < 10 ? 1_000 : 2_500);
  }
  return null;
}

/** Uploads one file to a memory and reports each stage. Throws nothing: failures land in the item. */
export async function uploadFile(memoryId: string, file: File | Blob, name: string, mediaType: MediaType, update: (patch: Partial<UploadItem>) => void, extra?: { durationMs?: number; peaks?: number[] | null }): Promise<MediaAssetDto | null> {
  if (file.size > MEDIA_LIMITS[mediaType].maxBytes) {
    update({ status: 'failed', error: `This file is larger than ${formatBytes(MEDIA_LIMITS[mediaType].maxBytes)}, the most Echoes keeps for this kind of file.` });
    return null;
  }
  try {
    update({ status: 'uploading', progress: 0, memoryId });
    const init = await api<{ asset: MediaAssetDto; uploadUrl: string }>(`/api/memories/${memoryId}/media`, {
      method: 'POST',
      json: { fileName: name, declaredType: file.type, sizeBytes: file.size, mediaType, consentConfirmed: true },
    });
    update({ assetId: init.asset.id });
    await uploadWithProgress<MediaAssetDto>(init.uploadUrl, file, (p) => update({ progress: Math.round(p * 100) }));
    if (extra?.peaks || extra?.durationMs) {
      await api(`/api/media/${init.asset.id}`, { method: 'PATCH', json: { ...(extra.peaks ? { waveform: extra.peaks } : {}), ...(extra.durationMs ? { durationMs: extra.durationMs } : {}) } }).catch(() => undefined);
    }
    update({ status: 'processing', progress: 100 });
    const done = await waitForProcessing(memoryId, init.asset.id);
    if (!done) {
      update({ status: 'processing', error: 'Still processing. You can leave this page; Echoes will finish in the background.' });
      return null;
    }
    if (done.status === 'failed') update({ status: 'failed', error: done.errorMessage ?? 'Processing failed.' });
    else update({ status: 'ready', error: null });
    return done;
  } catch (error) {
    update({ status: 'failed', error: error instanceof ApiError || error instanceof Error ? errorMessage(error) : 'The upload failed.' });
    return null;
  }
}

export function useUploads() {
  const [items, setItems] = useState<UploadItem[]>([]);
  const counter = useRef(0);
  const add = useCallback((file: { name: string; size: number; type: string }) => {
    const key = `u${++counter.current}`;
    const item: UploadItem = { key, name: file.name, size: file.size, mediaType: mediaTypeOf(file), status: 'waiting', progress: 0, error: null, memoryId: null, assetId: null };
    setItems((list) => [...list, item]);
    return key;
  }, []);
  const update = useCallback((key: string, patch: Partial<UploadItem>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i))), []);
  const clear = useCallback(() => setItems((list) => list.filter((i) => i.status === 'uploading' || i.status === 'processing')), []);
  return { items, add, update, clear };
}

const STATUS_TEXT: Record<UploadStatus, string> = { waiting: 'Waiting', uploading: 'Uploading', processing: 'Processing', ready: 'Ready', failed: 'Failed' };

export function UploadList({ items }: { items: readonly UploadItem[] }) {
  if (items.length === 0) return null;
  return (
    <ul aria-label="Uploads" className="mt-4 space-y-3">
      {items.map((i) => (
        <li key={i.key} className="rounded-card border border-parchment-300 bg-ivory-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 truncate font-semibold text-ink-900">{i.name}</span>
            <span className={cn('flex items-center gap-1.5 text-sm font-semibold', i.status === 'failed' ? 'text-danger-700' : i.status === 'ready' ? 'text-success-700' : 'text-ink-700')}>
              {i.status === 'ready' && <CircleCheck aria-hidden="true" className="size-4" />}
              {i.status === 'failed' && <CircleAlert aria-hidden="true" className="size-4" />}
              {(i.status === 'uploading' || i.status === 'processing') && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
              {STATUS_TEXT[i.status]}
            </span>
          </div>
          {i.status === 'uploading' && <ProgressBar label={`Uploading ${i.name}`} value={i.progress} className="mt-2" />}
          {i.error && <p className={cn('mt-2 text-sm', i.status === 'failed' ? 'text-danger-700' : 'text-ink-700')}>{i.error}</p>}
        </li>
      ))}
    </ul>
  );
}

/** Drop zone plus a keyboard-accessible file picker, with the permission confirmation (Req 7.1, 7.5). */
export function UploadDropZone({ onFiles, accept, multiple = true, consented, onConsentedChange, label = 'Drop photos, recordings, videos or PDFs here' }: { onFiles: (files: File[]) => void; accept?: string[]; multiple?: boolean; consented: boolean; onConsentedChange: (v: boolean) => void; label?: string }) {
  const { announce } = useAnnouncer();
  const take = (files: File[]) => {
    if (!consented) {
      announce('Please confirm you have permission before uploading.');
      return;
    }
    const batch = files.slice(0, 20);
    if (files.length > 20) announce('Only the first 20 files were added. Add the rest in another batch.');
    onFiles(batch);
  };
  return (
    <div className="space-y-3">
      <div className="rounded-card bg-parchment-100 p-4">
        <Checkbox isSelected={consented} onChange={onConsentedChange}>
          {UPLOAD_CONSENT_TEXT}
        </Checkbox>
      </div>
      <DropZone
        isDisabled={!consented}
        onDrop={async (e) => {
          const files: File[] = [];
          for (const item of e.items) if (item.kind === 'file') files.push(await item.getFile());
          take(files);
        }}
        className={cn(
          'flex flex-col items-center justify-center gap-4 rounded-card border-2 border-dashed px-6 py-10 text-center transition-colors outline-none',
          'data-drop-target:border-amber-700 data-drop-target:bg-chapter-amber data-focus-visible:outline-2 data-focus-visible:outline-amber-700',
          consented ? 'border-ink-500 bg-ivory-50' : 'border-parchment-300 bg-parchment-100 opacity-70',
        )}
      >
        <Upload aria-hidden="true" className="size-10 text-amber-700" />
        <p className="text-lg text-ink-900">{label}</p>
        <p className="text-sm text-ink-700">Photos up to 20 MB · recordings up to 25 MB · videos up to 100 MB · PDFs up to 25 MB · up to 20 files at a time</p>
        <FileTrigger allowsMultiple={multiple} {...(accept ? { acceptedFileTypes: accept } : {})} onSelect={(list) => list && take([...list])}>
          <AriaButton isDisabled={!consented} className={buttonClass('secondary')}>
            Choose files
          </AriaButton>
        </FileTrigger>
      </DropZone>
    </div>
  );
}
