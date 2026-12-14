import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { parseExport } from "@/lib/dot";
import { plan, preview } from "@/lib/dot-import";

function failure(message: string, status = 400) {
  return Response.json({ message }, { status });
}

export async function POST(request: Request) {
  const allowed = process.env.OFFICE_ALLOWED_USER_ID;
  const jar = await cookies();
  const auth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: { getAll: () => jar.getAll(), setAll() {} },
    },
  );
  const {
    data: { user },
    error,
  } = await auth.auth.getUser();
  if (!allowed || error || user?.id !== allowed)
    return failure("Accès refusé.", 403);
  if (
    request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return failure("Requête refusée.", 403);

  const reader = request.body?.getReader();
  if (!reader) return failure("Document vide.");
  const chunks: Buffer[] = [];
  let size = 0;
  let body;
  let items;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2_500_000) {
        await reader.cancel();
        return failure("Document trop volumineux.", 413);
      }
      chunks.push(Buffer.from(value));
    }
    body = JSON.parse(Buffer.concat(chunks).toString());
    if (
      typeof body?.raw !== "string" ||
      Buffer.byteLength(body.raw) > 1_000_000
    )
      return failure("Le JSON doit faire au maximum 1 Mo.");
    items = parseExport(body.raw);
  } catch (e) {
    return failure(
      e instanceof Error && !(e instanceof SyntaxError)
        ? e.message
        : "JSON invalide.",
    );
  }
  const { data, error: readError } = await supabaseAdmin.rpc("dot_snapshot");
  if (readError || !data)
    return failure(
      "Analyse indisponible. Vérifiez la migration Dot et la connexion.",
      503,
    );
  const rows = preview(items, data);
  const readOnly = process.env.VERCEL_ENV === "preview";
  if (body.action === "preview") return Response.json({ rows, readOnly });
  if (readOnly) return failure("Prévisualisation en lecture seule.", 403);
  if (
    body.action !== "import" ||
    !body.choices ||
    typeof body.choices !== "object" ||
    Array.isArray(body.choices)
  )
    return failure("Sélection invalide.");
  const { batch, report } = plan(rows, body.choices);
  if (batch.length) {
    const { data: results, error: writeError } = await supabaseAdmin.rpc(
      "dot_import",
      {
        p_revision: data.revision,
        p_batch: batch,
      },
    );
    if (
      writeError ||
      !Array.isArray(results) ||
      results.length !== batch.length
    )
      return failure(
        "Résultat incertain. Relancez l’analyse pour vérifier les lignes enregistrées.",
        503,
      );
    for (const { index, status, id } of results) {
      if (status === "duplicate") report.ignored++;
      else if (status === "created" || status === "attached") {
        if (status === "created") report.created++;
        else report.attached++;
        report.links.push({ id, name: rows[index].item!.entreprise });
        revalidatePath("/companies/" + id);
      } else {
        const reason =
          status === "stale"
            ? "Fiches modifiées. Relancez l’analyse."
            : status === "conflict"
              ? "Conflit avec une fiche existante."
              : "Enregistrement impossible, ligne annulée.";
        report.errors.push("Ligne " + (index + 1) + " – " + reason);
      }
    }
    revalidatePath("/companies");
    revalidatePath("/companies/prospection");
  }
  return Response.json({ report });
}
