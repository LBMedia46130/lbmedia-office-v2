import { consistentFacts, confirmations, type Fact } from "@/lib/dot-facts";
import type { CommercialRecommendationType } from "@/lib/website-audits";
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
    type?: CommercialRecommendationType;
    summary: string;
    priorities: string[];
    recommendation: string;
  } | null;
  dot: Dot;
};
export function plain(s: string) {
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
  const trade = plain([d.activite, c.sector, c.audience].filter(Boolean).join(" "));
  const needs = d.besoins ?? [];
  const pick = (n: number, why: string) => ({ approach: approaches[n], why });
  if (/liberal|avocat|medecin|dentiste|infirmi|kinesither|architecte|notaire|expert.comptable|pharmac|psychologue|sante/.test(trade))
    return pick(2, "Vérifier les règles de communication de la profession avant toute action de visibilité locale.");

  const web = d.activites.includes("web");
  const radio = d.activites.includes("radio");
  const professional = /industrie|industriel|b2b|interentreprise|grossiste|professionnels exclusivement|uniquement aux professionnels/.test(trade);
  // Hors Lot, comme dans le Lot, ne retenir la radio que sur signal explicite.
  const signal = plain([d.motif, ...needs].join(" ").replaceAll("_", " "));
  const campaign = /\b(?:ouverture|reprise|inauguration|lancement|anniversaire|promotion|operation commerciale|evenement|notoriete|campagne radio|publicite radio|spot radio)\b/.test(
    signal.replace(/horaires d ouverture|(?:aucune?|sans|pas de) (?:campagne radio|evenement|promotion|ouverture|reprise)/g, ""),
  );
  if (!web)
    return radio && !professional
      ? pick(3, "Dot cible uniquement la radio. Vérifier la clientèle et la couverture locale.")
      : pick(5, "Vérifier la cible professionnelle et le canal adapté avant de proposer une campagne.");

  const existing = c.presence === "oui";
  const redesign = existing && (needs.includes("refonte_site") ||
    c.audit?.type === "redesign" || c.audit?.type === "new_website");
  const creation = !existing && (c.presence === "non" || needs.includes("creation_site") ||
    /(?:^|[.;:] )(?:projet|besoin|demande) de creation (?:d un |de )?site\b/.test(signal));
  const seo = needs.includes("seo_local");
  if (radio && campaign && !professional) {
    if (creation || redesign || seo)
      return pick(4, "Associer la campagne radio signalée à " +
        (creation ? "la création du site." : redesign ? "la modernisation du site." : "la visibilité locale recherchée."));
    return pick(3, c.audit?.strong
      ? "Diagnostic favorable à revérifier. La radio peut soutenir la campagne locale."
      : "Une campagne radio est signalée. Vérifier la couverture avant de la proposer.");
  }
  if (creation)
    return pick(0, c.presence === "non"
      ? "Absence de site confirmée. Présenter l’activité et faciliter les demandes."
      : "Besoin de création signalé. Vérifier la présence d’un site.");
  if (redesign)
    return pick(1, "Site identifié. Vérifier les priorités de modernisation signalées.");
  if (seo)
    return pick(2, "Référencement local signalé. Vérifier si le besoin dépasse une mise à jour des coordonnées.");
  return pick(5, existing
    ? "Site identifié. Préciser le besoin avant de proposer une intervention."
    : "Préciser le besoin et vérifier la présence d’un site.");
}
export function orientation(c: CommercialContext): Approach {
  return recommendation(c).approach;
}

// Une exclusion vise l’objet d’une consigne, jamais un fait comme « aucun site identifié ».
function excludes(text: string, target: string) {
  const verbs = "proposer|evoquer|mentionner|parler|offrir|inclure|ajouter|presenter|suggerer|faire|mettre en avant";
  const imperative = "propose[rz]?|evoque[rz]?|mentionne[rz]?|parle[rz]?|offre[z]?|inclu[sez]+|ajoute[rz]?|presente[rz]?|suggere[rz]?";
  const remove = "evit(?:e|er|ez)|exclu(?:re|s|ez)|retir(?:e|er|ez)|supprim(?:e|er|ez)";
  const order = String.raw`(?:\b(?:pas|jamais|plus) (?:${verbs})|(?:^|[.,;:!] *)(?:ne |n )?(?:${imperative}) (?:pas|jamais|plus)|\b(?:${remove}))`;
  const article = String.raw`(?:(?:de|d|du|un|une|le|la|l|les|des|ce|cet|cette|toute?|aucune?|premiere?|nouveau|nouvelle|votre|notre) )*`;
  const object = article + "(?:" + target + ")\\b";
  return new RegExp(String.raw`${order} ${object}`).test(text) ||
    new RegExp(String.raw`(?:^|[.,;:!] *)(?:sans|pas de|aucune?) ${object}(?: gratuite?| gratuitement| visuelle?)?(?:[.,;:!]|$)`).test(text);
}

