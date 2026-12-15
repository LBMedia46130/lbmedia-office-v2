-- 11B. Préparation uniquement. Les lignes historiques conservent leur audit.
begin;
set local lock_timeout = '3s';
alter table public.opportunities add constraint opportunities_dot_company unique(id,company_id);
alter table public.audit_prospections
  alter column website_audit_id drop not null,
  add column dot_opportunity_id uuid unique,
  add column dot_work jsonb,
  add column dot_pending jsonb,
  add column dot_attempts jsonb,
  add constraint prospection_origin check (num_nonnulls(website_audit_id,dot_opportunity_id)=1),
  add constraint prospection_dot_company foreign key(dot_opportunity_id,company_id)
    references public.opportunities(id,company_id) deferrable initially deferred;

-- Registre indépendant pour conserver les oppositions après réimport ou changement de suivi.
create table public.prospection_stops (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null, prospection_id uuid, contact_id uuid,
 shared_notes jsonb not null default '[]',
 siren text, company_name text not null, city text,
 person text, addresses text[] not null default '{}', subject text,
 reason text not null check (reason in ('unknown','silent','refused','later','unavailable','unconfirmed','provider','other','company','address','person')),
 created_at timestamptz not null default now(), qualified_at timestamptz
);
alter table public.prospection_stops enable row level security;
revoke all on public.prospection_stops from public,anon,authenticated;
grant select,insert,update on public.prospection_stops to service_role;
create index prospection_stops_company on public.prospection_stops(company_id);
create index prospection_stops_record on public.prospection_stops(prospection_id);
create function public.sales_addresses(v text) returns text[] language sql immutable security invoker set search_path='' as $$
 select array(select distinct a from regexp_split_to_table(lower(coalesce(v,'')),'[[:space:],;]+') a where a<>'' order by a)
$$;
-- Historique indéterminé protégé dès la migration, y compris les listes de destinataires.
insert into public.prospection_stops(company_id,prospection_id,siren,company_name,city,addresses,subject,reason,created_at)
 select c.id,p.id,coalesce(nullif(c.siren,''),left(c.siret,9)),c.name,c.city,public.sales_addresses(p.recipient_email),p.subject,'unknown',p.updated_at
 from public.audit_prospections p join public.companies c on c.id=p.company_id where p.status='stopped';

create function public.preserve_prospection_stop() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if tg_op<>'INSERT' and old.status='stopped' and (tg_op='DELETE' or new.status<>'stopped')
   and exists(select from public.prospection_stops where prospection_id=old.id and reason in ('unknown','person','company','address'))
 then raise exception 'Arrêt à qualifier ou opposition enregistrée. Consultez le suivi commercial.'; end if;
 if tg_op='DELETE' then return old; end if;
 if new.status='stopped' and (tg_op='INSERT' or old.status<>'stopped') then
   insert into public.prospection_stops(company_id,prospection_id,siren,company_name,city,addresses,subject,reason)
     select c.id,new.id,coalesce(nullif(c.siren,''),left(c.siret,9)),c.name,c.city,public.sales_addresses(new.recipient_email),new.subject,'unknown'
     from public.companies c where c.id=new.company_id;
 end if;
 return new;
end $$;
create trigger preserve_prospection_stop before insert or update of status or delete on public.audit_prospections
 for each row execute function public.preserve_prospection_stop();

