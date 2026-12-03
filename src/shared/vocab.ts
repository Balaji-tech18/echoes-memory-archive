// Fixed vocabularies (design.md §6.5) and provenance labels (Req 5.5, 31.4). Shared by client and
// server; the database enforces the same lists with CHECK constraints (drizzle/0000_schema.sql).

export const MEMORY_KINDS = ['written', 'voice', 'photo', 'video', 'letter', 'document', 'event'] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];
export const KIND_LABELS: Record<MemoryKind, string> = {
  written: 'Written memory',
  voice: 'Voice recording',
  photo: 'Photograph',
  video: 'Video',
  letter: 'Letter',
  document: 'Document',
  event: 'Life event',
};
export const KIND_PLURALS: Record<MemoryKind, string> = {
  written: 'Written memories',
  voice: 'Voice recordings',
  photo: 'Photographs',
  video: 'Videos',
  letter: 'Letters',
  document: 'Documents',
  event: 'Life events',
};

export const CATEGORIES = [
  'family',
  'relationships',
  'friends',
  'education',
  'work',
  'travel',
  'home',
  'celebrations',
  'achievements',
  'challenges',
  'lessons',
  'hobbies',
  'heritage',
  'other',
] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABELS: Record<Category, string> = {
  family: 'Family',
  relationships: 'Relationships',
  friends: 'Friends',
  education: 'School and learning',
  work: 'Work and career',
  travel: 'Travel',
  home: 'Home',
  celebrations: 'Celebrations',
  achievements: 'Achievements',
  challenges: 'Hard times',
  lessons: 'Life lessons',
  hobbies: 'Hobbies',
  heritage: 'Heritage and traditions',
  other: 'Other',
};

export const ORIGINAL_MEDIA = [
  'cassette',
  'answering_machine',
  'voicemail',
  'vinyl',
  'reel_to_reel',
  'home_video',
  'photo_print',
  'slide',
  'polaroid',
  'handwritten_letter',
  'journal',
  'newspaper',
  'born_digital',
  'other',
] as const;
export type OriginalMedium = (typeof ORIGINAL_MEDIA)[number];
export const ORIGINAL_MEDIUM_LABELS: Record<OriginalMedium, string> = {
  cassette: 'Cassette tape',
  answering_machine: 'Answering machine tape',
  voicemail: 'Voicemail',
  vinyl: 'Vinyl record',
  reel_to_reel: 'Reel-to-reel tape',
  home_video: 'Home video tape',
  photo_print: 'Photo print',
  slide: 'Slide',
  polaroid: 'Polaroid',
  handwritten_letter: 'Handwritten letter',
  journal: 'Journal or diary',
  newspaper: 'Newspaper clipping',
  born_digital: 'Made on a computer or phone',
  other: 'Something else',
};

export const CHAPTER_COLORS = ['amber', 'sage', 'rose', 'slate', 'plum', 'teal'] as const;
export type ChapterColor = (typeof CHAPTER_COLORS)[number];

export const DATE_PRECISIONS = ['day', 'month', 'year', 'decade', 'range', 'unknown'] as const;
export type DatePrecision = (typeof DATE_PRECISIONS)[number];
export const DATE_SOURCES = ['user', 'exif_accepted', 'extraction_accepted', 'sample'] as const;
export type DateSource = (typeof DATE_SOURCES)[number];

export const MEDIA_TYPES = ['image', 'audio', 'video', 'document'] as const;
export const MEDIA_STATUSES = ['pending', 'uploaded', 'processing', 'ready', 'failed'] as const;
export type MediaStatus = (typeof MEDIA_STATUSES)[number];

export const TRANSCRIPT_SOURCES = ['provider', 'typed', 'edited', 'sample'] as const;
export type TranscriptSource = (typeof TRANSCRIPT_SOURCES)[number];
export const STORY_ORIGINS = ['ai_draft', 'ai_edited', 'user_written', 'sample'] as const;
export type StoryOrigin = (typeof STORY_ORIGINS)[number];
export const HIGHLIGHT_KINDS = ['lesson', 'event', 'emotion', 'quote'] as const;
export type HighlightKind = (typeof HIGHLIGHT_KINDS)[number];
export const HIGHLIGHT_ORIGINS = ['ai_extracted_accepted', 'user', 'sample'] as const;
export type HighlightOrigin = (typeof HIGHLIGHT_ORIGINS)[number];
export const TEXT_ORIGINS = ['ai_draft', 'ai_edited', 'user_written'] as const;
export type TextOrigin = (typeof TEXT_ORIGINS)[number];

