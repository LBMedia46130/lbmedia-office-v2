import { confirmations, type Fact } from "@/lib/dot-facts";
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
  postalCode?: string | null;
  audience?: string | null;
  sector: string | null;
  contact: string;
  phone: string;
  addresses: string[];
  site: string | null;
  presence: "inconnue" | "oui" | "non";
  audit: {
    id: string;
    date: string;
    strong?: boolean;
    summary: string;
    priorities: string[];
    recommendation: string;
  } | null;
  dot: Dot;
};
function plain(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[’']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
export function recommendation(c: CommercialContext) {
  const d = c.dot;
  const local =
    (d.departement?.trim() || (d.code_postal || c.postalCode)?.slice(0, 2)) ===
    "46";
  const trade = plain(
    [d.activite, c.sector, c.audience].filter(Boolean).join(" "),
  );
  const signal = plain(d.motif || "");
  const event =
    /ouvert|ouv[ri]|reprise|repris|proprietaire|enseigne|demenag|agrandi|inaugur|anniversaire|promo|lancement|nouvelle activite|saisonn|installat|lance/.test(
      signal,
    );
  const retail =
    /restaur|brasserie|boulanger|patissi|epicerie|glacier|boucher|cafe|\bbar\b|boutique|commerce|magasin|aliment|coiff|beaute|estheti|concession|maison|ameublement|loisir|grand public|particulier|fleuriste|hotel|camping|salon|traiteur|vente au detail|clientele locale|proximite/.test(
      trade,
    );
  const b2b =
    /industrie|industriel|b2b|interentreprise|grossiste|professionnels exclusivement|uniquement aux professionnels/.test(
      trade,
    );
  const regulated =
    /liberal|avocat|medecin|dentiste|infirmi|kinesither|architecte|notaire|expert.comptable|pharmac|psychologue|sante/.test(
      trade,
    );
  const web =
    c.presence === "non"
      ? 0
      : d.besoins?.includes("seo_local")
        ? 2
        : d.besoins?.includes("creation_site") && c.presence !== "oui"
          ? 0
          : c.presence === "oui" && d.besoins?.includes("refonte_site")
            ? 1
            : 2;
  const pick = (n: number, why: string) => ({ approach: approaches[n], why });
  if (regulated)
    return pick(
      2,
      "Visibilité locale à étudier en vérifiant les règles de communication de la profession.",
    );
  if (b2b)
    return pick(
      web,
      "Clientèle professionnelle, privilégier la présentation du savoir-faire en ligne.",
    );
  const explicit = d.activites.includes("radio");
  if (explicit && !d.activites.includes("web"))
    return pick(3, "Dot signale un potentiel radio spécifique.");
  if (explicit || (local && retail)) {
    if (
      c.presence === "oui" &&
      c.audit &&
      c.audit.strong &&
      event &&
      !d.besoins?.some((x) =>
        ["creation_site", "refonte_site", "seo_local"].includes(x),
      )
    )
      return pick(
        3,
        "Le dernier diagnostic est favorable. Vérifier sa validité avant de privilégier la radio pour cet événement.",
      );
    return pick(
      4,
      local && retail
        ? event
          ? "Une actualité locale peut être relayée à la radio en complément du Web."
          : "Pour une clientèle de proximité dans le Lot, envisager aussi la radio."
        : "Potentiel Web et Radio indiqué par Dot.",
    );
  }
  return pick(web, "Priorité à une présence numérique adaptée à l’activité.");
}
export function orientation(c: CommercialContext): Approach {
  return recommendation(c).approach;
}

export function channels(d: Draft) {
  const text = plain(d.instructions);
  const onlyRadio =
    /uniquement (?:une campagne (?:publicitaire )?|la |de la )?radio|radio (?:seule|uniquement|exclusivement)|seulement (?:la |une campagne )?radio/.test(
      text,
    );
  const noRadio =
    /(?:sans|pas|aucun[e]?|evite[rz]?|exclu\w*|retire\w*|supprime\w*) (?:\w+ ){0,5}radio|(?:uniquement|seulement) (?:le )?web|web (?:seul|uniquement)/.test(
      text,
    );
  const noWeb =
    /(?:sans|pas|aucun[e]?|evite[rz]?|exclu\w*|retire\w*|supprime\w*) (?:\w+ ){0,4}(?:site|web|numerique|digital)\b/.test(
      text,
    );
  const radio =
    !noRadio &&
    (onlyRadio ||
      d.orientation === approaches[3] ||
      d.orientation === approaches[4] ||
      (d.orientation === approaches[5] && /\bradio/.test(text)));
  return {
    radio,
    web: !onlyRadio && !noWeb && d.orientation !== approaches[3],
  };
}
export function followsBrief(text: string, d: Draft) {
  const { web, radio } = channels(d),
    s = plain(text);
  return (
    (radio || !/\b(?:radio\w*|ondes|spot[s]? publicitaire[s]?)\b/.test(s)) &&
    (web ||
      !/\b(?:site|web|internet|numerique|digital|seo|referencement|google|en ligne|reseaux sociaux)\b/.test(
        s,
      ))
  );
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
  confirmed?: Fact[];
  greeting?: string;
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
  const greeting = field(d.greeting ?? "", 90);
  if (greeting && !/^(Monsieur|Madame) [\p{L}][\p{L} ’'.-]*$/u.test(greeting))
    throw Error("Civilité invalide");
  const subject = field(d.subject, 240);
  const recipient = field(d.recipient, 254).toLowerCase();
  if (/[\r\n]/.test(subject + recipient)) throw Error("Objet invalide");
  return {
    orientation: d.orientation,
    greeting,
    confirmed: confirmations(d.confirmed),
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
  const s = plain(text);
  if (
    /(?:\bpresse\b|\bmairie\b|la depeche|centre presse|(?:lu|vu|repere|decouvert|appris|remarque) (?:\w+ ){0,6}(?:publication|article|annonce|facebook|instagram|linkedin|journal|fiche|google)|(?:consult|parcour)\w* (?:\w+ ){0,5}(?:fiche|page|profil|google|site)|(?:avons|ai) identifie votre|selon (?:la|le|votre)|(?:j ai|je suis) (?:deja )?(?:venu|passe|visite|rencontre)|comme convenu|(?:10|dix) minutes|numero.{0,30}(?:ne fonctionne plus|n est plus valable|hors service|inactif)|(?:garanti|assure).{0,14}resultat)/.test(
      s,
    )
  )
    return false;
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
