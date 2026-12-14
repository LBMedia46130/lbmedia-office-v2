import { publicLink, type Dot } from "@/lib/dot";

export function presence(p?: string | null, url?: string | null) {
  return p === "non" ? "Non" : p === "oui" || url ? "Oui" : "Inconnue";
}

export default function DotDetails({
  item: d,
  imported,
  version,
  companyId,
}: {
  item: Dot;
  imported?: string;
  version?: string;
  companyId?: string;
}) {
  const r = d.responsable;
  const socials = d.reseaux_sociaux;
  const links = [
    { titre: "Site internet", url: d.site_internet },
    { titre: "Google Business", url: d.google_business?.url },
    { titre: "Facebook", url: socials?.facebook },
    { titre: "Instagram", url: socials?.instagram },
    { titre: "LinkedIn", url: socials?.linkedin },
    ...(d.sources || []),
  ];
  return (
    <details className="mt-2 text-sm font-normal text-slate-700">
      <summary className="cursor-pointer font-semibold text-blue-700">
        {imported
          ? "Veille Dot " +
            version +
            " · importée le " +
            new Date(imported).toLocaleString("fr-FR", {
              timeZone: "Europe/Paris",
            })
          : "Détails et sources"}
      </summary>
      <div className="mt-2 space-y-2 rounded-xl bg-blue-50 p-4 leading-6 [overflow-wrap:anywhere]">
        <p>
          <strong>{d.entreprise}</strong> ·{" "}
          {[d.code_postal, d.ville, d.departement].filter(Boolean).join(" ")} ·{" "}
          {d.activite}
        </p>
        <p>
          {d.activites.join(" + ")} · Priorité {d.priorite || "inconnue"} ·
          Détection{" "}
          {d.date_detection?.split("-").reverse().join("/") || "inconnue"}
        </p>
        <p>{d.motif || "Motif non renseigné"}</p>
        <p>
          <strong>Besoins</strong>{" "}
          {d.besoins?.map((b) => b.replaceAll("_", " ")).join(", ") ||
            "Non renseignés"}
        </p>
        <p>
          {[r?.prenom, r?.nom, r?.fonction, d.telephone, d.email]
            .filter(Boolean)
            .join(" · ") || "Coordonnées inconnues"}
        </p>
        <p>
          SIREN {d.siren || "inconnu"} · SIRET {d.siret || "inconnu"}
        </p>
        <p>
          Site · {presence(d.presence_site, d.site_internet)} / Google Business
          · {presence(d.google_business?.presence, d.google_business?.url)}
        </p>
        {links.map(
          ({ titre, url }, i) =>
            publicLink(url) && (
              <a
                key={i}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="block text-blue-700 underline"
              >
                {titre || url} ↗
              </a>
            ),
        )}
        {companyId && publicLink(d.site_internet) && (
          <a
            className="block font-semibold text-blue-700"
            href={
              "/audit?companyId=" +
              encodeURIComponent(companyId) +
              "&url=" +
              encodeURIComponent(d.site_internet)
            }
          >
            Ouvrir l’audit du site signalé
          </a>
        )}
      </div>
    </details>
  );
}
