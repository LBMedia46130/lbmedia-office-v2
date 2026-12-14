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
        (pending-'token'-'html')||jsonb_build_object('result',p_action,'at',stamp,'error',p_data->>'error'))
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
      or not exists(select from public.companies where id=c and is_active)
      or exists(select from public.audit_prospections a where a.status='stopped' and
        (a.company_id=c or address=any(regexp_split_to_array(lower(a.recipient_email),'[[:space:],;]+'))))
      then raise exception 'blocked'; end if;
    initial := p_data->>'kind'='initial';
    select count(*)+1 into seq from public.audit_prospection_messages where audit_prospection_id=r.id and message_type=p_data->>'kind';
    if (initial and (r.status<>'draft' or r.sent_at is not null or seq<>1
        or r.subject is distinct from (p_data->>'subject') or r.email_content is distinct from (p_data->>'body')))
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
