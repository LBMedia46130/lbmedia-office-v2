import {supabaseAdmin} from "@/lib/supabase-admin";
import CompanyAuditPanel from "@/components/companies/CompanyAuditPanel";
import { TestHistory } from "@/components/companies/CommercialTest";
import SalesHistory from "@/components/companies/SalesHistory";
import Link from "next/link";
import { notFound } from "next/navigation";
import PageBanner from "@/components/dashboard/PageBanner";
import CompanyContacts from "@/components/companies/CompanyContacts";
import CompanyOpportunities from "@/components/companies/CompanyOpportunities";
import CompanyLegalSearch from "@/components/companies/CompanyLegalSearch";
import CompanyWebEnrichment from "@/components/companies/CompanyWebEnrichment";
import DeleteCompanyButton from "@/components/companies/DeleteCompanyButton";
import DeleteAuditProspectionButton from "@/components/companies/DeleteAuditProspectionButton";
import AuditProspectionGenerator from "@/components/companies/AuditProspectionGenerator";
import AuditProspectionEditor from "@/components/companies/AuditProspectionEditor";
import AuditProspectionAssets from "@/components/companies/AuditProspectionAssets";
import AuditProspectionSendButton from "@/components/companies/AuditProspectionSendButton";
import { auditReportSource, proposalPdfSource } from "@/lib/audit-prospection-pdfs";
import AuditProspectionFollowUp from "@/components/companies/AuditProspectionFollowUp";
import PipelineBadge from "@/components/ui/PipelineBadge";
import {
  getCompanyById,
} from "@/lib/companies";
import {
  getCompanyContacts,
} from "@/lib/company-contacts";
import {
  getCompanyOpportunities,
} from "@/lib/opportunities";
import {
  getCompanyWebsiteAudits,
  getWebsiteAuditById,
  getWebsiteAuditCommercialDiagnosis,
} from "@/lib/website-audits";
import {
  getAuditProspectionByAuditId,
} from "@/lib/audit-prospections";
import {
  getAuditProspectionMessages,
  getNextFollowUpSequenceNumber,
} from "@/lib/audit-prospection-messages";
import {
  prepareAuditProspection,
} from "./auditProspectionActions";
export const dynamic =
  "force-dynamic";
