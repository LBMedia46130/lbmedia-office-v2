import { reportScope } from "@/lib/audit-report-copy";
import { createHash } from "node:crypto";
import { generateClientReportPdf, type ClientReportAudit } from "@/lib/audit-prospection-report";
import { supabaseAdmin } from "@/lib/supabase-admin";

type PdfKind = "audit" | "proposal";
type PdfSource = {
  id: string;
  company_id: string;
  website_audit_id: string | null;
};
type ProposalSource = PdfSource & {
  proposal_type: string | null;
  before_image_url: string | null;
  after_image_url: string | null;
  attachment_url: string | null;
};
type ProposalAudit = {
  website_url: string;
  priorities: string[] | null;
  weaknesses: string[] | null;
  summary: string | null;
};
type PreparedPdf = {
  kind: PdfKind;
  filename: string;
  buffer: Buffer;
  sha256: string;
  preview: string;
};

const AUDIT_FIELDS = "website_url,pages_analyzed,global_score,positioning_score,conversion_score,seo_score,local_seo_score,geo_score,summary,strengths,weaknesses,priorities";
export const PRIVATE_PROSPECTION_PDF_BUCKET = "audit-client-reports";
const PRIVATE_PROPOSAL_PREFIX = `/storage/v1/object/authenticated/${PRIVATE_PROSPECTION_PDF_BUCKET}/`;
const LEGACY_PROPOSAL_BUCKET = "audit-prospection-assets";
const LEGACY_PROPOSAL_PREFIX = `/storage/v1/object/public/${LEGACY_PROPOSAL_BUCKET}/`;
const proposalFilename = /^proposition(?:-(optimization_redesign|redesign|new_website)(?:-[a-f0-9-]{36})?)?-lbmedia\.pdf$/;

export class AuditProspectionPdfError extends Error {
  constructor(message: string, readonly status: number, readonly kind: PdfKind) {
    super(message);
  }
}

function hash(value: string | Buffer) {
  return createHash("sha256").update(value).digest("hex");
}

export function auditReportSource(source: PdfSource, companyName: string, audit: ClientReportAudit) {
  return hash(JSON.stringify([
    source.id, source.company_id, source.website_audit_id, companyName,
    ...(reportScope(audit) ? [reportScope(audit)] : []),
    ...AUDIT_FIELDS.split(",").map((field) => audit[field as keyof ClientReportAudit]),
  ]));
}

export function proposalPdfSource(
  source: Omit<ProposalSource, "attachment_url">,
  company: { name: string; website: string | null },
  audit: ProposalAudit | null,
) {
  return hash(JSON.stringify([
    source.id, source.company_id, source.website_audit_id, source.proposal_type,
    source.before_image_url, source.after_image_url, company.name, audit?.website_url ?? company.website,
    audit?.priorities ?? null, audit?.weaknesses ?? null, audit?.summary ?? null,
  ]));
}

function preparePdf(kind: PdfKind, filename: string, buffer: Buffer, source: string): PreparedPdf {
  if (buffer.subarray(0, 5).toString() !== "%PDF-") {
    throw new AuditProspectionPdfError("Le fichier disponible n’est pas un PDF valide.", 422, kind);
  }
  const sha256 = hash(buffer);
  return { kind, filename, buffer, sha256, preview: hash(JSON.stringify([kind, source, sha256])) };
}

export function verifyPdfPreview(document: PreparedPdf, preview: unknown) {
  if (document.preview !== preview) {
    throw new AuditProspectionPdfError(
      "La pièce jointe doit être consultée dans sa version actuelle avant l’envoi.",
      409, document.kind,
    );
  }
}

export function privateProposalReference(path: string, source: string) {
  const url = new URL(PRIVATE_PROPOSAL_PREFIX + path, process.env.NEXT_PUBLIC_SUPABASE_URL);
  url.searchParams.set("source", source);
  return url.href;
}

