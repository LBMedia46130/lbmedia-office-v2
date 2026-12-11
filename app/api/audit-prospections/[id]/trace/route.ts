import {
  NextResponse,
} from "next/server";

import {
  supabaseAdmin,
} from "@/lib/supabase-admin";

export const dynamic =
  "force-dynamic";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(
  _request: Request,
  context: RouteContext
) {
  try {
    const {
      id,
    } = await context.params;

    const {
      data,
      error,
    } = await supabaseAdmin
      .from(
        "audit_prospections"
      )
      .select(
        `
          id,
          status,
          recipient_email,
          sent_at,
          sent_subject,
          sent_email_content,
          sent_html_content,
          sent_attachment_url,
          sent_client_report_attached,
          sent_client_report_path,
          smtp_message_id
        `
      )
      .eq(
        "id",
        id
      )
      .maybeSingle();

    if (error) {
      throw new Error(
        `Impossible de charger la trace d’envoi : ${error.message}`
      );
    }

    if (!data) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Prospection introuvable.",
        },
        {
          status: 404,
        }
      );
    }

    if (!data.sent_at) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Cette prospection n’a pas encore été envoyée.",
        },
        {
          status: 409,
        }
      );
    }

    // Un lien signé donne accès au rapport privé sans rendre le bucket public.
    let clientReportUrl: string | null = null;
    let clientReportUnavailable = false;
    if (data.sent_client_report_path) {
      const { data: signed, error: signedError } =
        await supabaseAdmin.storage
          .from("audit-client-reports")
          .createSignedUrl(data.sent_client_report_path, 60 * 60);
      if (signedError || !signed?.signedUrl) {
        console.error("Impossible de signer le compte rendu d'audit", signedError);
        clientReportUnavailable = true;
      } else {
        clientReportUrl = signed.signedUrl;
      }
    }

    return NextResponse.json({
      success: true,
      trace: {
        ...data,
        sent_proposal_url: data.sent_attachment_url
          ? `/api/audit-prospections/${data.id}/preview-pdf?kind=sent-proposal`
          : null,
        sent_client_report_url: clientReportUrl,
        sent_client_report_unavailable: clientReportUnavailable,
      },
    });
  } catch (error) {
    console.error(
      "Erreur lecture trace prospection",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Impossible de charger la trace d’envoi.",
      },
      {
        status: 500,
      }
    );
  }
}