// Ne changer la prestation que sur une demande directe, sans réinterpréter un récit.
function explicitApproach(text: string, selected: Approach) {
  const request = text.match(/(?:^|[.!?;:] )(?:propos(?:e|er|ez)|privilegi(?:e|er|ez)|mets en avant) (?:plutot |uniquement )?(?:(?:le|la|une?|du|de|d|l) )*(creation (?:d un |de )?site|refonte|modernisation|referencement|seo|campagne radio)\b/);
  if (!request || (selected === approaches[4] && !/uniquement|plutot/.test(request[0])))
    return selected;
  if (request[1].startsWith("creation")) return approaches[0];
  if (/refonte|modernisation/.test(request[1])) return approaches[1];
  if (request[1] === "campagne radio") return approaches[3];
  return approaches[2];
}

export function channels(d: Draft) {
  const text = plain(d.instructions.replace(/\n/g, ";"));
  const approach = explicitApproach(text, d.orientation);
  const onlyRadio = /\b(?:uniquement|seulement|exclusivement) (?:une campagne (?:publicitaire )?|la |de la )?radio\b|\bradio (?:seule|uniquement|exclusivement)\b/.test(text);
  const onlyWeb = /\b(?:uniquement|seulement|exclusivement) (?:le )?web\b|\bweb (?:seul|uniquement|exclusivement)\b/.test(text);
  const noRadio = excludes(text, "(?:(?:campagne|prestation|communication|publicite|spot) (?:publicitaire )?)?radio");
  const noWeb = excludes(text, "(?:(?:prestation|communication|offre|service) )?(?:web|numerique|digital)|(?:creation (?:d un |de )?)?site(?: internet| web)?(?! marchand)");
  const radio = !onlyWeb && !noRadio && (onlyRadio ||
    approach === approaches[3] || approach === approaches[4] ||
    (approach === approaches[5] && /\b(?:inclure|ajouter|proposer|mentionner|associer|avec) (?:la |une campagne )?radio\b/.test(text)));
  const web = !onlyRadio && !noWeb && (onlyWeb || approach !== approaches[3]);
  const projection = web && approach === approaches[0] &&
    !excludes(text, "(?:offre (?:de |d une )?)?(?:projection|maquette|proposition graphique)");
  return { web, radio, projection, approach };
}

