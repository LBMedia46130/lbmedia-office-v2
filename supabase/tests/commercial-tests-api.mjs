import {confirmation,journal} from "./audit-mail-fixture.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {testLoader} from "./load-ts.mjs";
const require=createRequire(import.meta.url);

// Aucun client réseau. Les pièces et les écritures sont suivies en mémoire.
function fixture(mode="initial"){
  const row={id:"p",company_id:"co",website_audit_id:"a",recipient_email:"atelier@example.invalid",
    updated_at:"2026-01-02T00:00:00Z",proposal_type:"redesign",attachment_url:"stockage.pdf",
    email_content:"Bonjour,\nVoici la proposition.",subject:"Votre projet",smtp_message_id:mode==="initial"?null:"ancienne-ref",
    status:mode==="initial"?"ready":mode==="resend"?"sent":"follow_up",
    sent_at:mode==="initial"?null:"2025-01-01T00:00:00Z",
    follow_up_at:mode==="follow"?"2025-01-10T00:00:00Z":null};
  const state={allowed:true,user:true,mail:[],history:[],uploads:[],entries:[],fail:false,bytes:"%PDF-1.4 proposition"};
  const doc=async()=>({filename:"proposition.pdf",buffer:Buffer.from(state.bytes),preview:"p"});
  class PdfError extends Error {status=409;kind="proposal"}
  const action=journal(row,state.history,state);
  const db={
    from(table){
      return {select(){return this},eq(){return this},neq(){return this},limit(){return this},order(){return this},
        update(fields){if(table==="audit_prospections")Object.assign(row,fields);return this},
        single(){return {data:table==="companies"?{name:"Atelier"}:row}},
        maybeSingle(){return {data:table==="commercial_email_tests"?state.entries.at(-1):row}}};
    },
    storage:{from:()=>({upload:async(...a)=>{state.uploads.push(a);return {}}})},
    async rpc(name,input){
      if(name==="audit_mail_action")return input.p_action==="check_test"?{data:true}:action(input);
      if(name==="prospection_allowed"){
        assert.equal(input.p_to,row.recipient_email);
        return {data:state.allowed};
      }
      if(name==="reserve_commercial_test"){
        state.entries.push({id:input.p_test,status:"pending",...input.p_data});
        return {data:true};
      }
      assert.equal(name,"finish_commercial_test");
      state.entries.at(-1).status=input.p_status;
      return {data:true};
    }
  };
  const save=async entry=>{state.history.push(entry);return {sequence_number:1}};
  const load=testLoader({
    "@/lib/office-sales-user":{officeUser:async()=>state.user},
    "@/lib/supabase-admin":{supabaseAdmin:db},
    "@/lib/audit-prospection-messages":{getAuditProspectionMessages:async()=>[],getLatestAuditProspectionMessage:async()=>null,
      createInitialAuditProspectionMessage:save,createResentInitialAuditProspectionMessage:save,createFollowUpAuditProspectionMessage:save},
    "@/lib/audit-prospection-pdfs":{privateProposalReference:x=>x,AuditProspectionPdfError:PdfError,loadProposalPdf:doc,loadStoredProposal:doc,
      verifyPdfPreview:(pdf,token)=>{if(pdf.preview!==token)throw new PdfError("périmé")},
      loadAuditReport:async()=>({filename:"rapport.pdf",buffer:Buffer.from("%PDF-1.4 rapport"),preview:"a"})},
    "node:fs/promises":{readFile:async()=>Buffer.from("logo")},
    "node:path":require("node:path"),
    nodemailer:{createTransport:()=>({verify:async()=>{if(state.replacePdf) state.bytes+=" modifié après réservation"},sendMail:async m=>{
      state.mail.push(m);
      if(state.fail)throw new Error("timeout");
      return {accepted:[typeof m.to==="string"?m.to:row.recipient_email],rejected:[],messageId:"simulation"};
    }})}
  },{crypto:require("node:crypto"),process:{cwd:()=>".",env:{OFFICE_ALLOWED_USER_ID:"local",OVH_SMTP_HOST:"mock.invalid",
    OVH_SMTP_USER:"demo@example.invalid",OVH_SMTP_PASSWORD:"dummy"}},console:{info(){},error(){}}});
  const route=load("app/api/audit-prospections/[id]/"+(mode==="follow"?"follow-up/":"")+"send/route.ts");
  async function send(test,extra={},method=test?"PUT":"POST"){
    const input={confirmedRecipientEmail:row.recipient_email,
      ...(mode==="follow"?{...confirmation(row),due:row.follow_up_at,previousMessageId:null,subject:"Relance",emailContent:"Bonjour,\nUn échange ?"}:
        {sendMode:mode,...confirmation(row,true,mode==="initial")}),
      test,...extra};
    const res=await route[method](new Request("http://localhost",{method,headers:{"Content-Type":"application/json"},
      body:JSON.stringify(input)}),{params:Promise.resolve({id:row.id})});
    return {code:res.status,...await res.json()};
  }
  return {state,send,row};
}
const prepare={stage:"prepare"};
const confirm=({key,fingerprint})=>({stage:"confirm",key,fingerprint});
for(const mode of ["initial","resend","follow"]){
  test("Test puis démarche commerciale après audit : "+mode,async()=>{
    const {state,send,row}=fixture(mode);
    const before=structuredClone(row);
    const quote=await send(prepare);
    assert.equal(quote.code,200,JSON.stringify(quote));
    assert.equal(state.mail.length,0);
    assert.equal(quote.files.length,mode==="initial"?2:mode==="resend"?1:0);
    const result=await send(confirm(quote));
    assert.equal(result.code,200,JSON.stringify(result));
    assert.deepEqual(row,before);
    assert.equal(state.uploads.length+state.history.length,0);
    assert.equal(state.entries[0].status,"accepted");
    assert.ok(state.entries[0].files.every(file=>file.sha256.length===64));
    const real=await send();
    assert.equal(real.code,200,JSON.stringify(real));
    const [trial,commercial]=state.mail;
    assert.equal(trial.to,"contact@lbmedia.fr");
    assert.equal(trial.subject,"[TEST LBMEDIA] "+commercial.subject);
    for(const field of ["cc","bcc","inReplyTo","references","headers"]) assert.equal(trial[field],undefined);
    assert.equal(trial.text,commercial.text);
    assert.equal(trial.html,commercial.html);
    assert.equal(JSON.stringify(trial.attachments),JSON.stringify(commercial.attachments));
    assert.equal(state.history.length,1);
  });
  test("Adresse réservée et refus sans autorisation : "+mode,async()=>{
    const {state,send,row}=fixture(mode);
    state.user=false;
    assert.equal((await send(prepare)).code,403);
    state.user=true;
    state.allowed=false;
    assert.equal((await send(prepare)).code,409);
    state.allowed=true;
    row.recipient_email="CONTACT@LBMEDIA.FR";
    assert.equal((await send()).code,409);
    assert.equal(state.mail.length,0);
  });
}
test("PDF obsolète, altération, mauvaise méthode, timeout et absence de reprise",async()=>{
  const {state,send,row}=fixture();
  const before=structuredClone(row);
  assert.equal((await send(prepare,{proposalPreview:"autre"})).code,409);
  assert.equal((await send(prepare,{},"POST")).code,400);
  const quote=await send(prepare);
  state.bytes+=" modifié";
  assert.equal((await send(confirm(quote))).code,409);
  assert.equal(state.mail.length,0);
  state.fail=true;
  assert.equal((await send(confirm(await send(prepare)))).code,502);
  assert.equal(state.entries[0].status,"uncertain");
  assert.equal((await send(prepare)).code,409);
  assert.equal(state.mail.length,1);
  assert.deepEqual(row,before);
});