export const CONSENT_CAPABILITIES = ['privacy_notice', 'ai_transcription', 'ai_generation', 'ai_cloud_embeddings'] as const;
export type ConsentCapability = (typeof CONSENT_CAPABILITIES)[number];
/** Version of the privacy and AI consent wording shown in onboarding and settings (Req 4.4). */
export const CONSENT_STATEMENT_VERSION = 'privacy-2026-12-01';
/** Version of the upload and recording permission statement (Req 7.5, 8.1). */
export const UPLOAD_CONSENT_VERSION = 'upload-2026-12-01';
export const UPLOAD_CONSENT_TEXT = 'This material is mine, or I have permission from the people in it to preserve it.';
export const RECORDING_CONSENT_TEXT = "I'm recording my own voice, or everyone being recorded has agreed.";

export const JOB_KINDS = ['media_derivatives', 'transcribe', 'draft_story', 'index_memory', 'reindex_all', 'storybook_narrative'] as const;
export type JobKind = (typeof JOB_KINDS)[number];
export const JOB_STATUSES = ['queued', 'running', 'succeeded', 'failed', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const JOB_LABELS: Record<JobKind, string> = {
  media_derivatives: 'Preparing the file',
  transcribe: 'Transcribing the recording',
  draft_story: 'Drafting a story',
  index_memory: 'Updating search',
  reindex_all: 'Rebuilding search',
  storybook_narrative: 'Drafting storybook text',
};

export const ANSWER_MODES = ['ai', 'extractive', 'insufficient', 'refusal'] as const;
export type AnswerMode = (typeof ANSWER_MODES)[number];

export const STORYBOOK_TEMPLATES = ['my_childhood', 'family_journey', 'college_memories', 'first_career', 'lessons'] as const;
export type StorybookTemplate = (typeof STORYBOOK_TEMPLATES)[number];
export const STORYBOOK_TEMPLATE_INFO: Record<StorybookTemplate, { title: string; description: string }> = {
  my_childhood: { title: 'My Childhood', description: 'Memories from your earliest years, in order.' },
  family_journey: { title: 'Our Family Journey', description: 'Memories filed under family, home and heritage.' },
  college_memories: { title: 'College Memories', description: 'Memories from your college chapter or about education.' },
  first_career: { title: 'My First Career', description: 'Memories from your first job and working life.' },
  lessons: { title: 'Lessons I Want to Pass On', description: 'Memories that hold the lessons you saved.' },
};

/** Where a piece of visible text came from (Req 5.5). Text plus an icon, never color alone. */
export const PROVENANCES = [
  'written_by_you',
  'original_recording',
  'machine_transcript',
  'edited_transcript',
  'typed_transcript',
  'ai_draft',
  'ai_assisted',
  'ai_assisted_edited',
  'sample',
] as const;
export type Provenance = (typeof PROVENANCES)[number];
export const PROVENANCE_LABELS: Record<Provenance, string> = {
  written_by_you: 'Written by you',
  original_recording: 'Original recording',
  machine_transcript: 'Machine transcript — may contain errors',
  edited_transcript: 'Transcript edited by you',
  typed_transcript: 'Transcript typed by you',
  ai_draft: 'AI draft — review before saving',
  ai_assisted: 'AI-assisted, approved by you',
  ai_assisted_edited: 'AI-assisted, edited and approved by you',
  sample: 'Sample content',
};

export function transcriptProvenance(source: TranscriptSource): Provenance {
  switch (source) {
    case 'provider':
      return 'machine_transcript';
    case 'edited':
      return 'edited_transcript';
    case 'typed':
      return 'typed_transcript';
    case 'sample':
      return 'sample';
  }
}

export function storyProvenance(origin: StoryOrigin, approved: boolean): Provenance {
  switch (origin) {
    case 'user_written':
      return 'written_by_you';
    case 'sample':
      return 'sample';
    case 'ai_edited':
      return approved ? 'ai_assisted_edited' : 'ai_draft';
    case 'ai_draft':
      return approved ? 'ai_assisted' : 'ai_draft';
  }
}

export function textOriginProvenance(origin: TextOrigin | null): Provenance | null {
  if (origin === null) return null;
  if (origin === 'user_written') return 'written_by_you';
  return origin === 'ai_draft' ? 'ai_draft' : 'ai_assisted_edited';
}

/** Kinds whose memories hold a recording, so the Studio applies to them. */
export const RECORDING_KINDS: readonly MemoryKind[] = ['voice', 'video'];
