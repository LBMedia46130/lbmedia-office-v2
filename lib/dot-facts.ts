// Une confirmation concerne un fait précis, jamais l’ensemble du motif Dot.
export const facts = {
  reprise: "Reprise de l’établissement",
  opening: "Ouverture de l’établissement",
  move: "Déménagement",
  address: "Adresse exacte mentionnée dans le motif",
  tea: "Activité de salon de thé",
  mismatch: "Écart entre les coordonnées publiées",
};
export type Fact = keyof typeof facts;
export const factKeys = Object.keys(facts) as Fact[];
const patterns: Record<Fact, RegExp> = {
  reprise:
    /\brepris(e|es)?\b|changement de proprietaire|nouveau proprietaire|succession/,
  opening:
    /\b(?:re)?ouverture\b|inaugur|venez d ouvrir|avez (?:recemment )?ouvert|nouvel(?:le)? (?:boutique|atelier|etablissement|commerce)|installation recente|nouvellement installe|avez inaugure|venez de lancer/,
  move: /demenag|nouvelle (?:adresse|implantation)|nouveaux locaux|changement d adresse|votre installation|avez emmenage/,
  address:
    /\b\d{1,4} (?:bis |ter )?(?:av(?:enue)?|rue|quai|boulevard|bd|place|chemin|route|allee|impasse)\b/,
  tea: /salon de the/,
  mismatch:
    /(?:numeros?|adresses?|coordonnees).{0,55}(?:different|diverg|incoher|contradic|correspondent pas)|(?:erreur|ecart|incoherence|divergence).{0,45}(?:adresse|numero|coordonnees)|deux numeros/,
};
export function consistentFacts(text: string, d: { confirmed?: Fact[] }) {
  const normalized = text
    .replace(/horaires d[’\x27]ouverture/gi, "horaires")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ");
  return factKeys.every(
    (k) => d.confirmed?.includes(k) || !patterns[k].test(normalized),
  );
}
export function confirmations(input: unknown): Fact[] {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.some((k) => !factKeys.includes(k)))
    throw Error("Confirmation invalide");
  return factKeys.filter((k) => input.includes(k));
}