for(const mode of ["initial","resend"])for(const report of [false,true])for(const proposal of [false,true]){
 test("Sélection PDF, test et commercial "+[mode,report,proposal],async()=>{
    const {row,state,send}=fixture(mode);
    if(!proposal)row.attachment_url=null;
    const input=confirmation(row,proposal,report);
    const quote=await send(prepare,input);
    assert.equal(quote.code,200);
    assert.equal(quote.files.length,Number(report)+Number(proposal));
    assert.equal((await send(confirm(quote),input)).code,200);
    assert.equal(state.history.length,0);
    const result=await send(undefined,input);
    assert.equal(result.code,200,JSON.stringify(result));
    assert.equal(state.uploads.length,quote.files.length);
    assert.equal(JSON.stringify(state.mail[1].attachments),JSON.stringify(state.mail[0].attachments))
    assert.equal(state.history.length,1);
    for(const upload of state.uploads)assert.ok(state.mail[1].attachments.some(a=>a.content.equals(upload[1])))
 })
}
test("Renvoi corrigé, confirmation périmée, PDF remplacé, échéance et réponse",async()=>{
 const {row,state,send}=fixture("resend");
 const old=row.recipient_email;
 row.recipient_email="nouvelle@example.invalid";
 for(const changed of [{confirmedRecipientEmail:old},{subject:"ancien"},{revision:"ancienne"},{content:"autre"},{proposalPreview:"expiré"}])
   assert.equal((await send(undefined,changed)).code,409)
 row.follow_up_at="2020-01-01T12:00Z";assert.equal((await send()).code,409);
 row.follow_up_at=null;row.replied_at="2020-01-01T12:00Z";assert.equal((await send()).code,409);
 row.replied_at=null;assert.equal((await send()).code,200)
 assert.equal(state.mail.length,1);assert.equal(state.history[0].recipient,row.recipient_email)
})
test("Double clic, deux confirmations, timeout et archivage interrompu",async()=>{
 for(const failure of ["fail","archiveFailure",null]){
   const {row,state,send}=fixture("resend")
   if(failure)state[failure]=true;
   const first=confirmation(row)
   const results=await Promise.all([send(undefined,first),send(undefined,first),send(undefined,confirmation(row))])
   assert.equal(state.mail.length,1);assert.equal(results.filter(r=>r.code===200).length,failure?0:1)
   if(failure){assert.equal(state.phase,failure==="fail"?"uncertain":"accepted");assert.equal((await send()).code,409);assert.equal(state.mail.length,1)}
 }
})

for(const internal of [false,true]){
  test("Changement du PDF après réservation, avant SMTP | SMTP 0 | test="+internal,async()=>{
    const {state,send}=fixture("resend");
    const approval=internal?confirm(await send(prepare)):undefined;
    state.replacePdf=true;
    assert.equal((await send(approval)).code,409);
    assert.equal(state.mail.length,0);
    assert.equal(internal?state.entries[0].status:state.phase,"failed");
  });
}
