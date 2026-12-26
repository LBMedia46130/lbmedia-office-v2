import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {testLoader} from './load-ts.mjs';
const coreLoader=testLoader();
const {deliverLinkedIn}=coreLoader('lib/linkedin-delivery.ts');
const {LinkedInPreparationError}=coreLoader('lib/linkedin-contract.ts');
let checks=0;
const check=async(label,fn)=>{await fn();checks++;console.log('PASS',label)};
const input=()=>({publicationId:randomUUID(),revision:0,requestId:randomUUID(),source:'manual',scheduledAt:null,actorId:randomUUID()});
function fixture({send=async()=>new Response(null,{status:201,headers:{'x-restli-id':'urn:li:share:100'}}),prepare=async()=>({}),startError=false,finishError=false}={}) {
  let state='reserved',posts=0;const calls=[];
  return {calls,get posts(){return posts},deps:{
    rpc:async(name,args)=>{calls.push({name,args});
      if(name==='reserve_linkedin_attempt')return {attempt:{id:'attempt',state,snapshot:{content:'Fictional snapshot',image_url:'https://example.invalid/image.png'}}};
      if(name==='start_linkedin_send'){if(startError)throw Error('Simulated RPC timeout');const won=state==='reserved';if(won)state='sending';return {may_send:won};}
      if(name==='finish_linkedin_attempt'){if(finishError)throw Error('Simulated persistence failure');state=args.p_outcome;return {publication:{id:'publication',status:state==='succeeded'?'published':'failed'}};}
      throw Error('Unexpected RPC');
    },prepare,send:async value=>{posts++;return send(value)}},setState:value=>state=value};
}
await check('double click with the same reservation produces only one remote POST',async()=>{
  const f=fixture();const i=input();await Promise.all([deliverLinkedIn(i,f.deps),deliverLinkedIn(i,f.deps)]);assert.equal(f.posts,1);
});
await check('provider 201 is recorded as success, using the reserved snapshot',async()=>{
  let content;const f=fixture({prepare:async s=>{content=s.content;return {}}});const r=await deliverLinkedIn(input(),f.deps);
  assert.equal(r.success,true);assert.equal(content,'Fictional snapshot');assert.equal(f.calls.at(-1).args.p_outcome,'succeeded');
});
await check('network failure AFTER send start is uncertain and cannot auto-retry',async()=>{
  const f=fixture({send:async()=>{throw Error('Simulated connection reset with fake-token')}});const i=input();
  const r=await deliverLinkedIn(i,f.deps);assert.equal(r.uncertain,true);assert.equal(f.calls.at(-1).args.p_error_code,'network_uncertain');
  await deliverLinkedIn(i,f.deps);assert.equal(f.posts,1);assert.ok(!JSON.stringify(r).includes('fake-token'));
});
await check('timeout is uncertain',async()=>{
  const f=fixture({send:async()=>{throw new DOMException('Simulated timeout','TimeoutError')}});assert.equal((await deliverLinkedIn(input(),f.deps)).uncertain,true);
});
await check('HTTP 5xx is never treated as a definitive refusal',async()=>{
  const f=fixture({send:async()=>new Response('fake-provider-secret',{status:500})});const r=await deliverLinkedIn(input(),f.deps);
  assert.equal(r.uncertain,true);assert.equal(f.calls.at(-1).args.p_outcome,'uncertain');assert.ok(!JSON.stringify(r).includes('fake-provider-secret'));
});
await check('documented validation/authentication refusal is definitive',async()=>{
  const f=fixture({send:async()=>new Response('fake-secret',{status:403})});const r=await deliverLinkedIn(input(),f.deps);
  assert.equal(r.success,false);assert.equal(f.calls.at(-1).args.p_outcome,'rejected');assert.equal(r.uncertain,false);
});
await check('preparation failure cannot issue any publication POST',async()=>{
  const f=fixture({prepare:async()=>{throw Error('fake-token from upload')}});const r=await deliverLinkedIn(input(),f.deps);
  assert.equal(f.posts,0);assert.equal(f.calls.at(-1).args.p_error_code,'preparation_failed');assert.ok(!r.message.includes('fake-token'));
});
await check('start RPC timeout cannot authorize a remote POST',async()=>{
  const f=fixture({startError:true});const r=await deliverLinkedIn(input(),f.deps);assert.equal(f.posts,0);assert.equal(r.blocked,true);
});
await check('successful remote POST plus failed finalization remains blocking',async()=>{
  const f=fixture({finishError:true});const i=input();const r=await deliverLinkedIn(i,f.deps);
  assert.equal(r.uncertain,true);assert.equal(r.blocked,true);await deliverLinkedIn(i,f.deps);assert.equal(f.posts,1);
});
await check('already succeeded attempt cannot cause another POST',async()=>{
  const f=fixture();f.setState('succeeded');assert.equal((await deliverLinkedIn(input(),f.deps)).success,true);assert.equal(f.posts,0);
});
await check('missing revision/request id rejected before all services',async()=>{
  const {publishTransactionalLinkedIn}=testLoader({'@/lib/supabase-admin':{supabaseAdmin:{}},'@/lib/linkedin-workflow':{linkedInRpc(){throw Error('Must not run')}}})('lib/linkedin-publish.ts');
  const response=await publishTransactionalLinkedIn(new Request('https://office.invalid',{method:'POST',body:'null'}),randomUUID(),{source:'manual',userId:randomUUID()},()=>{throw Error('Must not run')});
  assert.equal(response.status,400);
});
await check('paused mode blocks publication route before new-schema or external operations',async()=>{
  const route=testLoader({'@/lib/supabase-admin':{supabaseAdmin:{}},'@/lib/linkedin-auth':{linkedInActor:async()=>({source:'manual',userId:randomUUID()})},
    '@/lib/linkedin-workflow':{linkedInMode:()=> 'paused'},'@/lib/linkedin-publish':{publishTransactionalLinkedIn(){throw Error('Must not run')}}})('app/api/publications/[id]/publish-linkedin/route.ts');
  assert.equal((await route.POST(new Request('https://office.invalid',{method:'POST'}),{params:Promise.resolve({id:randomUUID()})})).status,503);
});
await check('unauthorized reset and resolve fail without database access',async()=>{
  const load=testLoader({'@/lib/supabase-admin':{supabaseAdmin:{}},'@/lib/linkedin-auth':{linkedInActor:async()=>null},'@/lib/linkedin-workflow':{linkedInMode:()=> 'transactional'}});
  for(const name of ['reset-linkedin','resolve-linkedin']){
    const route=load(`app/api/publications/[id]/${name}/route.ts`);
    assert.equal((await route.POST(new Request('https://office.invalid',{method:'POST'}),{params:Promise.resolve({id:randomUUID()})})).status,401);
  }
});
await check('PATCH retains existing behavior for every other channel, even while LinkedIn is paused',async()=>{
  for(const channel of ['facebook','google_business','brevo','website']){
    let updated=null;const row={id:randomUUID(),channel,updated_at:new Date().toISOString(),status:'draft',group_id:null,scheduled_at:null,published_at:null};
    const builder={select(){return this},eq(){return this},update(data){updated=data;return this},maybeSingle:async()=>({data:updated?{...row,...updated}:row,error:null})};
    const route=testLoader({'@/lib/supabase-admin':{supabaseAdmin:{from:()=>builder}},
      '@/lib/linkedin-workflow':{linkedInMode:()=> 'paused',editLinkedIn(){throw Error('Other channel must not use LinkedIn RPC')}}})('app/api/publications/[id]/route.ts');
    const r=await route.PATCH(new Request('https://office.invalid',{method:'PATCH',body:JSON.stringify({content:'Fictional updated text',status:'ready',...(channel==='google_business'?{google_updated_at:row.updated_at}:{})})}),{params:Promise.resolve({id:row.id})});
    assert.equal(r.status,200);assert.equal(updated.content,'Fictional updated text');assert.equal(updated.status,'ready');
  }
});
await check('transactional PATCH cannot mark published or bypass reset',async()=>{
  for(const currentStatus of ['draft','published']){
    const row={id:randomUUID(),channel:'linkedin',status:currentStatus,linkedin_revision:0,scheduled_at:null,published_at:null};
    const builder={select(){return this},eq(){return this},maybeSingle:async()=>({data:row,error:null})};
    const route=testLoader({'@/lib/supabase-admin':{supabaseAdmin:{from:()=>builder}},
      '@/lib/linkedin-workflow':{linkedInMode:()=> 'transactional',editLinkedIn(){throw Error('Must not run')}}})('app/api/publications/[id]/route.ts');
    const r=await route.PATCH(new Request('https://office.invalid',{method:'PATCH',body:JSON.stringify({status:currentStatus==='draft'?'published':'draft',linkedin_revision:0})}),{params:Promise.resolve({id:row.id})});
    assert.equal(r.status,409);
  }
});
await check('legacy/paused history does not query any new-schema table',async()=>{
  for(const mode of ['legacy','paused']){
    const route=testLoader({'@/lib/supabase-admin':{supabaseAdmin:{from(){throw Error('New schema must not be queried')}}},
      '@/lib/linkedin-auth':{linkedInActor:async()=>({source:'manual',userId:randomUUID()})},
      '@/lib/linkedin-workflow':{linkedInMode:()=>mode}})('app/api/publications/[id]/linkedin-history/route.ts');
    assert.equal((await route.GET(new Request('https://office.invalid'),{params:Promise.resolve({id:randomUUID()})})).status,200);
  }
});
await check('paused scheduler keeps LinkedIn scheduled without dispatching or marking failed',async()=>{
  let dispatches=0;const due={id:randomUUID(),channel:'linkedin',scheduled_at:'2026-01-01T10:00:00Z'};
  const builder={select(){return this},eq(){return this},lte(){return this},in(){return this},order:async()=>({data:[due],error:null})};
  const route=testLoader({'@/lib/supabase-admin':{supabaseAdmin:{from:()=>builder}},
    '@/app/api/publications/[id]/publish-linkedin/route':{POST:async()=>{dispatches++;throw Error('Must not dispatch')}},
    '@/lib/linkedin-workflow':{linkedInMode:()=> 'paused'}},{process:{env:{CRON_SECRET:'fictional-secret'}}})('app/api/scheduler/publish-due/route.ts');
  const r=await route.GET(new Request('https://untrusted.invalid/api/scheduler/publish-due',{headers:{authorization:'Bearer fictional-secret'}}));
  assert.equal((await r.json()).blocked,1);assert.equal(dispatches,0);
});
await check('transactional scheduler uses stable request id and internal destination, without generic failure writes',async()=>{
  const sent=[];const due={id:randomUUID(),channel:'linkedin',linkedin_revision:2,scheduled_at:'2026-01-01T10:00:00Z'};
  const builder={select(){return this},eq(){return this},lte(){return this},in(){return this},order:async()=>({data:[due],error:null})};
  const route=testLoader({'@/lib/supabase-admin':{supabaseAdmin:{from:()=>builder}},
    '@/app/api/publications/[id]/publish-linkedin/route':{POST:async request=>{
      assert.equal(new URL(request.url).origin,'http://localhost');sent.push(await request.json());
      return Response.json({success:false,blocked:true,message:'Résultat fictif incertain'},{status:409});
    }},'@/lib/linkedin-workflow':{linkedInMode:()=> 'transactional'}},{process:{env:{CRON_SECRET:'fictional-secret'}}})('app/api/scheduler/publish-due/route.ts');
  for(let i=0;i<2;i++){
    const r=await route.GET(new Request('https://untrusted.invalid/api/scheduler/publish-due',{headers:{authorization:'Bearer fictional-secret'}}));
    assert.equal((await r.json()).blocked,1);
  }
  assert.equal(sent[0].revision,2);assert.equal(sent[0].request_id,sent[1].request_id);
});
await check('provider upload destination cannot exfiltrate the access token to an untrusted host',async()=>{
  const row={id:randomUUID(),channel:'linkedin',status:'ready',content:'Fictional',image_url:'https://example.invalid/a.png',news_id:null};
  const connection={access_token:'fictional-provider-token',organization_urn:'urn:li:organization:1'};const destinations=[];
  const db={from:table=>({select(){return this},eq(){return this},limit(){return this},maybeSingle:async()=>({data:table==='publications'?row:connection,error:null})})};
  const route=testLoader({'@/lib/supabase-admin':{supabaseAdmin:db},
    '@/lib/linkedin-auth':{linkedInActor:async()=>({source:'manual',userId:randomUUID()})},
    '@/lib/linkedin-workflow':{linkedInMode:()=> 'legacy'}},{fetch:async(url)=>{
      destinations.push(url);assert.equal(url,'https://api.linkedin.com/rest/images?action=initializeUpload');
      return Response.json({value:{uploadUrl:'https://attacker.invalid/upload',image:'urn:li:image:1'}},{status:201});
    }})('app/api/publications/[id]/publish-linkedin/route.ts');
  const r=await route.POST(new Request('https://office.invalid',{method:'POST'}),{params:Promise.resolve({id:row.id})});
  assert.equal(r.status,502);assert.equal(destinations.length,1);
});
await check('actual authorization helper separates user operations from scheduler operations',async()=>{
  const allowed=randomUUID();const env={CRON_SECRET:'fictional-secret',OFFICE_ALLOWED_USER_ID:allowed,
    NEXT_PUBLIC_SUPABASE_URL:'https://supabase.invalid',NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'fictional-key'};
  for(const userId of [allowed,randomUUID(),null]){
    const auth=testLoader({'@supabase/ssr':{createServerClient:()=>({auth:{getUser:async()=>({data:{user:userId?{id:userId}:null},error:null})}})},
      'next/headers':{cookies:async()=>({getAll:()=>[]})}},{process:{env}})('lib/linkedin-auth.ts');
    const request=new Request('https://office.invalid',{headers:{authorization:'Bearer fictional-secret'}});
    assert.equal((await auth.linkedInActor(request,true)).source,'scheduler');
    assert.equal(!!await auth.linkedInActor(request,false),userId===allowed);
  }
});
await check('unknown rollout mode fails closed and legacy mode does not query new schema',async()=>{
  for(const [configured,expected]of [[undefined,'legacy'],['legacy','legacy'],['paused','paused'],['transactional','transactional'],['mistyped','paused']]){
    const workflow=testLoader({'@/lib/supabase-admin':{supabaseAdmin:{from(){throw Error('Must not query')}}}},
      {process:{env:configured?{LINKEDIN_WORKFLOW_MODE:configured}:{}}})('lib/linkedin-workflow.ts');
    assert.equal(workflow.linkedInMode(),expected);
    if(expected==='legacy')assert.equal((await workflow.linkedInVisualContext({id:randomUUID(),group_id:randomUUID(),channel:'linkedin'})).revisions,null);
  }
});
await check('a visual generation cannot adopt a newer revision while keeping an older text snapshot',async()=>{
  const id=randomUUID();
  const builder={select(){return this},eq(){return this},single:async()=>({data:{id,linkedin_revision:1},error:null})};
  const workflow=testLoader({'@/lib/supabase-admin':{supabaseAdmin:{from:()=>builder}}},
    {process:{env:{LINKEDIN_WORKFLOW_MODE:'transactional'}}})('lib/linkedin-workflow.ts');
  await assert.rejects(()=>workflow.linkedInVisualContext({id,group_id:null,channel:'linkedin',linkedin_revision:0}),/changé/);
});
await check('preparation diagnostics persist a whitelisted actionable reason, never a raw exception',async()=>{
  const f=fixture({prepare:async()=>{throw new LinkedInPreparationError('connection_expired')}});
  await deliverLinkedIn(input(),f.deps);assert.equal(f.calls.at(-1).args.p_preparation_reason,'connection_expired');
  const refused=fixture({send:async()=>new Response('fake-provider-secret',{status:403})});
  await deliverLinkedIn(input(),refused.deps);assert.equal(refused.calls.at(-1).args.p_http_status,403);
});
console.log('RESULT',checks,'application groups passed with exclusively simulated services');
