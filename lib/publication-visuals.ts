import { randomUUID } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase-admin";

export class VisualInputError extends Error {}

export async function readVisualRequest(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  if (type.startsWith("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!(file instanceof File) || file.size === 0 || file.size > 4 * 1024 * 1024) {
      throw new VisualInputError("Choisis un fichier image de 4 Mo maximum.");
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const formats = [
      { kind: "png", mime: "image/png", valid: bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) },
      { kind: "jpg", mime: "image/jpeg", valid: bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")) },
    ];
    const format = formats.find(({ valid }) => valid);
    if (!format) throw new VisualInputError("Formats acceptés : PNG ou JPEG.");
    return { instructions: "", image: { bytes, kind: format.kind, mime: format.mime } };
  }
  if (!type.startsWith("application/json") && request.body === null) return { instructions: "", image: null };
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || ("instructions" in body &&
      (typeof body.instructions !== "string" || body.instructions.length > 1500))) {
    throw new VisualInputError("Renseigne au maximum 1 500 caractères pour les instructions du visuel.");
  }
  return { instructions: "instructions" in body ? String(body.instructions).trim() : "", image: null };
}

export async function storePublicationVisual(
  folder: string,
  image: { bytes: Buffer; mime: string; kind: string },
) {
  const path = `${folder}/${randomUUID()}.${image.kind}`;
  const bucket = supabaseAdmin.storage.from("news-visuals");
  const { error } = await bucket.upload(path, image.bytes, { contentType: image.mime, cacheControl: "3600", upsert: false });
  if (error) throw new Error("Impossible d’enregistrer le visuel dans le stockage Office.");
  const { data } = bucket.getPublicUrl(path);
  if (!data.publicUrl) throw new Error("Impossible de récupérer l’URL du visuel.");
  return data.publicUrl;
}

export function visualSubjectDirection(instructions: string) {
  return `
Priorité absolue : faire reconnaître le sujet réel et l’action centrale du texte fourni.
Le secteur de la clientèle, les exemples de métiers et les mots-clés SEO donnent un contexte secondaire. Un artisan cité comme lecteur ou exemple ne justifie pas une scène de chantier ou d’atelier.
Pour un sujet numérique, montre l’action numérique elle-même. Par exemple, pour la maintenance d’un site web, montre une intervention technique sur un site (mise à jour, sauvegarde ou vérification après une correction) avec un support visuel qui la rende identifiable. Un écran peut être central, avec des formes et des repères simples, sans texte lisible ni marque.
Utilise les suggestions de cadrage et de présence humaine seulement si elles renforcent ce sujet. Si elles l’éclipsent, choisis une scène plus pertinente.
${instructions ? `Instructions de Laurent pour le visuel (applique-les avant les suggestions de composition et de style par défaut, tout en restant centré sur le sujet) :\n${instructions}` : ""}
`.trim();
}
