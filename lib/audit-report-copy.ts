export const noticeCopy = {
  detected_with_content: {
    finding: "Des mentions légales contenant des informations identifiables ont été repérées. Leur exactitude reste à vérifier.",
    action: "",
  },
  detected_insufficient: {
    finding: "Les mentions légales repérées semblent incomplètes. Les informations visibles ne permettent pas de bien identifier qui publie ou héberge le site.",
    action: "Relire les mentions légales et compléter si nécessaire les informations sur l’éditeur et l’hébergeur.",
  },
  not_detected: {
    finding: "Nous n’avons pas repéré de mentions légales accessibles dans les pages analysées. Un visiteur peut avoir du mal à savoir qui publie le site.",
    action: "Vérifier la présence des mentions légales et prévoir un lien clair en pied de page pour faciliter leur consultation.",
  },
  unverified: {
    finding: "L’exploration n’a pas permis de vérifier les mentions légales. Leur présence reste à confirmer directement sur le site.",
    action: "",
  },
};

// Le périmètre du contrôle reste lisible dans le champ historique des limites.
export const scope = "Le repérage des mentions légales se limite aux pages accessibles et ne vaut pas avis juridique.";

export function reportScope(audit: { limitations?: string[] | null }) {
  return audit.limitations?.find(item => item.startsWith(scope));
}

