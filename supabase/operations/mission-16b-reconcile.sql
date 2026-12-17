-- Simulation 16B par défaut. Ne remplacer ROLLBACK que sur accord explicite.
begin;
set local timezone='UTC';
set local lock_timeout='3s';
do $$
declare
  undo constant boolean := false;
  expected constant text := 'bde72c44cd011183062b571ba961428317a97204045e733d61d6f6ea090a8a11';
  source text := case when undo then 'sent' else 'ready' end;
  target text := case when undo then 'ready' else 'sent' end;
  pid uuid;
  digest text;
  oldrow jsonb;
  newrow jsonb;
begin
  -- Empreinte du dossier constaté avant la migration, sans le statut à corriger
  -- ni la nouvelle colonne, qui doit rester nulle sur le message historique.
  select p.id,to_jsonb(p),encode(sha256(convert_to(jsonb_build_array(
    to_jsonb(p)-'status',to_jsonb(c),to_jsonb(a),to_jsonb(m)-'client_report_path')::text,'UTF8')),'hex')
    into strict pid,oldrow,digest
    from public.audit_prospections p
    join public.companies c on c.id=p.company_id
    join public.website_audits a on a.id=p.website_audit_id and a.company_id=c.id
    join public.audit_prospection_messages m on m.audit_prospection_id=p.id
    where p.sent_at='2026-12-17T22:18:52.222Z' and p.updated_at='2026-12-17T22:22:18.212Z'
      and p.status=source and p.recipient_email=c.email and p.follow_up_at is null and p.replied_at is null
      and m.message_type='initial' and m.sequence_number=1 and m.recipient_email<>p.recipient_email
      and m.smtp_message_id=p.smtp_message_id and m.sent_at=p.sent_at and m.attachment_url=p.sent_attachment_url
      and not p.sent_client_report_attached and m.client_report_path is null
    for update of p,c,a,m;
  if digest<>expected or (select count(*) from public.audit_prospection_messages where audit_prospection_id=pid)<>1
    or exists(select from public.audit_mail_attempts where prospection_id=pid)
    or exists(select from public.commercial_email_tests where prospection_id=pid)
    or exists(select from public.prospection_stops where company_id=(oldrow->>'company_id')::uuid)
    or public.prospection_allowed(pid,oldrow->>'recipient_email') is not true
    then raise exception 'Dossier modifié ou activité incompatible'; end if;
  update public.audit_prospections set status=target where id=pid and status=source
    returning to_jsonb(audit_prospections) into strict newrow;
  if newrow is distinct from jsonb_set(oldrow,'{status}',to_jsonb(target))
    then raise exception 'Modification inattendue'; end if;
  raise notice 'Une ligne contrôlée, statut % vers %, autres champs identiques',source,target;
end $$;
rollback;
