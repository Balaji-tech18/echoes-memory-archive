// Plain-language labels shared by several pages.
import type { CapabilityInfoDto, MemoryDetailDto } from '#shared/api-types.ts';
import { RECORDING_KINDS, type ChapterColor, type DateSource, type HighlightKind, type HighlightOrigin } from '#shared/vocab.ts';

/** Life-chapter tints (design-system.md), always under ink-900 text. Full class names so Tailwind finds them. */
export const CHAPTER_TINTS: Record<ChapterColor, string> = {
  amber: 'bg-chapter-amber',
  sage: 'bg-chapter-sage',
  rose: 'bg-chapter-rose',
  slate: 'bg-chapter-slate',
  plum: 'bg-chapter-plum',
  teal: 'bg-chapter-teal',
};
export const CHAPTER_COLOR_NAMES: Record<ChapterColor, string> = { amber: 'Amber', sage: 'Sage', rose: 'Rose', slate: 'Slate', plum: 'Plum', teal: 'Teal' };

export const HIGHLIGHT_LABELS: Record<HighlightKind, string> = { lesson: 'Life lesson', event: 'Event', emotion: 'Feeling', quote: 'Quotation' };

export const HIGHLIGHT_ORIGIN_LABELS: Record<HighlightOrigin, string> = {
  user: 'Added by you',
  ai_extracted_accepted: 'Found in your recording, accepted by you',
  sample: 'Sample content',
};

export const DATE_SOURCE_LABELS: Record<DateSource, string> = {
  user: 'Set by you',
  exif_accepted: 'From the photo’s camera date, accepted by you',
  extraction_accepted: 'From your recording, accepted by you',
  sample: 'Sample content',
};

/** What an AI capability receives, in plain words, naming the provider (Req 4.2, 42.2). */
export function aiPlainDescription(capability: 'transcription' | 'generation' | 'embeddings', info: CapabilityInfoDto): string {
  if (!info.available) return 'Not available on this server.';
  if (info.location === 'local') return 'Runs on this Echoes server. Nothing leaves it.';
  const who = `${info.label}${info.model ? ` (${info.model})` : ''}`;
  if (capability === 'transcription') return `${who} receives one recording at a time, only when you ask for a transcript or record with this turned on.`;
  if (capability === 'generation') return `${who} receives one transcript when you ask for a story draft, or up to 8 short excerpts of matching memories when you ask a question.`;
  return `${who} receives the text of your memories to make search understand meaning.`;
}

/** Whether the Voice-to-Story studio applies to a memory. */
export function hasRecording(m: Pick<MemoryDetailDto, 'kind' | 'media'>): boolean {
  return RECORDING_KINDS.includes(m.kind) || m.media.some((a) => a.mediaType === 'audio' || a.mediaType === 'video');
}
