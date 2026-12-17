import {confirmation,journal} from "./audit-mail-fixture.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import nodemailer from "nodemailer";
import { PDFDocument } from "pdf-lib";
import { testLoader } from "./load-ts.mjs";

const load = testLoader();
const { composeCommercialEmail: compose, SIGNATURE_LOGO_FILE, SIGNATURE_LOGO_CID } =
  load("lib/email-signature.ts");
const { optOut } = load("lib/commercial-body.ts");
const logo = fs.readFileSync("public/brand/" + SIGNATURE_LOGO_FILE);
const sample = "Bonjour,\n\nVotre site présente votre activité, mais le formulaire de contact est difficile à trouver sur mobile. Je vous propose de le rendre accessible dès la page d’accueil.\n\nAuriez-vous quelques minutes cette semaine pour en parler ?\n\nBien cordialement,";
const output = process.env.SIGNATURE_OUTPUT;
if (output) fs.mkdirSync(output, { recursive: true });

function check(message) {
  for (const part of [message.text, message.html]) {
    assert.doesNotMatch(part, /Votre opinion|g\.page/);
    const markers = ["Bien cordialement,", "Laurent BARRES", optOut];
    for (const marker of markers) assert.equal(part.split(marker).length, 2);
    const order = markers.map(marker => part.indexOf(marker));
    assert.ok(order.every((pos, i) => pos >= 0 && (!i || pos > order[i - 1])));
  }
  assert.equal(message.html.split("cid:" + SIGNATURE_LOGO_CID).length, 2);
  assert.deepEqual([...message.html.matchAll(/href="([^"]+)"/g)].map(m => m[1]), [
    "tel:0680061019", "mailto:laurent@lbmedia.fr", "https://www.lbmedia.fr/",
  ]);
}

test("Aperçu et SMTP identiques hors source du logo, HTML échappé", () => {
  for (const variant of ["A","B"]) {
    const raw = "<img src=x onerror=alert(1)> &\n" + sample;
    const m = compose(raw, "smtp", variant);
    check(m);
    assert.ok(m.html.includes(variant === "A" ? "#071722" : "#F5F7F9"));
    assert.ok(m.html.includes("&lt;img src=x onerror=alert(1)&gt; &amp;"));
    assert.equal(m.fragment.replace("cid:" + SIGNATURE_LOGO_CID, "/brand/" + SIGNATURE_LOGO_FILE),
      compose(raw, "preview", variant).fragment);
  }
  assert.equal(compose(optOut, "smtp").html, "");
});

test("Formule de politesse, opposition finale et ancienne invitation client", () => {
  const prior = "Laurent BARRES\nDIRECTEUR\n06.80.06.10.19\nlaurent@lbmedia.fr\nwww.lbmedia.fr\n\nVotre opinion sur LBMedia nous intéresse. Publiez un avis sur notre fiche Google.\nhttps://g.page/r/CTKGKOZp_eMFEBM/review";
  const raw = ["Bonjour,", optOut, prior].join("\n\n");
  const mail = compose(raw, "smtp");
  check(mail);
  assert.ok(mail.text.endsWith(optOut));
  assert.equal(compose(mail.text, "preview").text, mail.text);
  assert.equal(compose(raw, "preview").text, mail.text);
  for (const ending of ["Cordialement,", "Bonne journée !", "Bien à vous,"]) {
    const text = compose("Bonjour,\n\n" + ending, "smtp").text;
    assert.ok(text.includes(ending + "\n\nLaurent BARRES"));
    assert.ok(!text.includes("Bien cordialement"));
  }
});

test("Copies, anciens brouillons, texte Outlook et opposition sans doublons", () => {
  const old = "Laurent BARRES\nDIRECTEUR\n06.80.06.10.19\nlaurent@lbmedia.fr\nwww.lbmedia.fr";
  const outlook = old.replace("19\n", "19\nTELEPHONE\n").replace("fr\n", "fr\nEMAIL\n") + "\nSITE WEB";
  const original = compose(sample, "smtp");
  for (const suffix of [old, outlook, old + "\n" + old, old + "\n" + optOut, optOut + "\n" + optOut]) {
    assert.equal(compose(sample + "\n" + suffix, "smtp").text, original.text);
  }
  assert.equal(compose(original.text.replaceAll("\n","\r\n"), "smtp").html.replaceAll("\r",""), original.html);
  assert.ok(compose(sample + "\n" + old + "\nFin du témoignage", "smtp").body.includes(old));
});

