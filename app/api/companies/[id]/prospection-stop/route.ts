import { supabaseAdmin } from "@/lib/supabase-admin";
import { revalidatePath } from "next/cache";
import { officeUser } from "@/lib/office-sales-user";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (
    process.env.VERCEL_ENV === "preview" ||
    request.headers.get("sec-fetch-site") === "cross-site" ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json" ||
    !(await officeUser())
  )
    return new Response(null, { status: 403 });
  const { id } = await params;
  const input = await request.json().catch(() => null);
  if (
    !input ||
    typeof input.reason !== "string" ||
    typeof input.target !== "string" ||
    input.target.length > 254 ||
    (input.stop && input.record)
  )
    return new Response(null, { status: 400 });
  const { data, error } =
    input.reason === "shared" && typeof input.note === "string" && input.stop
      ? await supabaseAdmin.rpc("note_shared_address", {
          p_company: id,
          p_stop: input.stop,
          p_address: input.target,
          p_note: input.note,
        })
      : await supabaseAdmin.rpc("qualify_prospection_stop", {
          p_company: id,
          p_record: input.record ?? null,
          p_stop: input.stop ?? null,
          p_reason: input.reason,
          p_target: input.target,
        });
  if (error || !data) return new Response(null, { status: 409 });
  revalidatePath("/companies/" + id, "layout");
  revalidatePath("/companies/prospection");
  return Response.json({ success: true });
}
