export type LinkedInMode = "legacy" | "paused" | "transactional";
export type LinkedInAttemptState = "reserved" | "sending" | "succeeded" | "rejected" | "uncertain" | "cancelled";
export class LinkedInPreparationError extends Error {
  constructor(readonly reason: "connection_unavailable" | "connection_expired" | "media_failed") { super(reason); }
}
export type LinkedInAttempt = {
  id: string; revision: number; state: LinkedInAttemptState; source: string;
  created_at: string; updated_at: string; published_at: string | null;
  published_url: string | null; error_code: string | null; error_message: string | null;
  snapshot: Record<string, unknown>;
};
export type LinkedInHistory = {
  mode: LinkedInMode; revision: number | null; blocked: boolean; visualLocked: boolean;
  effectiveImageUrl: string | null; effectiveImageAlt: string | null;
  attempts: LinkedInAttempt[];
  events: { id: string; event_type: string; created_at: string; deletion_declared: boolean;
    deletion_api_verified: boolean; reason_message: string | null; snapshot: Record<string, unknown> }[];
};
export const isRevision = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
export const isUuid = (value: unknown): value is string => typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

const messages: Record<string, string> = {
  LI_DISABLED: "Le parcours LinkedIn est temporairement suspendu.",
  LI_STALE_REVISION: "Cette publication a changé. Recharge les données avant de continuer.",
  LI_STALE_SCHEDULE: "Cette programmation n’est plus à jour. Aucun envoi effectué.",
  LI_ATTEMPT_IN_PROGRESS: "Une diffusion est en cours ou son résultat reste incertain. Aucune nouvelle tentative n’est autorisée.",
  LI_ATTEMPT_BLOCKS_DELETE: "La suppression est bloquée pendant une diffusion en cours ou incertaine.",
  LI_VISUAL_LOCKED: "Le visuel est conservé car ce contenu a déjà été diffusé ou est en cours de diffusion.",
  LI_GROUP_VISUAL_LOCKED: "Le visuel commun reste verrouillé après une diffusion du groupe.",
  LI_RESET_REQUIRED: "Confirme d’abord la suppression sur LinkedIn pour remettre ce contenu en brouillon.",
  LI_CONFIRMATION_REQUIRED: "La confirmation de suppression manuelle sur LinkedIn est obligatoire.",
  LI_MANUAL_RESOLUTION_REQUIRED: "Le résultat doit être vérifié et résolu manuellement.",
  LI_WORKER_STOP_CONFIRMATION_REQUIRED: "Confirme aussi la fin de l’ancien traitement avant de résoudre ce résultat.",
  LI_IDEMPOTENCY_CONFLICT: "Cette action a déjà été utilisée avec des données différentes. Recharge la publication.",
  LI_RPC_REQUIRED: "Cette transition doit utiliser le parcours LinkedIn sécurisé.",
  LI_NOT_READY: "Valide le contenu avant de le publier.",
  LI_NOT_PUBLISHED: "Seule une publication LinkedIn publiée peut être remise en brouillon.",
};
export function linkedInMessage(error: unknown): string {
  const raw = typeof error === "object" && error !== null && "message" in error ? String(error.message) : "";
  const code = raw.match(/\bLI_[A-Z_]+\b/)?.[0] ??
    (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : undefined);
  return (code && messages[code]) || "Opération LinkedIn indisponible. Recharge les données et vérifie l’historique avant toute nouvelle tentative.";
}
