import { NextRequest, NextResponse } from "next/server";
import { officeUser } from "@/lib/office-sales-user";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { validId, type AuditRun } from "@/lib/audit-run";
import { auditRecord } from "@/lib/audit-record";
import { POST as analyze } from "@/app/api/audit/route";

// Le bail PostgreSQL de 90 s doit toujours dépasser cette durée maximale.
export const maxDuration = 60;
type Context = { params: Promise<{ id: string }> };
type Action = "reserve" | "read" | "saving" | "fail" | "finish";

async function transition(
  company: string,
  action: Action,
  id?: string,
  url?: string,
  result?: object,
) {
  const { data, error } = await supabaseAdmin.rpc("website_audit_run", {
    p_company: company,
    p_action: action,
    p_id: id,
    p_url: url,
    p_result: result,
  });
  if (error || !data) throw new Error("Suivi de l’analyse indisponible.");
  return data as { acquired: boolean; run: AuditRun | null };
}

function reply(run: AuditRun | null, status = 200, message?: string) {
  return NextResponse.json(
    { run, message },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
}

async function handle(request: NextRequest, context: Context, launch: boolean) {
  if (!(await officeUser())) return reply(null, 401, "Accès non autorisé.");
  const { id } = await context.params;
  if (!validId(id)) return reply(null, 400, "Entreprise invalide.");
  try {
    if (!launch) {
      const key = request.nextUrl.searchParams.get("run");
      if (key && !validId(key)) return reply(null, 400, "Référence invalide.");
      return reply((await transition(id, "read", key || undefined)).run);
    }

    const input = await request
      .clone()
      .json()
      .catch(() => null);
    const key = input?.runId;
    const url = typeof input?.url === "string" ? input.url.trim() : "";
    const site = URL.parse(url);
    if (
      !validId(key) ||
      !site ||
      !/^https?:$/.test(site.protocol) ||
      site.username ||
      site.password ||
      url.length > 2048
    ) {
      return reply(null, 400, "Indiquez une adresse HTTP ou HTTPS valide.");
    }
    const { data: company, error } = await supabaseAdmin
      .from("companies")
      .select("id")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    if (!company) return reply(null, 404, "Entreprise introuvable.");
    const reservation = await transition(id, "reserve", key, url);
    if (!reservation.acquired)
      return reply(reservation.run, 200, "Exécution déjà connue.");

    // Même handler, sans appel HTTP interne. Seul le résultat serveur est enregistré.
    try {
      const response = await analyze(request);
      if (!response.ok) throw new Error("Analyse impossible.");
      const result = await response.json();
      const record = auditRecord({
        ...result,
        websiteUrl: result.url,
        companyId: id,
      });
      if ("message" in record) throw new Error(record.message);
      const saving = await transition(id, "saving", key);
      if (saving.run?.status !== "running") return reply(saving.run);
      return reply(
        (await transition(id, "finish", key, undefined, record)).run,
      );
    } catch {
      // Si la réponse de finish a été perdue, fail retourne le succès déjà validé.
      return reply((await transition(id, "fail", key)).run);
    }
  } catch {
    return reply(
      null,
      503,
      "Suivi indisponible. Vérifiez l’état avant tout nouvel audit.",
    );
  }
}

export function GET(request: NextRequest, context: Context) {
  return handle(request, context, false);
}
export function POST(request: NextRequest, context: Context) {
  return handle(request, context, true);
}
