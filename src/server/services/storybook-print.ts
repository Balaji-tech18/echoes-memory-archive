// Builds the print model of a storybook for the PDF (Req 38). The owner's version is built inside the
// owner's transaction; recipients get theirs from the share-access projection.
import type { Writable } from 'node:stream';
import { formatMemoryDate } from '#shared/memory-date.ts';
import { PROVENANCE_LABELS } from '#shared/vocab.ts';
import type { StorybookDetailDto } from '#shared/api-types.ts';
import type { AppDeps } from '../deps.ts';
import { renderStorybookPdf, type PrintEntry, type PrintModel } from '../pdf/storybook-pdf.ts';
import { mediaKey } from '../storage/types.ts';
import { readObject } from './media.ts';
import { entryText } from '#shared/entry-text.ts';

export { entryText };

export function printModelFromDetail(book: StorybookDetailDto, exportedOn: string): PrintModel {
  const entries: PrintEntry[] = book.entries.map((e) => {
    const { text, provenance } = entryText(e.memory);
    const excluded = new Set(e.excludedMediaIds);
    return {
      title: e.memory.title,
      dateLabel: formatMemoryDate(e.memory.date),
      text,
      textProvenance: PROVENANCE_LABELS[provenance],
      textIsAiAssisted: provenance === 'ai_assisted' || provenance === 'ai_assisted_edited',
      bridgeText: e.bridgeText,
      bridgeIsAi: e.bridgeOrigin === 'ai_draft' || e.bridgeOrigin === 'ai_edited',
      quote: e.quote,
      photos: e.memory.media
        .filter((m) => m.mediaType === 'image' && m.hasDisplay && !excluded.has(m.id))
        .map((m) => ({ assetId: m.id, altText: m.altText, caption: m.caption })),
      isSample: e.memory.isSample,
    };
  });
  return {
    title: book.title,
    subtitle: book.subtitle,
    dedication: book.dedication,
    introduction: book.introduction,
    introductionIsAi: book.introductionOrigin === 'ai_draft' || book.introductionOrigin === 'ai_edited',
    closing: book.closing,
    coverAssetId: book.coverAssetId,
    entries,
    exportedOn,
  };
}

/** Renders a PDF, loading only display renditions of photos that appear in the model. */
export async function writeStorybookPdf(deps: AppDeps, ownerId: string, model: PrintModel, out: Writable): Promise<void> {
  const allowed = new Set([...(model.coverAssetId ? [model.coverAssetId] : []), ...model.entries.flatMap((e) => e.photos.map((p) => p.assetId))]);
  await renderStorybookPdf(
    model,
    async (assetId) => {
      if (!allowed.has(assetId)) return null;
      const key = mediaKey(ownerId, assetId, 'display');
      if (!(await deps.storage.head(key))) return null;
      return readObject(deps, key, 30 * 1024 * 1024);
    },
    out,
  );
}
