import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { testLoader } from "./load-ts.mjs";

const link = "https://example.invalid/maintenance/";
const root = randomUUID(), newsId = randomUUID(), draftId = randomUUID();
const title = "Site internet professionnel : pourquoi la maintenance ne doit pas être négligée";
const snapshot = { content: "Contenu réellement diffusé", image_url: "visuel", image_alt: "Maintenance" };
const original = Object.freeze({ id: root, channel: "linkedin", status: "published", linkedin_revision: 8,
  news_id: newsId, news: { title }, content: "Copie locale", link_url: null });
const draft = { id: draftId, channel: "linkedin", status: "ready", content: "Sauvegardes", source_publication_id:root,
  link_url:link, linkedin_revision:1 };
const ctx = { params:Promise.resolve({id:root}) };

function fixture({ authorized=true, online=true, image=false, lostResponse=false }={}) {
  const calls=[], sends=[], rpc=[], uploads=[];
  const rows = [original, draft, { channel:"website",news_id:newsId,status:"published",content:"Article WordPress" }];
  const admin={from(table){
    let result=table==="publications"?rows:table==="linkedin_connection"?[{organization_urn:"org",access_token:"mock"}]:
      [{publication_id:root,state:"succeeded",snapshot}];
    return { select(){return this},eq(k,v){result=result.filter(row=>row[k]===v);return this},order(){return this},
      limit(){return this}, maybeSingle(){return {data:result[0]}}, then(ok){ok({data:result})},
      insert(row){if(rows.some(p=>p.id===row.id))return {error:{code:"23505"}}; rows.push(row);if(lostResponse)throw Error("Réponse perdue");return {}},
    };
  }};
  const load=testLoader({
    "@/lib/supabase-admin":{supabaseAdmin:admin},
    "@/lib/linkedin-auth":{linkedInActor:async()=>authorized?{source:"manual"}:null},
    "@/lib/lbmedia-context":{getLbmediaContext:()=>"Contexte"},
    "@/lib/wordpress-article-link":{getWordPressArticleLink:async id=>{assert.equal(id,newsId);return {kind:"public",url:link}}},
    "@/lib/linkedin-workflow":{linkedInMode:()=>"transactional",assertLinkedInAvailable:async()=>{},
      LinkedInWorkflowError:class extends Error{},linkedInRpc:async(name,args)=>{
        rpc.push({name,args});
        if(name==="reserve_linkedin_attempt")return {attempt:{id:"attempt",state:"reserved",snapshot:{...draft,image_url:image?"visuel":null}}};
        if(name==="start_linkedin_send")return {may_send:true};
        return {publication:{status:"published"}};
      }},
    openai:class { responses={create:async payload=>{calls.push(payload);return {output_text:"Nouvel angle "+link}}} },
  },{process:{env:{WORDPRESS_URL:"https://example.invalid"}},fetch:async(url,options)=>{
    if(url===link){assert.equal(options.redirect,"error");return new Response("Article",{status:online?200:404,headers:{"content-type":"text/html"}})}
    assert.equal(url,"https://api.linkedin.com/rest/posts");
    sends.push(JSON.parse(options.body));
    return new Response(null,{status:201,headers:{"x-restli-id":"urn:li:share:100"}});
  }});
  const route=load("app/api/publications/[id]/follow-ups/route.ts");
  const post=body=>route.POST(new Request(link,{method:"POST",body:JSON.stringify({revision:8,...body})}),ctx);
  const publish=source=>load("lib/linkedin-publish.ts").publishTransactionalLinkedIn(
    new Request(link,{method:"POST",body:JSON.stringify({request_id:randomUUID(),revision:1,scheduled_at:"2026-01-01T10:00:00Z"})}),
    draftId,{source,userId:source==="manual"?randomUUID():null},async data=>{uploads.push(data.imageUrl);return "urn:li:image:100"});
  return {post,rows,calls,rpc,sends,uploads,publish,load};
}

test("Maintenance • sources éditoriales, lien unique, brouillon rejouable et photo diffusée",async()=>{
  const f=fixture();
  const proposal=await (await f.post({action:"generate",instructions:"Angle sécurité"})).json();
  assert.equal(proposal.content,"Nouvel angle");
  assert.equal(proposal.link,link);
  assert.equal(f.calls[0].model,f.load("lib/openai-models.ts").openAIModels.editorial);
  for(const s of [title,"Article WordPress",snapshot.content,"Sauvegardes","Angle sécurité"])assert.ok(f.calls[0].input.includes(s));
  const body={action:"save",requestId:randomUUID(),content:"Texte corrigé",link};
  const results=await Promise.all([f.post(body),f.post(body),f.post(body)]);
  for(const r of results)assert.equal((await r.json()).id,body.requestId);
  assert.equal(f.rows.length,4);
  const saved=f.rows.at(-1);
  assert.equal(saved.source_publication_id,root);
  assert.equal(saved.status,"draft");
  assert.equal(saved.content,body.content);
  assert.equal(saved.image_url,snapshot.image_url);
  assert.equal(saved.image_alt,snapshot.image_alt);
  assert.equal(saved.news_id,null);
  assert.equal(saved.group_id,null);
  assert.equal((await f.post({...body,content:"Autre"})).status,409);
  assert.equal((await f.post({...body,content:link})).status,400);
  assert.equal((await f.post({action:"generate",revision:7})).status,409);
  assert.equal((await fixture({authorized:false}).post(body)).status,401);
  assert.equal(f.calls.length,1);
});

test("Réponse perdue après insertion • une seule relance après reprise",async()=>{
  const f=fixture({lostResponse:true});
  const body={action:"save",requestId:randomUUID(),content:"Après reprise",link};
  assert.equal((await f.post(body)).status,503);
  assert.equal((await (await f.post(body)).json()).id,body.requestId);
  assert.equal(f.rows.filter(row=>row.id===body.requestId).length,1);
});

for(const mode of ["manual","scheduler"])for(const image of [true,false]){
  test("Relance "+mode+" • visuel "+image+" • contrôle du lien avant réservation",async()=>{
    const failed=fixture({online:false,image});
    assert.equal((await failed.publish(mode)).status,409);
    assert.equal(failed.rpc.length,0);
    const ok=fixture({image});
    assert.equal((await ok.publish(mode)).status,200);
    assert.equal(ok.sends.length,1);
    assert.equal(ok.sends[0].commentary,"Sauvegardes\n\n"+link);
    assert.equal(ok.uploads.length,Number(image));
    assert.equal(ok.rpc[0].args.p_publication_id,draftId);
  });
}

test("Paris • hiver, été, heures sautées et doublées",()=>{
  const {parisInstant,parisInput}=testLoader()("lib/linkedin-paris.ts");
  assert.equal(parisInstant("2027-01-10T10:00"),"2027-01-10T09:00:00.000Z");
  assert.equal(parisInstant("2027-07-10T10:00"),"2027-07-10T08:00:00.000Z");
  assert.equal(parisInput("2027-07-10T08:00:00Z"),"2027-07-10T10:00");
  for(const date of ["2027-03-28T02:30","2027-10-31T02:30"])assert.throws(()=>parisInstant(date));
});
