-- Row-level security (design.md §6.4, Req 43.2). User-scoped queries run inside withUserTx, which
-- sets app.user_id and switches to the restricted role echoes_app for the transaction. Every user-
-- owned table forces RLS with an owner policy, so a query bug can't read or change another user's
-- rows. Account tables (users, sessions) get no grants: only the auth module touches them, through
-- withSystemTx.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'echoes_app') THEN
    CREATE ROLE echoes_app NOLOGIN;
  END IF;
END
$$;
GRANT echoes_app TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO echoes_app;

CREATE OR REPLACE FUNCTION app_user_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION app_user_id() TO echoes_app;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'consent_records', 'life_chapters', 'people', 'places', 'tags', 'memories', 'memory_people',
    'memory_places', 'memory_tags', 'media_assets', 'transcripts', 'stories', 'memory_highlights',
    'memory_search_docs', 'memory_chunks', 'conversations', 'conversation_messages', 'message_sources',
    'storybooks', 'storybook_entries', 'shares', 'processing_jobs', 'ai_usage'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY owner_all ON %I USING (owner_id = app_user_id()) WITH CHECK (owner_id = app_user_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO echoes_app', t);
  END LOOP;
END
$$;

-- A recipient can see that a share was granted to them; shared content itself is read only through
-- the share-access resolver (withSystemTx with a fixed projection), never through user queries.
CREATE POLICY grantee_read ON shares FOR SELECT USING (grantee_user_id = app_user_id());

-- Permanent deletion inside a user transaction queues file removal. The app role may add to the
-- queue but can't read or change it.
GRANT INSERT ON storage_deletions TO echoes_app;

-- The app role may read three columns of users: its own row, and the accounts that accepted its
-- own share invites (owners see who accepted, Req 39.3). RLS is enabled but not forced, so the
-- auth module (connecting role) still reads and writes accounts through withSystemTx.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
CREATE POLICY self_read ON users FOR SELECT TO echoes_app USING (id = app_user_id());
CREATE POLICY share_grantee_read ON users FOR SELECT TO echoes_app
  USING (id IN (SELECT grantee_user_id FROM shares WHERE owner_id = app_user_id() AND grantee_user_id IS NOT NULL));
GRANT SELECT (id, display_name, email) ON users TO echoes_app;
