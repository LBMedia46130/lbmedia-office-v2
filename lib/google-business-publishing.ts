import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import type { Publication } from "@/lib/news";
import { googleBusinessPost, googleBusinessUrl, type GoogleBusinessDelivery } from "@/lib/google-business-post";
import {
  GoogleBusinessError, googleBusinessHttpError, googleBusinessParent, googleBusinessRequest, googleBusinessToken, googlePostsUrl,
} from "@/lib/google-business-api";
import { googleBusinessArticleIsPublic, googleArticleMargin } from "@/lib/google-business-wordpress";
import { parisDateTimeToUtc } from "@/lib/paris-date-time";

type Action = "publish" | "schedule" | "cancel" | "refresh" | "reset";
type RemotePost = { name?: string; state?: string; scheduledTime?: string; searchUrl?: string };
const delayMessage = "L’échéance demandée est dépassée. Choisis une nouvelle date ou confirme une publication immédiate.";
const waitingMessage = "En attente de l’accès public à l’article WordPress. Prévois un passage du planificateur Office après la mise en ligne et au moins deux minutes avant Google. Sinon, choisis une heure plus tardive.";
const uncertainMessage = "Résultat Google incertain. Vérifie la publication sur la fiche avant toute nouvelle tentative.";
const margin = googleArticleMargin;
const stale = 120_000;
export const googleBusinessPublishingAllowed = () => process.env.ALLOW_GOOGLE_BUSINESS_PUBLISHING === "true";

export async function readGooglePublication(id: string): Promise<Publication> {
  const { data, error } = await supabaseAdmin.from("publications").select("*").eq("id", id).eq("channel", "google_business").maybeSingle();
  if (error) throw new GoogleBusinessError("Impossible de charger la publication Google Business.", 503);
  if (!data) throw new GoogleBusinessError("Publication Google Business introuvable.", 404);
  return data;
}

export async function resolveGoogleBusinessImage(row: Publication) {
  const image = row.image_url?.trim();
  if (image || !row.news_id) return image || null;
  const { data, error } = await supabaseAdmin.from("news").select("image_url").eq("id", row.news_id).maybeSingle();
  if (error) throw new GoogleBusinessError("Le visuel commun n’a pas pu être vérifié.", 503);
  return data?.image_url?.trim() || null;
}

async function save(row: Publication, delivery: GoogleBusinessDelivery, publishedUrl?: string | null): Promise<Publication> {
  const updatedAt = new Date(Math.max(Date.now(), (Date.parse(row.updated_at) || 0) + 1)).toISOString();
  const previous = row.google_business_delivery;
  const initialRequestedAt = (previous?.phase !== "cancelled" ? previous?.initialRequestedAt ?? previous?.requestedAt : null)
    ?? row.scheduled_at ?? delivery.requestedAt;
  if (initialRequestedAt) delivery = { ...delivery, initialRequestedAt };
  const history = previous?.history ?? [];
  if (delivery.phase === "cancelled" && previous && (previous.postName || previous.phase === "rejected")) {
    delivery = { ...delivery, history: [...history, { phase: previous.phase === "rejected" ? "rejected" : "cancelled",
      at: updatedAt, postName: previous.postName, requestedAt: previous.requestedAt }] };
  } else if (history.length) delivery = { ...delivery, history };
  const status = delivery.phase === "live" ? "published" : delivery.phase === "cancelled" ? "ready"
    : ["rejected", "uncertain"].includes(delivery.phase) ? "failed"
    : delivery.requestedAt ? "scheduled" : "ready";
  const update = supabaseAdmin.from("publications")
    .update({ google_business_delivery: delivery, status, scheduled_at: status === "published" || status === "ready" ? null : delivery.requestedAt,
      updated_at: updatedAt, ...(status === "published" ? { published_at: row.published_at ?? updatedAt, published_url: publishedUrl ?? row.published_url } : {}) })
    .eq("id", row.id).eq("channel", "google_business");
  const { data, error } = await (row.updated_at ? update.eq("updated_at", row.updated_at) : update.is("updated_at", null))
    .select("*").maybeSingle();
  if (error) throw new GoogleBusinessError("Office n’a pas pu enregistrer l’état Google. Actualise avant de réessayer.", 503);
  if (!data) throw new GoogleBusinessError("La publication a changé ou est en cours de traitement. Actualise son état.", 409);
  return data;
}

