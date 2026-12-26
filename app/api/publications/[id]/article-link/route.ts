import { supabaseAdmin } from "@/lib/supabase-admin";
import { getWordPressArticleLink } from "@/lib/wordpress-article-link";
import { wordpressSocialBlock } from "@/lib/wordpress-social-link";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const { data, error } = await supabaseAdmin.from("publications").select("news_id,channel,link_url,content,scheduled_at").eq("id", id).maybeSingle();
    if (error) throw error;
    if (new URL(request.url).searchParams.has("delivery")) {
      return Response.json({ success: true, waiting: await wordpressSocialBlock(data ?? {}) });
    }
    if (!data?.news_id || !["facebook", "linkedin", "google_business"].includes(data.channel)) {
      return Response.json({ success: false, message: "Aucun article WordPress n’est associé à ce support." }, { status: 404 });
    }
    const link = await getWordPressArticleLink(data.news_id);
    return Response.json({ success: true, link });
  } catch {
    return Response.json({ success: false, message: "Impossible de vérifier le lien WordPress de l’actualité." }, { status: 502 });
  }
}
