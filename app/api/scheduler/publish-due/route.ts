import { deliveryLocks } from "@/lib/delivery-locks";
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { publishFacebook } from "@/lib/facebook-publishing";
import { POST as publishLinkedInPost } from "@/app/api/publications/[id]/publish-linkedin/route";
import { createHash } from "node:crypto";
import { linkedInMode } from "@/lib/linkedin-workflow";
import { pendingWordPressChange, wordpressNativeScheduling, wordpressState, syncWordPressState, type WordPressOfficePublication } from "@/lib/wordpress-schedule";
import { linkedInMessage } from "@/lib/linkedin-contract";
import { syncGoogleBusinessPublications } from "@/lib/google-business-publishing";
type ScheduledPublication = {
  id: string;
  linkedin_revision?: number;
  channel: string;
  title: string | null;
  content: string;
  slug: string | null;
  meta_description: string | null;
  subject: string | null;
  preview_text: string | null;
  link_url: string | null;
  wordpress_post_id: number | null;
  brevo_campaign_id: number | null;
  brevo_send_approved_at: string | null;
  scheduled_at: string | null;
};
type PublicationResult = {
  id: string;
  channel: string;
  success: boolean;
  pending?: boolean;
  blocked?: boolean;
  message: string;
};
function getBlockedMessage(
  channel: string
) {
  switch (channel) {
    case "website":
      return "Publication WordPress bloquée par sécurité. ALLOW_WORDPRESS_PUBLISHING doit être défini à true.";
    case "facebook":
      return "Publication Facebook bloquée par sécurité. ALLOW_FACEBOOK_PUBLISHING doit être défini à true.";
    case "brevo":
      return "Envoi Brevo bloqué par sécurité. ALLOW_BREVO_PUBLISHING doit être défini à true.";
    case "linkedin":
      return "Publication LinkedIn bloquée.";
    default:
      return "Publication externe bloquée par sécurité.";
  }
}
function formatExternalError(
  data: unknown
) {
  if (typeof data === "string") {
    return data;
  }
  try {
    return JSON.stringify(data);
  } catch {
    return "Réponse externe illisible.";
  }
}
async function reconcileWordPress(publication: WordPressOfficePublication & Pick<ScheduledPublication, "content">): Promise<PublicationResult> {
  const result = (success: boolean, message: string): PublicationResult =>
    ({ id: publication.id, channel: "website", success, blocked: !success, message });
  if (!publication.wordpress_post_id) return result(false, "Aucun article WordPress associé ; programmation Office conservée.");
  if (pendingWordPressChange(publication)) return result(false, "Opération WordPress à vérifier dans Office.");
  let post = await wordpressState(publication.wordpress_post_id);
  if (!wordpressNativeScheduling() && !publication.wordpress_schedule_state && post.status === "draft") {
    if (deliveryLocks().website !== null) return result(false, getBlockedMessage("website"));
    if (!publication.content?.trim()) return result(false, "Contenu WordPress vide ; programmation Office conservée.");
    // Compatibilité avant la bascule. Seul le statut est envoyé.
    await wordpressState(publication.wordpress_post_id, { status: "publish" }).catch(() => null);
    post = await wordpressState(publication.wordpress_post_id);
  }
  await syncWordPressState(publication, post, publication.wordpress_schedule_state === "future");
  return post.status === "publish"
    ? result(true, "Publication confirmée par WordPress.")
    : post.status === "draft" && publication.wordpress_schedule_state === "future" ? result(false, "Retour en brouillon confirmé par WordPress.")
    : result(false, post.status === "future" ? "En attente de publication WordPress."
      : "WordPress ne confirme pas la programmation. Vérification requise ; date Office conservée.");
}
async function sendBrevo(
  publication: ScheduledPublication
): Promise<PublicationResult> {
  if (
    publication.channel !== "brevo"
  ) {
    return {
      id: publication.id,
      channel: publication.channel,
      success: false,
      message:
        "Canal Brevo invalide.",
    };
  }
  if (
    !publication.brevo_send_approved_at
  ) {
    return {
      id: publication.id,
      channel: "brevo",
      success: false,
      blocked: true,
      message:
        "Envoi Brevo bloqué : cette newsletter n’a pas reçu d’autorisation explicite d’envoi.",
    };
  }
  const apiKey =
    process.env.BREVO_API_KEY;
  if (!apiKey) {
    throw new Error(
      "La clé API Brevo n'est pas configurée."
    );
  }
  if (
    !publication.brevo_campaign_id
  ) {
    throw new Error(
      "Aucun brouillon Brevo n'existe encore pour cette newsletter."
    );
  }
  const response = await fetch(
    `https://api.brevo.com/v3/emailCampaigns/${publication.brevo_campaign_id}/sendNow`,
    {
      method: "POST",
      headers: {
        accept:
          "application/json",
        "api-key":
          apiKey,
      },
      cache: "no-store",
    }
  );
  const rawResponse =
    await response.text();
  let data: unknown = null;
  try {
    data = rawResponse
      ? JSON.parse(rawResponse)
      : null;
  } catch {
    data = rawResponse;
  }
  if (!response.ok) {
    throw new Error(
      `Brevo a refusé l'envoi (${response.status}) : ${formatExternalError(
        data
      )}`
    );
  }
  const publishedAt =
    new Date().toISOString();
  const {
    error: updateError,
  } = await supabaseAdmin
    .from("publications")
    .update({
      status: "published",
      published_at:
        publishedAt,
      updated_at:
        publishedAt,
    })
    .eq("id", publication.id);
  if (updateError) {
    throw new Error(
      `Campagne Brevo envoyée, mais statut LBMedia Office non enregistré : ${updateError.message}`
    );
  }
  return {
    id: publication.id,
    channel: "brevo",
    success: true,
    message:
      "Campagne Brevo envoyée.",
  };
}
async function publishLinkedIn(
  publication: ScheduledPublication
): Promise<PublicationResult> {
  if (
    publication.channel !== "linkedin"
  ) {
    return {
      id: publication.id,
      channel: publication.channel,
      success: false,
      message:
        "Canal LinkedIn invalide.",
    };
  }
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    throw new Error("CRON_SECRET n'est pas configuré.");
  }
  // Appel local uniquement : aucun fetch, hôte entrant ou redirect ne peut
  // transmettre le secret. L'URL décrit la requête sans être contactée.
  const response = await publishLinkedInPost(
    new Request(
      `http://localhost/api/publications/${encodeURIComponent(publication.id)}/publish-linkedin`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cronSecret}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ revision: publication.linkedin_revision, scheduled_at: publication.scheduled_at,
          request_id: createHash("sha256").update(`linkedin:${publication.id}:${publication.linkedin_revision}:${publication.scheduled_at}`).digest("hex")
            .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, "$1-$2-$3-$4-$5") }),
      }
    ),
    { params: Promise.resolve({ id: publication.id }) }
  );
  const rawResponse =
    await response.text();
  let data: unknown = null;
  try {
    data = rawResponse
      ? JSON.parse(rawResponse)
      : null;
  } catch {
    data = rawResponse;
  }
  if (!response.ok) {
    if (data && typeof data === "object" && "blocked" in data && data.blocked && "message" in data && typeof data.message === "string") {
      return { id: publication.id, channel: "linkedin", success: false, blocked: true, message: data.message };
    }
    if (linkedInMode() === "transactional") return {
      id: publication.id, channel: "linkedin", success: false,
      blocked: !!(data && typeof data === "object" && "blocked" in data && data.blocked),
      message: data && typeof data === "object" && "message" in data && typeof data.message === "string"
        ? data.message : "Traitement LinkedIn non confirmé ; consulter l’historique.",
    };
    const details =
      data &&
      typeof data === "object" &&
      "message" in data &&
      typeof (data as { message?: unknown }).message ===
        "string"
        ? (data as { message: string }).message
        : formatExternalError(data);
    throw new Error(
      `LinkedIn a refusé la publication (${response.status}) : ${details}`
    );
  }
  if (
    data &&
    typeof data === "object" &&
    "success" in data &&
    (data as { success?: unknown }).success ===
      false
  ) {
    throw new Error(
      "La publication LinkedIn n'a pas pu être effectuée."
    );
  }
  return {
    id: publication.id,
    channel: "linkedin",
    success: true,
    message:
      "Publication LinkedIn effectuée.",
  };
}
async function markFailed(
  publicationId: string,
  errorMessage: string
) {
  const now =
    new Date().toISOString();
  const {
    error,
  } = await supabaseAdmin
    .from("publications")
    .update({
      status: "failed",
      updated_at: now,
    })
    .eq("id", publicationId);
  if (error) {
    console.error(
      "Unable to mark scheduled publication as failed",
      {
        publicationId,
        error:
          error.message,
      }
    );
  }
  console.error(
    "Scheduled publication failed",
    {
      publicationId,
      errorMessage,
    }
  );
}
async function handleScheduler(
  request: Request
) {
  const cronSecret =
    process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json(
      {
        success: false,
        message:
          "CRON_SECRET n'est pas configuré.",
      },
      {
        status: 500,
      }
    );
  }
  const authorization =
    request.headers.get(
      "authorization"
    );
  if (
    authorization !==
    `Bearer ${cronSecret}`
  ) {
    return NextResponse.json(
      {
        success: false,
        message:
          "Accès non autorisé.",
      },
      {
        status: 401,
      }
    );
  }
  const now =
    new Date().toISOString();
  const {
    data,
    error,
  } = await supabaseAdmin
    .from("publications")
    .select("*")
    .eq(
      "status",
      "scheduled"
    )
    .lte(
      "scheduled_at",
      now
    )
    .in(
      "channel",
      [
        "website",
        "facebook",
        "brevo",
        "linkedin",
      ]
    )
    .order(
      "scheduled_at",
      {
        ascending: true,
      }
    );
  if (error) {
    return NextResponse.json(
      {
        success: false,
        message:
          "Impossible de charger les publications à traiter.",
        error:
          error.message,
      },
      {
        status: 500,
      }
    );
  }
  const locks = deliveryLocks();
  const publications =
    (data ??
      []) as (ScheduledPublication & WordPressOfficePublication)[];
  const results:
    PublicationResult[] = [];
  for (
    const publication
    of publications
  ) {
    if (publication.channel === "linkedin" && locks.linkedin) {
      results.push({ id: publication.id, channel: "linkedin", success: false, blocked: true,
        message: "Parcours LinkedIn suspendu ; programmation conservée." });
      continue;
    }
    if (locks[publication.channel] !== null && !(publication.channel === "website" && wordpressNativeScheduling())) {
      results.push({
        id: publication.id,
        channel:
          publication.channel,
        success: false,
        blocked: true,
        message: publication.channel === "facebook" && process.env.VERCEL_ENV !== "production"
          ? locks.facebook ?? getBlockedMessage("facebook")
          : getBlockedMessage(publication.channel),
      });
      continue;
    }
    try {
      if (
        publication.channel ===
        "website"
      ) {
        results.push(
          await reconcileWordPress(
            publication
          )
        );
        continue;
      }
      if (
        publication.channel ===
        "facebook"
      ) {
        const result = await publishFacebook(publication.id, { scheduledAt: publication.scheduled_at, dueAt: now });
        if (!result.success && !result.blocked) {
          console.error("Publication Facebook programmée non confirmée", { id: publication.id, message: result.message });
        }
        results.push({ id: publication.id, channel: "facebook", success: result.success,
          blocked: result.blocked, message: result.message });
        continue;
      }
      if (
        publication.channel ===
        "brevo"
      ) {
        results.push(
          await sendBrevo(
            publication
          )
        );
        continue;
      }
      if (
        publication.channel ===
        "linkedin"
      ) {
        results.push(
          await publishLinkedIn(
            publication
          )
        );
      }
    } catch (publicationError) {
      const message =
        publicationError instanceof
        Error
          ? publicationError.message
          : "Erreur inconnue";
      if (publication.channel !== "website" && publication.channel !== "facebook" && (publication.channel !== "linkedin" || linkedInMode() === "legacy")) {
        await markFailed(publication.id, message);
      }
      results.push({
        id: publication.id,
        channel:
          publication.channel,
        success: false,
        message: publication.channel === "linkedin" && linkedInMode() === "transactional"
          ? linkedInMessage(publicationError) : message,
      });
    }
  }
  if (process.env.GOOGLE_BUSINESS_LOCATION) results.push(...await syncGoogleBusinessPublications());
  const published =
    results.filter(
      (result) =>
        result.success
    ).length;
  const blocked =
    results.filter(
      (result) =>
        result.blocked
    ).length;
  const failed =
    results.filter(
      (result) =>
        !result.success &&
        !result.pending && !result.blocked
    ).length;
  return NextResponse.json({
    success: true,
    checked_at: now,
    processed:
      results.length,
    published,
    pending: results.filter(result => result.pending).length,
    blocked,
    failed,
    results,
  });
}
export async function GET(request: Request) {
  return handleScheduler(request);
}
export async function POST(request: Request) {
  return handleScheduler(request);
}
