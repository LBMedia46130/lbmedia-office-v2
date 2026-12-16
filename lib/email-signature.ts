import { commercialBody, editableCopy, optOut } from "@/lib/commercial-body";

export const SIGNATURE_LOGO_CID = "lbmedia-signature-logo";
export const SIGNATURE_LOGO_FILE = "lbmedia-signature.png";
const name = "Laurent BARRES";
const position = "DIRECTEUR";
const contacts = [
  { label: "TÉLÉPHONE", value: "06.80.06.10.19", href: "tel:0680061019", width: 135 },
  { label: "EMAIL", value: "laurent@lbmedia.fr", href: "mailto:laurent@lbmedia.fr", width: 164 },
  { label: "SITE WEB", value: "www.lbmedia.fr", href: "https://www.lbmedia.fr/", width: 155 },
];
const invitation = "Votre opinion sur LBMedia nous intéresse. Publiez un avis sur notre fiche Google.";
const review = "https://g.page/r/CTKGKOZp_eMFEBM/review";
const palettes = {
  A: { background: "#071722", text: "#FFFFFF", role: "#7F8C96", label: "#6F7C85" },
  B: { background: "#F5F7F9", text: "#142D40", role: "#415868", label: "#455F70" },
};
export type SignatureVariant = keyof typeof palettes;
const font = "Aptos,Calibri,Arial,sans-serif";
const table = 'role="presentation" cellpadding="0" cellspacing="0" border="0"';

const identity = [name, position, ...contacts.map(c => c.value)].join("\n");
const outlook = [name, position, ...contacts.flatMap(c => [c.value, c.label])].join("\n");
// Signature client conservée pour les anciens messages et un usage hors prospection.
const textSignature = [identity, "", invitation, review].join("\n");

// Ne retirer que des blocs complets connus en fin de message, jamais une citation.
function withoutSignature(raw: string) {
  let body = editableCopy(raw);
  const normalize = (s: string) => s.replace(/\s+/g, " ").toUpperCase()
    .replace("TÉLÉPHONE", "TELEPHONE");
  while (body) {
    const start = body.lastIndexOf(name);
    if (start < 0 || (start && body[start - 1] !== "\n")) break;
    const tail = normalize(body.slice(start));
    if (![identity, outlook, textSignature, [outlook, invitation, review].join("\n")]
      .some(signature => normalize(signature) === tail)) break;
    body = body.slice(0, start).trimEnd();
  }
  return body;
}

function signatureHtml(variant: SignatureVariant, preview: boolean, audience: "commercial" | "client") {
  const p = palettes[variant];
  const src = preview ? "/brand/" + SIGNATURE_LOGO_FILE : "cid:" + SIGNATURE_LOGO_CID;
  // Les cellules conditionnelles donnent une largeur fixe à Outlook classique.
  const columns = contacts.map(c => `
    <!--[if mso]><td width="${c.width}" valign="top"><![endif]-->
    <div style="display:inline-block;width:${c.width}px;max-width:100%;vertical-align:top;padding-top:12px">
      <table ${table}><tr><td style="border-left:3px solid #20A8E6;padding:0 0 0 10px;font-family:${font};font-size:12px;line-height:16px">
        <a href="${c.href}" target="_blank" rel="noopener noreferrer" style="color:${p.text};text-decoration:none">${c.value}</a>
        <div style="font-size:9.33px;line-height:14px;letter-spacing:1.6px;color:${p.label}">${c.label}</div>
      </td></tr></table>
    </div>
    <!--[if mso]></td><![endif]-->`).join("");
  const card = `
    <!--[if mso]><table ${table} width="520"><tr><td><![endif]-->
    <table ${table} width="100%" style="table-layout:fixed;width:100%;max-width:520px;border-collapse:collapse">
      <tr><td bgcolor="${p.background}" style="background-color:${p.background};padding:17px 22px 12px;font-size:0">
        <!--[if mso]><table ${table}><tr><td width="147" valign="top"><![endif]-->
          <div style="width:147px;max-width:100%;display:inline-block;vertical-align:top"><img src="${src}" width="132" height="49" alt="LBMedia" style="display:block;width:132px;max-width:100%;height:auto;border:0"></div>
          <!--[if mso]></td><td valign="top"><![endif]-->
          <div style="display:inline-block;max-width:100%;vertical-align:top;padding-top:2px;font-family:${font};color:${p.text};overflow-wrap:anywhere">
            <div style="font-size:17.33px;font-weight:bold;letter-spacing:.33px;line-height:20px">${name}</div>
            <div style="color:${p.role};font-size:10px;line-height:18px;letter-spacing:2px">${position}</div>
          </div>
        <!--[if mso]></td></tr></table><![endif]-->
      </td></tr>
      <tr><td bgcolor="${p.background}" style="background-color:${p.background};padding:1px 22px 18px;font-size:0;text-align:left">
        <!--[if mso]><table ${table}><tr><![endif]-->${columns}<!--[if mso]></tr></table><![endif]-->
      </td></tr>
    </table>
    <!--[if mso]></td></tr></table><![endif]-->
    `;
  if (audience === "commercial") return card;
  return card + `<div style="margin-top:16px;font:bold italic 14.67px/20px Calibri,Arial,sans-serif;color:#1e293b">
      ${invitation}<br><a href="${review}" target="_blank" rel="noopener noreferrer" style="color:#0563C1;text-decoration:underline;overflow-wrap:anywhere">${review}</a>
    </div>`;
}

function escapeBody(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

export function composeCommercialEmail(raw: string, context: "preview" | "smtp", variant: SignatureVariant = "B") {
  const copy = withoutSignature(raw);
  // Les historiques conservent le corps sans carte, comme avant.
  const body = commercialBody(copy);
  if (!body) return { body, text: "", fragment: "", html: "" };
  const closing = /^(?:(?:bien |très )?(?:cordialement|amicalement|respectueusement)|(?:bien )?à (?:vous|toi|bientôt|très bientôt)|(?:très )?bonne (?:journée|soirée|semaine|fin de .+)|(?:mes |avec mes )?(?:meilleures )?salutations.*|au plaisir.*|merci(?: à vous| par avance| d’avance)?|je vous prie d.agréer.*)[,.! ]*$/iu;
  const lastLine = copy.split("\n").at(-1)?.trim() ?? "";
  const message = closing.test(lastLine) ? copy : copy + "\n\nBien cordialement,";
  const lines = message.split(/\r?\n/).map(line => line.trim()
    ? `<div style="margin:0 0 10px">${escapeBody(line)}</div>`
    : '<div style="height:12px"></div>').join("");
  const fragment = `<div style="font:15px/1.65 Arial,Helvetica,sans-serif;color:#1e293b;overflow-wrap:anywhere;text-align:left">
    ${lines}<div style="height:16px"></div>${signatureHtml(variant, context === "preview", "commercial")}
    <div style="padding-top:20px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;color:#374151;background-color:#ffffff">${optOut}</div>
  </div>`;
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
    <body style="margin:0;padding:0;background:#ffffff"><div style="max-width:640px;padding:24px">${fragment}</div></body></html>`;
  return { body, fragment, html, text: [message, identity, optOut].join("\n\n") };
}
