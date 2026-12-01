-- Prepared for approval. LinkedIn MUST be paused; old workers must have drained.
-- Does not enable the new RPCs: the private control flag starts false.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $$ BEGIN
  IF current_user <> 'postgres' THEN RAISE EXCEPTION 'Expected postgres'; END IF;
END $$;

CREATE SCHEMA lbmedia_linkedin_private AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA lbmedia_linkedin_private FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE lbmedia_linkedin_private.control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO lbmedia_linkedin_private.control(singleton) VALUES (true);
CREATE TABLE lbmedia_linkedin_private.write_context (
  transaction_id bigint PRIMARY KEY,
  publication_id uuid NOT NULL,
  operation text NOT NULL
);
REVOKE ALL ON ALL TABLES IN SCHEMA lbmedia_linkedin_private
  FROM PUBLIC, anon, authenticated, service_role;

-- One short SQL transaction mutex. Taken BEFORE statement row locks, also on
-- news to order cascades. Never held over a network call. This serializes writes
-- to news/publications; no data/status of other supports is changed by the mutex.
CREATE FUNCTION lbmedia_linkedin_private.lock_writes() RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp SET lock_timeout = '3s'
AS $$ SELECT pg_catalog.pg_advisory_xact_lock(27007100::bigint) $$;

CREATE FUNCTION lbmedia_linkedin_private.statement_lock() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM lbmedia_linkedin_private.lock_writes();
  IF TG_OP = 'TRUNCATE' AND EXISTS (
    SELECT 1 FROM public.linkedin_publication_attempts
    WHERE state IN ('reserved', 'sending', 'uncertain')
  ) THEN RAISE EXCEPTION 'LI_ATTEMPT_BLOCKS_TRUNCATE'; END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER lbmedia_linkedin_statement_lock
  BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.publications
  FOR EACH STATEMENT EXECUTE FUNCTION lbmedia_linkedin_private.statement_lock();
CREATE TRIGGER lbmedia_linkedin_news_statement_lock
  BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON public.news
  FOR EACH STATEMENT EXECUTE FUNCTION lbmedia_linkedin_private.statement_lock();

CREATE FUNCTION lbmedia_linkedin_private.require_enabled() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM lbmedia_linkedin_private.lock_writes();
  IF NOT (SELECT enabled FROM lbmedia_linkedin_private.control WHERE singleton) THEN
    RAISE EXCEPTION 'LI_DISABLED';
  END IF;
END $$;

CREATE FUNCTION lbmedia_linkedin_private.snapshot(p public.publications) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_image text; v_alt text; v_found boolean;
BEGIN
  SELECT l.image_url, l.image_alt INTO v_image, v_alt
    FROM public.linkedin_visual_locks l
    WHERE l.scope_kind = CASE WHEN p.group_id IS NULL THEN 'publication' ELSE 'group' END
      AND l.scope_id = coalesce(p.group_id, p.id);
  v_found := FOUND;
  IF NOT v_found THEN
    SELECT coalesce(p.image_url, n.image_url) INTO v_image
      FROM (SELECT 1) dummy LEFT JOIN public.news n ON n.id = p.news_id;
    v_alt := p.image_alt;
  END IF;
  RETURN jsonb_build_object(
    'id', p.id, 'news_id', p.news_id, 'group_id', p.group_id, 'channel', p.channel,
    'title', p.title, 'brief', p.brief, 'content', p.content, 'slug', p.slug,
    'seo_title', p.seo_title, 'meta_description', p.meta_description,
    'focus_keyword', p.focus_keyword, 'secondary_keywords', p.secondary_keywords,
    'image_url', v_image, 'image_alt', coalesce(p.image_alt, v_alt),
    'stored_image_url', p.image_url, 'stored_image_alt', p.image_alt,
    'subject', p.subject, 'preview_text', p.preview_text,
    'call_to_action', p.call_to_action, 'link_url', p.link_url,
    'hashtags', p.hashtags, 'follow_up_text', p.follow_up_text,
    'status', p.status, 'scheduled_at', p.scheduled_at,
    'published_at', p.published_at, 'published_url', p.published_url,
    'revision', p.linkedin_revision
  );
END $$;

