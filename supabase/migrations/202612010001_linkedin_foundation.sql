-- Prepared for approval, not executed in production. Structural phase only.
-- Apply only after the runbook prerequisites and explicit authorization.
-- No existing publication/news row, status, reference, grant or policy is rewritten.
-- Atomic RPCs, write guards and historical initialization are separate phases:
-- do NOT enable the new application against this structural migration alone.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $$ BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Migration must run as postgres';
  END IF;
END $$;

-- Fail on name collisions rather than silently accepting incompatible objects.
ALTER TABLE public.publications
  ADD COLUMN linkedin_revision bigint NOT NULL DEFAULT 0,
  ADD CONSTRAINT publications_linkedin_revision_nonnegative
    CHECK (linkedin_revision >= 0);

CREATE TABLE public.linkedin_publication_attempts (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  -- Historical identity, deliberately NOT an FK to the mutable active table.
  -- The reservation RPC must verify the live publication and its channel.
  publication_id uuid NOT NULL,
  revision bigint NOT NULL CHECK (revision >= 0),
  request_id uuid NOT NULL UNIQUE,
  source text NOT NULL CHECK (source IN ('manual', 'scheduler', 'legacy')),
  actor_user_id uuid,
  CONSTRAINT linkedin_attempt_actor CHECK (
    (source = 'manual' AND actor_user_id IS NOT NULL)
    OR (source <> 'manual' AND actor_user_id IS NULL)
  ),
  state text NOT NULL CHECK (state IN
    ('reserved', 'sending', 'succeeded', 'rejected', 'uncertain', 'cancelled')),
  expected_scheduled_at timestamptz,
  -- Whitelisted editorial fields only. Never tokens, headers or raw API bodies.
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  snapshot_origin text NOT NULL CHECK (snapshot_origin IN
    ('captured_before_send', 'reconstructed_from_current_record')),
  external_post_id text,
  published_url text,
  published_at timestamptz,
  sending_started_at timestamptz,
  finished_at timestamptz,
  -- Stable application code and sanitized message, never raw LinkedIn responses.
  error_code text,
  error_message text CHECK (length(error_message) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT linkedin_attempt_sending_time
    CHECK (state <> 'sending' OR sending_started_at IS NOT NULL),
  CONSTRAINT linkedin_attempt_finished_time
    CHECK (state NOT IN ('succeeded', 'rejected', 'cancelled') OR finished_at IS NOT NULL),
  CONSTRAINT linkedin_attempt_identity UNIQUE (id, publication_id)
);

-- Uncertain attempts continue to block publication: no automatic lease expiry.
CREATE UNIQUE INDEX linkedin_one_unresolved_attempt_per_publication
  ON public.linkedin_publication_attempts(publication_id)
  WHERE state IN ('reserved', 'sending', 'uncertain');
CREATE UNIQUE INDEX linkedin_external_post_identity
  ON public.linkedin_publication_attempts(external_post_id)
  WHERE external_post_id IS NOT NULL;
CREATE INDEX linkedin_attempts_publication_history
  ON public.linkedin_publication_attempts(publication_id, created_at DESC, id);

CREATE TABLE public.linkedin_publication_events (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  -- Survives deleting the publication directly or via news ON DELETE CASCADE.
  publication_id uuid NOT NULL,
  attempt_id uuid,
  request_id uuid NOT NULL UNIQUE,
  event_type text NOT NULL CHECK (event_type IN
    ('legacy_imported', 'send_reserved', 'send_started', 'send_succeeded',
     'send_rejected', 'send_uncertain', 'deletion_declared_and_reset',
     'uncertainty_resolved')),
  actor_kind text NOT NULL CHECK (actor_kind IN ('user', 'scheduler', 'migration')),
  -- Identity asserted by the authenticated server; no dependency on auth.users.
  actor_user_id uuid,
  revision_before bigint CHECK (revision_before >= 0),
  revision_after bigint CHECK (revision_after >= 0),
  deletion_declared boolean NOT NULL DEFAULT false,
  deletion_api_verified boolean NOT NULL DEFAULT false
    CHECK (deletion_api_verified = false),
  reason_code text,
  reason_message text CHECK (length(reason_message) <= 1000),
  -- Same whitelist as attempts; keep only the historical information required.
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT linkedin_event_attempt_same_publication
    FOREIGN KEY (attempt_id, publication_id)
    REFERENCES public.linkedin_publication_attempts(id, publication_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT linkedin_reset_declared_by_user CHECK (
    event_type <> 'deletion_declared_and_reset'
    OR (deletion_declared AND actor_kind = 'user' AND actor_user_id IS NOT NULL)
  ),
  CONSTRAINT linkedin_event_user_identity CHECK (
    (actor_kind = 'user' AND actor_user_id IS NOT NULL)
    OR (actor_kind <> 'user' AND actor_user_id IS NULL)
  )
);
CREATE INDEX linkedin_events_publication_history
  ON public.linkedin_publication_events(publication_id, created_at DESC, id);

-- A persistent group-level marker survives resetting the last published member.
-- group_id has no parent group table in the supplied export: do not invent an FK.
CREATE TABLE public.linkedin_visual_locks (
  scope_kind text NOT NULL CHECK (scope_kind IN ('group', 'publication')),
  scope_id uuid NOT NULL,
  -- Retained as provenance even after the active source publication is deleted.
  source_publication_id uuid NOT NULL,
  image_url text,
  image_alt text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope_kind, scope_id),
  CONSTRAINT linkedin_individual_visual_scope CHECK (
    scope_kind <> 'publication' OR scope_id = source_publication_id
  )
);

ALTER TABLE public.linkedin_publication_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.linkedin_publication_attempts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.linkedin_publication_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.linkedin_publication_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.linkedin_visual_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.linkedin_visual_locks FORCE ROW LEVEL SECURITY;

-- Override broad Supabase default table grants on these NEW objects only.
-- No browser role can read editorial snapshots or append/change archives.
REVOKE ALL PRIVILEGES ON TABLE
  public.linkedin_publication_attempts,
  public.linkedin_publication_events,
  public.linkedin_visual_locks
  FROM PUBLIC, anon, authenticated, service_role;

-- service_role BYPASSRLS and absence of parent memberships confirmed by query(4).
-- No direct INSERT/UPDATE/DELETE/TRUNCATE grant. Only audited SECURITY DEFINER
-- RPCs from phase 2 may write. Their owner/search_path/ACL must be explicit.
GRANT SELECT ON TABLE
  public.linkedin_publication_attempts,
  public.linkedin_publication_events,
  public.linkedin_visual_locks
  TO service_role;

COMMIT;
