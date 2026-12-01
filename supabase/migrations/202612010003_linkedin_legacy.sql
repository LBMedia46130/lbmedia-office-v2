-- Prepared for approval. New archives/markers only; existing rows unchanged.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $$ BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Expected postgres'; END IF;
END $$;
SELECT lbmedia_linkedin_private.lock_writes();
DO $$ DECLARE v_pub public.publications; BEGIN
  IF EXISTS(SELECT 1 FROM lbmedia_linkedin_private.control WHERE enabled) THEN
    RAISE EXCEPTION 'Pause LinkedIn before historical initialization'; END IF;
  IF EXISTS(SELECT 1 FROM public.publications
    WHERE channel='linkedin' AND group_id IS NOT NULL
    GROUP BY group_id HAVING count(*)>1) THEN
    RAISE EXCEPTION 'Review duplicate LinkedIn members; no automatic correction'; END IF;
  IF EXISTS(
    SELECT 1 FROM public.publications p LEFT JOIN public.news n ON n.id=p.news_id
    WHERE p.group_id IN (SELECT group_id FROM public.publications
      WHERE channel='linkedin' AND status='published' AND group_id IS NOT NULL)
    GROUP BY p.group_id HAVING count(DISTINCT jsonb_build_array(coalesce(p.image_url,n.image_url)))>1
  ) THEN RAISE EXCEPTION 'Review inconsistent group visuals; no automatic correction'; END IF;
  FOR v_pub IN SELECT * FROM public.publications WHERE channel='linkedin' AND status='published' ORDER BY id LOOP
    PERFORM lbmedia_linkedin_private.import_legacy(v_pub);
  END LOOP;
END $$;
COMMIT;
-- Refresh PostgREST's function/column cache; no data or external publication.
NOTIFY pgrst, 'reload schema';