async function saveRemote(row: Publication, delivery: GoogleBusinessDelivery, post: RemotePost) {
  const postName = post.name;
  if (!postName || !validPostName(postName) || (delivery.postName && delivery.postName !== postName)) {
    return save(row, { ...delivery, phase: "uncertain", reason: uncertainMessage });
  }
  const phases = { SCHEDULED: "scheduled", PROCESSING: "processing", LIVE: "live", REJECTED: "rejected" } as const;
  const phase = phases[post.state as keyof typeof phases];
  if (!phase) return save(row, { ...delivery, postName, phase: "uncertain", reason: uncertainMessage });
  const expected = delivery.targetAt ?? delivery.requestedAt;
  const confirmed = Date.parse(post.scheduledTime ?? "");
  const dateMatches = !!expected && confirmed === Date.parse(expected);
  if (phase === "scheduled" && !dateMatches) {
    return save(row, { ...delivery, postName, phase: "uncertain", reason: "Google ne confirme pas la date demandée. Vérifie la programmation sur la fiche." });
  }
  const publicUrl = phase === "live" && post.searchUrl && googleBusinessUrl(post.searchUrl)?.protocol === "https:" ? post.searchUrl : null;
  const next = {
    phase, postName, requestedAt: phase === "scheduled" || dateMatches ? expected : delivery.requestedAt,
    ...(phase === "rejected" ? { reason: "Google a refusé la publication. Vérifie le motif sur la fiche LBMedia." } : {}),
  };
  if (next.phase === row.google_business_delivery?.phase && next.requestedAt === row.google_business_delivery.requestedAt &&
      next.postName === row.google_business_delivery.postName && (!publicUrl || row.published_url === publicUrl)) return row;
  return save(row, next, publicUrl);
}

function validPostName(name: string) {
  const prefix = googleBusinessParent() + "/localPosts/";
  return name.startsWith(prefix) && /^[a-z0-9_-]+$/i.test(name.slice(prefix.length));
}

async function readRemote(name: string, token: string) {
  if (!validPostName(name)) throw new GoogleBusinessError("L’identifiant Google ne correspond pas à la fiche LBMedia configurée.", 409);
  const response = await googleBusinessRequest(googlePostsUrl + "/" + name, token).catch(() => {
    throw new GoogleBusinessError("Google ne répond pas. Le statut enregistré est conservé.", 502);
  });
  const post: RemotePost | null = response.ok ? await response.json().catch(() => null) : null;
  if (response.ok && post?.name !== name) throw new GoogleBusinessError("Google n’a pas confirmé l’identifiant du post.", 502);
  return { response, post };
}

async function refresh(row: Publication) {
  const delivery = row.google_business_delivery;
  if (!delivery || !["submitting", "scheduled", "processing", "uncertain"].includes(delivery.phase)) return row;
  if (delivery.phase === "submitting") {
    if (Date.now() - Date.parse(row.updated_at) < stale) return row;
    return save(row, { ...delivery, phase: "uncertain", reason: uncertainMessage });
  }
  if (!delivery.postName) return row;
  const { response, post } = await readRemote(delivery.postName, await googleBusinessToken());
  if (response.status === 404 && delivery.operation === "cancel") {
    return save(row, { phase: "cancelled", requestedAt: delivery.requestedAt, postName: delivery.postName });
  }
  if (!response.ok || !post) throw googleBusinessHttpError(response.status);
  if (delivery.operation === "move" && post.state === "SCHEDULED" && Date.parse(post.scheduledTime ?? "") === Date.parse(delivery.requestedAt ?? "")) {
    return save(row, { phase: "scheduled", postName: delivery.postName, requestedAt: delivery.requestedAt,
      reason: "Google indique toujours l’ancienne échéance. Vérifie la date avant de recommencer." });
  }
  if (delivery.operation === "cancel" && post.state === "SCHEDULED") {
    return save(row, { phase: "scheduled", postName: delivery.postName, requestedAt: delivery.requestedAt,
      reason: "Google indique que le post est toujours programmé." });
  }
  return saveRemote(row, delivery, post);
}