CREATE FUNCTION lbmedia_linkedin_private.freeze_visual(p public.publications, s jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  INSERT INTO public.linkedin_visual_locks
    (scope_kind, scope_id, source_publication_id, image_url, image_alt)
  VALUES (CASE WHEN p.group_id IS NULL THEN 'publication' ELSE 'group' END,
    coalesce(p.group_id, p.id), p.id, s->>'image_url', s->>'image_alt')
  ON CONFLICT (scope_kind, scope_id) DO NOTHING;
END $$;

CREATE FUNCTION lbmedia_linkedin_private.import_legacy(p public.publications) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a public.linkedin_publication_attempts; s jsonb;
BEGIN
  IF p.channel <> 'linkedin' OR p.status <> 'published' THEN RETURN; END IF;
  s := lbmedia_linkedin_private.snapshot(p);
  SELECT * INTO a FROM public.linkedin_publication_attempts t
    WHERE t.publication_id = p.id AND t.state = 'succeeded'
      AND t.published_at IS NOT DISTINCT FROM p.published_at
      AND t.published_url IS NOT DISTINCT FROM p.published_url
    ORDER BY t.created_at DESC, t.id LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO public.linkedin_publication_attempts
      (publication_id, revision, request_id, source, state, snapshot, snapshot_origin,
       published_at, published_url, finished_at)
    VALUES (p.id, p.linkedin_revision, gen_random_uuid(), 'legacy', 'succeeded', s,
      'reconstructed_from_current_record', p.published_at, p.published_url, now())
    RETURNING * INTO a;
    INSERT INTO public.linkedin_publication_events
      (publication_id, attempt_id, request_id, event_type, actor_kind, snapshot)
    VALUES (p.id, a.id, gen_random_uuid(), 'legacy_imported', 'migration', s);
  END IF;
  PERFORM lbmedia_linkedin_private.freeze_visual(p, s);
END $$;

CREATE FUNCTION lbmedia_linkedin_private.guard_publication() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_op text; v_scope uuid; v_kind text; v_visual_changed boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.linkedin_publication_attempts
      WHERE publication_id = OLD.id AND state IN ('reserved','sending','uncertain'))
    THEN RAISE EXCEPTION 'LI_ATTEMPT_BLOCKS_DELETE'; END IF;
    PERFORM lbmedia_linkedin_private.import_legacy(OLD);
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.channel = 'linkedin' AND
      (NEW.status <> 'draft' OR NEW.linkedin_revision <> 0 OR NEW.published_at IS NOT NULL
       OR NEW.published_url IS NOT NULL) THEN
      RAISE EXCEPTION 'LI_INITIAL_DRAFT_REQUIRED';
    END IF;
    IF NEW.group_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.publications member
      JOIN public.linkedin_publication_attempts a ON a.publication_id=member.id
      WHERE member.group_id=NEW.group_id AND a.state IN ('reserved','sending','uncertain')
    ) THEN RAISE EXCEPTION 'LI_GROUP_ATTEMPT_IN_PROGRESS'; END IF;
    IF NEW.group_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.linkedin_visual_locks
      WHERE scope_kind = 'group' AND scope_id = NEW.group_id
        AND image_url IS DISTINCT FROM NEW.image_url)
    THEN RAISE EXCEPTION 'LI_GROUP_VISUAL_LOCKED'; END IF;
    RETURN NEW;
  END IF;

  SELECT operation INTO v_op FROM lbmedia_linkedin_private.write_context
    WHERE transaction_id = txid_current() AND publication_id = OLD.id;
  IF OLD.channel = 'linkedin' OR NEW.channel = 'linkedin' THEN
    IF NEW.channel <> OLD.channel OR NEW.id <> OLD.id OR
       NEW.news_id IS DISTINCT FROM OLD.news_id OR NEW.group_id IS DISTINCT FROM OLD.group_id THEN
      RAISE EXCEPTION 'LI_IDENTITY_IMMUTABLE';
    END IF;
    IF v_op IS NULL THEN RAISE EXCEPTION 'LI_RPC_REQUIRED'; END IF;
    IF v_op NOT IN ('finish', 'resolve') AND EXISTS (
      SELECT 1 FROM public.linkedin_publication_attempts WHERE publication_id = OLD.id
        AND state IN ('reserved','sending','uncertain'))
    THEN RAISE EXCEPTION 'LI_ATTEMPT_IN_PROGRESS'; END IF;
    IF (NEW.status = 'published' AND v_op NOT IN ('finish','resolve'))
      OR (OLD.status = 'published' AND v_op <> 'reset') THEN
      RAISE EXCEPTION 'LI_TRANSITION_REQUIRES_DEDICATED_RPC';
    END IF;
    IF NEW.status NOT IN ('draft','ready','scheduled','published','failed') OR
       (NEW.status = 'scheduled' AND NEW.scheduled_at IS NULL) THEN
      RAISE EXCEPTION 'LI_INVALID_STATUS_OR_SCHEDULE';
    END IF;
    NEW.linkedin_revision := OLD.linkedin_revision + 1;
  ELSIF NEW.linkedin_revision <> OLD.linkedin_revision THEN
    RAISE EXCEPTION 'LI_REVISION_READ_ONLY';
  END IF;

  v_scope := coalesce(OLD.group_id, OLD.id);
  v_kind := CASE WHEN OLD.group_id IS NULL THEN 'publication' ELSE 'group' END;
  v_visual_changed := NEW.image_url IS DISTINCT FROM OLD.image_url
    OR NEW.image_alt IS DISTINCT FROM OLD.image_alt;
  IF (v_visual_changed OR NEW.group_id IS DISTINCT FROM OLD.group_id) AND (
    EXISTS (SELECT 1 FROM public.linkedin_visual_locks
      WHERE (scope_kind = v_kind AND scope_id = v_scope)
         OR (scope_kind = 'group' AND scope_id = NEW.group_id))
    OR EXISTS (SELECT 1 FROM public.publications p
      JOIN public.linkedin_publication_attempts a ON a.publication_id = p.id
      WHERE (p.id = OLD.id OR (OLD.group_id IS NOT NULL AND p.group_id = OLD.group_id))
        AND a.state IN ('reserved','sending','uncertain'))
  ) THEN RAISE EXCEPTION 'LI_VISUAL_LOCKED'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER lbmedia_linkedin_publication_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.publications
  FOR EACH ROW EXECUTE FUNCTION lbmedia_linkedin_private.guard_publication();

