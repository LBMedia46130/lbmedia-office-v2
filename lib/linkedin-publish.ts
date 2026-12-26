import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { isRevision, isUuid, LinkedInPreparationError } from "@/lib/linkedin-contract";
import { linkedInRpc } from "@/lib/linkedin-workflow";
import { deliverLinkedIn } from "@/lib/linkedin-delivery";
import type { LinkedInActor } from "@/lib/linkedin-auth";
import { wordpressNativeScheduling } from "@/lib/wordpress-schedule";
import { wordpressSocialBlock } from "@/lib/wordpress-social-link";

type Upload = (args: { accessToken: string; organizationUrn: string; imageUrl: string; signal?: AbortSignal }) => Promise<string>;
export async function publishTransactionalLinkedIn(request: Request, id: string, actor: LinkedInActor, upload: Upload) {
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ success: false, message: "Données de publication invalides." }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body) || !isUuid(id) || !isRevision(body.revision) || !isUuid(body.request_id) ||
    (actor.source === "scheduler" && (typeof body.scheduled_at !== "string" || !Number.isFinite(Date.parse(body.scheduled_at))))) {
    return NextResponse.json({ success: false, message: "Révision et identifiant de tentative obligatoires." }, { status: 400 });
  }
  // Contrôle avant réservation, pour les envois manuels comme programmés.
  const source = await supabaseAdmin.from("publications").select("news_id,source_publication_id,content,hashtags,link_url,linkedin_revision")
    .eq("id", id).eq("channel", "linkedin").maybeSingle();
  if (source.error || !source.data || (source.data.source_publication_id && source.data.linkedin_revision !== body.revision)) {
    return NextResponse.json({ success: false, blocked: true, message: "Recharge la publication avant de poursuivre." }, { status: 409 });
  }
  const row = source.data;
  if (row.source_publication_id) {
    const { checkFollowupDelivery } = await import("@/lib/linkedin-followups");
    const valid = await checkFollowupDelivery(row.source_publication_id, row.link_url, [row.content, row.hashtags].join(" ")).catch(() => false);
    if (!valid) return NextResponse.json({ success: false, blocked: true,
      message: "Vérifie le lien public WordPress de la relance et retire toute URL du texte." }, { status: 409 });
  }
  if (wordpressNativeScheduling()) {
    if (row.linkedin_revision !== body.revision) return NextResponse.json({ success: false, blocked: true, message: "Recharge la publication avant de poursuivre." }, { status: 409 });
    const waiting = await wordpressSocialBlock(row);
    if (waiting) return NextResponse.json({ success: false, blocked: true, message: waiting }, { status: 409 });
  }
  const signal = AbortSignal.timeout(45_000);
  const result = await deliverLinkedIn({ publicationId: id, revision: body.revision, requestId: body.request_id,
    source: actor.source, actorId: actor.userId, scheduledAt: actor.source === "scheduler" ? body.scheduled_at as string : null }, {
    rpc: linkedInRpc,
    prepare: async snapshot => {
      const { data: connection, error } = await supabaseAdmin.from("linkedin_connection")
        .select("access_token,organization_urn,expires_at").limit(1).maybeSingle();
      if (error || !connection?.organization_urn || !connection.access_token) throw new LinkedInPreparationError("connection_unavailable");
      if (connection.expires_at && Date.parse(connection.expires_at) <= Date.now()) throw new LinkedInPreparationError("connection_expired");
      const text = (key: string) => typeof snapshot[key] === "string" ? (snapshot[key] as string).trim() : "";
      const payload: Record<string, unknown> = {
        author: connection.organization_urn, commentary: [text("content"), text("hashtags"), text("link_url")].filter(Boolean).join("\n\n"),
        visibility: "PUBLIC", distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
        lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false,
      };
      if (text("image_url")) {
        let urn: string;
        try { urn = await upload({ accessToken: connection.access_token, organizationUrn: connection.organization_urn,
          imageUrl: text("image_url"), signal }); } catch { throw new LinkedInPreparationError("media_failed"); }
        payload.content = { media: { id: urn, altText: text("image_alt") || "Visuel de la publication LBMedia" } };
      }
      return { payload, token: connection.access_token };
    },
    send: prepared => {
      const { payload, token } = prepared as { payload: Record<string, unknown>; token: string };
      return fetch("https://api.linkedin.com/rest/posts", { method: "POST", redirect: "error", signal,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json",
          "LinkedIn-Version": "202608", "X-Restli-Protocol-Version": "2.0.0" },
        body: JSON.stringify(payload), cache: "no-store" });
    },
  });
  return NextResponse.json(result, { status: result.status });
}
