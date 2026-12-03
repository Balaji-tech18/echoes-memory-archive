-- Echoes schema (design.md §6). Hand-written so that composite ownership keys, CHECK constraints,
-- generated tsvector columns, pgvector columns and partial indexes are explicit. The Drizzle table
-- definitions in src/server/db/schema.ts mirror this file for typed queries.
-- Never edit an applied migration; add a new numbered file instead.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Accounts ------------------------------------------------------------------------------------------

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  email_normalized text NOT NULL UNIQUE,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  password_hash text NOT NULL,
  recovery_code_hash text,
  birth_year integer CHECK (birth_year BETWEEN 1900 AND 2100),
  onboarding_completed_at timestamptz,
  text_scale text NOT NULL DEFAULT 'standard' CHECK (text_scale IN ('standard', 'large', 'larger')),
  motion text NOT NULL DEFAULT 'system' CHECK (motion IN ('system', 'reduce')),
  is_demo boolean NOT NULL DEFAULT false,
  demo_expires_at timestamptz,
  last_export_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX users_demo_expiry_idx ON users (demo_expires_at) WHERE is_demo;

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  user_agent text NOT NULL DEFAULT '' CHECK (char_length(user_agent) <= 200)
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE consent_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  capability text NOT NULL CHECK (capability IN ('privacy_notice', 'ai_transcription', 'ai_generation', 'ai_cloud_embeddings')),
  granted boolean NOT NULL,
  statement_version text NOT NULL CHECK (char_length(statement_version) <= 60),
  provider_label text CHECK (char_length(provider_label) <= 120),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX consent_records_owner_idx ON consent_records (owner_id, capability, created_at DESC);

-- Organizing vocabularies -----------------------------------------------------------------------

CREATE TABLE life_chapters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  start_date date NOT NULL,
  end_date date,
  color text NOT NULL DEFAULT 'amber' CHECK (color IN ('amber', 'sage', 'rose', 'slate', 'plum', 'teal')),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  is_sample boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date),
  UNIQUE (id, owner_id)
);
CREATE INDEX life_chapters_owner_idx ON life_chapters (owner_id, start_date);

CREATE TABLE people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 120),
  relationship text NOT NULL DEFAULT '' CHECK (char_length(relationship) <= 80),
  aliases text[] NOT NULL DEFAULT '{}' CHECK (cardinality(aliases) <= 10),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 5000),
  is_sample boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id)
);
CREATE INDEX people_owner_idx ON people (owner_id);
CREATE INDEX people_name_trgm_idx ON people USING gin (display_name gin_trgm_ops);

CREATE TABLE places (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  aliases text[] NOT NULL DEFAULT '{}' CHECK (cardinality(aliases) <= 10),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 5000),
  is_sample boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id)
);
CREATE INDEX places_owner_idx ON places (owner_id);
CREATE INDEX places_name_trgm_idx ON places USING gin (name gin_trgm_ops);

CREATE TABLE tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40 AND name = lower(name)),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, name),
  UNIQUE (id, owner_id)
);

-- Memories ----------------------------------------------------------------------------------------

