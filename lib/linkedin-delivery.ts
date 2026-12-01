import type { Publication } from "@/lib/news";
import { linkedInMessage, LinkedInPreparationError, type LinkedInAttempt } from "@/lib/linkedin-contract";

type Input = { publicationId: string; revision: number; requestId: string; source: "manual" | "scheduler";
  scheduledAt: string | null; actorId: string | null };
type Result = { status: number; success: boolean; message: string; publication?: Publication;
  attemptId?: string; uncertain?: boolean; blocked?: boolean };
export type DeliveryDependencies = {
  rpc: <T>(name: string, args: Record<string, unknown>) => Promise<T>;
  prepare: (snapshot: Record<string, unknown>) => Promise<unknown>;
  send: (prepared: unknown) => Promise<Response>;
};
/** No production dependency: all side effects are injected, including the remote POST. */
export async function deliverLinkedIn(input: Input, deps: DeliveryDependencies): Promise<Result> {
  let attempt: LinkedInAttempt;
  try {
    const reservation = await deps.rpc<{ attempt: LinkedInAttempt }>("reserve_linkedin_attempt", {
      p_publication_id: input.publicationId, p_expected_revision: input.revision,
      p_request_id: input.requestId, p_source: input.source,
      p_expected_scheduled_at: input.scheduledAt, p_actor_user_id: input.actorId,
    });
    attempt = reservation.attempt;
  } catch (error) { return { status: 409, success: false, blocked: true, message: linkedInMessage(error) }; }
  if (attempt.state !== "reserved") return {
    status: attempt.state === "succeeded" ? 200 : 409, success: attempt.state === "succeeded",
    attemptId: attempt.id, blocked: attempt.state !== "succeeded",
    uncertain: attempt.state === "uncertain" || attempt.state === "sending",
    message: attempt.state === "succeeded" ? "Cette diffusion a déjà été enregistrée. Aucun nouvel envoi." : "Cette tentative existe déjà. Consulte son état avant de continuer.",
  };
  let httpStatus: number | null = null;
  let preparationReason: string | null = null;
  const finish = async (outcome: string, postId: string | null, code: string | null) =>
    deps.rpc<{ publication: Publication }>("finish_linkedin_attempt", {
      p_attempt_id: attempt.id, p_expected_revision: input.revision, p_outcome: outcome,
      p_external_post_id: postId, p_error_code: code,
      p_http_status: httpStatus, p_preparation_reason: preparationReason,
    });
  let prepared: unknown;
  try { prepared = await deps.prepare(attempt.snapshot); }
  catch (error) {
    preparationReason = error instanceof LinkedInPreparationError ? error.reason : null;
    try { const result = await finish("rejected", null, "preparation_failed");
      return { status: 502, success: false, attemptId: attempt.id, publication: result.publication,
        message: "Préparation LinkedIn interrompue avant la création du post. Consulte l’historique." };
    } catch { return { status: 503, success: false, blocked: true, attemptId: attempt.id,
      message: "Préparation interrompue ; son enregistrement n’a pas été confirmé. Vérifie la tentative avant de réessayer." }; }
  }
  try {
    const start = await deps.rpc<{ may_send: boolean }>("start_linkedin_send", {
      p_attempt_id: attempt.id, p_expected_revision: input.revision,
    });
    if (!start.may_send) return { status: 409, success: false, blocked: true, attemptId: attempt.id,
      message: "Un autre traitement a déjà pris en charge cette diffusion. Aucun nouvel envoi." };
  } catch { return { status: 503, success: false, blocked: true, uncertain: true, attemptId: attempt.id,
    message: "Autorisation d’envoi non confirmée. Ne relance pas cette tentative sans vérifier son état." }; }
  let outcome = "uncertain", code: string | null = "network_uncertain", postId: string | null = null;
  try {
    const response = await deps.send(prepared);
    httpStatus = response.status;
    if (response.ok) {
      const rawId = response.headers.get("x-restli-id");
      if (rawId && !/^urn:li:[A-Za-z0-9:_-]{1,153}$/.test(rawId)) code = "response_uncertain";
      else { outcome = "succeeded"; code = null; postId = rawId; }
    } else if ([400, 401, 403, 404, 405, 413, 415, 422].includes(response.status)) {
      outcome = "rejected"; code = "linkedin_refused";
    } else code = "response_uncertain";
    // Never parse or log a raw error body: it may contain provider secrets.
    if (response.body) await response.body.cancel();
  } catch { /* The POST may have succeeded. Keep the reservation blocking. */ }
  try {
    const result = await finish(outcome, postId, code);
    return { status: outcome === "succeeded" ? 200 : outcome === "rejected" ? 502 : 409,
      success: outcome === "succeeded", publication: result.publication, attemptId: attempt.id,
      uncertain: outcome === "uncertain", blocked: outcome === "uncertain",
      message: outcome === "succeeded" ? "Publication LinkedIn effectuée." : outcome === "rejected"
        ? "LinkedIn a explicitement refusé la publication. Le motif est conservé dans l’historique."
        : "Résultat LinkedIn incertain. Aucune republication automatique ; vérification manuelle obligatoire." };
  } catch { return { status: 503, success: false, blocked: true, uncertain: true, attemptId: attempt.id,
    message: "Le résultat de diffusion n’a pas pu être enregistré. Le post peut exister : ne le republie pas avant résolution manuelle." }; }
}
