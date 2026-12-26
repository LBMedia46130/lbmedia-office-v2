import { linkedInMode, editLinkedIn } from "@/lib/linkedin-workflow";
import { linkedInMessage } from "@/lib/linkedin-contract";
import { googleBusinessLocked } from "@/lib/google-business-post";
import { NextResponse } from "next/server";

import {
  publicationStatuses,
  type UpdatePublicationInput,
} from "@/lib/news";

import { supabaseAdmin } from "@/lib/supabase-admin";
import { wordpressNativeScheduling } from "@/lib/wordpress-schedule";

type UpdatePublicationWithBrief = UpdatePublicationInput & {
  brief?: string | null;
  google_updated_at?: string | null;
  linkedin_revision?: number;
  prepare_facebook_publish?: boolean;
};

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

function hasBrevoContentChange(
  body: UpdatePublicationInput
) {
  return (
    body.title !== undefined ||
    body.content !== undefined ||
    body.subject !== undefined ||
    body.preview_text !== undefined ||
    body.link_url !== undefined
  );
}

export async function PATCH(
  request: Request,
  context: RouteContext
) {
  const { id } =
    await context.params;

  let body: UpdatePublicationWithBrief;

  try {
    body =
      await request.json();
  } catch {
    return NextResponse.json(
      {
        success: false,
        message:
          "Les données envoyées sont invalides.",
      },
      {
        status: 400,
      }
    );
  }

  if (
    body.status &&
    !publicationStatuses.includes(
      body.status
    )
  ) {
    return NextResponse.json(
      {
        success: false,
        message:
          "Le statut est invalide.",
      },
      {
        status: 400,
      }
    );
  }

  const {
    data: currentPublication,
    error:
      currentPublicationError,
  } = await supabaseAdmin
    .from("publications")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (
    currentPublicationError
  ) {
    return NextResponse.json(
      {
        success: false,
        message:
          "Impossible de charger la déclinaison.",
        error:
          currentPublicationError.message,
      },
      {
        status: 500,
      }
    );
  }

  if (!currentPublication) {
    return NextResponse.json(
      {
        success: false,
        message:
          "Déclinaison introuvable.",
      },
      {
        status: 404,
      }
    );
  }
  if (currentPublication.channel === "website" && wordpressNativeScheduling() &&
      (currentPublication.wordpress_schedule_state && currentPublication.wordpress_schedule_state !== "future" || body.scheduled_at != null || body.status === "scheduled" || body.status === "published" ||
       (["scheduled", "published"].includes(currentPublication.status) && (body.status !== undefined || body.scheduled_at !== undefined)))) {
    return NextResponse.json({ success: false, message: "Gère la diffusion dans le panneau WordPress." }, { status: 409 });
  }

  if (currentPublication.channel === "linkedin" && linkedInMode() === "paused") return NextResponse.json({ success: false, message: "Le parcours LinkedIn est suspendu." }, { status: 503 });

  if (currentPublication.source_publication_id && (linkedInMode() !== "transactional" ||
      (body.link_url !== undefined && body.link_url !== currentPublication.link_url) ||
      /https?:\/\/|www\./i.test([body.content, body.hashtags].join(" ")))) {
    return NextResponse.json({ success: false, message: "Conserve le lien de la relance dans le champ dédié et le texte sans URL." }, { status: 409 });
  }

  if (currentPublication.channel === "google_business" && (googleBusinessLocked(currentPublication.google_business_delivery) ||
      body.google_updated_at !== currentPublication.updated_at ||
      currentPublication.status === "scheduled" || currentPublication.status === "published" || body.status === "published" || body.status === "scheduled")) {
    return NextResponse.json({ success: false, message: "Utilise les actions de diffusion Google Business pour cette déclinaison." }, { status: 409 });
  }

  const preparingFacebook = currentPublication.channel === "facebook" && body.prepare_facebook_publish === true;
  const preparationConflict = () => NextResponse.json(
    { success: false, message: "La publication Facebook a changé. Rechargez la fiche avant de poursuivre." },
    { status: 409 }
  );
  if (preparingFacebook && (body.status !== currentPublication.status ||
      (body.status !== "ready" && body.status !== "scheduled"))) {
    return preparationConflict();
  }

  const nextStatus =
    body.status ??
    currentPublication.status;

  const nextScheduledAt =
    body.scheduled_at !==
    undefined
      ? body.scheduled_at
      : currentPublication.scheduled_at;

  if (
    nextStatus ===
      "scheduled" &&
    !nextScheduledAt
  ) {
    return NextResponse.json(
      {
        success: false,
        message:
          "Une publication planifiée doit avoir une date et une heure de publication.",
      },
      {
        status: 400,
      }
    );
  }

  const now =
    new Date().toISOString();

  const updateData: Record<
    string,
    string | null
  > = {
    updated_at: now,
  };

  if (
    body.title !== undefined
  ) {
    updateData.title =
      body.title?.trim() ||
      null;
  }

  if (
    body.content !== undefined
  ) {
    updateData.content =
      body.content.trim();
  }

  // Le brief editorial reste distinct du texte publie.
  if (body.brief !== undefined) {
    updateData.brief =
      body.brief?.trim() || null;
  }

  if (
    body.status !== undefined
  ) {
    updateData.status =
      body.status;

    if (
      body.status ===
      "published"
    ) {
      updateData.published_at =
        currentPublication.published_at ??
        now;
    } else if (
      currentPublication.status ===
      "published"
    ) {
      updateData.published_at =
        null;
    }

    if (
      body.status !==
        "scheduled" &&
      body.status !==
        "published"
    ) {
      updateData.scheduled_at =
        null;
    }

    if (
      currentPublication.channel ===
        "brevo" &&
      body.status !==
        "scheduled"
    ) {
      updateData.brevo_send_approved_at =
        null;
    }
  }

  if (
    body.slug !== undefined
  ) {
    updateData.slug =
      body.slug?.trim() ||
      null;
  }

  if (
    body.seo_title !==
    undefined
  ) {
    updateData.seo_title =
      body.seo_title?.trim() ||
      null;
  }

  if (
    body.meta_description !==
    undefined
  ) {
    updateData.meta_description =
      body.meta_description?.trim() ||
      null;
  }

  if (
    body.focus_keyword !==
    undefined
  ) {
    updateData.focus_keyword =
      body.focus_keyword?.trim() ||
      null;
  }

  if (
    body.secondary_keywords !==
    undefined
  ) {
    updateData.secondary_keywords =
      body.secondary_keywords?.trim() ||
      null;
  }

  // Les visuels des publications groupees sont gerees par
  // l'API generate-visual. Ne jamais les reecrire avec un etat
  // potentiellement ancien provenant d'un editeur ouvert.
  // Les publications non groupees conservent le PATCH habituel.
  if (!currentPublication.group_id) {
    if (body.image_alt !== undefined) {
      updateData.image_alt =
        body.image_alt?.trim() || null;
    }

    if (body.image_url !== undefined) {
      updateData.image_url =
        body.image_url?.trim() || null;
    }
  }

  if (
    body.subject !== undefined
  ) {
    updateData.subject =
      body.subject?.trim() ||
      null;
  }

  if (
    body.preview_text !==
    undefined
  ) {
    updateData.preview_text =
      body.preview_text?.trim() ||
      null;
  }

  if (
    body.call_to_action !==
    undefined
  ) {
    updateData.call_to_action =
      body.call_to_action?.trim() ||
      null;
  }

  if (
    body.link_url !== undefined
  ) {
    updateData.link_url =
      body.link_url?.trim() ||
      null;
  }

  if (
    body.hashtags !== undefined
  ) {
    updateData.hashtags =
      body.hashtags?.trim() ||
      null;
  }

  if (
    body.follow_up_text !==
    undefined
  ) {
    updateData.follow_up_text =
      body.follow_up_text?.trim() ||
      null;
  }

  if (
    body.scheduled_at !==
    undefined
  ) {
    updateData.scheduled_at =
      nextStatus ===
        "scheduled" ||
      nextStatus ===
        "published"
        ? body.scheduled_at
        : null;
  }

  if (
    currentPublication.channel ===
      "brevo" &&
    hasBrevoContentChange(body)
  ) {
    updateData.brevo_send_approved_at =
      null;
  }

  if (
    body.brevo_send_approved_at !==
    undefined
  ) {
    updateData.brevo_send_approved_at =
      body.brevo_send_approved_at;
  }

  if (currentPublication.channel === "linkedin" && linkedInMode() === "transactional") {
    try {
      if (body.status === "published" || currentPublication.status === "published") throw new Error("LI_RESET_REQUIRED");
      delete updateData.published_at;
      delete updateData.brevo_send_approved_at;
      const publication = await editLinkedIn(currentPublication, updateData, body.linkedin_revision);
      return NextResponse.json({ success: true, publication });
    } catch (error) { return NextResponse.json({ success: false, message: linkedInMessage(error) }, { status: 409 }); }
  }

  let update = supabaseAdmin
    .from("publications")
    .update(updateData)
    .eq("id", id);
  if (preparingFacebook || currentPublication.channel === "google_business" || (currentPublication.channel === "website" && wordpressNativeScheduling())) {
    update = update.eq("status", currentPublication.status);
    update = currentPublication.updated_at
      ? update.eq("updated_at", currentPublication.updated_at)
      : update.is("updated_at", null);
  }
  const { data, error } = await update
    .select("*")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      {
        success: false,
        message:
          "Impossible d’enregistrer la déclinaison.",
        error:
          error.message,
      },
      {
        status: 500,
      }
    );
  }

  if (!data) {
    if (currentPublication.channel === "google_business") return NextResponse.json({ success: false, message: "Publication modifiée. Recharge l’éditeur." }, { status: 409 });
    if (preparingFacebook) return preparationConflict();
    return NextResponse.json(
      {
        success: false,
        message:
          "Déclinaison introuvable.",
      },
      {
        status: 404,
      }
    );
  }

  return NextResponse.json({
    success: true,
    publication: data,
  });
}
