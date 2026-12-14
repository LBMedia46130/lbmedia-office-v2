import { createHash } from "node:crypto";
import { validateDot, type Dot, type Preview, type Report } from "@/lib/dot";

type Identity = {
  name: string;
  legal_name?: string;
  city: string | null;
  siren: string | null;
  siret: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  contacts?: { email: string; phone: string; mobile: string }[];
};
export type Snapshot = {
  companies: (Identity & { id: string })[];
  imported: string[];
  revision: string;
};
type Row = Preview & { key?: string };
const clean = (s?: string | null) => s?.trim().toLowerCase() || "";
const norm = (s?: string | null) =>
  clean(s)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/œ/g, "oe")
    .replace(/[^\p{L}\p{N}]/gu, "");
const digits = (s?: string | null) => clean(s).replace(/\D/g, "");
const phone = (s?: string | null) =>
  digits(s).replace(/^(?:00)?330?(\d{9})$/, "0$1");
function domain(s: string | null) {
  try {
    return s
      ? new URL(s.includes("://") ? s : "https://" + s).hostname.replace(
          /^www\./,
          "",
        )
      : "";
  } catch {
    return "";
  }
}
function identity(d: Dot): Identity {
  return {
    name: d.entreprise,
    city: d.ville,
    siren: d.siren,
    siret: d.siret,
    email: d.email,
    phone: d.telephone,
    website: d.site_internet,
  };
}
function reasons(a: Identity, b: Identity) {
  const found = [];
  const contacts = b.contacts || [];
  const siren = digits(a.siren || a.siret).slice(0, 9);
  if (digits(a.siret) && digits(a.siret) === digits(b.siret))
    found.push("SIRET");
  else if (siren && siren === digits(b.siren || b.siret).slice(0, 9))
    found.push("SIREN");
  if (
    clean(a.email) &&
    [b.email, ...contacts.map((c) => c.email)].some(
      (e) => clean(e) === clean(a.email),
    )
  )
    found.push("e-mail");
  if (
    phone(a.phone) &&
    [b.phone, ...contacts.flatMap((c) => [c.phone, c.mobile])].some(
      (p) => phone(p) === phone(a.phone),
    )
  )
    found.push("téléphone");
  if (
    norm(a.name) &&
    [norm(b.name), norm(b.legal_name)].includes(norm(a.name)) &&
    norm(a.city) &&
    norm(a.city) === norm(b.city)
  )
    found.push("nom et commune");
  if (domain(a.website) && domain(a.website) === domain(b.website))
    found.push("site");
  return found;
}

// Ordre des champs et des listes sans incidence sur l'identité de la veille.
function fingerprint(d: Dot) {
  function canonical(v: unknown, depth = 0): string {
    if (depth > 10) throw Error("Structure JSON trop profonde.");
    if (Array.isArray(v))
      return (
        "[" +
        v
          .map((x) => canonical(x, depth + 1))
          .sort()
          .join(",") +
        "]"
      );
    if (v && typeof v === "object")
      return (
        "{" +
        Object.keys(v)
          .sort()
          .map(
            (k) =>
              JSON.stringify(k) +
              ":" +
              canonical((v as Record<string, unknown>)[k], depth + 1),
          )
          .join(",") +
        "}"
      );
    return JSON.stringify(typeof v === "string" ? v.trim() : v);
  }
  return createHash("sha256").update(canonical(d)).digest("hex");
}