async function eml(message, filename) {
  // Le transport de flux sérialise le MIME en mémoire, sans connexion.
  const { message: bytes } = await nodemailer.createTransport({ streamTransport: true, buffer: true })
    .sendMail({ ...message, from: "laurent@example.invalid", to: "contact@example.invalid", subject: "Exemple local" });
  const mime = bytes.toString();
  assert.match(mime, /multipart\/alternative/);
  assert.match(mime, /multipart\/related/);
  assert.match(mime, /text\/plain/i);
  assert.match(mime, /text\/html/i);
  assert.equal(mime.split("Content-ID: <" + SIGNATURE_LOGO_CID + ">").length, 2);
  assert.match(mime, /Content-Disposition: inline/i);
  for (const file of message.attachments) assert.ok(mime.replace(/\s/g,"").includes(file.content.toString("base64")));
  if (output) fs.writeFileSync(path.join(output, filename + ".eml"), bytes);
}

test("Deux variantes MIME hors ligne et PNG Outlook original", async () => {
  assert.equal(createHash("sha256").update(logo).digest("hex"), "5c71235221ac81f294b7033b9ac04627e368c515e0ef9c3e7003f0f6d64a9f4a");
  for (const variant of ["A","B"]) {
    const { html, text } = compose(sample, "smtp", variant);
    await eml({ html, text, attachments: [{ filename: SIGNATURE_LOGO_FILE, content: logo,
      contentDisposition: "inline", cid: SIGNATURE_LOGO_CID }] }, "signature-" + variant);
  }
});

test("Renvoi après audit, PDF conservé, archive distincte, blocage après relance", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const buffer = Buffer.from(await pdf.save());
  const row = { id:"p", company_id:"c", website_audit_id:"a", status:"sent",
    proposal_type:"redesign", attachment_url:"stored.pdf", sent_at:"2026-01-02T00:00:00Z",
    recipient_email:"contact@example.invalid", subject:"Audit", email_content:sample,
    sent_html_content:"<p>Ancienne présentation</p>", sent_client_report_path:"initial.pdf" };
  const mail = [], history = [{message_type:"initial", htmlContent:row.sent_html_content}];
  const query = { select(){return this}, eq(){return this}, maybeSingle(){return {data:row}},
    update(values){ Object.assign(row, values); return this } };
  row.updated_at=row.sent_at;
  const action=journal(row,history);
  const handler = testLoader({
    "@/lib/office-sales-user":{officeUser:async()=>true},
    "@/lib/supabase-admin":{supabaseAdmin:{from:()=>query, storage:{from:()=>({upload:async()=>({})})},rpc:async(n,i)=>n==="audit_mail_action"?action(i):({data:true})}},
    "@/lib/audit-prospection-messages":{
      getAuditProspectionMessages:async()=>history,
      createResentInitialAuditProspectionMessage:async data=>{history.push(data); return {sequence_number:2}},
    },
    "@/lib/audit-prospection-pdfs":{privateProposalReference:x=>x, verifyPdfPreview:(_,token)=>assert.equal(token,"p"),loadProposalPdf:async()=>({filename:"proposition.pdf",buffer})},
    "node:fs/promises":{readFile:async file=>{assert.equal(path.basename(file),SIGNATURE_LOGO_FILE);return logo}},
    "node:path":path,
    nodemailer:{createTransport:()=>({verify:async()=>{},sendMail:async m=>{
      mail.push(m);return {accepted:[row.recipient_email],rejected:[],messageId:"mock"};
    }})},
  },{process:{cwd:()=>".",env:{OVH_SMTP_HOST:"mock.invalid",OVH_SMTP_USER:"demo@example.invalid",OVH_SMTP_PASSWORD:"dummy"}},console:{info(){},error(){}}})
    ("app/api/audit-prospections/[id]/send/route.ts");
  const send = () => handler.POST(new Request("http://localhost",{method:"POST",
    headers:{"Content-Type":"application/json"},body:JSON.stringify({...confirmation(row,true),sendMode:"resend",confirmedRecipientEmail:row.recipient_email})}),{params:Promise.resolve({id:row.id})});
  const result = await send();
  assert.equal(result.status,200,await result.text());
  check(mail[0]);
  assert.equal(mail[0].attachments.length,2);
  assert.equal(mail[0].attachments[0].content,buffer);
  assert.equal(history[1].htmlContent,mail[0].html);
  assert.equal(history[0].htmlContent,"<p>Ancienne présentation</p>");
  assert.equal(row.sent_html_content,history[0].htmlContent);
  assert.equal(row.sent_client_report_path,"initial.pdf");
  assert.equal(row.email_content,sample);
  assert.equal(row.sent_at,"2026-01-02T00:00:00Z");
  await eml(mail[0],"renvoi-PDF");
  history.push({message_type:"follow_up"});
  assert.equal((await send()).status,409);
  assert.equal(mail.length,1);
});
