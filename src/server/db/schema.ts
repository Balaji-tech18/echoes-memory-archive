// Drizzle table definitions mirroring drizzle/0000_schema.sql (the source of truth for constraints,
// generated columns and indexes). Column names are derived with `casing: 'snake_case'`.
import { sql } from 'drizzle-orm';
import { boolean, date, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid, vector } from 'drizzle-orm/pg-core';
import type {
  AnswerMode,
  Category,
  ChapterColor,
  ConsentCapability,
  DatePrecision,
  DateSource,
  HighlightKind,
  HighlightOrigin,
  JobKind,
  JobStatus,
  MediaStatus,
  MemoryKind,
  OriginalMedium,
  StoryOrigin,
  StorybookTemplate,
  TextOrigin,
  TranscriptSource,
} from '#shared/vocab.ts';
import type { MediaType } from '#shared/limits.ts';

const ts = () => timestamp({ withTimezone: true, mode: 'date' });
const created = () => ts().notNull().defaultNow();

export const users = pgTable('users', {
  id: uuid().primaryKey().defaultRandom(),
  email: text().notNull(),
  emailNormalized: text().notNull(),
  displayName: text().notNull(),
  passwordHash: text().notNull(),
  recoveryCodeHash: text(),
  birthYear: integer(),
  onboardingCompletedAt: ts(),
  textScale: text().$type<'standard' | 'large' | 'larger'>().notNull().default('standard'),
  motion: text().$type<'system' | 'reduce'>().notNull().default('system'),
  isDemo: boolean().notNull().default(false),
  demoExpiresAt: ts(),
  lastExportAt: ts(),
  createdAt: created(),
  updatedAt: created(),
});

export const sessions = pgTable('sessions', {
  id: uuid().primaryKey().defaultRandom(),
  userId: uuid().notNull(),
  tokenHash: text().notNull(),
  createdAt: created(),
  lastSeenAt: created(),
  expiresAt: ts().notNull(),
  userAgent: text().notNull().default(''),
});

export const consentRecords = pgTable('consent_records', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  capability: text().$type<ConsentCapability>().notNull(),
  granted: boolean().notNull(),
  statementVersion: text().notNull(),
  providerLabel: text(),
  createdAt: created(),
});

export const lifeChapters = pgTable('life_chapters', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  title: text().notNull(),
  startDate: date().notNull(),
  endDate: date(),
  color: text().$type<ChapterColor>().notNull().default('amber'),
  description: text().notNull().default(''),
  isSample: boolean().notNull().default(false),
  createdAt: created(),
  updatedAt: created(),
});

export const people = pgTable('people', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  displayName: text().notNull(),
  relationship: text().notNull().default(''),
  aliases: text().array().notNull().default([]),
  description: text().notNull().default(''),
  isSample: boolean().notNull().default(false),
  createdAt: created(),
  updatedAt: created(),
});

export const places = pgTable('places', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  name: text().notNull(),
  aliases: text().array().notNull().default([]),
  description: text().notNull().default(''),
  isSample: boolean().notNull().default(false),
  createdAt: created(),
  updatedAt: created(),
});

export const tags = pgTable('tags', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  name: text().notNull(),
  createdAt: created(),
});

export const memories = pgTable('memories', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  kind: text().$type<MemoryKind>().notNull(),
  title: text().notNull(),
  body: text().notNull().default(''),
  category: text().$type<Category>().notNull().default('other'),
  originalMedium: text().$type<OriginalMedium>(),
  datePrecision: text().$type<DatePrecision>().notNull().default('unknown'),
  dateStart: date(),
  dateEnd: date(),
  dateApproximate: boolean().notNull().default(false),
  dateNote: text().notNull().default(''),
  dateSource: text().$type<DateSource>(),
  lifeChapterId: uuid(),
  aiExcluded: boolean().notNull().default(false),
  isSample: boolean().notNull().default(false),
  deletedAt: ts(),
  createdAt: created(),
  updatedAt: created(),
});

