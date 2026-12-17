import { officeUser } from "@/lib/office-sales-user";
import { loadAuditReport } from "@/lib/audit-prospection-pdfs";
import { validId } from "@/lib/audit-run";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; auditId: string }> },
) {
  if (!(await officeUser())) return new Response(null, { status: 401 });
  const { id, auditId } = await context.params;
  if (!validId(id) || !validId(auditId))
    return new Response(null, { status: 400 });
  try {
    const report = await loadAuditReport({
      company_id: id,
      website_audit_id: auditId,
    });
    const disposition =
      new URL(request.url).searchParams.get("download") === "1"
        ? "attachment"
        : "inline";
    return new Response(new Uint8Array(report.buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "private, no-store",
        "Content-Disposition":
          disposition + '; filename="' + report.filename + '"',
        "X-Content-Type-Options": "nosniff",
        "X-Pdf-Sha256": report.sha256,
      },
    });
  } catch {
    return new Response("Compte rendu indisponible pour cette entreprise.", {
      status: 422,
    });
  }
}
