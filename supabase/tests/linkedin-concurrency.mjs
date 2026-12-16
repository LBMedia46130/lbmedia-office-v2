import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

export async function runConcurrencyChecks({Client,database,admin,baseline,fixtureSchema}) {
  assert.match(database,/^lbmedia_linkedin_test_\d+$/);
  const a=new Client({host:'127.0.0.1',port:55479,user:'postgres',database});
  const b=new Client({host:'127.0.0.1',port:55479,user:'postgres',database});
  await a.connect();await b.connect();
  const call=(client,name,args)=>client.query(`SELECT public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) AS value`,args).then(r=>r.rows[0].value);
  const actor=randomUUID();
  async function seed(channel='linkedin',status='ready') {
    const id=randomUUID();await admin.query("INSERT INTO public.publications(id,channel,content) VALUES($1,$2,'Fictional concurrent content')",[id,channel]);
    if(channel==='linkedin')await call(a,'edit_linkedin_publication',[id,0,{status}]);return id;
  }
  const metrics={engine:(await admin.query('SHOW server_version')).rows[0].server_version,real_connections:2,baseline_without_guards:baseline,checks:[]};
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  async function waitForAdvisory(pid) {
    const end=Date.now()+3000;
    while(Date.now()<end){const r=await admin.query('SELECT wait_event FROM pg_stat_activity WHERE pid=$1',[pid]);if(r.rows[0]?.wait_event==='advisory')return;await wait(10);}
    throw Error('Expected real advisory-lock contention was not observed');
  }
  try {
    await a.query('SET ROLE service_role');await b.query('SET ROLE service_role');
    const pid=(await b.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const id=await seed();
    await a.query('BEGIN');
    const attempt=(await call(a,'reserve_linkedin_attempt',[id,1,randomUUID(),'manual',null,actor])).attempt;
    const started=performance.now();
    const competing=call(b,'reserve_linkedin_attempt',[id,1,randomUUID(),'manual',null,actor]).then(()=>({ok:true}),error=>({ok:false,error}));
    await waitForAdvisory(pid);await wait(150);await a.query('COMMIT');
    const result=await competing;
    assert.equal(result.ok,false);assert.match(result.error.message,/LI_ATTEMPT_IN_PROGRESS/);
    metrics.reservation_wait_ms=Number((performance.now()-started).toFixed(2));
    metrics.checks.push('two independent sessions: exactly one reservation committed');
    const starts=await Promise.all([call(a,'start_linkedin_send',[attempt.id,1]),call(b,'start_linkedin_send',[attempt.id,1])]);
    assert.equal(starts.filter(result=>result.may_send).length,1);
    metrics.checks.push('two independent sessions: exactly one authorization to issue the external POST');
    const post=await seed('facebook');const t=performance.now();
    await b.query("UPDATE public.publications SET title='Fictional independent edit' WHERE id=$1",[post]);
    metrics.edit_during_external_phase_ms=Number((performance.now()-t).toFixed(2));
    metrics.checks.push('unrelated support remains writable while LinkedIn is sending outside SQL');
    await assert.rejects(()=>call(b,'edit_linkedin_publication',[id,1,{content:'Racing change'}]),/LI_ATTEMPT_IN_PROGRESS/);
    await call(a,'finish_linkedin_attempt',[attempt.id,1,'succeeded','urn:li:share:111',null]);
    metrics.checks.push('competing editor cannot change reserved snapshot');

    const deletionId=await seed();await a.query('BEGIN');
    const deletionAttempt=(await call(a,'reserve_linkedin_attempt',[deletionId,1,randomUUID(),'manual',null,actor])).attempt;
    const deleting=b.query('DELETE FROM public.publications WHERE id=$1',[deletionId]).then(()=>({ok:true}),error=>({ok:false,error}));
    await waitForAdvisory(pid);await a.query('COMMIT');
    const deletion=await deleting;assert.equal(deletion.ok,false);assert.match(deletion.error.message,/LI_ATTEMPT_BLOCKS_DELETE/);
    await call(a,'finish_linkedin_attempt',[deletionAttempt.id,1,'rejected',null,'preparation_failed']);
    metrics.checks.push('delete waiting before statement observes newly committed reservation');

    const staleId=await seed();
    await call(a,'edit_linkedin_publication',[staleId,1,{status:'scheduled',scheduled_at:'2026-01-01T10:00:00Z'}]);
    const selected=(await a.query('SELECT linkedin_revision,scheduled_at FROM public.publications WHERE id=$1',[staleId])).rows[0];
    await call(b,'edit_linkedin_publication',[staleId,2,{scheduled_at:'2026-01-02T10:00:00Z'}]);
    await assert.rejects(()=>call(a,'reserve_linkedin_attempt',[staleId,Number(selected.linkedin_revision),randomUUID(),'scheduler',selected.scheduled_at,null]),/LI_STALE_REVISION/);
    metrics.checks.push('real scheduler selection becomes stale after another session reschedules');

    const times=[];
    for(let i=0;i<30;i++){const start=performance.now();await b.query('UPDATE public.publications SET title=$1 WHERE id=$2',['Fictional '+i,post]);times.push(performance.now()-start);}
    times.sort((x,y)=>x-y);metrics.uncontended_edit_p50_ms=Number(times[15].toFixed(2));metrics.uncontended_edit_p95_ms=Number(times[28].toFixed(2));
    await a.query('BEGIN');await a.query('UPDATE public.publications SET title=$1 WHERE id=$2',['Fictional held transaction',post]);
    const held=performance.now();const writing=b.query('UPDATE public.publications SET title=$1 WHERE id=$2',['Fictional queued edit',post]);
    await waitForAdvisory(pid);await wait(150);await a.query('COMMIT');await writing;
    metrics.edit_with_150ms_held_transaction_ms=Number((performance.now()-held).toFixed(2));
    metrics.checks.push('mutex contention measured with real transactions');
    await a.query('BEGIN');await a.query('UPDATE public.publications SET title=$1 WHERE id=$2',['Fictional timeout holder',post]);
    const timeoutStart=performance.now();
    await assert.rejects(()=>b.query('UPDATE public.publications SET title=$1 WHERE id=$2',['Fictional blocked',post]),e=>e.code==='55P03');
    metrics.bounded_lock_timeout_ms=Number((performance.now()-timeoutStart).toFixed(2));
    await a.query('ROLLBACK');
    metrics.checks.push('contended writes fail safely after bounded lock timeout');
    // Logical snapshot/restore of fictitious data; not a production pg_dump.
    const restoredDatabase=database+'_restored';
    const backupDir=await fs.mkdtemp(path.join(os.tmpdir(),'lbmedia-linkedin-backup-'));
    const backupFile=path.join(backupDir,'fictional.json');
    const digest=async client=>(await client.query(`SELECT jsonb_build_object(
      'publications',(SELECT md5(coalesce(jsonb_agg(to_jsonb(p) ORDER BY id)::text,'[]')) FROM public.publications p),
      'attempts',(SELECT md5(coalesce(jsonb_agg(to_jsonb(a) ORDER BY id)::text,'[]')) FROM public.linkedin_publication_attempts a),
      'events',(SELECT md5(coalesce(jsonb_agg(to_jsonb(e) ORDER BY id)::text,'[]')) FROM public.linkedin_publication_events e),
      'visuals',(SELECT md5(coalesce(jsonb_agg(to_jsonb(v) ORDER BY scope_kind,scope_id)::text,'[]')) FROM public.linkedin_visual_locks v)
    ) AS value`)).rows[0].value;
    const expected=await digest(admin);
    let restored;
    try {
      const tables=['news','publications','linkedin_publication_attempts','linkedin_publication_events','linkedin_visual_locks'];
      const snapshot={};for(const table of tables)snapshot[table]=(await admin.query('SELECT to_jsonb(t) AS value FROM public.'+table+' t')).rows.map(row=>row.value);
      await fs.writeFile(backupFile,JSON.stringify(snapshot));
      await admin.query(`CREATE DATABASE ${restoredDatabase}`);
      restored=new Client({host:'127.0.0.1',port:55479,user:'postgres',database:restoredDatabase});await restored.connect();
      await restored.query(fixtureSchema);
      for(const file of ['202612010000_linkedin_prerequisites.sql','202612010001_linkedin_foundation.sql'])
        await restored.query(await fs.readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));
      const data=JSON.parse(await fs.readFile(backupFile,'utf8'));
      for(const table of tables)for(const row of data[table])
        await restored.query('INSERT INTO public.'+table+' SELECT * FROM jsonb_populate_record(NULL::public.'+table+',$1)',[JSON.stringify(row)]);
      for(const file of ['202612010002_linkedin_transactions.sql','202612010003_linkedin_legacy.sql'])
        await restored.query(await fs.readFile(new URL('../migrations/'+file,import.meta.url),'utf8'));
      assert.deepEqual(await digest(restored),expected);
      metrics.backup_restore_verified=true;
      metrics.checks.push('logical snapshot/restore of fictitious data preserves publications, attempts, events and visuals');
    } finally {
      if(restored)await restored.end();
      await admin.query(`DROP DATABASE IF EXISTS ${restoredDatabase}`);
      await fs.unlink(backupFile).catch(()=>{});await fs.rmdir(backupDir);
    }
    if (process.env.LBMEDIA_WRITE_METRICS !== '0') await fs.writeFile(new URL('./NATIVE_RESULTS.json',import.meta.url),JSON.stringify(metrics,null,2)+'\n');
    console.log('REAL MULTI-CONNECTION CHECKS',JSON.stringify(metrics));
  } finally {await a.query('ROLLBACK');await b.query('ROLLBACK');await a.end();await b.end();}
}
