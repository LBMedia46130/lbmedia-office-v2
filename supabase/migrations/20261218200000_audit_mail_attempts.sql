-- 16D : envois, renvois, relances et tests après audit. Suspendre les anciens chemins pendant la bascule.
begin;
set local lock_timeout='3s';
alter table public.audit_prospection_messages add column client_report_path text;

-- Aucune suppression en cascade du journal technique.
create table public.audit_mail_attempts (
  id uuid primary key,
  prospection_id uuid not null,
  revision timestamptz not null,
  payload jsonb not null,
  status text not null check(status in ('pending','uncertain','failed','accepted','archived')),
  created_at timestamptz not null default clock_timestamp(),
  smtp_started_at timestamptz,
  smtp_result jsonb,
  responded_at timestamptz,
  smtp_message_id text,
  message_id uuid unique
);
create unique index audit_mail_unresolved on public.audit_mail_attempts(prospection_id)
  where status in ('pending','uncertain','accepted');
alter table public.audit_mail_attempts enable row level security;
revoke all on public.audit_mail_attempts from public,anon,authenticated,service_role;
grant select on public.audit_mail_attempts to service_role;

-- Le verrou parent est toujours pris AVANT la lecture des deux journaux.
-- Les deux index partiels restent des défenses supplémentaires par journal.
alter table public.commercial_email_tests add column smtp_started_at timestamptz,
  add column audit_context jsonb, add column audit_revision timestamptz;

create function public.audit_mail_idle(p_id uuid)
returns boolean language sql volatile set search_path='' as $$
 -- Les journaux doivent être relus sur un instantané frais après attente.
 select current_setting('transaction_isolation')='read committed'
 and not exists(select from public.audit_mail_attempts
   where prospection_id=p_id and status in ('pending','uncertain','accepted'))
 and not exists(select from public.commercial_email_tests
   where prospection_id=p_id and status in ('pending','uncertain'))
$$;

-- Même verdict à la réservation et à la prise en charge unique avant SMTP.
create function public.audit_mail_ready(r public.audit_prospections, d jsonb)
returns boolean language plpgsql set search_path='' as $$
begin
  if r.website_audit_id is null or r.dot_pending is not null or r.replied_at is not null
    or r.company_id is distinct from (d->>'company')::uuid
    or r.website_audit_id is distinct from (d->>'audit')::uuid
    or not exists(select from public.website_audits where id=r.website_audit_id and company_id=r.company_id)
    or not public.prospection_allowed(r.id,d->>'recipient')
    then return false; end if;
  if d->>'mode'='follow_up' then
    return r.status='follow_up' and r.sent_at is not null and r.follow_up_at<=clock_timestamp()
      and r.follow_up_at=(d->>'due')::timestamptz
      and (select id from public.audit_prospection_messages where audit_prospection_id=r.id
           order by sent_at desc limit 1) is not distinct from (d->>'previous')::uuid
      and not exists(select from public.audit_prospection_messages where audit_prospection_id=r.id
                     and message_type='follow_up' and sent_at>=r.follow_up_at);
  end if;
  if not exists(select from public.companies where id=r.company_id and name=d->>'name')
    or r.subject is distinct from coalesce(d->>'draftSubject',d->>'subject') or r.email_content is distinct from d->>'content'
    or (d->>'sourcePdf' is not null and (
      r.attachment_url is distinct from d->>'sourcePdf' or r.proposal_type is distinct from d->>'proposalType'
      or r.before_image_url is distinct from d->>'before' or r.after_image_url is distinct from d->>'after'))
    or exists(select from public.audit_prospection_messages where audit_prospection_id=r.id and message_type='follow_up')
    or (select id from public.audit_prospection_messages where audit_prospection_id=r.id
         and message_type='initial' order by sequence_number desc limit 1) is distinct from (d->>'previous')::uuid
    then return false; end if;
  if d->>'mode'='resend' then
    return r.status in ('sent','follow_up') and r.sent_at is not null
      and (r.follow_up_at is null or r.follow_up_at>clock_timestamp());
  end if;
  return d->>'mode'='initial' and r.status='ready' and r.sent_at is null
    and d->>'previous' is null and r.smtp_message_id is null;
end $$;
revoke all on function public.audit_mail_idle(uuid),public.audit_mail_ready(public.audit_prospections,jsonb)
  from public,anon,authenticated,service_role;

