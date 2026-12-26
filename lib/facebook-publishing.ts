import { wordpressSocialBlock } from "@/lib/wordpress-social-link";
import type { Publication } from "@/lib/news";
import { supabaseAdmin } from "@/lib/supabase-admin";

type FacebookResult = {
  success: boolean;
  status: number;
  message: string;
  blocked?: boolean;
  publication?: Publication;
  facebook_post_id?: string;
};

const uncertain = "Le résultat de la publication Facebook est incertain. Vérifiez la page Facebook avant toute nouvelle tentative.";

export async function publishFacebook(
  id: string,
  schedule?: { scheduledAt: string | null; dueAt: string }
): Promise<FacebookResult> {
  const { data: publication, error } = await supabaseAdmin.from("publications")
    .select("id,channel,status,scheduled_at,updated_at,news_id,content,link_url,image_url")
    .eq("id", id).maybeSingle();

  if (error) return { success: false, status: 500, message: "Impossible de charger la publication Facebook." };
  if (!publication) return { success: false, status: 404, message: "Publication introuvable." };
  if (publication.channel !== "facebook") {
    return { success: false, status: 400, message: "Cette publication n’est pas destinée à Facebook." };
  }
  if (schedule) {
    if (publication.status !== "scheduled" || publication.scheduled_at !== schedule.scheduledAt ||
        !publication.scheduled_at || !(Date.parse(publication.scheduled_at) <= Date.parse(schedule.dueAt))) {
      return { success: false, status: 409, blocked: true, message: "La programmation Facebook a été modifiée ou traitée." };
    }
  } else if (publication.status !== "ready" && publication.status !== "scheduled") {
    return { success: false, status: 400, message: publication.status === "published"
      ? "Cette publication Facebook est déjà marquée comme publiée."
      : "Vérifiez le statut et validez la publication Facebook avant de poursuivre." };
  }

  const waiting = await wordpressSocialBlock(publication);
  if (waiting) return { success: false, status: 409, blocked: true, message: waiting };

  // Réserver avant tout appel à Meta. En cas d’interruption le scheduler
  // ne reprendra jamais automatiquement une diffusion au résultat inconnu.
  const reservedAt = new Date().toISOString();
  const reserve = supabaseAdmin.from("publications")
    .update({ status: "failed", updated_at: reservedAt })
    .eq("id", id).eq("channel", "facebook").eq("status", publication.status);
  const { data: reserved, error: reserveError } = await (publication.updated_at
    ? reserve.eq("updated_at", publication.updated_at) : reserve.is("updated_at", null))
    .select("*").maybeSingle();

  if (reserveError) return { success: false, status: 500, message: "Impossible de réserver la publication Facebook." };
  if (!reserved) return { success: false, status: 409, blocked: true, message: "La publication Facebook a été modifiée ou est déjà en cours. Rechargez la fiche." };

  const fail = (status: number, message: string, facebookPostId?: string): FacebookResult => ({
    success: false, status, message, publication: reserved, facebook_post_id: facebookPostId,
  });
  let dispatchStarted = false;
  let facebookPostId: string | undefined;
  try {
    const pageId = process.env.META_PAGE_ID;
    const accessToken = process.env.META_PAGE_ACCESS_TOKEN;
    if (!pageId || !accessToken) return fail(500, "La configuration Meta est incomplète.");
    if (!reserved.content?.trim()) return fail(400, "Le contenu Facebook est vide.");

    let imageUrl = reserved.image_url?.trim() || null;
    if (!imageUrl && reserved.news_id) {
      const { data: news, error: newsError } = await supabaseAdmin.from("news")
        .select("image_url").eq("id", reserved.news_id).maybeSingle();
      if (newsError || !news) return fail(502, "Impossible de charger le visuel associé à l’actualité.");
      imageUrl = news.image_url?.trim() || null;
    }
    if (imageUrl && !/^https?:\/\//i.test(imageUrl)) return fail(422, "Le lien du visuel Facebook est invalide.");

    const message = [reserved.content.trim(), reserved.link_url?.trim()].filter(Boolean).join("\n\n");
    const body = new URLSearchParams({ access_token: accessToken });
    if (imageUrl) {
      body.set("url", imageUrl);
      body.set("caption", message);
    } else {
      body.set("message", message);
    }

    // Meta charge l’URL sur /photos. Un refus ne déclenche aucun repli sur /feed.
    dispatchStarted = true;
    const response = await fetch(`https://graph.facebook.com/v26.0/${pageId}/${imageUrl ? "photos" : "feed"}`, {
      method: "POST",
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) {
      if (response.status >= 500) return fail(502, uncertain);
      return fail(response.status, imageUrl
        ? `Meta a refusé la publication Facebook avec visuel (HTTP ${response.status}). Vérifiez que le visuel est accessible à Facebook.`
        : `Meta a refusé la publication Facebook (HTTP ${response.status}).`);
    }
    const data = await response.json();
    facebookPostId = [data?.post_id, data?.id].find(value => typeof value === "string" && value.trim());
    if (!facebookPostId) return fail(502, uncertain);

    const publishedAt = new Date().toISOString();
    const { data: saved, error: saveError } = await supabaseAdmin.from("publications")
      .update({
        status: "published",
        published_at: publishedAt,
        published_url: `https://www.facebook.com/${facebookPostId.replace("_", "/posts/")}`,
        scheduled_at: null,
        updated_at: publishedAt,
      })
      .eq("id", id).eq("status", "failed").eq("updated_at", reserved.updated_at)
      .select("*").maybeSingle();
    if (saveError || !saved) {
      console.error("Facebook : publication non enregistrée", { id, facebookPostId });
      return fail(500, "Le post a été publié sur Facebook, mais son statut n’a pas pu être enregistré. Vérifiez la page Facebook avant toute nouvelle tentative.", facebookPostId);
    }
    return {
      success: true, status: 200, facebook_post_id: facebookPostId, publication: saved,
      message: imageUrl ? "Publication Facebook avec visuel effectuée." : "Publication Facebook effectuée.",
    };
  } catch {
    if (facebookPostId) console.error("Facebook : résultat non enregistré", { id, facebookPostId });
    return fail(502, dispatchStarted ? uncertain : "Impossible de préparer la publication Facebook.", facebookPostId);
  }
}
