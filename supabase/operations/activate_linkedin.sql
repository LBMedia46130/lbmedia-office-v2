-- OPERATOR ACTION, not an automatic migration. Requires separately approved
-- compatible application, successful checks/backups and all old workers drained.
BEGIN;
SET LOCAL lock_timeout='5s';
SELECT lbmedia_linkedin_private.lock_writes();
DO $$ BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Expected postgres'; END IF;
  IF EXISTS(SELECT 1 FROM public.linkedin_publication_attempts
    WHERE state IN ('reserved','sending','uncertain')) THEN
    RAISE EXCEPTION 'Resolve existing in-flight attempts before activation'; END IF;
  IF EXISTS(SELECT 1 FROM public.publications p WHERE channel='linkedin' AND status='published'
    AND NOT EXISTS(SELECT 1 FROM public.linkedin_publication_attempts a
      WHERE a.publication_id=p.id AND a.state='succeeded'
      AND a.published_at IS NOT DISTINCT FROM p.published_at
      AND a.published_url IS NOT DISTINCT FROM p.published_url)) THEN
    RAISE EXCEPTION 'Historical initialization incomplete'; END IF;
END $$;
UPDATE lbmedia_linkedin_private.control SET enabled=true WHERE singleton;
COMMIT;