CREATE TABLE memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('written', 'voice', 'photo', 'video', 'letter', 'document', 'event')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 100000),
  category text NOT NULL DEFAULT 'other' CHECK (category IN ('family', 'relationships', 'friends', 'education', 'work', 'travel', 'home', 'celebrations', 'achievements', 'challenges', 'lessons', 'hobbies', 'heritage', 'other')),
  original_medium text CHECK (original_medium IN ('cassette', 'answering_machine', 'voicemail', 'vinyl', 'reel_to_reel', 'home_video', 'photo_print', 'slide', 'polaroid', 'handwritten_letter', 'journal', 'newspaper', 'born_digital', 'other')),
  date_precision text NOT NULL DEFAULT 'unknown' CHECK (date_precision IN ('day', 'month', 'year', 'decade', 'range', 'unknown')),
  date_start date,
  date_end date,
  date_approximate boolean NOT NULL DEFAULT false,
  date_note text NOT NULL DEFAULT '' CHECK (char_length(date_note) <= 200),
  date_source text CHECK (date_source IN ('user', 'exif_accepted', 'extraction_accepted', 'sample')),
  life_chapter_id uuid,
  ai_excluded boolean NOT NULL DEFAULT false,
  is_sample boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((date_precision = 'unknown') = (date_start IS NULL AND date_end IS NULL)),
  CHECK (date_start IS NULL OR (date_end IS NOT NULL AND date_end >= date_start)),
  CHECK ((date_start IS NULL) = (date_source IS NULL)),
  UNIQUE (id, owner_id),
  FOREIGN KEY (life_chapter_id, owner_id) REFERENCES life_chapters (id, owner_id) ON DELETE SET NULL (life_chapter_id)
);
CREATE INDEX memories_owner_date_idx ON memories (owner_id, date_start);
CREATE INDEX memories_owner_created_idx ON memories (owner_id, created_at DESC);
CREATE INDEX memories_owner_kind_idx ON memories (owner_id, kind);
CREATE INDEX memories_owner_category_idx ON memories (owner_id, category);
CREATE INDEX memories_trash_idx ON memories (owner_id, deleted_at) WHERE deleted_at IS NOT NULL;
CREATE INDEX memories_title_trgm_idx ON memories USING gin (title gin_trgm_ops);

