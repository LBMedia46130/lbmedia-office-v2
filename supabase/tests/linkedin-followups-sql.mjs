import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";

export async function followupChecks({db, rpc, one, actor, check, fails, Client, database}) {
  await db.exec("RESET ROLE");
  const policies = () => db.query("SELECT * FROM pg_policies WHERE tablename='publications'");
  const before = (await policies()).rows;
  await db.exec(await fs.readFile(new URL("../migrations/20261216130000_linkedin_followups.sql", import.meta.url), "utf8"));
  assert.deepEqual((await policies()).rows, before);
  const news = randomUUID(), root = randomUUID(), child = randomUUID(), second = randomUUID();
  const url = "https://example.invalid/maintenance/";
  const create = "INSERT INTO publications(id,source_publication_id,channel,content,link_url,image_url) VALUES($1,$2,'linkedin','Sauvegardes',$3,'visuel')";
  await db.exec("SET ROLE service_role");
  await db.query("INSERT INTO news(id,title) VALUES($1,'Maintenance du site internet')",[news]);
  await db.query("INSERT INTO publications(id,news_id,channel,content,image_url) VALUES($1,$2,'linkedin','Maintenance','visuel')",[root,news]);
  await fails(()=>db.query(create,[child,root,url]),"LI_INVALID_SOURCE");
  await rpc("edit_linkedin_publication",root,0,{status:"ready"});
  const publish = async (id,revision,source,date,external) => {
    const a=(await rpc("reserve_linkedin_attempt",id,revision,randomUUID(),source,date,source==="manual"?actor:null)).attempt;
    await rpc("start_linkedin_send",a.id,revision);
    return rpc("finish_linkedin_attempt",a.id,revision,"succeeded","urn:li:share:"+external,null);
  };
  await publish(root,1,"manual",null,91000);
  const original = () => one(`SELECT to_jsonb(p) AS post,
    (SELECT jsonb_agg(a ORDER BY a.id) FROM linkedin_publication_attempts a WHERE a.publication_id=p.id) AS attempts,
    (SELECT jsonb_agg(e ORDER BY e.id) FROM linkedin_publication_events e WHERE e.publication_id=p.id) AS events
    FROM publications p WHERE p.id=$1`,[root]);
  const frozen = await original();
  await check("12B • RLS, unicité, création concurrente et rattachement immuable",async()=>{
    assert.equal((await one("SELECT relrowsecurity FROM pg_class WHERE oid='public.publications'::regclass")).relrowsecurity,true);
    for(const role of ["anon","authenticated"]){
      await db.exec("RESET ROLE; SET ROLE "+role);
      await fails(()=>db.query(create,[child,root,url]));
    }
    await db.exec("RESET ROLE; SET ROLE service_role");
    await fails(()=>db.query("INSERT INTO publications(news_id,channel) VALUES($1,'linkedin')",[news]));
    if(Client){
      const other=new Client({host:"127.0.0.1",port:55479,user:"postgres",database});
      await other.connect();
      try{
        await other.query("SET ROLE service_role");
        const r=await Promise.allSettled([db.query(create,[child,root,url]),other.query(create,[child,root,url])]);
        assert.equal(r.filter(x=>x.status==="fulfilled").length,1);
        assert.equal(r.find(x=>x.status==="rejected").reason.code,"23505");
      }finally{await other.end();}
    }else await db.query(create,[child,root,url]);
    await db.query(create,[second,root,url]);
    await fails(()=>db.query("UPDATE publications SET source_publication_id=NULL WHERE id=$1",[child]),"LI_SOURCE_IMMUTABLE");
    await fails(()=>db.query("DELETE FROM news WHERE id=$1",[news]),"publications_source_fk");
    await fails(()=>db.query("DELETE FROM publications WHERE id=$1",[root]),"publications_source_fk");
  });
  await check("12B • déplacement, annulation et historiques indépendants",async()=>{
    const schedule = "2026-03-10T09:00:00Z";
    const edit = (revision,status,scheduled_at=null)=>rpc("edit_linkedin_publication",child,revision,{status,scheduled_at});
    await edit(0,"ready");
    await edit(1,"scheduled","2026-03-09T08:00:00Z");
    await edit(2,"scheduled",schedule);
    await edit(3,"ready");
    await fails(()=>rpc("reserve_linkedin_attempt",child,3,randomUUID(),"scheduler",schedule,null),"LI_STALE_REVISION");
    await edit(4,"scheduled",schedule);
    await publish(child,5,"scheduler",schedule,91001);
    await fails(()=>db.query(create,[randomUUID(),child,url]),"LI_INVALID_SOURCE");
    await rpc("edit_linkedin_publication",second,0,{status:"ready"});
    await publish(second,1,"manual",null,91002);
    assert.deepEqual(await original(),frozen);
    for(const id of [child,second]) assert.equal((await one("SELECT count(*)::int AS n FROM linkedin_publication_attempts WHERE publication_id=$1 AND state='succeeded'",[id])).n,1);
  });
}