export function preview(items: unknown[], db: Snapshot) {
  const seen = new Set(db.imported);
  const rows: Row[] = [];
  for (const value of items) {
    try {
      const item = validateDot(value);
      const key = fingerprint(item);
      if (seen.has(key)) {
        rows.push({
          item,
          key,
          status: "duplicate",
          matches: [],
          error: db.imported.includes(key)
            ? undefined
            : "Répétition dans ce fichier.",
        });
        continue;
      }
      seen.add(key);
      const a = identity(item);
      const matches = db.companies.flatMap((c) => {
        const why = reasons(a, c);
        if (!why.length) return [];
        return [
          {
            id: c.id,
            exact: why.includes("SIRET"),
            label: [c.name, c.city, c.siret, why.join(", ")]
              .filter(Boolean)
              .join(" · "),
          },
        ];
      });
      const prior = rows.findIndex(
        (r) =>
          r.item &&
          r.status !== "duplicate" &&
          reasons(a, identity(r.item)).length,
      );
      const related = prior < 0 ? undefined : prior + 1;
      const status =
        matches.length === 1 && matches[0].exact
          ? "existing"
          : matches.length || related
            ? "possible"
            : "new";
      // Une seule fiche racine, sans conflit d’établissement ni de registre.
      const candidates = rows.flatMap((r, i) => {
        const b = r.item;
        if (matches.length || r.status !== "new" || !b) return [];
        const same =
          item.siret || b.siret
            ? item.siret === b.siret
            : reasons(a, identity(b)).includes("nom et commune") &&
              (!item.code_postal ||
                !b.code_postal ||
                item.code_postal === b.code_postal);
        const s1 = (item.siret || item.siren)?.slice(0, 9);
        const s2 = (b.siret || b.siren)?.slice(0, 9);
        return same && s1 === s2 ? [i + 1] : [];
      });
      const shared = candidates.length === 1 ? candidates[0] : undefined;
      rows.push({ item, key, status, matches, related, shared });
    } catch (e) {
      const name =
        value &&
        typeof value === "object" &&
        "entreprise" in value &&
        typeof value.entreprise === "string"
          ? value.entreprise.slice(0, 100)
          : "";
      rows.push({
        status: "invalid",
        matches: [],
        error:
          (name ? name + " · " : "") +
          (e instanceof Error ? e.message : "Ligne invalide."),
      });
    }
  }
  return rows;
}

export function plan(rows: Row[], choices: Record<string, unknown>) {
  const report: Report = {
    created: 0,
    attached: 0,
    ignored: 0,
    skipped: 0,
    errors: [],
    links: [],
  };
  const batch: {
    index: number;
    key: string;
    item: Dot;
    target: string | null;
    parent?: number;
  }[] = [];
  rows.forEach((row, index) => {
    const choice = choices[index];
    const fail = (why: string) =>
      report.errors.push("Ligne " + (index + 1) + " – " + why);
    if (row.status === "duplicate") {
      report.ignored++;
      return;
    }
    if (!row.item || !row.key) {
      fail(row.error || "Données invalides.");
      return;
    }
    if (choice === undefined) {
      report.skipped++;
      return;
    }
    if (row.shared && choice === "line:" + row.shared) {
      const parent = row.shared - 1;
      if (
        !batch.some(
          (b) => b.index === parent && !b.target && b.parent === undefined,
        )
      ) {
        fail(
          "Sélectionnez aussi la ligne " +
            row.shared +
            " ou relancez l’analyse.",
        );
        return;
      }
      batch.push({ index, key: row.key, item: row.item, target: null, parent });
      return;
    }
    if (choice === "create" || choice === "distinct") {
      if (
        (choice === "create" && row.status !== "new") ||
        (choice === "distinct" && row.status !== "possible") ||
        row.matches.some((m) => m.exact)
      ) {
        fail("Rapprochement modifié. Relancez l’analyse.");
        return;
      }
      const item = row.item;
      if (
        batch.some(
          (b) =>
            !b.target &&
            !(
              choice === "distinct" &&
              item.siret &&
              b.item.siret &&
              item.siret !== b.item.siret
            ) &&
            reasons(identity(item), identity(b.item)).length,
        )
      ) {
        fail(
          "Fiche similaire dans la sélection. Relancez l’analyse pour confirmer le rattachement.",
        );
        return;
      }
    } else if (
      typeof choice !== "string" ||
      !row.matches.some((m) => m.id === choice)
    ) {
      fail("Rattachement à confirmer après une nouvelle analyse.");
      return;
    }
    batch.push({
      index,
      key: row.key,
      item: row.item,
      target: choice === "create" || choice === "distinct" ? null : choice,
    });
  });
  return { batch, report };
}
