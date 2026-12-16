import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getWordPressArticleLink } from "@/lib/wordpress-article-link";

export async function publishedArticle(newsId: string) {
  const link = await getWordPressArticleLink(newsId);
  const base = URL.parse(process.env.WORDPRESS_URL ?? "");
  if (!base || link?.kind !== "public") return null;
  const url = new URL(link.url);
  if (url.protocol !== "https:" || url.origin !== base.origin || (url.pathname === "/" && !url.searchParams.has("p"))) return null;
  return url.href;
}

export async function checkFollowupDelivery(sourceId: string, link: string, text: string) {
  const { data, error } = await supabaseAdmin.from("publications").select("news_id")
    .eq("id", sourceId).eq("channel", "linkedin").maybeSingle();
  if (error || !data?.news_id || /https?:\/\/|www\./i.test(text)) return false;
  const url = await publishedArticle(data.news_id);
  if (!url || url !== link) return false;
  const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6000) });
  if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) {
    await response.body?.cancel();
    return false;
  }
  const html = await response.text();
  return Boolean(html.trim()) && !/post-password-form|name=["']post_password["']/i.test(html);
}
