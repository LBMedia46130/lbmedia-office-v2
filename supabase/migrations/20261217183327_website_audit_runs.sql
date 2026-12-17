-- Mission 15B. Ajout uniquement, aucune reprise de contenu.
begin;

-- Conserver la FK historique (suppression en cascade) et l'origine Dot nullable.
create unique index website_audits_id_company_key on public.website_audits(id, company_id);
alter table public.audit_prospections add constraint audit_prospection_company_check
  foreign key (website_audit_id, company_id) references public.website_audits(id, company_id)
  deferrable initially deferred;

create table public.website_audit_runs (
  id uuid primary key,
  company_id uuid references public.companies(id) on delete set null,
  website_url text not null check(length(website_url) between 1 and 2048),
  status text not null default 'running' check(status in ('running','completed','failed','interrupted')),
  stage text not null default 'analysis' check(stage in ('analysis','saving','saved')),
  started_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  audit_id uuid unique references public.website_audits(id) on delete set null,
  error_message text,
  check ((status='running') = (finished_at is null)),
  check ((status='completed') = (stage='saved'))
);
create unique index website_audit_runs_active on public.website_audit_runs(company_id) where status='running';
create index website_audit_runs_recent on public.website_audit_runs(company_id, started_at desc);
alter table public.website_audit_runs enable row level security;
revoke all on public.website_audit_runs from public, anon, authenticated;
grant select,insert,update on public.website_audit_runs to service_role;

-- Une transaction courte par opération. Aucun verrou SQL pendant l'analyse.
create function public.website_audit_run(p_company uuid, p_action text, p_id uuid default null,
  p_url text default null, p_result jsonb default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  r public.website_audit_runs%rowtype;
  a public.website_audits%rowtype;
  result_id uuid;
begin
  if p_company is null or p_action is null or p_action not in ('reserve','read','saving','finish','fail') then
    raise exception 'INVALID_ACTION';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('office-audit:'||p_company::text,0));
  perform 1 from public.companies where id=p_company for key share;
  if not found then raise exception 'UNKNOWN_COMPANY'; end if;

  -- 90 s sans activité du serveur dépassent la limite de la fonction (60 s).
  -- Les lectures ne renouvellent jamais le bail. Un résultat validé est déjà terminal.
  update public.website_audit_runs set status='interrupted', finished_at=clock_timestamp(),
    updated_at=clock_timestamp(), error_message='Analyse interrompue. Aucun audit enregistré.'
    where company_id=p_company and status='running' and audit_id is null
      and updated_at < clock_timestamp()-interval '90 seconds';

  if p_action='reserve' then
    if p_id is null or p_url is null then raise exception 'INVALID_RUN'; end if;
    select * into r from public.website_audit_runs where id=p_id;
    if found then
      if r.company_id is distinct from p_company or r.website_url<>p_url then raise exception 'INVALID_RUN'; end if;
    else
      select * into r from public.website_audit_runs where company_id=p_company and status='running';
      if not found then
        insert into public.website_audit_runs(id,company_id,website_url)
          values(p_id,p_company,p_url) returning * into r;
        return jsonb_build_object('acquired',true,'run',to_jsonb(r));
      end if;
    end if;
  else
    select * into r from public.website_audit_runs
      where company_id=p_company and (p_id is null or id=p_id)
      order by started_at desc limit 1 for update;
    if p_action <> 'read' then
      if p_id is null or r.id is null then raise exception 'UNKNOWN_RUN'; end if;
      if r.status='running' then
        if p_action='fail' then
          update public.website_audit_runs set status='failed',finished_at=clock_timestamp(),
            updated_at=clock_timestamp(),error_message=case when stage='saving'
              then 'Échec de l’enregistrement.' else 'Analyse impossible. Vérifiez le site avant de réessayer.' end
            where id=p_id returning * into r;
        elsif p_action='saving' then
          update public.website_audit_runs set stage='saving',updated_at=clock_timestamp()
            where id=p_id returning * into r;
        elsif p_action='finish' then
          if r.stage<>'saving' or p_result is null then raise exception 'INVALID_STAGE'; end if;
          a := jsonb_populate_record(null::public.website_audits,p_result);
          if a.company_id is distinct from p_company then raise exception 'INVALID_COMPANY'; end if;
          insert into public.website_audits (
            company_id,
            website_url,
            scoring_version,
            pages_analyzed,
            analyzed_urls,
            global_score,
            positioning_score,
            conversion_score,
            seo_score,
            local_seo_score,
            geo_score,
            summary, strengths,
            weaknesses,
            limitations,
            priorities,
            technical_platform,
            technical_platform_label,
            technical_confidence,
            technical_evidence,
            optimization_feasibility,
            redesign_feasibility,
            new_website_feasibility,
            migration_likely,
            technical_note
          ) values (
            a.company_id,
            a.website_url,
            a.scoring_version,
            a.pages_analyzed,
            a.analyzed_urls,
            a.global_score,
            a.positioning_score,
            a.conversion_score,
            a.seo_score,
            a.local_seo_score,
            a.geo_score,
            a.summary, a.strengths,
            a.weaknesses,
            a.limitations,
            a.priorities,
            a.technical_platform,
            a.technical_platform_label,
            a.technical_confidence,
            a.technical_evidence,
            a.optimization_feasibility,
            a.redesign_feasibility,
            a.new_website_feasibility,
            a.migration_likely,
            a.technical_note
          ) returning id into result_id;
          update public.website_audit_runs set status='completed',stage='saved',audit_id=result_id,
            finished_at=clock_timestamp(),updated_at=clock_timestamp()
            where id=p_id returning * into r;
        end if;
      end if;
    end if;
  end if;
  return jsonb_build_object('acquired',false,'run',case when r.id is not null then to_jsonb(r) end);
end $$;
revoke all on function public.website_audit_run(uuid,text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.website_audit_run(uuid,text,uuid,text,jsonb) to service_role;
commit;
