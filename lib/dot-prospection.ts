import type { Dot } from "@/lib/dot";

export const approaches = [
  "Création de site internet",
  "Refonte de site internet",
  "Référencement naturel et visibilité locale",
  "Communication radio",
  "Communication Web et Radio",
  "Autre approche personnalisée",
] as const;
export type Approach = (typeof approaches)[number];
export type CommercialContext = {
  company: string;
  city: string | null;
  sector: string | null;
  contact: string;
  phone: string;
  addresses: string[];
  site: string | null;
  presence: "inconnue" | "oui" | "non";
  audit: {
    id: string;
    date: string;
    summary: string;
    priorities: string[];
    recommendation: string;
  } | null;
  dot: Dot;
};
export function orientation({ dot: d, presence }: CommercialContext): Approach {
  if (d.activites.includes("radio"))
    return d.activites.includes("web") ? approaches[4] : approaches[3];
  if (presence === "non") return approaches[0];
  if (d.besoins?.includes("seo_local")) return approaches[2];
  if (d.besoins?.includes("creation_site") && presence !== "oui")
    return approaches[0];
  if (presence === "oui" && d.besoins?.includes("refonte_site"))
    return approaches[1];
  return approaches[2];
}
export const sections = {
  synthese: "Synthèse",
  faits: "Faits établis",
  signaux: "Informations rapportées par Dot",
  potentiel: "Potentiel commercial et justification",
  besoins: "Besoins possibles",
  angle: "Angle recommandé",
  services: "Prestations LBMedia",
  canal: "Canal conseillé",
  vigilance: "Points de vigilance",
  verification: "À vérifier",
};
export type Analysis = Record<keyof typeof sections, string>;
export type Draft = {
  orientation: Approach;
  instructions: string;
  recipient: string;
  subject: string;
  body: string;
  call: string;
  analysis: Analysis | null;
  useAudit: boolean;
};
export type Work = Draft & { previous?: Draft | null };

export function field(v: unknown, max: number, required = false) {
  if (
    typeof v !== "string" ||
    v.length > max ||
    v.includes("\0") ||
    (required && !v.trim())
  )
    throw Error("Champ invalide");
  return v.trim();
}
export function analysis(v: unknown) {
  if (!v || typeof v !== "object") throw Error("Analyse invalide");
  return Object.fromEntries(
    Object.keys(sections).map((k) => [
      k,
      field((v as Record<string, unknown>)[k], 1600, true),
    ]),
  ) as Analysis;
}
export function draft(v: unknown): Draft {
  if (!v || typeof v !== "object") throw Error("Brouillon invalide");
  const d = v as Draft;
  if (!approaches.includes(d.orientation) || typeof d.useAudit !== "boolean")
    throw Error("Orientation invalide");
  const subject = field(d.subject, 240);
  const recipient = field(d.recipient, 254).toLowerCase();
  if (/[\r\n]/.test(subject + recipient)) throw Error("Objet invalide");
  return {
    orientation: d.orientation,
    recipient,
    subject,
    body: field(d.body, 10000),
    instructions: field(d.instructions, 2000),
    call: field(d.call, 5000),
    analysis: d.analysis === null ? null : analysis(d.analysis),
    useAudit: d.useAudit,
  };
}
export function parseWork(v: unknown): Work {
  const previous = (v as Work)?.previous;
  return { ...draft(v), previous: previous ? draft(previous) : null };
}
export function publicCopyAllowed(
  text: string,
  site: CommercialContext["presence"],
) {
  const s = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’']/g, " ")
    .replace(/\s+/g, " ");
  if (
    /(\bdot\b|\bveille\b|penelope|intelligence artificielle|\bia\b|instructions? internes?|chatgpt|openai|€|\beuros?\b|\bremise\b|\breduction\b|ancien numero.{0,50}(inactif|plus|marche pas|service|obsolete)|budget (disponible|estime))/.test(
      s,
    )
  )
    return false;
  return (
    site === "non" ||
    !/(sans |aucun |pas (encore )?(de |un |d un |votre )?|absence (de |d un )?|manque (de |d un )?|ni |depourvu.{0,6} |n avez (toujours )?pas (de |encore de )?)(propre )?site\b|site.{0,28}(inexistant|absent|n existe pas)|premier site\b/.test(
      s,
    )
  );
}
