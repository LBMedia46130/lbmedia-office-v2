"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { Publication } from "@/lib/news";
import { googleBusinessPost, googleBusinessUrl } from "@/lib/google-business-post";
import { parisDateTimeInput } from "@/lib/paris-date-time";

type Props = {
  publication: Publication;
  content: string;
  link: string;
  image: string | null;
  wantsLink: boolean;
  busy: boolean;
  onPublication: (publication: Publication) => void;
  saveEditorial: () => Promise<Publication>;
};
type Connection = { state: string; message: string; title?: string };
type Action = "publish" | "schedule" | "cancel" | "refresh" | "reset";
const labels = {
  queued: "En attente dans Office", submitting: "Transmission en cours",
  scheduled: "Programmé sur Google", processing: "En cours de traitement par Google",
  live: "Publié sur Google", rejected: "Refusé par Google", uncertain: "Résultat Google incertain", cancelled: "Programmation annulée",
};
const button = "rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm font-semibold text-emerald-800 disabled:opacity-50";
const parisDate = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" });

export default function GoogleBusinessPanel({ publication, content, link, image, wantsLink, busy, onPublication, saveEditorial }: Props) {
  const delivery = publication.google_business_delivery;
  const phase = delivery?.phase;
  const requestedAt = delivery?.requestedAt ?? publication.scheduled_at;
  const initialRequestedAt = delivery?.initialRequestedAt;
  const [date, setDate] = useState(() => parisDateTimeInput(requestedAt));
  const [connection, setConnection] = useState<Connection | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [fallbackImage, setFallbackImage] = useState<string | null>(null);
  const returnPath = usePathname();
  const lock = useRef(false);
  const endpoint = "/api/publications/" + publication.id + "/publish-google-business";
  const active = loading || busy;
  const sendable = (publication.status === "ready" || publication.status === "scheduled") &&
    (!phase || phase === "queued" || phase === "cancelled");
  const editableSchedule = sendable || phase === "scheduled";
  const canCancel = phase === "queued" || phase === "scheduled" || (!phase && publication.status === "scheduled");
  const canRefresh = phase && ["scheduled", "processing", "submitting", "uncertain"].includes(phase);
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 30_000);
    return () => clearInterval(timer);
  }, []);
  const late = phase === "queued" && requestedAt && Date.parse(requestedAt) <= now + 120_000;
  const post = googleBusinessPost(content, link, image || fallbackImage);
  const invalidLink = wantsLink && !googleBusinessUrl(link);

  useEffect(() => {
    const controller = new AbortController();
    const callback = new URLSearchParams(window.location.search).get("google_business");
    fetch("/api/google-business/status", { signal: controller.signal }).then(response => response.json())
      .then(result => {
        setConnection(result);
        if (callback && callback !== "connected") setError("Google n’a pas confirmé la connexion. Relance la connexion depuis cet éditeur.");
      }).catch(() => {
        if (!controller.signal.aborted) setConnection({ state: "check", message: "Vérification de la connexion indisponible." });
      });
    fetch(endpoint, { signal: controller.signal }).then(response => response.json())
      .then(result => setFallbackImage(result.image ?? null)).catch(() => undefined);
    return () => controller.abort();
  }, [endpoint]);

  async function checkConnection() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/google-business/status", { method: "POST" });
      setConnection(await response.json());
    } catch { setError("Impossible de vérifier la connexion Google Business."); }
    finally { setLoading(false); }
  }

  async function action(kind: Action) {
    if (lock.current) return;
    if (kind === "publish" && !window.confirm("Publier maintenant sur la fiche Google Business Profile LBMedia ?")) return;
    if (kind === "schedule" && !window.confirm("Confirmer la diffusion automatique sur Google le " + date.replace("T", " à ") + " (Paris) ?")) return;
    if (kind === "cancel" && !window.confirm("Annuler cette programmation Google Business ?")) return;
    setError("");
    lock.current = true;
    setLoading(true);
    try {
      let current = publication;
      if ((kind === "publish" || kind === "schedule") && (!phase || phase === "cancelled") && publication.status === "ready") {
        current = await saveEditorial();
      }
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: kind, date, updatedAt: current.updated_at }) });
      const result = await response.json();
      if (!response.ok || !result.success || !result.publication) throw new Error(result.message || "Google Business n’a pas confirmé l’action.");
      onPublication(result.publication);
      const next = result.publication as Publication;
      setDate(next.google_business_delivery?.phase === "cancelled" ? "" :
        parisDateTimeInput(next.google_business_delivery?.requestedAt ?? next.scheduled_at));
    } catch (error) {
      setError(error instanceof Error ? error.message : "Actualise l’état Google Business avant de réessayer.");
      // A claim may have been stored even if the request did not return.
      try {
        const response = await fetch(endpoint);
        const result = await response.json();
        if (result.publication?.google_business_delivery) onPublication(result.publication);
      } catch { /* The previous state remains visible. */ }
    } finally { lock.current = false; setLoading(false); }
  }

  return (
    <section className="mb-5 space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
      <div>
        <h4 className="font-bold text-slate-950">Diffusion Google Business Profile</h4>
        <p className="mt-1 text-sm text-slate-700" aria-live="polite">
          {phase === "cancelled" && delivery?.reason ? "Prêt à corriger" : phase ? labels[phase] : publication.status === "published" ? "Publication historique enregistrée" :
            publication.status === "scheduled" ? "Échéance Office à confirmer chez Google" : "Fiche LBMedia"}
        </p>
        {requestedAt && Number.isFinite(Date.parse(requestedAt)) ? (
          <p className="mt-1 text-sm text-slate-700">Échéance demandée le {parisDate.format(new Date(requestedAt))} (Paris).</p>
        ) : null}
        {initialRequestedAt && initialRequestedAt !== requestedAt && Number.isFinite(Date.parse(initialRequestedAt)) && (
          <p className="mt-1 text-sm text-slate-700">Échéance initiale le {parisDate.format(new Date(initialRequestedAt))} (Paris).</p>
        )}
        {delivery?.reason ? <p className="mt-1 text-sm text-amber-900">{delivery.reason}</p> : null}
        {late && <p className="mt-1 text-sm font-semibold text-amber-900">Échéance dépassée ou trop proche. Choisis une nouvelle date ou confirme une publication immédiate.</p>}
        {publication.published_url && googleBusinessUrl(publication.published_url) &&
          <a className="text-sm font-semibold text-emerald-800 underline" href={publication.published_url} target="_blank" rel="noreferrer">Ouvrir la publication</a>}
        {!!delivery?.history?.length && <details className="mt-2 text-sm text-slate-700">
          <summary className="cursor-pointer">Tentatives précédentes</summary>
          <ul className="mt-1 list-inside list-disc">
            {delivery.history.map((attempt, index) => <li key={index}>{labels[attempt.phase]} · {parisDate.format(new Date(attempt.at))}</li>)}
          </ul>
        </details>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
        <p>{connection?.message ?? "Vérification de la connexion Office…"} {connection?.title}</p>
        <button type="button" className={button} disabled={active} onClick={checkConnection}>Vérifier la connexion</button>
        <a className="px-2 font-semibold text-emerald-800 underline" href={"/api/google-business/connect?return=" + encodeURIComponent(returnPath)}>
          {connection?.state === "reconnect" ? "Connecter Google Business" : "Reconnecter Google Business"}
        </a>
      </div>
      <details className="rounded-xl border border-emerald-100 bg-white p-3">
        <summary className="cursor-pointer text-sm font-semibold text-slate-900">Aperçu de la publication</summary>
        <p className="mt-3 whitespace-pre-wrap text-sm text-slate-800">{post.summary || "Aucun texte saisi."}</p>
        {post.media?.[0] && <img className="mt-3 max-h-56 rounded-lg object-contain" src={post.media[0].sourceUrl} alt="Visuel du post Google Business" />}
        {post.callToAction ? <a className="mt-3 inline-block font-semibold text-emerald-800 underline"
          href={post.callToAction.url} target="_blank" rel="noreferrer">En savoir plus</a> : <p className="mt-3 text-sm text-slate-600">Sans bouton</p>}
      </details>
      <div className="flex flex-wrap items-end gap-2">
        {editableSchedule && <label className="grid gap-1 text-sm font-semibold text-slate-800">Date et heure de Paris
          <input type="datetime-local" value={date} onChange={event => setDate(event.target.value)} disabled={active}
            className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-slate-900" />
        </label>}
        {editableSchedule && <button type="button" className={button} disabled={active || !date || invalidLink}
          onClick={() => action("schedule")}>{!phase && canCancel ? "Confirmer la programmation sur Google" : canCancel ? "Modifier la programmation" : "Planifier sur Google"}</button>}
        {canCancel && <button type="button" className={button} disabled={active} onClick={() => action("cancel")}>Annuler la programmation</button>}
        {sendable && <button type="button" className={button} disabled={active || !post.summary || invalidLink}
          onClick={() => action("publish")}>Publier maintenant</button>}
        {canRefresh && <button type="button" className={button} disabled={active} onClick={() => action("refresh")}>Actualiser le statut Google</button>}
        {phase === "rejected" && <button type="button" className={button} disabled={active} onClick={() => action("reset")}>Corriger la publication refusée</button>}
      </div>
      {invalidLink && <p className="text-sm font-semibold text-red-800">Saisis une URL HTTP ou HTTPS valide pour « En savoir plus ».</p>}
      {error && <p role="alert" className="text-sm font-semibold text-red-800">{error}</p>}
    </section>
  );
}
