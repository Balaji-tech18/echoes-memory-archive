// Product limits (requirements.md). Enforced by Zod at the API and by CHECK constraints in the
// database; tests import these constants rather than repeating numbers.

const MB = 1024 * 1024;

export const LIMITS = {
  displayName: { min: 1, max: 80 },
  email: { max: 254 },
  password: { min: 12, max: 128 },
  memoryTitle: { min: 1, max: 200 },
  memoryBody: { max: 100_000 },
  dateNote: { max: 200 },
  tagsPerMemory: 30,
  tagName: { min: 1, max: 40 },
  personName: { min: 1, max: 120 },
  personRelationship: { max: 80 },
  aliases: { count: 10, length: 60 },
  description: { max: 5_000 },
  placeName: { min: 1, max: 120 },
  chapterTitle: { min: 1, max: 80 },
  chapterDescription: { max: 2_000 },
  caption: { max: 2_000 },
  altText: { max: 500 },
  fileName: { max: 255 },
  transcript: { max: 200_000 },
  story: { max: 100_000 },
  highlight: { max: 2_000 },
  searchQuery: { min: 1, max: 500 },
  conversationTitle: { max: 120 },
  conversationMessage: { max: 20_000 },
  storybookTitle: { min: 1, max: 120 },
  storybookSubtitle: { max: 200 },
  storybookDedication: { max: 1_000 },
  storybookIntroduction: { max: 10_000 },
  storybookClosing: { max: 5_000 },
  storybookEntries: { min: 1, max: 200 },
  bridgeText: { max: 5_000 },
  quote: { max: 1_000 },
  recipientLabel: { max: 80 },
  shareExpiryDays: { min: 1, max: 30, default: 7 },
  uploadBatch: 20,
  pageSize: { default: 30, max: 30 },
  searchResults: { default: 10, max: 30 },
  waveformPeaks: 512,
  posterBytes: 500 * 1024,
  recordingWarnSeconds: 29 * 60,
  recordingMaxSeconds: 30 * 60,
  trashRetentionDays: 30,
  storageQuotaBytes: 2 * 1024 * MB,
  minYear: 1000,
  birthYearMin: 1900,
} as const;

export const MEDIA_LIMITS = {
  image: { maxBytes: 20 * MB, mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/tiff', 'image/avif'] },
  audio: {
    maxBytes: 25 * MB,
    mimeTypes: ['audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav', 'audio/flac'],
  },
  video: { maxBytes: 100 * MB, mimeTypes: ['video/mp4', 'video/webm', 'video/quicktime'] },
  document: { maxBytes: 25 * MB, mimeTypes: ['application/pdf'] },
} as const;

export type MediaType = keyof typeof MEDIA_LIMITS;
