-- READ ONLY. Export this ONE result as CSV (section, definition).
-- Replaces the multi-result export that returned uuid_function alone.
-- No credentials or publication rows selected. Review function definitions
-- for hardcoded sensitive literals before sharing. No migration is run.
BEGIN READ ONLY;

SELECT section, to_jsonb(definition) AS definition
FROM (
SELECT 'environment' AS section, jsonb_build_object(
  'server_version', current_setting('server_version'),
  'current_role', current_user,
  'session_role', session_user,
  'search_path', current_setting('search_path')
) AS definition
) AS section_result_1
UNION ALL
SELECT section, to_jsonb(definition) AS definition
FROM (
SELECT 'relation_security' AS section, coalesce(jsonb_agg(jsonb_build_object(
  'schema', n.nspname, 'name', c.relname,
  'owner', pg_get_userbyid(c.relowner), 'rls', c.relrowsecurity,
  'force_rls', c.relforcerowsecurity, 'acl', c.relacl::text
)), '[]'::jsonb) AS definition
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relname IN
  ('news', 'publications', 'linkedin_connection', 'linkedin_publication_attempts',
   'linkedin_publication_events', 'linkedin_visual_locks')
) AS section_result_2
UNION ALL
SELECT section, to_jsonb(definition) AS definition
FROM (
SELECT 'policies' AS section, coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) AS definition
FROM pg_policies p WHERE schemaname = 'public'
  AND tablename IN ('publications', 'news', 'linkedin_connection')
) AS section_result_3
UNION ALL
SELECT section, to_jsonb(definition) AS definition
FROM (
SELECT 'constraints' AS section, coalesce(jsonb_agg(jsonb_build_object(
  'table', conrelid::regclass::text, 'name', conname,
  'definition', pg_get_constraintdef(oid, true), 'validated', convalidated
)), '[]'::jsonb) AS definition
FROM pg_constraint
WHERE conrelid IN ('public.publications'::regclass, 'public.news'::regclass)
   OR confrelid IN ('public.publications'::regclass, 'public.news'::regclass)
) AS section_result_4
UNION ALL
SELECT section, to_jsonb(definition) AS definition
FROM (
SELECT 'non_internal_triggers' AS section,
  coalesce(jsonb_agg(jsonb_build_object(
    'table', tgrelid::regclass::text, 'name', tgname, 'enabled', tgenabled,
    'definition', pg_get_triggerdef(oid, true), 'function', tgfoid::regprocedure::text
  )), '[]'::jsonb) AS definition
FROM pg_trigger WHERE NOT tgisinternal
  AND tgrelid IN ('public.publications'::regclass, 'public.news'::regclass)
) AS section_result_5
UNION ALL
SELECT section, to_jsonb(definition) AS definition
FROM (
WITH RECURSIVE roots AS (
  SELECT tgfoid AS oid FROM pg_trigger WHERE NOT tgisinternal
    AND tgrelid IN ('public.publications'::regclass, 'public.news'::regclass)
  UNION
  SELECT d.refobjid FROM pg_depend d JOIN pg_attrdef a
    ON d.classid = 'pg_attrdef'::regclass AND d.objid = a.oid
  WHERE a.adrelid IN ('public.publications'::regclass, 'public.news'::regclass)
    AND d.refclassid = 'pg_proc'::regclass
  UNION
  SELECT d.refobjid FROM pg_depend d JOIN pg_policy p
    ON d.classid = 'pg_policy'::regclass AND d.objid = p.oid
  WHERE p.polrelid IN ('public.publications'::regclass, 'public.news'::regclass)
    AND d.refclassid = 'pg_proc'::regclass
), functions AS (
  SELECT oid FROM roots
  UNION
  SELECT d.refobjid FROM functions f JOIN pg_depend d
    ON d.classid = 'pg_proc'::regclass AND d.objid = f.oid
  WHERE d.refclassid = 'pg_proc'::regclass
)
SELECT 'function_dependencies' AS section,
  coalesce(jsonb_agg(jsonb_build_object(
    'signature', p.oid::regprocedure::text, 'owner', pg_get_userbyid(p.proowner),
    'security_definer', p.prosecdef, 'config', p.proconfig, 'acl', p.proacl::text,
    'language', l.lanname,
    'definition', CASE WHEN n.nspname <> 'pg_catalog' AND p.prokind = 'f'
      THEN pg_get_functiondef(p.oid) ELSE NULL END
  )), '[]'::jsonb) AS definition
FROM functions f JOIN pg_proc p ON p.oid = f.oid
JOIN pg_namespace n ON n.oid = p.pronamespace
JOIN pg_language l ON l.oid = p.prolang
) AS section_result_6
UNION ALL
SELECT section, to_jsonb(definition) AS definition
FROM (
SELECT 'column_types' AS section, jsonb_agg(jsonb_build_object(
  'table', c.relname, 'column', a.attname, 'type_schema', n.nspname,
  'type_name', t.typname, 'kind', t.typtype,
  'base_type', CASE WHEN t.typbasetype <> 0 THEN t.typbasetype::regtype::text END
)) AS definition FROM pg_attribute a
JOIN pg_class c ON c.oid = a.attrelid
JOIN pg_type t ON t.oid = a.atttypid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE a.attrelid IN ('public.publications'::regclass, 'public.news'::regclass)
  AND a.attnum > 0 AND NOT a.attisdropped
) AS section_result_7
UNION ALL
SELECT section, to_jsonb(definition) AS definition
FROM (
WITH RECURSIVE roles AS (
  SELECT oid FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'service_role', 'postgres')
  UNION
  SELECT m.roleid FROM pg_auth_members m JOIN roles r ON r.oid = m.member
)
SELECT 'role_attributes' AS section, jsonb_agg(jsonb_build_object(
  'name', rolname, 'inherit', rolinherit, 'superuser', rolsuper, 'bypassrls', rolbypassrls
)) AS definition FROM pg_roles WHERE oid IN (SELECT oid FROM roles)
) AS section_result_8
UNION ALL
SELECT section, to_jsonb(definition) AS definition
FROM (
SELECT 'role_memberships' AS section,
  coalesce(jsonb_agg(jsonb_build_object(
    'role', pg_get_userbyid(roleid), 'member', pg_get_userbyid(member),
    'admin_option', admin_option
  )), '[]'::jsonb) AS definition FROM pg_auth_members
) AS section_result_9
UNION ALL
SELECT section, to_jsonb(definition) AS definition
FROM (
SELECT 'public_schema_acl' AS section, nspacl::text AS definition
FROM pg_namespace WHERE nspname = 'public'
) AS section_result_10
UNION ALL
SELECT section, to_jsonb(definition) AS definition
FROM (
SELECT 'column_acl' AS section,
  coalesce(jsonb_agg(jsonb_build_object(
    'table', a.attrelid::regclass::text, 'column', a.attname, 'acl', a.attacl::text
  )), '[]'::jsonb) AS definition
FROM pg_attribute a
WHERE a.attrelid IN ('public.publications'::regclass, 'public.news'::regclass)
  AND a.attnum > 0 AND NOT a.attisdropped AND a.attacl IS NOT NULL
) AS section_result_11
UNION ALL
SELECT section, to_jsonb(definition) AS definition
FROM (
SELECT 'effective_table_privileges' AS section, jsonb_agg(jsonb_build_object(
  'role', r.rolname, 'table', c.oid::regclass::text,
  'select', has_table_privilege(r.oid, c.oid, 'SELECT'),
  'insert', has_table_privilege(r.oid, c.oid, 'INSERT'),
  'update', has_table_privilege(r.oid, c.oid, 'UPDATE'),
  'delete', has_table_privilege(r.oid, c.oid, 'DELETE'),
  'truncate', has_table_privilege(r.oid, c.oid, 'TRUNCATE')
)) AS definition FROM pg_roles r CROSS JOIN pg_class c
WHERE r.rolname IN ('anon', 'authenticated', 'service_role')
  AND c.oid IN ('public.publications'::regclass, 'public.news'::regclass)
) AS section_result_12
UNION ALL
SELECT section, to_jsonb(definition) AS definition
FROM (
SELECT 'possible_indirect_writers' AS section,
  coalesce(jsonb_agg(jsonb_build_object(
    'signature', p.oid::regprocedure::text, 'security_definer', p.prosecdef,
    'owner', pg_get_userbyid(p.proowner), 'acl', p.proacl::text
  )), '[]'::jsonb) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND p.prokind = 'f'
  AND (p.prosrc ILIKE '%publications%' OR p.prosrc ILIKE '%news%')
) AS section_result_13
UNION ALL
SELECT section, to_jsonb(definition) AS definition
FROM (
SELECT 'default_privileges' AS section,
  coalesce(jsonb_agg(jsonb_build_object(
    'owner', pg_get_userbyid(d.defaclrole), 'schema', n.nspname,
    'kind', d.defaclobjtype, 'acl', d.defaclacl::text
  )), '[]'::jsonb) AS definition
FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace
WHERE d.defaclnamespace = 0 OR n.nspname = 'public'
) AS section_result_14
UNION ALL
SELECT section, to_jsonb(definition) AS definition
FROM (
SELECT 'uuid_function' AS section,
  coalesce(jsonb_agg(jsonb_build_object(
    'signature', p.oid::regprocedure::text, 'schema', n.nspname,
    'acl', p.proacl::text, 'extension', e.extname
  )), '[]'::jsonb) AS definition
FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
LEFT JOIN pg_depend d ON d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
LEFT JOIN pg_extension e ON d.refclassid = 'pg_extension'::regclass AND e.oid = d.refobjid
WHERE p.proname = 'gen_random_uuid' AND p.pronargs = 0
) AS section_result_15
ORDER BY section;

ROLLBACK;
