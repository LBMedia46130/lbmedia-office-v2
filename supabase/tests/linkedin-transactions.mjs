// Isolated PostgreSQL/WASM checks. No .env file, network, Supabase or real data.
// Install @electric-sql/pglite in a TEMP directory, NOT in the application.
// Set LBMEDIA_SQL_TEST_MODULE_DIR to that directory (containing node_modules).
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

const moduleDir = process.env.LBMEDIA_SQL_TEST_MODULE_DIR;
if (!moduleDir) throw new Error('LBMEDIA_SQL_TEST_MODULE_DIR must name an isolated TEMP installation');
const require = createRequire(path.join(moduleDir, 'package.json'));
const native = process.env.LBMEDIA_SQL_NATIVE === '1';
let nativeAdmin, nativeClient, nativeDatabase, Client;
let nativeBaseline;
let fixtureSchema;
let db;
if (native) {
  ({ Client } = require('pg'));
  // Deliberately fixed loopback destination. Never accept DATABASE_URL/.env.
  nativeAdmin = new Client({ host:'127.0.0.1', port:55479, user:'postgres', database:'postgres' });
  await nativeAdmin.connect();
  nativeDatabase = `lbmedia_linkedin_test_${Date.now()}`;
  await nativeAdmin.query(`CREATE DATABASE ${nativeDatabase}`);
  nativeClient = new Client({ host:'127.0.0.1', port:55479, user:'postgres', database:nativeDatabase });
  await nativeClient.connect();
  db = { query:(s,a)=>nativeClient.query(s,a), exec:async s=>{
    const r=await nativeClient.query(s);return Array.isArray(r)?r:[r];
  },close:()=>nativeClient.end() };
} else {
  const { PGlite } = require('@electric-sql/pglite'); db = new PGlite();
}
let checks = 0;
const one = async (sql, args=[]) => (await db.query(sql,args)).rows[0];
const rpc = async (name,...args) => (await one(
  `SELECT public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) AS value`,args)).value;
async function check(label, fn) { await fn(); checks++; console.log('PASS',label); }
async function fails(fn, code) {
  await assert.rejects(fn, e => code ? String(e.message).includes(code) : true);
}
const actor=randomUUID(), group=randomUUID(), group2=randomUUID(), news=randomUUID();
const ids=Object.fromEntries(['legacy','facebook','newsLinkedin','newsFacebook',
  'ready','uncertain','scheduled','visualLinkedin','visualFacebook','preparation'].map(k=>[k,randomUUID()]));

