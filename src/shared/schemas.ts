// Request schemas shared by the API (validation at the trust boundary, Req 43.3) and the web app
// (the same rules in forms). Limits come from limits.ts; the database repeats them as CHECKs.
import { z } from 'zod';
import { LIMITS } from './limits.ts';
import {
  CATEGORIES,
  CHAPTER_COLORS,
  CONSENT_CAPABILITIES,
  DATE_PRECISIONS,
  HIGHLIGHT_KINDS,
  MEDIA_TYPES,
  MEMORY_KINDS,
  ORIGINAL_MEDIA,
  STORYBOOK_TEMPLATES,
} from './vocab.ts';

const trimmed = (min: number, max: number, label: string) =>
  z
    .string()
    .trim()
    .min(min, { error: min === 1 ? `${label} is required.` : `${label} needs at least ${min} characters.` })
    .max(max, { error: `${label} can be at most ${max} characters.` });
const optionalText = (max: number, label: string) => z.string().max(max, { error: `${label} can be at most ${max} characters.` });
const id = z.uuid({ error: 'That ID isn’t valid.' });
const isoDay = z.iso.date({ error: 'Use a date in the form YYYY-MM-DD.' });

// --- Accounts ---------------------------------------------------------------------------------
export const emailSchema = z
  .string()
  .trim()
  .max(LIMITS.email.max, { error: 'That email address is too long.' })
  .pipe(z.email({ error: 'Enter a valid email address, like name@example.com.' }));
export const passwordSchema = z
  .string()
  .min(LIMITS.password.min, { error: `Use at least ${LIMITS.password.min} characters.` })
  .max(LIMITS.password.max, { error: `Use at most ${LIMITS.password.max} characters.` });

export const registerSchema = z.strictObject({
  displayName: trimmed(LIMITS.displayName.min, LIMITS.displayName.max, 'Your name'),
  email: emailSchema,
  password: passwordSchema,
});
export const loginSchema = z.strictObject({
  email: z.string().trim().min(1, { error: 'Enter your email address.' }).max(LIMITS.email.max),
  password: z.string().min(1, { error: 'Enter your password.' }).max(LIMITS.password.max),
});
export const recoverSchema = z.strictObject({
  email: z.string().trim().min(1, { error: 'Enter your email address.' }).max(LIMITS.email.max),
  recoveryCode: z.string().trim().min(1, { error: 'Enter your recovery code.' }).max(100),
  newPassword: passwordSchema,
});
export const passwordChangeSchema = z.strictObject({
  currentPassword: z.string().min(1, { error: 'Enter your current password.' }).max(LIMITS.password.max),
  newPassword: passwordSchema,
});
export const passwordConfirmSchema = z.strictObject({
  currentPassword: z.string().min(1, { error: 'Enter your current password.' }).max(LIMITS.password.max),
});
export const preferencesSchema = z.strictObject({
  displayName: trimmed(LIMITS.displayName.min, LIMITS.displayName.max, 'Your name').optional(),
  textScale: z.enum(['standard', 'large', 'larger']).optional(),
  motion: z.enum(['system', 'reduce']).optional(),
  birthYear: z.number().int().min(LIMITS.birthYearMin).max(2100).nullable().optional(),
});
export const accountDeleteSchema = z.strictObject({
  password: z.string().min(1, { error: 'Enter your password.' }).max(LIMITS.password.max),
  confirm: z.literal('DELETE', { error: 'Type DELETE in capital letters to confirm.' }),
});
export const consentSchema = z.strictObject({
  capability: z.enum(CONSENT_CAPABILITIES),
  granted: z.boolean(),
});
export const onboardingCompleteSchema = z.strictObject({
  birthYear: z.number().int().min(LIMITS.birthYearMin).max(2100).nullable(),
});

// --- Memories ---------------------------------------------------------------------------------
export const memoryDateInputSchema = z.strictObject({
  precision: z.enum(DATE_PRECISIONS),
  year: z.number().int().nullable().optional(),
  month: z.number().int().nullable().optional(),
  day: z.number().int().nullable().optional(),
  decade: z.number().int().nullable().optional(),
  rangeStart: z.string().max(10).nullable().optional(),
  rangeEnd: z.string().max(10).nullable().optional(),
  approximate: z.boolean().optional(),
  note: z.string().max(LIMITS.dateNote.max, { error: `Keep the note to ${LIMITS.dateNote.max} characters or fewer.` }).nullable().optional(),
});
export type MemoryDateInputBody = z.infer<typeof memoryDateInputSchema>;

