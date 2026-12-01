import { NextResponse } from "next/server";
import { linkedInActor } from "@/lib/linkedin-auth";
import { linkedInMode, linkedInRpc } from "@/lib/linkedin-workflow";
import { isRevision, isUuid, linkedInMessage } from "@/lib/linkedin-contract";
import { supabaseAdmin } from "@/lib/supabase-admin";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const actor = await linkedInActor(request);
  if (!actor) return NextResponse.json({ success: false }, { status: 401 });
  if (linkedInMode() !== "transactional") return NextResponse.json({ success: false, message: "La remise en brouillon sécurisée n’est pas encore activée." }, { status: 503 });
  try {
    const { id } = await context.params;
    const body = await request.json();
    if (!isUuid(id) || !isRevision(body.revision) || !isUuid(body.request_id) || body.confirmed !== true)
      return NextResponse.json({ success: false, message: "Confirme la suppression manuelle sur LinkedIn." }, { status: 400 });
    await linkedInRpc("reset_linkedin_after_declared_deletion", { p_publication_id: id,
      p_expected_revision: body.revision, p_request_id: body.request_id, p_actor_user_id: actor.userId, p_confirmed: true });
    const { data, error } = await supabaseAdmin.from("publications").select("*").eq("id", id).single();
    if (error) throw error;
    return NextResponse.json({ success: true, publication: data,
      message: "Publication remise en brouillon. Suppression déclarée par l’utilisateur, non vérifiée par l’API." });
  } catch (error) { return NextResponse.json({ success: false, message: linkedInMessage(error) }, { status: 409 }); }
}
