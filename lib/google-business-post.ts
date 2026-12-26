export type GoogleBusinessDelivery = {
  phase: "queued" | "submitting" | "scheduled" | "processing" | "live" | "rejected" | "uncertain" | "cancelled";
  requestedAt: string | null;
  initialRequestedAt?: string;
  postName?: string;
  operation?: "create" | "move" | "cancel";
  targetAt?: string;
  reason?: string;
  history?: { phase: "rejected" | "cancelled"; at: string; postName?: string; requestedAt: string | null }[];
};

export function googleBusinessUrl(value: string) {
  const url = URL.parse(value.trim());
  return url && ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url : null;
}

export function googleBusinessPost(content: string, link: string, image: string | null, scheduledTime?: string) {
  const url = googleBusinessUrl(link);
  return {
    languageCode: "fr-FR",
    topicType: "STANDARD",
    summary: content.trim(),
    ...(url ? { callToAction: { actionType: "LEARN_MORE", url: url.href } } : {}),
    ...(image ? { media: [{ mediaFormat: "PHOTO", sourceUrl: image }] } : {}),
    ...(scheduledTime ? { scheduledTime } : {}),
  };
}

export function googleBusinessLocked(delivery?: GoogleBusinessDelivery | null) {
  return !!delivery && delivery.phase !== "cancelled";
}