create function public.qualify_prospection_stop(p_company uuid,p_record uuid,p_reason text,p_target text,p_stop uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
 c public.companies%rowtype;
 a public.prospection_stops%rowtype;
 t public.company_contacts%rowtype;
begin
 select * into strict c from public.companies where id=p_company for update;
 if p_stop is not null then
   select * into strict a from public.prospection_stops where id=p_stop and company_id=c.id and reason='unknown' for update;
 elsif p_record is not null then
   update public.audit_prospections set status='stopped',follow_up_at=null,updated_at=clock_timestamp()
     where company_id=c.id and id=p_record and status in ('follow_up','sent','replied') and dot_pending is null;
   if not found then raise exception 'stale'; end if;
   select * into strict a from public.prospection_stops where prospection_id=p_record and reason='unknown' for update;
 else
   if p_reason not in ('person','address','company') then raise exception 'invalid'; end if;
   insert into public.prospection_stops(company_id,siren,company_name,city,reason)
     values(c.id,coalesce(nullif(c.siren,''),left(c.siret,9)),c.name,c.city,'unknown') returning * into a;
 end if;
 if p_reason='unknown' then raise exception 'invalid'; end if;
 if p_reason='person' then
   select * into strict t from public.company_contacts where company_id=c.id and id=p_target::uuid;
   a.person:=lower(btrim(t.first_name||' '||t.last_name));
   a.addresses:=public.sales_addresses(concat_ws(',',t.email,
    case when t.is_primary and nullif(btrim(t.email),'') is null then c.email end,
    (select string_agg(o.dot_payload->>'email',',') from public.opportunities o where o.company_id=c.id and
      lower(btrim(concat_ws(' ',o.dot_payload#>>'{responsable,prenom}',o.dot_payload#>>'{responsable,nom}')))=a.person)));
 elsif p_reason='address' then
   if (p_stop is not null and cardinality(a.addresses)>0 and not lower(p_target)=any(a.addresses)) or p_target is null or p_target !~ '^[^@,;[:space:]]+@[^@,;[:space:]]+[.][^@,;[:space:]]+$'
     or not (lower(p_target)=any(a.addresses||public.sales_addresses(concat_ws(',',c.email,
      (select string_agg(email,',') from public.company_contacts where company_id=c.id),
      (select string_agg(dot_payload->>'email',',') from public.opportunities where company_id=c.id)))))
     then raise exception 'invalid'; end if;
   a.addresses:=array[lower(p_target)];
 end if;
 update public.prospection_stops set reason=p_reason,contact_id=t.id,person=a.person,addresses=a.addresses,qualified_at=clock_timestamp() where id=a.id;
 return a.id;
end $$;

-- Une annotation ne modifie ni la portée ni l’état de l’opposition.
create function public.note_shared_address(p_company uuid,p_stop uuid,p_address text,p_note text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if length(btrim(coalesce(p_note,''))) not between 3 and 500 then raise exception 'invalid'; end if;
 update public.prospection_stops set shared_notes=shared_notes||jsonb_build_array(
  jsonb_build_object('at',clock_timestamp(),'address',lower(p_address),'note',btrim(p_note)))
 where company_id=p_company and id=p_stop and lower(p_address)=any(addresses) and reason in ('person','address','unknown');
 return found;
end $$;
revoke all on function public.note_shared_address(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.note_shared_address(uuid,uuid,text,text) to service_role;

-- Chaque adresse doit identifier un seul autre contact de la même entreprise.
-- Si le contact opposé a disparu ou n’a pas d’adresse connue, le nom reste protecteur.
create function public.distinct_namesake(p_company uuid,p_blocked uuid,p_name text,p_to text)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select from public.company_contacts b where b.id=p_blocked and b.company_id=p_company
   and cardinality(public.sales_addresses(b.email))>0)
 and not exists(
   select from unnest(public.sales_addresses(p_to)) a
   where not (select count(*)=1 and bool_and(t.id<>p_blocked and lower(btrim(t.first_name||' '||t.last_name))=p_name)
     from public.company_contacts t where t.company_id=p_company and a=any(public.sales_addresses(t.email))))
$$;
revoke all on function public.distinct_namesake(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.distinct_namesake(uuid,uuid,text,text) to service_role;

-- Même décision pour l'envoi initial, le renvoi et chaque relance. La liste entière est contrôlée.
create function public.prospection_allowed(p_id uuid,p_to text)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(
 select from public.audit_prospections p join public.companies c on c.id=p.company_id
 left join public.opportunities o on o.id=p.dot_opportunity_id
 where p.id=p_id and c.is_active and p.status<>'stopped'
 and cardinality(public.sales_addresses(p_to))>0
 and public.sales_addresses(p_to)=public.sales_addresses(p.recipient_email)
 and not exists (
   select from public.prospection_stops s where
    (s.reason in ('unknown','company') and
     (s.company_id=c.id or (s.siren ~ '^[0-9]{9}$' and s.siren=coalesce(nullif(c.siren,''),left(c.siret,9)))
       or (nullif(c.city,'') is not null and lower(c.name)=lower(s.company_name) and lower(c.city)=lower(s.city))))
    or (s.reason in ('unknown','address','person') and s.addresses && public.sales_addresses(p_to))
    or (s.reason='person' and (
      exists(select from public.company_contacts t where
       (t.id=s.contact_id or (not public.distinct_namesake(c.id,s.contact_id,s.person,p_to) and t.company_id=c.id and s.company_id=c.id and lower(btrim(t.first_name||' '||t.last_name))=s.person))
       and public.sales_addresses(t.email) && public.sales_addresses(p_to))
      or (s.company_id=c.id and s.person<>'' and not public.distinct_namesake(c.id,s.contact_id,s.person,p_to) and (
         lower(btrim(p.recipient_name))=s.person or
         (lower(btrim(concat_ws(' ',o.dot_payload#>>'{responsable,prenom}',o.dot_payload#>>'{responsable,nom}')))=s.person
          and public.sales_addresses(o.dot_payload->>'email') && public.sales_addresses(p_to))
      ))
    ))
 ))
$$;
revoke all on function public.sales_addresses(text),public.preserve_prospection_stop(),public.qualify_prospection_stop(uuid,uuid,text,text,uuid),public.prospection_allowed(uuid,text) from public,anon,authenticated;
grant execute on function public.sales_addresses(text),public.preserve_prospection_stop(),public.qualify_prospection_stop(uuid,uuid,text,text,uuid),public.prospection_allowed(uuid,text) to service_role;

create function public.sales_call_allowed(p_company uuid,p_person text,p_phone text)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists (select from public.companies c where c.id=p_company and c.is_active and not exists(
 select from public.prospection_stops s left join public.company_contacts t on t.id=s.contact_id
 where (s.company_id=c.id or (s.siren ~ '^[0-9]{9}$' and s.siren=coalesce(nullif(c.siren,''),left(c.siret,9)))
       or (nullif(c.city,'') is not null and lower(c.name)=lower(s.company_name) and lower(c.city)=lower(s.city)))
 and (s.reason in ('unknown','company') or (s.reason='person' and
  (((s.person=lower(btrim(p_person)) or lower(btrim(t.first_name||' '||t.last_name))=lower(btrim(p_person)))
   and not (t.id is not null and length(regexp_replace(p_phone,'[^0-9]','','g'))>=9 and
     (select count(*)=1 and bool_and(x.id<>s.contact_id and lower(btrim(x.first_name||' '||x.last_name))=lower(btrim(p_person)))
       from public.company_contacts x where x.company_id=c.id and
        right(regexp_replace(p_phone,'[^0-9]','','g'),9) in
         (right(regexp_replace(x.phone,'[^0-9]','','g'),9),right(regexp_replace(x.mobile,'[^0-9]','','g'),9)))))
   or (length(regexp_replace(p_phone,'[^0-9]','','g'))>=9 and right(regexp_replace(p_phone,'[^0-9]','','g'),9)
   in (right(regexp_replace(t.phone,'[^0-9]','','g'),9),right(regexp_replace(t.mobile,'[^0-9]','','g'),9))))))))
$$;
revoke all on function public.sales_call_allowed(uuid,text,text) from public,anon,authenticated;
grant execute on function public.sales_call_allowed(uuid,text,text) to service_role;

-- Réservation durable avant SMTP. Une tentative incertaine exige une vérification manuelle.
create function public.dot_prospection_write(p_id uuid,p_revision timestamptz,p_action text,p_data jsonb)
returns timestamptz language plpgsql security invoker set search_path = '' as $$
declare
  c uuid;
  r public.audit_prospections%rowtype;
  pending jsonb;
  stamp timestamptz := clock_timestamp();
  address text;
  seq int;
  initial boolean;
begin
  select company_id into strict c from public.opportunities where id=p_id and dot_key is not null;
  perform 1 from public.companies where id=c for update;
  select * into r from public.audit_prospections where dot_opportunity_id=p_id for update;
  if r.updated_at is distinct from p_revision or (r.id is null and p_action <> 'save') then
    raise exception 'stale';
  end if;
  pending := r.dot_pending;
  if p_action in ('accepted','failed','uncertain') then
    if pending is null or (pending->>'token') is distinct from (p_data->>'token') then raise exception 'stale'; end if;
    initial := pending->>'kind'='initial';
    if p_action='accepted' then
      insert into public.audit_prospection_messages(audit_prospection_id,message_type,sequence_number,
        recipient_email,subject,email_content,html_content,smtp_message_id,sent_at)
      values(r.id,pending->>'kind',(pending->>'sequence')::int,r.recipient_email,
        pending->>'subject',pending->>'body',pending->>'html',p_data->>'messageId',stamp);
      update public.audit_prospections set
        sent_at=coalesce(sent_at,stamp),status=case when initial then 'sent' else 'follow_up' end,
        sent_subject=coalesce(sent_subject,pending->>'subject'),
        sent_email_content=coalesce(sent_email_content,pending->>'body'),
        sent_html_content=coalesce(sent_html_content,pending->>'html'),
        smtp_message_id=coalesce(smtp_message_id,p_data->>'messageId'),
        follow_up_at=case when initial then null else ((stamp at time zone 'Europe/Paris')+interval '7 days') at time zone 'Europe/Paris' end
      where id=r.id;
    end if;
    update public.audit_prospections set updated_at=stamp,
      dot_pending=case when p_action='uncertain' then pending end,
      dot_attempts=coalesce(dot_attempts,'[]')||jsonb_build_array(
        (pending-'token'-'html'-'original')||jsonb_build_object('result',p_action,'at',stamp,'error',p_data->>'error'))
      where id=r.id;
    return stamp;
  end if;
  if pending is not null then raise exception 'pending'; end if;
  if p_action='save' then
    if r.id is not null and (r.status<>'draft' or r.sent_at is not null) then raise exception 'stale'; end if;
    insert into public.audit_prospections(company_id,dot_opportunity_id,recipient_email,subject,email_content,sales_angle,dot_work,updated_at)
      values(c,p_id,nullif(p_data->>'recipient',''),p_data->>'subject',p_data->>'body',
        'Dot · '||(p_data->>'orientation'),p_data,stamp)
      on conflict (dot_opportunity_id) do update set recipient_email=excluded.recipient_email,
        subject=excluded.subject,email_content=excluded.email_content,sales_angle=excluded.sales_angle,
        dot_work=excluded.dot_work,updated_at=stamp;
  elsif p_action='track' and r.sent_at is not null and p_data->>'status' in ('follow_up','replied','stopped') then
    update public.audit_prospections set status=p_data->>'status',
      replied_at=case when p_data->>'status'='replied' then stamp end,
      follow_up_at=case when p_data->>'status'='follow_up' then coalesce((p_data->>'followUpAt')::timestamptz,stamp+interval '7 days') end,
      updated_at=stamp where id=r.id;
  elsif p_action='claim' then
    address := lower(btrim(r.recipient_email));
    if address is null or address='' or address is distinct from lower(p_data->>'recipient')
      or not public.prospection_allowed(r.id,address)
      then raise exception 'blocked'; end if;
    initial := p_data->>'kind'='initial';
    select count(*)+1 into seq from public.audit_prospection_messages where audit_prospection_id=r.id and message_type=p_data->>'kind';
    if (initial and (r.status<>'draft' or r.sent_at is not null or seq<>1
        or r.subject is distinct from (p_data->>'subject') or r.email_content is distinct from (p_data->>'original')))
      or (not initial and (r.status<>'follow_up' or r.sent_at is null or r.replied_at is not null
        or r.follow_up_at is null or r.follow_up_at>stamp))
      or seq is distinct from (p_data->>'sequence')::int then raise exception 'stale'; end if;
    update public.audit_prospections set dot_pending=p_data||jsonb_build_object('started',stamp),updated_at=stamp where id=r.id;
  else raise exception 'invalid'; end if;
  return stamp;
end
$$;
revoke all on function public.dot_prospection_write(uuid,timestamptz,text,jsonb) from public,anon,authenticated;
grant execute on function public.dot_prospection_write(uuid,timestamptz,text,jsonb) to service_role;
commit;