function parseProposalReference(owner: Pick<PdfSource, "id" | "company_id">, reference: string) {
  const url = URL.parse(reference);
  if (!url || url.origin !== URL.parse(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")?.origin) return null;
  const folder = `${owner.company_id}/${owner.id}/`;
  const isPrivate = url.pathname.startsWith(PRIVATE_PROPOSAL_PREFIX + folder);
  const prefix = isPrivate ? PRIVATE_PROPOSAL_PREFIX : LEGACY_PROPOSAL_PREFIX;
  if (!url.pathname.startsWith(prefix + folder)) return null;
  const path = url.pathname.slice(prefix.length);
  const filenameMatch = proposalFilename.exec(path.slice(folder.length));
  if (!filenameMatch) return null;
  const type = filenameMatch[1];
  return {
    path,
    isPrivate,
    source: url.searchParams.get("source"),
    filename: type ? `proposition-${type}-lbmedia.pdf` : "proposition-lbmedia.pdf",
  };
}

async function downloadProposal(
  reference: string,
  stored: NonNullable<ReturnType<typeof parseProposalReference>>,
) {
  const bucket = stored.isPrivate ? PRIVATE_PROSPECTION_PDF_BUCKET : LEGACY_PROPOSAL_BUCKET;
  const { data, error } = await supabaseAdmin.storage.from(bucket).download(stored.path);
  if (error || !data) {
    throw new AuditProspectionPdfError("Impossible de récupérer le PDF de la proposition.", 502, "proposal");
  }
  return preparePdf("proposal", stored.filename, Buffer.from(await data.arrayBuffer()), reference);
}

export async function loadStoredProposal(owner: Pick<PdfSource, "id" | "company_id">, reference: string | null) {
  if (!reference) {
    throw new AuditProspectionPdfError("Aucune proposition PDF n’est disponible.", 404, "proposal");
  }
  const stored = parseProposalReference(owner, reference);
  if (!stored) {
    throw new AuditProspectionPdfError("La référence du PDF de la proposition est invalide.", 422, "proposal");
  }
  return downloadProposal(reference, stored);
}

export async function loadAuditReport(source: Omit<PdfSource,"id"> & {id?: string}) {
  const [audit, company] = await Promise.all([
    supabaseAdmin.from("website_audits").select(`${AUDIT_FIELDS},limitations`).eq("id", source.website_audit_id ?? "").eq("company_id",source.company_id).maybeSingle(),
    supabaseAdmin.from("companies").select("name").eq("id", source.company_id).maybeSingle(),
  ]);
  if (audit.error || !audit.data || company.error || !company.data) {
    throw new AuditProspectionPdfError("Impossible de charger l’audit et l’entreprise pour générer le compte rendu.", 422, "audit");
  }

  const name = company.data.name || "Entreprise";
  const visibility: string[] = [];
  const website: string[] = [];
  const visibilityKeywords = /seo|local|google|index|meta|h1|json|structur|ia|geo|recherche|sitemap|robots/i;
  for (const weakness of audit.data.weaknesses ?? []) {
    (visibilityKeywords.test(weakness) ? visibility : website).push(weakness);
  }
  const buffer = await generateClientReportPdf({
    companyName: name,
    audit: audit.data,
    diagnosis: { weaknesses: { visibility, website } },
  });
  const safeName = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
  return preparePdf("audit", `audit-visibilite-${safeName || "client"}.pdf`, buffer,
    source.id ? auditReportSource({ ...source, id: source.id }, name, audit.data) : "consultation");
}

export async function loadProposalPdf(source: ProposalSource) {
  if (!source.attachment_url || !source.proposal_type || source.proposal_type === "optimization") {
    throw new AuditProspectionPdfError("Générez le PDF de la proposition avant de le consulter.", 409, "proposal");
  }
  const stored = parseProposalReference(source, source.attachment_url);
  if (!stored?.isPrivate || !stored.source) {
    throw new AuditProspectionPdfError("Cette proposition PDF doit être régénérée avant sa consultation et son envoi.", 409, "proposal");
  }

  const [company, audit] = await Promise.all([
    supabaseAdmin.from("companies").select("name,website").eq("id", source.company_id).maybeSingle(),
    source.website_audit_id
      ? supabaseAdmin.from("website_audits").select("website_url,priorities,weaknesses,summary").eq("id", source.website_audit_id).eq("company_id",source.company_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (company.error || !company.data || audit.error || !audit.data) {
    throw new AuditProspectionPdfError("Impossible de vérifier les données de la proposition.", 502, "proposal");
  }
  if (stored.source !== proposalPdfSource(source, company.data, audit.data)) {
    throw new AuditProspectionPdfError("Les données de la proposition ont changé. Régénérez le PDF puis consultez-le à nouveau.", 409, "proposal");
  }
  return downloadProposal(source.attachment_url, stored);
}
