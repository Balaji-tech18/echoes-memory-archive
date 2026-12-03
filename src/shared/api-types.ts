// Response shapes of the API (design.md §17), shared by the server (which builds them) and the web
// app (which renders them). Timestamps are ISO 8601 UTC; memory dates are `YYYY-MM-DD`.
import type { MemoryDate } from './memory-date.ts';
import type { ChapterMembership } from './timeline.ts';
import type { NovelToken } from './text/novelty.ts';
import type {
  AnswerMode,
  Category,
  ChapterColor,
  ConsentCapability,
  DateSource,
  HighlightKind,
  HighlightOrigin,
  JobKind,
  JobStatus,
  MediaStatus,
  MemoryKind,
  OriginalMedium,
  Provenance,
  StoryOrigin,
  StorybookTemplate,
  TextOrigin,
  TranscriptSource,
} from './vocab.ts';
import type { MediaType } from './limits.ts';

export interface SessionUserDto {
  id: string;
  email: string;
  displayName: string;
  onboardingCompleted: boolean;
  hasRecoveryCode: boolean;
  textScale: 'standard' | 'large' | 'larger';
  motion: 'system' | 'reduce';
  birthYear: number | null;
  isDemo: boolean;
  demoExpiresAt: string | null;
}

export interface CapabilityInfoDto {
  available: boolean;
  label: string | null;
  model: string | null;
  location: 'cloud' | 'local' | null;
  policyUrl: string | null;
  requiresConsent: boolean;
}

export interface CapabilitiesDto {
  transcription: CapabilityInfoDto;
  generation: CapabilityInfoDto;
  embeddings: CapabilityInfoDto;
  registrationOpen: boolean;
  demoSandbox: boolean;
  limits: { transcriptionSecondsPerDay: number; generationRequestsPerDay: number; storageQuotaBytes: number };
}

export interface ConsentStateDto {
  capability: ConsentCapability;
  granted: boolean;
  decidedAt: string | null;
  statementVersion: string | null;
}

export interface NamedRef {
  id: string;
  name: string;
}

export interface MediaAssetDto {
  id: string;
  memoryId: string;
  mediaType: MediaType;
  originalFilename: string;
  mimeType: string | null;
  sizeBytes: number;
  status: MediaStatus;
  errorCode: string | null;
  errorMessage: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  waveform: number[] | null;
  caption: string;
  altText: string;
  exifTakenAt: string | null;
  hasDisplay: boolean;
  hasThumb: boolean;
  hasPoster: boolean;
  sortOrder: number;
  isSample: boolean;
  createdAt: string;
}

export interface TranscriptSegmentDto {
  startMs: number;
  endMs: number;
  text: string;
}

export interface TranscriptDto {
  id: string;
  mediaAssetId: string;
  version: number;
  text: string;
  segments: TranscriptSegmentDto[] | null;
  language: string | null;
  source: TranscriptSource;
  provenance: Provenance;
  provider: string | null;
  model: string | null;
  basedOnVersion: number | null;
  createdAt: string;
}

export interface EvidenceItem<T> {
  value: T;
  evidence: string;
  verified: boolean;
}

export interface StoryExtractionDto {
  people: EvidenceItem<{ name: string; relationship: string | null; matchId: string | null }>[];
  places: EvidenceItem<{ name: string; matchId: string | null }>[];
  dates: EvidenceItem<{
    text: string;
    year: number | null;
    month: number | null;
    day: number | null;
    precision: 'day' | 'month' | 'year' | 'decade' | 'unknown';
    approximate: boolean;
  }>[];
  events: EvidenceItem<string>[];
  emotions: EvidenceItem<string>[];
  lessons: EvidenceItem<string>[];
}

export interface StoryReviewFlagsDto {
  novel: NovelToken[];
  uncertain: { excerpt: string; reason: string }[];
  lengthWarning: boolean;
  generatedWords: number;
  sourceWords: number;
}

