import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getCompanyById } from "@/lib/companies";
import { getCompanyContacts } from "@/lib/company-contacts";
import { getCompanyOpportunities } from "@/lib/opportunities";
import {
  getCompanyWebsiteAudits,
  getWebsiteAuditById,
  getWebsiteAuditCommercialDiagnosis,
} from "@/lib/website-audits";
import { getAuditProspectionMessages } from "@/lib/audit-prospection-messages";
import type { AuditProspection } from "@/lib/audit-prospections";
import type { CommercialContext, Work } from "@/lib/dot-prospection";
import { publicLink, validateDot } from "@/lib/dot";

type Attempt = {
  at: string;
  kind: string;
  recipient: string;
  result: "failed" | "accepted" | "uncertain";
  error: string | null;
  subject: string;
};
type RecordDot = AuditProspection & {
  dot_work: Work;
  dot_attempts: Attempt[] | null;
  dot_pending: { started: string } | null;
};
function domain(url: string) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}
export async function dotContext(companyId: string, id: string) {
  const [company, contacts, opportunities, audits, record] = await Promise.all([
    getCompanyById(companyId),
    getCompanyContacts(companyId),
    getCompanyOpportunities(companyId),
    getCompanyWebsiteAudits(companyId),
    supabaseAdmin
      .from("audit_prospections")
      .select("*")
      .eq("company_id", companyId)
      .eq("dot_opportunity_id", id)
      .maybeSingle(),
  ]);
  if (record.error) throw Error("Prospection indisponible");
  const origin = opportunities.find((o) => o.id === id);
  if (!company || !origin?.dot_payload || !origin.dot_imported_at) return null;
  const dot = validateDot(origin.dot_payload);
  const primary = contacts.find((c) => c.is_primary) ?? contacts[0];
  const person = dot.responsable;
  const name =
    [person?.prenom, person?.nom].filter(Boolean).join(" ") ||
    [primary?.first_name, primary?.last_name].filter(Boolean).join(" ");
  const addresses = [
    ...new Set(
      [
        company.email,
        primary?.email,
        dot.email,
        ...contacts.map((c) => c.email),
      ].flatMap((e) =>
        e
          ? e
              .split(/[,;\n]+/)
              .map((x) => x.trim().toLowerCase())
              .filter(Boolean)
          : [],
      ),
    ),
  ];
  const website = company.website?.trim();
  const site =
    [
      website,
      website && !website.includes(":") ? "https://" + website : null,
      dot.site_internet,
    ].find(publicLink) ?? null;
  const match =
    site &&
    audits.find(
      (a) =>
        a.company_id === companyId && domain(a.website_url) === domain(site),
    );
  const a = match ? await getWebsiteAuditById(match.id) : null;
  const diagnosis = a ? getWebsiteAuditCommercialDiagnosis(a).recommendation : null;
  const row = record.data as RecordDot | null;
  const messages = row ? await getAuditProspectionMessages(row.id) : [];
  const context: CommercialContext = {
    company: company.name,
    city: company.city,
    sector: company.sector,
    postalCode: company.postal_code,
    audience: company.target_audience,
    contact: name,
    phone:
      company.phone || primary?.phone || primary?.mobile || dot.telephone || "",
    addresses,
    site,
    presence:
      site || dot.presence_site === "oui"
        ? "oui"
        : !website && dot.presence_site === "non"
          ? "non"
          : "inconnue",
    audit:
      a && diagnosis &&
      a.company_id === companyId &&
      site &&
      domain(a.website_url) === domain(site)
        ? {
            id: a.id,
            date: a.created_at,
            strong:
              a.global_score >= 80 &&
              a.local_seo_score >= 75 &&
              a.seo_score >= 75,
            summary: a.summary.slice(0, 900),
            priorities: a.priorities.slice(0, 3),
            recommendation: diagnosis.label,
            type: diagnosis.type,
          }
        : null,
    dot,
  };
  const phoneCheck = await supabaseAdmin.rpc("sales_call_allowed", {
    p_company: companyId,
    p_person: context.contact,
    p_phone: context.phone,
  });
  return {
    callAllowed: !phoneCheck.error && phoneCheck.data === true,
    context,
    contacts,
    row,
    messages,
    active: company.is_active,
    choices: opportunities
      .filter((o) => o.dot_payload)
      .map((o) => ({
        id: o.id,
        title: o.title,
        date: o.dot_payload?.date_detection,
      })),
  };
}
