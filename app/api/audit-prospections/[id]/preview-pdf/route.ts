import { PRIVATE_PROSPECTION_PDF_BUCKET, AuditProspectionPdfError, loadAuditReport, loadProposalPdf, loadStoredProposal } from "@/lib/audit-prospection-pdfs";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  // Le proxy Office contrôle la session et l’identité de l’utilisateur autorisé.
  const headers = { "Cache-Control": "private, no-store" };
  const kind = new URL(request.url).searchParams.get("kind");
  const archived=kind==="archive-report"||kind==="archive-proposal";
  if (!archived && kind !== "audit" && kind !== "proposal" && kind !== "stored-proposal" && kind !== "sent-proposal") {
    return Response.json({ message: "Type de PDF invalide." }, { status: 400, headers });
  }
  const { id } = await params;
  try {
    const { data, error } = await supabaseAdmin.from("audit_prospections")
      .select("id,company_id,website_audit_id,proposal_type,before_image_url,after_image_url,attachment_url,sent_at,sent_attachment_url")
      .eq("id", id).maybeSingle();
    if (error) throw error;
    if (!data?.website_audit_id) return Response.json({ message: "Prospection introuvable." }, { status: 404, headers });

    if ((kind === "stored-proposal" || kind === "sent-proposal") && !data.sent_at) {
      return Response.json({ message: "Cette prospection n’a pas encore été envoyée." }, { status: 404, headers });
    }

    let reference = data.sent_attachment_url;
    if (archived) {
      const {data:entry,error:missing}=await supabaseAdmin.from("audit_prospection_messages")
        .select("client_report_path,attachment_url").eq("audit_prospection_id",id)
        .eq("id",new URL(request.url).searchParams.get("message")).maybeSingle();
      if (missing || !entry) return new Response(null,{status:404,headers});
      if (kind==="archive-report") {
        const path=entry.client_report_path;
        if(!path?.startsWith(data.company_id+"/"+id+"/") || path.includes(".."))return new Response(null,{status:404,headers});
        const file=await supabaseAdmin.storage.from(PRIVATE_PROSPECTION_PDF_BUCKET).download(path);
        if(file.error || !file.data)return new Response(null,{status:404,headers});
        return new Response(file.data,{headers:{...headers,"Content-Type":"application/pdf"}});
      }
      reference=entry.attachment_url;
    }
    const document = kind === "audit"
      ? await loadAuditReport(data)
      : kind === "proposal"
        ? await loadProposalPdf(data)
        : await loadStoredProposal(data, archived || kind === "sent-proposal" ? reference : data.attachment_url);
    let offset = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (offset >= document.buffer.length) {
          controller.close();
          return;
        }
        const chunk = document.buffer.subarray(offset, offset + 64 * 1024);
        offset += chunk.length;
        controller.enqueue(chunk);
      },
    });
    return new Response(body, {
      headers: {
        ...headers,
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${document.filename}"`,
        "X-Content-Type-Options": "nosniff",
        "X-Pdf-Sha256": document.sha256,
        "X-Pdf-Preview": document.preview,
      },
    });
  } catch (error) {
    return Response.json({
      message: error instanceof AuditProspectionPdfError
        ? error.message
        : "Impossible de préparer la prévisualisation du PDF.",
    }, { status: error instanceof AuditProspectionPdfError ? error.status : 500, headers });
  }
}
