"use client";
import { useState, useRef } from "react";
import { useRouter } from "next/navigation";

const reasons = {
  unknown: "Arrêt à qualifier avant tout nouveau contact",
  silent: "Absence de réponse",
  refused: "Proposition refusée",
  later: "Projet reporté",
  unavailable: "Prospect momentanément indisponible",
  unconfirmed: "Besoin non confirmé",
  provider: "Prestataire déjà en place",
  other: "Autre motif commercial",
  person: "Opposition d’un interlocuteur",
  address: "Opposition pour une adresse e-mail",
  company: "Opposition de toute l’entreprise",
};
type Stop = {
  id: string;
  reason: keyof typeof reasons;
  created_at: string;
  addresses: string[];
  person: string | null;
  subject: string | null;
};
type Props = {
  company: string;
  stops: Stop[];
  contacts: { id: string; name: string }[];
  addresses: string[];
  records: {
    id: string;
    subject: string | null;
    recipient_email: string | null;
    sent_at: string | null;
    status: string;
  }[];
};
function day(value: string) {
  return new Date(value).toLocaleDateString("fr-FR", {
    timeZone: "Europe/Paris",
  });
}
function Decision({
  data,
  stop,
  record,
}: {
  data: Props;
  stop?: Stop;
  record?: string;
}) {
  const router = useRouter();
  const [reason, select] = useState("");
  const [target, choose] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, wait] = useState(false);
  const lock = useRef(false);
  const choices =
    reason === "person"
      ? data.contacts
      : reason === "address"
        ? Array.from(
            new Set([...(stop?.addresses || []), ...data.addresses]),
          ).map((email) => ({ id: email, name: email }))
        : null;
  const permanent = ["person", "address", "company"].includes(reason);
  async function submit() {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    setNotice("");
    try {
      const response = await fetch(
        "/api/companies/" + data.company + "/prospection-stop",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ record, stop: stop?.id, reason, target }),
        },
      );
      if (!response.ok) throw Error();
      select("");
      choose("");
      setNotice("Décision enregistrée.");
      router.refresh();
    } catch {
      setNotice(
        "Décision non enregistrée. Actualisez la fiche et vérifiez le périmètre choisi.",
      );
    } finally {
      wait(false);
      lock.current = false;
    }
  }
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap gap-2">
        <select
          aria-label="Motif de l’arrêt"
          disabled={busy}
          className="max-w-full rounded-lg border border-slate-300 bg-white p-2"
          value={reason}
          onChange={(e) => {
            select(e.target.value);
            choose("");
            setNotice("");
          }}
        >
          <option value="">
            {record || stop
              ? "Choisir le motif de l’arrêt"
              : "Choisir la portée de l’opposition"}
          </option>
          {Object.entries(reasons)
            .filter(
              ([k]) =>
                k !== "unknown" &&
                (stop ||
                  record ||
                  ["person", "company", "address"].includes(k)),
            )
            .map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
        </select>
        {choices && (
          <select
            aria-label="Personne ou adresse concernée"
            disabled={busy}
            className="max-w-full rounded-lg border border-slate-300 bg-white p-2"
            value={target}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">Sélectionner…</option>
            {choices.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {choices && !choices.length && (
        <p>Complétez la fiche pour identifier la personne ou son adresse.</p>
      )}
      {reason && (
        <>
          <p>
            {permanent
              ? "Cette opposition bloquera aussi les futures prospections correspondantes. Vérifiez sa portée avant de l’enregistrer."
              : "La démarche est clôturée. Ce motif ne bloque pas une future prospection."}
          </p>
          <button
            type="button"
            className="rounded-lg bg-blue-700 px-3 py-2 font-semibold text-white disabled:opacity-50"
            onClick={submit}
            disabled={busy || (!!choices && !target)}
          >
            {permanent
              ? "Enregistrer l’opposition"
              : "Confirmer le motif commercial"}
          </button>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}
export default function SalesStops(data: Props) {
  const { records, stops } = data;
  const warning = stops.some((s) =>
    ["company", "unknown", "person", "address"].includes(s.reason),
  );
  return (
    <section
      id="suivi-commercial"
      className={
        "my-4 scroll-mt-24 rounded-2xl border p-4 text-sm leading-6 [overflow-wrap:anywhere] " +
        (warning ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-white")
      }
    >
      {warning && (
        <p className="font-semibold text-amber-900">
          Avant tout contact, vérifiez les restrictions ci-dessous, y compris
          pour un appel.
        </p>
      )}
      {stops.map((s) => (
        <div key={s.id} className="my-2">
          <strong>
            {day(s.created_at)} · {reasons[s.reason]}
          </strong>{" "}
          {s.person || s.addresses.join(", ")} {s.subject && " · " + s.subject}
          {s.reason === "unknown" && <Decision data={data} stop={s} />}
        </div>
      ))}
      <details>
        <summary className="cursor-pointer font-semibold text-blue-700">
          Suivi commercial · {records.length} démarche
          {records.length !== 1 ? "s" : ""} · Arrêt et opposition
        </summary>
        {records.map((p) => (
          <div className="mt-3 border-t pt-2" key={p.id}>
            {p.sent_at && day(p.sent_at)} · {p.subject || "Sans objet"} ·{" "}
            {p.recipient_email}{" "}
            {p.status === "stopped"
              ? "· Arrêtée"
              : p.status === "replied"
                ? "· Réponse reçue"
                : ""}
            {p.status !== "stopped" && (
              <details>
                <summary className="cursor-pointer font-semibold">
                  Arrêter cette démarche
                </summary>
                <Decision data={data} record={p.id} />
              </details>
            )}
          </div>
        ))}
        <details className="mt-2">
          <summary className="cursor-pointer font-semibold">
            Enregistrer une opposition indépendante d’un envoi
          </summary>
          <Decision data={data} />
        </details>
      </details>
    </section>
  );
}
