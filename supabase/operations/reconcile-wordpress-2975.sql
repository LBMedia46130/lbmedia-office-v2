-- Opération ponctuelle hors migrations. Simulation par défaut.
-- Avant exécution autorisée, vérifier de nouveau par GET /wp-json/wp/v2/posts/2975
-- sur https://lbmedia.fr : id, statut publish, date_gmt, slug et lien ci-dessous.
-- Aucun appel externe. Ne pas exécuter pendant une diffusion WordPress.
begin;
set local lock_timeout = '3s';
do $reconcile$
declare
  p public.publications%rowtype;
  n public.news%rowtype;
  wp_date constant timestamptz := '2026-12-14 08:00:05+00';
  wp_link constant text := 'https://lbmedia.fr/maintenance-site-internet/';
begin
  select * into strict p from public.publications
    where channel='website' and wordpress_post_id=2975 for update;
  select * into strict n from public.news where id=p.news_id for update;

  if p.slug is distinct from 'maintenance-site-internet' or
     exists (select 1 from public.publications where news_id=n.id and channel='website' and id<>p.id)
  then raise exception 'Association WordPress ambiguë'; end if;

  if p.status='published' and n.status='published' and p.published_at=wp_date
     and p.published_url=wp_link and p.scheduled_at is null then return; end if;

  if p.status is distinct from 'scheduled' or n.status is distinct from 'scheduled'
     or p.published_at is not null or p.published_url is distinct from 'https://lbmedia.fr/?p=2975'
     or p.scheduled_at is distinct from timestamptz '2026-12-14 08:00:00+00'
     or p.updated_at is distinct from timestamptz '2026-12-12 21:58:03.353+00'
     or n.updated_at is distinct from timestamptz '2026-12-12 21:58:03.353+00'
  then raise exception 'État Office modifié, arrêter et réexaminer'; end if;

  update public.publications
    set status='published', published_at=wp_date, published_url=wp_link, scheduled_at=null, updated_at=now()
    where id=p.id and channel='website' and news_id=n.id;
  if not found then raise exception 'Publication non rapprochée'; end if;
  update public.news set status='published', updated_at=now() where id=n.id;
  if not found then raise exception 'Actualité non rapprochée'; end if;
end;
$reconcile$;

select p.channel, p.status, p.scheduled_at, p.published_at, p.published_url, n.status as news_status
from public.publications p join public.news n on n.id=p.news_id
where p.channel='website' and p.wordpress_post_id=2975;
rollback;
