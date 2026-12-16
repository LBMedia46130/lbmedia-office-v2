import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import fs from "node:fs";
const require=createRequire(import.meta.url);
const read=file=>fs.readFileSync("supabase/"+file,"utf8");
const migration="migrations/20261216210000_commercial_email_tests.sql";
const snapshot="select encode(sha256(convert_to(jsonb_build_object('company',to_jsonb(c),'opportunity',to_jsonb(o),'prospection',to_jsonb(p),'message',to_jsonb(m))::text,'UTF8')),'hex') as digest from companies c join opportunities o on o.company_id=c.id join audit_prospections p on p.dot_opportunity_id=o.id join audit_prospection_messages m on m.audit_prospection_id=p.id";
test("PostgreSQL isolé : migration, rôles, correction, retour et premier envoi",async t=>{
  const db=new (require(process.env.DOT_PGLITE).PGlite)();
  t.after(()=>db.close());
  const one=async sql=>(await db.query(sql)).rows[0];
  for(const file of ["tests/dot-schema.sql","migrations/20261214205918_dot_opportunities.sql",
    "tests/dot-prospection-schema.sql","migrations/20261214225015_dot_prospections.sql"])await db.exec(read(file));
  await db.exec(`set timezone='UTC';
    insert into companies(name,city,email) values ('Le Beffroi','SOUILLAC','restaurant@example.invalid');
    insert into opportunities(company_id,title,dot_key,dot_payload) select id,'Restaurant','local','{}' from companies;
    insert into audit_prospections(company_id,dot_opportunity_id,status,subject,email_content,recipient_email,dot_work,
      sent_at,updated_at,sent_subject,sent_email_content,sent_html_content,smtp_message_id,dot_attempts)
    select c.id,o.id,'sent','Contact',repeat('x',698),'contact@lbmedia.fr',
      w || jsonb_build_object('recipient','contact@lbmedia.fr','previous',w||jsonb_build_object('recipient',c.email)),
      '2026-12-16 19:54:23.023731+00','2026-12-16 19:54:23.023731+00','Contact','texte','<div>test</div>','smtp.local',
      '[{"result":"accepted","recipient":"contact@lbmedia.fr","kind":"initial","sequence":1,"body":"texte"}]'
    from companies c join opportunities o on o.company_id=c.id cross join
      (select jsonb_build_object('body',repeat('x',698),'subject','Contact','analysis','locale','confirmed','oui') w) temp;
    insert into audit_prospection_messages(audit_prospection_id,message_type,sequence_number,recipient_email,subject,email_content,html_content,smtp_message_id,sent_at)
    select id,'initial',1,recipient_email,subject,sent_email_content,sent_html_content,smtp_message_id,sent_at from audit_prospections;`);
  const {digest}=await one(snapshot);
  await db.exec(read(migration));
  assert.equal((await one(snapshot)).digest,digest);
  for(const role of ['anon','authenticated','service_role']){
    const rights=await one(`select has_table_privilege('${role}','commercial_email_tests','select') as visible,
      has_table_privilege('${role}','commercial_email_tests','delete,insert,update') as writable,
      has_function_privilege('${role}','reserve_commercial_test(uuid,uuid,timestamptz,uuid,jsonb)','execute') as reserve,
      has_function_privilege('${role}','finish_commercial_test(uuid,text,jsonb)','execute') as finish`);
    assert.equal(rights.writable,false);
    for(const k of ['visible','reserve','finish'])assert.equal(rights[k],role==='service_role');
  }
  assert.ok((await one("select relrowsecurity from pg_class where oid='commercial_email_tests'::regclass")).relrowsecurity);
  // Seule l'empreinte du jeu synthétique est substituée en mémoire.
  const script=name=>read("operations/"+name+".sql").replace(/[a-f0-9]{64}/g,digest);
  const fix=script("beffroi-reclassify"),undo=script("beffroi-undo");
  const reject=async sql=>{await assert.rejects(db.exec(sql));await db.exec('rollback')};
  await db.exec("update audit_prospections set subject='Autre'");
  await reject(fix);
  assert.equal((await one("select count(*)::int n from commercial_email_tests")).n,0);
  await db.exec("update audit_prospections set subject='Contact'");
  await db.exec("insert into prospection_stops(company_id,company_name,reason) select id,name,'company' from companies");
  await reject(fix);
  await db.exec("delete from prospection_stops");
  await db.exec(fix);
  await reject(fix);
  const repaired = await one("select * from audit_prospections");
  assert.equal(repaired.status,'draft');
  assert.equal(repaired.recipient_email,'restaurant@example.invalid');
  assert.equal(repaired.dot_work.analysis,'locale');
  assert.equal(repaired.dot_work.confirmed,'oui');
  assert.equal(repaired.email_content.length,698);
  assert.equal(repaired.sent_at,null);
  assert.equal((await one("select count(*)::int n from audit_prospection_messages")).n,0);
  const backup=await one("select * from commercial_email_tests");
  assert.equal(backup.original_data.message.html_content,backup.html_content);
  assert.deepEqual(backup.smtp_result.attempt,backup.original_data.prospection.dot_attempts[0]);
  await db.exec("update audit_prospections set subject='Autre'");
  await reject(undo);
  await db.exec("update audit_prospections set subject='Contact'");
  await db.exec(undo);
  assert.equal((await one(snapshot)).digest,digest);
  assert.ok((await one("select reversed_at from commercial_email_tests")).reversed_at);
  // Deuxième scénario sur la base jetable, après retour intégral.
  await db.exec("delete from commercial_email_tests");
  await db.exec(fix);
  await db.exec(`set role service_role;
    select dot_prospection_write(dot_opportunity_id,updated_at,'claim',
      jsonb_build_object('kind','initial','sequence',1,'token','test','recipient',recipient_email,'subject',subject,
        'original',email_content,'body','commercial','html','<div>commercial</div>')) from audit_prospections;
    select dot_prospection_write(dot_opportunity_id,updated_at,'accepted','{"token":"test","messageId":"simulation"}') from audit_prospections;
    reset role;`);
  await reject(undo);
  assert.deepEqual(await one("select message_type,sequence_number,recipient_email from audit_prospection_messages"),
    {message_type:'initial',sequence_number:1,recipient_email:'restaurant@example.invalid'});
  await db.exec("delete from audit_prospection_messages;delete from audit_prospections;");
  assert.equal((await one("select count(*)::int n from commercial_email_tests")).n,1);
});
