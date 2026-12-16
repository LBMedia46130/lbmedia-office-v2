-- Intervention ponctuelle 14C, uniquement après validation et sauvegarde vérifiée.
begin;
set local timezone='UTC';
set local lock_timeout='3s';
do $repair$
declare
  c public.companies%rowtype;
  o public.opportunities%rowtype;
  p public.audit_prospections%rowtype;
  m public.audit_prospection_messages%rowtype;
  snapshot jsonb;
  restored jsonb;
  fingerprint text;
  archive_id uuid := gen_random_uuid();
begin
  select * into strict c from public.companies where name='Le Beffroi' and upper(city)='SOUILLAC' for update;
  select * into strict p from public.audit_prospections where company_id=c.id for update;
  select * into strict o from public.opportunities where id=p.dot_opportunity_id and company_id=c.id for update;
  select * into strict m from public.audit_prospection_messages where audit_prospection_id=p.id for update;
  snapshot := jsonb_build_object('company',to_jsonb(c),'opportunity',to_jsonb(o),'prospection',to_jsonb(p),'message',to_jsonb(m));
  fingerprint := encode(sha256(convert_to(snapshot::text,'UTF8')),'hex');
  if fingerprint <> 'c43f57529e4923b031a81ed56a2cf0e7543bb5cc5926fbec600056f50c778f06'
    or not (p.status='sent' and p.sent_at='2026-12-16 19:54:23.023731+00' and p.updated_at=p.sent_at
      and p.follow_up_at is null and p.replied_at is null and p.dot_pending is null
      and p.recipient_email='contact@lbmedia.fr' and p.dot_work->>'recipient'=p.recipient_email
      and p.dot_work#>>'{previous,recipient}'=c.email and c.email not ilike '%@lbmedia.fr'
      and (p.dot_work-'previous'-'recipient')=((p.dot_work->'previous')-'recipient')
      and jsonb_array_length(p.dot_attempts)=1 and p.dot_attempts#>>'{0,result}'='accepted'
      and p.dot_attempts#>>'{0,recipient}'=m.recipient_email and p.dot_attempts#>>'{0,body}'=m.email_content
      and m.message_type='initial' and m.sequence_number=1 and m.recipient_email=p.recipient_email
      and m.smtp_message_id=p.smtp_message_id and m.sent_at=p.sent_at and m.html_content=p.sent_html_content
      and m.attachment_url is null and p.sent_client_report_path is null) is true
    or exists(select from public.commercial_email_tests where prospection_id=p.id)
    or exists(select from public.prospection_stops where company_id=c.id)
    or exists(select from public.company_contacts where company_id=c.id)
    then raise exception 'État du dossier différent du contrôle 14A'; end if;

  -- Le texte exact de l’enveloppe MIME historique n’est pas disponible.
  -- Conserver le corps archivé tel quel et le HTML complet, sans les régénérer.
  insert into public.commercial_email_tests(id,prospection_id,company_id,company_name,test_type,test_recipient,
    commercial_recipient,subject,text_content,html_content,attachments,fingerprint,status,created_by,
    created_at,finished_at,smtp_message_id,smtp_result,source_message_id,original_data)
  values(archive_id,p.id,c.id,c.name,'reclassified',m.recipient_email,c.email,m.subject,m.email_content,m.html_content,
    '[{"name":"lbmedia-signature.png","cid":"lbmedia-signature-logo","source":"historical_html"}]',fingerprint,
    'accepted',session_user,m.sent_at,m.sent_at,m.smtp_message_id,
    jsonb_build_object('attempt',p.dot_attempts->0,'reason','Test interne signalé par Laurent','reclassified_at',clock_timestamp()),m.id,snapshot);
  if not exists(select from public.commercial_email_tests where id=archive_id and original_data=snapshot
    and smtp_result->'attempt'=p.dot_attempts->0 and source_message_id=m.id) then raise exception 'Archive incomplète'; end if;
  delete from public.audit_prospection_messages where id=m.id and audit_prospection_id=p.id;
  if not found then raise exception 'Trace modifiée'; end if;
  update public.audit_prospections as a set status='draft',recipient_email=c.email,
    dot_work=jsonb_set(p.dot_work,'{recipient}',to_jsonb(c.email)),dot_attempts='[]',
    sent_at=null,sent_subject=null,sent_email_content=null,sent_html_content=null,smtp_message_id=null,
    follow_up_at=null,updated_at=clock_timestamp()
    where a.id=p.id returning to_jsonb(a) into strict restored;
  if not public.prospection_allowed(p.id,c.email) or exists(select from public.audit_prospection_messages where audit_prospection_id=p.id)
    then raise exception 'Contrôle commercial refusé'; end if;
  update public.commercial_email_tests set restored_data=restored where id=archive_id;
  if not found then raise exception 'Restauration non vérifiable'; end if;
end $repair$;
commit;
