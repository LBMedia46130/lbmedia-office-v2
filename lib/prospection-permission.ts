import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
export const stopWarning =
  "Envoi bloqué. Vérifiez le destinataire, la fiche et les oppositions ou arrêts à qualifier dans le suivi commercial.";
export async function allowedToSend(id: string, recipients: string[]) {
  const { data, error } = await supabaseAdmin.rpc("prospection_allowed", {
    p_id: id,
    p_to: recipients.join(","),
  });
  return !error && data === true;
}
