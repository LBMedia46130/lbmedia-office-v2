// Seuls les motifs d’affichage traversent la frontière serveur/client.
export type DeliveryLocks = Record<string, string | null>;

type Delivery = {
  status: string;
  channel: string;
  google_business_delivery?: { phase: string; reason?: string } | null;
  brevo_send_approved_at?: string | null;
};

export function scheduledBlock(row: Delivery, locks: DeliveryLocks) {
  if (row.status !== "scheduled") return null;
  if (row.channel === "google_business") {
    const delivery = row.google_business_delivery;
    if (!delivery) return "Date conservée dans Office. Confirme la programmation sur Google depuis l’éditeur.";
    if (delivery.phase === "scheduled") return delivery.reason ?? null;
    if (delivery.phase === "processing") return "En cours de traitement par Google.";
    if (delivery.phase === "submitting") return "Transmission à vérifier auprès de Google.";
    if (delivery.reason) return delivery.reason;
  }
  const lock = locks[row.channel];
  if (lock) return lock;
  if (row.channel === "brevo" && !row.brevo_send_approved_at) {
    return "Brevo attend une autorisation explicite pour cette version de la newsletter.";
  }
  return null;
}
