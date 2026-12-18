import { deliverAuditMail } from "@/lib/audit-mail-delivery";
import { commercialTest, refused, testAccess } from "@/lib/commercial-test-email";
import { reservedRecipient } from "@/lib/test-address";
import { composeCommercialEmail, SIGNATURE_LOGO_CID, SIGNATURE_LOGO_FILE } from "@/lib/email-signature";
import { allowedToSend, stopWarning } from "@/lib/prospection-permission";
import { signatureLogo } from "@/lib/prospection-exchange";
import {
  NextResponse,
} from "next/server";
import nodemailer from "nodemailer";
import {
  getLatestAuditProspectionMessage,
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
  attempt?: unknown;
  revision?: unknown;
  due?: unknown;
  previousMessageId?: unknown;
  confirmedRecipientEmail?: unknown;
  subject?: unknown;
  emailContent?: unknown;
};

function getBooleanEnv(
  value:
    | string
    | undefined
) {
  return (
    value
      ?.trim()
      .toLowerCase() ===
    "true"
  );
}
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
function isValidEmail(
  value: string
) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
    value
  );
}
export { POST as PUT };
export async function POST(
  request: Request,
  context: RouteContext
) {
  const testing = request.method === "PUT";
  if (!(await testAccess(request))) return refused("Accès refusé.",403);
  try {
    const smtpHost =
      process.env
        .OVH_SMTP_HOST
        ?.trim();
    const smtpPort =
      Number(
        process.env
          .OVH_SMTP_PORT ??
          "587"
      );
    const smtpSecure =
      getBooleanEnv(
        process.env
          .OVH_SMTP_SECURE
      );
    const smtpUser =
      process.env
        .OVH_SMTP_USER
        ?.trim();
    const smtpPassword =
      process.env
        .OVH_SMTP_PASSWORD;
    const smtpFromName =
      process.env
        .OVH_SMTP_FROM_NAME
        ?.trim() ||
      "Laurent Barrès - LBMedia";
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
    const subject =
      typeof body?.subject ===
      "string"
        ? body.subject.trim()
        : "";
    const { body: emailContent, html: htmlContent, text: textContent } =
      composeCommercialEmail(typeof body?.emailContent === "string" ? body.emailContent : "", "smtp");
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
    if (!subject) {
      return NextResponse.json(
        {
          success: false,
          message:
            "L’objet de la relance est obligatoire.",
        },
        {
          status: 400,
        }
      );
    }
    if (!emailContent) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Le contenu de la relance est obligatoire.",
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
          recipient_email,
          recipient_name,
          sent_at,
          follow_up_at,
          replied_at,
          smtp_message_id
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
    if (!prospection?.website_audit_id) {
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
    if (
      prospection.status ===
      "replied"
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Cette prospection est marquée comme ayant reçu une réponse.",
        },
        {
          status: 409,
        }
      );
    }
    if (
      prospection.status !==
      "follow_up"
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Cette prospection n’est pas au statut de relance.",
        },
        {
          status: 409,
        }
      );
    }
    if (
      !prospection.sent_at
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Aucun premier envoi n’est enregistré.",
        },
        {
          status: 409,
        }
      );
    }
    if (
      !prospection.follow_up_at
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Aucune date de relance n’est enregistrée.",
        },
        {
          status: 409,
        }
      );
    }
    const followUpTime =
      new Date(
        prospection.follow_up_at
      ).getTime();
    if (
      Number.isNaN(
        followUpTime
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "La date de relance enregistrée est invalide.",
        },
        {
          status: 409,
        }
      );
    }
    if (
      followUpTime >
      Date.now()
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "La date de relance n’est pas encore arrivée.",
        },
        {
          status: 409,
        }
      );
    }
    const recipientEmail =
      prospection
        .recipient_email
        ?.trim();
    if (!recipientEmail) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Aucune adresse e-mail destinataire n’est enregistrée.",
        },
        {
          status: 400,
        }
      );
    }
    const recipientEmails =
      normalizeRecipientEmails(
        recipientEmail
      );
    if (recipientEmails.some(reservedRecipient)) return refused("Adresse réservée aux tests internes.");
    const storedRecipientsCanonical =
      canonicalRecipientEmails(
        recipientEmail
      );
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
            "Sécurité : les destinataires confirmés ne correspondent pas aux destinataires enregistrés. Aucun email n’a été envoyé.",
        },
        {
          status: 409,
        }
      );
    }
    /**
 * Historique existant :*
 * on l'utilise aussi pour empêcher un double envoi*
 * si la relance a déjà été envoyée mais que la fiche*
 * n'a pas encore été rafraîchie.*
 */
    const latestMessage =
      await getLatestAuditProspectionMessage(
        prospection.id
      );
    if (
      latestMessage &&
      latestMessage.message_type ===
        "follow_up"
    ) {
      const latestMessageTime =
        new Date(
          latestMessage.sent_at
        ).getTime();
      if (
        Number.isFinite(
          latestMessageTime
        ) &&
        latestMessageTime >=
          followUpTime
      ) {
        return NextResponse.json(
          {
            success: false,
            message:
              "Cette relance a déjà été envoyée.",
          },
          {
            status: 409,
          }
        );
      }
    }
    /**
 * Nouvelle lecture juste avant SMTP.*
 */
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
          recipient_email,
          follow_up_at,
          replied_at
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
            "Impossible de vérifier la prospection avant l’envoi. Aucun email n’a été envoyé.",
        },
        {
          status: 500,
        }
      );
    }
    if (
      securityCheck.status !==
      "follow_up" ||
      securityCheck.replied_at
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Le suivi de cette prospection a changé. Aucun email n’a été envoyé.",
        },
        {
          status: 409,
        }
      );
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
            "Sécurité : les destinataires ont changé avant l’envoi.",
        },
        {
          status: 409,
        }
      );
    }
    if (
      securityCheck.follow_up_at !==
      prospection.follow_up_at
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "La date de relance a été modifiée. Rechargez la fiche avant d’envoyer.",
        },
        {
          status: 409,
        }
      );
    }
    if (!body || body.revision !== prospection.updated_at || body.due !== prospection.follow_up_at ||
      body.previousMessageId !== (latestMessage?.id ?? null))
      return refused("La relance ou le dossier a changé. Rechargez la fiche.");
    const auditContext = {
      mode: "follow_up", company: prospection.company_id, audit: prospection.website_audit_id,
      due: prospection.follow_up_at, previous: latestMessage?.id ?? null,
      recipient: recipientEmails.join(", "), subject,
    };
    if (testing) return commercialTest(body.test, {
      auditContext,
      id, companyId:prospection.company_id, revision:prospection.updated_at, kind:"audit_follow",
      recipients:recipientEmails, subject, html:htmlContent, text:textContent,
    });
    const recipientName =
      prospection
        .recipient_name
        ?.trim();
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
    const transporter =
      nodemailer.createTransport({
        host:
          smtpHost,
        port:
          smtpPort,
        secure:
          smtpSecure,
        auth: {
          user:
            smtpUser,
          pass:
            smtpPassword,
        },
        tls: {
          minVersion:
            "TLSv1.2",
        },
      });


    const threadMessageId =
      latestMessage
        ?.smtp_message_id
        ?.trim() ||
      prospection
        .smtp_message_id
        ?.trim() ||
      null;
    if (!(await allowedToSend(prospection.id, recipientEmails))) {
      return NextResponse.json({ success: false, message: stopWarning }, { status: 409 });
    }
    return await deliverAuditMail({
      id, revision: prospection.updated_at, attempt: body.attempt, recipients: recipientEmails,
      payload: { ...auditContext, body: emailContent, html: htmlContent, text: textContent, threadMessageId },
      prepare: async () => { await transporter.verify(); },
      receipt: async (messageId) => {
        const [latest, updated] = await Promise.all([
          getLatestAuditProspectionMessage(id),
          supabaseAdmin.from("audit_prospections").select("*").eq("id", id).maybeSingle(),
        ]);
        if (!latest || latest.smtp_message_id !== messageId || !updated.data) return {};
        return {
          sentAt: latest.sent_at, nextFollowUpAt: updated.data.follow_up_at,
          sequenceNumber: latest.sequence_number, prospection: updated.data,
        };
      },
      submit: () => transporter.sendMail({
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
        /**
*         \* La relance est rattachée au fil du précédent*
*         \* message lorsque l'identifiant SMTP est disponible.*
*         \*/
        inReplyTo:
          threadMessageId ??
          undefined,
        references:
          threadMessageId
            ? [
                threadMessageId,
              ]
            : undefined,
        attachments: [
          {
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
          },
        ],
        headers: {
          "X-LBMedia-Office":
            "audit-prospection-follow-up",
          "X-LBMedia-Prospection-ID":
            prospection.id,
          "X-LBMedia-Company-ID":
            prospection.company_id,
          "X-LBMedia-Audit-ID":
            prospection.website_audit_id,
          "X-LBMedia-Message-Type":
            "follow-up",
        },
      }),
    });
  } catch {
    return refused("Relance interrompue. Vérifiez le journal avant toute nouvelle tentative.", 500);
  }
}
