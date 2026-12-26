import "server-only";
import { googleBusinessArticleIsPublic, articleMatches, googleArticleMargin } from "@/lib/google-business-wordpress";
import { wordpressNativeScheduling, wordpressDate, type WordPressState } from "@/lib/wordpress-schedule";
import { supabaseAdmin } from "@/lib/supabase-admin";

type Social = { news_id?: string | null; link_url?: string | null; content?: string | null; channel?: string; scheduled_at?: string | null };

function targets(publication: Social, origin: string) {
  const links = [publication.link_url, ...(publication.content?.match(/https?:\/\/[^\s<>\])]+/gi) ?? [])];
  return new Set(links.flatMap(link => {
    const url = URL.parse(link?.trim().replace(/[.,;!]$/, "") ?? "");
    if (url?.origin !== origin) return [];
    url.hash = "";
    return [url.href];
  }));
}

export async function wordpressSocialBlock(publication: Social) {
  if (!wordpressNativeScheduling()) return null;
  const origin = URL.parse(process.env.WORDPRESS_URL ?? "")?.origin;
  if (!origin) return publication.news_id && (publication.link_url || /https?:\/\//i.test(publication.content ?? ""))
    ? "Impossible de vérifier le lien WordPress. Vérifie la configuration avant diffusion." : null;
  for (const href of targets(publication, origin)) {
    const google = publication.channel === "google_business";
    let conflict = false;
    const ok = await googleBusinessArticleIsPublic(publication.news_id ?? null, new URL(href), date => {
      if (date && publication.scheduled_at && Date.parse(publication.scheduled_at) - Date.parse(date) <= (google ? googleArticleMargin : 0)) {
        conflict = true;
      }
    });
    if (conflict) return google
      ? "Horaires incompatibles. Décale Google pour laisser au planificateur Office le temps de vérifier l’article public au moins deux minutes avant la diffusion."
      : "En attente. La diffusion est prévue avant ou en même temps que l’article. Avance WordPress ou décale la diffusion après sa mise en ligne.";
    if (!ok) return "En attente de l’accès public à l’article WordPress. Vérifie le lien ou décale la diffusion après sa mise en ligne.";
  }
  return null;
}

export async function socialScheduleWarning(newsId: string, post: WordPressState) {
  const base = URL.parse(process.env.WORDPRESS_URL ?? "");
  if (!base || post.status === "publish") return null;
  const { data, error } = await supabaseAdmin.from("publications")
    .select("channel,link_url,content,scheduled_at").eq("news_id", newsId).eq("status", "scheduled")
    .in("channel", ["google_business", "facebook", "linkedin"]);
  if (error) return "Horaires sociaux non vérifiés. Contrôle les déclinaisons avant diffusion.";
  const date = wordpressDate(post);
  const conflicts = new Set<string>();
  for (const row of data ?? []) {
    if (![...targets(row, base.origin)].some(link => articleMatches(post, new URL(link), base))) continue;
    const google = row.channel === "google_business";
    if (post.status !== "future" || !date || Date.parse(row.scheduled_at) - Date.parse(date) <= (google ? googleArticleMargin : 0)) {
      conflicts.add(google ? "Google Business" : row.channel === "linkedin" ? "LinkedIn" : "Facebook");
    }
  }
  if (!conflicts.size) return null;
  return "Horaires incompatibles pour " + [...conflicts].join(", ") +
    ". Avance WordPress ou décale ces diffusions après la mise en ligne. Aucun horaire social modifié." +
    (conflicts.has("Google Business") ? " Prévois un contrôle Office au moins deux minutes avant Google." : "");
}
