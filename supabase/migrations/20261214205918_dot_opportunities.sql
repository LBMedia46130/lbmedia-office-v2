-- Mission 11A. Aucune modification des politiques ni des lignes existantes.
begin;
set local lock_timeout = '3s';
alter table public.opportunities
  add column dot_key text,
  add column dot_version text,
  add column dot_payload jsonb,
  add column dot_imported_at timestamptz;
create unique index opportunities_dot_key on public.opportunities(dot_key) where dot_key is not null;

-- Un seul résultat, indépendant de la limite de pagination PostgREST.
create function public.dot_snapshot() returns jsonb
language sql stable security invoker set search_path = '' as $$
  with contacts as (
    select company_id, jsonb_agg(jsonb_build_object('email',email,'phone',phone,'mobile',mobile) order by id) as contacts
    from public.company_contacts group by company_id
  ), identities as (
    select c.id,c.name,c.legal_name,c.city,c.email,c.phone,c.siren,c.siret,c.website,t.contacts
    from public.companies c left join contacts t on t.company_id=c.id
  ), snapshot as (
    select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]'::jsonb) as companies from identities i
  )
  select jsonb_build_object('companies',companies,'revision',md5(companies::text),
    'imported',coalesce((select jsonb_agg(dot_key) from public.opportunities where dot_key is not null),'[]'::jsonb))
  from snapshot
$$;

create function public.dot_import(p_revision text,p_batch jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  entry jsonb;
  d jsonb;
  cid public.companies.id%type;
  result jsonb := '[]';
  created_ids jsonb := '{}';
  outcome text;
  stale boolean;
begin
  if jsonb_typeof(p_batch) <> 'array' or jsonb_array_length(p_batch)>100 then
    raise exception 'Lot invalide';
  end if;
  -- Sérialiser la courte phase d’écriture, sans verrou pendant le choix utilisateur.
  lock table public.companies, public.company_contacts in share row exclusive mode;
  stale := (public.dot_snapshot()->>'revision') is distinct from p_revision;
  for entry in select value from jsonb_array_elements(p_batch) loop
    cid := null;
    begin
      d := entry->'item';
      if (entry->>'key') is null or (entry->>'key') !~ '^[a-f0-9]{64}$' then
        raise exception 'Empreinte invalide';
      end if;
      if exists(select from public.opportunities where dot_key=entry->>'key') then
        outcome := 'duplicate';
      elsif stale then
        outcome := 'stale';
      else
        if entry ? 'parent' then
          cid := (created_ids->>(entry->>'parent'))::uuid;
          if cid is null then raise exception 'Fiche parente indisponible'; end if;
          outcome := 'attached';
        elsif entry->>'target' is null then
          insert into public.companies
            (name,city,postal_code,sector,siren,siret,email,phone,website,facebook_url,linkedin_url,
             is_active,relationship_status,pipeline_stage)
          values (btrim(d->>'entreprise'),d->>'ville',d->>'code_postal',d->>'activite',d->>'siren',
            d->>'siret',d->>'email',d->>'telephone',d->>'site_internet',d#>>'{reseaux_sociaux,facebook}',
            d#>>'{reseaux_sociaux,linkedin}',true,'prospect','new') returning id into cid;
          if d#>>'{responsable,prenom}' is not null and d#>>'{responsable,nom}' is not null then
            insert into public.company_contacts(company_id,first_name,last_name,job_title,is_primary)
            values(cid,d#>>'{responsable,prenom}',d#>>'{responsable,nom}',d#>>'{responsable,fonction}',true);
          end if;
          outcome := 'created';
        else
          select id into strict cid from public.companies where id::text=entry->>'target';
          outcome := 'attached';
        end if;
        insert into public.opportunities(company_id,title,description,status,probability,source,updated_at,
          dot_key,dot_version,dot_payload,dot_imported_at)
        values(cid,'Dot · ' || (select string_agg(initcap(value),' + ') from jsonb_array_elements_text(d->'activites'))
          || coalesce(' · ' || (d->>'date_detection'),''),d->>'motif','new',0,'Dot',now(),
          entry->>'key','1.1',d,now());
      end if;
    exception when others then
      -- Le sous-bloc annule aussi la création de fiche et du contact.
      cid := null;
      outcome := case when sqlstate='23505' and exists(
        select from public.opportunities where dot_key=entry->>'key') then 'duplicate'
        when sqlstate='23505' then 'conflict' else 'error' end;
    end;
    if outcome='created' then
      created_ids := created_ids || jsonb_build_object(entry->>'index',cid);
    end if;
    result := result || jsonb_build_array(jsonb_build_object('index',entry->'index','status',outcome,'id',cid));
  end loop;
  return result;
end
$$;
revoke all on function public.dot_snapshot(), public.dot_import(text,jsonb) from public, anon, authenticated;
grant execute on function public.dot_snapshot(), public.dot_import(text,jsonb) to service_role;
commit;
