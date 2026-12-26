import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";

import { wordpressDate, type WordPressState } from "@/lib/wordpress-schedule";

export function articleMatches(post: WordPressState, link: URL, base: URL, saved?: string | null) {
  const paths = [post.link, typeof post.permalink_template === "string" && typeof post.slug === "string"
    ? post.permalink_template.replaceAll("%postname%", post.slug) : null, new URL("/?p=" + post.id, base).href, saved];
  const samePage = (left: URL, right: URL) => left.origin === right.origin &&
    left.pathname.replace(/\/$/, "") === right.pathname.replace(/\/$/, "") &&
    left.searchParams.get("p") === right.searchParams.get("p");
  return paths.some(path => typeof path === "string" && URL.canParse(path) && samePage(new URL(path), link)) ||
    !paths.slice(0, 2).some(path => typeof path === "string" && URL.canParse(path) && !new URL(path).searchParams.has("preview"));
}

export const googleArticleMargin = 120_000;
export async function googleBusinessArticleIsPublic(newsId: string | null, link: URL | null, onWaiting?: (date: string | null) => void) {
  const base = URL.parse(process.env.WORDPRESS_URL ?? "");
  if (!link || link.origin !== base?.origin) return true;
  try {
    const signal = AbortSignal.timeout(6000);
    if (newsId) {
      const { data: article, error } = await supabaseAdmin.from("publications")
        .select("wordpress_post_id,published_url").eq("news_id", newsId).eq("channel", "website").maybeSingle();
      if (error) return false;
      if (article?.wordpress_post_id) {
        const id = article.wordpress_post_id;
        const username = process.env.WORDPRESS_USERNAME;
        const password = process.env.WORDPRESS_APP_PASSWORD;
        if (!Number.isSafeInteger(id) || !username || !password) return false;
        const endpoint = new URL(base.pathname.replace(/\/$/, "") + "/wp-json/wp/v2/posts/" + id, base.origin);
        endpoint.search = new URLSearchParams({ context: "edit", _fields: "id,status,date_gmt,password,link,permalink_template,slug" }).toString();
        const response = await fetch(endpoint, { headers: {
          Authorization: "Basic " + Buffer.from(username + ":" + password).toString("base64"),
        }, redirect: "error", cache: "no-store", signal });
        if (!response.ok) return false;
        const post = await response.json();
        if (post.id !== id) return false;
        if ((post.status !== "publish" || post.password) && articleMatches(post, link, base, article.published_url)) {
          onWaiting?.(post.status === "future" ? wordpressDate(post) : null);
          return false;
        }
      }
    }
    let url = link;
    for (let hop = 0; hop < 3; hop++) {
      if (url.origin !== base.origin || url.username || url.password || url.searchParams.has("preview") ||
          url.searchParams.has("preview_nonce") || /\/wp-(?:(?:admin|json)(?:\/|$)|(?:login|cron)\.php)/i.test(url.pathname)) return false;
      const response = await fetch(url, { cache: "no-store", redirect: "manual", signal });
      if (response.body) await response.body.cancel();
      if (response.ok) return true;
      const location = response.headers.get("location");
      if (!location || ![301, 302, 303, 307, 308].includes(response.status)) return false;
      const target = new URL(location, url);
      if (target.pathname === "/" && !target.search && (url.pathname !== "/" || url.search)) return false;
      url = target;
    }
  } catch { return false; }
  return false;
}
