-- Revenir à la situation AVANT requalification. Conserver la preuve des deux opérations.
begin;
set local timezone='UTC';
set local lock_timeout='3s';
do $undo$
declare
  t public.commercial_email_tests%rowtype;
  p public.audit_prospections%rowtype;
  before_row public.audit_prospections%rowtype;
  restored jsonb;
begin
  select * into strict t from public.commercial_email_tests where test_type='reclassified'
    and fingerprint='c43f57529e4923b031a81ed56a2cf0e7543bb5cc5926fbec600056f50c778f06' and reversed_at is null for update;
  if encode(sha256(convert_to(t.original_data::text,'UTF8')),'hex') is distinct from t.fingerprint
    then raise exception 'Archive altérée'; end if;
  perform 1 from public.companies c where c.id=t.company_id and to_jsonb(c)=t.original_data->'company' for update;
  if not found then raise exception 'Entreprise modifiée'; end if;
  select * into strict p from public.audit_prospections where id=t.prospection_id for update;
  perform 1 from public.opportunities o where o.id=p.dot_opportunity_id and to_jsonb(o)=t.original_data->'opportunity' for update;
  if not found or to_jsonb(p) is distinct from t.restored_data
    or exists(select from public.audit_prospection_messages where audit_prospection_id=p.id)
    or exists(select from public.commercial_email_tests where prospection_id=p.id and id<>t.id)
    or exists(select from public.prospection_stops where company_id=t.company_id)
    or not public.prospection_allowed(p.id,p.recipient_email)
    then raise exception 'Retour interdit : dossier modifié'; end if;
  select * into strict before_row from jsonb_populate_record(null::public.audit_prospections,t.original_data->'prospection');
  insert into public.audit_prospection_messages select * from jsonb_populate_record(
    null::public.audit_prospection_messages,t.original_data->'message');
  update public.audit_prospections a set status=before_row.status,recipient_email=before_row.recipient_email,
    dot_work=before_row.dot_work,dot_attempts=before_row.dot_attempts,sent_at=before_row.sent_at,
    sent_subject=before_row.sent_subject,sent_email_content=before_row.sent_email_content,
    sent_html_content=before_row.sent_html_content,smtp_message_id=before_row.smtp_message_id,
    follow_up_at=before_row.follow_up_at,updated_at=before_row.updated_at
    where a.id=p.id returning to_jsonb(a) into strict restored;
  if restored is distinct from t.original_data->'prospection' or not exists(
    select from public.audit_prospection_messages m where m.id=t.source_message_id and to_jsonb(m)=t.original_data->'message')
    then raise exception 'Retour non conforme'; end if;
  update public.commercial_email_tests set reversed_at=clock_timestamp() where id=t.id;
end $undo$;
commit;
