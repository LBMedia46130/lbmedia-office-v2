-- Verrou persistant avant écriture distante. NULL conserve les lignes historiques.
ALTER TABLE public.publications ADD COLUMN wordpress_schedule_state text,
  ADD CONSTRAINT wordpress_schedule_channel CHECK (
    wordpress_schedule_state IS NULL OR (channel = 'website'
      AND wordpress_schedule_state IN ('schedule', 'publish', 'cancel', 'future'))
  );

CREATE FUNCTION public.protect_wordpress_schedule() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.wordpress_schedule_state IS NOT NULL THEN
      RAISE EXCEPTION 'Vérifier la programmation WordPress avant suppression.';
    END IF;
    RETURN OLD;
  END IF;
  IF current_user NOT IN ('service_role','postgres') AND
    (CASE WHEN TG_OP = 'INSERT' THEN NEW.wordpress_schedule_state IS NOT NULL
          ELSE NEW.wordpress_schedule_state IS DISTINCT FROM OLD.wordpress_schedule_state END) THEN
    RAISE EXCEPTION 'Programmation WordPress réservée au serveur.';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_wordpress_schedule() FROM PUBLIC;
CREATE TRIGGER protect_wordpress_schedule BEFORE INSERT OR UPDATE OR DELETE
ON public.publications FOR EACH ROW EXECUTE FUNCTION public.protect_wordpress_schedule();
