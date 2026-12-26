-- Local delivery state and remote resource name. Existing rows remain unchanged.
ALTER TABLE public.publications
  ADD COLUMN google_business_delivery jsonb,
  ADD CONSTRAINT google_business_delivery_channel CHECK (
    google_business_delivery IS NULL OR (
      channel = 'google_business' AND jsonb_typeof(google_business_delivery) = 'object'
      AND coalesce(google_business_delivery->>'phase' IN (
        'queued', 'submitting', 'scheduled', 'processing', 'live', 'rejected', 'uncertain', 'cancelled'
      ), false)
    )
  );

-- Stop stale editors and shared-visual updates from altering a reserved payload.
CREATE FUNCTION public.protect_google_business_delivery() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.google_business_delivery IS NOT NULL AND current_user NOT IN ('service_role', 'postgres') THEN
      RAISE EXCEPTION 'L’état de diffusion Google est réservé au serveur Office.';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.google_business_delivery IS DISTINCT FROM OLD.google_business_delivery
        AND current_user NOT IN ('service_role', 'postgres') THEN
      RAISE EXCEPTION 'L’état de diffusion Google est réservé au serveur Office.';
    END IF;
  END IF;
  IF OLD.channel <> 'google_business' OR OLD.google_business_delivery IS NULL
      OR OLD.google_business_delivery->>'phase' = 'cancelled' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Une diffusion Google Business est enregistrée pour cette publication.';
  END IF;
  IF ROW(NEW.channel, NEW.news_id, NEW.group_id, NEW.content, NEW.title,
        NEW.link_url, NEW.call_to_action, NEW.image_url)
      IS DISTINCT FROM ROW(OLD.channel, OLD.news_id, OLD.group_id, OLD.content, OLD.title,
        OLD.link_url, OLD.call_to_action, OLD.image_url)
    OR (NEW.google_business_delivery IS NOT DISTINCT FROM OLD.google_business_delivery
       AND ROW(NEW.status, NEW.scheduled_at, NEW.published_at, NEW.published_url)
       IS DISTINCT FROM ROW(OLD.status, OLD.scheduled_at, OLD.published_at, OLD.published_url)) THEN
    RAISE EXCEPTION 'La diffusion Google Business verrouille cette déclinaison.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_google_business_delivery() FROM PUBLIC;
CREATE TRIGGER protect_google_business_delivery
  BEFORE INSERT OR UPDATE OR DELETE ON public.publications
  FOR EACH ROW EXECUTE FUNCTION public.protect_google_business_delivery();
