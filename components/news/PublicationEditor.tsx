"use client";
import { scheduledBlock, type DeliveryLocks } from "@/lib/delivery-status";
import DeliveryWarning from "@/components/news/DeliveryWarning";
import LinkedInFollowUps from "@/components/news/LinkedInFollowUps";
import { parisInput, parisInstant } from "@/lib/linkedin-paris";
import LinkedInHistoryPanel from "@/components/news/LinkedInHistoryPanel";
import type { LinkedInHistory } from "@/lib/linkedin-contract";


import {
  useEffect,
  useState,
  useRef,
} from "react";
import { useRouter } from "next/navigation";
import VisualOptions from "@/components/news/VisualOptions";

import type {
  Publication,
  PublicationChannel,
  PublicationStatus,
} from "@/lib/news";

type PublicationEditorProps = {
  locks: DeliveryLocks;
  facebookManualBlock: string | null;
  publication: Publication;
  label: string;
  onPublicationSaved?: (publication: Publication) => void;
};

function toLocalDateTimeValue(
  value: string | null
) {
  if (!value) {
    return "";
  }

  const date = new Date(value);

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return "";
  }

  const offset =
    date.getTimezoneOffset() *
    60_000;

  return new Date(
    date.getTime() - offset
  )
    .toISOString()
    .slice(0, 16);
}

function toIsoDateTime(
  value: string
) {
  if (!value) {
    return null;
  }

  const date = new Date(value);

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return null;
  }

  return date.toISOString();
}