CREATE FUNCTION public.reserve_linkedin_attempt(
  p_publication_id uuid, p_expected_revision bigint, p_request_id uuid,
  p_source text, p_expected_scheduled_at timestamptz, p_actor_user_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE p public.publications; a public.linkedin_publication_attempts; s jsonb;
BEGIN
  PERFORM lbmedia_linkedin_private.require_enabled();
  IF p_publication_id IS NULL OR p_request_id IS NULL OR p_expected_revision IS NULL OR p_source IS NULL
    OR p_source NOT IN ('manual','scheduler') OR
    (p_source = 'manual' AND p_actor_user_id IS NULL) OR
    (p_source = 'scheduler' AND p_actor_user_id IS NOT NULL) THEN
    RAISE EXCEPTION 'LI_INVALID_REQUEST';
  END IF;
  SELECT * INTO a FROM public.linkedin_publication_attempts WHERE request_id = p_request_id;
  IF FOUND THEN
    IF a.publication_id <> p_publication_id OR a.revision <> p_expected_revision
      OR a.source <> p_source OR a.actor_user_id IS DISTINCT FROM p_actor_user_id
      OR a.expected_scheduled_at IS DISTINCT FROM p_expected_scheduled_at THEN
      RAISE EXCEPTION 'LI_IDEMPOTENCY_CONFLICT'; END IF;
    RETURN jsonb_build_object('attempt', to_jsonb(a), 'created', false);
  END IF;
  SELECT * INTO p FROM public.publications WHERE id = p_publication_id FOR UPDATE;
  IF NOT FOUND OR p.channel <> 'linkedin' THEN RAISE EXCEPTION 'LI_NOT_FOUND'; END IF;
  IF p.linkedin_revision <> p_expected_revision THEN RAISE EXCEPTION 'LI_STALE_REVISION'; END IF;
  IF p.status NOT IN ('ready','scheduled') OR length(btrim(p.content)) = 0 THEN
    RAISE EXCEPTION 'LI_NOT_READY'; END IF;
  IF p_source = 'scheduler' AND (p.status <> 'scheduled' OR p.scheduled_at IS NULL
    OR p.scheduled_at IS DISTINCT FROM p_expected_scheduled_at OR p.scheduled_at > now()) THEN
    RAISE EXCEPTION 'LI_STALE_SCHEDULE'; END IF;
  IF EXISTS (SELECT 1 FROM public.linkedin_publication_attempts
    WHERE publication_id = p.id AND state IN ('reserved','sending','uncertain')) THEN
    RAISE EXCEPTION 'LI_ATTEMPT_IN_PROGRESS'; END IF;
  s := lbmedia_linkedin_private.snapshot(p);
  INSERT INTO public.linkedin_publication_attempts
    (publication_id, revision, request_id, source, actor_user_id, state,
     expected_scheduled_at, snapshot, snapshot_origin)
  VALUES (p.id, p.linkedin_revision, p_request_id, p_source, p_actor_user_id,
    'reserved', p_expected_scheduled_at, s, 'captured_before_send') RETURNING * INTO a;
  INSERT INTO public.linkedin_publication_events
    (publication_id, attempt_id, request_id, event_type, actor_kind, actor_user_id,
     revision_before, revision_after, snapshot)
  VALUES (p.id, a.id, p_request_id, 'send_reserved',
    CASE WHEN p_source = 'manual' THEN 'user' ELSE 'scheduler' END,
    p_actor_user_id, p.linkedin_revision, p.linkedin_revision, s);
  RETURN jsonb_build_object('attempt', to_jsonb(a), 'created', true);
END $$;

CREATE FUNCTION public.start_linkedin_send(p_attempt_id uuid, p_expected_revision bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a public.linkedin_publication_attempts; p public.publications;
BEGIN
  PERFORM lbmedia_linkedin_private.require_enabled();
  SELECT * INTO a FROM public.linkedin_publication_attempts WHERE id = p_attempt_id FOR UPDATE;
  IF NOT FOUND OR p_expected_revision IS NULL OR a.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'LI_STALE_ATTEMPT'; END IF;
  IF a.state <> 'reserved' THEN
    RETURN jsonb_build_object('may_send', false, 'attempt', to_jsonb(a)); END IF;
  SELECT * INTO p FROM public.publications WHERE id = a.publication_id FOR UPDATE;
  IF NOT FOUND OR p.channel <> 'linkedin' OR p.linkedin_revision <> a.revision
    OR p.status NOT IN ('ready','scheduled') THEN RAISE EXCEPTION 'LI_STALE_REVISION'; END IF;
  UPDATE public.linkedin_publication_attempts SET state = 'sending',
    sending_started_at = now(), updated_at = now() WHERE id = a.id RETURNING * INTO a;
  INSERT INTO public.linkedin_publication_events
    (publication_id, attempt_id, request_id, event_type, actor_kind, actor_user_id, snapshot)
  VALUES (a.publication_id, a.id, gen_random_uuid(), 'send_started',
    CASE WHEN a.source = 'manual' THEN 'user' ELSE 'scheduler' END, a.actor_user_id, a.snapshot);
  -- Only the caller receiving may_send=true may execute the external POST once.
  RETURN jsonb_build_object('may_send', true, 'attempt', to_jsonb(a));
END $$;

CREATE FUNCTION public.finish_linkedin_attempt(
  p_attempt_id uuid, p_expected_revision bigint, p_outcome text,
  p_external_post_id text DEFAULT NULL, p_error_code text DEFAULT NULL,
  p_http_status integer DEFAULT NULL, p_preparation_reason text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a public.linkedin_publication_attempts; p public.publications;
  v_message text; v_url text; v_status text;
BEGIN
  -- Pausing prevents NEW sends, but must allow in-flight attempts to finish.
  PERFORM lbmedia_linkedin_private.lock_writes();
  IF p_outcome IS NULL OR p_outcome NOT IN ('succeeded','rejected','uncertain') THEN
    RAISE EXCEPTION 'LI_INVALID_OUTCOME'; END IF;
  IF (p_outcome = 'succeeded' AND p_error_code IS NOT NULL)
    OR (p_outcome <> 'succeeded' AND p_external_post_id IS NOT NULL) THEN
    RAISE EXCEPTION 'LI_INVALID_OUTCOME_METADATA'; END IF;
  IF p_http_status IS NOT NULL AND p_http_status NOT BETWEEN 200 AND 599 THEN
    RAISE EXCEPTION 'LI_INVALID_HTTP_STATUS'; END IF;
  IF (p_outcome='succeeded' AND p_http_status>=300)
    OR (p_error_code='preparation_failed' AND p_http_status IS NOT NULL)
    OR (p_error_code='linkedin_refused' AND p_http_status IS NOT NULL
      AND p_http_status NOT IN (400,401,403,404,405,413,415,422)) THEN
    RAISE EXCEPTION 'LI_INVALID_ERROR_CLASSIFICATION'; END IF;
  IF p_preparation_reason IS NOT NULL AND (p_error_code IS DISTINCT FROM 'preparation_failed'
    OR p_preparation_reason NOT IN ('connection_unavailable','connection_expired','media_failed')) THEN
    RAISE EXCEPTION 'LI_INVALID_PREPARATION_REASON'; END IF;
  IF p_external_post_id IS NOT NULL AND (length(p_external_post_id) > 160
    OR p_external_post_id !~ '^urn:li:[A-Za-z0-9:_-]+$') THEN
    RAISE EXCEPTION 'LI_INVALID_EXTERNAL_ID'; END IF;
  IF p_outcome <> 'succeeded' AND (p_error_code IS NULL OR p_error_code NOT IN
    ('preparation_failed','linkedin_refused','network_uncertain','response_uncertain')) THEN
    RAISE EXCEPTION 'LI_INVALID_ERROR_CODE'; END IF;
  IF (p_outcome='uncertain' AND p_error_code NOT IN ('network_uncertain','response_uncertain'))
    OR (p_outcome='rejected' AND p_error_code NOT IN ('preparation_failed','linkedin_refused')) THEN
    RAISE EXCEPTION 'LI_INVALID_ERROR_CLASSIFICATION'; END IF;
  SELECT * INTO a FROM public.linkedin_publication_attempts WHERE id = p_attempt_id FOR UPDATE;
  IF NOT FOUND OR p_expected_revision IS NULL OR a.revision <> p_expected_revision THEN
    RAISE EXCEPTION 'LI_STALE_ATTEMPT'; END IF;
  IF a.state IN ('succeeded','rejected','cancelled') THEN
    IF a.state <> p_outcome OR a.external_post_id IS DISTINCT FROM p_external_post_id
      OR a.error_code IS DISTINCT FROM p_error_code THEN
      RAISE EXCEPTION 'LI_FINALIZATION_CONFLICT'; END IF;
    RETURN jsonb_build_object('attempt', to_jsonb(a), 'changed', false);
  END IF;
  IF a.state = 'uncertain' THEN
    IF p_outcome <> 'uncertain' THEN RAISE EXCEPTION 'LI_MANUAL_RESOLUTION_REQUIRED'; END IF;
    RETURN jsonb_build_object('attempt', to_jsonb(a), 'changed', false);
  END IF;
  IF a.state = 'reserved' AND NOT
    (p_outcome = 'rejected' AND p_error_code = 'preparation_failed') THEN
    RAISE EXCEPTION 'LI_SEND_NOT_STARTED'; END IF;
  IF a.state='sending' AND p_error_code='preparation_failed' THEN
    RAISE EXCEPTION 'LI_SEND_ALREADY_STARTED'; END IF;
  SELECT * INTO p FROM public.publications WHERE id = a.publication_id FOR UPDATE;
  IF NOT FOUND OR p.channel <> 'linkedin' OR p.linkedin_revision <> a.revision THEN
    RAISE EXCEPTION 'LI_STALE_REVISION'; END IF;
  v_message := CASE p_error_code
    WHEN 'preparation_failed' THEN 'Préparation interrompue avant la création du post LinkedIn.'
    WHEN 'linkedin_refused' THEN 'LinkedIn a explicitement refusé la création du post.'
    WHEN 'network_uncertain' THEN 'Résultat inconnu après le début de l’envoi. Vérification manuelle obligatoire.'
    WHEN 'response_uncertain' THEN 'La réponse ne permet pas de confirmer le résultat. Vérification manuelle obligatoire.'
    ELSE NULL END;
  IF p_error_code='preparation_failed' THEN
    v_message := CASE p_preparation_reason
      WHEN 'connection_unavailable' THEN 'Connexion ou Page LinkedIn indisponible. Vérifie la connexion et l’organisation sélectionnée. Aucun post créé.'
      WHEN 'connection_expired' THEN 'La connexion LinkedIn a expiré. Reconnecte LinkedIn avant de valider une nouvelle tentative. Aucun post créé.'
      WHEN 'media_failed' THEN 'Le visuel n’a pas pu être préparé. Vérifie son accès et la connexion LinkedIn. Aucun post créé.'
      ELSE v_message END;
  ELSIF p_error_code='linkedin_refused' THEN
    v_message := CASE p_http_status
      WHEN 401 THEN 'LinkedIn a refusé l’authentification (HTTP 401). Reconnecte LinkedIn.'
      WHEN 403 THEN 'LinkedIn a refusé les droits de publication (HTTP 403). Vérifie les autorisations de la Page.'
      WHEN 400 THEN 'LinkedIn a refusé les données (HTTP 400). Vérifie le contenu et le format du post.'
      WHEN 422 THEN 'LinkedIn a refusé le contenu (HTTP 422). Vérifie le texte et les médias.'
      WHEN 413 THEN 'LinkedIn a refusé la taille de la requête (HTTP 413). Réduis le contenu ou le média.'
      ELSE CASE WHEN p_http_status IS NOT NULL THEN
        format('LinkedIn a refusé la publication (HTTP %s). Vérifie la Page et le format du contenu.',p_http_status)
        ELSE v_message END END;
  ELSIF p_outcome='uncertain' AND p_http_status IS NOT NULL THEN
    v_message := format('Réponse LinkedIn HTTP %s sans confirmation fiable. Vérification manuelle obligatoire ; aucune relance automatique.',p_http_status);
  END IF;
  v_url := CASE WHEN p_external_post_id IS NOT NULL
    THEN 'https://www.linkedin.com/feed/update/' || p_external_post_id || '/' END;
  UPDATE public.linkedin_publication_attempts SET state = p_outcome,
    external_post_id = p_external_post_id, published_url = v_url,
    published_at = CASE WHEN p_outcome = 'succeeded' THEN now() END,
    finished_at = CASE WHEN p_outcome <> 'uncertain' THEN now() END,
    error_code = p_error_code, error_message = v_message, updated_at = now()
    WHERE id = a.id RETURNING * INTO a;
  v_status := CASE WHEN p_outcome = 'succeeded' THEN 'published' ELSE 'failed' END;
  INSERT INTO lbmedia_linkedin_private.write_context VALUES (txid_current(), p.id, 'finish');
  UPDATE public.publications SET status = v_status, scheduled_at = NULL,
    published_at = a.published_at, published_url = a.published_url, updated_at = now()
    WHERE id = p.id RETURNING * INTO p;
  DELETE FROM lbmedia_linkedin_private.write_context WHERE transaction_id = txid_current();
  IF p_outcome IN ('succeeded','uncertain') THEN
    PERFORM lbmedia_linkedin_private.freeze_visual(p, a.snapshot); END IF;
  INSERT INTO public.linkedin_publication_events
    (publication_id, attempt_id, request_id, event_type, actor_kind, actor_user_id,
     revision_before, revision_after, reason_code, reason_message, snapshot)
  VALUES (p.id, a.id, gen_random_uuid(),
    CASE p_outcome WHEN 'succeeded' THEN 'send_succeeded'
      WHEN 'rejected' THEN 'send_rejected' ELSE 'send_uncertain' END,
    CASE WHEN a.source = 'manual' THEN 'user' ELSE 'scheduler' END,
    a.actor_user_id, a.revision, p.linkedin_revision, p_error_code, v_message, a.snapshot);
  RETURN jsonb_build_object('attempt', to_jsonb(a), 'publication', to_jsonb(p), 'changed', true);
END $$;

CREATE FUNCTION public.reset_linkedin_after_declared_deletion(
  p_publication_id uuid, p_expected_revision bigint, p_request_id uuid,
  p_actor_user_id uuid, p_confirmed boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE p public.publications; e public.linkedin_publication_events; s jsonb; v_before bigint; v_attempt uuid;
BEGIN
  PERFORM lbmedia_linkedin_private.require_enabled();
  IF p_publication_id IS NULL OR p_actor_user_id IS NULL OR p_request_id IS NULL OR p_expected_revision IS NULL
    OR p_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'LI_CONFIRMATION_REQUIRED'; END IF;
  SELECT * INTO e FROM public.linkedin_publication_events WHERE request_id = p_request_id;
  IF FOUND THEN
    IF e.event_type <> 'deletion_declared_and_reset' OR e.publication_id <> p_publication_id
      OR e.actor_user_id <> p_actor_user_id OR e.revision_before <> p_expected_revision THEN
      RAISE EXCEPTION 'LI_IDEMPOTENCY_CONFLICT'; END IF;
    RETURN jsonb_build_object('event', to_jsonb(e), 'changed', false);
  END IF;
  SELECT * INTO p FROM public.publications WHERE id = p_publication_id FOR UPDATE;
  IF NOT FOUND OR p.channel <> 'linkedin' THEN RAISE EXCEPTION 'LI_NOT_FOUND'; END IF;
  IF p.linkedin_revision <> p_expected_revision THEN RAISE EXCEPTION 'LI_STALE_REVISION'; END IF;
  IF p.status <> 'published' THEN RAISE EXCEPTION 'LI_NOT_PUBLISHED'; END IF;
  IF EXISTS (SELECT 1 FROM public.linkedin_publication_attempts WHERE publication_id = p.id
    AND state IN ('reserved','sending','uncertain')) THEN RAISE EXCEPTION 'LI_ATTEMPT_IN_PROGRESS'; END IF;
  PERFORM lbmedia_linkedin_private.import_legacy(p);
  SELECT id INTO v_attempt FROM public.linkedin_publication_attempts
    WHERE publication_id=p.id AND state='succeeded'
      AND published_at IS NOT DISTINCT FROM p.published_at
      AND published_url IS NOT DISTINCT FROM p.published_url
    ORDER BY updated_at DESC,id LIMIT 1;
  s := lbmedia_linkedin_private.snapshot(p); v_before := p.linkedin_revision;
  INSERT INTO lbmedia_linkedin_private.write_context VALUES (txid_current(), p.id, 'reset');
  UPDATE public.publications SET status = 'draft', scheduled_at = NULL,
    published_at = NULL, published_url = NULL, updated_at = now()
    WHERE id = p.id RETURNING * INTO p;
  DELETE FROM lbmedia_linkedin_private.write_context WHERE transaction_id = txid_current();
  INSERT INTO public.linkedin_publication_events
    (publication_id, attempt_id, request_id, event_type, actor_kind, actor_user_id,
     revision_before, revision_after, deletion_declared, snapshot)
  VALUES (p.id, v_attempt, p_request_id, 'deletion_declared_and_reset', 'user', p_actor_user_id,
    v_before, p.linkedin_revision, true, s) RETURNING * INTO e;
  RETURN jsonb_build_object('event', to_jsonb(e), 'publication', to_jsonb(p), 'changed', true);
END $$;

CREATE FUNCTION public.edit_linkedin_publication(
  p_publication_id uuid, p_expected_revision bigint, p_patch jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE p public.publications; n public.publications;
BEGIN
  PERFORM lbmedia_linkedin_private.require_enabled();
  IF p_publication_id IS NULL OR p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' OR EXISTS (
    SELECT 1 FROM jsonb_object_keys(p_patch) k WHERE k NOT IN
      ('title','brief','content','status','scheduled_at','slug','seo_title','meta_description',
       'focus_keyword','secondary_keywords','image_url','image_alt','subject','preview_text',
       'call_to_action','link_url','hashtags','follow_up_text')) THEN
    RAISE EXCEPTION 'LI_INVALID_PATCH'; END IF;
  SELECT * INTO p FROM public.publications WHERE id = p_publication_id FOR UPDATE;
  IF NOT FOUND OR p.channel <> 'linkedin' THEN RAISE EXCEPTION 'LI_NOT_FOUND'; END IF;
  IF p_expected_revision IS NULL OR p.linkedin_revision <> p_expected_revision THEN
    RAISE EXCEPTION 'LI_STALE_REVISION'; END IF;
  IF p.status = 'published' THEN RAISE EXCEPTION 'LI_RESET_REQUIRED'; END IF;
  IF p.group_id IS NOT NULL AND (p_patch ? 'image_url' OR p_patch ? 'image_alt') THEN
    RAISE EXCEPTION 'LI_SHARED_VISUAL_RPC_REQUIRED'; END IF;
  n := jsonb_populate_record(p, p_patch);
  IF n.status NOT IN ('draft','ready','scheduled','failed') THEN RAISE EXCEPTION 'LI_INVALID_STATUS'; END IF;
  IF n.status <> 'scheduled' THEN n.scheduled_at := NULL; END IF;
  INSERT INTO lbmedia_linkedin_private.write_context VALUES (txid_current(), p.id, 'edit');
  UPDATE public.publications SET title=n.title, brief=n.brief, content=n.content,
    status=n.status, scheduled_at=n.scheduled_at, slug=n.slug, seo_title=n.seo_title,
    meta_description=n.meta_description, focus_keyword=n.focus_keyword,
    secondary_keywords=n.secondary_keywords, image_url=n.image_url, image_alt=n.image_alt,
    subject=n.subject, preview_text=n.preview_text, call_to_action=n.call_to_action,
    link_url=n.link_url, hashtags=n.hashtags, follow_up_text=n.follow_up_text, updated_at=now()
    WHERE id=p.id RETURNING * INTO p;
  DELETE FROM lbmedia_linkedin_private.write_context WHERE transaction_id=txid_current();
  RETURN to_jsonb(p);
END $$;

CREATE FUNCTION public.resolve_linkedin_attempt(
  p_attempt_id uuid, p_expected_revision bigint, p_request_id uuid,
  p_actor_user_id uuid, p_resolution text, p_confirmed boolean,
  p_external_post_id text DEFAULT NULL, p_workers_stopped boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE a public.linkedin_publication_attempts; p public.publications;
  e public.linkedin_publication_events; v_message text; v_before bigint;
BEGIN
  PERFORM lbmedia_linkedin_private.lock_writes();
  IF p_attempt_id IS NULL OR p_expected_revision IS NULL OR p_request_id IS NULL
    OR p_actor_user_id IS NULL OR p_confirmed IS DISTINCT FROM true
    OR p_resolution IS NULL OR p_resolution NOT IN ('published','not_published') THEN
    RAISE EXCEPTION 'LI_MANUAL_CONFIRMATION_REQUIRED'; END IF;
  IF p_external_post_id IS NOT NULL AND (p_resolution <> 'published'
    OR length(p_external_post_id)>160 OR p_external_post_id !~ '^urn:li:[A-Za-z0-9:_-]+$') THEN
    RAISE EXCEPTION 'LI_INVALID_EXTERNAL_ID'; END IF;
  SELECT * INTO e FROM public.linkedin_publication_events WHERE request_id=p_request_id;
  IF FOUND THEN
    IF e.event_type <> 'uncertainty_resolved' OR e.attempt_id <> p_attempt_id
      OR e.actor_user_id <> p_actor_user_id OR e.revision_before <> p_expected_revision
      OR e.reason_code <> p_resolution
      OR (e.snapshot->>'workers_stopped_declared')::boolean IS DISTINCT FROM p_workers_stopped
      OR e.snapshot->>'resolved_external_post_id' IS DISTINCT FROM p_external_post_id THEN
      RAISE EXCEPTION 'LI_IDEMPOTENCY_CONFLICT'; END IF;
    RETURN jsonb_build_object('event',to_jsonb(e),'changed',false);
  END IF;
  SELECT * INTO a FROM public.linkedin_publication_attempts WHERE id=p_attempt_id FOR UPDATE;
  IF NOT FOUND OR a.state NOT IN ('reserved','sending','uncertain') THEN
    RAISE EXCEPTION 'LI_ATTEMPT_NOT_RESOLVABLE'; END IF;
  -- The server must require explicit confirmation that the old worker has ended.
  -- Time passing alone neither proves failure nor authorizes another POST.
  IF a.state IN ('sending','uncertain') AND p_workers_stopped IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'LI_WORKER_STOP_CONFIRMATION_REQUIRED'; END IF;
  SELECT * INTO p FROM public.publications WHERE id=a.publication_id FOR UPDATE;
  IF NOT FOUND OR p.channel <> 'linkedin' OR p.linkedin_revision <> p_expected_revision THEN
    RAISE EXCEPTION 'LI_STALE_REVISION'; END IF;
  IF a.state='reserved' AND p_resolution <> 'not_published' THEN
    RAISE EXCEPTION 'LI_SEND_NOT_STARTED'; END IF;
  v_before := p.linkedin_revision;
  v_message := CASE p_resolution WHEN 'published'
    THEN 'Diffusion déclarée présente après vérification manuelle ; non vérifiée par API.'
    ELSE 'Absence de diffusion déclarée après vérification manuelle ; non vérifiée par API.' END;
  UPDATE public.linkedin_publication_attempts SET
    state=CASE p_resolution WHEN 'published' THEN 'succeeded' ELSE 'cancelled' END,
    external_post_id=p_external_post_id,
    published_url=CASE WHEN p_external_post_id IS NOT NULL
      THEN 'https://www.linkedin.com/feed/update/'||p_external_post_id||'/' END,
    -- Actual send time is unknown: preserve NULL, do not manufacture a date.
    published_at=NULL, finished_at=now(), updated_at=now(),
    error_code=CASE WHEN p_resolution='not_published' THEN 'manual_absence_declared' END,
    error_message=CASE WHEN p_resolution='not_published' THEN v_message END
    WHERE id=a.id RETURNING * INTO a;
  INSERT INTO lbmedia_linkedin_private.write_context VALUES(txid_current(),p.id,'resolve');
  UPDATE public.publications SET
    status=CASE p_resolution WHEN 'published' THEN 'published' ELSE 'failed' END,
    published_at=a.published_at, published_url=a.published_url,
    scheduled_at=NULL, updated_at=now() WHERE id=p.id RETURNING * INTO p;
  DELETE FROM lbmedia_linkedin_private.write_context WHERE transaction_id=txid_current();
  IF p_resolution='published' THEN
    PERFORM lbmedia_linkedin_private.freeze_visual(p,a.snapshot); END IF;
  INSERT INTO public.linkedin_publication_events
    (publication_id,attempt_id,request_id,event_type,actor_kind,actor_user_id,
     revision_before,revision_after,reason_code,reason_message,snapshot)
  VALUES(p.id,a.id,p_request_id,'uncertainty_resolved','user',p_actor_user_id,
    v_before,p.linkedin_revision,p_resolution,v_message,
    a.snapshot||jsonb_build_object('resolved_external_post_id',p_external_post_id,
      'workers_stopped_declared',p_workers_stopped)) RETURNING * INTO e;
  RETURN jsonb_build_object('event',to_jsonb(e),'publication',to_jsonb(p),'changed',true);
END $$;

CREATE FUNCTION public.update_linkedin_shared_visual(
  p_publication_id uuid, p_expected_revisions jsonb, p_image_url text, p_image_alt text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE p public.publications; m public.publications; v_updated jsonb := '[]'::jsonb;
BEGIN
  PERFORM lbmedia_linkedin_private.require_enabled();
  IF p_publication_id IS NULL OR p_expected_revisions IS NULL
    OR jsonb_typeof(p_expected_revisions)<>'object' OR p_image_url IS NULL
    OR p_image_url !~ '^https://' OR length(p_image_url)>2048 THEN
    RAISE EXCEPTION 'LI_INVALID_VISUAL_REQUEST'; END IF;
  SELECT * INTO p FROM public.publications WHERE id=p_publication_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LI_NOT_FOUND'; END IF;
  IF p.group_id IS NULL OR p.news_id IS NOT NULL THEN RAISE EXCEPTION 'LI_NOT_SHARED_GROUP'; END IF;
  IF EXISTS(SELECT 1 FROM public.linkedin_visual_locks
    WHERE scope_kind='group' AND scope_id=p.group_id) OR EXISTS (
    SELECT 1 FROM public.publications WHERE group_id=p.group_id
      AND (status='published' OR news_id IS NOT NULL
        OR channel NOT IN ('linkedin','facebook','google_business'))
  ) THEN RAISE EXCEPTION 'LI_GROUP_VISUAL_LOCKED'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.publications WHERE group_id=p.group_id AND channel='linkedin') THEN
    RAISE EXCEPTION 'LI_NO_LINKEDIN_MEMBER'; END IF;
  FOR m IN SELECT * FROM public.publications WHERE group_id=p.group_id ORDER BY id FOR UPDATE LOOP
    IF m.channel='linkedin' AND (NOT p_expected_revisions ? m.id::text
      OR (p_expected_revisions->>m.id::text)::bigint IS DISTINCT FROM m.linkedin_revision) THEN
      RAISE EXCEPTION 'LI_STALE_REVISION'; END IF;
    INSERT INTO lbmedia_linkedin_private.write_context VALUES(txid_current(),m.id,'visual');
    UPDATE public.publications SET image_url=p_image_url,image_alt=p_image_alt,updated_at=now()
      WHERE id=m.id RETURNING * INTO m;
    DELETE FROM lbmedia_linkedin_private.write_context WHERE transaction_id=txid_current();
    v_updated := v_updated || jsonb_build_array(to_jsonb(m));
  END LOOP;
  RETURN v_updated;
END $$;

-- Close broad default EXECUTE grants before commit, including private helpers.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA lbmedia_linkedin_private
  FROM PUBLIC, anon, authenticated, service_role;
DO $$ DECLARE f record; BEGIN
  FOR f IN SELECT p.oid::regprocedure AS signature FROM pg_proc p
    JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
    AND p.proname IN ('reserve_linkedin_attempt','start_linkedin_send',
      'finish_linkedin_attempt','reset_linkedin_after_declared_deletion','edit_linkedin_publication',
      'resolve_linkedin_attempt','update_linkedin_shared_visual')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', f.signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.signature);
  END LOOP;
END $$;
COMMIT;