async function changeRemoteSchedule(row: Publication, delivery: GoogleBusinessDelivery, action: "move" | "cancel", targetAt?: string) {
  if (!delivery.postName || delivery.phase !== "scheduled") throw new GoogleBusinessError("La programmation Google doit être confirmée avant cette modification.", 409);
  const token = await googleBusinessToken();
  const { response, post } = await readRemote(delivery.postName, token);
  if (!response.ok || !post) throw googleBusinessHttpError(response.status);
  if (post.name !== delivery.postName || post.state !== "SCHEDULED" ||
      Date.parse(post.scheduledTime ?? "") !== Date.parse(delivery.requestedAt ?? "") ||
      (targetAt && Date.parse(targetAt) - Date.now() < margin) || !(Date.parse(post.scheduledTime ?? "") - Date.now() >= margin)) {
    throw new GoogleBusinessError("L’échéance est trop proche ou Google a déjà changé l’état du post. Actualise le statut.", 409);
  }
  const claim: GoogleBusinessDelivery = { ...delivery, phase: "submitting", operation: action, ...(targetAt ? { targetAt } : {}) };
  const reserved = await save(row, claim);
  const endpoint = googlePostsUrl + "/" + delivery.postName;
  const result = await googleBusinessRequest(endpoint + (action === "move" ? "?updateMask=scheduledTime" : ""),
    token, action === "move" ? "PATCH" : "DELETE", targetAt ? { scheduledTime: targetAt } : undefined).catch(() => null);
  if (action === "cancel" && result?.ok) return save(reserved, { phase: "cancelled", requestedAt: delivery.requestedAt, postName: delivery.postName });
  if (action === "move" && result?.ok) {
    const remote = await result.json().catch(() => null);
    if (remote) return saveRemote(reserved, claim, remote);
  }
  return save(reserved, { ...claim, phase: "uncertain", reason: uncertainMessage });
}

async function create(row: Publication, requestedAt: string | null, fromQueue = false) {
  if (fromQueue && (row.status !== "scheduled" || !requestedAt || !Number.isFinite(Date.parse(requestedAt)) ||
      Date.parse(requestedAt) !== Date.parse(row.scheduled_at ?? ""))) {
    throw new GoogleBusinessError("La date de la file Google ne correspond plus à la publication.", 409);
  }
  if (row.published_at || row.published_url) throw new GoogleBusinessError("Une diffusion antérieure est enregistrée. Vérifie la fiche Google.", 409);
  if (!row.content.trim()) throw new GoogleBusinessError("Le texte Google Business est vide.", 400);
  const link = (row.link_url ?? "").trim();
  const url = googleBusinessUrl(link);
  if ((link || row.call_to_action === "En savoir plus") && !url) {
    throw new GoogleBusinessError("Le bouton « En savoir plus » nécessite une URL HTTP ou HTTPS valide.", 400);
  }
  const links = new Set([url?.href, ...(row.content.match(/https?:\/\/[^\s<>\])]+/gi) ?? [])]);
  if (requestedAt && Date.parse(requestedAt) - Date.now() < margin) {
    if (fromQueue && row.google_business_delivery?.reason !== delayMessage) {
      return save(row, { phase: "queued", requestedAt, reason: delayMessage });
    }
    if (fromQueue) return row;
    throw new GoogleBusinessError("Choisis une échéance située au moins deux minutes dans le futur.", 400);
  }
  let conflict = false;
  const reachable = await Promise.all([...links].map(link => googleBusinessArticleIsPublic(row.news_id, link ? googleBusinessUrl(link) : null, date => {
    if (date && requestedAt && Date.parse(requestedAt) - Date.parse(date) <= margin) conflict = true;
  })));
  if (conflict && !fromQueue) throw new GoogleBusinessError("Horaires incompatibles. Google exige un article accessible au moins deux minutes avant l’échéance. Décale Google après la mise en ligne et le prochain contrôle Office.", 409);
  if (reachable.includes(false)) {
    if (!requestedAt) throw new GoogleBusinessError(waitingMessage, 409);
    if (fromQueue && row.google_business_delivery?.reason === waitingMessage) return row;
    return save(row, { phase: "queued", requestedAt, reason: waitingMessage });
  }
  const image = await resolveGoogleBusinessImage(row);
  if (image && !googleBusinessUrl(image)) throw new GoogleBusinessError("L’URL du visuel Google Business est invalide.", 400);
  const parent = googleBusinessParent();
  const token = await googleBusinessToken();
  if (requestedAt && Date.parse(requestedAt) - Date.now() < margin) {
    return save(row, { phase: "queued", requestedAt, reason: delayMessage });
  }
  const claim: GoogleBusinessDelivery = { phase: "submitting", operation: "create", requestedAt };
  const reserved = await save(row, claim);
  const response = await googleBusinessRequest(googlePostsUrl + "/" + parent + "/localPosts", token, "POST",
    googleBusinessPost(row.content, link, image, requestedAt ?? undefined)).catch(() => null);
  if (response?.ok) {
    const remote = await response.json().catch(() => null);
    if (remote) return saveRemote(reserved, claim, remote);
  }
  if (response && [400, 401, 403, 404, 422, 429].includes(response.status)) {
    return save(reserved, { phase: "rejected", requestedAt, reason: googleBusinessHttpError(response.status).message });
  }
  return save(reserved, { ...claim, phase: "uncertain", reason: uncertainMessage });
}

