type Maybe = string | null;
export type Dot = {
  entreprise: string;
  ville: Maybe;
  code_postal: Maybe;
  departement: Maybe;
  activite: Maybe;
  activites: string[];
  siren: Maybe;
  siret: Maybe;
  responsable: { prenom: Maybe; nom: Maybe; fonction: Maybe } | null;
  telephone: Maybe;
  email: Maybe;
  presence_site: Maybe;
  site_internet: Maybe;
  google_business: { presence: Maybe; url: Maybe } | null;
  reseaux_sociaux: {
    facebook: Maybe;
    linkedin: Maybe;
    instagram: Maybe;
  } | null;
  date_detection: Maybe;
  besoins: string[] | null;
  priorite: Maybe;
  motif: Maybe;
  sources: { titre: Maybe; url: string }[] | null;
};
export type Preview = {
  item?: Dot;
  error?: string;
  status: "new" | "existing" | "possible" | "duplicate" | "invalid";
  matches: { id: string; label: string; exact: boolean }[];
  related?: number;
  shared?: number;
};
export type Report = {
  created: number;
  attached: number;
  ignored: number;
  skipped: number;
  errors: string[];
  links: { id: string; name: string }[];
};

export function publicLink(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !/^https?:\/\//i.test(value) ||
    /[\s\\<>"]/.test(value)
  )
    return false;
  try {
    const u = new URL(value);
    return (
      !u.username &&
      !u.password &&
      !u.port &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
        u.hostname,
      ) &&
      !/\.(local|internal|localhost|lan|home|invalid|test)$/.test(u.hostname)
    );
  } catch {
    return false;
  }
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error(field + " doit être un objet.");
  return value as Record<string, unknown>;
}

export function parseExport(raw: string) {
  let parsed;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw Error(
      "JSON invalide. Vérifiez les guillemets, virgules et accolades.",
    );
  }
  const doc = object(parsed, "Le document");
  if (doc.source !== "Dot") throw Error("La source attendue est Dot.");
  if (doc.version !== "1.1")
    throw Error("Version incompatible. Utilisez le format Dot 1.1.");
  if (
    !Array.isArray(doc.opportunites) ||
    !doc.opportunites.length ||
    doc.opportunites.length > 100
  )
    throw Error("Le tableau « opportunites » doit contenir 1 à 100 lignes.");
  return doc.opportunites as unknown[];
}

export function validateDot(value: unknown): Dot {
  const d = object(value, "La ligne");
  function check(condition: unknown, field: string) {
    if (!condition) throw Error("Champ invalide ou manquant – " + field);
  }
  function str(v: unknown, field: string, limit = 255) {
    check(
      typeof v === "string" &&
        v.trim() &&
        v.length <= limit &&
        !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff]/u.test(v),
      field,
    );
  }
  function fields(row: Record<string, unknown>, names: string[]) {
    for (const key of names) if (row[key] != null) str(row[key], key);
  }
  function site(p: unknown, url: unknown, field: string) {
    if (p != null)
      check(
        ["oui", "non", "inconnue"].includes(String(p)) && typeof p === "string",
        field,
      );
    if (url != null)
      check(
        p !== "non" && publicLink(url),
        field + " (URL publique HTTP ou HTTPS)",
      );
  }
  str(d.entreprise, "entreprise");
  fields(d, [
    "ville",
    "code_postal",
    "departement",
    "activite",
    "siren",
    "siret",
    "telephone",
    "email",
    "priorite",
    "date_detection",
  ]);
  if (d.motif != null) str(d.motif, "motif", 6000);
  for (const [k, pattern] of Object.entries({
    code_postal: /^\d{5}$/,
    departement: /^(?:\d{2,3}|2[AB])$/,
    siren: /^\d{9}$/,
    siret: /^\d{14}$/,
    email: /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/,
    priorite: /^(haute|moyenne|basse)$/,
    telephone: /^\+?[\d ().-]{6,30}$/,
    date_detection: /^\d{4}-\d\d-\d\d$/,
  }))
    if (d[k] != null) check(pattern.test(String(d[k])), k);
  if (d.telephone)
    check(
      /^\d{6,15}$/.test(String(d.telephone).replace(/\D/g, "")),
      "téléphone",
    );
  if (d.siret && d.siren)
    check(
      String(d.siret).startsWith(String(d.siren)),
      "SIRET incompatible avec le SIREN",
    );
  if (d.date_detection) {
    const date = new Date(String(d.date_detection));
    check(
      Number.isFinite(+date) &&
        date.toISOString().slice(0, 10) === d.date_detection,
      "date_detection",
    );
  }
  check(
    d.ville || d.siret || d.siren || d.email || d.telephone || d.site_internet,
    "commune ou identifiant de rapprochement",
  );
  check(
    Array.isArray(d.activites) &&
      d.activites.length &&
      d.activites.length <= 2 &&
      d.activites.every((a) => a === "web" || a === "radio") &&
      new Set(d.activites).size === d.activites.length,
    "activites (web, radio)",
  );
  if (d.besoins != null) {
    check(Array.isArray(d.besoins) && d.besoins.length <= 50, "besoins");
    for (const b of d.besoins as unknown[]) str(b, "besoins");
  }
  if (d.responsable != null)
    fields(object(d.responsable, "responsable"), ["prenom", "nom", "fonction"]);
  site(d.presence_site, d.site_internet, "site internet");
  if (d.google_business != null) {
    const g = object(d.google_business, "Google Business");
    site(g.presence, g.url, "Google Business");
  }
  if (d.reseaux_sociaux != null) {
    const r = object(d.reseaux_sociaux, "réseaux sociaux");
    for (const k of ["facebook", "instagram", "linkedin"]) site(null, r[k], k);
  }
  if (d.sources != null) {
    check(Array.isArray(d.sources) && d.sources.length <= 50, "sources");
    for (const s of d.sources as unknown[]) {
      const source = object(s, "source");
      if (source.titre != null) str(source.titre, "titre de source", 500);
      check(publicLink(source.url), "URL de source");
    }
  }
  return d as Dot;
}
