import { auditRecord } from "@/lib/audit-record";
import { officeUser } from "@/lib/office-sales-user";
import { NextRequest, NextResponse } from "next/server";

import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!(await officeUser()))
    return NextResponse.json({ success: false }, { status: 401 });
  try {
    const row = auditRecord(await request.json());
    if ("message" in row)
      return NextResponse.json(
        { success: false, message: row.message },
        { status: 400 },
      );
    const { data, error } = await supabaseAdmin
      .from("website_audits")
      .insert(row)
      .select(
        `
            id,
            company_id,
            website_url,
            scoring_version,
            pages_analyzed,
            global_score,
            positioning_score,
            conversion_score,
            seo_score,
            local_seo_score,
            geo_score,
            technical_platform,
            technical_platform_label,
            technical_confidence,
            technical_evidence,
            optimization_feasibility,
            redesign_feasibility,
            new_website_feasibility,
            migration_likely,
            technical_note,
            created_at
          `,
      )
      .single();

    if (error) {
      return NextResponse.json(
        {
          success: false,

          message: "Impossible d’enregistrer l’audit.",
        },
        {
          status: 500,
        },
      );
    }

    return NextResponse.json({
      success: true,
      audit: data,
    });
  } catch {
    return NextResponse.json(
      { success: false, message: "Impossible d’enregistrer l’audit." },
      { status: 500 },
    );
  }
}