export async function googleBusinessAction(row: Publication, action: Action, date?: unknown) {
  const delivery = row.google_business_delivery;
  if (action === "refresh") return refresh(row);
  if (!googleBusinessPublishingAllowed()) throw new GoogleBusinessError("La diffusion Google Business est désactivée.", 403);
  let requestedAt: string | null = null;
  if (action === "schedule") {
    try { requestedAt = parisDateTimeToUtc(date); }
    catch (error) { throw new GoogleBusinessError((error as Error).message, 400); }
  }
  if (requestedAt && Date.parse(requestedAt) - Date.now() < margin) {
    throw new GoogleBusinessError("Choisis une échéance située au moins deux minutes dans le futur.", 400);
  }
  if (row.status === "published" || delivery?.phase === "live") throw new GoogleBusinessError("Cette publication est archivée comme publiée.", 409);
  if (action === "reset" && delivery?.phase === "rejected") {
    return save(row, { phase: "cancelled", requestedAt: null, reason: "Tentative refusée archivée. Corrige le contenu avant toute nouvelle diffusion." });
  }
  if (action === "reset") throw new GoogleBusinessError("Seule une publication refusée peut être remise en préparation.", 409);
  if (delivery?.phase === "scheduled") {
    if (action === "schedule") {
      const links = [row.link_url, ...(row.content.match(/https?:\/\/[^\s<>\])]+/gi) ?? [])];
      for (const link of links) {
        if (link && !await googleBusinessArticleIsPublic(row.news_id, googleBusinessUrl(link))) throw new GoogleBusinessError(waitingMessage, 409);
      }
    }
    if (action !== "publish") return changeRemoteSchedule(row, delivery, action === "cancel" ? "cancel" : "move", requestedAt ?? undefined);
    throw new GoogleBusinessError("Annule d’abord la programmation Google confirmée avant de publier immédiatement.", 409);
  }
  if (action === "cancel" && (delivery?.phase === "queued" || (!delivery && row.status === "scheduled"))) {
    return save(row, { phase: "cancelled", requestedAt: delivery?.requestedAt ?? row.scheduled_at });
  }
  if (action === "cancel" || (delivery && !["cancelled", "queued"].includes(delivery.phase)) ||
      !["ready", "scheduled"].includes(row.status)) throw new GoogleBusinessError("Ce statut ne permet pas cette action Google Business.", 409);
  return create(row, requestedAt);
}

export async function syncGoogleBusinessPublications() {
  const now = new Date().toISOString();
  const withMargin = new Date(Date.now() + margin).toISOString();
  const staleBefore = new Date(Date.now() - stale).toISOString();
  const { data, error } = await supabaseAdmin.from("publications").select("*").eq("channel", "google_business")
    .or([
      "google_business_delivery->>phase.eq.processing",
      "and(google_business_delivery->>phase.eq.uncertain,google_business_delivery->>postName.not.is.null)",
      "and(google_business_delivery->>phase.eq.submitting,updated_at.lt." + staleBefore + ")",
      "and(google_business_delivery->>phase.eq.scheduled,scheduled_at.lte." + now + ")",
      "and(google_business_delivery->>phase.eq.queued,scheduled_at.gt." + withMargin + ")",
    ].join(",")).order("updated_at").limit(15);
  if (error) return [{ id: "google-business", channel: "google_business", blocked: true, success: false,
    message: "Suivi Google Business indisponible. Vérifie la migration locale." }];
  const results = [];
  for (const row of (data ?? []) as Publication[]) {
    const delivery = row.google_business_delivery;
    if (!delivery) continue;
    try {
      const updated = delivery.phase === "queued" && delivery.requestedAt
        ? (googleBusinessPublishingAllowed() ? await create(row, delivery.requestedAt, true) : row)
        : await refresh(row);
      const phase = updated.google_business_delivery?.phase;
      const pending = phase === "scheduled" || phase === "processing";
      results.push({ id: row.id, channel: "google_business", pending, phase,
        blocked: !pending && phase !== "live" && phase !== "rejected", success: phase === "live",
        message: updated.google_business_delivery?.reason ?? "État Google Business vérifié." });
    } catch (error) {
      results.push({ id: row.id, channel: "google_business", blocked: true, success: false,
        message: error instanceof GoogleBusinessError ? error.message : "État Google Business temporairement indisponible." });
    }
  }
  return results;
}
