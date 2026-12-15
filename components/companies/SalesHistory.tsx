import { supabaseAdmin } from "@/lib/supabase-admin";
import SalesStops from "./SalesStops";
import type { CompanyContact } from "@/lib/company-contacts";

export default async function SalesHistory({
  company,
  contacts,
  emails,
}: {
  company: string;
  contacts: CompanyContact[];
  emails: (string | null | undefined)[];
}) {
  const [stops, records] = await Promise.all([
    supabaseAdmin
      .from("prospection_stops")
      .select("id,reason,addresses,person,created_at,subject,shared_notes")
      .eq("company_id", company)
      .order("created_at", { ascending: false }),
    supabaseAdmin
      .from("audit_prospections")
      .select("id,subject,recipient_email,sent_at,status")
      .eq("company_id", company)
      .order("created_at", { ascending: false }),
  ]);
  if (stops.error || records.error)
    throw Error("Contrôle des restrictions commerciales indisponible.");
  const sent = records.data.filter((r) => r.sent_at || r.status === "stopped");
  const addresses = [
    ...new Set(
      [
        ...emails,
        ...contacts.map((t) => t.email),
        ...sent.map((s) => s.recipient_email),
      ].flatMap(
        (e) =>
          e
            ?.toLowerCase()
            .split(/[,;\s]+/)
            .filter(Boolean) || [],
      ),
    ),
  ];
  return (
    <SalesStops
      company={company}
      records={sent}
      stops={stops.data}
      addresses={addresses}
      contacts={contacts.map((t) => ({
        id: t.id,
        name: [t.first_name, t.last_name, t.email].filter(Boolean).join(" "),
      }))}
    />
  );
}
