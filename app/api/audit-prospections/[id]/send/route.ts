import { createHash } from "node:crypto";
import {
  commercialTest,
  refused,
  testAccess,
} from "@/lib/commercial-test-email";
import { reservedRecipient } from "@/lib/test-address";
import {
  composeCommercialEmail,
  SIGNATURE_LOGO_CID,
  SIGNATURE_LOGO_FILE,
} from "@/lib/email-signature";
import { allowedToSend, stopWarning } from "@/lib/prospection-permission";
import {
  isValidEmail,
  exchangeConfig,
  exchangeTransport,
  signatureLogo,
} from "@/lib/prospection-exchange";
import { NextResponse } from "next/server";

import {
  AuditProspectionPdfError,
  loadAuditReport,
  loadProposalPdf,
  privateProposalReference,
  PRIVATE_PROSPECTION_PDF_BUCKET,
  verifyPdfPreview,
} from "@/lib/audit-prospection-pdfs";
import { getAuditProspectionMessages } from "@/lib/audit-prospection-messages";
import { supabaseAdmin } from "@/lib/supabase-admin";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;
type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};
type SendRequestBody = {
  attempt?: unknown;
  revision?: unknown;
  subject?: unknown;
  content?: unknown;
  companyName?: unknown;
  companyId?: unknown;
  auditId?: unknown;
  previous?: unknown;
  attachProposal?: unknown;
  test?: unknown;
  confirmedRecipientEmail?: unknown;
  sendMode?: unknown;
  attachClientReport?: unknown;
  auditPreview?: unknown;
  proposalPreview?: unknown;
};
type ProposalType =
  | "optimization"
  | "optimization_redesign"
  | "redesign"
  | "new_website";
