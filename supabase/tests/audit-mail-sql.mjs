import {matrix} from "./audit-mail-matrix.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";


const tools = createRequire(
  path.resolve(process.env.LBMEDIA_TEST_TOOLS, "package.json"),
);
const read = (file) => fs.readFileSync("supabase/" + file, "utf8");
const id = randomUUID(),
  other = randomUUID(),
  url = "https://boutique.example.invalid/";
const schema = [
  "tests/dot-schema.sql",
  "migrations/20261214205918_dot_opportunities.sql",
  "tests/dot-prospection-schema.sql",
  "migrations/20261214225015_dot_prospections.sql",
  "migrations/20261216210000_commercial_email_tests.sql",
]
  .map(read)
  .join("\n");
const migration = read("migrations/20261217183327_website_audit_runs.sql");
const setup = `
  alter table website_audits
    add column summary text not null, add column scoring_version text,
    add column pages_analyzed int,add column analyzed_urls text[],
    add column global_score int, add column positioning_score int,
    add column conversion_score int, add column seo_score int, add column local_seo_score int,
    add column geo_score int, add column strengths text[], add column weaknesses text[],
    add column limitations text[],add column priorities text[],add column technical_platform text,
    add column technical_platform_label text,add column technical_confidence text,
    add column technical_evidence text[],add column optimization_feasibility text,
    add column redesign_feasibility text,add column new_website_feasibility text,
    add column migration_likely boolean,add column technical_note text,
    add column status text default 'to_process',add column created_at timestamptz default now();
  insert into companies(id,name) values('${id}','Entreprise A'),('${other}','Entreprise B');
  insert into website_audits(company_id,website_url,summary) values('${id}','${url}','Ancien');
  insert into audit_prospections(company_id,website_audit_id) select company_id,id from website_audits;
  grant select,update on companies to service_role;
`;
test("Réservation commerciale sur deux sessions, révision, historique, archivage idempotent et incertitude",async t=>{
  const native = process.env.AUDIT_TEST_PG === "1";
  let db, second;
  if (native) {
    // Seulement un cluster éphémère 16B sur la boucle locale.
    const options = {
      host: "127.0.0.1",
      port: 56528,
      database: "postgres",
      user: "postgres",
      password: process.env.AUDIT_TEST_PASSWORD,
    };
    const { Client } = tools("pg");
    db = new Client(options);
    second = new Client(options);
    await db.connect();
    await second.connect();
    t.after(async () => {
      await second.end();
      await db.end();
    });
    const { rows } = await db.query(
      "select current_setting('cluster_name') as name, to_regclass('public.companies') c",
    );
    assert.equal(rows[0].name, "mission16b");
    assert.equal(rows[0].c, null);
  } else {
    db = new (tools("@electric-sql/pglite").PGlite)();
    t.after(() => db.close());
    second = db;
  }
  const exec = (sql) => (native ? db.query(sql) : db.exec(sql));
  const one = async (sql, args = [], client = db) =>
    (await client.query(sql, args)).rows[0];

  await exec(schema+setup);await exec(migration);await exec(read("migrations/20261218200000_audit_mail_attempts.sql"))
  const row=async()=>one("select *,updated_at::text rev from audit_prospections")
  const mail=await row()
  const data={company:id,audit:mail.website_audit_id,name:"Entreprise A",mode:"initial",recipient:"ancien@example.invalid",subject:"Objet",content:"Bonjour",html:"<p>Bonjour</p>",body:"Bonjour",report:"ancien.pdf",proposal:"proposition.pdf"}
  let rev=mail.rev
  const run=async(action,key=null,client=db,values=data)=>(await one("select audit_mail_action($1,$2,$3,$4,$5) ok",[mail.id,action,rev,values,key],client)).ok
  for(const role of ["anon","authenticated"]){
    await exec("set role "+role)
    await assert.rejects(run("edit"),/permission denied/)
    await assert.rejects(one("select * from audit_mail_attempts"),/permission denied/)
    await exec("reset role")
  }
  await exec("set timezone='UTC'")
  // Simulation puis retour sur le seul dossier de recette, jamais sur Supabase.
  await exec(`update audit_prospections set status='ready',sent_at='2026-12-17T22:18:52.222Z',updated_at='2026-12-17T22:22:18.212Z',
    smtp_message_id='mock',sent_attachment_url='mock.pdf',recipient_email='nouveau@example.invalid';
    update companies set email='nouveau@example.invalid';
    insert into audit_prospection_messages(audit_prospection_id,message_type,recipient_email,subject,email_content,smtp_message_id,sent_at,attachment_url)
      select id,'initial','ancien@example.invalid','Objet','Corps',smtp_message_id,sent_at,sent_attachment_url from audit_prospections;`)
  const digest=(await one(`select encode(sha256(convert_to(jsonb_build_array(to_jsonb(p)-'status',to_jsonb(c),to_jsonb(a),to_jsonb(m)-'client_report_path')::text,'UTF8')),'hex') d from audit_prospections p join companies c on c.id=p.company_id join website_audits a on a.id=p.website_audit_id join audit_prospection_messages m on m.audit_prospection_id=p.id`)).d
  const script=read('operations/mission-16b-reconcile.sql').replace(/'[a-f0-9]{64}'/,"'"+digest+"'")
  await exec(script);assert.equal((await row()).status,'ready')
  const apply=script.replace('rollback;','commit;')
  await exec(apply);assert.equal((await row()).status,'sent')
  await exec(apply.replace('boolean := false','boolean := true'));assert.equal((await row()).status,'ready')
  await exec("update companies set name='Modifié'")
  await assert.rejects(exec(apply),/incompatible/);await exec("rollback")
  await exec("delete from audit_prospection_messages;update companies set name='Entreprise A'; update audit_prospections set status='draft',sent_at=null,smtp_message_id=null,sent_attachment_url=null,updated_at=clock_timestamp()")
  rev=(await row()).rev
  assert.ok(await run("edit"));assert.equal(await run("edit"),false)
  assert.equal((await row()).status,"ready")
  rev=(await row()).rev
  const a=randomUUID(),b=randomUUID()
  const results=await Promise.all([run("reserve",a),run("reserve",b,second)])
  assert.equal(results.filter(Boolean).length,1)
  const key=results[0]?a:b
  assert.equal(await run("reserve",key),false)
  assert.equal(await run("edit"),false)
  assert.ok(await run("check",key))
  assert.equal(await run("check",key,second),false)
  assert.ok(await run("accepted",key,db,{messageId:"simulation"}))
  assert.ok(await run("accepted",key,second,{messageId:"simulation"}))
  assert.equal(await run("accepted",key,second,{messageId:"autre"}),false)
  assert.equal(await run("reserve",randomUUID()),false)
  assert.ok(await run("archive",key));assert.ok(await run("archive",key,second))
  assert.equal(await run("reserve",randomUUID()),false)
  const original=await row()
  const first=await one("select * from audit_prospection_messages")
  assert.equal(original.smtp_message_id,"simulation")
  data.previous=first.id; data.mode="resend";data.recipient="nouveau@example.invalid";data.subject="Autre";data.content="Autre contenu";data.report=null;data.proposal=null
  rev=original.rev
  assert.ok(await run("edit"))
  assert.equal((await row()).status,"sent")
  rev=(await row()).rev
  const resend=randomUUID()
  assert.ok(await run("reserve",resend));assert.ok(await run("check",resend));assert.ok(await run("accepted",resend))
  assert.ok(await run("archive",resend))
  const messages=(await db.query("select * from audit_prospection_messages order by sequence_number")).rows
  assert.deepEqual(messages[0],first);assert.equal(messages.length,2)
  assert.equal(messages[1].recipient_email,data.recipient);assert.equal(messages[1].message_type,"initial")
  assert.equal(messages[1].client_report_path,null)
  for(const field of ["sent_at","sent_client_report_path","sent_attachment_url","sent_html_content","smtp_message_id"])
    assert.deepEqual((await row())[field],original[field])
  rev=(await row()).rev
  assert.equal(await run("reserve",randomUUID()),false)
  data.previous=messages[1].id
  for(const status of ["replied","follow_up","stopped"]){
    await exec("update audit_prospections set status='"+status+"'")
    assert.ok(await run("edit"));assert.equal((await row()).status,status)
    rev=(await row()).rev
  }
  assert.equal((await one("select count(*)::int n from prospection_stops")).n,1)
  assert.equal(await run("reserve",randomUUID()),false)
  await exec("update prospection_stops set reason='later';update audit_prospections set status='sent'")
  const rejected=randomUUID()
  assert.ok(await run("reserve",rejected))
  assert.ok(await run("failed",rejected))
  assert.equal(await run("reserve",rejected),false)
  const lost=randomUUID()
  assert.ok(await run("reserve",lost));assert.ok(await run("check",lost));assert.ok(await run("uncertain",lost))
  assert.equal(await run("reserve",randomUUID()),false)
  await matrix(t,db,second)
})