create or replace function public.reserve_commercial_test(p_id uuid,p_test uuid,p_revision timestamptz,p_last uuid,p_data jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare r public.audit_prospections%rowtype;
begin
  select * into strict r from public.audit_prospections where id=p_id for update;
  if r.updated_at is distinct from p_revision or r.dot_pending is not null
    or p_data->>'kind' not in ('dot','dot_follow','audit','resend','audit_follow')
    or not public.prospection_allowed(r.id,p_data->>'recipient')
    or (select id from public.commercial_email_tests where prospection_id=r.id order by ordinal desc limit 1) is distinct from p_last
    then raise exception 'stale'; end if;
  if r.website_audit_id is not null then
    if not public.audit_mail_idle(p_id)
      or p_data->'auditContext'->>'mode' is distinct from
         (case p_data->>'kind' when 'audit' then 'initial' when 'resend' then 'resend' when 'audit_follow' then 'follow_up' end)
      or p_data->>'recipient' is distinct from p_data->'auditContext'->>'recipient'
      or public.audit_mail_ready(r,p_data->'auditContext') is not true then return false; end if;
  elsif current_setting('transaction_isolation')<>'read committed' or p_data->>'kind' not in ('dot','dot_follow') then return false;
  end if;
  insert into public.commercial_email_tests(id,prospection_id,company_id,company_name,test_type,test_recipient,
    commercial_recipient,subject,text_content,html_content,attachments,fingerprint,status,created_by,audit_context,audit_revision)
  values(p_test,r.id,r.company_id,p_data->>'company',p_data->>'kind','contact@lbmedia.fr',
    p_data->>'recipient',p_data->>'subject',p_data->>'text',p_data->>'html',p_data->'files',
    p_data->>'fingerprint','pending',p_data->>'actor',
    case when r.website_audit_id is not null then p_data->'auditContext' end,
    case when r.website_audit_id is not null then p_revision end);
  return true;
end $$;

create or replace function public.finish_commercial_test(p_test uuid,p_status text,p_result jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_status not in ('accepted','failed','uncertain') then raise exception 'invalid'; end if;
  update public.commercial_email_tests set status=p_status,finished_at=clock_timestamp(),
    smtp_message_id=p_result->>'messageId',smtp_result=p_result
    where id=p_test and status='pending'
      and (audit_context is null or smtp_started_at is not null or p_status='failed');
  return found or exists(select from public.commercial_email_tests
    where id=p_test and status=p_status and smtp_result=p_result);
end $$;
-- Les modifications et les réservations se sérialisent sur la même ligne.
create function public.audit_mail_action(p_id uuid,p_action text,p_revision timestamptz,p_data jsonb,p_attempt uuid default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  r public.audit_prospections%rowtype;
  a public.audit_mail_attempts%rowtype;
  t public.commercial_email_tests%rowtype;
  kind text;
  seq integer;
  mid uuid;
begin
  select * into strict r from public.audit_prospections where id=p_id for update;
  if r.website_audit_id is null then return false; end if;
  if p_action in ('edit','reserve') then
    if r.updated_at is distinct from p_revision or
      not public.audit_mail_idle(p_id)
      or not exists(select from public.website_audits where id=r.website_audit_id and company_id=r.company_id)
      then return false; end if;
    if p_action='edit' then
      update public.audit_prospections set recipient_email=p_data->>'recipient',subject=p_data->>'subject',
        email_content=p_data->>'content',updated_at=clock_timestamp() where id=p_id;
      -- Ne pas déclencher preserve_prospection_stop lors de la simple édition d’un arrêt.
      if r.sent_at is null and r.replied_at is null and r.smtp_message_id is null and r.status='draft'
        and not exists(select from public.audit_prospection_messages where audit_prospection_id=p_id) then
        update public.audit_prospections set status='ready' where id=p_id;
      end if;
      return true;
    end if;
    if public.audit_mail_ready(r,p_data) is not true then return false; end if;
    insert into public.audit_mail_attempts(id,prospection_id,revision,payload,status)
      values(p_attempt,p_id,p_revision,p_data,'pending') on conflict do nothing;
    return found;
  end if;
  if p_action='check_test' then
    select * into t from public.commercial_email_tests where id=p_attempt and prospection_id=p_id for update;
    if not found or t.status<>'pending' or t.smtp_started_at is not null or t.audit_context is null
      or t.audit_revision is distinct from r.updated_at or t.fingerprint is distinct from p_data->>'fingerprint'
      or public.audit_mail_ready(r,t.audit_context) is not true then return false; end if;
    update public.commercial_email_tests set smtp_started_at=clock_timestamp() where id=p_attempt;
    return true;
  end if;
  select * into strict a from public.audit_mail_attempts where id=p_attempt and prospection_id=p_id for update;
  if p_action='check' then
    if a.status<>'pending' or a.smtp_started_at is not null or a.revision is distinct from r.updated_at
      or public.audit_mail_ready(r,a.payload) is not true then return false; end if;
    update public.audit_mail_attempts set smtp_started_at=clock_timestamp() where id=p_attempt;
    return true;
  end if;
  if p_action in ('accepted','failed','uncertain') then
    if a.status<>'pending' then
      return (a.status=p_action or (a.status='archived' and p_action='accepted')) and a.smtp_result=p_data;
    end if;
    if a.smtp_started_at is null and p_action<>'failed' then return false; end if;
    update public.audit_mail_attempts set smtp_result=p_data,status=p_action,responded_at=clock_timestamp(),
      smtp_message_id=p_data->>'messageId' where id=p_attempt;
    return true;
  end if;
  if p_action is distinct from 'archive' then return false; end if;
  if a.status='archived' then return true; end if;
  if a.status<>'accepted' or r.status in ('replied','stopped') or r.replied_at is not null or r.updated_at is distinct from a.revision or
    r.website_audit_id is distinct from (a.payload->>'audit')::uuid or
    r.company_id is distinct from (a.payload->>'company')::uuid then return false; end if;
  kind := case when a.payload->>'mode'='follow_up' then 'follow_up' else 'initial' end;
  if kind='follow_up' and (r.status<>'follow_up' or r.replied_at is not null
    or r.follow_up_at is distinct from (a.payload->>'due')::timestamptz) then return false; end if;
  select coalesce(max(sequence_number),case when kind='follow_up' or r.sent_at is null then 0 else 1 end)+1 into seq
    from public.audit_prospection_messages where audit_prospection_id=p_id and message_type=kind;
  insert into public.audit_prospection_messages(audit_prospection_id,message_type,sequence_number,
    recipient_email,subject,email_content,html_content,attachment_url,client_report_path,smtp_message_id,sent_at)
    values(p_id,kind,seq,a.payload->>'recipient',a.payload->>'subject',a.payload->>'body',
      a.payload->>'html',a.payload->>'proposal',a.payload->>'report',a.smtp_message_id,a.responded_at)
    returning id into mid;
  if kind='follow_up' then
    update public.website_audits set status='followed_up' where id=r.website_audit_id and status<>'completed';
    update public.audit_prospections set follow_up_at=a.responded_at+interval '168 hours',
      updated_at=clock_timestamp() where id=p_id;
  elsif a.payload->>'mode'='initial' then
    update public.website_audits set status='sent' where id=r.website_audit_id and status<>'completed';
    update public.audit_prospections set status='sent',sent_at=a.responded_at,
      sent_subject=a.payload->>'subject',sent_email_content=a.payload->>'body',sent_html_content=a.payload->>'html',
      sent_attachment_url=a.payload->>'proposal',sent_client_report_path=a.payload->>'report',
      sent_client_report_attached=(a.payload->>'report' is not null),smtp_message_id=a.smtp_message_id,
      updated_at=clock_timestamp() where id=p_id;
  else
    update public.audit_prospections set updated_at=clock_timestamp() where id=p_id;
  end if;
  update public.audit_mail_attempts set status='archived',message_id=mid where id=p_attempt;
  return true;
end $$;
revoke all on function public.audit_mail_action(uuid,text,timestamptz,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.audit_mail_action(uuid,text,timestamptz,jsonb,uuid) to service_role;

-- Dot : même signature et mêmes droits que dans la migration 11B.
create or replace function public.dot_prospection_write(p_id uuid,p_revision timestamptz,p_action text,p_data jsonb)
returns timestamptz language plpgsql security invoker set search_path = '' as $$
declare
  c uuid;
  r public.audit_prospections%rowtype;
  pending jsonb;
  stamp timestamptz := clock_timestamp();
  address text;
  seq int;
  initial boolean;
  receipt text;
  finalized timestamptz;
begin
  select company_id into strict c from public.opportunities where id=p_id and dot_key is not null;
  perform 1 from public.companies where id=c for update;
  select * into r from public.audit_prospections where dot_opportunity_id=p_id for update;
  -- Une réponse RPC perdue peut être redemandée sans réinsérer de message.
  if p_action in ('accepted','failed','uncertain') and r.id is not null then
    receipt := encode(sha256(convert_to(jsonb_build_array(p_id,extract(epoch from p_revision),p_action,p_data)::text,'UTF8')),'hex');
    select (a->>'at')::timestamptz into finalized from jsonb_array_elements(r.dot_attempts) a
      where a->>'receipt'=receipt limit 1;
    if found then return finalized; end if;
  end if;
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
        (pending-'token'-'html'-'original')||jsonb_build_object('receipt',receipt,'result',p_action,'at',stamp,'error',p_data->>'error'))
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
    -- Même ligne verrouillée que reserve_commercial_test, puis instantané frais.
    if current_setting('transaction_isolation')<>'read committed' or exists(
      select from public.commercial_email_tests where prospection_id=r.id and status in ('pending','uncertain')
    ) then raise exception 'pending'; end if;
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
commit;