type CompanyPageProps = {
  searchParams: Promise<{auditId?: string; view?: string}>;
  params: Promise<{
    id: string;
  }>;
};
export default async function CompanyPage({
  params, searchParams,
}: CompanyPageProps) {
  const { id } =
    await params;
  const company =
    await getCompanyById(id);
  if (!company) {
    notFound();
  }
  const [
    contacts,
    opportunities,
    websiteAudits,
  ] = await Promise.all([
    getCompanyContacts(id),
    getCompanyOpportunities(
      id
    ),
    getCompanyWebsiteAudits(
      id
    ),
  ]);
  const {auditId, view} = await searchParams;
  const selectedAudit = auditId ? websiteAudits.find(item => item.id === auditId) : websiteAudits[0];
  if (auditId && !selectedAudit) notFound();
  const [
    selectedProspection,
    selectedFullAudit,
  ] = selectedAudit
    ? await Promise.all([
        getAuditProspectionByAuditId(
          selectedAudit.id
        ),
        getWebsiteAuditById(
          selectedAudit.id
        ),
      ])
    : [
        null,
        null,
      ];
  if (selectedAudit && (!selectedFullAudit || selectedFullAudit.company_id !== id ||
      (selectedProspection && (selectedProspection.company_id !== id || selectedProspection.website_audit_id !== selectedAudit.id)))) notFound();
  const preview = "/api/audit-prospections/" + selectedProspection?.id + "/preview-pdf?kind=";
  const [
    prospectionMessages,
    nextFollowUpNumber,
  ] = selectedProspection
    ? await Promise.all([
        getAuditProspectionMessages(
          selectedProspection.id
        ),
        getNextFollowUpSequenceNumber(
          selectedProspection.id
        ),
      ])
    : [
        [],
        1,
      ];

  const initials = prospectionMessages.filter(m => m.message_type === "initial");
  const previous = initials.at(-1);
  const [attempts, internal] = selectedProspection ? await Promise.all([
    supabaseAdmin.from("audit_mail_attempts").select("status,smtp_started_at")
      .eq("prospection_id", selectedProspection.id).in("status", ["pending","uncertain","accepted"]).limit(1),
    supabaseAdmin.from("commercial_email_tests").select("status,smtp_started_at")
      .eq("prospection_id", selectedProspection.id).in("status", ["pending","uncertain"]).limit(1),
  ]) : [];
  const active = attempts?.data?.[0] ?? internal?.data?.[0];
  const mailBlock = attempts?.error || internal?.error
    ? "Vérification du journal impossible."
    : active?.status === "accepted" ? "Acceptation Exchange enregistrée. Archivage à vérifier."
    : active?.status === "uncertain" ? "Résultat SMTP à vérifier dans Exchange."
    : active ? (active.smtp_started_at ? "Opération SMTP en cours ou interrompue." : "Opération réservée.")
    : null;

  const latestSentFollowUp =
    [...prospectionMessages]
      .reverse()
      .find(
        (message) =>
          message.message_type ===
          "follow_up"
      ) ?? null;

  const commercialDiagnosis =
    selectedFullAudit
      ? getWebsiteAuditCommercialDiagnosis(
          selectedFullAudit
        )
      : null;
  const recommendedProposalType =
    commercialDiagnosis
      ?.recommendation
      .type ??
    "optimization";
  const fullAddress = [
    company.address,
    company.address_line_2,
    [
      company.postal_code,
      company.city,
    ]
      .filter(Boolean)
      .join(" "),
    company.state,
    company.country,
  ]
    .filter(Boolean)
    .join("\n");
  const hasAdministrativeInfo =
    Boolean(
      company.customer_number ||
        company.siren ||
        company.siret ||
        company.vat_number ||
        company.legal_form ||
        company.ape_code ||
        company.ape_label ||
        company.creation_date
    );
  const hasNotes =
    Boolean(
      company.notes?.trim()
    );
  return (
    <main className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-6xl px-6 py-10">
        <PageBanner
          eyebrow="CRM"
          title={company.name}
          description="Coordonnées, contacts et suivi commercial de l’entreprise."
        />
        <SalesHistory company={id} contacts={contacts} emails={[company.email,...opportunities.map(o=>o.dot_payload?.email)]}/>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <Link
            href="/companies"
            className="text-sm font-semibold text-slate-500 transition hover:text-slate-950"
          >
            ← Retour aux entreprises
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <PipelineBadge
              stage={
                company.pipeline_stage
              }
            />
            <span
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                company.is_active
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-slate-100 text-slate-500"
              }`}
            >
              {company.is_active
                ? "Active"
                : "Inactive"}
            </span>
            <Link
              href={`/companies/${company.id}/edit`}
              className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 transition hover:border-blue-300 hover:bg-blue-100"
            >
              Modifier
            </Link>
            <DeleteCompanyButton
              companyId={
                company.id
              }
              companyName={
                company.name
              }
            />
          </div>
        </div>
        <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-4 sm:p-8 text-slate-900 shadow-sm">
          <div className="border-b border-slate-200 pb-6">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-600">
              Fiche entreprise
            </p>
            <h2 className="mt-2 text-3xl font-bold">
              {company.name}
            </h2>
            {company.legal_name ? (
              <p className="mt-2 text-slate-500">
                {
                  company.legal_name
                }
              </p>
            ) : null}
          </div>
          <div className="mt-8 grid gap-6 md:grid-cols-2">
            <InfoBlock
              label="Adresse"
              value={
                fullAddress ||
                "Non renseignée"
              }
              multiline
            />
            <InfoBlock
              label="Téléphone"
              value={
                company.phone ||
                "Non renseigné"
              }
              href={
                company.phone
                  ? `tel:${company.phone}`
                  : undefined
              }
            />
            <InfoBlock
              label="E-mail"
              value={
                company.email ||
                "Non renseigné"
              }
              href={
                company.email
                  ? `mailto:${company.email}`
                  : undefined
              }
            />
            <InfoBlock
              label="Site internet"
              value={
                company.website ||
                "Non renseigné"
              }
              href={
                company.website ||
                undefined
              }
              external
            />
          </div>
          <div className="mt-8 border-t border-slate-200 pt-8">
            <CompanyLegalSearch
              companyId={
                company.id
              }
              initialName={
                company.name
              }
              initialSiren={
                company.siren
              }
              initialSiret={
                company.siret
              }
              initialPostalCode={
                company.postal_code
              }
            />
            <div className="mt-6">
              <CompanyWebEnrichment
                companyId={
                  company.id
                }
                initialLogoUrl={
                  company.logo_url
                }
                initialLinkedinUrl={
                  company.linkedin_url
                }
                initialFacebookUrl={
                  company.facebook_url
                }
                initialBusinessDescription={
                  company.business_description
                }
              />
            </div>
          </div>
          <CompanyAuditPanel key={company.id} companyId={company.id} website={company.website}
            audits={websiteAudits} selected={selectedAudit?.id} initialOpen={!!auditId} commercial={view === "prospection"}
            proposal={selectedProspection?.attachment_url ? preview + (selectedProspection.sent_at ? "stored-proposal" : "proposal") : undefined}
            sentProposal={selectedProspection?.sent_attachment_url ? preview+"sent-proposal" : undefined}
            results={selectedAudit && selectedFullAudit && <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-slate-900 p-5 text-white">
                <div className="min-w-0 basis-full sm:flex-1">
                  <p className="break-all font-semibold">{selectedAudit.website_url}</p>
                  <p className="mt-1 text-xs text-slate-300">{selectedAudit.pages_analyzed} page{selectedAudit.pages_analyzed > 1 ? "s" : ""} · Grille {selectedAudit.scoring_version} · {selectedFullAudit.technical_platform_label || "Technologie non identifiée"}</p>
                </div>
                <span className="text-3xl font-bold">{selectedAudit.global_score}<small className="text-sm text-blue-200"> /100</small></span>
              </div>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
                <MiniScore
                      label="Positionnement"
                      score={
                        selectedAudit.positioning_score
                      }
                    />
                    <MiniScore
                      label="Conversion"
                      score={
                        selectedAudit.conversion_score
                      }
                    />
                    <MiniScore
                      label="SEO"
                      score={
                        selectedAudit.seo_score
                      }
                    />
                    <MiniScore
                      label="SEO local"
                      score={
                        selectedAudit.local_seo_score
                      }
                    />
                    <MiniScore
                      label="GEO / IA"
                      score={
                        selectedAudit.geo_score
                      }
                    />
              </div>
              <p className="whitespace-pre-line text-sm leading-6 text-slate-700">{selectedFullAudit.summary}</p>
              <p className="text-sm font-bold text-indigo-800">{commercialDiagnosis?.recommendation.label}</p>
            </div>}>
          {selectedAudit ? (
            <div className="mt-4">
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-2 sm:p-6">
                <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-indigo-600">
                        Prospection après audit
                      </p>
                      {selectedProspection ? (
                        <ProspectionStatusBadge
                          status={
                            selectedProspection.status
                          }
                        />
                      ) : null}
                    </div>
                    <h3 className="mt-2 text-xl font-bold text-slate-900">
                      Transformer l’audit
                      en prise de contact
                    </h3>
                    <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                      Préparer une approche
                      commerciale personnalisée
                      à partir des points relevés
                      dans l’audit sélectionné.
                      <strong className="mt-1 block break-all">{selectedAudit.website_url} · {formatDateTime(selectedAudit.created_at)}</strong>
                    </p>
                  </div>
                  {selectedProspection ? (
                    <div className="flex shrink-0 flex-col items-start gap-3 lg:items-end">
                      <div className="text-left lg:text-right">
                        <p className="text-sm font-semibold text-slate-800">
                          Prospection créée
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {formatDateTime(
                            selectedProspection.created_at
                          )}
                        </p>
                      </div>
                      <DeleteAuditProspectionButton
                        prospectionId={
                          selectedProspection.id
                        }
                      />
                    </div>
                  ) : (
                    <form
                      action={prepareAuditProspection.bind(
                        null,
                        company.id,
                        selectedAudit.id,
                        company.email
                      )}
                    >
                      <button
                        type="submit"
                        className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700"
                      >
                        Préparer la prospection
                      </button>
                    </form>
                  )}
                </div>
                {selectedProspection ? (
                  <>
                    <div className="mt-6 grid gap-4 border-t border-indigo-200 pt-5 sm:grid-cols-2">
                      <ProspectionInfo
                        label="Statut"
                        value={
                          getProspectionStatusLabel(
                            selectedProspection.status
                          )
                        }
                      />
                      <ProspectionInfo
                        label="Angle commercial interne"
                        value={
                          selectedProspection.sales_angle ||
                          "À définir"
                        }
                      />
                    </div>
                    {selectedProspection.email_content ? (
                      <AuditProspectionEditor revision={selectedProspection.updated_at}
                        isResend={selectedProspection.status === "sent" || selectedProspection.status === "follow_up"}
                        prospectionId={
                          selectedProspection.id
                        }
                        initialRecipientEmail={
                          selectedProspection.recipient_email ||
                          company.email ||
                          ""
                        }
                        initialSubject={
                          selectedProspection.subject ||
                          ""
                        }
                        initialEmailContent={
                          selectedProspection.email_content
                        }
                      />
                    ) : (
                      <div className="mt-5 rounded-xl border border-indigo-100 bg-white px-4 py-4">
                        <p className="text-sm font-semibold text-slate-800">
                          La prospection est
                          prête à être rédigée.
                        </p>
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                          Pénélope utilisera
                          directement les
                          observations et
                          priorités du dernier
                          audit.
                        </p>
                      </div>
                    )}
                    <AuditProspectionAssets
                      hasBeenSent={Boolean(selectedProspection.sent_at)}
                      prospectionId={
                        selectedProspection.id
                      }
                      proposalType={
                        selectedProspection.proposal_type ??
                        recommendedProposalType
                      }
                      initialBeforeImageUrl={
                        selectedProspection.before_image_url
                      }
                      initialAfterImageUrl={
                        selectedProspection.after_image_url
                      }
                      initialAttachmentUrl={
                        selectedProspection.attachment_url
                      }
                    />
                    {initials.slice(1).map(m => <details className="mt-4 rounded-lg bg-white p-3 text-sm" key={m.id}>
                      <summary className="cursor-pointer break-all">Renvoi du {formatDateTime(m.sent_at)} · {m.recipient_email}</summary>
                      <p className="my-2 font-semibold">{m.subject}</p>
                      <p className="whitespace-pre-wrap break-words">{m.email_content}</p>
                      {m.attachment_url && <a className="mr-3 text-blue-700" target="_blank" rel="noopener" href={preview+"archive-proposal&message="+m.id}>Proposition envoyée</a>}
                      {m.client_report_path && <a className="text-blue-700" target="_blank" rel="noopener" href={preview+"archive-report&message="+m.id}>Compte rendu envoyé</a>}
                    </details>)}
                    <AuditProspectionSendButton
                      key={selectedProspection.id+":"+selectedProspection.updated_at}
                      revision={selectedProspection.updated_at}
                      subject={selectedProspection.subject ?? ""}
                      content={selectedProspection.email_content ?? ""}
                      companyName={company.name ?? ""}
                      companyId={id}
                      auditId={selectedAudit.id}
                      previous={previous?.id ?? null}
                      previousRecipient={previous?.recipient_email ?? null}
                      initialRecipient={initials[0]?.recipient_email ?? null}
                      reportDefault={previous && previous.sequence_number > 1 ? !!previous.client_report_path : !!selectedProspection.sent_client_report_attached}
                      proposalDefault={previous ? !!previous.attachment_url : !!selectedProspection.sent_attachment_url}
                      hasFollowUp={!!latestSentFollowUp}
                      answered={!!selectedProspection.replied_at}
                      hasEvidence={!!previous || !!selectedProspection.smtp_message_id}
                      unresolved={!!mailBlock}
                      auditPdfSource={selectedFullAudit
                        ? auditReportSource(selectedProspection, company.name || "Entreprise", selectedFullAudit)
                        : null}
                      proposalPdfSource={proposalPdfSource(selectedProspection, company, selectedFullAudit)}
                      prospectionId={selectedProspection.id}
                      status={selectedProspection.status}
                      recipientEmail={selectedProspection.recipient_email}
                      attachmentUrl={selectedProspection.attachment_url}
                      sentAt={selectedProspection.sent_at}
                      followUpAt={selectedProspection.follow_up_at}
                    />
                    <TestHistory key={selectedProspection.id} id={selectedProspection.id} />
                    {mailBlock && <p role="status" className="mt-4 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                      {mailBlock} Envois et tests bloqués pour cette prospection. Vérifiez le journal avant de poursuivre.
                    </p>}
                    <AuditProspectionFollowUp
                      unresolved={!!mailBlock}
                      revision={selectedProspection.updated_at}
                      prospectionId={
                        selectedProspection.id
                      }
                      status={
                        selectedProspection.status
                      }
                      sentAt={
                        selectedProspection.sent_at
                      }
                      followUpAt={
                        selectedProspection.follow_up_at
                      }
                      nextFollowUpNumber={
                        nextFollowUpNumber
                      }
                      latestFollowUpSentAt={
                        latestSentFollowUp?.sent_at ??
                        null
                      }
                    />
                    <div className="mt-5 rounded-xl border border-indigo-100 bg-white p-5">
                      <div>
                        <p className="text-sm font-semibold text-slate-800">
                          {selectedProspection.email_content
                            ? "Besoin d’une autre proposition ?"
                            : "Générer une première proposition."}
                        </p>
                        <p className="mt-1 text-xs leading-5 text-slate-500">
                          Choisis l’approche
                          commerciale avant de
                          générer. Une nouvelle
                          génération remplacera
                          l’objet, l’angle
                          commercial et le
                          message actuellement
                          enregistrés.
                        </p>
                      </div>
                      <div className="mt-5">
                        <AuditProspectionGenerator
                          prospectionId={
                            selectedProspection.id
                          }
                          recommendedProposalType={
                            recommendedProposalType
                          }
                          currentProposalType={
                            selectedProspection.proposal_type
                          }
                        />
                      </div>
                    </div>
                  </>
                ) : null}
              </div>
            </div>
          ) : null}
          </CompanyAuditPanel>
          {hasAdministrativeInfo ? (
            <div className="mt-8 border-t border-slate-200 pt-8">
              <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-400">
                    Données légales
                  </p>
                  {company.legal_data_updated_at ? (
                    <p className="mt-1 text-xs text-slate-400">
                      Mise à jour{" "}
                      {formatDateTime(
                        company.legal_data_updated_at
                      )}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {company.customer_number ? (
                  <InfoBlock
                    label="N° client"
                    value={
                      company.customer_number
                    }
                  />
                ) : null}
                {company.legal_name ? (
                  <InfoBlock
                    label="Raison sociale"
                    value={
                      company.legal_name
                    }
                  />
                ) : null}
                {company.legal_form ? (
                  <InfoBlock
                    label="Forme juridique"
                    value={
                      company.legal_form
                    }
                  />
                ) : null}
                {company.siren ? (
                  <InfoBlock
                    label="SIREN"
                    value={
                      company.siren
                    }
                  />
                ) : null}
                {company.siret ? (
                  <InfoBlock
                    label="SIRET du siège"
                    value={
                      company.siret
                    }
                  />
                ) : null}
                {company.vat_number ? (
                  <InfoBlock
                    label="TVA intracommunautaire"
                    value={
                      company.vat_number
                    }
                  />
                ) : null}
                {company.ape_code ? (
                  <InfoBlock
                    label="Code APE / NAF"
                    value={
                      company.ape_code
                    }
                  />
                ) : null}
                {company.ape_label ? (
                  <InfoBlock
                    label="Activité principale"
                    value={
                      company.ape_label
                    }
                  />
                ) : null}
                {company.creation_date ? (
                  <InfoBlock
                    label="Date de création"
                    value={
                      formatDate(
                        company.creation_date
                      )
                    }
                  />
                ) : null}
              </div>
            </div>
          ) : null}
          {hasNotes ? (
            <div className="mt-8 border-t border-slate-200 pt-8">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-400">
                Notes
              </p>
              <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-5">
                <p className="whitespace-pre-wrap text-sm leading-6 text-slate-700">
                  {company.notes}
                </p>
              </div>
            </div>
          ) : null}
        </section>
        <div className="mt-8">
          <CompanyContacts
            companyId={
              company.id
            }
            contacts={
              contacts
            }
          />
        </div>
        <div className="mt-8 pb-10">
          <CompanyOpportunities
            companyId={
              company.id
            }
            opportunities={
              opportunities
            }
          />
        </div>
      </div>
    </main>
  );
}
type InfoBlockProps = {
  label: string;
  value: string;
  href?: string;
  external?: boolean;
  multiline?: boolean;
};
function InfoBlock({
  label,
  value,
  href,
  external = false,
  multiline = false,
}: InfoBlockProps) {
  return (
    <div className="rounded-2xl border border-slate-200 p-5">
      <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">
        {label}
      </p>
      {href ? (
        <a
          href={href}
          target={
            external
              ? "_blank"
              : undefined
          }
          rel={
            external
              ? "noreferrer"
              : undefined
          }
          className="mt-2 block break-words font-semibold text-blue-600 transition hover:text-blue-700"
        >
          {value}
        </a>
      ) : (
        <p
          className={`mt-2 font-semibold text-slate-800 ${
            multiline
              ? "whitespace-pre-line leading-7"
              : ""
          }`}
        >
          {value}
        </p>
      )}
    </div>
  );
}
function MiniScore({
  label,
  score,
}: {
  label: string;
  score: number;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-3">
      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="mt-1 text-lg font-bold text-slate-800">
        {score}
        <span className="ml-1 text-xs font-medium text-slate-400">
          /100
        </span>
      </p>
    </div>
  );
}
function ProspectionInfo({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-indigo-100 bg-white px-4 py-4">
      <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-indigo-400">
        {label}
      </p>
      <p className="mt-2 break-words text-sm font-semibold text-slate-800">
        {value}
      </p>
    </div>
  );
}
function ProspectionStatusBadge({
  status,
}: {
  status:
    | "draft"
    | "ready"
    | "sent"
    | "follow_up"
    | "replied"
    | "stopped";
}) {
  return (
    <span className="rounded-full bg-indigo-100 px-2.5 py-1 text-[11px] font-semibold text-indigo-700">
      {getProspectionStatusLabel(
        status
      )}
    </span>
  );
}
function getProspectionStatusLabel(
  status:
    | "draft"
    | "ready"
    | "sent"
    | "follow_up"
    | "replied"
    | "stopped"
) {
  const labels = {
    draft: "À préparer",
    ready: "Prête",
    sent: "Envoyée",
    follow_up:
      "Relance à faire",
    replied:
      "Réponse reçue",
    stopped:
      "Relances stoppées",
  };
  return labels[status];
}
function formatDate(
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
    "fr-FR"
  ).format(date);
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
        "short", timeZone: "Europe/Paris",
    }
  ).format(date);
}
