"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Item = { id: string; status: string; content: string; created_at: string; scheduled_at: string | null; published_at: string | null };
const labels: Record<string, string> = { draft: "Brouillon", ready: "Prête", scheduled: "Planifiée", published: "Publiée", failed: "Échec" };
const date = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "medium", timeStyle: "short" });
const field = "mt-2 block w-full rounded-xl border border-sky-200 bg-white px-4 py-3 text-sm font-normal leading-6 text-slate-900 focus:outline-sky-600";
const button = "rounded-xl bg-sky-700 px-4 py-3 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50";

export default function LinkedInFollowUps({ id, revision, disabled, published }: {
  id: string; revision?: number; disabled: boolean; published: boolean;
}) {
  const router = useRouter();
  const endpoint = "/api/publications/" + id + "/follow-ups";
  const [items, setItems] = useState<Item[] | null>(null);
  const [open, setOpen] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [proposal, setProposal] = useState<{ content: string; link: string; hasImage: boolean; requestId: string; revision: number; instructions: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(false);
  const lock = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { signal: controller.signal, cache: "no-store" }).then(async response => {
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!controller.signal.aborted) setItems(result.items);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Impossible de charger les relances. Recharge la fiche.");
    });
    return () => controller.abort();
  }, [endpoint]);

  async function submit(action: "generate" | "save") {
    if (lock.current || disabled || revision === undefined || (action === "save" && !proposal)) return;
    lock.current = true;
    setBusy(true);
    setError("");
    let navigating = false;
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "save" ? { action, ...proposal } : { action, instructions, revision }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        setRetry(action === "save" && response.status >= 500);
        setError(result.message || "Impossible de préparer la relance.");
        return;
      }
      if (action === "save") {
        router.push("/publications/" + result.id);
        navigating = true;
      } else {
        setProposal({ content: result.content, link: result.link, hasImage: result.hasImage,
          requestId: crypto.randomUUID(), revision, instructions });
      }
    } catch {
      setRetry(action === "save");
      setError(action === "save" ? "Réponse non reçue. Réessaie cet enregistrement sans recréer la relance." : "Pénélope est indisponible.");
    } finally {
      if (!navigating) { lock.current = false; setBusy(false); }
    }
  }

  const blocked = disabled || busy || !items || revision === undefined;
  return <section className="mt-5 min-w-0 space-y-4 border-t border-sky-100 pt-5">
    {published && <div>
      <button type="button" className={button} aria-expanded={open} disabled={blocked || retry} onClick={() => setOpen(!open)}>
        Préparer une nouvelle publication LinkedIn
      </button>
      {open && <div className="mt-4 space-y-4 rounded-2xl bg-sky-50 p-3 sm:p-4 text-slate-800">
        <p className="text-sm leading-6">Pénélope propose un nouvel angle à partir de l’article et des publications précédentes. Le post d’origine reste intact.</p>
        <label className="block text-sm font-semibold">Consignes pour Pénélope (facultatif)
          <textarea aria-label="Consignes pour Pénélope" className={field} rows={2} maxLength={2000} value={instructions} disabled={busy || retry}
            placeholder="Ex. Mettre l’accent sur les sauvegardes avant une mise à jour."
            onChange={event => setInstructions(event.target.value)} />
        </label>
        <button type="button" className="rounded-xl border border-sky-300 bg-white px-4 py-2 text-sm font-semibold text-sky-800 disabled:opacity-50"
          disabled={blocked || retry} onClick={() => {
            if (!proposal || window.confirm("Remplacer la proposition et ses modifications ?")) void submit("generate");
          }}>{busy ? "Traitement en cours…" : proposal ? "Générer une autre proposition" : "Rédiger avec Pénélope"}</button>
        {proposal && <>
          <label className="block text-sm font-semibold">Texte de la publication
            <textarea aria-label="Texte de la publication" className={field} rows={7} value={proposal.content} disabled={busy || retry}
              onChange={event => setProposal({ ...proposal, content: event.target.value })} />
          </label>
          <div className="break-words text-sm leading-6">
            <p>Lien ajouté automatiquement</p>
            <a className="break-all font-medium text-sky-800 underline" href={proposal.link} target="_blank" rel="noreferrer">{proposal.link}</a>
            <p>{proposal.hasImage ? "Visuel d’origine repris. Tu pourras le remplacer dans le brouillon." : "Tu pourras ajouter un visuel dans le brouillon."}</p>
          </div>
          <button type="button" className={button} disabled={blocked || !proposal.content.trim()}
            onClick={() => submit("save")}>{retry ? "Réessayer l’enregistrement" : "Enregistrer comme brouillon"}</button>
        </>}
      </div>}
    </div>}
    {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
    {!!items?.length && <div>
      <h5 className="mb-2 font-bold text-slate-950">Publications de relance ({items.length})</h5>
      <ul className="divide-y divide-slate-100">{items.map(item => <li key={item.id}>
        <a href={"/publications/" + item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 hover:text-sky-800">
          <div className="min-w-0 flex-1 basis-48">
            <p className="line-clamp-2 break-words text-sm font-medium">{item.content}</p>
            <p className="mt-1 text-xs text-slate-600">{date.format(new Date(item.published_at || item.scheduled_at || item.created_at))} · Paris</p>
          </div>
          <span className="rounded-lg bg-sky-50 px-3 py-1 text-xs font-bold text-sky-800">{labels[item.status] ?? item.status} →</span>
        </a>
      </li>)}</ul>
    </div>}
  </section>;
}
