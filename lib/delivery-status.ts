// Seuls les motifs d’affichage traversent la frontière serveur/client.
export type DeliveryLocks = Record<string, string | null>;

type Delivery = {
  status: string;
  channel: string;
  brevo_send_approved_at?: string | null;
};

export function scheduledBlock(row: Delivery, locks: DeliveryLocks) {
  if (row.status !== "scheduled") return null;
  const lock = locks[row.channel];
  if (lock) return lock;
  if (row.channel === "brevo" && !row.brevo_send_approved_at) {
    return "Brevo attend une autorisation explicite pour cette version de la newsletter.";
  }
  return null;
}
