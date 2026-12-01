import { NextResponse } from "next/server";
import { linkedInActor } from "@/lib/linkedin-auth";
import { linkedInMode } from "@/lib/linkedin-workflow";
import { isUuid, linkedInMessage } from "@/lib/linkedin-contract";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!await linkedInActor(request)) return NextResponse.json({ success: false }, { status: 401 });
  const { id } = await context.params;
  if (!isUuid(id)) return NextResponse.json({ success: false }, { status: 400 });
  const mode = linkedInMode();
  if (mode !== "transactional") return NextResponse.json({ success: true, mode, revision: null,
    blocked: mode === "paused", visualLocked: mode === "paused", effectiveImageUrl: null,
    effectiveImageAlt: null, attempts: [], events: [] });
  try {
    const { data: publication, error } = await supabaseAdmin.from("publications")
      .select("id,channel,group_id,linkedin_revision,image_url,image_alt").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!publication || publication.channel !== "linkedin") return NextResponse.json({ success: false }, { status: 404 });
    const [attempts, events, locks] = await Promise.all([
      supabaseAdmin.from("linkedin_publication_attempts").select("id,revision,state,source,created_at,updated_at,published_at,published_url,error_code,error_message,snapshot")
        .eq("publication_id", id).order("created_at", { ascending: false }).limit(50),
      supabaseAdmin.from("linkedin_publication_events").select("id,event_type,created_at,deletion_declared,deletion_api_verified,reason_message,snapshot")
        .eq("publication_id", id).order("created_at", { ascending: false }).limit(100),
      supabaseAdmin.from("linkedin_visual_locks").select("image_url,image_alt")
        .eq("scope_kind", publication.group_id ? "group" : "publication")
        .eq("scope_id", publication.group_id || id).maybeSingle(),
    ]);
    if (attempts.error || events.error || locks.error) throw attempts.error || events.error || locks.error;
    return NextResponse.json({ success: true, mode, revision: publication.linkedin_revision,
      blocked: attempts.data.some(a => ["reserved", "sending", "uncertain"].includes(a.state)),
      visualLocked: !!locks.data, effectiveImageUrl: locks.data ? locks.data.image_url : publication.image_url,
      effectiveImageAlt: publication.image_alt ?? locks.data?.image_alt ?? null,
      attempts: attempts.data, events: events.data });
  } catch (error) { return NextResponse.json({ success: false, message: linkedInMessage(error) }, { status: 503 }); }
}
