-- Réservation des envois initiaux et renvois après audit uniquement.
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
  responded_at timestamptz,
  smtp_message_id text,
  message_id uuid unique
);
create unique index audit_mail_unresolved on public.audit_mail_attempts(prospection_id)
  where status in ('pending','uncertain','accepted');
alter table public.audit_mail_attempts enable row level security;
revoke all on public.audit_mail_attempts from public,anon,authenticated,service_role;
grant select on public.audit_mail_attempts to service_role;

-- Les modifications et les réservations se sérialisent sur la même ligne.
create function public.audit_mail_action(p_id uuid,p_action text,p_revision timestamptz,p_data jsonb,p_attempt uuid default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  r public.audit_prospections%rowtype;
  a public.audit_mail_attempts%rowtype;
  seq integer;
  mid uuid;
begin
  select * into strict r from public.audit_prospections where id=p_id for update;
  if r.website_audit_id is null then return false; end if;
  if p_action in ('edit','reserve') then
    if r.updated_at is distinct from p_revision or
      exists(select from public.audit_mail_attempts where prospection_id=p_id and status in ('pending','uncertain','accepted'))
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
    if r.replied_at is not null or r.dot_pending is not null
      or r.company_id is distinct from (p_data->>'company')::uuid
      or r.website_audit_id is distinct from (p_data->>'audit')::uuid
      or not exists(select from public.companies where id=r.company_id and name=p_data->>'name')
      or not public.prospection_allowed(p_id,p_data->>'recipient')
      or exists(select from public.audit_prospection_messages where audit_prospection_id=p_id and message_type='follow_up')
      or (select id from public.audit_prospection_messages where audit_prospection_id=p_id
          and message_type='initial' order by sequence_number desc limit 1) is distinct from (p_data->>'previous')::uuid
      then return false; end if;
    if p_data->>'mode'='resend' then
      if r.status not in ('sent','follow_up') or r.sent_at is null or r.follow_up_at<=clock_timestamp()
        then return false; end if;
    elsif p_data->>'mode'='initial' then
      if r.status<>'ready' or r.sent_at is not null or p_data->>'previous' is not null or r.smtp_message_id is not null
        then return false; end if;
    else return false;
    end if;
    insert into public.audit_mail_attempts(id,prospection_id,revision,payload,status)
      values(p_attempt,p_id,p_revision,p_data,'pending') on conflict do nothing;
    return found;
  end if;
  select * into strict a from public.audit_mail_attempts where id=p_attempt and prospection_id=p_id for update;
  if p_action='check' then
    return a.status='pending' and a.revision=r.updated_at and r.replied_at is null
      and r.status in ('ready','sent','follow_up')
      and (r.follow_up_at is null or r.follow_up_at>clock_timestamp())
      and not exists(select from public.audit_prospection_messages where audit_prospection_id=p_id and message_type='follow_up');
  end if;
  if p_action in ('accepted','failed','uncertain') then
    if a.status<>'pending' then return a.status=p_action or (a.status='archived' and p_action='accepted'); end if;
    update public.audit_mail_attempts set status=p_action,responded_at=clock_timestamp(),
      smtp_message_id=p_data->>'messageId' where id=p_attempt;
    return true;
  end if;
  if p_action is distinct from 'archive' then return false; end if;
  if a.status='archived' then return true; end if;
  if a.status<>'accepted' or r.updated_at is distinct from a.revision or
    r.website_audit_id is distinct from (a.payload->>'audit')::uuid or
    r.company_id is distinct from (a.payload->>'company')::uuid then return false; end if;
  select coalesce(max(sequence_number),case when r.sent_at is null then 0 else 1 end)+1 into seq
    from public.audit_prospection_messages where audit_prospection_id=p_id and message_type='initial';
  insert into public.audit_prospection_messages(audit_prospection_id,message_type,sequence_number,
    recipient_email,subject,email_content,html_content,attachment_url,client_report_path,smtp_message_id,sent_at)
    values(p_id,'initial',seq,a.payload->>'recipient',a.payload->>'subject',a.payload->>'body',
      a.payload->>'html',a.payload->>'proposal',a.payload->>'report',a.smtp_message_id,a.responded_at)
    returning id into mid;
  if a.payload->>'mode'='initial' then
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
commit;
