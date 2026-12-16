import { commercialTest, refused, testAccess } from "@/lib/commercial-test-email";
import { reservedRecipient } from "@/lib/test-address";
import { composeCommercialEmail, SIGNATURE_LOGO_CID, SIGNATURE_LOGO_FILE } from "@/lib/email-signature";
import { allowedToSend, stopWarning } from "@/lib/prospection-permission";
import {isValidEmail,exchangeConfig,exchangeTransport,signatureLogo} from "@/lib/prospection-exchange";
import {
  NextResponse,
} from "next/server";

import {
  AuditProspectionPdfError,
  loadAuditReport,
  loadProposalPdf,
  loadStoredProposal,
  PRIVATE_PROSPECTION_PDF_BUCKET,
  verifyPdfPreview,
} from "@/lib/audit-prospection-pdfs";
import {
  createInitialAuditProspectionMessage,
  createResentInitialAuditProspectionMessage,
  getAuditProspectionMessages,
} from "@/lib/audit-prospection-messages";
import {
  supabaseAdmin,
} from "@/lib/supabase-admin";
export const dynamic =
  "force-dynamic";
export const runtime =
  "nodejs";
export const maxDuration = 60;
type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};
type SendRequestBody = {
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
function normalizeEmail(
  value:
    | string
    | null
    | undefined
) {
  return (
    value
      ?.trim()
      .toLowerCase() ??
    ""
  );
}
function splitRecipientEmails(
  value:
    | string
    | null
    | undefined
) {
  return (
    value ?? ""
  )
    .split(/[,\n;]+/)
    .map((email) =>
      normalizeEmail(
        email
      )
    )
    .filter(Boolean);
}
function normalizeRecipientEmails(
  value:
    | string
    | null
    | undefined
) {
  return Array.from(
    new Set(
      splitRecipientEmails(
        value
      )
    )
  );
}
function canonicalRecipientEmails(
  value:
    | string
    | null
    | undefined
) {
  return normalizeRecipientEmails(
    value
  )
    .slice()
    .sort()
    .join(",");
}
function normalizeProposalType(
  value: unknown
): ProposalType {
  if (
    value ===
      "optimization" ||
    value ===
      "optimization_redesign" ||
    value ===
      "redesign" ||
    value ===
      "new_website"
  ) {
    return value;
  }
  return "optimization";
}
function proposalRequiresPdf(
  proposalType: ProposalType
) {
  return (
    proposalType !==
    "optimization"
  );
}
export { POST as PUT };
export async function POST(
  request: Request,
  context: RouteContext
) {
  const testing = request.method === "PUT";
  if (testing && !(await testAccess(request))) return refused("Accès refusé.",403);
  try {
    const config=exchangeConfig();
    const {smtpHost,smtpPort,smtpUser,smtpPassword,smtpFromName}=config;
    if (
      !smtpHost ||
      !smtpUser ||
      !smtpPassword
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "La configuration SMTP OVH est incomplète.",
        },
        {
          status: 500,
        }
      );
    }
    if (
      !Number.isFinite(
        smtpPort
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Le port SMTP OVH est invalide.",
        },
        {
          status: 500,
        }
      );
    }
    let body:
      | SendRequestBody
      | null = null;
    try {
      body =
        (await request.json()) as SendRequestBody;
    } catch {
      body =
        null;
    }
    if (testing !== (body != null && Object.hasOwn(body, "test"))) return refused("Mode invalide.",400);
    const sendMode = body?.sendMode === undefined ? "initial" : body.sendMode;
    if (sendMode !== "initial" && sendMode !== "resend") return NextResponse.json({ success: false, message: "Mode d’envoi invalide." }, { status: 400 });
    const isResend = sendMode === "resend";
    const attachClientReport =
      body?.attachClientReport === true;
    const confirmedRecipientValue =
      typeof body
        ?.confirmedRecipientEmail ===
      "string"
        ? body.confirmedRecipientEmail
        : "";
    const confirmedRecipientEmails =
      normalizeRecipientEmails(
        confirmedRecipientValue
      );
    const confirmedRecipientsCanonical =
      canonicalRecipientEmails(
        confirmedRecipientValue
      );
    if (
      confirmedRecipientEmails.length ===
        0
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Confirmation des destinataires manquante. Envoi annulé.",
        },
        {
          status: 400,
        }
      );
    }
    const invalidConfirmedRecipient =
      confirmedRecipientEmails.find(
        (email) =>
          !isValidEmail(
            email
          )
      );
    if (
      invalidConfirmedRecipient
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            `Adresse e-mail destinataire invalide : ${invalidConfirmedRecipient}`,
        },
        {
          status: 400,
        }
      );
    }
    const {
      id,
    } = await context.params;
    const {
      data:
        prospection,
      error:
        prospectionError,
    } = await supabaseAdmin
      .from(
        "audit_prospections"
      )
      .select(
        `
          id,
          company_id,
          updated_at,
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
        `
      )
      .eq(
        "id",
        id
      )
      .maybeSingle();
    if (
      prospectionError
    ) {
      throw new Error(
        `Impossible de charger la prospection : ${prospectionError.message}`
      );
    }
    if (!prospection) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Prospection introuvable.",
        },
        {
          status: 404,
        }
      );
    }
    if (!prospection.website_audit_id) return NextResponse.json({success:false,message:"Utilisez la prospection Dot."},{status:409});
    if (isResend) {
      if (!prospection.sent_at) return NextResponse.json({ success: false, message: "Cette prospection n’a pas encore été envoyée. Utilisez l’envoi initial." }, { status: 409 });
      if (prospection.status !== "sent" && prospection.status !== "follow_up") return NextResponse.json({ success: false, message: "Cette prospection ne peut pas être renvoyée dans son état actuel." }, { status: 409 });
      const messages = await getAuditProspectionMessages(prospection.id);
      if (messages.some((item) => item.message_type === "follow_up")) return NextResponse.json({ success: false, message: "Une relance a déjà été envoyée. Le renvoi de l’audit initial n’est plus disponible." }, { status: 409 });
      if (prospection.follow_up_at) {
        const followUpTime = new Date(prospection.follow_up_at).getTime();
        if (Number.isNaN(followUpTime) || followUpTime <= Date.now()) return NextResponse.json({ success: false, message: "La relance programmée est arrivée à échéance. Utilisez l’action de relance." }, { status: 409 });
      }
    } else {
      if (prospection.status === "sent" || prospection.sent_at) return NextResponse.json({ success: false, message: "Cette prospection a déjà été envoyée." }, { status: 409 });
      if (prospection.status !== "ready") return NextResponse.json({ success: false, message: "La prospection n’est pas au statut Prête. Envoi annulé." }, { status: 409 });
    }
    const proposalType =
      normalizeProposalType(
        prospection.proposal_type
      );
    const requiresPdf =
      proposalRequiresPdf(
        proposalType
      );
    const recipientEmail =
      prospection
        .recipient_email
        ?.trim();
    const recipientEmails =
      normalizeRecipientEmails(
        recipientEmail
      );
    if (recipientEmails.some(reservedRecipient)) return refused("Adresse réservée aux tests internes.");
    const storedRecipientsCanonical =
      canonicalRecipientEmails(
        recipientEmail
      );
    if (
      recipientEmails.length ===
        0
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Aucune adresse e-mail destinataire n'est enregistrée.",
        },
        {
          status: 400,
        }
      );
    }
    const invalidStoredRecipient =
      recipientEmails.find(
        (email) =>
          !isValidEmail(
            email
          )
      );
    if (
      invalidStoredRecipient
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            `Adresse e-mail destinataire invalide : ${invalidStoredRecipient}`,
        },
        {
          status: 400,
        }
      );
    }
    if (
      storedRecipientsCanonical !==
      confirmedRecipientsCanonical
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Sécurité : les destinataires confirmés ne correspondent pas aux destinataires actuellement enregistrés. Aucun email n’a été envoyé.",
          storedRecipientEmail:
            recipientEmail,
        },
        {
          status: 409,
        }
      );
    }
    const recipientName =
      prospection
        .recipient_name
        ?.trim();
    const subject =
      prospection
        .subject
        ?.trim();
    const originalContent =
      prospection
        .email_content
        ?.trim();
    const { body: emailContent, html: htmlContent, text: textContent } =
      composeCommercialEmail(originalContent ?? "", "smtp");
    const storedAttachmentUrl =
      prospection
        .attachment_url
        ?.trim() ||
      null;
    const attachmentUrl =
      requiresPdf
        ? storedAttachmentUrl
        : null;
    if (
      !subject
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "L'objet de l'e-mail est vide.",
        },
        {
          status: 400,
        }
      );
    }
    if (
      !emailContent
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Le contenu de l'e-mail est vide.",
        },
        {
          status: 400,
        }
      );
    }
    if (
      requiresPdf &&
      !attachmentUrl
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Cette proposition nécessite un PDF. Générez la projection avant l’envoi.",
        },
        {
          status: 400,
        }
      );
    }
    let clientReportBuffer:
      | Buffer
      | null = null;
    let clientReportFilename:
      | string
      | null = null;

    const {
      data:
        securityCheck,
      error:
        securityCheckError,
    } = await supabaseAdmin
      .from(
        "audit_prospections"
      )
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
        `
      )
      .eq(
        "id",
        prospection.id
      )
      .maybeSingle();
    if (
      securityCheckError ||
      !securityCheck
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Impossible de vérifier les informations avant l’envoi. Aucun email n’a été envoyé.",
        },
        {
          status: 500,
        }
      );
    }
    if (isResend) {
      if (!securityCheck.sent_at || (securityCheck.status !== "sent" && securityCheck.status !== "follow_up")) return NextResponse.json({ success: false, message: "Le suivi de cette prospection a changé. Aucun email n’a été envoyé." }, { status: 409 });
      const securityMessages = await getAuditProspectionMessages(prospection.id);
      if (securityMessages.some((item) => item.message_type === "follow_up")) return NextResponse.json({ success: false, message: "Une relance a déjà été envoyée. Aucun renvoi de l’audit initial n’a été effectué." }, { status: 409 });
      if (securityCheck.follow_up_at) {
        const securityFollowUpTime = new Date(securityCheck.follow_up_at).getTime();
        if (Number.isNaN(securityFollowUpTime) || securityFollowUpTime <= Date.now()) return NextResponse.json({ success: false, message: "La relance programmée est arrivée à échéance. Aucun renvoi n’a été effectué." }, { status: 409 });
      }
    } else {
      if (securityCheck.status === "sent" || securityCheck.sent_at) return NextResponse.json({ success: false, message: "Cette prospection est déjà enregistrée comme envoyée." }, { status: 409 });
      if (securityCheck.status !== "ready") return NextResponse.json({ success: false, message: "Le statut de la prospection a changé. Aucun email n’a été envoyé." }, { status: 409 });
    }
    if (
      canonicalRecipientEmails(
        securityCheck.recipient_email
      ) !==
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
        }
      );
    }
    if (securityCheck.website_audit_id !== prospection.website_audit_id || securityCheck.company_id !== prospection.company_id) {
      return NextResponse.json({ success: false, message: "Les données de la prospection ont changé. Rechargez la fiche avant de poursuivre." }, { status: 409 });
    }
    const securityProposalType =
      normalizeProposalType(
        securityCheck.proposal_type
      );
    if (
      securityProposalType !==
      proposalType
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Sécurité : le type de proposition a changé avant l’envoi. Rechargez la fiche avant de poursuivre.",
        },
        {
          status: 409,
        }
      );
    }
    const securityAttachmentUrl =
      securityCheck
        .attachment_url
        ?.trim() ||
      null;
    if (
      securityCheck.subject
        ?.trim() !==
        subject ||
      securityCheck.email_content
        ?.trim() !==
        originalContent
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Sécurité : le contenu de la prospection a changé avant l’envoi. Rechargez la fiche et vérifiez le message.",
        },
        {
          status: 409,
        }
      );
    }
    if (
      requiresPdf &&
      securityAttachmentUrl !==
        attachmentUrl
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Sécurité : le PDF de la proposition a changé avant l’envoi. Rechargez la fiche et vérifiez la pièce jointe.",
        },
        {
          status: 409,
        }
      );
    }
    let proposalAttachment: { filename: string; content: Buffer; contentType: string } | null = null;
    // Vérifier et réutiliser ces mêmes buffers pour l’archivage et SMTP.
    try {
      if (attachClientReport) {
        const document = await loadAuditReport(prospection);
        if (!isResend) verifyPdfPreview(document, body?.auditPreview);
        clientReportBuffer = document.buffer;
        clientReportFilename = document.filename;
      }
      if (requiresPdf && attachmentUrl) {
        const document = isResend
          ? await loadStoredProposal(prospection, attachmentUrl)
          : await loadProposalPdf({
              ...prospection,
              proposal_type: proposalType,
              before_image_url: securityCheck.before_image_url,
              after_image_url: securityCheck.after_image_url,
              attachment_url: attachmentUrl,
            });
        if (!isResend) verifyPdfPreview(document, body?.proposalPreview);
        proposalAttachment = { filename: document.filename, content: document.buffer, contentType: "application/pdf" };
      }
    } catch (error) {
      if (!(error instanceof AuditProspectionPdfError)) throw error;
      return NextResponse.json(
        { success: false, message: error.message, previewKind: error.kind },
        { status: error.status }
      );
    }
    if (testing) return commercialTest(body?.test, {
      id, companyId:prospection.company_id, revision:prospection.updated_at, kind:isResend ? "resend" : "audit",
      recipients:recipientEmails, subject, html:htmlContent, text:textContent,
      pdfs: [
        ...(proposalAttachment ? [proposalAttachment] : []),
        ...(attachClientReport && clientReportBuffer && clientReportFilename
          ? [{ filename:clientReportFilename, content:clientReportBuffer }] : []),
      ],
    });
    // Conserver exactement les octets du PDF qui seront joints à cet envoi.
    // Un chemin unique empêche un renvoi d'écraser un document précédent.
    let clientReportStoragePath: string | null = null;
    if (attachClientReport && clientReportBuffer && clientReportFilename) {
      clientReportStoragePath =
        `${prospection.company_id}/${prospection.id}/${crypto.randomUUID()}-${clientReportFilename}`;

      const { error: reportUploadError } = await supabaseAdmin.storage
        .from(PRIVATE_PROSPECTION_PDF_BUCKET)
        .upload(clientReportStoragePath, clientReportBuffer, {
          contentType: "application/pdf",
          cacheControl: "3600",
          upsert: false,
        });

      if (reportUploadError) {
        return NextResponse.json(
          {
            success: false,
            message: `Impossible d'archiver le compte rendu d'audit : ${reportUploadError.message}. Aucun email n'a été envoyé.`,
          },
          { status: 500 }
        );
      }
    }

    let signatureLogoBuffer:
      | Buffer
      | null = null;
    try {
      signatureLogoBuffer =
        await signatureLogo();
    } catch (logoError) {
      console.error(
        "Impossible de charger le logo de signature LBMedia",
        logoError
      );
      return NextResponse.json(
        {
          success: false,
          message:
            "Impossible de charger le logo de la signature LBMedia. Aucun email n’a été envoyé.",
        },
        {
          status: 500,
        }
      );
    }
    const transporter=exchangeTransport(config);
    await transporter.verify();

    const attachments:
      Parameters<
        typeof transporter.sendMail
      >[0]["attachments"] =
      [];
    if (proposalAttachment) attachments.push(proposalAttachment);
    if (
      attachClientReport &&
      clientReportBuffer &&
      clientReportFilename
    ) {
      attachments.push({
        filename:
          clientReportFilename,
        content:
          clientReportBuffer,
        contentType:
          "application/pdf",
      });
    }

    attachments.push({
      filename:
        SIGNATURE_LOGO_FILE,
      content:
        signatureLogoBuffer,
      contentType:
        "image/png",
      cid:
        SIGNATURE_LOGO_CID,
      contentDisposition:
        "inline",
    });
    if (!(await allowedToSend(prospection.id, recipientEmails))) {
      return NextResponse.json({ success: false, message: stopWarning }, { status: 409 });
    }
    const sendResult =
      await transporter.sendMail({
        from: {
          name:
            smtpFromName,
          address:
            smtpUser,
        },
        to:
          recipientEmails.length ===
            1 &&
          recipientName
            ? {
                name:
                  recipientName,
                address:
                  recipientEmails[0],
              }
            : recipientEmails,
        replyTo:
          smtpUser,
        subject,
        text:
          textContent,
        html:
          htmlContent,
        attachments,
        headers: {
          "X-LBMedia-Office":
            "audit-prospection",
          "X-LBMedia-Prospection-ID":
            prospection.id,
          "X-LBMedia-Company-ID":
            prospection.company_id,
          "X-LBMedia-Audit-ID":
            prospection.website_audit_id,
          "X-LBMedia-Proposal-Type":
            proposalType,
          "X-LBMedia-Client-Report":
            attachClientReport
              ? "attached"
              : "not-attached",
        },
      });
    const accepted =
      sendResult.accepted.map(
        (address) =>
          normalizeEmail(
            String(
              address
            )
          )
      );
    const rejectedRecipients =
      recipientEmails.filter(
        (recipient) =>
          !accepted.includes(
            recipient
          )
      );
    if (
      rejectedRecipients.length >
      0
    ) {
      console.error(
        "SMTP n'a pas accepté tous les destinataires",
        {
          prospectionId:
            prospection.id,
          proposalType,
          recipientEmails,
          rejectedRecipients,
          accepted:
            sendResult.accepted,
          rejected:
            sendResult.rejected,
          response:
            sendResult.response,
        }
      );
      return NextResponse.json(
        {
          success: false,
          message:
            `Le serveur SMTP n’a pas confirmé l’acceptation de tous les destinataires (${rejectedRecipients.join(
              ", "
            )}). Le statut n’a pas été modifié.`,
          messageId:
            sendResult.messageId,
        },
        {
          status: 502,
        }
      );
    }
    const sentAt =
      new Date()
        .toISOString();
    if (isResend) {
      const {
        error:
          resendTraceError,
      } = await supabaseAdmin
        .from(
          "audit_prospections"
        )
        .update({
          // Un renvoi sans compte rendu ne doit pas effacer l'archive initiale.
          ...(attachClientReport
            ? {
                sent_client_report_attached: true,
                sent_client_report_path: clientReportStoragePath,
              }
            : {}),
          updated_at: sentAt,
        })
        .eq(
          "id",
          prospection.id
        );

      if (
        resendTraceError
      ) {
        console.error(
          "Audit renvoyé mais traçabilité des pièces jointes non enregistrée",
          {
            prospectionId:
              prospection.id,
            error:
              resendTraceError.message,
          }
        );

        return NextResponse.json(
          {
            success: false,
            sent: true,
            message:
              "L’audit a été renvoyé, mais la traçabilité des pièces jointes n’a pas pu être enregistrée. Ne renvoyez pas l’email.",
            messageId:
              sendResult.messageId,
            sentAt,
          },
          {
            status: 500,
          }
        );
      }

      let archivedMessage = null;
      try {
        archivedMessage = await createResentInitialAuditProspectionMessage({ auditProspectionId: prospection.id, recipientEmail: recipientEmails.join(", "), subject, emailContent, htmlContent, attachmentUrl, smtpMessageId: sendResult.messageId ?? null, sentAt });
      } catch (historyError) {
        console.error("Audit renvoyé mais historique commercial non créé", historyError);
        return NextResponse.json({ success: false, sent: true, message: "L’audit a été renvoyé, mais son archivage a échoué. Ne renvoyez pas l’email.", messageId: sendResult.messageId, sentAt }, { status: 500 });
      }
      return NextResponse.json({ success: true, resend: true, message: "Audit renvoyé avec succès. La date de relance reste inchangée.", messageId: sendResult.messageId, sentAt, sequenceNumber: archivedMessage.sequence_number, recipientEmail: recipientEmails.join(", ") });
    }
    const {
      error: auditStatusError,
    } = await supabaseAdmin
      .from(
        "website_audits"
      )
      .update({
        status: "sent",
      })
      .eq(
        "id",
        prospection.website_audit_id
      )
      .neq(
        "status",
        "completed"
      );
    if (auditStatusError) {
      console.error(
        "Prospection envoyée mais statut de l’audit non mis à jour",
        {
          prospectionId:
            prospection.id,
          auditId:
            prospection.website_audit_id,
          error:
            auditStatusError.message,
        }
      );
    }
    const {
      data:
        updated,
      error:
        updateError,
    } = await supabaseAdmin
      .from(
        "audit_prospections"
      )
      .update({
        status:
          "sent",
        sent_at:
          sentAt,
        sent_subject:
          subject,
        sent_email_content:
          emailContent,
        sent_html_content:
          htmlContent,
        sent_attachment_url:
          attachmentUrl,
        sent_client_report_attached:
          attachClientReport,
        sent_client_report_path:
          clientReportStoragePath,
        smtp_message_id:
          sendResult.messageId ??
          null,
        updated_at:
          sentAt,
      })
      .eq(
        "id",
        prospection.id
      )
      .eq(
        "status",
        "ready"
      )
      .eq(
        "recipient_email",
        recipientEmail
      )
      .select("\\*")
      .maybeSingle();
    if (
      updateError ||
      !updated
    ) {
      console.error(
        "E-mail envoyé mais statut non enregistré",
        {
          prospectionId:
            prospection.id,
          proposalType,
          messageId:
            sendResult.messageId,
          recipients:
            recipientEmails,
          accepted:
            sendResult.accepted,
          rejected:
            sendResult.rejected,
          response:
            sendResult.response,
          error:
            updateError
              ?.message ??
            "Mise à jour refusée par la vérification de sécurité.",
        }
      );
      return NextResponse.json(
        {
          success: false,
          sent: true,
          message:
            "L'e-mail a été accepté par le serveur SMTP, mais LBMedia Office n'a pas réussi à enregistrer le statut Envoyée. Ne renvoyez pas l'e-mail.",
          messageId:
            sendResult.messageId,
        },
        {
          status: 500,
        }
      );
    }
    try {
      await createInitialAuditProspectionMessage({
        auditProspectionId:
          prospection.id,
        recipientEmail,
        subject,
        emailContent,
        htmlContent,
        attachmentUrl,
        smtpMessageId:
          sendResult.messageId ??
          null,
        sentAt,
      });
    } catch (
      historyError
    ) {
      console.error(
        "E-mail envoyé et archivé, mais historique commercial non créé",
        {
          prospectionId:
            prospection.id,
          proposalType,
          messageId:
            sendResult.messageId,
          sentAt,
          error:
            historyError instanceof Error
              ? historyError.message
              : historyError,
        }
      );
    }
    console.info(
      "Prospection audit envoyée",
      {
        prospectionId:
          prospection.id,
        companyId:
          prospection.company_id,
        auditId:
          prospection.website_audit_id,
        proposalType,
        pdfAttached:
          requiresPdf,
        recipient:
          recipientEmail,
        sentAt,
        messageId:
          sendResult.messageId,
        accepted:
          sendResult.accepted,
        rejected:
          sendResult.rejected,
        response:
          sendResult.response,
      }
    );
    return NextResponse.json({
      success: true,
      message:
        "E-mail envoyé avec succès.",
      messageId:
        sendResult.messageId,
      sentAt,
      recipientEmail:
        recipientEmails.join(
          ", "
        ),
      recipientEmails,
      proposalType,
      pdfAttached:
        requiresPdf,
      prospection:
        updated,
    });
  } catch (error) {
    console.error(
      "Erreur envoi prospection audit",
      error
    );
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Une erreur est survenue pendant l'envoi de l'e-mail.",
      },
      {
        status: 500,
      }
    );
  }
}
