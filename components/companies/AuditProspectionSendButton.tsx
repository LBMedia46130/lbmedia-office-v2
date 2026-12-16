"use client";
import { CommercialTestButton } from "@/components/companies/CommercialTest";
import {
  useEffect,
  useState,
} from "react";
import {
  useRouter,
} from "next/navigation";
type ProposalType =
  | "optimization"
  | "optimization_redesign"
  | "redesign"
  | "new_website";
type AuditProspectionSendButtonProps = {
  prospectionId: string;
  auditPdfSource: string | null;
  proposalPdfSource: string;
  status:
    | "draft"
    | "ready"
    | "sent"
    | "follow_up"
    | "replied"
    | "stopped";
  proposalType?:
    | ProposalType
    | null;
  recipientEmail:
    | string
    | null;
  attachmentUrl:
    | string
    | null;
  sentAt:
    | string
    | null;
  followUpAt:
    | string
    | null;
};
type EditStateEventDetail = {
  prospectionId: string;
  isDirty: boolean;
  isSaving: boolean;
};
type PdfKind = "audit" | "proposal";
type PdfPreview = { source: string | null; token: string };
type SendTrace = {
  recipient_email:
    | string
    | null;
  sent_at:
    | string
    | null;
  sent_subject:
    | string
    | null;
  sent_email_content:
    | string
    | null;
  sent_html_content:
    | string
    | null;
  sent_proposal_url:
    | string
    | null;
  sent_client_report_attached:
    | boolean
    | null;
  sent_client_report_url?: string | null;
  sent_client_report_unavailable?: boolean;
  smtp_message_id:
    | string
    | null;
};
export default function AuditProspectionSendButton({
  prospectionId,
  auditPdfSource,
  proposalPdfSource,
  status,
  proposalType = null,
  recipientEmail,
  attachmentUrl,
  sentAt,
  followUpAt,
}: AuditProspectionSendButtonProps) {
  const router =
    useRouter();
  const [
    isSending,
    setIsSending,
  ] =
    useState(false);
  const [
    hasUnsavedChanges,
    setHasUnsavedChanges,
  ] =
    useState(false);
  const [
    editorIsSaving,
    setEditorIsSaving,
  ] =
    useState(false);
  const [
    message,
    setMessage,
  ] =
    useState<
      string | null
    >(null);
  const [
    error,
    setError,
  ] =
    useState<
      string | null
    >(null);
  const [
    trace,
    setTrace,
  ] =
    useState<
      SendTrace | null
    >(null);
  const [
    isLoadingTrace,
    setIsLoadingTrace,
  ] =
    useState(false);
  const [
    traceError,
    setTraceError,
  ] =
    useState<
      string | null
    >(null);
  const [
    showArchivedEmail,
    setShowArchivedEmail,
  ] =
    useState(false);
  const [
    attachClientReport,
    setAttachClientReport,
  ] =
    useState(true);
  const [previews, setPreviews] = useState<Partial<Record<PdfKind, PdfPreview>>>({});
  const [previewing, setPreviewing] = useState<PdfKind | null>(null);
  useEffect(() => {
    function handleEditState(
      event: Event
    ) {
      const customEvent =
        event as CustomEvent<EditStateEventDetail>;
      if (
        customEvent.detail
          ?.prospectionId !==
        prospectionId
      ) {
        return;
      }
      setHasUnsavedChanges(
        Boolean(
          customEvent.detail
            .isDirty
        )
      );
      setEditorIsSaving(
        Boolean(
          customEvent.detail
            .isSaving
        )
      );
    }
    window.addEventListener(
      "audit-prospection-edit-state",
      handleEditState
    );
    return () => {
      window.removeEventListener(
        "audit-prospection-edit-state",
        handleEditState
      );
    };
  }, [prospectionId]);
  useEffect(() => {
    if (
      status !== "sent" &&
      status !== "follow_up"
    ) {
      return;
    }
    let cancelled =
      false;
    async function loadTrace() {
      setIsLoadingTrace(
        true
      );
      setTraceError(
        null
      );
      try {
        const response =
          await fetch(
            `/api/audit-prospections/${prospectionId}/trace`,
            {
              cache:
                "no-store",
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
              "Impossible de charger la trace d’envoi."
          );
        }
        if (
          !cancelled
        ) {
          setTrace(
            result.trace as SendTrace
          );
        }
      } catch (
        loadError
      ) {
        if (
          !cancelled
        ) {
          setTraceError(
            loadError instanceof Error
              ? loadError.message
              : "Impossible de charger la trace d’envoi."
          );
        }
      } finally {
        if (
          !cancelled
        ) {
          setIsLoadingTrace(
            false
          );
        }
      }
    }
    void loadTrace();
    return () => {
      cancelled =
        true;
    };
  }, [
    prospectionId,
    status,
  ]);
  // Réévaluer le droit de renvoi et de test quand la relance arrive à échéance.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!followUpAt) return;
    const remaining = Date.parse(followUpAt) - now;
    if (remaining <= 0 || !Number.isFinite(remaining)) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(remaining, 60000));
    return () => window.clearTimeout(timer);
  }, [followUpAt, now]);
  const followUpIsDue = Boolean(followUpAt && Date.parse(followUpAt) <= now);
  async function resendEmail() {
    const normalizedResendRecipient =
      recipientEmail
        ?.trim()
        .toLowerCase() ??
      "";
    if (
      !normalizedResendRecipient ||
      followUpIsDue ||
      isSending
    ) {
      return;
    }
    const confirmed =
      window.confirm(
        "Confirmer le renvoi de cet audit au même destinataire ? La date de relance programmée ne sera pas modifiée."
      );
    if (!confirmed) {
      return;
    }
    setIsSending(true);
    setMessage(null);
    setError(null);
    try {
      const response =
        await fetch(
          `/api/audit-prospections/${prospectionId}/send`,
          {
            method: "POST",
            headers: {
              "Content-Type":
                "application/json",
            },
            body:
              JSON.stringify({
                confirmedRecipientEmail:
                  normalizedResendRecipient,
                sendMode:
                  "resend",
              }),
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
              "L’email a été renvoyé mais la traçabilité n’a pas pu être enregistrée. Ne renvoyez pas le message."
          );
        }
        throw new Error(
          result.message ??
            "Impossible de renvoyer l’audit."
        );
      }
      setMessage(
        "Audit renvoyé avec succès. La date de relance programmée reste inchangée."
      );
      router.refresh();
    } catch (
      resendError
    ) {
      setError(
        resendError instanceof Error
          ? resendError.message
          : "Une erreur est survenue pendant le renvoi."
      );
    } finally {
      setIsSending(false);
    }
  }
  if (
    status === "sent" ||
    status === "follow_up"
  ) {
    const archivedRecipient =
      trace
        ?.recipient_email ||
      recipientEmail;
    const archivedSentAt =
      trace
        ?.sent_at ||
      sentAt;
    const archivedAttachment =
      trace
        ?.sent_proposal_url;
    return (
      <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-5">
        <div className="flex flex-col gap-4 sm :flex-row sm :items-start sm :justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm font-bold text-emerald-800">
                Email envoyé
              </p>
              <span className="inline-flex rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white">
                Envoyée
              </span>
            </div>
            <p className="mt-2 text-xs leading-5 text-emerald-700">
              {archivedSentAt
                ? `Envoi enregistré le ${formatDateTime(
                    archivedSentAt
                  )}.`
                : "L’envoi a bien été enregistré."}
            </p>
          </div>
        </div>
        {isLoadingTrace ? (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-white px-4 py-4 text-sm text-slate-500">
            Chargement de la
            traçabilité…
          </div>
        ) : null}
        {traceError ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-700">
            {traceError}
          </div>
        ) : null}
        {trace ? (
          <>
            <div className="mt-4 grid gap-3 md :grid-cols-2">
              <TraceInfo
                label="Destinataire"
                value={
                  archivedRecipient ||
                  "Non renseigné"
                }
              />
              <TraceInfo
                label="Date d’envoi"
                value={
                  archivedSentAt
                    ? formatDateTime(
                        archivedSentAt
                      )
                    : "Non renseignée"
                }
              />
              <TraceInfo
                label="Objet envoyé"
                value={
                  trace.sent_subject ||
                  "Non archivé"
                }
              />
              <TraceInfo
                label="Identifiant SMTP"
                value={
                  trace.smtp_message_id ||
                  "Non disponible"
                }
                mono
              />
            </div>
            <div className="mt-3 rounded-xl border border-emerald-200 bg-white px-4 py-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                Pièces jointes envoyées
              </p>
              <div className="mt-3 space-y-2">
                {archivedAttachment ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2">
                    <p className="text-sm font-semibold text-emerald-800">
                      ✓ Projection commerciale PDF
                    </p>
                    <a
                      href={
                        archivedAttachment
                      }
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-bold text-blue-600 transition hover:text-blue-700"
                    >
                      Ouvrir
                    </a>
                  </div>
                ) : null}
                {trace.sent_client_report_attached ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2">
                    <p className="text-sm font-semibold text-emerald-800">
                      ✓ Compte rendu d’audit PDF
                    </p>
                    {trace.sent_client_report_url ? (
                      <a
                        href={trace.sent_client_report_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-bold text-blue-600 transition hover:text-blue-700"
                      >
                        Ouvrir
                      </a>
                    ) : (
                      <span className="text-xs text-amber-700">
                        {trace.sent_client_report_unavailable
                          ? "Document momentanément indisponible"
                          : "Original non archivé (ancien envoi)"}
                      </span>
                    )}
                  </div>
                ) : null}
                {!archivedAttachment &&
                !trace.sent_client_report_attached ? (
                  <p className="text-sm text-slate-500">
                    Aucune pièce jointe enregistrée pour cet envoi.
                  </p>
                ) : null}
              </div>
            </div>
            <div className="mt-4 rounded-xl border border-emerald-200 bg-white">
              <button
                type="button"
                onClick={() =>
                  setShowArchivedEmail(
                    (
                      current
                    ) =>
                      !current
                  )
                }
                className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left"
              >
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-600">
                    Copie archivée
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-800">
                    Consulter le
                    message réellement
                    envoyé
                  </p>
                </div>
                <span className="text-sm font-bold text-emerald-700">
                  {showArchivedEmail
                    ? "Masquer"
                    : "Afficher"}
                </span>
              </button>
              {showArchivedEmail ? (
                <div className="border-t border-emerald-100 px-5 py-5">
                  {trace.sent_subject ? (
                    <div className="mb-5 border-b border-slate-100 pb-4">
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                        Objet
                      </p>
                      <p className="mt-1 text-sm font-bold text-slate-900">
                        {
                          trace.sent_subject
                        }
                      </p>
                    </div>
                  ) : null}
                  {trace.sent_email_content ? (
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                        Message
                      </p>
                      <div className="mt-3 whitespace-pre-wrap text-sm leading-7 text-slate-700">
                        {
                          trace.sent_email_content
                        }
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500">
                      Aucun contenu
                      archivé.
                    </p>
                  )}
                  <div className="mt-7 border-t border-slate-100 pt-5">
                    <p className="text-xs font-semibold text-slate-500">
                      La signature
                      LBMedia a été
                      ajoutée
                      automatiquement
                      à cette version
                      lors de l’envoi.
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-100/50 px-4 py-3">
              <p className="text-xs font-semibold leading-5 text-emerald-800">
                L’envoi initial reste
                verrouillé afin
                d’éviter toute
                réexpédition
                accidentelle.
              </p>
              {followUpIsDue ? (
                <p className="mt-3 text-xs font-semibold leading-5 text-amber-700">
                  La relance programmée
                  est arrivée à échéance.
                  Utilise maintenant
                  l’action de relance
                  ci-dessous.
                </p>
              ) : (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <CommercialTestButton url={"/api/audit-prospections/"+prospectionId+"/send"}
                    disabled={isSending || !recipientEmail?.trim() || hasUnsavedChanges || editorIsSaving}
                    payload={{sendMode:"resend",confirmedRecipientEmail:recipientEmail?.trim().toLowerCase()}} />
                  <button
                    type="button"
                    onClick={
                      resendEmail
                    }
                    disabled={
                      isSending ||
                      !recipientEmail?.trim()
                    }
                    className="mt-3 inline-flex items-center justify-center rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSending
                      ? "Renvoi en cours..."
                      : "Renvoyer l’audit"}
                  </button>
                </div>
              )}
            </div>
            {message ? (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm font-semibold text-emerald-700">
                {message}
              </div>
            ) : null}
            {error ? (
              <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                {error}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    );
  }
  const normalizedRecipient =
    recipientEmail
      ?.trim()
      .toLowerCase() ??
    "";
  /**
   * Compatibilité :
   * tant que proposalType n’est
   * pas encore transmis par la page,
   * on conserve le comportement
   * historique si un PDF existe.
   */
  const effectiveProposalType =
    proposalType ??
    (
      attachmentUrl
        ? "redesign"
        : "optimization"
    );
  const requiresPdf =
    effectiveProposalType !==
    "optimization";
  const hasAttachment =
    Boolean(
      attachmentUrl?.trim()
    );
  const attachmentRequirementMet =
    requiresPdf
      ? hasAttachment
      : true;
  const sources = {
    audit: auditPdfSource,
    proposal: hasAttachment ? JSON.stringify([proposalPdfSource, attachmentUrl]) : null,
  };
  const currentPreview = (kind: PdfKind) =>
    previews[kind]?.source === sources[kind] ? previews[kind]?.token : undefined;
  const auditPreview = currentPreview("audit");
  const proposalPreview = currentPreview("proposal");
  const canSend =
    status === "ready" &&
    Boolean(
      normalizedRecipient
    ) &&
    attachmentRequirementMet &&
    (!attachClientReport || Boolean(auditPreview)) &&
    (!requiresPdf || Boolean(proposalPreview)) &&
    !previewing &&
    !hasUnsavedChanges &&
    !editorIsSaving &&
    !isSending;

  async function previewPdf(kind: PdfKind) {
    if (previewing || isSending) return;
    const pdfTab = window.open("about:blank", "_blank");
    if (!pdfTab) {
      setError("Autorisez les nouveaux onglets pour consulter le PDF.");
      return;
    }
    pdfTab.opener = null;
    setPreviewing(kind);
    setError(null);
    try {
      const response = await fetch(`/api/audit-prospections/${prospectionId}/preview-pdf?kind=${kind}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(55_000),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.message ?? "Impossible de consulter le PDF.");
      }
      const token = response.headers.get("X-Pdf-Preview");
      if (!token || response.headers.get("Content-Type") !== "application/pdf") {
        throw new Error("La prévisualisation du PDF est indisponible.");
      }
      const pdf = await response.blob();
      if (pdfTab.closed) return;
      const url = URL.createObjectURL(pdf);
      pdfTab.location.replace(url);
      const cleanup = window.setInterval(() => {
        if (!pdfTab.closed) return;
        URL.revokeObjectURL(url);
        window.clearInterval(cleanup);
      }, 2_000);
      setPreviews((previous) => ({ ...previous, [kind]: { source: sources[kind], token } }));
    } catch (previewError) {
      pdfTab.close();
      setPreviews((previous) => previous[kind]
        ? { ...previous, [kind]: { ...previous[kind], token: "" } }
        : previous);
      setError(previewError instanceof Error ? previewError.message : "Impossible de consulter le PDF.");
    } finally {
      setPreviewing(null);
    }
  }

  async function sendEmail() {
    if (!canSend) {
      return;
    }
    setIsSending(true);
    setMessage(null);
    setError(null);
    try {
      const response =
        await fetch(
          `/api/audit-prospections/${prospectionId}/send`,
          {
            method:
              "POST",
            headers: {
              "Content-Type":
                "application/json",
            },
            body:
              JSON.stringify({
                confirmedRecipientEmail:
                  normalizedRecipient,
                attachClientReport,
                auditPreview,
                proposalPreview,
              }),
          }
        );
      const result =
        await response.json();
      if (
        !response.ok ||
        !result.success
      ) {
        const kind: unknown = result.previewKind;
        if (result.sent !== true && (kind === "audit" || kind === "proposal")) {
          setPreviews((previous) => previous[kind]
            ? { ...previous, [kind]: { ...previous[kind], token: "" } }
            : previous);
          router.refresh();
        }
        if (
          result.sent ===
          true
        ) {
          throw new Error(
            result.message ??
              "L’email a été envoyé mais la traçabilité n’a pas pu être enregistrée. Ne renvoyez pas le message."
          );
        }
        throw new Error(
          result.message ??
            "Impossible d’envoyer l’email."
        );
      }
      setMessage(
        "Email envoyé avec succès."
      );
      router.refresh();
    } catch (
      sendError
    ) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : "Une erreur est survenue pendant l’envoi."
      );
    } finally {
      setIsSending(false);
    }
  }
  return (
    <div className="mt-5 rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-white px-5 py-5">
      <div className="flex flex-col gap-5 lg :flex-row lg :items-center lg :justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-600">
            Envoi réel
          </p>
          <h4 className="mt-1 text-base font-bold text-slate-900">
            Envoyer la
            proposition
          </h4>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Le destinataire
            ci-dessous est celui
            qui est actuellement
            enregistré dans
            LBMedia Office et que
            le serveur utilisera.
          </p>
          {recipientEmail ? (
            <div className="mt-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                Destinataire
                réellement
                enregistré
              </p>
              <p className="mt-1 break-all text-sm font-bold text-slate-900">
                {
                  recipientEmail
                }
              </p>
            </div>
          ) : null}
          {requiresPdf ? (
            <div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50 px-4 py-3">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-indigo-500">
                Pièce jointe requise
              </p>
              <p className="mt-1 text-sm leading-6 text-indigo-800">
                Cette proposition doit être accompagnée de la projection PDF correspondant à l’angle commercial choisi.
              </p>
            </div>
          ) : (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-600">
                Optimisation du site
              </p>
              <p className="mt-1 text-sm leading-6 text-emerald-800">
                La prospection porte uniquement sur l’optimisation du site existant. Aucune projection PDF n’est nécessaire.
              </p>
            </div>
          )}
          <label className="mt-3 flex cursor-pointer items-start gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3">
            <input
              type="checkbox"
              checked={
                attachClientReport
              }
              onChange={(event) =>
                setAttachClientReport(
                  event.target.checked
                )
              }
              disabled={isSending}
              className="mt-1 h-4 w-4 shrink-0 accent-blue-600"
            />
            <span>
              <span className="block text-sm font-bold text-blue-800">
                Joindre le compte rendu d’audit
              </span>
              <span className="mt-1 block text-xs leading-5 text-blue-700">
                Le compte rendu client de cet audit sera joint au message au format PDF.
              </span>
            </span>
          </label>
          <div className="mt-3 flex flex-wrap gap-3">
            {(["audit", "proposal"] as const).map((kind) => {
              if (kind === "proposal" && (!requiresPdf || !hasAttachment)) {
                return previews.proposal && requiresPdf ? (
                  <p key={kind} role="status" className="text-xs text-amber-800">
                    Aperçu de la proposition périmé. Régénérez le PDF puis consultez-le à nouveau.
                  </p>
                ) : null;
              }
              return (
                <div key={kind}>
                  <button
                    type="button"
                    disabled={Boolean(previewing) || isSending}
                    onClick={() => previewPdf(kind)}
                    className="rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                  >
                    {previewing === kind ? "Ouverture du PDF…" : kind === "audit"
                      ? "Consulter le PDF d’audit" : "Consulter le PDF de la proposition"}
                  </button>
                  {previews[kind] && !currentPreview(kind) ? (
                    <p role="status" className="mt-1 text-xs text-amber-800">Aperçu périmé. Consultez le PDF à nouveau.</p>
                  ) : currentPreview(kind) ? (
                    <p className="mt-1 text-xs text-emerald-700">Version actuelle consultée.</p>
                  ) : null}
                </div>
              );
            })}
          </div>
          {((attachClientReport && !auditPreview) || (requiresPdf && !proposalPreview)) ? (
            <p className="mt-2 text-xs text-slate-600">Consultez les PDF à joindre pour activer l’envoi.</p>
          ) : null}
          {hasUnsavedChanges ? (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
              <p className="text-sm font-bold text-amber-800">
                Envoi bloqué
              </p>
              <p className="mt-1 text-xs leading-5 text-amber-700">
                Des modifications
                du destinataire,
                de l’objet ou du
                message ne sont
                pas encore
                enregistrées.
              </p>
            </div>
          ) : null}
          {editorIsSaving ? (
            <p className="mt-3 text-xs font-semibold text-amber-700">
              Enregistrement en
              cours…
            </p>
          ) : null}
          {!recipientEmail ? (
            <p className="mt-3 text-xs font-semibold text-amber-700">
              Renseigne et
              enregistre d’abord
              l’adresse email du
              destinataire.
            </p>
          ) : null}
          {requiresPdf &&
          !hasAttachment ? (
            <p className="mt-3 text-xs font-semibold text-amber-700">
              Génère d’abord le
              PDF correspondant à
              cette proposition.
            </p>
          ) : null}
          {!requiresPdf &&
          hasAttachment ? (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
              <p className="text-sm font-bold text-amber-800">
                Ancien PDF détecté
              </p>
              <p className="mt-1 text-xs leading-5 text-amber-700">
                Un PDF est encore associé à cette prospection, mais il ne doit pas être envoyé avec une proposition d’optimisation seule. Le serveur sera sécurisé pour l’ignorer.
              </p>
            </div>
          ) : null}
          {status !==
            "ready" ? (
            <p className="mt-3 text-xs font-semibold text-amber-700">
              La prospection doit
              être au statut
              « Prête » avant
              l’envoi.
            </p>
          ) : null}
        </div>
        <CommercialTestButton url={"/api/audit-prospections/"+prospectionId+"/send"}
          disabled={!canSend} payload={{confirmedRecipientEmail:normalizedRecipient,
            attachClientReport,auditPreview,proposalPreview}} />
        <button
          type="button"
          onClick={
            sendEmail
          }
          disabled={
            !canSend
          }
          className="inline-flex shrink-0 items-center justify-center rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover :bg-emerald-700 disabled :cursor-not-allowed disabled :opacity-50"
        >
          {isSending
            ? "Envoi en cours..."
            : requiresPdf || attachClientReport
              ? "Envoyer l’email + PDF"
              : "Envoyer l’email"}
        </button>
      </div>
      {message ? (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm font-semibold text-emerald-700">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
          {error}
        </div>
      ) : null}
    </div>
  );
}
function TraceInfo({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="rounded-xl border border-emerald-200 bg-white px-4 py-4">
      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
        {label}
      </p>
      <p
        className={`mt-2 break-words text-sm font-semibold text-slate-800 ${
          mono
            ? "font-mono text-xs"
            : ""
        }`}
      >
        {value}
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
      dateStyle:
        "short",
      timeStyle:
        "short",
    }
  ).format(date);
}
