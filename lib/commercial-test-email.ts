import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { allowedToSend, stopWarning } from "@/lib/prospection-permission";
import { exchangeConfig, exchangeTransport, signatureLogo } from "@/lib/prospection-exchange";
import { SIGNATURE_LOGO_CID, SIGNATURE_LOGO_FILE } from "@/lib/email-signature";
import { testAddress } from "@/lib/test-address";

type Pdf = { filename: string; content: Buffer };
type Prepared = {
  id: string;
  revision: string;
  companyId: string;
  kind: "dot" | "dot_follow" | "audit" | "audit_follow" | "resend";
  recipients: string[];
  subject: string;
  html: string;
  text: string;
  pdfs?: Pdf[];
  auditContext?: Record<string,unknown>;
  recheckDocuments?: () => Promise<void>;
};

export function refused(message: string, status = 409) {
  return Response.json({ success: false, message }, { status });
}

export async function testAccess(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
      request.headers.get("sec-fetch-site") === "cross-site" ||
      process.env.VERCEL_ENV === "preview") return false;
  const { officeUser } = await import("@/lib/office-sales-user");
  return officeUser();
}

const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const uncertain = "Résultat à vérifier dans Exchange et l’historique des tests. Ne renvoyez pas le test.";

export async function commercialTest(input: unknown, mail: Prepared) {
  if (!input || typeof input !== "object") return refused("Confirmation de test absente.");
  const params = input as Record<string, unknown>;
  if (Object.keys(params).some(k => !["stage","key","fingerprint"].includes(k)) ||
      !["prepare", "confirm"].includes(String(params.stage)) ||
      !mail.subject.trim() || /[\r\n]/.test(mail.subject) || !mail.text || !mail.html)
    return refused("Demande de test invalide.",400);
  const { id, revision, companyId, kind, recipients, html, text, pdfs = [] } = mail;
  const actor = process.env.OFFICE_ALLOWED_USER_ID;
  if (!actor || !revision || !(await allowedToSend(id, recipients))) return refused(stopWarning);
  const [company, history] = await Promise.all([
    supabaseAdmin.from("companies").select("name").eq("id",companyId).single(),
    supabaseAdmin.from("commercial_email_tests").select("id,status")
      .eq("prospection_id",id).order("ordinal",{ascending:false}).limit(1).maybeSingle(),
  ]);
  if (company.error || !company.data?.name || history.error) return refused("Vérification du dossier impossible.");
  if (["pending","uncertain"].includes(history.data?.status ?? "")) return refused(uncertain);
  const last = history.data?.id ?? null;
  const subject = "[TEST LBMEDIA] " + mail.subject;
  let logo: Buffer;
  try {
    logo = await signatureLogo();
  } catch {
    return refused("Logo indisponible. Aucun test envoyé.");
  }
  const attachments = [
    ...pdfs.map(file => ({ ...file, contentType: "application/pdf" })),
    { filename: SIGNATURE_LOGO_FILE, content: logo, contentType: "image/png",
      cid: SIGNATURE_LOGO_CID, contentDisposition: "inline" as const },
  ];
  const files = attachments.map(file => ({
    name: file.filename, type: file.contentType, bytes: file.content.length, sha256: hash(file.content),
  }));
  const data = { auditContext: mail.auditContext, company: company.data.name, actor, kind, recipient: recipients.join(", "), subject, text, html, files };
  const key = params.stage === "prepare" ? randomUUID() : params.key;
  if (typeof key !== "string" || !/^[a-f0-9-]{36}$/.test(key)) return refused("Confirmation invalide.");
  const fingerprint = hash(JSON.stringify([id,revision,last,key,data]));
  if (params.stage === "prepare") return Response.json({
    success:true, key, fingerprint, company:data.company, subject, to:testAddress,
    files:pdfs.map(file=>file.filename), recipient:data.recipient,
  });
  if (params.stage !== "confirm" || params.fingerprint !== fingerprint)
    return refused("Le message, les documents ou le dossier ont changé. Vérifiez à nouveau le test.");
  const config = exchangeConfig();
  if (!config.smtpHost || !config.smtpUser || !config.smtpPassword || !Number.isFinite(config.smtpPort))
    return refused("Configuration Exchange indisponible.");
  const reservation = await supabaseAdmin.rpc("reserve_commercial_test",{
    p_id:id,p_revision:revision,p_last:last,p_test:key,p_data:{...data,fingerprint},
  });
  if (reservation.error || reservation.data !== true) return refused("Test déjà réservé ou dossier modifié. Consultez l’historique.");
  const finish = async (status:string, result:Record<string,unknown>) => {
    try {
      const saved = await supabaseAdmin.rpc("finish_commercial_test",{p_test:key,p_status:status,p_result:result});
      return !saved.error && saved.data === true;
    } catch { return false; }
  };
  let started = false;
  try {
    const transport = exchangeTransport(config);
    await transport.verify();
    const current = await supabaseAdmin.from("audit_prospections").select("updated_at,dot_pending").eq("id",id).single();
    if (current.error || current.data?.updated_at !== revision || current.data.dot_pending ||
        !(await allowedToSend(id,recipients))) {
      await finish("failed",{reason:"blocked"});
      return refused(stopWarning);
    }
    if (kind !== "dot" && kind !== "dot_follow") {
      await mail.recheckDocuments?.();
      const check = await supabaseAdmin.rpc("audit_mail_action", {
        p_id:id, p_action:"check_test", p_attempt:key, p_revision:revision, p_data:{fingerprint},
      });
      if (check.error || check.data !== true) {
        await finish("failed",{reason:"blocked"});
        return refused("Dossier modifié ou opération en cours. Aucun test envoyé.");
      }
    }
    started = true;
    // Aucune reprise d'enveloppe, d'en-têtes ou de fil de la démarche commerciale.
    const info = await transport.sendMail({
      from:{name:config.smtpFromName,address:config.smtpUser},replyTo:config.smtpUser,
      to:testAddress,subject,text,html,attachments,
    });
    const ok = info.accepted.length === 1 && String(info.accepted[0]).toLowerCase() === testAddress;
    const result = {messageId:info.messageId,response:info.response,accepted:info.accepted,rejected:info.rejected};
    if (!(await finish(ok ? "accepted" : "uncertain",result))) {
      await finish("uncertain",{...result,reason:"archive"});
      return refused(ok ? "Test accepté par Exchange, archivage à vérifier. Ne renvoyez pas le test." : uncertain,502);
    }
    if (!ok) return refused(uncertain,502);
    return Response.json({success:true,message:"Test accepté par Exchange pour " + testAddress + ". Suivi commercial inchangé."});
  } catch (error) {
    const code = error && typeof error==="object" && "responseCode" in error ? Number(error.responseCode) : null;
    const failed = !started || (code !== null && code >= 400 && code < 600);
    const saved = await finish(failed ? "failed" : "uncertain",{started,code});
    if (!started && saved) return refused("Test bloqué avant SMTP. Vérifiez le dossier et les documents.");
    return refused(failed && saved ? "Test non accepté par Exchange." : uncertain,502);
  }
}
