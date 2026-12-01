-- Read-only checks after approved migrations, BEFORE activation.
BEGIN READ ONLY;
SELECT 'table_security' AS section, jsonb_agg(jsonb_build_object(
  'table',c.relname,'rls',c.relrowsecurity,'forced',c.relforcerowsecurity,
  'anon_select',has_table_privilege('anon',c.oid,'SELECT'),
  'authenticated_select',has_table_privilege('authenticated',c.oid,'SELECT'),
  'service_select',has_table_privilege('service_role',c.oid,'SELECT'),
  'service_insert',has_table_privilege('service_role',c.oid,'INSERT'),
  'service_update',has_table_privilege('service_role',c.oid,'UPDATE'),
  'service_delete',has_table_privilege('service_role',c.oid,'DELETE'),
  'service_truncate',has_table_privilege('service_role',c.oid,'TRUNCATE')
)) AS definition FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN
  ('linkedin_publication_attempts','linkedin_publication_events','linkedin_visual_locks')
UNION ALL
SELECT 'rpc_security',jsonb_agg(jsonb_build_object(
  'signature',p.oid::regprocedure::text,'owner',pg_get_userbyid(p.proowner),
  'definer',p.prosecdef,'config',p.proconfig,
  'anon',has_function_privilege('anon',p.oid,'EXECUTE'),
  'authenticated',has_function_privilege('authenticated',p.oid,'EXECUTE'),
  'service',has_function_privilege('service_role',p.oid,'EXECUTE')
)) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN
  ('reserve_linkedin_attempt','start_linkedin_send','finish_linkedin_attempt',
   'reset_linkedin_after_declared_deletion','edit_linkedin_publication',
   'resolve_linkedin_attempt','update_linkedin_shared_visual')
UNION ALL
SELECT 'private_security',jsonb_build_object(
  'service_usage',has_schema_privilege('service_role','lbmedia_linkedin_private','USAGE'),
  'browser_executable_helpers',(SELECT count(*) FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='lbmedia_linkedin_private'
      AND (has_function_privilege('anon',p.oid,'EXECUTE')
        OR has_function_privilege('authenticated',p.oid,'EXECUTE')
        OR has_function_privilege('service_role',p.oid,'EXECUTE'))),
  'enabled',(SELECT enabled FROM lbmedia_linkedin_private.control WHERE singleton)
)
UNION ALL
SELECT 'truncate_security',jsonb_agg(jsonb_build_object(
  'role',r.rolname,'table',c.oid::regclass::text,
  'truncate',has_table_privilege(r.oid,c.oid,'TRUNCATE')
)) FROM pg_roles r CROSS JOIN pg_class c
WHERE r.rolname IN ('anon','authenticated','service_role')
  AND c.oid IN ('public.news'::regclass,'public.publications'::regclass)
UNION ALL
SELECT 'invariants',jsonb_build_object(
  'active_without_publication',(SELECT count(*) FROM public.linkedin_publication_attempts a
    LEFT JOIN public.publications p ON p.id=a.publication_id
    WHERE a.state IN ('reserved','sending','uncertain') AND p.id IS NULL),
  'duplicate_active',(SELECT count(*) FROM (SELECT publication_id
    FROM public.linkedin_publication_attempts WHERE state IN ('reserved','sending','uncertain')
    GROUP BY publication_id HAVING count(*)>1) d),
  'published_without_archive',(SELECT count(*) FROM public.publications p
    WHERE p.channel='linkedin' AND p.status='published' AND NOT EXISTS (
      SELECT 1 FROM public.linkedin_publication_attempts a WHERE a.publication_id=p.id
      AND a.state='succeeded' AND a.published_at IS NOT DISTINCT FROM p.published_at
      AND a.published_url IS NOT DISTINCT FROM p.published_url)),
  'orphan_archives_expected_after_deletion',(SELECT count(*) FROM public.linkedin_publication_attempts a
    LEFT JOIN public.publications p ON p.id=a.publication_id WHERE p.id IS NULL),
  'private_context_rows',(SELECT count(*) FROM lbmedia_linkedin_private.write_context),
  'news',(SELECT count(*) FROM public.news),
  'publications',(SELECT count(*) FROM public.publications)
);
ROLLBACK;