export interface StoryDto {
  id: string;
  version: number;
  content: string;
  titleSuggestion: string | null;
  origin: StoryOrigin;
  approvedAt: string | null;
  provenance: Provenance;
  sourceTranscriptId: string | null;
  provider: string | null;
  model: string | null;
  promptVersion: string | null;
  extraction: StoryExtractionDto | null;
  reviewFlags: StoryReviewFlagsDto | null;
  createdAt: string;
}

export interface HighlightDto {
  id: string;
  kind: HighlightKind;
  text: string;
  evidenceQuote: string | null;
  origin: HighlightOrigin;
  createdAt: string;
}

export interface JobDto {
  id: string;
  kind: JobKind;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  errorCode: string | null;
  errorMessage: string | null;
  mediaAssetId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryCover {
  assetId: string;
  mediaType: MediaType;
  hasThumb: boolean;
  hasDisplay: boolean;
  status: MediaStatus;
  altText: string;
  durationMs: number | null;
  waveform: number[] | null;
}

export interface MemorySummaryDto {
  id: string;
  kind: MemoryKind;
  title: string;
  category: Category;
  originalMedium: OriginalMedium | null;
  date: MemoryDate;
  lifeChapterId: string | null;
  aiExcluded: boolean;
  isSample: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  excerpt: string;
  cover: MemoryCover | null;
  mediaCount: number;
  provenance: Provenance[];
  people: NamedRef[];
  places: NamedRef[];
  tags: string[];
  needsAttention: boolean;
}

export interface ShareSummaryDto {
  id: string;
  recipientLabel: string;
  grantee: { displayName: string; email: string } | null;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  allowDownload: boolean;
  expiresAt: string;
  createdAt: string;
  redeemedAt: string | null;
}

export interface ChapterDto {
  id: string;
  title: string;
  startDate: string;
  endDate: string | null;
  color: ChapterColor;
  description: string;
  isSample: boolean;
  memoryCount: number;
}

export interface MemoryDetailDto extends MemorySummaryDto {
  body: string;
  dateSource: DateSource | null;
  media: MediaAssetDto[];
  transcripts: TranscriptDto[];
  stories: StoryDto[];
  currentStory: StoryDto | null;
  pendingDraft: StoryDto | null;
  highlights: HighlightDto[];
  jobs: JobDto[];
  chapter: (ChapterDto & { membership: ChapterMembership }) | null;
  shares: ShareSummaryDto[];
  storybooks: NamedRef[];
}

export interface Paged<T> {
  items: T[];
  nextCursor: string | null;
}

export interface MemoryStatsDto {
  total: number;
  byKind: Record<MemoryKind, number>;
  trashed: number;
  storageBytes: number;
  needsAttention: number;
}

export interface PersonDto {
  id: string;
  displayName: string;
  relationship: string;
  aliases: string[];
  description: string;
  isSample: boolean;
  memoryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlaceDto {
  id: string;
  name: string;
  aliases: string[];
  description: string;
  isSample: boolean;
  memoryCount: number;
  firstMemoryDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PersonDetailDto extends PersonDto {
  memories: MemorySummaryDto[];
  unlinkedMentions: MemorySummaryDto[];
  sharedExperiences: { person: NamedRef & { relationship: string }; count: number }[];
  duplicates: NamedRef[];
}

export interface PlaceDetailDto extends PlaceDto {
  memories: MemorySummaryDto[];
  earliestMemoryId: string | null;
  unlinkedMentions: MemorySummaryDto[];
}

export interface TagDto {
  id: string;
  name: string;
  memoryCount: number;
}

export interface TimelineItemDto extends MemorySummaryDto {
  personIds: string[];
}

export interface TimelineDto {
  items: TimelineItemDto[];
  chapters: ChapterDto[];
  undatedCount: number;
}

export interface InterpretationChip {
  id: string;
  kind: 'person' | 'place' | 'tag' | 'chapter' | 'kind' | 'date' | 'order' | 'topic' | 'followup';
  label: string;
}

export interface SearchIntentDto {
  text: string;
  kinds: MemoryKind[];
  personIds: string[];
  placeIds: string[];
  tagIds: string[];
  chapterIds: string[];
  dateRange: { from: string; to: string; label: string } | null;
  order: 'relevance' | 'oldest' | 'newest';
  topics: 'lessons'[];
  chips: InterpretationChip[];
  continuedFrom: string | null;
  unmatchedChapterWords: string[];
  summary: string;
}

export interface SearchResultDto {
  memory: MemorySummaryDto;
  score: number;
  reasons: string[];
  excerpt: string;
  excerptSource: string;
}

export interface AnswerSentenceDto {
  text: string;
  citations: string[];
  basis: 'stated' | 'inferred';
}

export interface AnswerSourceDto {
  label: string;
  memoryId: string;
  title: string;
  date: MemoryDate;
  kind: MemoryKind;
  excerpt: string;
  provenance: Provenance[];
  reasons: string[];
}

export interface AnswerDto {
  mode: AnswerMode;
  /** A sentence written by Echoes itself (not a model), such as "I found 3 memories about …". */
  lead?: string | null;
  sentences: AnswerSentenceDto[];
  sources: AnswerSourceDto[];
  notice: string | null;
  followUps: string[];
  provider: string | null;
  model: string | null;
}

export interface SearchResponseDto {
  intent: SearchIntentDto;
  results: SearchResultDto[];
  answer: AnswerDto | null;
  semanticSearch: 'on' | 'off' | 'warming';
}

export interface ConversationSummaryDto {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

export interface ConversationMessageDto {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  answer: AnswerDto | null;
  redacted: boolean;
  createdAt: string;
}

export interface ConversationDetailDto extends ConversationSummaryDto {
  messages: ConversationMessageDto[];
}

export interface StorybookEntryDto {
  id: string;
  memoryId: string;
  position: number;
  bridgeText: string;
  bridgeOrigin: TextOrigin | null;
  bridgeFlags: { novel: NovelToken[]; lengthWarning: boolean; needsReview: boolean } | null;
  quote: string | null;
  excludedMediaIds: string[];
  memory: MemoryDetailDto;
}

export interface StorybookSummaryDto {
  id: string;
  title: string;
  subtitle: string;
  template: StorybookTemplate | null;
  status: 'draft' | 'published';
  publishedAt: string | null;
  needsReview: boolean;
  isSample: boolean;
  entryCount: number;
  coverAssetId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StorybookDetailDto extends StorybookSummaryDto {
  dedication: string;
  introduction: string;
  introductionOrigin: TextOrigin | null;
  introductionFlags: { novel: NovelToken[]; lengthWarning: boolean; needsReview: boolean } | null;
  closing: string;
  entries: StorybookEntryDto[];
  jobs: JobDto[];
  shares: ShareSummaryDto[];
}

export interface ShareCreatedDto extends ShareSummaryDto {
  inviteUrl: string;
}

export interface SharedItemSummaryDto {
  shareId: string;
  kind: 'storybook' | 'memory';
  title: string;
  ownerName: string;
  allowDownload: boolean;
  grantedAt: string;
}

export interface SharedMemoryDto {
  id: string;
  kind: MemoryKind;
  title: string;
  date: MemoryDate;
  text: string;
  textProvenance: Provenance;
  transcript: { text: string; provenance: Provenance } | null;
  highlights: { kind: HighlightKind; text: string }[];
  quote: string | null;
  media: { id: string; mediaType: MediaType; hasDisplay: boolean; hasThumb: boolean; altText: string; caption: string; durationMs: number | null; mimeType: string | null }[];
}

export interface SharedItemDto {
  shareId: string;
  kind: 'storybook' | 'memory';
  ownerName: string;
  allowDownload: boolean;
  storybook: { title: string; subtitle: string; dedication: string; introduction: string; introductionProvenance: Provenance | null; closing: string } | null;
  entries: (SharedMemoryDto & { bridgeText: string; bridgeProvenance: Provenance | null })[];
}

export interface UsageDto {
  transcriptionSeconds: number;
  generationRequests: number;
  limits: { transcriptionSeconds: number; generationRequests: number };
  storageBytes: number;
  storageQuotaBytes: number;
}

export interface HeuristicSuggestionsDto {
  people: { id: string; name: string; matched: string }[];
  places: { id: string; name: string; matched: string }[];
  years: { year: number; evidence: string }[];
}
