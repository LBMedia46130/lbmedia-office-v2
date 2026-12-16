-- Mission 12B. Appliquer avant le code. Aucune reprise des données historiques.
BEGIN;
ALTER TABLE public.publications
  ADD COLUMN source_publication_id uuid,
  ADD CONSTRAINT publications_source_fk FOREIGN KEY (source_publication_id)
    REFERENCES public.publications(id) ON DELETE RESTRICT,
  ADD CONSTRAINT publications_followup_shape CHECK (source_publication_id IS NULL OR (
    channel = 'linkedin' AND news_id IS NULL AND group_id IS NULL
    AND source_publication_id <> id AND nullif(btrim(link_url), '') IS NOT NULL
  ));
CREATE INDEX publications_source_publication_idx ON public.publications(source_publication_id)
  WHERE source_publication_id IS NOT NULL;

-- Le verrou de statement LinkedIn existant sérialise déjà les mutations.
CREATE FUNCTION lbmedia_linkedin_private.guard_followup() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.source_publication_id IS DISTINCT FROM OLD.source_publication_id THEN
      RAISE EXCEPTION 'LI_SOURCE_IMMUTABLE';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.source_publication_id IS NULL THEN RETURN NEW; END IF;
  IF current_user NOT IN ('service_role','postgres') THEN RAISE EXCEPTION 'LI_SOURCE_DENIED'; END IF;
  IF NEW.scheduled_at IS NOT NULL OR NEW.status <> 'draft' OR NEW.linkedin_revision <> 0 OR
     NEW.published_at IS NOT NULL OR NEW.published_url IS NOT NULL THEN
    RAISE EXCEPTION 'LI_INITIAL_DRAFT_REQUIRED';
  END IF;
  PERFORM 1 FROM public.publications p
    WHERE p.id = NEW.source_publication_id AND p.channel = 'linkedin'
      AND p.source_publication_id IS NULL AND p.news_id IS NOT NULL AND p.status = 'published'
      AND EXISTS (SELECT 1 FROM public.linkedin_publication_attempts a
        WHERE a.publication_id = p.id AND a.state = 'succeeded')
      AND NOT EXISTS (SELECT 1 FROM public.linkedin_publication_attempts a
        WHERE a.publication_id = p.id AND a.state IN ('reserved','sending','uncertain'))
    FOR UPDATE OF p;
  IF NOT FOUND THEN RAISE EXCEPTION 'LI_INVALID_SOURCE'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION lbmedia_linkedin_private.guard_followup() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER lbmedia_guard_followup BEFORE INSERT OR UPDATE OF source_publication_id
  ON public.publications FOR EACH ROW EXECUTE FUNCTION lbmedia_linkedin_private.guard_followup();
COMMIT;