try {
  console.log('LOCAL ENGINE', (await one("SELECT current_setting('server_version') AS v")).v);
  fixtureSchema = `
    DO $$ BEGIN
      IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
      IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
      IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
    END $$;
    GRANT USAGE ON SCHEMA public TO anon,authenticated,service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon,authenticated,service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;
    CREATE TABLE public.news (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL,
      content text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'draft',
      image_url text, source_url text, created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE public.publications (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), news_id uuid REFERENCES public.news(id) ON DELETE CASCADE,
      channel text NOT NULL, title text, content text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'draft',
      scheduled_at timestamptz, published_at timestamptz, published_url text,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      slug text, seo_title text, meta_description text, subject text, preview_text text,
      call_to_action text, link_url text, hashtags text, wordpress_post_id bigint,
      brevo_campaign_id bigint, brevo_send_approved_at timestamptz, focus_keyword text,
      secondary_keywords text, image_alt text, image_url text, follow_up_text text, group_id uuid, brief text,
      UNIQUE(news_id,channel));
    CREATE INDEX idx_publications_group_id ON public.publications(group_id);
    ALTER TABLE public.news ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.publications ENABLE ROW LEVEL SECURITY;
  `;
  await db.exec(fixtureSchema);
  await db.query('INSERT INTO public.news(id,title,image_url) VALUES($1,$2,$3)',
    [news,'Fictional news','https://example.invalid/news.png']);
  async function seed(id,{channel='linkedin',status='ready',groupId=null,newsId=null,image=null}={}) {
    await db.query(`INSERT INTO public.publications
      (id,news_id,group_id,channel,status,title,content,brief,image_url,image_alt,hashtags,link_url,
       published_at,published_url,scheduled_at) VALUES
      ($1,$2,$3,$4,$5,'Fictional title','Original content','Original brief',$6,'Original ALT','#test',
       'https://example.invalid/link',$7,$8,$9)`,[id,newsId,groupId,channel,status,image,
        status==='published'?'2026-11-01T10:00:00Z':null,
        status==='published'?'https://example.invalid/previous-post':null,
        status==='scheduled'?'2026-01-01T10:00:00Z':null]);
  }
  await seed(ids.legacy,{status:'published',groupId:group,image:'https://example.invalid/shared.png'});
  await seed(ids.facebook,{channel:'facebook',status:'published',groupId:group,image:'https://example.invalid/shared.png'});
  await seed(ids.newsLinkedin,{status:'published',newsId:news});
  await seed(ids.newsFacebook,{channel:'facebook',status:'published',newsId:news});
  for(const key of ['ready','uncertain','preparation']) await seed(ids[key]);
  await seed(ids.scheduled,{status:'scheduled'});
  await seed(ids.visualLinkedin,{status:'draft',groupId:group2});
  await seed(ids.visualFacebook,{channel:'facebook',status:'draft',groupId:group2});
  if(native) {
    await db.exec('SET ROLE service_role');const times=[];
    for(let i=0;i<30;i++){const start=performance.now();await db.query('UPDATE public.publications SET title=$1 WHERE id=$2',['Fictional baseline '+i,ids.facebook]);times.push(performance.now()-start);}
    await db.query('UPDATE public.publications SET title=$1 WHERE id=$2',['Fictional title',ids.facebook]);
    times.sort((a,b)=>a-b);nativeBaseline={p50_ms:Number(times[15].toFixed(2)),p95_ms:Number(times[28].toFixed(2))};
    await db.exec('RESET ROLE');
  }
  const baseline=(await db.query('SELECT to_jsonb(p) AS value FROM public.publications p ORDER BY id')).rows;
  await check('a failing foundation migration rolls back DDL without touching old rows',async()=>{
    const sql=await fs.readFile(new URL('../migrations/202612010001_linkedin_foundation.sql',import.meta.url),'utf8');
    await fails(()=>db.exec(sql.replace('COMMIT;','SELECT 1/0; COMMIT;')),'division by zero');
    await db.exec('ROLLBACK');
    assert.equal((await one("SELECT to_regclass('public.linkedin_publication_events') AS name")).name,null);
    assert.equal((await one("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='publications' AND column_name='linkedin_revision'")).n,0);
    assert.deepEqual((await db.query('SELECT to_jsonb(p) AS value FROM public.publications p ORDER BY id')).rows,baseline);
  });
  await check('read-only pre-migration inspection executes',async()=>{
    const r=await db.exec(await fs.readFile(new URL('../inspection/linkedin_before.sql',import.meta.url),'utf8'));
    assert.equal(r.find(x=>x.rows?.[0]?.section).rows.length,3);
  });
  for(const file of ['202612010000_linkedin_prerequisites.sql','202612010001_linkedin_foundation.sql',
    '202612010002_linkedin_transactions.sql','202612010003_linkedin_legacy.sql']) {
    await db.exec(await fs.readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));
    console.log(native?'APPLIED IN TEMPORARY LOCAL DATABASE':'APPLIED IN MEMORY ONLY',file);
  }
  await check('legacy initialization leaves existing publication data unchanged',async()=>{
    const after=(await db.query("SELECT to_jsonb(p)-'linkedin_revision' AS value FROM public.publications p ORDER BY id")).rows;
    assert.deepEqual(after,baseline);
    assert.equal((await one("SELECT count(*)::int AS n FROM public.linkedin_publication_attempts WHERE source='legacy'")).n,2);
  });
  await check('phase 3 repeat does not duplicate legacy archives',async()=>{
    await db.exec(await fs.readFile(new URL('../migrations/202612010003_linkedin_legacy.sql',import.meta.url),'utf8'));
    assert.equal((await one("SELECT count(*)::int AS n FROM public.linkedin_publication_attempts WHERE source='legacy'")).n,2);
  });
  await check('post-migration inspection confirms seven RPCs, rights and invariants',async()=>{
    const results=await db.exec(await fs.readFile(new URL('../inspection/linkedin_after.sql',import.meta.url),'utf8'));
    const rows=results.find(x=>x.rows?.[0]?.section).rows;
    const sections=Object.fromEntries(rows.map(r=>[r.section,r.definition]));
    assert.equal(sections.rpc_security.length,7);
    assert.ok(sections.rpc_security.every(r=>r.owner==='postgres'&&r.definer&&!r.anon&&!r.authenticated&&r.service));
    assert.ok(sections.table_security.every(r=>r.rls&&r.forced&&!r.anon_select&&!r.authenticated_select&&r.service_select&&!r.service_insert&&!r.service_update&&!r.service_delete&&!r.service_truncate));
    assert.equal(sections.private_security.enabled,false);
    assert.equal(sections.private_security.browser_executable_helpers,0);
    assert.equal(sections.invariants.published_without_archive,0);
    assert.equal(sections.invariants.active_without_publication,0);
    assert.ok(sections.truncate_security.every(r=>!r.truncate));
  });
  for(const role of ['anon','authenticated']) await check(role+' has no new table access, RPC or TRUNCATE',async()=>{
    const r=await one(`SELECT has_table_privilege($1,'public.publications','TRUNCATE') AS trunc,
      has_table_privilege($1,'public.linkedin_publication_events','SELECT') AS read,
      has_function_privilege($1,'public.start_linkedin_send(uuid,bigint)','EXECUTE') AS rpc`,[role]);
    assert.deepEqual(r,{trunc:false,read:false,rpc:false});
    await db.exec('SET ROLE '+role);
    try { await fails(()=>rpc('start_linkedin_send',randomUUID(),0),'permission denied'); }
    finally { await db.exec('RESET ROLE'); }
  });
  await db.exec('SET ROLE service_role');
  await check('service_role cannot write archives or private context',async()=>{
    await fails(()=>db.exec('DELETE FROM public.linkedin_publication_events'),'permission denied');
    await fails(()=>db.exec('SELECT * FROM lbmedia_linkedin_private.write_context'),'permission denied');
    await fails(()=>db.exec('TRUNCATE public.publications'),'permission denied');
  });
  await check('RPCs fail closed until explicit activation',async()=>{
    await fails(()=>rpc('reserve_linkedin_attempt',ids.ready,0,randomUUID(),'manual',null,actor),'LI_DISABLED');
  });
  await db.exec('RESET ROLE');
  await db.exec(await fs.readFile(new URL('../operations/activate_linkedin.sql',import.meta.url),'utf8'));
  await db.exec('SET ROLE service_role');
  const fbBefore=await one('SELECT to_jsonb(p) AS value FROM public.publications p WHERE id=$1',[ids.facebook]);
  const resetRequest=randomUUID();
  await check('reset requires explicit deletion declaration',async()=>{
    await fails(()=>rpc('reset_linkedin_after_declared_deletion',ids.legacy,0,resetRequest,actor,false),'LI_CONFIRMATION_REQUIRED');
  });
  await check('reset retains editorial values and leaves sibling support unchanged',async()=>{
    const r=await rpc('reset_linkedin_after_declared_deletion',ids.legacy,0,resetRequest,actor,true);
    assert.equal(r.publication.status,'draft');assert.equal(r.publication.linkedin_revision,1);
    assert.equal(r.publication.published_at,null);assert.equal(r.publication.published_url,null);
    for(const [k,v]of Object.entries({content:'Original content',brief:'Original brief',
      image_url:'https://example.invalid/shared.png',image_alt:'Original ALT',hashtags:'#test',link_url:'https://example.invalid/link'}))assert.equal(r.publication[k],v);
    assert.equal(r.event.deletion_declared,true);assert.equal(r.event.deletion_api_verified,false);
    assert.deepEqual(await one('SELECT to_jsonb(p) AS value FROM public.publications p WHERE id=$1',[ids.facebook]),fbBefore);
  });
  await check('reset replay is idempotent and divergent replay is refused',async()=>{
    assert.equal((await rpc('reset_linkedin_after_declared_deletion',ids.legacy,0,resetRequest,actor,true)).changed,false);
    await fails(()=>rpc('reset_linkedin_after_declared_deletion',ids.legacy,1,resetRequest,actor,true),'LI_IDEMPOTENCY_CONFLICT');
  });
  await check('historical shared image cannot change after reset',async()=>{
    await fails(()=>rpc('edit_linkedin_publication',ids.legacy,1,{image_url:'https://example.invalid/new.png'}),'LI_SHARED_VISUAL_RPC_REQUIRED');
    await fails(()=>db.query('UPDATE public.publications SET image_url=$1 WHERE id=$2',['https://example.invalid/new.png',ids.facebook]),'LI_VISUAL_LOCKED');
  });
  await check('ordinary direct and news cascade deletion preserve all archives',async()=>{
    const n=(await one('SELECT count(*)::int AS n FROM public.linkedin_publication_events')).n;
    await db.query('DELETE FROM public.publications WHERE id=$1',[ids.legacy]);
    await db.query('DELETE FROM public.news WHERE id=$1',[news]);
    assert.equal((await one('SELECT count(*)::int AS n FROM public.linkedin_publication_events')).n,n);
    assert.equal((await one('SELECT count(*)::int AS n FROM public.linkedin_visual_locks')).n,2);
  });
  await check('direct legacy application UPDATE is rejected after phase 2',async()=>{
    await fails(()=>db.query("UPDATE public.publications SET status='published' WHERE id=$1",[ids.ready]),'LI_RPC_REQUIRED');
  });
  const request=randomUUID();let attempt;
  await check('one reservation per publication and replay is idempotent',async()=>{
    const r=await rpc('reserve_linkedin_attempt',ids.ready,0,request,'manual',null,actor);attempt=r.attempt;
    assert.equal(r.created,true);
    assert.equal((await rpc('reserve_linkedin_attempt',ids.ready,0,request,'manual',null,actor)).created,false);
    await fails(()=>rpc('reserve_linkedin_attempt',ids.ready,0,randomUUID(),'manual',null,actor),'LI_ATTEMPT_IN_PROGRESS');
    await fails(()=>rpc('reserve_linkedin_attempt',ids.ready,1,request,'manual',null,actor),'LI_IDEMPOTENCY_CONFLICT');
  });
  await check('reservation blocks editing and deletion',async()=>{
    await fails(()=>rpc('edit_linkedin_publication',ids.ready,0,{content:'Racing content'}),'LI_ATTEMPT_IN_PROGRESS');
    await fails(()=>db.query('DELETE FROM public.publications WHERE id=$1',[ids.ready]),'LI_ATTEMPT_BLOCKS_DELETE');
  });
  await check('send authorization is granted exactly once',async()=>{
    assert.equal((await rpc('start_linkedin_send',attempt.id,0)).may_send,true);
    assert.equal((await rpc('start_linkedin_send',attempt.id,0)).may_send,false);
  });
  await check('finalization is conditioned on attempt/revision',async()=>{
    await fails(()=>rpc('finish_linkedin_attempt',attempt.id,9,'succeeded',null,null),'LI_STALE_ATTEMPT');
    const r=await rpc('finish_linkedin_attempt',attempt.id,0,'succeeded','urn:li:share:12345',null);
    assert.equal(r.publication.status,'published');assert.equal(r.publication.linkedin_revision,1);
    assert.equal((await rpc('finish_linkedin_attempt',attempt.id,0,'succeeded','urn:li:share:12345',null)).changed,false);
    await fails(()=>rpc('finish_linkedin_attempt',attempt.id,0,'succeeded','urn:li:share:999',null),'LI_FINALIZATION_CONFLICT');
  });
  await check('publication can reset, edit and validate before a NEW send',async()=>{
    await rpc('reset_linkedin_after_declared_deletion',ids.ready,1,randomUUID(),actor,true);
    const p=await rpc('edit_linkedin_publication',ids.ready,2,{content:'Corrected',status:'ready'});
    assert.equal(p.linkedin_revision,3);assert.equal(p.content,'Corrected');
    await fails(()=>rpc('reserve_linkedin_attempt',ids.ready,1,randomUUID(),'manual',null,actor),'LI_STALE_REVISION');
  });
  let uncertain;
  await check('ambiguous outcome retains blocking reservation with sanitized error',async()=>{
    uncertain=(await rpc('reserve_linkedin_attempt',ids.uncertain,0,randomUUID(),'manual',null,actor)).attempt;
    await rpc('start_linkedin_send',uncertain.id,0);
    await fails(()=>rpc('finish_linkedin_attempt',uncertain.id,0,'rejected',null,'network_uncertain'),'LI_INVALID_ERROR_CLASSIFICATION');
    await fails(()=>rpc('finish_linkedin_attempt',uncertain.id,0,'rejected',null,'preparation_failed'),'LI_SEND_ALREADY_STARTED');
    const r=await rpc('finish_linkedin_attempt',uncertain.id,0,'uncertain',null,'network_uncertain');
    assert.equal(r.attempt.state,'uncertain');assert.match(r.attempt.error_message,/Vérification manuelle/);
    await fails(()=>rpc('reserve_linkedin_attempt',ids.uncertain,1,randomUUID(),'manual',null,actor),'LI_NOT_READY');
    await fails(()=>rpc('edit_linkedin_publication',ids.uncertain,1,{status:'ready'}),'LI_ATTEMPT_IN_PROGRESS');
    await fails(()=>rpc('finish_linkedin_attempt',uncertain.id,0,'succeeded','urn:li:share:5',null),'LI_MANUAL_RESOLUTION_REQUIRED');
    await fails(()=>rpc('finish_linkedin_attempt',uncertain.id,0,'uncertain',null,'secret-untrusted-text'),'LI_INVALID_ERROR_CODE');
  });
  await check('manual resolution is explicit, audited and idempotent',async()=>{
    const req=randomUUID();
    await fails(()=>rpc('resolve_linkedin_attempt',uncertain.id,1,req,actor,'not_published',false,null),'LI_MANUAL_CONFIRMATION_REQUIRED');
    await fails(()=>rpc('resolve_linkedin_attempt',uncertain.id,1,req,actor,'not_published',true,null),'LI_WORKER_STOP_CONFIRMATION_REQUIRED');
    const r=await rpc('resolve_linkedin_attempt',uncertain.id,1,req,actor,'not_published',true,null,true);
    assert.equal(r.event.event_type,'uncertainty_resolved');assert.equal(r.publication.status,'failed');
    assert.equal((await rpc('resolve_linkedin_attempt',uncertain.id,1,req,actor,'not_published',true,null,true)).changed,false);
  });
  await check('scheduler rejects obsolete schedule AND revision',async()=>{
    await fails(()=>rpc('reserve_linkedin_attempt',ids.scheduled,0,randomUUID(),'scheduler','2026-01-02T00:00:00Z',null),'LI_STALE_SCHEDULE');
    await rpc('edit_linkedin_publication',ids.scheduled,0,{scheduled_at:'2026-01-03T00:00:00Z'});
    await fails(()=>rpc('reserve_linkedin_attempt',ids.scheduled,0,randomUUID(),'scheduler','2026-01-01T10:00:00Z',null),'LI_STALE_REVISION');
    const a=(await rpc('reserve_linkedin_attempt',ids.scheduled,1,randomUUID(),'scheduler','2026-01-03T00:00:00Z',null)).attempt;
    const r=await rpc('finish_linkedin_attempt',a.id,1,'rejected',null,'preparation_failed');
    assert.equal(r.publication.status,'failed');
  });
  await check('group image update is atomic and protects revisions',async()=>{
    await fails(()=>rpc('update_linkedin_shared_visual',ids.visualFacebook,{},'https://example.invalid/a.png','ALT'),'LI_STALE_REVISION');
    const r=await rpc('update_linkedin_shared_visual',ids.visualFacebook,{[ids.visualLinkedin]:0},'https://example.invalid/a.png','ALT');
    assert.equal(r.length,2);assert.ok(r.every(p=>p.image_url==='https://example.invalid/a.png'));
    await fails(()=>rpc('update_linkedin_shared_visual',ids.visualFacebook,{[ids.visualLinkedin]:0},'https://example.invalid/b.png','ALT'),'LI_STALE_REVISION');
    assert.equal((await one('SELECT image_url FROM public.publications WHERE id=$1',[ids.visualFacebook])).image_url,'https://example.invalid/a.png');
  });
  await check('private helpers are not executable by service_role',async()=>{
    await fails(()=>db.exec('SELECT lbmedia_linkedin_private.lock_writes()'),'permission denied');
  });
  await check('manual presence resolution preserves unknown send date and supports reset',async()=>{
    const id=randomUUID();
    await db.query("INSERT INTO public.publications(id,channel,content) VALUES($1,'linkedin','Fictional')",[id]);
    await rpc('edit_linkedin_publication',id,0,{status:'ready'});
    const a=(await rpc('reserve_linkedin_attempt',id,1,randomUUID(),'manual',null,actor)).attempt;
    await rpc('start_linkedin_send',a.id,1);
    await rpc('finish_linkedin_attempt',a.id,1,'uncertain',null,'response_uncertain');
    const r=await rpc('resolve_linkedin_attempt',a.id,2,randomUUID(),actor,'published',true,'urn:li:share:6789',true);
    assert.equal(r.publication.status,'published');assert.equal(r.publication.published_at,null);
    const reset=await rpc('reset_linkedin_after_declared_deletion',id,3,randomUUID(),actor,true);
    assert.equal(reset.event.attempt_id,a.id);assert.equal(reset.publication.status,'draft');
  });
  await check('pause blocks new sends but permits in-flight finalization',async()=>{
    const a=(await rpc('reserve_linkedin_attempt',ids.preparation,0,randomUUID(),'manual',null,actor)).attempt;
    await rpc('start_linkedin_send',a.id,0);
    await db.exec('RESET ROLE');
    await db.exec(await fs.readFile(new URL('../operations/pause_linkedin.sql',import.meta.url),'utf8'));
    await db.exec('SET ROLE service_role');
    await fails(()=>rpc('reserve_linkedin_attempt',ids.ready,3,randomUUID(),'manual',null,actor),'LI_DISABLED');
    assert.equal((await rpc('finish_linkedin_attempt',a.id,0,'succeeded',null,null)).publication.status,'published');
  });
  await check('actionable preparation diagnostics persist only whitelisted safe reasons',async()=>{
    await db.exec('RESET ROLE');await db.exec('UPDATE lbmedia_linkedin_private.control SET enabled=true');await db.exec('SET ROLE service_role');
    const id=randomUUID();await db.query("INSERT INTO public.publications(id,channel,content) VALUES($1,'linkedin','Fictional')",[id]);
    await rpc('edit_linkedin_publication',id,0,{status:'ready'});
    const a=(await rpc('reserve_linkedin_attempt',id,1,randomUUID(),'manual',null,actor)).attempt;
    await fails(()=>rpc('finish_linkedin_attempt',a.id,1,'rejected',null,'preparation_failed',null,'untrusted fake secret'),'LI_INVALID_PREPARATION_REASON');
    const result=await rpc('finish_linkedin_attempt',a.id,1,'rejected',null,'preparation_failed',null,'connection_expired');
    assert.match(result.attempt.error_message,/Reconnecte LinkedIn/);
  });
  await check('provider HTTP status produces actionable sanitized diagnostics',async()=>{
    const id=randomUUID();await db.query("INSERT INTO public.publications(id,channel,content) VALUES($1,'linkedin','Fictional')",[id]);
    await rpc('edit_linkedin_publication',id,0,{status:'ready'});
    const a=(await rpc('reserve_linkedin_attempt',id,1,randomUUID(),'manual',null,actor)).attempt;
    await rpc('start_linkedin_send',a.id,1);
    await fails(()=>rpc('finish_linkedin_attempt',a.id,1,'rejected',null,'linkedin_refused',500,null),'LI_INVALID_ERROR_CLASSIFICATION');
    const result=await rpc('finish_linkedin_attempt',a.id,1,'rejected',null,'linkedin_refused',403,null);
    assert.match(result.attempt.error_message,/HTTP 403/);assert.match(result.attempt.error_message,/autorisations/);
  });
  if(native) {
    await db.exec('RESET ROLE');
    await db.exec('UPDATE lbmedia_linkedin_private.control SET enabled=true');
    const { runConcurrencyChecks } = await import('./linkedin-concurrency.mjs');
    await runConcurrencyChecks({ Client, database:nativeDatabase, admin:nativeClient, baseline:nativeBaseline, fixtureSchema });
  }
  const { followupChecks } = await import('./linkedin-followups-sql.mjs');
  await followupChecks({db, rpc, one, actor, check, fails, Client, database:nativeDatabase});
  console.log(`RESULT: ${checks} groups passed in isolated PostgreSQL. No production connection or publication.`);
} catch (error) {
  console.error('FAIL', error.message, error.where ?? '');
  process.exitCode = 1;
} finally {
  await db.close();
  if(nativeAdmin){await nativeAdmin.query(`DROP DATABASE ${nativeDatabase}`);await nativeAdmin.end();}
}