// La page devient sujet. Ne pas réutiliser la préposition qui introduisait le complément.
function pageSubject(page: string) {
  return page.replace(/^la page des /i, "la page consacrée aux ")
    .replace(/^la page du /i, "la page consacrée au ")
    .replace(/^la page de la /i, "la page consacrée à la ")
    .replace(/^la page de l[’']/i, "la page consacrée à l’")
    .replace(/^./, letter => letter.toUpperCase());
}

function presentation(subject: string) {
  if (/^les /i.test(subject)) return subject.replace(/^les /i, "des ");
  if (/^le /i.test(subject)) return subject.replace(/^le /i, "du ");
  if (/^l[’']/i.test(subject)) return "de " + subject;
  if (/^(?:un|une) /i.test(subject)) return "d’" + subject;
  if (/^(?:la|nos|vos|ses|votre|notre|ces|ce|cette) /i.test(subject)) return "de " + subject;
  return null;
}

function describePages(text: string) {
  return text
    .replace(/^La m[eé]ta[ -]description de (la page(?: [^.,;!?]+?)?) est (?:vide|absente|manquante)(?=[.!?]|$)/i,
      (_, page) => pageSubject(page) + " ne comporte pas de description destinée aux moteurs de recherche")
    .replace(/^Les m[eé]ta[ -]descriptions des pages( [^.,;!?]+?)? sont (?:vides|absentes|manquantes)(?=[.!?]|$)/i,
      (_, detail) => "Les pages" + (detail ?? "") + " ne comportent pas de description destinée aux moteurs de recherche")
    .replace(/^Décrire ([^.,;!?]+?) dans la m[eé]ta[ -]description( pour aider les internautes à choisir le bon résultat)?(?=[.!?]|$| pour | afin )/i,
      (_, subject, goal) => {
        const complement = presentation(subject);
        const action = complement ? "Rédiger une courte présentation " + complement : "Présenter brièvement " + subject;
        return action + (goal
          ? " afin de donner aux internautes envie de découvrir cette page depuis les résultats de recherche"
          : " dans les résultats de recherche");
      });
}

export function clientText(value: string) {
  // Uniquement des tournures connues. Conserver intégralement les autres formulations.
  return value.split(/(<code\b[^>]*>[\s\S]*?<\/code>|<pre\b[^>]*>[\s\S]*?<\/pre>|(?<!\w)'[^'\n]+'|‘[^’]*’|```[\s\S]*?```|`[^`]*`|«[^»]*»|"[^"]*"|“[^”]*”|<[^>]+>|\S*(?:\/|@|_|=|\.[a-z]{2,}\b)\S*)/gi)
    .map((part, index) => index % 2 ? part : describePages(part)
      .replace(/^(Le|Un) CTA de contact (?:figure|est) uniquement dans le footer(?=\.|$)/g, "Seul le pied de page propose un bouton de contact. Un visiteur pressé risque de le manquer")
      .replace(/\bAbsence de CTA above the fold\b/g, "Aucune invitation à agir repérée dans la partie visible avant défilement")
      .replace(/\bfaible optimisation UX mobile\b/g, "confort de navigation à vérifier sur smartphone")
      .replace(/\bdans le footer\b/g, "en pied de page")
      .replace(/\bdans le header\b/g, "en haut de page")
      .replace(/\b(le|un|du|au) CTA de contact\b/gi, "$1 bouton de contact")
      .replace(/\b(le|un|du|au) CTA\b/gi, "$1 bouton d’action")
      .replace(/\b(les|des|aux) CTAs?\b/gi, "$1 boutons d’action")
      .replace(/\b(la|une|cette|chaque|sa) m[eé]ta[ -]description\b/gi, "$1 description destinée aux moteurs de recherche")
      .replace(/\b(les|des|aux|ces|leurs) m[eé]ta[ -]descriptions\b/gi, "$1 descriptions destinées aux moteurs de recherche")
      .replace(/\b(les|des|aux|ces) landing pages\b/gi, "$1 pages de destination")
      .replace(/\b(la|une) landing page\b/gi, "$1 page de destination")
      .replace(/\b(les|des) backlinks\b/gi, "$1 liens provenant d’autres sites")
      .replace(/\b(les|des) leads\b/g, "$1 prospects")
      .replace(/\b(le|un) tracking des clics\b/gi, "$1 suivi des clics")
      .replace(/\b(le|un) site responsive\b/gi, "$1 site adapté aux ordinateurs, tablettes et smartphones")
      .replace(/\b(la|une) hero section\b/gi, "$1 zone de présentation en haut de page")
      .replace(/\b(le|un|du|au) call to action\b/gi, "$1 bouton d’action")
      .replace(/\b(les|des|aux) calls? to action\b/gi, "$1 boutons d’action")
      .replace(/\b(le|un|au|du) footer\b/gi, "$1 pied de page")
      .replace(/\b(le|un|au|du) header\b/gi, "$1 haut de page")
      .replace(/\b(les|des) headings\b/g, "$1 titres et sous-titres")
      .replace(/\b(les|des) Core Web Vitals\b/gi, "$1 indicateurs de performance et de confort de navigation")
      .replace(/(?<![\p{L}])(de |à )l[’'](internal linking|alt text)\b/giu, (_, prep, term) => {
        const article = prep.toLowerCase() === "de " ? "du" : "au";
        return (prep[0] === prep[0].toUpperCase() ? article[0].toUpperCase() + article.slice(1) : article)
          + (term.toLowerCase() === "alt text" ? " texte alternatif des images" : " maillage entre les pages");
      })
      .replace(/\bl[’']internal linking\b/g, "le maillage entre les pages")
      .replace(/\bl[’']alt text\b/g, "le texte alternatif des images")
      .replace(/\bl[’']UI\b/g, "l’interface")
      .replace(/\bl[’']UX mobile\b/g, "l’expérience de navigation sur smartphone")
      .replace(/\bl[’']UX\b/g, "l’expérience utilisateur")
      .replace(/\babove the fold\b/g, "dans la partie visible avant de faire défiler la page")
    ).join("");
}

export const reportIntro = "Le référencement (SEO) aide les internautes à trouver vos pages dans les moteurs de recherche. Le référencement local concerne les recherches liées à une ville ou à une région.";
export const reportGeo = "L’indicateur GEO / IA estime si les assistants d’intelligence artificielle peuvent comprendre votre activité à partir du site. Il ne mesure pas la fréquence à laquelle ils citent votre entreprise.";
export const reportNext = "LBMedia peut vous aider à choisir les premières actions selon votre objectif, par exemple faciliter les demandes de devis ou mieux présenter vos services dans votre secteur.";