const tagName = z
  .string()
  .trim()
  .toLowerCase()
  .min(LIMITS.tagName.min, { error: 'A tag can’t be empty.' })
  .max(LIMITS.tagName.max, { error: `A tag can be at most ${LIMITS.tagName.max} characters.` });
export const tagsSchema = z.array(tagName).max(LIMITS.tagsPerMemory, { error: `Use at most ${LIMITS.tagsPerMemory} tags.` });

export const memoryCreateSchema = z.strictObject({
  kind: z.enum(MEMORY_KINDS),
  title: trimmed(LIMITS.memoryTitle.min, LIMITS.memoryTitle.max, 'A title'),
  body: optionalText(LIMITS.memoryBody.max, 'The memory').default(''),
  category: z.enum(CATEGORIES).default('other'),
  originalMedium: z.enum(ORIGINAL_MEDIA).nullable().default(null),
  date: memoryDateInputSchema.default({ precision: 'unknown' }),
  dateSource: z.enum(['user', 'exif_accepted']).default('user'),
  lifeChapterId: id.nullable().default(null),
  aiExcluded: z.boolean().default(false),
  personIds: z.array(id).max(200).default([]),
  placeIds: z.array(id).max(200).default([]),
  tags: tagsSchema.default([]),
});
export type MemoryCreateBody = z.input<typeof memoryCreateSchema>;

export const memoryUpdateSchema = z.strictObject({
  expectedUpdatedAt: z.iso.datetime({ offset: true, error: 'The version you edited is missing.' }),
  kind: z.enum(MEMORY_KINDS).optional(),
  title: trimmed(LIMITS.memoryTitle.min, LIMITS.memoryTitle.max, 'A title').optional(),
  body: optionalText(LIMITS.memoryBody.max, 'The memory').optional(),
  category: z.enum(CATEGORIES).optional(),
  originalMedium: z.enum(ORIGINAL_MEDIA).nullable().optional(),
  date: memoryDateInputSchema.optional(),
  dateSource: z.enum(['user', 'exif_accepted']).optional(),
  lifeChapterId: id.nullable().optional(),
  aiExcluded: z.boolean().optional(),
});
export type MemoryUpdateBody = z.input<typeof memoryUpdateSchema>;

export const linksSchema = z.strictObject({
  personIds: z.array(id).max(200),
  placeIds: z.array(id).max(200),
  tags: tagsSchema,
});

const csvList = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []))
    .pipe(z.array(item).max(50));

export const memoryListQuerySchema = z.strictObject({
  kind: csvList(z.enum(MEMORY_KINDS)),
  category: csvList(z.enum(CATEGORIES)),
  people: csvList(id),
  places: csvList(id),
  tags: csvList(z.string().min(1).max(LIMITS.tagName.max)),
  chapter: id.optional(),
  from: isoDay.optional(),
  to: isoDay.optional(),
  q: z.string().trim().max(LIMITS.searchQuery.max).optional(),
  sort: z.enum(['date_asc', 'date_desc', 'added_desc', 'added_asc', 'title']).default('added_desc'),
  trash: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  limit: z.coerce.number().int().min(1).max(LIMITS.pageSize.max).default(LIMITS.pageSize.default),
  cursor: z.string().max(400).optional(),
});
export type MemoryListQuery = z.output<typeof memoryListQuerySchema>;

// --- People, places, tags, chapters ------------------------------------------------------------
const aliases = z
  .array(z.string().trim().min(1).max(LIMITS.aliases.length, { error: `An alias can be at most ${LIMITS.aliases.length} characters.` }))
  .max(LIMITS.aliases.count, { error: `Add at most ${LIMITS.aliases.count} other names.` });
export const personCreateSchema = z.strictObject({
  displayName: trimmed(LIMITS.personName.min, LIMITS.personName.max, 'A name'),
  relationship: optionalText(LIMITS.personRelationship.max, 'The relationship').trim().default(''),
  aliases: aliases.default([]),
  description: optionalText(LIMITS.description.max, 'The description').default(''),
});
export const personUpdateSchema = personCreateSchema.partial();
export const placeCreateSchema = z.strictObject({
  name: trimmed(LIMITS.placeName.min, LIMITS.placeName.max, 'A name'),
  aliases: aliases.default([]),
  description: optionalText(LIMITS.description.max, 'The description').default(''),
});
export const placeUpdateSchema = placeCreateSchema.partial();

