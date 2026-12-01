import { NextResponse } from "next/server";
import { linkedInActor } from "@/lib/linkedin-auth";
import { linkedInMode, linkedInRpc } from "@/lib/linkedin-workflow";
import { isRevision, isUuid, linkedInMessage } from "@/lib/linkedin-contract";
import { supabaseAdmin } from "@/lib/supabase-admin";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const actor = await linkedInActor(request);
  if (!actor) return NextResponse.json({ success: false }, { status: 401 });
  if (linkedInMode() !== "transactional") return NextResponse.json({ success: false, message: "Le parcours sécurisé n’est pas activé." }, { status: 503 });
  try {
    const { id } = await context.params;
    const body = await request.json();
    if (!isUuid(id) || !isUuid(body.attempt_id) || !isUuid(body.request_id) || !isRevision(body.revision) ||
      !["published", "not_published"].includes(body.resolution) || body.confirmed !== true || body.workers_stopped !== true ||
      (body.external_post_id != null && (typeof body.external_post_id !== "string" ||
        !/^urn:li:[A-Za-z0-9:_-]{1,153}$/.test(body.external_post_id)))) {
      return NextResponse.json({ success: false, message: "Vérification manuelle et fin de l’ancien traitement à confirmer." }, { status: 400 });
    }
    const { data: attempt, error } = await supabaseAdmin.from("linkedin_publication_attempts")
      .select("publication_id").eq("id", body.attempt_id).single();
    if (error || attempt.publication_id !== id) return NextResponse.json({ success: false }, { status: 404 });
    await linkedInRpc("resolve_linkedin_attempt", { p_attempt_id: body.attempt_id,
      p_expected_revision: body.revision, p_request_id: body.request_id, p_actor_user_id: actor.userId,
      p_resolution: body.resolution, p_confirmed: true, p_external_post_id: body.external_post_id || null, p_workers_stopped: true });
    const { data: publication, error: readError } = await supabaseAdmin.from("publications").select("*").eq("id", id).single();
    if (readError) throw readError;
    return NextResponse.json({ success: true, publication, message: "Résolution manuelle enregistrée. Aucune publication n’a été déclenchée." });
  } catch (error) { return NextResponse.json({ success: false, message: linkedInMessage(error) }, { status: 409 }); }
}