export function briefIssue(s: string, d: Draft) {
  const { web, radio, projection } = channels(d);
  if (!radio && /\b(?:radio\w*|ondes|spot[s]? publicitaire[s]?)\b/.test(s))
    return "La radio est exclue par l’approche ou les instructions. Retirez la mention radio ou modifiez le choix.";
  if (!web && /\b(?:site|web|internet|numerique|digital|seo|referencement|google|en ligne|reseaux sociaux)\b/.test(s))
    return "Le Web est exclu par l’approche ou les instructions. Retirez la mention Web ou modifiez le choix.";
  if (/\b(?:boutique en ligne|e-commerce|site marchand)\b/.test(s) &&
      excludes(plain(d.instructions), "boutique en ligne|e-commerce|site marchand"))
    return "La vente en ligne est exclue par vos instructions.";
  if (/(?:refonte|modernis)/.test(s) && excludes(plain(d.instructions), "refonte|modernisation"))
    return "La refonte est exclue par vos instructions.";
  if (/\b(?:seo|referencement)\b/.test(s) && excludes(plain(d.instructions), "referencement|seo"))
    return "Le référencement est exclu par vos instructions.";
  if (!projection && /\b(?:projection|maquette|proposition graphique)\b/.test(s))
    return "La projection graphique ne fait pas partie de cette approche ou a été écartée dans vos instructions.";
  return null;
}
export function followsBrief(text: string, d: Draft) {
  return !briefIssue(plain(text), d);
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
  manualSubject?: boolean;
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
    manualSubject: !!subject && d.manualSubject !== false,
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
function publicIssue(s: string, site: CommercialContext["presence"]) {
  if (/€|\beuros?\b|\b(?:remise|reduction)\b|budget (disponible|estime)|\b\d+ ?(?:eur\b|%)|(?:tarif|prix|forfait) (?:de |a )?\d/.test(s))
    return "Retirez les prix, remises ou estimations de budget du message.";
  if (/\b(?:presse|mairie|dot|veille|ia|chatgpt|openai)\b|la depeche|centre presse|penelope|intelligence artificielle|instructions? internes?|(?:lu|vu|repere|decouvert|appris|remarque) (?:\w+ ){0,6}(?:publication|article|annonce|facebook|instagram|linkedin|journal|fiche|google)|(?:consult|parcour)\w* (?:\w+ ){0,5}(?:fiche|page|profil|google|site)|(?:avons|ai) identifie votre|selon (?:la|le|votre)/.test(s))
    return "Retirez la référence à une source, une recherche ou un outil interne.";
  if (/(?:j ai|je suis) (?:deja )?(?:venu|passe|visite|rencontre)|comme convenu/.test(s))
    return "Retirez la mention d’une visite ou d’un accord antérieur non vérifié.";
  if (/(?:10|dix) minutes/.test(s))
    return "Proposez un échange sans durée imposée.";
  if (/numero.{0,30}(?:ne fonctionne plus|n est plus valable|hors service|inactif)|ancien numero.{0,50}(inactif|plus|marche pas|service|obsolete)/.test(s))
    return "Ne présentez pas un numéro de téléphone comme inactif.";
  if (/(?:garanti|assure).{0,14}resultat/.test(s))
    return "Retirez la promesse de résultat.";
  if (site !== "non" && /(sans |aucun |pas (encore )?(de |un |d un |votre )?|absence (de |d un )?|manque (de |d un )?|ni |depourvu.{0,6} |n avez (toujours )?pas (de |encore de )?)(propre )?site\b|site.{0,28}(inexistant|absent|n existe pas)|premier site\b|(?:pas pu|pas) (?:identifier|trouver|repere|identifie|trouve) (?:de |votre )?site\b/.test(s))
    return "L’absence de site n’est pas confirmée. Proposez votre prestation sans affirmer qu’il n’y a pas de site.";
  if (/\bsite(?: internet| web)?(?: complet)? (?:est |sera |serait |entierement )?(?:gratuit|offert)\b|(?:creer|realiser|developper|concevoir|offrir) gratuitement (?:un |le |votre )?(?:futur )?site\b|(?:creation|realisation|conception) (?:gratuite (?:de|d un|du) (?:votre )?site|(?:de|d un|du) (?:votre )?site(?: internet| web)? (?:est |sera |serait )?(?:gratuite|offerte))\b|(?:creer|realiser|developper|concevoir) (?:un |le |votre )?site(?: internet| web)? gratuitement\b/.test(s))
    return "Seule la projection visuelle peut être offerte. Retirez la gratuité du site complet.";
  if (/\b(?:projection|maquette|proposition graphique)\b/.test(s) &&
      /(?:ci[- ]joint|piece jointe|en annexe|voici (?:le lien|la maquette|la projection)|https?:|(?:j ai|deja) (?:deja )?(?:prepare|realise|cree|concu)|(?:maquette|projection) (?:est )?(?:jointe|prete|disponible)|(?:sous|dans|en) \d+ (?:h|jours?)|(?:des |pour )?demain|revisions illimitees|a condition de signer|sous reserve de (?:signature|commande)|rendez-vous (?:obligatoire|indispensable))/.test(s))
    return "Proposez une intention graphique à venir, sans annoncer de pièce jointe, lien, délai ou engagement.";
  return null;
}

export function publicCopyAllowed(text: string, site: CommercialContext["presence"]) {
  return !publicIssue(plain(text), site);
}

export function copyIssue(text: string, site: CommercialContext["presence"], d: Draft) {
  if (!consistentFacts(text, d))
    return "Un fait n’est pas confirmé. Vérifiez les faits cochés ou retirez l’événement du message.";
  const s = plain(text);
  return publicIssue(s, site) ?? briefIssue(s, d);
}