export const chapterCreateSchema = z.strictObject({
  title: trimmed(LIMITS.chapterTitle.min, LIMITS.chapterTitle.max, 'A title'),
  startDate: isoDay,
  endDate: isoDay.nullable().default(null),
  color: z.enum(CHAPTER_COLORS).default('amber'),
  description: optionalText(LIMITS.chapterDescription.max, 'The description').default(''),
});
export const chapterUpdateSchema = z.strictObject({
  title: trimmed(LIMITS.chapterTitle.min, LIMITS.chapterTitle.max, 'A title').optional(),
  startDate: isoDay.optional(),
  endDate: isoDay.nullable().optional(),
  color: z.enum(CHAPTER_COLORS).optional(),
  description: optionalText(LIMITS.chapterDescription.max, 'The description').optional(),
});
export const chapterSuggestSchema = z.strictObject({ birthYear: z.number().int().min(LIMITS.birthYearMin).max(2100) });

export const timelineQuerySchema = z.strictObject({
  kind: csvList(z.enum(MEMORY_KINDS)),
  category: csvList(z.enum(CATEGORIES)),
  people: csvList(id),
  places: csvList(id),
  tags: csvList(z.string().min(1).max(LIMITS.tagName.max)),
  chapter: id.optional(),
  q: z.string().trim().max(LIMITS.searchQuery.max).optional(),
});

// --- Media, transcripts, stories ---------------------------------------------------------------
export const mediaInitSchema = z.strictObject({
  fileName: z.string().max(1_000),
  declaredType: z.string().max(200).default(''),
  sizeBytes: z.number().int().min(1, { error: 'This file is empty.' }),
  mediaType: z.enum(MEDIA_TYPES),
  consentConfirmed: z.literal(true, { error: 'Please confirm you have permission to preserve this material.' }),
});
export const mediaPatchSchema = z.strictObject({
  caption: optionalText(LIMITS.caption.max, 'The caption').optional(),
  altText: optionalText(LIMITS.altText.max, 'The description').optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
  waveform: z.array(z.number().min(0).max(1)).max(LIMITS.waveformPeaks).optional(),
});
export const mediaOrderSchema = z.strictObject({ assetIds: z.array(id).min(1).max(500) });

export const transcriptCreateSchema = z.strictObject({
  text: z.string().max(LIMITS.transcript.max, { error: 'The transcript is too long.' }).refine((t) => t.trim().length > 0, { error: 'The transcript is empty.' }),
  source: z.enum(['typed', 'edited']),
  basedOnVersion: z.number().int().min(1).nullable().default(null),
});

export const storyCreateSchema = z.strictObject({
  content: z.string().max(LIMITS.story.max).refine((t) => t.trim().length > 0, { error: 'The story is empty.' }),
  sourceTranscriptId: id.nullable().default(null),
});

const acceptedPerson = z.strictObject({
  name: trimmed(1, LIMITS.personName.max, 'A name'),
  relationship: optionalText(LIMITS.personRelationship.max, 'The relationship').default(''),
  existingId: id.nullable().default(null),
});
const acceptedPlace = z.strictObject({
  name: trimmed(1, LIMITS.placeName.max, 'A name'),
  existingId: id.nullable().default(null),
});
const acceptedHighlight = z.strictObject({
  kind: z.enum(HIGHLIGHT_KINDS),
  text: trimmed(1, LIMITS.highlight.max, 'A highlight'),
  evidenceQuote: optionalText(LIMITS.highlight.max, 'The evidence').nullable().default(null),
});
export const storyApproveSchema = z.strictObject({
  storyVersion: z.number().int().min(1),
  content: z.string().max(LIMITS.story.max).refine((t) => t.trim().length > 0, { error: 'The story is empty.' }),
  title: trimmed(LIMITS.memoryTitle.min, LIMITS.memoryTitle.max, 'A title').nullable().default(null),
  reviewedFlags: z.boolean().default(false),
  accepted: z
    .strictObject({
      people: z.array(acceptedPerson).max(30).default([]),
      places: z.array(acceptedPlace).max(30).default([]),
      date: memoryDateInputSchema.nullable().default(null),
      tags: tagsSchema.default([]),
      highlights: z.array(acceptedHighlight).max(60).default([]),
    })
    .default({ people: [], places: [], date: null, tags: [], highlights: [] }),
});
export type StoryApproveBody = z.input<typeof storyApproveSchema>;

export const highlightCreateSchema = z.strictObject({
  kind: z.enum(HIGHLIGHT_KINDS),
  text: trimmed(1, LIMITS.highlight.max, 'A highlight'),
});

