import {randomUUID} from "node:crypto";

// Contrat 16B partagé par les tests de transport. Les transactions sont testées en PostgreSQL.
export function confirmation(row,proposal=false,report=false){
  return {attempt:randomUUID(),revision:row.updated_at,companyId:row.company_id,auditId:row.website_audit_id,
    companyName:"Atelier",subject:row.subject,content:row.email_content,previous:null,
    attachProposal:proposal,attachClientReport:report,proposalPreview:proposal?"p":undefined,auditPreview:report?"a":undefined}
}
export function journal(row,history,state={}){
  let active;
  return async input=>{
    const action=input.p_action;
    if(action==="reserve"){
      if(active || row.updated_at!==input.p_revision)return {data:false};
      active=input;
    }
    if(!active||active.p_attempt!==input.p_attempt)return {data:false};
    if(action==="archive"){
      if(state.archiveFailure)return {error:true};
      const d=active.p_data;
      history.push({emailContent:d.body,htmlContent:d.html,recipient:d.recipient,attachmentUrl:d.proposal});
      if(!row.sent_at){row.sent_at=new Date().toISOString();row.status="sent"}
      row.updated_at=new Date().toISOString();
      active=null;
    }
    state.phase=action;
    return {data:true};
  }
}
