import SalesHistory from "@/components/companies/SalesHistory";
import Link from "next/link";
import { notFound } from "next/navigation";
import PageBanner from "@/components/dashboard/PageBanner";
import AuditProspectionFollowUp from "@/components/companies/AuditProspectionFollowUp";
import DotProspection from "@/components/companies/DotProspection";
import DotDetails from "@/components/companies/DotDetails";
import { dotContext } from "@/lib/dot-context";
import { getTextSignature } from "@/lib/prospection-exchange";
import { orientation, recommendation } from "@/lib/dot-prospection";

export const dynamic = "force-dynamic";
function date(value: string) {
  return new Date(value).toLocaleString("fr-FR", {
    timeZone: "Europe/Paris",
    dateStyle: "medium",
    timeStyle: "short",
  });
}
export default async function Page({
  params,
}: {
  params: Promise<{ id: string; opportunityId: string }>;
}) {
  const { id, opportunityId } = await params;
  const data = await dotContext(id, opportunityId);
  if (!data) notFound();
  const { context: c, row, choices, messages, active } = data;
  const d = c.dot;
  const url = "/api/companies/" + id + "/dot/" + opportunityId;
  const follow = messages.filter((m) => m.message_type === "follow_up");
  const panel = "rounded-3xl bg-white p-6 shadow-sm space-y-4";
  const work = row?.dot_work ?? {
    recipient: c.addresses.length === 1 ? c.addresses[0] : "",
    instructions: "",
    orientation: orientation(c),
    body: "",
    subject: "",
    analysis: null,
    call: "",
    useAudit: false,
  };
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-7xl space-y-5 px-5 py-8">
        <div className="flex flex-wrap justify-between gap-2 text-sm font-semibold text-blue-700">
          <Link href={"/companies/" + id}>← Fiche entreprise</Link>
          <Link href="/companies/prospection">Suivi des prospections →</Link>
        </div>
        <PageBanner
          eyebrow="Prospection · Pénélope"
          title={c.company}
          description={d.activite || c.sector || "Veille commerciale Dot"}
        />
        <SalesHistory
          company={id}
          contacts={data.contacts}
          emails={c.addresses}
        />
        {choices.length > 1 && (
          <nav
            aria-label="Opportunité utilisée"
            className="flex flex-wrap items-center gap-2 text-sm"
          >
            <strong>Opportunité</strong>
            {choices.map((o, i) => (
              <Link
                key={o.id}
                aria-current={o.id === opportunityId ? "page" : undefined}
                className={
                  "rounded-xl px-3 py-2 " +
                  (o.id === opportunityId
                    ? "bg-blue-600 text-white"
                    : "bg-white text-blue-700")
                }
                href={"/companies/" + id + "/dot/" + o.id}
              >
                {i + 1}. {o.title}
              </Link>
            ))}
          </nav>
        )}
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(300px,2fr)_minmax(0,3fr)]">
          <aside
            className={panel + " text-sm leading-6 [overflow-wrap:anywhere]"}
          >
            <div className="flex items-center justify-between gap-2">
              <strong className="text-xs uppercase tracking-widest text-blue-700">
                Veille Dot
              </strong>
              <span className="rounded-full bg-amber-50 px-3 text-amber-900">
                Priorité {d.priorite || "inconnue"}
              </span>
            </div>
            <div>
              <h2 className="text-lg font-bold">
                {c.company} · {c.city || d.ville}
              </h2>
              <p>
                {[
                  c.contact || "Interlocuteur à identifier",
                  d.responsable?.fonction,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <p>{c.phone || "Téléphone non renseigné"}</p>
              <p>{c.addresses.join(" · ") || "E-mail non renseigné"}</p>
            </div>
            <div className="border-t border-slate-200 pt-4">
              <h3 className="font-bold">Événement et motif commercial</h3>
              <p className="mb-2 text-slate-500">
                {d.date_detection?.split("-").reverse().join("/") ||
                  "Date inconnue"}{" "}
                · Dot — {d.activites.join(" + ")}
              </p>
              <p>{d.motif || "Aucun motif renseigné"}</p>
            </div>
            <p>
              <strong>Besoins signalés</strong>
              <br />
              {d.besoins?.map((b) => b.replaceAll("_", " ")).join(" · ") ||
                "À préciser"}
            </p>
            <div className="rounded-xl bg-blue-50 p-3">
              <strong>Suggestion de Pénélope</strong>
              <p>{recommendation(c).approach}</p>
              <p>{recommendation(c).why}</p>
            </div>
            <DotDetails item={d} />
            <div className="border-t border-slate-200 pt-3">
              <strong>
                {c.presence === "oui"
                  ? "Site identifié"
                  : c.presence === "non"
                    ? "Absence de site confirmée"
                    : "Présence du site à vérifier"}
              </strong>
              {c.site && (
                <>
                  <p>{c.site}</p>
                  <Link
                    className="font-bold text-blue-700"
                    href={
                      "/audit?companyId=" +
                      id +
                      "&url=" +
                      encodeURIComponent(c.site)
                    }
                  >
                    Ouvrir le parcours d’audit →
                  </Link>
                </>
              )}
              {c.audit && (
                <p>
                  <Link
                    className="text-blue-700 underline"
                    href={"/companies/" + id + "/audits/" + c.audit.id}
                  >
                    Audit du {date(c.audit.date)}
                  </Link>{" "}
                  · {c.audit.recommendation}
                </p>
              )}
            </div>
          </aside>
          <div className="min-w-0 space-y-4">
            {row?.dot_pending && (
              <p role="alert" className="rounded-xl bg-amber-100 p-4">
                Envoi du {date(row.dot_pending.started)} à vérifier dans
                Exchange. Ne renvoyez pas ce message.
              </p>
            )}
            {!row?.sent_at && !row?.dot_pending && (
              <DotProspection
                key={opportunityId + (row?.updated_at ?? "")}
                url={url}
                initial={work}
                revision={row?.updated_at ?? null}
                addresses={c.addresses}
                callAllowed={data.callAllowed}
                active={active}
                audit={!!c.audit}
                signature={getTextSignature()}
              />
            )}
            {row?.sent_at && !row.dot_pending && (
              <section className={panel}>
                <AuditProspectionFollowUp
                  key={row.updated_at}
                  dot={{ url, revision: row.updated_at }}
                  prospectionId={row.id}
                  status={row.status}
                  sentAt={row.sent_at}
                  followUpAt={row.follow_up_at}
                  nextFollowUpNumber={follow.length + 1}
                  latestFollowUpSentAt={follow.at(-1)?.sent_at ?? null}
                />
              </section>
            )}
            {row &&
            (messages.length > 0 ||
              row.dot_pending ||
              row.dot_attempts?.length) ? (
              <section className={panel}>
                <h2 className="text-lg font-bold">Historique commercial</h2>
                {row.dot_attempts
                  ?.filter((a) => a.result !== "accepted")
                  .map((a) => (
                    <p key={a.at} className="text-sm text-amber-900">
                      {date(a.at)} · {a.recipient} · {a.subject} — {a.error}
                    </p>
                  ))}
                {messages.map((m) => (
                  <details key={m.id} open={m.id === messages.at(-1)?.id}>
                    <summary className="cursor-pointer font-semibold">
                      {m.subject}
                    </summary>
                    <p className="my-2 text-sm text-slate-600">
                      Accepté par Exchange le {date(m.sent_at)} ·{" "}
                      {m.recipient_email} · Livraison non confirmée
                    </p>
                    <p className="whitespace-pre-wrap text-sm">
                      {m.email_content}
                    </p>
                  </details>
                ))}
              </section>
            ) : null}
            {(row?.sent_at || row?.dot_pending) && (
              <DotProspection
                key={opportunityId}
                url={url}
                initial={work}
                revision={row.updated_at}
                addresses={c.addresses}
                callAllowed={data.callAllowed}
                active={false}
                audit={!!c.audit}
                signature={getTextSignature()}
                archived
              />
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
