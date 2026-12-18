import { commercialTest, refused } from "@/lib/commercial-test-email";
import { reservedRecipient } from "@/lib/test-address";
import { composeCommercialEmail, SIGNATURE_LOGO_CID, SIGNATURE_LOGO_FILE } from "@/lib/email-signature";
import { consistentFacts } from "@/lib/dot-facts";
import { officeUser } from "@/lib/office-sales-user";
import { allowedToSend, stopWarning } from "@/lib/prospection-permission";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { randomUUID } from "node:crypto";
import { dotContext } from "@/lib/dot-context";
import { generate, type Task } from "@/lib/dot-penelope";
import {
  field,
  parseWork,
  publicCopyAllowed,
  followsBrief,
} from "@/lib/dot-prospection";
import { openAIModels, unavailableOpenAIModel } from "@/lib/openai-models";
import {
  exchangeConfig,
  exchangeTransport,
  signatureLogo,
  isValidEmail,
} from "@/lib/prospection-exchange";

export const maxDuration = 90;
function failure(message: string, status = 400) {
  return Response.json({ success: false, message }, { status });
}
type Params = { params: Promise<{ id: string; opportunityId: string }> };
export { POST as PUT };
export async function POST(request: Request, { params }: Params) {
  if (!(await officeUser())) return failure("Accès refusé.", 403);
  if (
    request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return failure("Requête refusée.", 403);

  if (process.env.VERCEL_ENV === "preview")
    return failure("Prévisualisation en lecture seule.", 403);
  const { id, opportunityId } = await params;
  if (![id, opportunityId].every((s) => /^[a-f0-9-]{36}$/i.test(s)))
    return failure("Fiche invalide.");
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 90000) return failure("Brouillon trop long.", 413);
    body = JSON.parse(raw);
    if (!body || typeof body.action !== "string")
      return failure("Action absente.");
  } catch {
    return failure("Requête invalide.");
  }
  const action: string = body.action;
  const testing = request.method === "PUT";
  if (testing !== Object.hasOwn(body,"test") || (testing && !["send","sendFollow"].includes(action)))
    return refused("Mode invalide.",400);
  const loaded = await dotContext(id, opportunityId).catch(() => null);
  if (!loaded)
    return failure(
      "Opportunité indisponible. Vérifiez la fiche et la migration Dot.",
      404,
    );
  const { context, row, messages, active } = loaded;
  if (action === "call" && !loaded.callAllowed)
    return failure(
      "Appel bloqué. Vérifiez les oppositions et les arrêts à qualifier.",
      409,
    );
  if (body.revision !== (row?.updated_at ?? null))
    return failure(
      "Version modifiée. Rechargez la page avant de continuer.",
      409,
    );
  if (row?.dot_pending)
    return failure(
      "Envoi en attente de vérification dans Exchange. Ne renvoyez pas le message.",
      409,
    );
  const write = async (
    op: string,
    data: object,
    revision: string | null = row?.updated_at ?? null,
  ) => {
    const result = await supabaseAdmin.rpc("dot_prospection_write", {
      p_id: opportunityId,
      p_revision: revision,
      p_action: op,
      p_data: data,
    });
    if (result.error || !result.data)
      throw Error(result.error?.message === "pending" ? "pending" : result.error?.message === "blocked" ? "blocked" : "stale");
    return result.data as string;
  };
  const refresh = () => {
    revalidatePath("/companies/prospection");
    revalidatePath("/companies/" + id + "/dot/" + opportunityId);
  };
  const conflict = (e: unknown) =>
    failure(
      e instanceof Error && e.message === "pending"
        ? "Envoi ou test en cours ou à vérifier dans Exchange. Ne renvoyez pas le message."
        : e instanceof Error && e.message === "blocked"
        ? stopWarning
        : "La fiche a changé ou l’enregistrement a échoué. Rechargez la page.",
      409,
    );
  if (action === "track") {
    if (
      !row?.sent_at ||
      !["follow_up", "stopped", "replied"].includes(body.status)
    )
      return failure("Suivi invalide.");
    try {
      const followUpAt = body.followUpAt
        ? new Date(body.followUpAt).toISOString()
        : null;
      await write("track", { status: body.status, followUpAt });
      refresh();
      return Response.json({ success: true });
    } catch (e) {
      return conflict(e);
    }
  }
  const follow = action === "follow" || action === "sendFollow";
  if (
    follow &&
    (!row?.sent_at ||
      row.status !== "follow_up" ||
      row.replied_at ||
      !row.follow_up_at ||
      Date.parse(row.follow_up_at) > Date.now() ||
      !messages.length)
  )
    return failure("Relance indisponible ou non échue.", 409);
  if (!follow && row && (row.status !== "draft" || row.sent_at))
    return failure("Ce message n’est plus un brouillon.", 409);
  const number =
    messages.filter((m) => m.message_type === "follow_up").length + 1;
  const last = messages.at(-1);
  let work;
  try {
    work = parseWork(follow || action === "send" ? row?.dot_work : body.work);
  } catch {
    return failure("Brouillon invalide ou trop long. Vérifiez les champs.");
  }
  if (action === "save") {
    if (work.recipient && !context.addresses.includes(work.recipient))
      return failure(
        "Sélectionnez une adresse enregistrée sur cette fiche ou dans cette opportunité.",
      );
    try {
      const revision = await write("save", work);
      refresh();
      return Response.json({ success: true, revision, work });
    } catch (e) {
      return conflict(e);
    }
  }
  if (["analysis", "email", "call", "follow"].includes(action)) {
    try {
      const result = await generate(
        context,
        work,
        action as Task,
        follow ? last : undefined,
      );
      if (follow && "body" in result)
        return Response.json({
          success: true,
          followUp: {
            number,
            subject: result.subject,
            emailContent: result.body,
            recipientEmail: row?.recipient_email,
            previousMessageId: last?.id,
          },
        });
      return Response.json({ success: true, result });
    } catch (e) {
      return e instanceof Error && e.message === "unconfirmed"
        ? failure(
            "Un fait non confirmé a été écarté. Vérifiez vos confirmations ou demandez une autre formulation.",
          )
        : (unavailableOpenAIModel(
            e,
            follow ? openAIModels.followUp : openAIModels.editorial,
          ) ??
            failure(
              "Pénélope n’a pas pu proposer un contenu conforme. Votre brouillon reste intact.",
              502,
            ));
    }
  }
  if (!["send", "sendFollow"].includes(action) || !row || !active)
    return failure("Envoi indisponible.");
  const recipient = row.recipient_email;
  if (recipient && reservedRecipient(recipient)) return refused("Adresse réservée aux tests internes.");
  if (
    !follow &&
    (context.addresses.length > 1 ||
      (body.addresses &&
        JSON.stringify(body.addresses) !==
          JSON.stringify(context.addresses))) &&
    body.reviewedAddresses !== JSON.stringify(context.addresses)
  )
    return Response.json(
      {
        success: false,
        message:
          "Les coordonnées ont changé ou plusieurs adresses sont disponibles. Vérifiez le destinataire avant l’envoi.",
        addresses: context.addresses,
      },
      { status: 409 },
    );
  if (
    !recipient ||
    recipient !== body.confirmedRecipientEmail ||
    !context.addresses.includes(recipient) ||
    !isValidEmail(recipient) ||
    /[\s,;<>"\\]/.test(recipient)
  )
    return failure(
      "L’adresse confirmée ne correspond pas au destinataire enregistré.",
    );
  if (follow && (body.number !== number || body.previousMessageId !== last?.id))
    return failure("Relance obsolète.", 409);
  let subject, email;
  try {
    subject = field(follow ? body.subject : row.subject, 240, true);
    email = field(follow ? body.emailContent : row.email_content, 10000, true);
    if (
      /[\r\n]/.test(subject) ||
      !publicCopyAllowed(subject + " " + email, context.presence) ||
      !consistentFacts(subject + " " + email, work) ||
      !followsBrief(subject + " " + email, work)
    )
      throw Error();
  } catch {
    return failure(
      "Vérifiez l’objet et le message. Respectez les canaux choisis et retirez les sources, les prix et les affirmations non vérifiées.",
    );
  }
  const original = email;
  const { body: composedBody, html, text } = composeCommercialEmail(original, "smtp");
  email = composedBody;
  if (!email) return failure("Message vide.");
  if (testing) return commercialTest(body.test, {
    id:row.id, revision:row.updated_at, companyId:id, kind:follow ? "dot_follow" : "dot",
    recipients:[recipient], subject, html, text,
  });
  const token = randomUUID();
  let revision;
  try {
    revision = await write("claim", {
      token,
      recipient,
      subject,
      original,
      body: email,
      html,
      kind: follow ? "follow_up" : "initial",
      sequence: follow ? number : 1,
    });
  } catch (e) {
    return conflict(e);
  }
  let started = false;
  let accepted = false;
  try {
    const config = exchangeConfig();
    if (
      !config.smtpHost ||
      !config.smtpUser ||
      !config.smtpPassword ||
      !Number.isFinite(config.smtpPort)
    )
      throw Error();
    const logo = await signatureLogo();
    const transport = exchangeTransport(config);
    await transport.verify();
    if (!(await allowedToSend(row.id, [recipient]))) {
      await write("failed", { token, error: stopWarning }, revision);
      refresh();
      return failure(stopWarning, 409);
    }
    started = true;
    const info = await transport.sendMail({
      from: { name: config.smtpFromName, address: config.smtpUser },
      replyTo: config.smtpUser,
      to: recipient,
      subject,
      html,
      text,
      inReplyTo: last?.smtp_message_id || undefined,
      references: messages.flatMap((m) =>
        m.smtp_message_id ? [m.smtp_message_id] : [],
      ),
      headers: {
        "X-LBMedia-Office": "audit-prospection",
        "X-LBMedia-Prospection-ID": row.id,
        "X-LBMedia-Company-ID": id,
      },
      attachments: [
        {
          filename: SIGNATURE_LOGO_FILE,
          content: logo,
          contentType: "image/png",
          cid: SIGNATURE_LOGO_CID,
          contentDisposition: "inline",
        },
      ],
    });
    accepted = info.accepted.some((a) => String(a).toLowerCase() === recipient);
    if (!accepted) throw Error();
    await write("accepted", { token, messageId: info.messageId }, revision);
  } catch (e) {
    const rejected =
      !accepted &&
      (!started ||
        (e !== null && typeof e === "object" &&
          "responseCode" in e &&
          Number(e.responseCode) >= 400 && Number(e.responseCode) < 600));
    const error = rejected
      ? "Échec SMTP avant acceptation. Vérifiez la configuration ou le destinataire."
      : accepted
        ? "Accepté par Exchange, archivage à vérifier. Ne renvoyez pas le message."
        : "Résultat SMTP incertain. Vérifiez Exchange avant toute nouvelle tentative.";
    if (!accepted)
      await write(
        rejected ? "failed" : "uncertain",
        { token, error },
        revision,
      ).catch(() => null);
    refresh();
    return Response.json(
      { success: false, sent: accepted, message: error },
      { status: 502 },
    );
  }
  refresh();
  return Response.json({
    success: true,
    sent: true,
    sequenceNumber: follow ? number : 1,
    message: "Message accepté par Exchange. Livraison non confirmée.",
  });
}