export default function PublicationEditor({
  publication,
  label,
  onPublicationSaved,
  locks,
  facebookManualBlock,
}: PublicationEditorProps) {
  const router = useRouter();
  const [confirmedSchedule, setConfirmedSchedule] = useState(publication.scheduled_at);
  const [revision, setRevision] = useState(publication.linkedin_revision);
  const [linkedInHistory, setLinkedInHistory] = useState<LinkedInHistory | null>(null);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const publishLock = useRef(false);
  const publishRequest = useRef<{ revision: number; requestId: string } | null>(null);
  const lastSynced = useRef<Publication | null>(null);

  const [brief, setBrief] = useState(
    publication.brief ?? ""
  );

  const [title, setTitle] =
    useState(
      publication.title ?? ""
    );

  const [content, setContent] =
    useState(
      publication.content
    );

  const [status, setStatus] =
    useState<PublicationStatus>(
      publication.status
    );

  const [
    scheduledAt,
    setScheduledAt,
  ] = useState(
    publication.source_publication_id ? parisInput(publication.scheduled_at) : toLocalDateTimeValue(
      publication.scheduled_at
    )
  );

  const [slug, setSlug] =
    useState(
      publication.slug ?? ""
    );

  const [
    seoTitle,
    setSeoTitle,
  ] = useState(
    publication.seo_title ?? ""
  );

  const [
    metaDescription,
    setMetaDescription,
  ] = useState(
    publication.meta_description ??
      ""
  );

  const [
    editableImageUrl,
    setImageUrl,
  ] = useState(
    publication.image_url ?? ""
  );

  const [
    editableImageAlt,
    setImageAlt,
  ] = useState(
    publication.image_alt ?? ""
  );

  const [subject, setSubject] =
    useState(
      publication.subject ?? ""
    );

  const [
    previewText,
    setPreviewText,
  ] = useState(
    publication.preview_text ??
      ""
  );

  const [
    callToAction,
    setCallToAction,
  ] = useState(
    publication.call_to_action ??
      ""
  );

  const [
    linkUrl,
    setLinkUrl,
  ] = useState(
    publication.link_url ?? ""
  );

  const [
    hashtags,
    setHashtags,
  ] = useState(
    publication.hashtags ?? ""
  );

  const [
    followUpText,
    setFollowUpText,
  ] = useState(
    publication.follow_up_text ?? ""
  );

  const [
    isFollowUpCopied,
    setIsFollowUpCopied,
  ] = useState(false);

  const [
    brevoCampaignId,
    setBrevoCampaignId,
  ] = useState(
    publication.brevo_campaign_id
  );

  const [
    brevoSendApprovedAt,
    setBrevoSendApprovedAt,
  ] = useState(
    publication.brevo_send_approved_at
  );

  const [
    isSaving,
    setIsSaving,
  ] = useState(false);

  const [
    isGenerating,
    setIsGenerating,
  ] = useState(false);

  const [
    isGeneratingVisual,
    setIsGeneratingVisual,
  ] = useState(false);

  const [
    isGeneratingFollowUp,
    setIsGeneratingFollowUp,
  ] = useState(false);

  const [
    isChangingStatus,
    setIsChangingStatus,
  ] = useState(false);

  const [
    isCreatingBrevoDraft,
    setIsCreatingBrevoDraft,
  ] = useState(false);

  const [
    isApprovingBrevoSend,
    setIsApprovingBrevoSend,
  ] = useState(false);

  const [
    isPublishingFacebook,
    setIsPublishingFacebook,
  ] = useState(false);

  const [
    isPublishingGoogleBusiness,
    setIsPublishingGoogleBusiness,
  ] = useState(false);

  const [
    isPublishingLinkedIn,
    setIsPublishingLinkedIn,
  ] = useState(false);

  const [
    isMarkingPublished,
    setIsMarkingPublished,
  ] = useState(false);

  const [
    message,
    setMessage,
  ] = useState<
    string | null
  >(null);

  const [
    error,
    setError,
  ] = useState<
    string | null
  >(null);

  const channel =
    publication.channel as PublicationChannel;

  const imageUrl = channel === "linkedin" && linkedInHistory?.visualLocked ? linkedInHistory.effectiveImageUrl ?? "" : editableImageUrl;
  const imageAlt = channel === "linkedin" && linkedInHistory?.visualLocked ? linkedInHistory.effectiveImageAlt ?? "" : editableImageAlt;
  const supportsVisual =
     channel === "linkedin" ||
  channel === "facebook" ||
  channel === "google_business";
  const [visualInstructions, setVisualInstructions] = useState("");
  const isArticleSocial = Boolean(publication.news_id) && (channel === "facebook" || channel === "linkedin");
  const [articleLinkMode, setArticleLinkMode] = useState<"keep" | "article" | "none">(
    publication.link_url || publication.content?.trim() ? "keep" : "article",
  );
  const [isLoadingArticleLink, setIsLoadingArticleLink] = useState(false);

  useEffect(() => {
    syncFields(publication, false);
  }, [publication]);

  function buildUpdatePayload(
    nextStatus: PublicationStatus = status,
    nextScheduledAt:
      | string
      | null = scheduledAt
  ) {
    return {
      ...(channel === "linkedin" && linkedInHistory?.mode === "transactional" ? { linkedin_revision: revision } : {}),
      title,
      brief,
      content,
      status: nextStatus,
      scheduled_at:
        nextStatus === "scheduled"
          ? publication.source_publication_id ? parisInstant(nextScheduledAt ?? "") : toIsoDateTime(
              nextScheduledAt ?? ""
            )
          : null,
      slug,
      seo_title: seoTitle,
      meta_description:
        metaDescription,
      // Pour un groupe, les images sont synchronisées uniquement
      // par l’API generate-visual, jamais par le formulaire.
      ...(publication.group_id || (channel === "linkedin" && linkedInHistory?.visualLocked)
        ? {}
        : {
            ...(publication.news_id ? {} : { image_url: imageUrl || null }),
            image_alt: imageAlt || null,
          }),
      subject,
      preview_text:
        previewText,
      call_to_action:
        callToAction,
      link_url: linkUrl,
      hashtags,
      follow_up_text:
        followUpText || null,
    };
  }

  async function updatePublication(
    nextStatus: PublicationStatus,
    nextScheduledAt:
      | string
      | null = scheduledAt,
    prepareFacebookPublish = false
  ) {
    const response =
      await fetch(
        `/api/publications/${publication.id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type":
              "application/json",
          },
          body: JSON.stringify({
            ...buildUpdatePayload(nextStatus, nextScheduledAt),
            ...(prepareFacebookPublish ? { prepare_facebook_publish: true } : {}),
          }),
        }
      );

    const result =
      await response.json();

    if (
      !response.ok ||
      !result.success
    ) {
      throw new Error(
        result.message ??
          "Impossible d’enregistrer."
      );
    }

    syncFields(
      result.publication
    );

    return result.publication as Publication;
  }

  async function savePublication() {
    if (
      status === "scheduled" &&
      !scheduledAt
    ) {
      setMessage(null);
      setError(
        "Choisis une date et une heure de publication."
      );

      return;
    }

    setIsSaving(true);
    setMessage(null);
    setError(null);

    try {
      await updatePublication(
        status,
        scheduledAt
      );

      setMessage(
        "Modifications enregistrées."
      );
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Une erreur est survenue."
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function validatePublication() {
    if (!content.trim()) {
      setMessage(null);
      setError(
        "Le contenu doit être renseigné avant validation."
      );

      return;
    }

    setIsChangingStatus(true);
    setMessage(null);
    setError(null);

    try {
      await updatePublication(
        "ready",
        null
      );

      setScheduledAt("");

      setMessage(
        `${label} validé. La publication est prête.`
      );
    } catch (validationError) {
      setError(
        validationError instanceof Error
          ? validationError.message
          : "Une erreur est survenue."
      );
    } finally {
      setIsChangingStatus(false);
    }
  }

  async function retryFailedPublication() {
    if (channel === "facebook" && !window.confirm(
      "As-tu vérifié sur Facebook que la tentative est terminée et que le contenu n’a pas été publié ?"
    )) return;
    if (!content.trim()) {
      setMessage(null);
      setError(
        "Le contenu doit être renseigné avant de relancer la publication."
      );

      return;
    }

    setIsChangingStatus(true);
    setMessage(null);
    setError(null);

    try {
      await updatePublication(
        "ready",
        null
      );

      setScheduledAt("");

      setMessage(
        `${label} est de nouveau prête à être planifiée ou publiée.`
      );
    } catch (retryError) {
      setError(
        retryError instanceof Error
          ? retryError.message
          : "Une erreur est survenue."
      );
    } finally {
      setIsChangingStatus(false);
    }
  }

  async function returnToDraft() {
    setIsChangingStatus(true);
    setMessage(null);
    setError(null);

    try {
      await updatePublication(
        "draft",
        null
      );

      setScheduledAt("");

      setMessage(
        `${label} repassé en brouillon.`
      );
    } catch (statusError) {
      setError(
        statusError instanceof Error
          ? statusError.message
          : "Une erreur est survenue."
      );
    } finally {
      setIsChangingStatus(false);
    }
  }

  async function schedulePublication() {
    if (!scheduledAt) {
      setMessage(null);
      setError(
        "Choisis une date et une heure avant de planifier."
      );

      return;
    }

    setIsChangingStatus(true);
    setMessage(null);
    setError(null);

    try {
      const saved = await updatePublication(
        "scheduled",
        scheduledAt
      );

      setMessage(
        scheduledBlock(saved, locks) ? "Date enregistrée. Diffusion automatique bloquée dans Office." :
        `${label} planifié pour le ${formatDateTime(
          publication.source_publication_id ? saved.scheduled_at ?? scheduledAt : scheduledAt
        )}.`
      );
    } catch (scheduleError) {
      setError(
        scheduleError instanceof Error
          ? scheduleError.message
          : "Une erreur est survenue."
      );
    } finally {
      setIsChangingStatus(false);
    }
  }

  async function cancelSchedule() {
    setIsChangingStatus(true);
    setMessage(null);
    setError(null);

    try {
      await updatePublication(
        "ready",
        null
      );

      setScheduledAt("");

      setMessage(
        `Planification de ${label} annulée. La publication reste prête.`
      );
    } catch (scheduleError) {
      setError(
        scheduleError instanceof Error
          ? scheduleError.message
          : "Une erreur est survenue."
      );
    } finally {
      setIsChangingStatus(false);
    }
  }

  async function markAsPublished() {
    if (channel === "linkedin" && linkedInHistory?.mode !== "legacy") {
      setError("Utilise la publication LinkedIn sécurisée et son historique."); return;
    }
    if (
      channel !== "linkedin" &&
      channel !== "facebook" &&
      channel !== "google_business"
    ) {
      return;
    }

    if (
      status !== "ready" &&
      status !== "scheduled"
    ) {
      setMessage(null);
      setError(
        "La publication doit être validée avant d’être marquée comme publiée."
      );

      return;
    }

    const confirmed =
      window.confirm(
        "Confirmer que cette publication a déjà été publiée manuellement ? Office la marquera comme publiée sans rien envoyer à la plateforme."
      );

    if (!confirmed) {
      return;
    }

    setIsMarkingPublished(true);
    setMessage(null);
    setError(null);

    try {
      await updatePublication(
        "published",
        null
      );

      setScheduledAt("");

      setMessage(
        `${label} marqué comme publié manuellement.`
      );
    } catch (
      publicationError
    ) {
      setError(
        publicationError instanceof Error
          ? publicationError.message
          : "Une erreur est survenue."
      );
    } finally {
      setIsMarkingPublished(false);
    }
  }

  async function publishLinkedIn() {
    if (publishLock.current || linkedInBlocked) return;
    if (channel !== "linkedin") {
      return;
    }

    if (
      status !== "ready" &&
      status !== "scheduled"
    ) {
      setMessage(null);
      setError(
        "Valide d’abord la publication LinkedIn avant de la publier."
      );

      return;
    }

    if (!content.trim()) {
      setMessage(null);
      setError(
        "Le contenu LinkedIn est vide."
      );

      return;
    }

    const confirmed =
      window.confirm(
        "Publier maintenant ce contenu sur la page LinkedIn LBMedia ? Cette action le rendra visible publiquement."
      );

    if (!confirmed) {
      return;
    }

    publishLock.current = true;
    setIsPublishingLinkedIn(
      true
    );

    setMessage(null);
    setError(null);

    try {
      const saved = await updatePublication(status, scheduledAt);
      if (saved.linkedin_revision !== undefined && publishRequest.current?.revision !== saved.linkedin_revision) {
        publishRequest.current = { revision: saved.linkedin_revision, requestId: crypto.randomUUID() };
      }

      const response =
        await fetch(
          `/api/publications/${publication.id}/publish-linkedin`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ revision: saved.linkedin_revision, request_id: publishRequest.current?.requestId }),
          }
        );

      const result =
        await response.json();

      if (result.publication) syncFields(result.publication);
      if (
        !response.ok ||
        !result.success
      ) {
        throw new Error(
          result.message ??
            "Impossible de publier sur LinkedIn."
        );
      }

      if (
        result.publication
      ) {
        syncFields(
          result.publication
        );
      }

      setScheduledAt("");

      setMessage(
        result.message ??
          "Publication LinkedIn effectuée."
      );
    } catch (
      linkedInError
    ) {
      setError(
        linkedInError instanceof Error
          ? linkedInError.message
          : "Une erreur est survenue."
      );
    } finally {
      publishLock.current = false;
      setHistoryRefresh(n => n + 1);
      setIsPublishingLinkedIn(
        false
      );
    }
  }

  async function generatePublication() {
    const confirmed =
      content.trim().length ===
        0 ||
      window.confirm(
        `Le contenu actuel de ${label} sera remplacé par une nouvelle proposition. Continuer ?`
      );

    if (!confirmed) {
      return;
    }

    setIsGenerating(true);
    setMessage(null);
    setError(null);

    try {
      const response =
        await fetch(
          `/api/publications/${publication.id}/generate`,
          {
            method: "POST",
            ...(isArticleSocial ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ articleLink: articleLinkMode }),
            } : {}),
          }
        );

      const result =
        await response.json();

      if (
        !response.ok ||
        !result.success
      ) {
        throw new Error(
          result.message ??
            "Impossible de générer le contenu."
        );
      }

      syncFields(
        result.publication
      );

      setMessage(
        result.warning ?? "Nouvelle proposition générée et enregistrée."
      );
      setArticleLinkMode("keep");
    } catch (
      generationError
    ) {
      setError(
        generationError instanceof Error
          ? generationError.message
          : "Une erreur est survenue."
      );
    } finally {
      setIsGenerating(false);
    }
  }

  async function loadWordPressLink() {
    setIsLoadingArticleLink(true);
    setMessage(null);
    setError(null);
    try {
      const response = await fetch(`/api/publications/${publication.id}/article-link`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok || !result.success || !result.link?.url) {
        throw new Error(result.message ?? "WordPress ne fournit pas encore d’URL vérifiée pour cet article.");
      }
      setLinkUrl(result.link.url);
      setMessage(result.link.kind === "planned"
        ? "Lien prévu ajouté au formulaire. Enregistre-le et vérifie que l’article sera public avant la diffusion."
        : "Lien WordPress ajouté au formulaire. Enregistre la déclinaison pour le conserver.");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Impossible de vérifier le lien WordPress.");
    } finally {
      setIsLoadingArticleLink(false);
    }
  }

  async function prepareVisual(file?: File) {
    if (isBusy || !supportsVisual) {
      return;
    }

    if (file && file.size > 4 * 1024 * 1024) {
      setError("Choisis un fichier image de 4 Mo maximum.");
      return;
    }

    if (!file && !publication.news_id && !content.trim()) {
      setMessage(null);
      setError(
        "Le contenu du post doit être renseigné avant de générer un visuel."
      );

      return;
    }

    const confirmed =
      !imageUrl ||
      window.confirm(
        "Remplacer le visuel actuel sur les supports associés en préparation ?"
      );

    if (!confirmed) {
      return;
    }

    setIsGeneratingVisual(true);
    setMessage(null);
    setError(null);

    try {
      if (!file && !publication.news_id) await updatePublication(status, scheduledAt);
      const upload = new FormData();
      if (file) upload.set("file", file);

      const response =
        await fetch(
          `/api/publications/${publication.id}/generate-visual`,
          {
            method: "POST",
            ...(file ? { body: upload } : {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ instructions: visualInstructions }),
            }),
          }
        );

      const result =
        await response.json();

      if (
        !response.ok ||
        !result.success
      ) {
        throw new Error(
          result.message ??
            "Impossible de générer le visuel."
        );
      }

      if (
        result.publication
      ) {
        syncFields(
          result.publication
        );
      } else {
        if (
          result.image_url
        ) {
          setImageUrl(
            result.image_url
          );
        }

        if (
          result.image_alt
        ) {
          setImageAlt(
            result.image_alt
          );
        }
      }

      setMessage(
        result.message ??
          (publication.group_id ? "Visuel commun synchronisé sur les supports associés." : "Visuel enregistré.")
      );
      router.refresh();
    } catch (
      visualError
    ) {
      setError(
        visualError instanceof Error
          ? visualError.message
          : "Une erreur est survenue."
      );
    } finally {
      setIsGeneratingVisual(false);
    }
  }

  async function copyImageAlt() {
    if (!imageAlt.trim()) {
      return;
    }

    try {
      await navigator.clipboard.writeText(
        imageAlt.trim()
      );

      setError(null);
      setMessage(
        "Texte ALT copié dans le presse-papiers."
      );
    } catch {
      setMessage(null);
      setError(
        "Impossible de copier automatiquement le texte ALT."
      );
    }
  }

  async function copyFollowUpText() {
    if (!followUpText.trim()) {
      return;
    }

    try {
      await navigator.clipboard.writeText(
        followUpText.trim()
      );

      setIsFollowUpCopied(true);
      setError(null);
      setMessage(
        "Relance LinkedIn copiée dans le presse-papiers."
      );

      window.setTimeout(
        () => {
          setIsFollowUpCopied(
            false
          );
        },
        2000
      );
    } catch {
      setIsFollowUpCopied(false);
      setMessage(null);
      setError(
        "Impossible de copier automatiquement la relance LinkedIn."
      );
    }
  }

  async function generateFollowUp() {
    if (channel !== "linkedin" || isBusy) {
      return;
    }

    if (!content.trim()) {
      setMessage(null);
      setError(
        "Le post LinkedIn doit être rédigé avant de générer une relance."
      );

      return;
    }

    const confirmed =
      !followUpText ||
      window.confirm(
        "La relance actuelle sera remplacée par une nouvelle proposition. Continuer ?"
      );

    if (!confirmed) {
      return;
    }

    setIsFollowUpCopied(false);

    setIsGeneratingFollowUp(
      true
    );
    setMessage(null);
    setError(null);

    try {
      const expectedRevision = status === "published"
        ? revision
        : (await updatePublication(status, scheduledAt)).linkedin_revision;

      const response =
        await fetch(
          `/api/publications/${publication.id}/generate-follow-up`,
          {
            method: "POST",
            headers: expectedRevision == null ? {} : { "X-LinkedIn-Revision": String(expectedRevision) },
          }
        );

      const result =
        await response.json();

      if (
        !response.ok ||
        !result.success
      ) {
        throw new Error(
          result.message ??
            "Impossible de générer la relance."
        );
      }

      if (result.preview) {
        setFollowUpText(result.follow_up_text);
        setMessage("Relance prête à copier. Elle ne sera pas enregistrée sur le post déjà publié.");
        return;
      }

      if (result.publication) syncFields(result.publication);

      setMessage(
        followUpText
          ? "Nouvelle relance générée et enregistrée."
          : "Relance générée et enregistrée."
      );
    } catch (
      followUpError
    ) {
      setError(
        followUpError instanceof Error
          ? followUpError.message
          : "Une erreur est survenue."
      );
    } finally {
      setIsGeneratingFollowUp(
        false
      );
    }
  }

  async function saveBrevoBeforeDraft() {
    await updatePublication(
      status,
      scheduledAt
    );
  }

  async function createBrevoDraft() {
    if (
      status !== "ready" &&
      status !== "scheduled"
    ) {
      setMessage(null);
      setError(
        "Valide d’abord la newsletter avant de créer le brouillon Brevo."
      );

      return;
    }

    const confirmed =
      window.confirm(
        "Créer maintenant un brouillon de campagne Brevo avec cette newsletter ? Aucun email ne sera envoyé."
      );

    if (!confirmed) {
      return;
    }

    setIsCreatingBrevoDraft(
      true
    );

    setMessage(null);
    setError(null);

    try {
      await saveBrevoBeforeDraft();

      const response =
        await fetch(
          `/api/publications/${publication.id}/create-brevo-draft`,
          {
            method: "POST",
          }
        );

      const result =
        await response.json();

      if (
        !response.ok ||
        !result.success
      ) {
        throw new Error(
          result.message ??
            "Impossible de créer le brouillon Brevo."
        );
      }

      if (
        result.publication
      ) {
        syncFields(
          result.publication
        );
      }

      setMessage(
        `Brouillon Brevo créé${
          result.brevo_campaign_id
            ? ` — campagne n°${result.brevo_campaign_id}`
            : ""
        }.`
      );
    } catch (brevoError) {
      setError(
        brevoError instanceof Error
          ? brevoError.message
          : "Une erreur est survenue."
      );
    } finally {
      setIsCreatingBrevoDraft(
        false
      );
    }
  }

  async function approveBrevoSend() {
    if (channel !== "brevo") {
      return;
    }

    if (status !== "scheduled") {
      setMessage(null);
      setError(
        "La newsletter doit être planifiée avant d’autoriser son envoi."
      );

      return;
    }

    if (
      !brevoCampaignId
    ) {
      setMessage(null);
      setError(
        "Crée d’abord le brouillon Brevo."
      );

      return;
    }

    const confirmed =
      window.confirm(
        "Autoriser explicitement l’envoi de cette campagne Brevo à la liste newsletter à la date planifiée ?"
      );

    if (!confirmed) {
      return;
    }

    setIsApprovingBrevoSend(true);
    setMessage(null);
    setError(null);

    try {
      const approvedAt =
        new Date().toISOString();

      const response =
        await fetch(
          `/api/publications/${publication.id}`,
          {
            method: "PATCH",
            headers: {
              "Content-Type":
                "application/json",
            },
            body: JSON.stringify({
              brevo_send_approved_at:
                approvedAt,
            }),
          }
        );

      const result =
        await response.json();

      if (
        !response.ok ||
        !result.success
      ) {
        throw new Error(
          result.message ??
            "Impossible d’autoriser l’envoi Brevo."
        );
      }

      syncFields(
        result.publication
      );

      const sendResponse =
        await fetch(
          `/api/publications/${publication.id}/send-brevo`,
          {
            method: "POST",
          }
        );

      const sendResult =
        await sendResponse.json();

      if (
        !sendResponse.ok ||
        !sendResult.success
      ) {
        throw new Error(
          sendResult.message ??
            "L’envoi Brevo a été autorisé, mais la programmation dans Brevo a échoué."
        );
      }

      if (
        sendResult.publication
      ) {
        syncFields(
          sendResult.publication
        );
      }

      setMessage(
        sendResult.message ??
          "Envoi Brevo autorisé et programmation transmise à Brevo."
      );
    } catch (approvalError) {
      setError(
        approvalError instanceof Error
          ? approvalError.message
          : "Une erreur est survenue."
      );
    } finally {
      setIsApprovingBrevoSend(
        false
      );
    }
  }

  async function publishGoogleBusiness() {
    if (channel !== "google_business") {
      return;
    }

    if (
      status !== "ready" &&
      status !== "scheduled"
    ) {
      setMessage(null);
      setError(
        "Valide d’abord la publication Google Business."
      );

      return;
    }

    if (!content.trim()) {
      setMessage(null);
      setError(
        "Le contenu Google Business est vide."
      );

      return;
    }

    const confirmed =
      window.confirm(
        "Publier maintenant ce contenu sur la fiche Google Business Profile LBMedia ? Cette action le rendra visible publiquement."
      );

    if (!confirmed) {
      return;
    }

    setIsPublishingGoogleBusiness(
      true
    );

    setMessage(null);
    setError(null);

    try {
      await updatePublication(
        status,
        scheduledAt
      );

      const response =
        await fetch(
          `/api/publications/${publication.id}/publish-google-business`,
          {
            method: "POST",
          }
        );

      const result =
        await response.json();

      if (
        !response.ok ||
        !result.success
      ) {
        if (
          result.sent ===
          true
        ) {
          throw new Error(
            result.message ??
              "La publication a été envoyée à Google, mais Office n’a pas pu enregistrer son statut. Ne republie pas le contenu."
          );
        }

        throw new Error(
          result.message ??
            "Impossible de publier sur Google Business Profile."
        );
      }

      if (
        result.publication
      ) {
        syncFields(
          result.publication
        );
      }

      setScheduledAt("");

      setMessage(
        result.message ??
          "Publication Google Business effectuée."
      );
    } catch (
      googleBusinessError
    ) {
      setError(
        googleBusinessError instanceof Error
          ? googleBusinessError.message
          : "Une erreur est survenue."
      );
    } finally {
      setIsPublishingGoogleBusiness(
        false
      );
    }
  }

  async function publishFacebook() {
    if (publishLock.current) return;
    if (
      status !== "ready" &&
      status !== "scheduled"
    ) {
      setMessage(null);
      setError(
        "Valide d’abord la publication Facebook avant de la publier."
      );

      return;
    }

    const confirmed =
      window.confirm(
        "Publier maintenant ce contenu sur la page Facebook LBMedia ? Cette action le rendra visible publiquement."
      );

    if (!confirmed) {
      return;
    }

    publishLock.current = true;
    setIsPublishingFacebook(
      true
    );

    setMessage(null);
    setError(null);

    try {
      await updatePublication(status, scheduledAt, true);

      const response =
        await fetch(
          `/api/publications/${publication.id}/publish-facebook`,
          {
            method: "POST",
          }
        );

      const result =
        await response.json();
      if (result.publication) syncFields(result.publication);

      if (
        !response.ok ||
        !result.success
      ) {
        throw new Error(
          result.message ??
            "Impossible de publier sur Facebook."
        );
      }

      setMessage(result.message ?? "Publication Facebook effectuée.");
    } catch (
      facebookError
    ) {
      setError(
        facebookError instanceof Error
          ? facebookError.message
          : "Une erreur est survenue."
      );
    } finally {
      publishLock.current = false;
      setIsPublishingFacebook(
        false
      );
    }
  }

  function syncFields(
    updatedPublication: Publication,
    persisted = true,
  ) {
    if (lastSynced.current === updatedPublication) return;
    lastSynced.current = updatedPublication;
    if (persisted) onPublicationSaved?.(updatedPublication);
    setConfirmedSchedule(updatedPublication.scheduled_at);
    setRevision(updatedPublication.linkedin_revision);
    setHistoryRefresh(n => n + 1);
    setBrief(updatedPublication.brief ?? "");

    setTitle(
      updatedPublication.title ??
        ""
    );

    setContent(
      updatedPublication.content ??
        ""
    );

    setStatus(
      updatedPublication.status
    );

    setScheduledAt(
      updatedPublication.source_publication_id ? parisInput(updatedPublication.scheduled_at) : toLocalDateTimeValue(
        updatedPublication.scheduled_at
      )
    );

    setSlug(
      updatedPublication.slug ??
        ""
    );

    setSeoTitle(
      updatedPublication.seo_title ??
        ""
    );

    setMetaDescription(
      updatedPublication.meta_description ??
        ""
    );

    setImageUrl(
      updatedPublication.image_url ??
        ""
    );

    setImageAlt(
      updatedPublication.image_alt ??
        ""
    );

    setSubject(
      updatedPublication.subject ??
        ""
    );

    setPreviewText(
      updatedPublication.preview_text ??
        ""
    );

    setCallToAction(
      updatedPublication.call_to_action ??
        ""
    );

    setLinkUrl(
      updatedPublication.link_url ??
        ""
    );

    setHashtags(
      updatedPublication.hashtags ??
        ""
    );

    setFollowUpText(
      updatedPublication.follow_up_text ??
        ""
    );

    setIsFollowUpCopied(false);

    setBrevoCampaignId(
      updatedPublication.brevo_campaign_id
    );

    setBrevoSendApprovedAt(
      updatedPublication.brevo_send_approved_at
    );
  }

  const reason = scheduledBlock({ channel, status, brevo_send_approved_at: brevoSendApprovedAt }, locks);
  const linkedInBlocked = channel === "linkedin" && (!linkedInHistory || linkedInHistory.blocked || linkedInHistory.mode === "paused" ||
    (linkedInHistory.mode === "transactional" && linkedInHistory.revision !== revision));
  const isBusy =
    isSaving ||
    isLoadingArticleLink ||
    isGenerating ||
    isGeneratingVisual ||
    isGeneratingFollowUp ||
    isChangingStatus ||
    isCreatingBrevoDraft ||
    isApprovingBrevoSend ||
    isPublishingFacebook ||
    isPublishingGoogleBusiness ||
    isPublishingLinkedIn ||
    isMarkingPublished || linkedInBlocked;

  const displayedSchedule = publication.source_publication_id ? confirmedSchedule ?? scheduledAt : scheduledAt;
  const canEdit =
    status !== "published" && !linkedInBlocked;

  const canPlan =
    (status === "ready" || (Boolean(publication.source_publication_id) && status === "scheduled")) && !linkedInBlocked;

  const theme =
    getChannelTheme(
      channel
    );

  return (
    <article
      className={`overflow-hidden rounded-2xl border bg-white shadow-sm ${theme.border}`}
    >
      <div
        className={`border-b p-5 ${theme.header}`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${theme.icon}`}
            >
              <ChannelIcon
                channel={
                  channel
                }
              />
            </div>

            <div>
              <p
                className={`text-xs font-bold uppercase tracking-[0.18em] ${theme.eyebrow}`}
              >
                {getChannelEyebrow(
                  channel
                )}
              </p>

              <h3 className="mt-1 text-xl font-bold text-slate-950">
                {label}
              </h3>

              <p className="mt-1 text-sm leading-6 text-slate-600">
                {getChannelDescription(
                  channel
                )}
              </p>
            </div>
          </div>

          {reason ? (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-bold text-amber-900">Bloquée</span>
          ) : <StatusBadge status={status} />}
        </div>
      </div>

      <div className={channel === "linkedin" ? "p-3 sm:p-5" : "p-5"}>
        {channel === "linkedin" && <LinkedInHistoryPanel id={publication.id} revision={revision} status={status}
          refreshKey={historyRefresh} onHistory={setLinkedInHistory} onPublication={syncFields}
          onReload={() => { if (window.confirm("Recharger les données serveur ? Les modifications non enregistrées de cet éditeur seront remplacées.")) router.refresh(); }}
          disabled={isSaving || isPublishingLinkedIn || isChangingStatus || isGeneratingFollowUp} />}
        <DeliveryWarning reason={reason} />
        {status === "ready" && channel === "facebook" && facebookManualBlock ? (
          <StatusPanel tone="amber" title="Facebook · publication indisponible" description={facebookManualBlock} />
        ) : status === "ready" ? (
          <StatusPanel
            tone="emerald"
            title="Contenu validé"
            description="Cette déclinaison est prête à être planifiée ou publiée."
          />
        ) : null}

        {reason && scheduledAt && <p className="mb-4 text-sm text-slate-700">Date conservée · {formatDateTime(displayedSchedule)}</p>}
        {status === "scheduled" && !reason ? (
          <StatusPanel
            tone="cyan"
            title="Publication planifiée"
            description={
              scheduledAt
                ? `Prévue le ${formatDateTime(displayedSchedule)}.`
                : "Une date de publication doit être définie."
            }
          />
        ) : null}

        {channel === "brevo" &&
        status === "scheduled" ? (
          brevoSendApprovedAt ? (
            <StatusPanel
              tone="emerald"
              title="Envoi Brevo autorisé"
              description="L’autorisation est enregistrée. Vérifie le statut de la campagne dans Brevo avant tout nouvel envoi."
            />
          ) : (
            <StatusPanel
              tone="amber"
              title="Envoi Brevo non autorisé"
              description="La campagne est planifiée dans Office, mais elle ne sera transmise à Brevo qu’après ton autorisation explicite."
            />
          )
        ) : null}

        {status === "published" ? (
          <StatusPanel
            tone="slate"
            title="Publication effectuée"
            description="Cette déclinaison est marquée comme publiée."
          />
        ) : null}

        {status === "failed" && (channel !== "linkedin" || linkedInHistory?.mode === "legacy") ? (
          <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 p-5">
            <p className="text-sm font-bold text-red-900">
              Publication en échec
            </p>

            <p className="mt-1 text-sm leading-6 text-red-700">
              {channel === "facebook"
                ? "Vérifie sur Facebook que la tentative est terminée et que le contenu n’a pas été publié avant toute nouvelle planification."
                : "Le contenu n’a pas été publié. Tu peux le remettre en attente puis le replanifier."}
            </p>

            <button
              type="button"
              onClick={
                retryFailedPublication
              }
              disabled={isBusy}
              className="mt-4 rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isChangingStatus
                ? "Remise en attente..."
                : "Réessayer"}
            </button>
          </div>
        ) : null}

        {canPlan ? (
          <section className="mb-5 rounded-2xl border border-cyan-200 bg-cyan-50/60 p-5">
            <div className="flex items-start gap-3">
              <div className={`${publication.source_publication_id ? "hidden sm:flex" : "flex"} h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-100 text-cyan-700`}>
                <CalendarIcon />
              </div>

              <div className="flex-1">
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-700">
                  Planification
                </p>

                <label className="mt-1 block text-sm font-bold text-slate-900">
                  Date et heure de publication{publication.source_publication_id && " (Europe/Paris)"}
                </label>

                <div className="mt-3 flex flex-wrap gap-3">
                  <input
                    type="datetime-local"
                    aria-label={publication.source_publication_id ? "Date et heure de publication (Europe/Paris)" : "Date et heure de publication"}
                    value={
                      scheduledAt
                    }
                    onChange={(event) =>
                      setScheduledAt(
                        event.target.value
                      )
                    }
                    disabled={isBusy}
                    className={`${publication.source_publication_id ? "min-w-0 w-full sm:min-w-64 sm:flex-1" : "min-w-64 flex-1"} rounded-xl border border-cyan-200 bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-cyan-500 focus:ring-4 focus:ring-cyan-100 disabled:opacity-50`}
                  />

                  <button
                    type="button"
                    onClick={
                      schedulePublication
                    }
                    disabled={
                      isBusy ||
                      !scheduledAt
                    }
                    className="rounded-xl bg-cyan-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-cyan-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isChangingStatus
                      ? "Planification..."
                      : status === "scheduled" ? "Déplacer la programmation" : "Planifier"}
                  </button>
                </div>
              </div>
            </div>
          </section>
        ) : null}

        <section className="rounded-2xl border border-slate-200 bg-slate-50/50 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">
                Actions
              </p>

              <p className="mt-1 text-sm text-slate-600">
                Génération, validation et diffusion de cette déclinaison.
              </p>
            </div>

            <div className="flex flex-wrap justify-end gap-3">
              {((channel === "linkedin" && linkedInHistory?.mode === "legacy") ||
                channel === "facebook" ||
                channel ===
                  "google_business") &&
              (status === "ready" ||
                status ===
                  "scheduled") ? (
                <button
                  type="button"
                  onClick={
                    markAsPublished
                  }
                  disabled={isBusy}
                  className="rounded-xl border border-emerald-200 bg-white px-4 py-2.5 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isMarkingPublished
                    ? "Mise à jour..."
                    : "Marquer comme publié"}
                </button>
              ) : null}

              {channel === "linkedin" &&
              (status === "ready" ||
                status ===
                  "scheduled") ? (
                <button
                  type="button"
                  onClick={
                    publishLinkedIn
                  }
                  disabled={isBusy}
                  className="rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isPublishingLinkedIn
                    ? "Publication LinkedIn..."
                    : "Publier maintenant"}
                </button>
              ) : null}

              {channel === "brevo" &&
              (status === "ready" ||
                status ===
                  "scheduled") ? (
                <button
                  type="button"
                  onClick={
                    createBrevoDraft
                  }
                  disabled={isBusy}
                  className="rounded-xl border border-orange-200 bg-orange-50 px-4 py-2.5 text-sm font-semibold text-orange-700 transition hover:bg-orange-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isCreatingBrevoDraft
                    ? "Création dans Brevo..."
                    : "Créer le brouillon dans Brevo"}
                </button>
              ) : null}

              {channel === "brevo" &&
              status === "scheduled" &&
              !brevoSendApprovedAt ? (
                <button
                  type="button"
                  onClick={
                    approveBrevoSend
                  }
                  disabled={
                    isBusy ||
                    !brevoCampaignId
                  }
                  className="rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isApprovingBrevoSend
                    ? "Transmission à Brevo..."
                    : "Autoriser l’envoi Brevo"}
                </button>
              ) : null}

              {channel ===
                "google_business" &&
              (status === "ready" ||
                status ===
                  "scheduled") ? (
                <button
                  type="button"
                  onClick={
                    publishGoogleBusiness
                  }
                  disabled={isBusy}
                  className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isPublishingGoogleBusiness
                    ? "Publication Google..."
                    : "Publier maintenant"}
                </button>
              ) : null}

              {channel === "facebook" &&
              (status === "ready" ||
                status ===
                  "scheduled") ? (
                <button
                  type="button"
                  onClick={
                    publishFacebook
                  }
                  disabled={isBusy || Boolean(facebookManualBlock)}
                  className="rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isPublishingFacebook
                    ? "Publication Facebook..."
                    : "Publier maintenant"}
                </button>
              ) : null}

              {status === "draft" && !publication.source_publication_id ? (
                <button
                  type="button"
                  onClick={
                    generatePublication
                  }
                  disabled={isBusy}
                  className="rounded-xl border border-violet-200 bg-white px-4 py-2.5 text-sm font-semibold text-violet-700 transition hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isGenerating
                    ? "Génération..."
                    : "Générer avec l’IA"}
                </button>
              ) : null}

              {status === "draft" ? (
                <button
                  type="button"
                  onClick={
                    validatePublication
                  }
                  disabled={
                    isBusy ||
                    !content.trim()
                  }
                  className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isChangingStatus
                    ? "Validation..."
                    : "Valider"}
                </button>
              ) : null}

              {status === "ready" ? (
                <button
                  type="button"
                  onClick={
                    returnToDraft
                  }
                  disabled={isBusy}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Repasser en brouillon
                </button>
              ) : null}

              {status ===
              "scheduled" ? (
                <button
                  type="button"
                  onClick={
                    cancelSchedule
                  }
                  disabled={isBusy}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Annuler la planification
                </button>
              ) : null}

              {status === "failed" && channel !== "linkedin" ? (
                <button
                  type="button"
                  onClick={
                    returnToDraft
                  }
                  disabled={isBusy}
                  className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Repasser en brouillon
                </button>
              ) : null}
            </div>
          </div>
        </section>

        {!publication.news_id ? (
          <section className="mt-5 rounded-2xl border border-amber-200 bg-amber-50/50 p-5">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-amber-700">
              Préparation éditoriale
            </p>
            <h4 className="mt-1 text-lg font-bold text-slate-950">
              Brief de la publication
            </h4>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Ces consignes servent à la rédaction par Pénélope. Elles ne sont
              pas envoyées sur les réseaux. Le texte publiable se trouve dans
              la section Contenu ci-dessous.
            </p>
            <div className="mt-4">
              <TextArea
                label="Consignes de rédaction"
                value={brief}
                onChange={setBrief}
                rows={5}
                disabled={!canEdit || isBusy}
                tone="border-amber-200 focus:border-amber-500 focus:ring-amber-50"
              />
            </div>
            {publication.group_id ? (
              <p className="mt-2 text-xs leading-5 text-amber-800">
                Ce brief est enregistré pour cette déclinaison. Les textes des
                autres supports restent indépendants.
              </p>
            ) : null}
          </section>
        ) : null}

        <section
          className={`mt-5 rounded-2xl border ${channel === "linkedin" ? "p-3 sm:p-5" : "p-5"} ${theme.content}`}
        >
          <div className="mb-5">
            <p
              className={`text-xs font-bold uppercase tracking-[0.16em] ${theme.eyebrow}`}
            >
              Contenu
            </p>

            <h4 className="mt-1 text-lg font-bold text-slate-950">
              {getContentTitle(
                channel
              )}
            </h4>
          </div>

          <div className="grid gap-5">
            {channel === "brevo" ? (
              <>
                <div className="grid gap-5 md:grid-cols-2">
                  <Field
                    label="Objet de l’email"
                    value={subject}
                    onChange={
                      setSubject
                    }
                    disabled={
                      !canEdit ||
                      isBusy
                    }
                    tone={
                      theme.fieldTone
                    }
                  />

                  <Field
                    label="Préheader"
                    value={
                      previewText
                    }
                    onChange={
                      setPreviewText
                    }
                    disabled={
                      !canEdit ||
                      isBusy
                    }
                    tone={
                      theme.fieldTone
                    }
                  />
                </div>

                <TextArea
                  label="Contenu de la newsletter"
                  value={content}
                  onChange={
                    setContent
                  }
                  rows={12}
                  disabled={
                    !canEdit ||
                    isBusy
                  }
                  tone={
                    theme.fieldTone
                  }
                />

                <Field
                  label="Lien"
                  value={linkUrl}
                  onChange={
                    setLinkUrl
                  }
                  placeholder="https://..."
                  disabled={
                    !canEdit ||
                    isBusy
                  }
                  tone={
                    theme.fieldTone
                  }
                />
              </>
            ) : null}

            {channel ===
            "google_business" ? (
              <>
                <TextArea
                  label="Texte Google Business"
                  value={content}
                  onChange={
                    setContent
                  }
                  rows={8}
                  disabled={
                    !canEdit ||
                    isBusy
                  }
                  tone={
                    theme.fieldTone
                  }
                />

                <div className="grid gap-5 md:grid-cols-2">
                  <Field
                    label="Appel à l’action"
                    value={
                      callToAction
                    }
                    onChange={
                      setCallToAction
                    }
                    placeholder="En savoir plus"
                    disabled={
                      !canEdit ||
                      isBusy
                    }
                    tone={
                      theme.fieldTone
                    }
                  />

                  <Field
                    label="Lien"
                    value={linkUrl}
                    onChange={
                      setLinkUrl
                    }
                    placeholder="https://..."
                    disabled={
                      !canEdit ||
                      isBusy
                    }
                    tone={
                      theme.fieldTone
                    }
                  />
                </div>
              </>
            ) : null}

            {channel ===
            "linkedin" ? (
              <>
                <TextArea
                  label="Post LinkedIn"
                  value={content}
                  onChange={
                    setContent
                  }
                  rows={10}
                  disabled={
                    !canEdit ||
                    isBusy
                  }
                  tone={
                    theme.fieldTone
                  }
                />

                <div className="grid gap-5 md:grid-cols-2">
                  <Field
                    label="Hashtags"
                    value={hashtags}
                    onChange={
                      setHashtags
                    }
                    placeholder="#communication #marketing"
                    disabled={
                      !canEdit ||
                      isBusy
                    }
                    tone={
                      theme.fieldTone
                    }
                  />

                  <Field
                    label="Lien"
                    value={linkUrl}
                    onChange={
                      setLinkUrl
                    }
                    placeholder="https://..."
                    disabled={
                      Boolean(publication.source_publication_id) || !canEdit ||
                      isBusy
                    }
                    tone={
                      theme.fieldTone
                    }
                  />
                </div>

                <div className="-mx-3 rounded-2xl border border-sky-200 bg-white p-3 sm:mx-0 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.16em] text-sky-600">
                        Relances LinkedIn
                      </p>

                      <h5 className="mt-1 text-base font-bold text-slate-950">
                        Commentaire de relance
                      </h5>

                      <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
                        Pénélope prépare une courte relance à publier quelques jours après le post pour le remettre naturellement en avant.
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {followUpText ? (
                        <button
                          type="button"
                          onClick={
                            copyFollowUpText
                          }
                          disabled={isBusy}
                          className="rounded-xl border border-sky-200 bg-white px-4 py-2.5 text-sm font-semibold text-sky-700 transition hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isFollowUpCopied
                            ? "Copié ✓"
                            : "Copier le commentaire"}
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={
                          generateFollowUp
                        }
                        disabled={
                          isBusy ||
                          !content.trim()
                        }
                        className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-sm font-semibold text-sky-700 transition hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isGeneratingFollowUp
                          ? "Génération de la relance..."
                          : "Générer un commentaire de relance"}
                      </button>
                    </div>
                  </div>

                  <div className="mt-4">
                    <TextArea
                      label="Texte du commentaire"
                      value={followUpText}
                      onChange={(
                        value
                      ) => {
                        setFollowUpText(
                          value
                        );
                        setIsFollowUpCopied(
                          false
                        );
                      }}
                      rows={3}
                      disabled={isBusy}
                      tone={
                        theme.fieldTone
                      }
                    />
                  </div>
                  {publication.news_id && <LinkedInFollowUps key={publication.id} id={publication.id}
                    revision={revision} published={status === "published"} disabled={isBusy || linkedInHistory?.mode !== "transactional"} />}
                </div>
              </>
            ) : null}

            {channel ===
            "facebook" ? (
              <>
                <TextArea
                  label="Post Facebook"
                  value={content}
                  onChange={
                    setContent
                  }
                  rows={10}
                  disabled={
                    !canEdit ||
                    isBusy
                  }
                  tone={
                    theme.fieldTone
                  }
                />

                <Field
                  label="Lien"
                  value={linkUrl}
                  onChange={
                    setLinkUrl
                  }
                  placeholder="https://..."
                  disabled={
                    !canEdit ||
                    isBusy
                  }
                  tone={
                    theme.fieldTone
                  }
                />
              </>
            ) : null}
            {isArticleSocial && canEdit ? (
              <div className="flex flex-wrap items-end gap-3">
                <button type="button" onClick={loadWordPressLink} disabled={isBusy}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800 disabled:opacity-50">
                  {isLoadingArticleLink ? "Vérification du lien…" : "Récupérer le lien WordPress"}
                </button>
                {status === "draft" ? (
                  <label className="flex flex-col gap-1 text-sm font-semibold text-slate-800">
                    Lien à la génération
                    <select value={articleLinkMode} onChange={event => setArticleLinkMode(event.target.value as typeof articleLinkMode)}
                      disabled={isBusy} className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
                      <option value="article">Utiliser le lien WordPress</option>
                      <option value="keep">Conserver le lien enregistré</option>
                      <option value="none">Générer sans lien</option>
                    </select>
                  </label>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>

        {supportsVisual ? (
          <section className="mt-5 rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50/70 via-white to-sky-50/60 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-violet-600">
                  Visuel
                </p>

                <h4 className="mt-1 text-lg font-bold text-slate-950">
                  Visuel du post
                </h4>

                <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
                  {publication.group_id
                    ? "Un seul visuel est généré et partagé entre les supports associés."
                    : "Pénélope génère une illustration éditoriale LBMedia à partir du contenu de la publication."}
                </p>
              </div>

              {canEdit && !(channel === "linkedin" && linkedInHistory?.visualLocked) ? (
                <button
                  type="button"
                  onClick={
                    () => prepareVisual()
                  }
                  disabled={
                    isBusy ||
                    (!publication.news_id && !content.trim())
                  }
                  className="rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isGeneratingVisual
                    ? "Préparation du visuel…"
                    : imageUrl
                      ? "Régénérer le visuel"
                      : "Générer le visuel"}
                </button>
              ) : null}
            </div>

            {canEdit && !(channel === "linkedin" && linkedInHistory?.visualLocked) ? (
              <div className="mt-4">
                <VisualOptions instructions={visualInstructions} onInstructions={setVisualInstructions}
                  onFile={file => void prepareVisual(file)} disabled={isBusy} />
              </div>
            ) : null}

            {imageUrl ? (
              <div className="mt-5">
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-sm">
                  <img
                    src={imageUrl}
                    alt={imageAlt}
                    className="aspect-[3/2] w-full object-cover"
                  />
                </div>

                <div className="mt-4 rounded-2xl border border-violet-100 bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.14em] text-violet-600">
                        Accessibilité
                      </p>

                      <p className="mt-1 text-sm font-semibold text-slate-900">
                        Texte ALT du visuel
                      </p>
                    </div>

                    {imageAlt ? (
                      <button
                        type="button"
                        onClick={
                          copyImageAlt
                        }
                        className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-2 text-sm font-semibold text-violet-700 transition hover:bg-violet-100"
                      >
                        Copier l&apos;ALT
                      </button>
                    ) : null}
                  </div>

                  <div className="mt-3">
                    <TextArea
                      label="Description alternative"
                      value={imageAlt}
                      onChange={
                        setImageAlt
                      }
                      rows={3}
                      disabled={
                        !canEdit || (channel === "linkedin" && Boolean(linkedInHistory?.visualLocked)) ||
                        isBusy ||
                        Boolean(publication.group_id)
                      }
                      tone="border-violet-200 focus:border-violet-500 focus:ring-violet-50"
                    />
                  </div>

                  {publication.group_id ? (
                    <p className="mt-2 text-xs leading-5 text-slate-500">
                      Pour une publication multisupports, le texte ALT est commun
                      et synchronisé lors de la génération du visuel.
                    </p>
                  ) : null}
                  {!imageAlt ? (
                    <p className="mt-2 text-xs leading-5 text-slate-500">
                      Le texte ALT sera généré automatiquement avec le prochain visuel.
                    </p>
                  ) : null}
                </div>

                <div className="mt-3 flex justify-end">
                  <a
                    href={imageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center rounded-xl border border-violet-200 bg-white px-4 py-2.5 text-sm font-semibold text-violet-700 transition hover:bg-violet-50"
                  >
                    Ouvrir le visuel
                  </a>
                </div>
              </div>
            ) : (
              <div className="mt-5 flex min-h-48 items-center justify-center rounded-2xl border border-dashed border-violet-200 bg-white/80 px-6 py-10 text-center">
                <div>
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
                    <ImageIcon />
                  </div>

                  <p className="mt-3 text-sm font-bold text-slate-900">
                    Aucun visuel généré
                  </p>

                  <p className="mt-1 text-sm text-slate-500">
                    Le visuel sera créé à partir du texte du post.
                  </p>
                </div>
              </div>
            )}
          </section>
        ) : null}

        {message ? (
          <p className="mt-5 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm font-medium text-emerald-700">
            {message}
          </p>
        ) : null}

        {error ? (
          <p className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-medium text-red-700">
            {error}
          </p>
        ) : null}

        {canEdit ? (
          <div className="mt-5 flex justify-end border-t border-slate-200 pt-5">
            <button
              type="button"
              onClick={
                savePublication
              }
              disabled={isBusy}
              className={`rounded-xl px-5 py-3 text-sm font-semibold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${theme.saveButton}`}
            >
              {isSaving
                ? "Enregistrement..."
                : "Enregistrer"}
            </button>
          </div>
        ) : null}
      </div>
    </article>
  );
}

type FieldProps = {
  label: string;
  value: string;
  onChange: (
    value: string
  ) => void;
  placeholder?: string;
  disabled?: boolean;
  tone?: string;
};

function Field({
  label,
  value,
  onChange,
  placeholder,
  disabled = false,
  tone = "border-slate-300 focus:border-blue-500 focus:ring-blue-50",
}: FieldProps) {
  return (
    <div>
      <label className="block text-xs font-bold uppercase tracking-[0.14em] text-slate-500">
        {label}
      </label>

      <input
        value={value}
        onChange={(event) =>
          onChange(
            event.target.value
          )
        }
        placeholder={
          placeholder
        }
        disabled={disabled}
        className={`mt-2 w-full rounded-xl border bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:ring-4 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 ${tone}`}
      />
    </div>
  );
}

type TextAreaProps = {
  label: string;
  value: string;
  onChange: (
    value: string
  ) => void;
  rows: number;
  disabled?: boolean;
  tone?: string;
};

function TextArea({
  label,
  value,
  onChange,
  rows,
  disabled = false,
  tone = "border-slate-300 focus:border-blue-500 focus:ring-blue-50",
}: TextAreaProps) {
  return (
    <div>
      <div className="flex items-center justify-between gap-4">
        <label className="block text-xs font-bold uppercase tracking-[0.14em] text-slate-500">
          {label}
        </label>

        <span className="text-xs text-slate-400">
          {
            value.trim().length
          }{" "}
          caractères
        </span>
      </div>

      <textarea
        value={value}
        onChange={(event) =>
          onChange(
            event.target.value
          )
        }
        rows={rows}
        disabled={disabled}
        className={`mt-2 w-full resize-y rounded-xl border bg-white px-4 py-4 text-sm leading-7 text-slate-950 outline-none transition focus:ring-4 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 ${tone}`}
      />
    </div>
  );
}

function StatusBadge({
  status,
}: {
  status: PublicationStatus;
}) {
  const styles: Record<
    PublicationStatus,
    string
  > = {
    draft:
      "border-slate-200 bg-white text-slate-600",
    ready:
      "border-amber-200 bg-amber-50 text-amber-700",
    scheduled:
      "border-cyan-200 bg-cyan-50 text-cyan-700",
    published:
      "border-emerald-200 bg-emerald-50 text-emerald-700",
    failed:
      "border-red-200 bg-red-50 text-red-700",
  };

  const labels: Record<
    PublicationStatus,
    string
  > = {
    draft: "Brouillon",
    ready: "Prête",
    scheduled: "Planifiée",
    published: "Publiée",
    failed: "Échec",
  };

  return (
    <span
      className={`rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}

function StatusPanel({
  tone,
  title,
  description,
}: {
  tone:
    | "emerald"
    | "cyan"
    | "amber"
    | "slate";
  title: string;
  description: string;
}) {
  const styles = {
    emerald:
      "border-emerald-200 bg-emerald-50 text-emerald-700",
    cyan:
      "border-cyan-200 bg-cyan-50 text-cyan-700",
    amber:
      "border-amber-200 bg-amber-50 text-amber-700",
    slate:
      "border-slate-200 bg-slate-50 text-slate-600",
  };

  return (
    <div
      className={`mb-5 rounded-2xl border p-4 ${styles[tone]}`}
    >
      <p className="text-sm font-bold">
        {title}
      </p>

      <p className="mt-1 text-sm leading-6 opacity-90">
        {description}
      </p>
    </div>
  );
}

function formatDateTime(
  value: string
) {
  const date =
    new Date(value);

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return value;
  }

  return new Intl.DateTimeFormat(
    "fr-FR",
    {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone:
        "Europe/Paris",
    }
  ).format(date);
}

function getChannelDescription(
  channel: PublicationChannel
) {
  const descriptions: Record<
    PublicationChannel,
    string
  > = {
    website:
      "Article de référence publié sur lbmedia.fr.",
    brevo:
      "Newsletter ou email préparé pour Brevo.",
    google_business:
      "Publication courte pour la fiche Google Business.",
    linkedin:
      "Publication professionnelle destinée à LinkedIn.",
    facebook:
      "Publication destinée à la page Facebook.",
  };

  return descriptions[channel];
}

function getChannelEyebrow(
  channel: PublicationChannel
) {
  const labels: Record<
    PublicationChannel,
    string
  > = {
    website: "Site Web",
    brevo: "Email marketing",
    google_business:
      "Visibilité locale",
    linkedin:
      "Réseau professionnel",
    facebook:
      "Réseau social",
  };

  return labels[channel];
}

function getContentTitle(
  channel: PublicationChannel
) {
  const labels: Record<
    PublicationChannel,
    string
  > = {
    website:
      "Article WordPress",
    brevo:
      "Newsletter Brevo",
    google_business:
      "Publication Google Business",
    linkedin:
      "Publication LinkedIn",
    facebook:
      "Publication Facebook",
  };

  return labels[channel];
}

function getChannelTheme(
  channel: PublicationChannel
) {
  const themes = {
    website: {
      border:
        "border-violet-200",
      header:
        "border-violet-100 bg-gradient-to-r from-violet-50 to-white",
      content:
        "border-violet-100 bg-violet-50/30",
      icon:
        "bg-violet-100 text-violet-700",
      eyebrow:
        "text-violet-600",
      fieldTone:
        "border-violet-200 focus:border-violet-500 focus:ring-violet-50",
      saveButton:
        "bg-violet-600 hover:bg-violet-700",
    },

    brevo: {
      border:
        "border-orange-200",
      header:
        "border-orange-100 bg-gradient-to-r from-orange-50 to-white",
      content:
        "border-orange-100 bg-orange-50/30",
      icon:
        "bg-orange-100 text-orange-700",
      eyebrow:
        "text-orange-600",
      fieldTone:
        "border-orange-200 focus:border-orange-500 focus:ring-orange-50",
      saveButton:
        "bg-orange-600 hover:bg-orange-700",
    },

    google_business: {
      border:
        "border-emerald-200",
      header:
        "border-emerald-100 bg-gradient-to-r from-emerald-50 to-white",
      content:
        "border-emerald-100 bg-emerald-50/30",
      icon:
        "bg-emerald-100 text-emerald-700",
      eyebrow:
        "text-emerald-600",
      fieldTone:
        "border-emerald-200 focus:border-emerald-500 focus:ring-emerald-50",
      saveButton:
        "bg-emerald-600 hover:bg-emerald-700",
    },

    linkedin: {
      border:
        "border-sky-200",
      header:
        "border-sky-100 bg-gradient-to-r from-sky-50 to-white",
      content:
        "border-sky-100 bg-sky-50/30",
      icon:
        "bg-sky-100 text-sky-700",
      eyebrow:
        "text-sky-600",
      fieldTone:
        "border-sky-200 focus:border-sky-500 focus:ring-sky-50",
      saveButton:
        "bg-sky-600 hover:bg-sky-700",
    },

    facebook: {
      border:
        "border-blue-200",
      header:
        "border-blue-100 bg-gradient-to-r from-blue-50 to-white",
      content:
        "border-blue-100 bg-blue-50/30",
      icon:
        "bg-blue-100 text-blue-700",
      eyebrow:
        "text-blue-600",
      fieldTone:
        "border-blue-200 focus:border-blue-500 focus:ring-blue-50",
      saveButton:
        "bg-blue-600 hover:bg-blue-700",
    },
  };

  return themes[channel];
}

function ChannelIcon({
  channel,
}: {
  channel: PublicationChannel;
}) {
  if (
    channel === "brevo"
  ) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        className="h-5 w-5"
        aria-hidden="true"
      >
        <rect
          x="3"
          y="5"
          width="18"
          height="14"
          rx="2"
        />
        <path d="m4 7 8 6 8-6" />
      </svg>
    );
  }

  if (
    channel ===
    "google_business"
  ) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        className="h-5 w-5"
        aria-hidden="true"
      >
        <path d="M4 10h16" />
        <path d="m5 10 1-5h12l1 5" />
        <path d="M6 10v9h12v-9" />
        <path d="M9 19v-5h6v5" />
      </svg>
    );
  }

  if (
    channel === "linkedin"
  ) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        className="h-5 w-5"
        aria-hidden="true"
      >
        <rect
          x="3"
          y="3"
          width="18"
          height="18"
          rx="3"
        />
        <path d="M8 10v7" />
        <path d="M8 7.5v.01" />
        <path d="M12 17v-4a3 3 0 0 1 6 0v4" />
        <path d="M12 10v7" />
      </svg>
    );
  }

  if (
    channel === "facebook"
  ) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        className="h-5 w-5"
        aria-hidden="true"
      >
        <circle
          cx="12"
          cy="12"
          r="9"
        />
        <path d="M13.5 8H12a2 2 0 0 0-2 2v8" />
        <path d="M8 13h6" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      className="h-5 w-5"
      aria-hidden="true"
    >
      <rect
        x="4"
        y="3"
        width="16"
        height="18"
        rx="2"
      />
      <path d="M8 8h8" />
      <path d="M8 12h8" />
      <path d="M8 16h5" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <rect
        x="3"
        y="5"
        width="18"
        height="16"
        rx="2"
      />
      <path d="M16 3v4" />
      <path d="M8 3v4" />
      <path d="M3 10h18" />
    </svg>
  );
}

function ImageIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      className="h-5 w-5"
      aria-hidden="true"
    >
      <rect
        x="3"
        y="4"
        width="18"
        height="16"
        rx="2"
      />

      <circle
        cx="8.5"
        cy="9"
        r="1.5"
      />

      <path d="m4 17 4.5-4.5 3.5 3 2.5-2.5L20 18" />
    </svg>
  );
}
