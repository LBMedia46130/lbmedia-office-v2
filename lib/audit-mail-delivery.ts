import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { allowedToSend } from "@/lib/prospection-permission";
import { refused } from "@/lib/commercial-test-email";

type Delivery = {
  id: string;
  revision: string;
  attempt: unknown;
  recipients: string[];
  payload: Record<string, unknown>;
  prepare: () => Promise<void>;
  receipt?: (messageId: string) => Promise<Record<string, unknown>>;
  submit: () => Promise<{
    accepted: unknown[];
    rejected: unknown[];
    messageId: string;
  }>;
};

// Chaque RPC est une transaction courte. Seul le propriétaire de la
// réservation ayant réussi le passage unique à SMTP appelle submit().
export async function deliverAuditMail({
  id,
  revision,
  attempt,
  recipients,
  payload,
  prepare,
  receipt,
  submit,
}: Delivery) {
  if (typeof attempt !== "string" || !/^[0-9a-f-]{36}$/i.test(attempt))
    return refused("Confirmation absente. Rechargez la fiche.");
  async function transition(
    action: string,
    data: Record<string, unknown> = {},
  ) {
    const result = await supabaseAdmin.rpc("audit_mail_action", {
      p_id: id,
      p_revision: revision,
      p_attempt: attempt,
      p_action: action,
      p_data: data,
    });
    return !result.error && result.data === true;
  }
  const blocked =
    "Envoi bloqué. Vérifiez le dossier, les documents et les opérations en cours avant de recharger la fiche.";
  if (!(await transition("reserve", payload))) return refused(blocked);
  const uncertain =
    "Résultat à vérifier dans Exchange et le journal. Ne renvoyez pas ce message.";
  const missing =
    "Message accepté par Exchange, archivage à vérifier. Ne renvoyez pas ce message.";
  try {
    await prepare();
    if (!(await allowedToSend(id, recipients)) || !(await transition("check")))
      throw Error("blocked");
  } catch {
    const saved = await transition("failed", { reason: "before_smtp" }).catch(
      () => false,
    );
    return refused(
      saved
        ? blocked
        : "Préparation interrompue. Vérifiez la réservation avant toute nouvelle tentative.",
    );
  }
  let info: Awaited<ReturnType<Delivery["submit"]>>;
  try {
    info = await submit();
  } catch (error) {
    const code =
      error && typeof error === "object" && "responseCode" in error
        ? Number(error.responseCode)
        : 0;
    const rejected = code >= 400 && code < 600;
    const saved = await transition(rejected ? "failed" : "uncertain", {
      code: code || null,
    }).catch(() => false);
    return refused(
      rejected && saved ? "Message refusé par Exchange." : uncertain,
      502,
    );
  }
  const accepted = info.accepted.map((address) =>
    String(address).trim().toLowerCase(),
  );
  const complete = recipients.every((email) => accepted.includes(email));
  const rejected =
    !accepted.length &&
    recipients.every((email) =>
      info.rejected.some(
        (value) => String(value).trim().toLowerCase() === email,
      ),
    );
  const outcome = complete ? "accepted" : rejected ? "failed" : "uncertain";
  const result = {
    messageId: info.messageId ?? null,
    accepted,
    rejected: info.rejected,
  };
  const recorded = await transition(outcome, result).catch(() => false);
  if (!recorded) {
    // Le premier appel peut avoir abouti malgré une réponse perdue.
    // Seule la trace est répétée, jamais l'appel SMTP.
    await transition(outcome, result).catch(() => false);
    return refused(complete ? missing : uncertain, 502);
  }
  if (!complete)
    return refused(rejected ? "Message refusé par Exchange." : uncertain, 502);
  if (!(await transition("archive").catch(() => false)))
    return refused(missing, 502);
  // Un incident de lecture après archivage ne remet jamais en cause le succès.
  const details = await receipt?.(info.messageId).catch(() => ({}));
  return Response.json({
    ...details,
    success: true,
    resend: payload.mode === "resend",
    messageId: info.messageId,
    recipientEmail: recipients.join(", "),
    recipientEmails: recipients,
    pdfAttached: Boolean(payload.report || payload.proposal),
    message:
      "Message accepté par Exchange. La livraison au destinataire reste à confirmer.",
  });
}
