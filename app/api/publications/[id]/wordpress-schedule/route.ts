import { socialScheduleWarning } from "@/lib/wordpress-social-link";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { pendingWordPressChange, changeWordPressState, syncWordPressState, wordpressDate, wordpressNativeScheduling, wordpressPermalink, wordpressState, WordPressScheduleError, type WordPressState } from "@/lib/wordpress-schedule";
import { wordpressScheduleInstant } from "@/lib/wordpress-schedule-time";
import { getWordPressArticleLink } from "@/lib/wordpress-article-link";

type Context = { params: Promise<{ id: string }> };

async function load(context: Context) {
  if (!wordpressNativeScheduling()) throw new WordPressScheduleError("La programmation native WordPress n’est pas activée.", 409);
  const { id } = await context.params;
  const { data, error } = await supabaseAdmin.from("publications").select("*").eq("id", id).eq("channel", "website").maybeSingle();
  if (error) throw new WordPressScheduleError("Impossible de charger l’article dans Office.", 502);
  if (!data?.wordpress_post_id) throw new WordPressScheduleError("Exporte d’abord le brouillon WordPress de cette actualité.", 409);
  return data;
}

async function result(post: WordPressState, newsId: string | null) {
  const planned = post.status === "future" && newsId ? await getWordPressArticleLink(newsId, post).catch(() => null) : null;
  const date = wordpressDate(post);
  const warning = newsId ? await socialScheduleWarning(newsId, post).catch(() => "Vérifie les horaires sociaux.") : null;
  return Response.json({ success: true, warning, late: !!date && Date.parse(date) <= Date.now(), status: post.status, date,
    link: post.status === "publish" && !post.password ? wordpressPermalink(post) : planned?.url ?? null });
}

function failure(error: unknown) {
  return Response.json({ success: false, message: error instanceof WordPressScheduleError ? error.message : "Statut WordPress non confirmé. Actualise avant de réessayer." },
    { status: error instanceof WordPressScheduleError ? error.status : 502 });
}

export async function GET(_request: Request, context: Context) {
  try {
    const row = await load(context);
    return await result(await wordpressState(row.wordpress_post_id), row.news_id);
  } catch (error) { return failure(error); }
}

export async function POST(request: Request, context: Context) {
  try {
    const row = await load(context);
    const body = await request.json().catch(() => null);
    if (body?.action === "refresh") {
      const post = await wordpressState(row.wordpress_post_id);
      if (pendingWordPressChange(row) && Date.now() - Date.parse(row.updated_at) < 120_000) {
        throw new WordPressScheduleError("Opération WordPress en cours. Actualise le statut dans deux minutes.", 409);
      }
      await syncWordPressState(row, post, !!row.wordpress_schedule_state);
      return await result(post, row.news_id);
    }
    if (body?.action !== "schedule" && body?.action !== "cancel" && body?.action !== "publish") {
      throw new WordPressScheduleError("Action WordPress invalide.", 400);
    }
    if (process.env.ALLOW_WORDPRESS_PUBLISHING !== "true") {
      throw new WordPressScheduleError("Les changements de diffusion WordPress ne sont pas autorisés.", 403);
    }
    let date: string | undefined;
    if (body.action === "schedule") {
      try { date = wordpressScheduleInstant(body.date); }
      catch (error) { throw new WordPressScheduleError((error as Error).message, 400); }
    }
    return await result(await changeWordPressState(row, body.action, date, { status: body.expectedStatus, date: body.expectedDate }), row.news_id);
  } catch (error) { return failure(error); }
}
