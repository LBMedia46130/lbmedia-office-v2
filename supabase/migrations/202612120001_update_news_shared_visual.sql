-- À appliquer sur autorisation, après les migrations LinkedIn 20261201.
BEGIN;

CREATE FUNCTION public.update_news_shared_visual(
  p_news_id uuid,
  p_expected_updated_at timestamptz,
  p_image_url text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  article public.news;
  member public.publications;
BEGIN
  IF p_image_url IS NULL OR length(p_image_url) > 2048 OR p_image_url !~ '^https?://' THEN
    RAISE EXCEPTION 'NEWS_VISUAL_INVALID';
  END IF;
  PERFORM lbmedia_linkedin_private.lock_writes();
  SELECT * INTO article FROM public.news WHERE id = p_news_id FOR UPDATE;
  IF NOT FOUND OR article.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'NEWS_VISUAL_STALE';
  END IF;

  -- Verrouiller les supports avant de vérifier une réservation concurrente.
  PERFORM 1 FROM public.publications
    WHERE news_id = p_news_id ORDER BY id FOR UPDATE;

  IF EXISTS (SELECT 1 FROM public.publications
    WHERE news_id = p_news_id AND channel = 'brevo' AND status <> 'published'
      AND brevo_campaign_id IS NOT NULL) THEN
    RAISE EXCEPTION 'NEWS_VISUAL_BREVO';
  END IF;

  -- Un statut failed récent peut être une réservation Facebook encore active.
  IF EXISTS (SELECT 1 FROM public.publications
    WHERE news_id = p_news_id AND channel = 'facebook' AND status = 'failed'
      AND updated_at >= now() - interval '60 seconds') THEN
    RAISE EXCEPTION 'NEWS_VISUAL_BUSY';
  END IF;

  FOR member IN SELECT * FROM public.publications
    WHERE news_id = p_news_id AND status <> 'published'
      AND channel IN ('website', 'linkedin', 'facebook', 'google_business', 'brevo')
    ORDER BY id
  LOOP
    IF member.channel = 'linkedin' THEN
      PERFORM lbmedia_linkedin_private.require_enabled();
      INSERT INTO lbmedia_linkedin_private.write_context
        VALUES (txid_current(), member.id, 'visual');
    END IF;
    -- Le déclencheur LinkedIn contrôle les verrous et les tentatives en cours.
    UPDATE public.publications SET image_url = p_image_url, updated_at = now()
      WHERE id = member.id;
    IF member.channel = 'linkedin' THEN
      DELETE FROM lbmedia_linkedin_private.write_context WHERE transaction_id = txid_current();
    END IF;
  END LOOP;

  UPDATE public.news SET image_url = p_image_url, updated_at = now()
    WHERE id = p_news_id RETURNING * INTO article;
  RETURN to_jsonb(article);
END;
$$;

REVOKE ALL ON FUNCTION public.update_news_shared_visual(uuid, timestamptz, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_news_shared_visual(uuid, timestamptz, text) TO service_role;

COMMIT;
