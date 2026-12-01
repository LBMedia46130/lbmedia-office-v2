-- Read-only aggregated DATA preflight. Export result before any approved migration.
BEGIN READ ONLY;
SELECT 'row_counts' AS section, jsonb_build_object(
  'news',(SELECT count(*) FROM public.news),
  'publications',(SELECT count(*) FROM public.publications),
  'linkedin',(SELECT count(*) FROM public.publications WHERE channel='linkedin'),
  'linkedin_published',(SELECT count(*) FROM public.publications WHERE channel='linkedin' AND status='published')
) AS definition
UNION ALL
SELECT 'status_counts', coalesce(jsonb_agg(to_jsonb(s)),'[]'::jsonb)
FROM (SELECT channel,status,count(*) AS total FROM public.publications GROUP BY channel,status ORDER BY channel,status) s
UNION ALL
SELECT 'legacy_anomalies', jsonb_build_object(
  'invalid_linkedin_status',(SELECT count(*) FROM public.publications
    WHERE channel='linkedin' AND status NOT IN ('draft','ready','scheduled','published','failed')),
  'scheduled_without_date',(SELECT count(*) FROM public.publications
    WHERE channel='linkedin' AND status='scheduled' AND scheduled_at IS NULL),
  'unpublished_with_references',(SELECT count(*) FROM public.publications WHERE channel='linkedin'
    AND status<>'published' AND (published_at IS NOT NULL OR published_url IS NOT NULL)),
  'duplicate_linkedin_groups',(SELECT count(*) FROM (SELECT group_id FROM public.publications
    WHERE channel='linkedin' AND group_id IS NOT NULL GROUP BY group_id HAVING count(*)>1) d),
  'inconsistent_published_group_visuals',(SELECT count(*) FROM (
    SELECT p.group_id FROM public.publications p LEFT JOIN public.news n ON n.id=p.news_id
    WHERE p.group_id IN (SELECT group_id FROM public.publications
      WHERE channel='linkedin' AND status='published' AND group_id IS NOT NULL)
    GROUP BY p.group_id HAVING count(DISTINCT jsonb_build_array(coalesce(p.image_url,n.image_url)))>1
  ) d)
);
ROLLBACK;
