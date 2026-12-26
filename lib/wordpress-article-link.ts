import "server-only";

import { supabaseAdmin } from "@/lib/supabase-admin";
import type { WordPressState } from "@/lib/wordpress-schedule";

export type WordPressArticleLink = { url: string; kind: "public" | "planned" };

function parsePermalink(value: unknown, origin?: string) {
  if (typeof value !== "string") return null;
  const url = URL.parse(value);
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      (origin && url.origin !== origin) || url.searchParams.has("preview") ||
      url.searchParams.has("preview_nonce") || url.pathname.includes("/wp-admin/") ||
      url.pathname.includes("/wp-json/") || /%[a-z_]+%/i.test(url.href)) return null;
  return url.href;
}

async function findWordPressPublication(newsId: string) {
  const { data: website, error } = await supabaseAdmin.from("publications")
    .select("status,wordpress_post_id,published_url").eq("news_id", newsId).eq("channel", "website").maybeSingle();
  if (error) throw new Error("Impossible de vérifier le lien WordPress de l’actualité.");
  return website;
}

function plannedPermalink(post: WordPressState, origin: string) {
  if (typeof post.slug !== "string" || !/^[a-z0-9%-]+$/i.test(post.slug) ||
      typeof post.permalink_template !== "string" || !post.permalink_template.includes("%postname%")) return null;
  return parsePermalink(post.permalink_template.replaceAll("%postname%", post.slug), origin);
}

export async function getWordPressArticleLink(newsId: string, knownPost?: WordPressState): Promise<WordPressArticleLink | null> {
  const website = await findWordPressPublication(newsId);
  if (!website?.wordpress_post_id) return null;

  const base = URL.parse(process.env.WORDPRESS_URL ?? "");
  if (!knownPost && website.status === "published") {
    const url = parsePermalink(website.published_url, base?.origin);
    if (url) return { url, kind: "public" };
  }

  const username = process.env.WORDPRESS_USERNAME;
  const password = process.env.WORDPRESS_APP_PASSWORD;
  if (!base || !username || !password) return null;

  const endpoint = new URL(`${base.pathname.replace(/\/$/, "")}/wp-json/wp/v2/posts/${website.wordpress_post_id}`, base.origin);
  endpoint.search = new URLSearchParams({ context: "edit", _fields: "id,status,link,slug,permalink_template,password" }).toString();
  try {
    const response = knownPost ? null : await fetch(endpoint, {
      headers: { Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}` },
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6000),
    });
    if (response && !response.ok) return null;
    const post = knownPost ?? await response?.json();
    if (post?.id !== website.wordpress_post_id || post.password) return null;
    if (post.status === "publish") {
      const url = parsePermalink(post.link, base.origin);
      return url ? { url, kind: "public" } : null;
    }
    if (!["draft", "pending", "future"].includes(post.status)) return null;
    const url = plannedPermalink(post, base.origin);
    return url ? { url, kind: "planned" } : null;
  } catch {
    return null;
  }
}
