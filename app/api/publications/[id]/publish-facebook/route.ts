import { facebookEnvironmentBlock } from "@/lib/delivery-locks";
import { NextResponse } from "next/server";
import { publishFacebook } from "@/lib/facebook-publishing";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  // Le proxy Office vérifie la session. Le scheduler appelle le service
  // partagé directement, après contrôle de CRON_SECRET et de son drapeau.
  const message = facebookEnvironmentBlock();
  if (message) return NextResponse.json({ success: false, blocked: true, message }, { status: 403 });
  const { id } = await params;
  try {
    const { status, ...result } = await publishFacebook(id);
    return NextResponse.json(result, { status });
  } catch {
    return NextResponse.json(
      { success: false, message: "Impossible de publier sur Facebook. Vérifiez la page Facebook avant toute nouvelle tentative." },
      { status: 500 }
    );
  }
}