function normalizeEmail(value: string | null | undefined) {
  return value?.trim().toLowerCase() ?? "";
}
function splitRecipientEmails(value: string | null | undefined) {
  return (value ?? "")
    .split(/[,\n;]+/)
    .map((email) => normalizeEmail(email))
    .filter(Boolean);
}
function normalizeRecipientEmails(value: string | null | undefined) {
  return Array.from(new Set(splitRecipientEmails(value)));
}
function canonicalRecipientEmails(value: string | null | undefined) {
  return normalizeRecipientEmails(value).slice().sort().join(",");
}
function normalizeProposalType(value: unknown): ProposalType {
  if (
    value === "optimization" ||
    value === "optimization_redesign" ||
    value === "redesign" ||
    value === "new_website"
  ) {
    return value;
  }
  return "optimization";
}
export { POST as PUT };
export async function POST(request: Request, context: RouteContext) {
  const testing = request.method === "PUT";
  if (!(await testAccess(request))) return refused("Accès refusé.", 403);
  try {
    const config = exchangeConfig();
    const { smtpHost, smtpPort, smtpUser, smtpPassword, smtpFromName } = config;
    if (!smtpHost || !smtpUser || !smtpPassword) {
      return NextResponse.json(
        {
          success: false,
          message: "La configuration SMTP OVH est incomplète.",
        },
        {
          status: 500,
        },
      );
    }
    if (!Number.isFinite(smtpPort)) {
      return NextResponse.json(
        {
          success: false,
          message: "Le port SMTP OVH est invalide.",
        },
        {
          status: 500,
        },
      );
    }
    let body: SendRequestBody | null = null;
    try {
      body = (await request.json()) as SendRequestBody;
    } catch {
      body = null;
    }
    if (testing !== (body != null && Object.hasOwn(body, "test")))
      return refused("Mode invalide.", 400);
    const sendMode = body?.sendMode === undefined ? "initial" : body.sendMode;
    if (sendMode !== "initial" && sendMode !== "resend")
      return NextResponse.json(
        { success: false, message: "Mode d’envoi invalide." },
        { status: 400 },
      );
    const isResend = sendMode === "resend";
    const attachClientReport = body?.attachClientReport === true;
    const confirmedRecipientValue =
      typeof body?.confirmedRecipientEmail === "string"
        ? body.confirmedRecipientEmail
        : "";
    const confirmedRecipientEmails = normalizeRecipientEmails(
      confirmedRecipientValue,
    );
    const confirmedRecipientsCanonical = canonicalRecipientEmails(
      confirmedRecipientValue,
    );
    if (confirmedRecipientEmails.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message: "Confirmation des destinataires manquante. Envoi annulé.",
        },
        {
          status: 400,
        },
      );
    }
    const invalidConfirmedRecipient = confirmedRecipientEmails.find(
      (email) => !isValidEmail(email),
    );
    if (invalidConfirmedRecipient) {
      return NextResponse.json(
        {
          success: false,
          message: `Adresse e-mail destinataire invalide : ${invalidConfirmedRecipient}`,
        },
        {
          status: 400,
        },
      );
    }
    const { id } = await context.params;
    const { data: prospection, error: prospectionError } = await supabaseAdmin
      .from("audit_prospections")
      .select(
        `
          id, company_id, updated_at, replied_at, smtp_message_id,
          website_audit_id,
          status,
          proposal_type,
          recipient_email,
          recipient_name,
          subject,
          email_content,
          attachment_url,
          sent_at,
          follow_up_at
        `,
      )
      .eq("id", id)
      .maybeSingle();
    if (prospectionError) {
      throw new Error(
        `Impossible de charger la prospection : ${prospectionError.message}`,
      );
    }
    if (!prospection) {
      return NextResponse.json(
        {
          success: false,
          message: "Prospection introuvable.",
        },
        {
          status: 404,
        },
      );
    }
    if (!prospection.website_audit_id)
      return NextResponse.json(
        { success: false, message: "Utilisez la prospection Dot." },
        { status: 409 },
      );
    if (isResend) {
      if (!prospection.sent_at)
        return NextResponse.json(
          {
            success: false,
            message:
              "Cette prospection n’a pas encore été envoyée. Utilisez l’envoi initial.",
          },
          { status: 409 },
        );
      if (prospection.status !== "sent" && prospection.status !== "follow_up")
        return NextResponse.json(
          {
            success: false,
            message:
              "Cette prospection ne peut pas être renvoyée dans son état actuel.",
          },
          { status: 409 },
        );
      const messages = await getAuditProspectionMessages(prospection.id);
      if (messages.some((item) => item.message_type === "follow_up"))
        return NextResponse.json(
          {
            success: false,
            message:
              "Une relance a déjà été envoyée. Le renvoi de l’audit initial n’est plus disponible.",
          },
          { status: 409 },
        );
      if (prospection.follow_up_at) {
        const followUpTime = new Date(prospection.follow_up_at).getTime();
        if (Number.isNaN(followUpTime) || followUpTime <= Date.now())
          return NextResponse.json(
            {
              success: false,
              message:
                "La relance programmée est arrivée à échéance. Utilisez l’action de relance.",
            },
            { status: 409 },
          );
      }
    } else {
      if (prospection.status === "sent" || prospection.sent_at)
        return NextResponse.json(
          { success: false, message: "Cette prospection a déjà été envoyée." },
          { status: 409 },
        );
      if (prospection.status !== "ready")
        return NextResponse.json(
          {
            success: false,
            message: "La prospection n’est pas au statut Prête. Envoi annulé.",
          },
          { status: 409 },
        );
    }
    const proposalType = normalizeProposalType(prospection.proposal_type);
    if (
      !body ||
      typeof body.attachProposal !== "boolean" ||
      typeof body.attachClientReport !== "boolean" ||
      !body.revision ||
      body.revision !== prospection.updated_at ||
      body.subject !== prospection.subject ||
      body.content !== prospection.email_content ||
      body.companyId !== prospection.company_id ||
      body.auditId !== prospection.website_audit_id ||
      prospection.replied_at ||
      (!isResend && prospection.smtp_message_id)
    )
      return refused(
        "Confirmation périmée ou état incompatible. Rechargez la fiche.",
      );
    const requiresPdf = body.attachProposal;
    const recipientEmail = prospection.recipient_email?.trim();
    const recipientEmails = normalizeRecipientEmails(recipientEmail);
    if (recipientEmails.some(reservedRecipient))
      return refused("Adresse réservée aux tests internes.");
    const storedRecipientsCanonical = canonicalRecipientEmails(recipientEmail);
    if (recipientEmails.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message: "Aucune adresse e-mail destinataire n'est enregistrée.",
        },
        {
          status: 400,
        },
      );
    }
    const invalidStoredRecipient = recipientEmails.find(
      (email) => !isValidEmail(email),
    );
    if (invalidStoredRecipient) {
      return NextResponse.json(
        {
          success: false,
          message: `Adresse e-mail destinataire invalide : ${invalidStoredRecipient}`,
        },
        {
          status: 400,
        },
      );
    }
    if (storedRecipientsCanonical !== confirmedRecipientsCanonical) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Sécurité : les destinataires confirmés ne correspondent pas aux destinataires actuellement enregistrés. Aucun email n’a été envoyé.",
          storedRecipientEmail: recipientEmail,
        },
        {
          status: 409,
        },
      );
    }
    const recipientName = prospection.recipient_name?.trim();
    const subject = prospection.subject?.trim();
    const originalContent = prospection.email_content?.trim();
    const {
      body: emailContent,
      html: htmlContent,
      text: textContent,
    } = composeCommercialEmail(originalContent ?? "", "smtp");
    const storedAttachmentUrl = prospection.attachment_url?.trim() || null;
    const attachmentUrl = requiresPdf ? storedAttachmentUrl : null;
    if (!subject) {
      return NextResponse.json(
        {
          success: false,
          message: "L'objet de l'e-mail est vide.",
        },
        {
          status: 400,
        },
      );
    }
    if (!emailContent) {
      return NextResponse.json(
        {
          success: false,
          message: "Le contenu de l'e-mail est vide.",
        },
        {
          status: 400,
        },
      );
    }
    if (requiresPdf && !attachmentUrl) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Générez la projection sélectionnée ou décochez cette pièce jointe.",
        },
        {
          status: 400,
        },
      );
    }
    let clientReportBuffer: Buffer | null = null;
    let clientReportFilename: string | null = null;

    const { data: securityCheck, error: securityCheckError } =
      await supabaseAdmin
        .from("audit_prospections")
        .select(
          `
          id,
          status,
          proposal_type,
          website_audit_id,
          company_id,
          before_image_url,
          after_image_url,
          recipient_email,
          subject,
          email_content,
          attachment_url,
          sent_at,
          follow_up_at
        `,
        )
        .eq("id", prospection.id)
        .maybeSingle();
    if (securityCheckError || !securityCheck) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Impossible de vérifier les informations avant l’envoi. Aucun email n’a été envoyé.",
        },
        {
          status: 500,
        },
      );
    }
    if (isResend) {
      if (
        !securityCheck.sent_at ||
        (securityCheck.status !== "sent" &&
          securityCheck.status !== "follow_up")
      )
        return NextResponse.json(
          {
            success: false,
            message:
              "Le suivi de cette prospection a changé. Aucun email n’a été envoyé.",
          },
          { status: 409 },
        );
      const securityMessages = await getAuditProspectionMessages(
        prospection.id,
      );
      if (securityMessages.some((item) => item.message_type === "follow_up"))
        return NextResponse.json(
          {
            success: false,
            message:
              "Une relance a déjà été envoyée. Aucun renvoi de l’audit initial n’a été effectué.",
          },
          { status: 409 },
        );
      if (securityCheck.follow_up_at) {
        const securityFollowUpTime = new Date(
          securityCheck.follow_up_at,
        ).getTime();
        if (
          Number.isNaN(securityFollowUpTime) ||
          securityFollowUpTime <= Date.now()
        )
          return NextResponse.json(
            {
              success: false,
              message:
                "La relance programmée est arrivée à échéance. Aucun renvoi n’a été effectué.",
            },
            { status: 409 },
          );
      }
    } else {
      if (securityCheck.status === "sent" || securityCheck.sent_at)
        return NextResponse.json(
          {
            success: false,
            message: "Cette prospection est déjà enregistrée comme envoyée.",
          },
          { status: 409 },
        );
      if (securityCheck.status !== "ready")
        return NextResponse.json(
          {
            success: false,
            message:
              "Le statut de la prospection a changé. Aucun email n’a été envoyé.",
          },
          { status: 409 },
        );
    }
    if (
      canonicalRecipientEmails(securityCheck.recipient_email) !==
      confirmedRecipientsCanonical
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Sécurité : les destinataires enregistrés ont changé depuis la confirmation. Aucun email n’a été envoyé.",
        },
        {
          status: 409,
        },
      );
    }
    if (
      securityCheck.website_audit_id !== prospection.website_audit_id ||
      securityCheck.company_id !== prospection.company_id
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Les données de la prospection ont changé. Rechargez la fiche avant de poursuivre.",
        },
        { status: 409 },
      );
    }
    const securityProposalType = normalizeProposalType(
      securityCheck.proposal_type,
    );
    if (securityProposalType !== proposalType) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Sécurité : le type de proposition a changé avant l’envoi. Rechargez la fiche avant de poursuivre.",
        },
        {
          status: 409,
        },
      );
    }
    const securityAttachmentUrl = securityCheck.attachment_url?.trim() || null;
    if (
      securityCheck.subject?.trim() !== subject ||
      securityCheck.email_content?.trim() !== originalContent
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Sécurité : le contenu de la prospection a changé avant l’envoi. Rechargez la fiche et vérifiez le message.",
        },
        {
          status: 409,
        },
      );
    }
    if (requiresPdf && securityAttachmentUrl !== attachmentUrl) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Sécurité : le PDF de la proposition a changé avant l’envoi. Rechargez la fiche et vérifiez la pièce jointe.",
        },
        {
          status: 409,
        },
      );
    }
    let proposalAttachment: {
      filename: string;
      content: Buffer;
      contentType: string;
    } | null = null;
    // Vérifier et réutiliser ces mêmes buffers pour l’archivage et SMTP.
    try {
      if (attachClientReport) {
        const document = await loadAuditReport(prospection);
        verifyPdfPreview(document, body.auditPreview);
        clientReportBuffer = document.buffer;
        clientReportFilename = document.filename;
      }
      if (requiresPdf && attachmentUrl) {
        const document = await loadProposalPdf({
          ...prospection,
          proposal_type: proposalType,
          before_image_url: securityCheck.before_image_url,
          after_image_url: securityCheck.after_image_url,
          attachment_url: attachmentUrl,
        });
        verifyPdfPreview(document, body.proposalPreview);
        proposalAttachment = {
          filename: document.filename,
          content: document.buffer,
          contentType: "application/pdf",
        };
      }
    } catch (error) {
      if (!(error instanceof AuditProspectionPdfError)) throw error;
      return NextResponse.json(
        { success: false, message: error.message, previewKind: error.kind },
        { status: error.status },
      );
    }
    if (testing)
      return commercialTest(body?.test, {
        id,
        companyId: prospection.company_id,
        revision: prospection.updated_at,
        kind: isResend ? "resend" : "audit",
        recipients: recipientEmails,
        subject,
        html: htmlContent,
        text: textContent,
        pdfs: [
          ...(proposalAttachment ? [proposalAttachment] : []),
          ...(attachClientReport && clientReportBuffer && clientReportFilename
            ? [{ filename: clientReportFilename, content: clientReportBuffer }]
            : []),
        ],
      });
    const attempt = body.attempt;
    if (typeof attempt !== "string" || !/^[0-9a-f-]{36}$/i.test(attempt))
      return refused("Confirmation absente. Rechargez la fiche.");
    const transition = async (
      action: string,
      data: Record<string, unknown> = {},
    ) => {
      const result = await supabaseAdmin.rpc("audit_mail_action", {
        p_id: id,
        p_attempt: attempt,
        p_action: action,
        p_revision: prospection.updated_at,
        p_data: data,
      });
      return !result.error && result.data === true;
    };
    const files = [];
    if (proposalAttachment) files.push(proposalAttachment);
    if (clientReportBuffer && clientReportFilename)
      files.push({
        filename: clientReportFilename,
        content: clientReportBuffer,
        contentType: "application/pdf",
      });
    const logo = await signatureLogo();
    const transporter = exchangeTransport(config);
    await transporter.verify();
    if (!(await allowedToSend(id, recipientEmails)))
      return refused(stopWarning);
    const folder = prospection.company_id + "/" + id + "/";
    const report = clientReportFilename
      ? folder + attempt + "-" + clientReportFilename
      : null;
    const proposalPath = proposalAttachment
      ? folder + "proposition-" + proposalType + "-" + attempt + "-lbmedia.pdf"
      : null;
    const proposal = proposalPath
      ? privateProposalReference(proposalPath, "archive")
      : null;
    const reserved = await transition("reserve", {
      company: prospection.company_id,
      audit: prospection.website_audit_id,
      name: body.companyName,
      mode: sendMode,
      previous: body.previous,
      recipient: recipientEmails.join(", "),
      subject,
      body: emailContent,
      html: htmlContent,
      text: textContent,
      report,
      proposal,
      files: files.map((f) => ({
        name: f.filename,
        sha256: createHash("sha256").update(f.content).digest("hex"),
      })),
    });
    if (!reserved)
      return refused(
        "Envoi bloqué. Vérifiez le suivi, les oppositions et les opérations en cours avant de recharger la fiche.",
      );
    let submitted = false;
    const uncertain =
      "Résultat à vérifier dans Exchange et le journal. Ne renvoyez pas ce message.";
    try {
      // Même tampon pour l’archive privée et SMTP. Jamais d’écrasement.
      const upload = async (path: string, bytes: Buffer) => {
        const { error } = await supabaseAdmin.storage
          .from(PRIVATE_PROSPECTION_PDF_BUCKET)
          .upload(path, bytes, {
            contentType: "application/pdf",
            cacheControl: "3600",
            upsert: false,
          });
        if (error) throw Error("Archive indisponible");
      };
      if (report && clientReportBuffer)
        await upload(report, clientReportBuffer);
      if (proposalPath && proposalAttachment)
        await upload(proposalPath, proposalAttachment.content);
      if (
        !(await allowedToSend(id, recipientEmails)) ||
        !(await transition("check"))
      ) {
        await transition("failed");
        return refused(stopWarning);
      }
      const attachments: Parameters<
        typeof transporter.sendMail
      >[0]["attachments"] = [
        ...files,
        {
          filename: SIGNATURE_LOGO_FILE,
          content: logo,
          contentType: "image/png",
          cid: SIGNATURE_LOGO_CID,
          contentDisposition: "inline",
        },
      ];
      submitted = true;
      const sendResult = await transporter.sendMail({
        from: {
          name: smtpFromName,
          address: smtpUser,
        },
        to:
          recipientEmails.length === 1 && recipientName
            ? {
                name: recipientName,
                address: recipientEmails[0],
              }
            : recipientEmails,
        replyTo: smtpUser,
        subject,
        text: textContent,
        html: htmlContent,
        attachments,
        headers: {
          "X-LBMedia-Office": "audit-prospection",
          "X-LBMedia-Prospection-ID": prospection.id,
          "X-LBMedia-Company-ID": prospection.company_id,
          "X-LBMedia-Audit-ID": prospection.website_audit_id,
          "X-LBMedia-Proposal-Type": proposalType,
          "X-LBMedia-Client-Report": attachClientReport
            ? "attached"
            : "not-attached",
        },
      });

      const accepted = sendResult.accepted.map((address) =>
        normalizeEmail(String(address)),
      );
      const complete = recipientEmails.every((email) =>
        accepted.includes(email),
      );
      const outcome = complete
        ? "accepted"
        : accepted.length
          ? "uncertain"
          : "failed";
      if (
        !(await transition(outcome, {
          messageId: sendResult.messageId ?? null,
        }))
      )
        return refused(uncertain, 502);
      if (!complete)
        return refused(
          accepted.length
            ? uncertain
            : "Exchange a refusé les destinataires. Aucun envoi accepté.",
          502,
        );
      if (!(await transition("archive")))
        return refused(
          "Message accepté par Exchange, archivage à vérifier. Ne renvoyez pas ce message.",
          502,
        );
      return NextResponse.json({
        success: true,
        resend: isResend,
        messageId: sendResult.messageId,
        recipientEmail: recipientEmails.join(", "),
        pdfAttached: files.length > 0,
        message:
          "Message accepté par Exchange. La livraison au destinataire reste à confirmer.",
      });
    } catch {
      // Si l’acceptation est déjà inscrite, cette transition ne peut pas l’effacer.
      await transition(submitted ? "uncertain" : "failed").catch(() => false);
      return refused(
        submitted
          ? uncertain
          : "Préparation interrompue avant SMTP. Vérifiez le journal.",
        502,
      );
    }
  } catch {
    return refused(
      "Envoi interrompu. Consultez le journal avant toute nouvelle tentative.",
      500,
    );
  }
}
