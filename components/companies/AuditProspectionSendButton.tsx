"use client";
import CommercialEmailPreview from "@/components/companies/CommercialEmailPreview";
import { useRef } from "react";
import { CommercialTestButton } from "@/components/companies/CommercialTest";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
type AuditProspectionSendButtonProps = {
  revision: string;
  subject: string;
  content: string;
  previous: string | null;
  companyId: string;
  auditId: string;
  companyName: string;
  previousRecipient: string | null;
  initialRecipient: string | null;
  reportDefault: boolean;
  proposalDefault: boolean;
  hasFollowUp: boolean;
  unresolved: boolean;
  hasEvidence: boolean;
  answered: boolean;
  prospectionId: string;
  auditPdfSource: string | null;
  proposalPdfSource: string;
  status: "draft" | "ready" | "sent" | "follow_up" | "replied" | "stopped";

  recipientEmail: string | null;
  attachmentUrl: string | null;
  sentAt: string | null;
  followUpAt: string | null;
};
type EditStateEventDetail = {
  prospectionId: string;
  isDirty: boolean;
  isSaving: boolean;
};
type PdfKind = "audit" | "proposal";
type PdfPreview = { source: string | null; token: string };
type SendTrace = {
  recipient_email: string | null;
  sent_at: string | null;
  sent_subject: string | null;
  sent_email_content: string | null;
  sent_html_content: string | null;
  sent_proposal_url: string | null;
  sent_client_report_attached: boolean | null;
  sent_client_report_url?: string | null;
  sent_client_report_unavailable?: boolean;
  smtp_message_id: string | null;
};
export default function AuditProspectionSendButton({
  prospectionId,
  auditPdfSource,
  proposalPdfSource,
  status,
  revision,
  subject,
  content,
  previous,
  companyId,
  auditId,
  companyName,
  previousRecipient,
  initialRecipient,
  reportDefault,
  proposalDefault,
  hasFollowUp,
  unresolved,
  hasEvidence,
  answered,
  recipientEmail,
  attachmentUrl,
  sentAt,
  followUpAt,
}: AuditProspectionSendButtonProps) {
  const router = useRouter();
  const [isSending, setIsSending] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [editorIsSaving, setEditorIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previews, setPreviews] = useState<
    Partial<Record<PdfKind, PdfPreview>>
  >({});
  const [previewing, setPreviewing] = useState<PdfKind | null>(null);
  useEffect(() => {
    function handleEditState(event: Event) {
      const customEvent = event as CustomEvent<EditStateEventDetail>;
      if (customEvent.detail?.prospectionId !== prospectionId) {
        return;
      }
      setHasUnsavedChanges(Boolean(customEvent.detail.isDirty));
      setEditorIsSaving(Boolean(customEvent.detail.isSaving));
    }
    window.addEventListener("audit-prospection-edit-state", handleEditState);
    return () => {
      window.removeEventListener(
        "audit-prospection-edit-state",
        handleEditState,
      );
    };
  }, [prospectionId]);
  // Réévaluer le droit de renvoi et de test quand la relance arrive à échéance.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!followUpAt) return;
    const remaining = Date.parse(followUpAt) - now;
    if (remaining <= 0 || !Number.isFinite(remaining)) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.min(remaining, 60000),
    );
    return () => window.clearTimeout(timer);
  }, [followUpAt, now]);
  const followUpIsDue = Boolean(followUpAt && Date.parse(followUpAt) <= now);
  const [choices, setChoices] = useState({
    audit: reportDefault,
    proposal: proposalDefault,
  });
  const [review, setReview] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const submitting = useRef(false);
  const storageKey =
    "office:audit-pieces:" +
    prospectionId +
    ":" +
    (previous ?? sentAt ?? "draft");
  useEffect(() => {
    try {
      const data = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      if (
        typeof data?.audit === "boolean" &&
        typeof data?.proposal === "boolean"
      )
        queueMicrotask(() => setChoices(data));
    } catch {
      /* Navigation privée */
    }
  }, [storageKey]);
  function choose(kind: PdfKind, value: boolean) {
    const next = { ...choices, [kind]: value };
    setChoices(next);
    setReview(null);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* choix en mémoire */
    }
  }
  const normalizedRecipient = recipientEmail?.trim().toLowerCase() ?? "";
  const resend = Boolean(sentAt);
  const blocked = unresolved
    ? "Envoi en cours ou résultat à vérifier dans Exchange. Ne renvoyez pas le message."
    : status === "stopped" || status === "replied" || answered
      ? "Suivi clos. Aucun envoi autorisé."
      : (resend && !["sent", "follow_up"].includes(status)) ||
          (!resend && (hasEvidence || ["sent", "follow_up"].includes(status)))
        ? "Statut incohérent avec l’historique. Faites vérifier le dossier avant tout envoi."
        : hasFollowUp || followUpIsDue
          ? "Relance envoyée ou arrivée à échéance. Renvoi initial indisponible."
          : null;
  const sources = {
    audit: auditPdfSource,
    proposal: attachmentUrl
      ? JSON.stringify([proposalPdfSource, attachmentUrl])
      : null,
  };
  const currentPreview = (kind: PdfKind) =>
    sources[kind] && previews[kind]?.source === sources[kind]
      ? previews[kind]?.token
      : undefined;
  const payload = {
    sendMode: resend ? "resend" : "initial",
    revision,
    subject,
    content,
    previous,
    companyId,
    auditId,
    companyName,
    confirmedRecipientEmail: normalizedRecipient,
    attachClientReport: choices.audit,
    attachProposal: choices.proposal,
    auditPreview: choices.audit ? currentPreview("audit") : undefined,
    proposalPreview: choices.proposal ? currentPreview("proposal") : undefined,
  };
  const identity = JSON.stringify(payload);
  const ready =
    !!(resend || status === "ready") &&
    !!normalizedRecipient &&
    !!subject &&
    !!content &&
    !blocked &&
    (!choices.audit || !!payload.auditPreview) &&
    (!choices.proposal || !!payload.proposalPreview) &&
    !previewing &&
    !hasUnsavedChanges &&
    !editorIsSaving &&
    !isSending &&
    !done;
  const kinds = ["audit", "proposal"] as const;
  const labels = {
    audit: "Compte rendu d’audit",
    proposal: "Proposition commerciale",
  };
  const documents = kinds.filter((k) => choices[k]).map((k) => labels[k]);
  const action =
    (resend ? "Renvoyer" : "Envoyer") +
    " l’e-mail" +
    (documents.length === 2
      ? " avec les deux PDF"
      : documents.length
        ? " avec " + (choices.audit ? "le compte rendu" : "la proposition")
        : " seul");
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
      const response = await fetch(
        `/api/audit-prospections/${prospectionId}/preview-pdf?kind=${kind}`,
        {
          cache: "no-store",
          signal: AbortSignal.timeout(55_000),
        },
      );
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(result?.message ?? "Impossible de consulter le PDF.");
      }
      const token = response.headers.get("X-Pdf-Preview");
      if (
        !token ||
        response.headers.get("Content-Type") !== "application/pdf"
      ) {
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
      setPreviews((previous) => ({
        ...previous,
        [kind]: { source: sources[kind], token },
      }));
    } catch (previewError) {
      pdfTab.close();
      setPreviews((previous) =>
        previous[kind]
          ? { ...previous, [kind]: { ...previous[kind], token: "" } }
          : previous,
      );
      setError(
        previewError instanceof Error
          ? previewError.message
          : "Impossible de consulter le PDF.",
      );
    } finally {
      setPreviewing(null);
    }
  }

  async function submit() {
    if (!ready || submitting.current || review !== identity) return;
    submitting.current = true;
    setIsSending(true);
    setError(null);
    try {
      const response = await fetch(
        "/api/audit-prospections/" + prospectionId + "/send",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...payload, attempt: crypto.randomUUID() }),
        },
      );
      const result = await response.json();
      if (!response.ok || !result.success) {
        if (result.previewKind) setPreviews({});
        setError(
          result.message ?? "Vérifiez le journal avant tout nouvel envoi.",
        );
        if (response.status >= 500) setDone(true);
      } else {
        setDone(true);
        setMessage(result.message);
      }
      router.refresh();
    } catch {
      setDone(true);
      setError(
        "Réponse perdue. Vérifiez Exchange et l’historique avant toute nouvelle tentative.",
      );
    } finally {
      submitting.current = false;
      setReview(null);
      setIsSending(false);
    }
  }
  return (
    <div className="mt-5 space-y-4">
      {resend && (
        <InitialTrace
          prospectionId={prospectionId}
          sentAt={sentAt}
          initialRecipient={initialRecipient}
        />
      )}
      {blocked ? (
        <p
          role="alert"
          className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900"
        >
          {blocked}
        </p>
      ) : (
        <section
          aria-label="Envoi commercial"
          className="space-y-4 rounded-xl border border-indigo-200 bg-white p-3 sm:p-6"
        >
          <h4 className="font-bold text-slate-900">
            {resend ? "Renvoyer l’audit" : "Envoi commercial"}
          </h4>
          <p className="break-all text-sm text-slate-600">
            {companyName} · {normalizedRecipient || "Destinataire à renseigner"}
          </p>
          <fieldset disabled={isSending || done} className="min-w-0 space-y-2">
            <legend className="mb-2 text-sm font-semibold">
              Pièces jointes facultatives
            </legend>
            {kinds.map((kind) => (
              <div
                key={kind}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm"
              >
                <label className="flex cursor-pointer items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    className="size-4 accent-indigo-600"
                    checked={choices[kind]}
                    onChange={(e) => choose(kind, e.target.checked)}
                  />
                  {labels[kind]}
                </label>
                {choices[kind] &&
                  (kind === "proposal" && !attachmentUrl ? (
                    <span className="text-amber-800">
                      Générez la proposition ou décochez cette case.
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="rounded-lg border border-indigo-200 bg-white px-3 py-2 font-semibold text-indigo-700"
                      disabled={!!previewing}
                      onClick={() => {
                        setReview(null);
                        void previewPdf(kind);
                      }}
                    >
                      {previewing === kind
                        ? "Ouverture…"
                        : currentPreview(kind)
                          ? "✓ Consulté · Revoir"
                          : "Consulter le PDF"}
                    </button>
                  ))}
              </div>
            ))}
          </fieldset>
          {documents.length > 0 && (
            <p className="text-xs text-slate-600">
              Consultez ici chaque document sélectionné pour valider sa version.
            </p>
          )}
          {!documents.length &&
            /pi[eè]ce[s]? jointe|ci[- ]?joint|en annexe|pdf|en fichier joint/i.test(
              subject + " " + content,
            ) && (
              <p className="text-sm text-amber-800">
                Le message semble mentionner une pièce jointe. Aucun document
                sélectionné.
              </p>
            )}
          {(hasUnsavedChanges ||
            editorIsSaving ||
            !content ||
            !normalizedRecipient ||
            (!resend && status !== "ready")) && (
            <p className="text-sm text-amber-800">
              Enregistrez le destinataire, l’objet et le message avant de
              continuer.
            </p>
          )}
          <CommercialTestButton
            url={"/api/audit-prospections/" + prospectionId + "/send"}
            disabled={!ready || review === identity}
            payload={payload}
          />
          {review === identity && ready ? (
            <div className="space-y-3 rounded-xl bg-indigo-50 p-2 text-sm sm:p-4">
              <h5 className="font-bold">
                {resend ? "Confirmer le renvoi" : "Confirmer l’envoi"} ·{" "}
                {companyName}
              </h5>
              {resend && (
                <p className="break-all">
                  Envoi précédent ·{" "}
                  {previousRecipient || "Adresse non archivée"}
                </p>
              )}
              <p className="break-all font-bold text-indigo-900">
                À · {normalizedRecipient}
              </p>
              <p className="break-words">Objet · {subject}</p>
              <p>{documents.join(" et ") || "Aucune pièce jointe"}</p>
              <CommercialEmailPreview body={content} />
              {resend && (
                <p>
                  Le message précédent et l’échéance de relance seront
                  conservés.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setReview(null)}
                  className="rounded-lg bg-white px-4 py-3"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  className="rounded-lg bg-emerald-700 px-4 py-3 font-semibold text-white"
                  onClick={submit}
                >
                  {resend ? "Confirmer le renvoi" : "Confirmer l’envoi"}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setReview(identity);
                setError(null);
              }}
              disabled={!ready}
              className="rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white disabled:opacity-50"
            >
              {isSending ? "Transmission…" : action}
            </button>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          {message && (
            <p role="status" className="text-sm text-emerald-800">
              {message}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
function InitialTrace({
  prospectionId,
  sentAt,
  initialRecipient,
}: {
  prospectionId: string;
  sentAt: string | null;
  initialRecipient: string | null;
}) {
  const [trace, setTrace] = useState<SendTrace | null>(null);
  const [isLoadingTrace, setIsLoadingTrace] = useState(false);
  const [traceError, setTraceError] = useState<string | null>(null);
  const [showArchivedEmail, setShowArchivedEmail] = useState(false);
  useEffect(() => {
    let cancelled = false;
    async function loadTrace() {
      setIsLoadingTrace(true);
      setTraceError(null);
      try {
        const response = await fetch(
          `/api/audit-prospections/${prospectionId}/trace`,
          {
            cache: "no-store",
          },
        );
        const result = await response.json();
        if (!response.ok || !result.success) {
          throw new Error(
            result.message ?? "Impossible de charger la trace d’envoi.",
          );
        }
        if (!cancelled) {
          setTrace(result.trace as SendTrace);
        }
      } catch (loadError) {
        if (!cancelled) {
          setTraceError(
            loadError instanceof Error
              ? loadError.message
              : "Impossible de charger la trace d’envoi.",
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoadingTrace(false);
        }
      }
    }
    void loadTrace();
    return () => {
      cancelled = true;
    };
  }, [prospectionId]);
  const archivedRecipient = initialRecipient;
  const archivedSentAt = trace?.sent_at || sentAt;
  const archivedAttachment = trace?.sent_proposal_url;
  return (
    <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm font-bold text-emerald-800">
              Envoi initial · Accepté par Exchange
            </p>
            <span className="inline-flex rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white">
              Livraison non confirmée
            </span>
          </div>
          <p className="mt-2 text-xs leading-5 text-emerald-700">
            {archivedSentAt
              ? `Envoi enregistré le ${formatDateTime(archivedSentAt)}.`
              : "L’envoi a bien été enregistré."}
          </p>
        </div>
      </div>
      {isLoadingTrace ? (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-white px-4 py-4 text-sm text-slate-500">
          Chargement de la traçabilité…
        </div>
      ) : null}
      {traceError ? (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-700">
          {traceError}
        </div>
      ) : null}
      {trace ? (
        <>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <TraceInfo
              label="Destinataire"
              value={archivedRecipient || "Non renseigné"}
            />
            <TraceInfo
              label="Date d’envoi"
              value={
                archivedSentAt
                  ? formatDateTime(archivedSentAt)
                  : "Non renseignée"
              }
            />
            <TraceInfo
              label="Objet envoyé"
              value={trace.sent_subject || "Non archivé"}
            />
            <TraceInfo
              label="Identifiant SMTP"
              value={trace.smtp_message_id || "Non disponible"}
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
                    href={archivedAttachment}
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
              {!archivedAttachment && !trace.sent_client_report_attached ? (
                <p className="text-sm text-slate-500">
                  Aucune pièce jointe enregistrée pour cet envoi.
                </p>
              ) : null}
            </div>
          </div>
          <div className="mt-4 rounded-xl border border-emerald-200 bg-white">
            <button
              type="button"
              onClick={() => setShowArchivedEmail((current) => !current)}
              className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left"
            >
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-600">
                  Copie archivée
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-800">
                  Consulter le message réellement envoyé
                </p>
              </div>
              <span className="text-sm font-bold text-emerald-700">
                {showArchivedEmail ? "Masquer" : "Afficher"}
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
                      {trace.sent_subject}
                    </p>
                  </div>
                ) : null}
                {trace.sent_email_content ? (
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                      Message
                    </p>
                    <div className="mt-3 whitespace-pre-wrap text-sm leading-7 text-slate-700">
                      {trace.sent_email_content}
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">
                    Aucun contenu archivé.
                  </p>
                )}
                <div className="mt-7 border-t border-slate-100 pt-5">
                  <p className="text-xs font-semibold text-slate-500">
                    La signature LBMedia a été ajoutée automatiquement à cette
                    version lors de l’envoi.
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        </>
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
          mono ? "font-mono text-xs" : ""
        }`}
      >
        {value}
      </p>
    </div>
  );
}
function formatDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}