// --- Search and conversations ------------------------------------------------------------------
export const searchContextTurnSchema = z.strictObject({
  query: z.string().max(LIMITS.searchQuery.max),
  intent: z.strictObject({
    kinds: z.array(z.enum(MEMORY_KINDS)).max(10),
    personIds: z.array(id).max(50),
    placeIds: z.array(id).max(50),
    tagIds: z.array(id).max(50),
    chapterIds: z.array(id).max(20),
    dateRange: z.strictObject({ from: isoDay, to: isoDay, label: z.string().max(100) }).nullable(),
    summary: z.string().max(300),
  }),
});
export type SearchContextTurn = z.infer<typeof searchContextTurnSchema>;

export const searchRequestSchema = z.strictObject({
  query: trimmed(LIMITS.searchQuery.min, LIMITS.searchQuery.max, 'Your question'),
  context: z.array(searchContextTurnSchema).max(3).default([]),
  limit: z.number().int().min(1).max(LIMITS.searchResults.max).default(LIMITS.searchResults.default),
  answer: z.boolean().default(true),
  removedChips: z.array(z.string().max(120)).max(30).default([]),
});
export type SearchRequestBody = z.input<typeof searchRequestSchema>;

export const conversationCreateSchema = z.strictObject({ title: optionalText(LIMITS.conversationTitle.max, 'The title').trim().default('') });
export const conversationUpdateSchema = z.strictObject({ title: trimmed(1, LIMITS.conversationTitle.max, 'The title') });
export const messageCreateSchema = z.strictObject({ content: trimmed(1, LIMITS.searchQuery.max, 'Your message') });

// --- Storybooks and sharing --------------------------------------------------------------------
export const storybookCreateSchema = z.strictObject({
  title: trimmed(LIMITS.storybookTitle.min, LIMITS.storybookTitle.max, 'A title'),
  template: z.enum(STORYBOOK_TEMPLATES).nullable().default(null),
  memoryIds: z
    .array(id)
    .min(LIMITS.storybookEntries.min, { error: 'Choose at least one memory.' })
    .max(LIMITS.storybookEntries.max, { error: `A storybook can hold at most ${LIMITS.storybookEntries.max} memories.` }),
});
export const storybookUpdateSchema = z.strictObject({
  title: trimmed(LIMITS.storybookTitle.min, LIMITS.storybookTitle.max, 'A title').optional(),
  subtitle: optionalText(LIMITS.storybookSubtitle.max, 'The subtitle').optional(),
  dedication: optionalText(LIMITS.storybookDedication.max, 'The dedication').optional(),
  introduction: optionalText(LIMITS.storybookIntroduction.max, 'The introduction').optional(),
  closing: optionalText(LIMITS.storybookClosing.max, 'The closing').optional(),
  coverAssetId: id.nullable().optional(),
  approveIntroduction: z.boolean().optional(),
});
export const storybookEntriesSchema = z.strictObject({
  memoryIds: z
    .array(id)
    .min(LIMITS.storybookEntries.min, { error: 'Choose at least one memory.' })
    .max(LIMITS.storybookEntries.max),
});
export const storybookOrderSchema = z.strictObject({ entryIds: z.array(id).min(1).max(LIMITS.storybookEntries.max) });
export const storybookEntryUpdateSchema = z.strictObject({
  bridgeText: optionalText(LIMITS.bridgeText.max, 'The bridging text').optional(),
  approveBridge: z.boolean().optional(),
  quote: optionalText(LIMITS.quote.max, 'The quotation').nullable().optional(),
  excludedMediaIds: z.array(id).max(100).optional(),
});
export const storybookSuggestSchema = z.strictObject({ template: z.enum(STORYBOOK_TEMPLATES) });

export const shareCreateSchema = z
  .strictObject({
    storybookId: id.nullable().default(null),
    memoryId: id.nullable().default(null),
    recipientLabel: optionalText(LIMITS.recipientLabel.max, 'The label').trim().default(''),
    expiresInDays: z.number().int().min(LIMITS.shareExpiryDays.min).max(LIMITS.shareExpiryDays.max).default(LIMITS.shareExpiryDays.default),
    allowDownload: z.boolean().default(false),
  })
  .refine((v) => (v.storybookId === null) !== (v.memoryId === null), { error: 'Share either one storybook or one memory.' });
export const inviteAcceptSchema = z.strictObject({ token: z.string().min(20).max(200) });

export function fieldErrorsFrom(error: { issues: readonly { path: readonly PropertyKey[]; message: string }[] }): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join('.') : '_';
    (out[key] ??= []).push(issue.message);
  }
  return out;
}
