begin;
set local lock_timeout='3s';
-- Additif. Les identifiants sont des instantanés, sans FK destructive.
create table public.commercial_email_tests (
  id uuid primary key,
  ordinal bigint generated always as identity unique,
  prospection_id uuid not null,
  company_id uuid not null,
  company_name text not null,
  test_type text not null check (test_type in ('dot','dot_follow','audit','resend','audit_follow','reclassified')),
  test_recipient text not null check(test_recipient='contact@lbmedia.fr'),
  commercial_recipient text not null,
  subject text not null,
  text_content text not null,
  html_content text not null,
  attachments jsonb not null check(jsonb_typeof(attachments)='array'),
  fingerprint text not null,
  status text not null check(status in ('pending','accepted','failed','uncertain')),
  created_by text not null,
  created_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  smtp_message_id text,
  smtp_result jsonb,
  source_message_id uuid unique,
  original_data jsonb,
  restored_data jsonb,
  reversed_at timestamptz
);
alter table public.commercial_email_tests enable row level security;
revoke all on public.commercial_email_tests from public,anon,authenticated,service_role;
grant select on public.commercial_email_tests to service_role;
create index commercial_email_history on public.commercial_email_tests(prospection_id,ordinal desc);
create unique index commercial_email_one_pending on public.commercial_email_tests(prospection_id)
  where status in ('pending','uncertain');

-- L'UUID de confirmation est la clé d'idempotence. Une seconde confirmation
-- préparée en parallèle devient obsolète même après la fin du premier test.
create function public.reserve_commercial_test(p_id uuid,p_test uuid,p_revision timestamptz,p_last uuid,p_data jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare r public.audit_prospections%rowtype;
begin
  select * into strict r from public.audit_prospections where id=p_id for update;
  if r.updated_at is distinct from p_revision or r.dot_pending is not null
    or p_data->>'kind' not in ('dot','dot_follow','audit','resend','audit_follow')
    or not public.prospection_allowed(r.id,p_data->>'recipient')
    or (select id from public.commercial_email_tests where prospection_id=r.id order by ordinal desc limit 1) is distinct from p_last
    then raise exception 'stale'; end if;
  insert into public.commercial_email_tests(id,prospection_id,company_id,company_name,test_type,test_recipient,
    commercial_recipient,subject,text_content,html_content,attachments,fingerprint,status,created_by)
  values(p_test,r.id,r.company_id,p_data->>'company',p_data->>'kind','contact@lbmedia.fr',
    p_data->>'recipient',p_data->>'subject',p_data->>'text',p_data->>'html',p_data->'files',
    p_data->>'fingerprint','pending',p_data->>'actor');
  return true;
end $$;

create function public.finish_commercial_test(p_test uuid,p_status text,p_result jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_status not in ('accepted','failed','uncertain') then raise exception 'invalid'; end if;
  update public.commercial_email_tests set status=p_status,finished_at=clock_timestamp(),
    smtp_message_id=p_result->>'messageId',smtp_result=p_result
    where id=p_test and status='pending';
  return found;
end $$;
revoke all on function public.reserve_commercial_test(uuid,uuid,timestamptz,uuid,jsonb),
  public.finish_commercial_test(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.reserve_commercial_test(uuid,uuid,timestamptz,uuid,jsonb),
  public.finish_commercial_test(uuid,text,jsonb) to service_role;
commit;