export const memoryPeople = pgTable(
  'memory_people',
  { memoryId: uuid().notNull(), personId: uuid().notNull(), ownerId: uuid().notNull(), createdAt: created() },
  (t) => [primaryKey({ columns: [t.memoryId, t.personId] })],
);
export const memoryPlaces = pgTable(
  'memory_places',
  { memoryId: uuid().notNull(), placeId: uuid().notNull(), ownerId: uuid().notNull(), createdAt: created() },
  (t) => [primaryKey({ columns: [t.memoryId, t.placeId] })],
);
export const memoryTags = pgTable(
  'memory_tags',
  { memoryId: uuid().notNull(), tagId: uuid().notNull(), ownerId: uuid().notNull(), createdAt: created() },
  (t) => [primaryKey({ columns: [t.memoryId, t.tagId] })],
);

export interface TranscriptSegment {
  startMs: number;
  endMs: number;
  text: string;
}

export const mediaAssets = pgTable('media_assets', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  memoryId: uuid().notNull(),
  mediaType: text().$type<MediaType>().notNull(),
  storageKey: text().notNull(),
  originalFilename: text().notNull().default(''),
  declaredType: text().notNull().default(''),
  mimeType: text(),
  declaredSize: integer().notNull(),
  sizeBytes: integer().notNull().default(0),
  sha256: text(),
  width: integer(),
  height: integer(),
  durationMs: integer(),
  waveform: jsonb().$type<number[]>(),
  caption: text().notNull().default(''),
  altText: text().notNull().default(''),
  exifTakenAt: date(),
  hasDisplay: boolean().notNull().default(false),
  hasThumb: boolean().notNull().default(false),
  hasPoster: boolean().notNull().default(false),
  sortOrder: integer().notNull().default(0),
  status: text().$type<MediaStatus>().notNull().default('pending'),
  errorCode: text(),
  errorMessage: text(),
  consentConfirmedAt: ts().notNull(),
  consentStatementVersion: text().notNull(),
  isSample: boolean().notNull().default(false),
  createdAt: created(),
  updatedAt: created(),
});

export const transcripts = pgTable('transcripts', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  memoryId: uuid().notNull(),
  mediaAssetId: uuid().notNull(),
  version: integer().notNull(),
  text: text().notNull(),
  segments: jsonb().$type<TranscriptSegment[]>(),
  language: text(),
  source: text().$type<TranscriptSource>().notNull(),
  provider: text(),
  model: text(),
  basedOnVersion: integer(),
  createdAt: created(),
});

export const stories = pgTable('stories', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  memoryId: uuid().notNull(),
  version: integer().notNull(),
  content: text().notNull(),
  titleSuggestion: text(),
  origin: text().$type<StoryOrigin>().notNull(),
  approvedAt: ts(),
  dismissedAt: ts(),
  sourceTranscriptId: uuid(),
  provider: text(),
  model: text(),
  promptVersion: text(),
  extraction: jsonb().$type<unknown>(),
  reviewFlags: jsonb().$type<unknown>(),
  createdAt: created(),
});

export const memoryHighlights = pgTable('memory_highlights', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  memoryId: uuid().notNull(),
  kind: text().$type<HighlightKind>().notNull(),
  text: text().notNull(),
  evidenceQuote: text(),
  origin: text().$type<HighlightOrigin>().notNull(),
  createdAt: created(),
});

export const memorySearchDocs = pgTable('memory_search_docs', {
  memoryId: uuid().primaryKey(),
  ownerId: uuid().notNull(),
  document: text().notNull(),
  updatedAt: created(),
});

export const memoryChunks = pgTable('memory_chunks', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  memoryId: uuid().notNull(),
  chunkIndex: integer().notNull(),
  source: text().$type<ChunkSource>().notNull(),
  content: text().notNull(),
  embedding: vector({ dimensions: 384 }),
  embeddingModel: text(),
  createdAt: created(),
});
export type ChunkSource = 'title' | 'body' | 'story' | 'transcript' | 'caption' | 'highlight' | 'metadata';

export const conversations = pgTable('conversations', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  title: text().notNull().default(''),
  createdAt: created(),
  updatedAt: created(),
});

export const conversationMessages = pgTable('conversation_messages', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  conversationId: uuid().notNull(),
  role: text().$type<'user' | 'assistant'>().notNull(),
  content: text().notNull(),
  answerMode: text().$type<AnswerMode>(),
  payload: jsonb().$type<unknown>(),
  interpretation: jsonb().$type<unknown>(),
  provider: text(),
  model: text(),
  promptVersion: text(),
  redactedAt: ts(),
  createdAt: created(),
});