CREATE TABLE memory_people (
  memory_id uuid NOT NULL,
  person_id uuid NOT NULL,
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (memory_id, person_id),
  FOREIGN KEY (memory_id, owner_id) REFERENCES memories (id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (person_id, owner_id) REFERENCES people (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX memory_people_person_idx ON memory_people (person_id);

CREATE TABLE memory_places (
  memory_id uuid NOT NULL,
  place_id uuid NOT NULL,
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (memory_id, place_id),
  FOREIGN KEY (memory_id, owner_id) REFERENCES memories (id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (place_id, owner_id) REFERENCES places (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX memory_places_place_idx ON memory_places (place_id);

CREATE TABLE memory_tags (
  memory_id uuid NOT NULL,
  tag_id uuid NOT NULL,
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (memory_id, tag_id),
  FOREIGN KEY (memory_id, owner_id) REFERENCES memories (id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (tag_id, owner_id) REFERENCES tags (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX memory_tags_tag_idx ON memory_tags (tag_id);

CREATE TABLE media_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  memory_id uuid NOT NULL,
  media_type text NOT NULL CHECK (media_type IN ('image', 'audio', 'video', 'document')),
  storage_key text NOT NULL UNIQUE,
  original_filename text NOT NULL DEFAULT '' CHECK (char_length(original_filename) <= 255),
  declared_type text NOT NULL DEFAULT '' CHECK (char_length(declared_type) <= 200),
  mime_type text,
  declared_size integer NOT NULL CHECK (declared_size > 0),
  size_bytes integer NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  sha256 text,
  width integer,
  height integer,
  duration_ms integer,
  waveform jsonb,
  caption text NOT NULL DEFAULT '' CHECK (char_length(caption) <= 2000),
  alt_text text NOT NULL DEFAULT '' CHECK (char_length(alt_text) <= 500),
  exif_taken_at date,
  has_display boolean NOT NULL DEFAULT false,
  has_thumb boolean NOT NULL DEFAULT false,
  has_poster boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'uploaded', 'processing', 'ready', 'failed')),
  error_code text,
  error_message text,
  consent_confirmed_at timestamptz NOT NULL,
  consent_statement_version text NOT NULL,
  is_sample boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id),
  FOREIGN KEY (memory_id, owner_id) REFERENCES memories (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX media_assets_memory_idx ON media_assets (memory_id, sort_order);
CREATE INDEX media_assets_owner_idx ON media_assets (owner_id);

CREATE TABLE transcripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  memory_id uuid NOT NULL,
  media_asset_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  text text NOT NULL CHECK (char_length(text) <= 200000),
  segments jsonb,
  language text CHECK (char_length(language) <= 40),
  source text NOT NULL CHECK (source IN ('provider', 'typed', 'edited', 'sample')),
  provider text,
  model text,
  based_on_version integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (media_asset_id, version),
  UNIQUE (id, owner_id),
  FOREIGN KEY (memory_id, owner_id) REFERENCES memories (id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (media_asset_id, owner_id) REFERENCES media_assets (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX transcripts_memory_idx ON transcripts (memory_id);

CREATE TABLE stories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  memory_id uuid NOT NULL,
  version integer NOT NULL CHECK (version >= 1),
  content text NOT NULL CHECK (char_length(content) <= 100000),
  title_suggestion text CHECK (char_length(title_suggestion) <= 200),
  origin text NOT NULL CHECK (origin IN ('ai_draft', 'ai_edited', 'user_written', 'sample')),
  approved_at timestamptz,
  -- A discarded AI draft stays in the history but no longer waits for review.
  dismissed_at timestamptz,
  source_transcript_id uuid REFERENCES transcripts (id) ON DELETE SET NULL,
  provider text,
  model text,
  prompt_version text,
  extraction jsonb,
  review_flags jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (memory_id, version),
  FOREIGN KEY (memory_id, owner_id) REFERENCES memories (id, owner_id) ON DELETE CASCADE
);

CREATE TABLE memory_highlights (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  memory_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('lesson', 'event', 'emotion', 'quote')),
  text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 2000),
  evidence_quote text CHECK (char_length(evidence_quote) <= 2000),
  origin text NOT NULL CHECK (origin IN ('ai_extracted_accepted', 'user', 'sample')),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (memory_id, owner_id) REFERENCES memories (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX memory_highlights_memory_idx ON memory_highlights (memory_id);
CREATE INDEX memory_highlights_owner_kind_idx ON memory_highlights (owner_id, kind);

-- Search index ------------------------------------------------------------------------------------

CREATE TABLE memory_search_docs (
  memory_id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  document text NOT NULL,
  tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', document)) STORED,
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (memory_id, owner_id) REFERENCES memories (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX memory_search_docs_tsv_idx ON memory_search_docs USING gin (tsv);
CREATE INDEX memory_search_docs_owner_idx ON memory_search_docs (owner_id);

CREATE TABLE memory_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  memory_id uuid NOT NULL,
  chunk_index integer NOT NULL,
  source text NOT NULL CHECK (source IN ('title', 'body', 'story', 'transcript', 'caption', 'highlight', 'metadata')),
  content text NOT NULL CHECK (char_length(content) <= 2000),
  embedding vector(384),
  embedding_model text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (memory_id, owner_id) REFERENCES memories (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX memory_chunks_owner_model_idx ON memory_chunks (owner_id, embedding_model);
CREATE INDEX memory_chunks_memory_idx ON memory_chunks (memory_id);

-- Conversations -----------------------------------------------------------------------------------

CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '' CHECK (char_length(title) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id)
);
CREATE INDEX conversations_owner_idx ON conversations (owner_id, updated_at DESC);

CREATE TABLE conversation_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL CHECK (char_length(content) <= 20000),
  answer_mode text CHECK (answer_mode IN ('ai', 'extractive', 'insufficient', 'refusal')),
  payload jsonb,
  interpretation jsonb,
  provider text,
  model text,
  prompt_version text,
  redacted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (id, owner_id),
  FOREIGN KEY (conversation_id, owner_id) REFERENCES conversations (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX conversation_messages_thread_idx ON conversation_messages (conversation_id, created_at);

CREATE TABLE message_sources (
  message_id uuid NOT NULL,
  memory_id uuid NOT NULL,
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(label) <= 8),
  rank integer NOT NULL,
  excerpt text NOT NULL DEFAULT '' CHECK (char_length(excerpt) <= 1000),
  reasons jsonb NOT NULL DEFAULT '[]',
  PRIMARY KEY (message_id, memory_id),
  FOREIGN KEY (message_id, owner_id) REFERENCES conversation_messages (id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (memory_id, owner_id) REFERENCES memories (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX message_sources_memory_idx ON message_sources (memory_id);

-- Storybooks and sharing --------------------------------------------------------------------------

CREATE TABLE storybooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  subtitle text NOT NULL DEFAULT '' CHECK (char_length(subtitle) <= 200),
  dedication text NOT NULL DEFAULT '' CHECK (char_length(dedication) <= 1000),
  introduction text NOT NULL DEFAULT '' CHECK (char_length(introduction) <= 10000),
  introduction_origin text CHECK (introduction_origin IN ('ai_draft', 'ai_edited', 'user_written')),
  introduction_flags jsonb,
  closing text NOT NULL DEFAULT '' CHECK (char_length(closing) <= 5000),
  cover_asset_id uuid,
  template text CHECK (template IN ('my_childhood', 'family_journey', 'college_memories', 'first_career', 'lessons')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at timestamptz,
  needs_review boolean NOT NULL DEFAULT false,
  is_sample boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id),
  FOREIGN KEY (cover_asset_id, owner_id) REFERENCES media_assets (id, owner_id) ON DELETE SET NULL (cover_asset_id)
);
CREATE INDEX storybooks_owner_idx ON storybooks (owner_id, updated_at DESC);

CREATE TABLE storybook_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  storybook_id uuid NOT NULL,
  memory_id uuid NOT NULL,
  position integer NOT NULL,
  bridge_text text NOT NULL DEFAULT '' CHECK (char_length(bridge_text) <= 5000),
  bridge_origin text CHECK (bridge_origin IN ('ai_draft', 'ai_edited', 'user_written')),
  bridge_flags jsonb,
  quote text CHECK (char_length(quote) <= 1000),
  excluded_media_ids uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (storybook_id, memory_id),
  FOREIGN KEY (storybook_id, owner_id) REFERENCES storybooks (id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (memory_id, owner_id) REFERENCES memories (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX storybook_entries_book_idx ON storybook_entries (storybook_id, position);
CREATE INDEX storybook_entries_memory_idx ON storybook_entries (memory_id);

CREATE TABLE shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  storybook_id uuid,
  memory_id uuid,
  recipient_label text NOT NULL DEFAULT '' CHECK (char_length(recipient_label) <= 80),
  token_hash text UNIQUE,
  invite_expires_at timestamptz NOT NULL,
  grantee_user_id uuid REFERENCES users (id) ON DELETE CASCADE,
  allow_download boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  redeemed_at timestamptz,
  revoked_at timestamptz,
  CHECK (num_nonnulls(storybook_id, memory_id) = 1),
  FOREIGN KEY (storybook_id, owner_id) REFERENCES storybooks (id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (memory_id, owner_id) REFERENCES memories (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX shares_owner_idx ON shares (owner_id);
CREATE INDEX shares_grantee_idx ON shares (grantee_user_id);

-- Operations --------------------------------------------------------------------------------------

CREATE TABLE processing_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('media_derivatives', 'transcribe', 'draft_story', 'index_memory', 'reindex_all', 'storybook_narrative')),
  dedupe_key text NOT NULL,
  memory_id uuid,
  media_asset_id uuid,
  storybook_id uuid,
  payload jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  -- Runnable at once unless a retry sets a later time (from the app's clock).
  run_after timestamptz NOT NULL DEFAULT '-infinity',
  locked_at timestamptz,
  error_code text,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  FOREIGN KEY (memory_id, owner_id) REFERENCES memories (id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (media_asset_id, owner_id) REFERENCES media_assets (id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (storybook_id, owner_id) REFERENCES storybooks (id, owner_id) ON DELETE CASCADE
);
-- One queued job per purpose; a running job doesn't block a newer queued one (so edits made while
-- a job runs are never lost).
CREATE UNIQUE INDEX processing_jobs_queued_uniq ON processing_jobs (dedupe_key) WHERE status = 'queued';
CREATE INDEX processing_jobs_claim_idx ON processing_jobs (status, run_after);
CREATE INDEX processing_jobs_memory_idx ON processing_jobs (owner_id, memory_id);

CREATE TABLE ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  capability text NOT NULL CHECK (capability IN ('transcription', 'generation', 'embeddings')),
  provider text NOT NULL,
  model text NOT NULL,
  units integer NOT NULL CHECK (units >= 0),
  request_kind text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_usage_owner_idx ON ai_usage (owner_id, capability, created_at);

-- Holds no owner_id, so pending file deletions survive account deletion (design.md §16).
CREATE TABLE storage_deletions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  storage_key text NOT NULL,
  is_prefix boolean NOT NULL DEFAULT false,
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  run_after timestamptz NOT NULL DEFAULT '-infinity',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX storage_deletions_run_idx ON storage_deletions (run_after);
