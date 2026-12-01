-- Prepared for approval. No data changes. Apply as postgres, LinkedIn paused.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $$ BEGIN
  IF current_user <> 'postgres' OR current_setting('server_version_num')::integer < 170000 THEN
    RAISE EXCEPTION 'Expected postgres on PostgreSQL 17+';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role' AND rolbypassrls) THEN
    RAISE EXCEPTION 'service_role BYPASSRLS prerequisite missing';
  END IF;
END $$;
-- TRUNCATE bypasses row guards and RLS. No application path uses it.
-- Do not change other legacy grants, RLS or global default privileges.
REVOKE TRUNCATE ON public.news, public.publications
  FROM PUBLIC, anon, authenticated, service_role;
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_roles r CROSS JOIN pg_class c
    WHERE r.rolname IN ('anon', 'authenticated', 'service_role')
      AND c.oid IN ('public.news'::regclass, 'public.publications'::regclass)
      AND has_table_privilege(r.oid, c.oid, 'TRUNCATE')
  ) THEN RAISE EXCEPTION 'Inherited TRUNCATE remains: stop and review'; END IF;
END $$;
COMMIT;
