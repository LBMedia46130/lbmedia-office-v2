import "server-only";

import { supabaseAdmin } from "@/lib/supabase-admin";
import type { Publication } from "@/lib/news";

export const wordpressNativeScheduling = () => process.env.WORDPRESS_NATIVE_SCHEDULING === "true";

export class WordPressScheduleError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export type WordPressState = {
  id: number; status: string; date_gmt: string | null; link: string;
  slug?: string; permalink_template?: string; password?: string;
};

export async function wordpressState(id: number, patch?: { status: "future" | "draft" | "publish"; date_gmt?: string }) {
  const base = URL.parse(process.env.WORDPRESS_URL ?? "");
  const username = process.env.WORDPRESS_USERNAME;
  const password = process.env.WORDPRESS_APP_PASSWORD;
  if (!base || !username || !password || !Number.isSafeInteger(id) || id <= 0) {
    throw new WordPressScheduleError("La configuration ou l’identifiant WordPress est indisponible.", 503);
  }
  const endpoint = new URL(`${base.pathname.replace(/\/$/, "")}/wp-json/wp/v2/posts/${id}`, base.origin);
  endpoint.search = new URLSearchParams({ context: "edit", _fields: "id,status,date_gmt,link,slug,permalink_template,password" }).toString();
  const response = await fetch(endpoint, {
    ...(patch ? { method: "POST", body: JSON.stringify(patch) } : {}),
    headers: { Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`, "Content-Type": "application/json" },
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
  }).catch(() => { throw new WordPressScheduleError("Connexion à WordPress interrompue. Statut non confirmé.", 502); });
  if (!response.ok) throw new WordPressScheduleError(`WordPress n’a pas confirmé l’opération (HTTP ${response.status}).`, 502);
  const post: WordPressState = await response.json().catch(() => null);
  if (post?.id !== id || !post.status) throw new WordPressScheduleError("Réponse WordPress non exploitable.", 502);
  return post;
}

export function wordpressDate(post: WordPressState) {
  if (!post.date_gmt) return null;
  const time = Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(post.date_gmt) ? post.date_gmt : `${post.date_gmt}Z`);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

export function wordpressPermalink(post: WordPressState) {
  const url = URL.parse(post.link || "");
  const base = URL.parse(process.env.WORDPRESS_URL ?? "");
  if (!url || !["http:", "https:"].includes(url.protocol) || url.origin !== base?.origin || url.username || url.password || url.searchParams.has("preview") ||
      url.searchParams.has("preview_nonce")) return null;
  return url.href;
}

export type WordPressOfficePublication = Pick<Publication, "id" | "news_id" | "wordpress_post_id" | "status" | "scheduled_at" | "published_at" | "published_url" | "updated_at" | "channel"> & {
  wordpress_schedule_state?: "schedule" | "cancel" | "publish" | "future" | null;
};

export function pendingWordPressChange(row: WordPressOfficePublication) {
  return !!row.wordpress_schedule_state && row.wordpress_schedule_state !== "future";
}

export async function syncWordPressState(row: WordPressOfficePublication, post: WordPressState, allowDraft = false) {
  // Un brouillon distant peut être une programmation historique gérée par Office.
  if (post.status !== "publish" && post.status !== "future" && !(allowDraft && post.status === "draft")) return;
  const date = wordpressDate(post);
  if (post.status === "future" && !date) throw new WordPressScheduleError("La date programmée n’a pas été confirmée par WordPress.", 502);
  const status = post.status === "future" ? "scheduled" : post.status === "publish" ? "published" : "draft";
  const scheduled_at = status === "scheduled" ? date : null;
  const published_at = status === "published" ? date : row.published_at;
  const published_url = status === "published" ? wordpressPermalink(post) ?? row.published_url : row.published_url;
  const sameDate = (left: string | null, right: string | null) => left === right || !!(left && right && Date.parse(left) === Date.parse(right));
  const marker = post.status === "future" && row.wordpress_schedule_state ? "future" : null;
  if ((row.wordpress_schedule_state ?? null) !== marker || row.status !== status || !sameDate(row.scheduled_at, scheduled_at) || !sameDate(row.published_at, published_at) || row.published_url !== published_url) {
    const updated = await supabaseAdmin.from("publications").update({ wordpress_schedule_state: marker, status, scheduled_at, published_at, published_url,
      updated_at: new Date().toISOString() }).eq("id", row.id).eq("updated_at", row.updated_at).select("id").maybeSingle();
    if (updated.error || !updated.data) throw new WordPressScheduleError("WordPress a répondu, mais Office n’a pas synchronisé son planning. Actualise le statut avant de réessayer.", 409);
  }
  if (row.news_id) {
    const { error } = await supabaseAdmin.from("news").update({ status, updated_at: new Date().toISOString() })
      .eq("id", row.news_id).neq("status", status);
    if (error) throw new WordPressScheduleError("Le statut de l’actualité Office reste à synchroniser.", 502);
  }
}

export async function changeWordPressState(row: WordPressOfficePublication, action: "schedule" | "cancel" | "publish", date?: string, expected?: { status: string; date: string | null }) {
  const id = row.wordpress_post_id;
  if (!id) throw new WordPressScheduleError("Exporte d’abord l’article WordPress.", 409);
  if (pendingWordPressChange(row)) throw new WordPressScheduleError("Une opération WordPress reste à vérifier. Actualise le statut avant de réessayer.", 409);
  const current = await wordpressState(id);
  if (expected && (expected.status !== current.status || expected.date !== wordpressDate(current))) {
    throw new WordPressScheduleError("L’article a changé dans WordPress. Actualise son statut avant de confirmer.", 409);
  }
  if (action === "schedule" && current.status === "future" && wordpressDate(current) === date) {
    await syncWordPressState(row, current);
    return current;
  }
  if (current.status === "publish" && action === "publish") {
    await syncWordPressState(row, current);
    return current;
  }
  const due = Date.parse(wordpressDate(current) ?? "");
  if (current.status === "future" && (!Number.isFinite(due) || due - Date.now() < 120_000)) {
    throw new WordPressScheduleError("L’échéance WordPress est trop proche ou dépassée. Actualise le statut.", 409);
  }
  if (action === "cancel" ? current.status !== "future" : !["draft", "pending", "future"].includes(current.status)) {
    throw new WordPressScheduleError("Le statut actuel de l’article WordPress ne permet pas cette action.", 409);
  }
  if (action === "schedule" && (!date || !Number.isFinite(Date.parse(date)) || Date.parse(date) - Date.now() < 120_000)) {
    throw new WordPressScheduleError("Choisis une échéance située au moins deux minutes dans le futur.", 400);
  }
  const status = action === "schedule" ? "future" : action === "cancel" ? "draft" : "publish";
  const dateGmt = action === "schedule" ? date : action === "publish" ? new Date().toISOString() : undefined;
  // Réservation atomique commune à toutes les instances Office et aux deux routes de publication.
  const request = supabaseAdmin.from("publications")
    .update({ wordpress_schedule_state: action, updated_at: new Date().toISOString() })
    .eq("id", row.id).eq("channel", "website").eq("updated_at", row.updated_at)
    .eq("wordpress_post_id", id);
  const claim = await (row.wordpress_schedule_state
    ? request.eq("wordpress_schedule_state", row.wordpress_schedule_state)
    : request.is("wordpress_schedule_state", null)).select("*").maybeSingle();
  if (claim.error) throw new WordPressScheduleError("Impossible de réserver l’article WordPress.", 409);
  const reserved = claim.data;
  if (!reserved) throw new WordPressScheduleError("L’article a changé ou une opération est en cours. Actualise le statut.", 409);

  // Même après une réponse perdue, seule la relecture fait foi. Aucun renvoi automatique.
  await wordpressState(id, { status, ...(dateGmt ? { date_gmt: dateGmt } : {}) }).catch(() => null);
  const post = await wordpressState(id).catch(() => {
    throw new WordPressScheduleError("Résultat WordPress incertain. Actualise le statut dans deux minutes.", 502);
  });
  if (post.status !== status || (action === "schedule" && wordpressDate(post) !== date)) {
    await syncWordPressState(reserved, post, post.status === "draft" && row.status !== "scheduled");
    throw new WordPressScheduleError("WordPress n’a pas confirmé le statut ou la date demandés. Actualise le statut.", 409);
  }
  await syncWordPressState(reserved, post, action === "cancel");
  return post;
}