export const messageSources = pgTable(
  'message_sources',
  {
    messageId: uuid().notNull(),
    memoryId: uuid().notNull(),
    ownerId: uuid().notNull(),
    label: text().notNull(),
    rank: integer().notNull(),
    excerpt: text().notNull().default(''),
    reasons: jsonb().$type<string[]>().notNull().default([]),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.memoryId] })],
);

export const storybooks = pgTable('storybooks', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  title: text().notNull(),
  subtitle: text().notNull().default(''),
  dedication: text().notNull().default(''),
  introduction: text().notNull().default(''),
  introductionOrigin: text().$type<TextOrigin>(),
  introductionFlags: jsonb().$type<unknown>(),
  closing: text().notNull().default(''),
  coverAssetId: uuid(),
  template: text().$type<StorybookTemplate>(),
  status: text().$type<'draft' | 'published'>().notNull().default('draft'),
  publishedAt: ts(),
  needsReview: boolean().notNull().default(false),
  isSample: boolean().notNull().default(false),
  createdAt: created(),
  updatedAt: created(),
});

export const storybookEntries = pgTable('storybook_entries', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  storybookId: uuid().notNull(),
  memoryId: uuid().notNull(),
  position: integer().notNull(),
  bridgeText: text().notNull().default(''),
  bridgeOrigin: text().$type<TextOrigin>(),
  bridgeFlags: jsonb().$type<unknown>(),
  quote: text(),
  excludedMediaIds: uuid().array().notNull().default([]),
  createdAt: created(),
});

export const shares = pgTable('shares', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  storybookId: uuid(),
  memoryId: uuid(),
  recipientLabel: text().notNull().default(''),
  tokenHash: text(),
  inviteExpiresAt: ts().notNull(),
  granteeUserId: uuid(),
  allowDownload: boolean().notNull().default(false),
  createdAt: created(),
  redeemedAt: ts(),
  revokedAt: ts(),
});

export const processingJobs = pgTable('processing_jobs', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  kind: text().$type<JobKind>().notNull(),
  dedupeKey: text().notNull(),
  memoryId: uuid(),
  mediaAssetId: uuid(),
  storybookId: uuid(),
  payload: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  status: text().$type<JobStatus>().notNull().default('queued'),
  attempts: integer().notNull().default(0),
  maxAttempts: integer().notNull().default(3),
  runAfter: ts().notNull().default(sql`'-infinity'`),
  lockedAt: ts(),
  errorCode: text(),
  errorMessage: text(),
  createdAt: created(),
  updatedAt: created(),
  finishedAt: ts(),
});

export const aiUsage = pgTable('ai_usage', {
  id: uuid().primaryKey().defaultRandom(),
  ownerId: uuid().notNull(),
  capability: text().$type<'transcription' | 'generation' | 'embeddings'>().notNull(),
  provider: text().notNull(),
  model: text().notNull(),
  units: integer().notNull(),
  requestKind: text().notNull(),
  createdAt: created(),
});

export const storageDeletions = pgTable('storage_deletions', {
  id: uuid().primaryKey().defaultRandom(),
  storageKey: text().notNull(),
  isPrefix: boolean().notNull().default(false),
  attempts: integer().notNull().default(0),
  lastError: text(),
  runAfter: ts().notNull().default(sql`'-infinity'`),
  createdAt: created(),
});

export type MemoryRow = typeof memories.$inferSelect;
export type MediaAssetRow = typeof mediaAssets.$inferSelect;
export type TranscriptRow = typeof transcripts.$inferSelect;
export type StoryRow = typeof stories.$inferSelect;
export type PersonRow = typeof people.$inferSelect;
export type PlaceRow = typeof places.$inferSelect;
export type ChapterRow = typeof lifeChapters.$inferSelect;
export type JobRow = typeof processingJobs.$inferSelect;
export type UserRow = typeof users.$inferSelect;
export type StorybookRow = typeof storybooks.$inferSelect;
export type StorybookEntryRow = typeof storybookEntries.$inferSelect;
export type ShareRow = typeof shares.$inferSelect;
