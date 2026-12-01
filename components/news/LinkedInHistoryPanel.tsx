"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Publication } from "@/lib/news";
import type { LinkedInHistory } from "@/lib/linkedin-contract";

const labels: Record<string, string> = {
  reserved: "Préparation en cours", sending: "Envoi commencé — résultat à confirmer",
  succeeded: "Diffusion enregistrée", rejected: "Échec confirmé", uncertain: "Résultat incertain",
  cancelled: "Absence déclarée manuellement", legacy_imported: "Diffusion historique importée",
  send_reserved: "Tentative réservée", send_started: "Envoi commencé", send_succeeded: "Diffusion enregistrée",
  send_rejected: "Refus confirmé", send_uncertain: "Résultat incertain",
  deletion_declared_and_reset: "Suppression déclarée et remise en brouillon",
  uncertainty_resolved: "Résolution manuelle",
};
const date = (value: string) => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
const safeHref = (value: string) => /^https?:\/\//i.test(value) ? value : undefined;
type Props = { id: string; revision: number | undefined; status: string; refreshKey: number; disabled: boolean;
  onHistory: (history: LinkedInHistory | null) => void; onPublication: (publication: Publication) => void; onReload: () => void };

export default function LinkedInHistoryPanel({ id, revision, status, refreshKey, disabled, onHistory, onPublication, onReload }: Props) {
  const [history, setHistory] = useState<LinkedInHistory | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [checked, setChecked] = useState(false);
  const [workersStopped, setWorkersStopped] = useState(false);
  const [resolution, setResolution] = useState("");
  const [postId, setPostId] = useState("");
  const action = useRef<{ key: string; requestId: string } | null>(null);
  const inFlight = useRef(false);
  const loadSequence = useRef(0);
  const load = useCallback(async (signal?: AbortSignal) => {
    const sequence = ++loadSequence.current;
    try {
      const response = await fetch(`/api/publications/${id}/linkedin-history`, { cache: "no-store", signal });
      const data = await response.json();
      if (signal?.aborted || sequence !== loadSequence.current) return;
      if (!response.ok || !data.success) throw new Error(data.message || "Historique indisponible. Recharge avant toute action.");
      setHistory(data); onHistory(data); setLoadError("");
    } catch (e) {
      if (signal?.aborted || sequence !== loadSequence.current) return;
      setLoadError(e instanceof Error ? e.message : "Historique indisponible."); onHistory(null);
    }
  }, [id, onHistory]);
  useEffect(() => {
    const controller = new AbortController();
    const initial = setTimeout(() => void load(controller.signal), 0);
    const interval = setInterval(() => { if (!inFlight.current) void load(controller.signal); }, 10_000);
    return () => { controller.abort(); clearTimeout(initial); clearInterval(interval); };
  }, [load, revision, status, refreshKey]);

  async function perform(kind: "reset" | "resolve") {
    if (inFlight.current || !history || history.mode !== "transactional" || revision === undefined) return;
    if (history.revision !== revision) { setError("Recharge les données avant de poursuivre cette action."); return; }
    const attempt = history.attempts.find(a => ["reserved", "sending", "uncertain"].includes(a.state));
    if (kind === "reset" && (!deleted || !window.confirm("Confirmer que le précédent post a été supprimé manuellement sur LinkedIn ? Office ne vérifie pas cette suppression par API."))) return;
    if (kind === "resolve" && (!attempt || !checked || !workersStopped || !resolution ||
      !window.confirm("Enregistrer cette vérification manuelle ? Aucun post ne sera créé. Une absence déclarée doit être certaine avant toute nouvelle diffusion."))) return;
    inFlight.current = true; setBusy(true); setError(""); setMessage("");
    const key = `${kind}:${revision}:${attempt?.id || ""}:${resolution}:${postId}`;
    if (action.current?.key !== key) action.current = { key, requestId: crypto.randomUUID() };
    try {
      const response = await fetch(`/api/publications/${id}/${kind === "reset" ? "reset-linkedin" : "resolve-linkedin"}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision, request_id: action.current.requestId, confirmed: true,
          ...(kind === "resolve" ? { attempt_id: attempt!.id, resolution, workers_stopped: true, external_post_id: postId || null } : {}) }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || "Action non confirmée. Consulte l’historique.");
      if (result.publication) onPublication(result.publication);
      setMessage(result.message); setDeleted(false); setChecked(false); setWorkersStopped(false);
    } catch (e) { setError(e instanceof Error ? e.message : "Résultat de l’action inconnu. Recharge l’historique."); }
    finally { await load(); inFlight.current = false; setBusy(false); }
  }
  const unresolved = history?.attempts.find(a => ["reserved", "sending", "uncertain"].includes(a.state));
  if (history?.mode === "legacy" && !loadError && !error) return null;
  return <section className="mb-5 rounded-2xl border border-sky-200 bg-sky-50/50 p-5" aria-label="Suivi LinkedIn">
    <h4 className="font-bold text-slate-950">Suivi des diffusions LinkedIn</h4>
    {error && <p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}
    {loadError && <p role="alert" className="mt-3 text-sm text-red-800">{loadError}</p>}
    {message && <p role="status" className="mt-3 text-sm text-emerald-800">{message}</p>}
    {!history && <p className="mt-2 text-sm">Chargement du suivi ; les actions restent bloquées jusqu’à vérification.</p>}
    {history?.mode === "paused" && <p className="mt-2 text-sm">Le parcours LinkedIn est suspendu. Les données et programmations sont conservées.</p>}
    {history?.mode === "transactional" && history.revision !== revision && <p role="status" className="mt-2 text-sm text-amber-900">
      Cette publication a changé sur le serveur. Recharge la page avant de continuer ; les champs ouverts ne seront pas écrasés automatiquement.
      <button type="button" className="ml-2 font-semibold underline" onClick={onReload}>Recharger les données</button>
    </p>}
    {history?.visualLocked && <p className="mt-2 text-sm text-slate-700">Le visuel historique est conservé. Un retour en brouillon ne déverrouille pas l’image commune.</p>}
    {!unresolved && history?.attempts[0]?.state === "rejected" && <p role="status" className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">
      Échec confirmé : {history.attempts[0].error_message || "La publication a été refusée avant sa diffusion."} Tu peux corriger le brouillon puis le valider à nouveau.
    </p>}
    {history?.mode === "transactional" && status === "published" && !unresolved && <div className="mt-4 space-y-3">
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={deleted} onChange={e => setDeleted(e.target.checked)} />
        Je déclare avoir supprimé le précédent post sur LinkedIn. Cette suppression n’est pas vérifiée par l’API.</label>
      <button type="button" disabled={!deleted || busy || disabled} onClick={() => void perform("reset")}
        className="rounded-xl bg-sky-700 px-4 py-2 font-semibold text-white disabled:opacity-50">Remettre en brouillon</button>
    </div>}
    {unresolved && <div className="mt-4 space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
      <p className="font-semibold text-amber-950">{labels[unresolved.state]}</p>
      <p className="text-sm">Ne republie pas automatiquement. Vérifie LinkedIn et attends la fin de l’ancien traitement avant de résoudre ce résultat.</p>
      {unresolved.error_message && <p className="text-sm">{unresolved.error_message}</p>}
      <label className="block text-sm">Résultat de ma vérification
        <select value={resolution} onChange={e => { setResolution(e.target.value); if (e.target.value !== "published") setPostId(""); }} className="mt-1 block w-full rounded-lg border p-2">
          <option value="">Choisir après vérification</option>
          {unresolved.state !== "reserved" && <option value="published">Le post existe sur LinkedIn</option>}
          <option value="not_published">Aucun post correspondant n’existe</option>
        </select>
      </label>
      {resolution === "published" && <label className="block text-sm">Identifiant LinkedIn, si disponible (urn:li:…)
        <input value={postId} onChange={e => setPostId(e.target.value)} className="mt-1 block w-full rounded-lg border p-2" /></label>}
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} />J’ai vérifié manuellement ce résultat sur LinkedIn.</label>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={workersStopped} onChange={e => setWorkersStopped(e.target.checked)} />L’ancien traitement est terminé et ne peut plus envoyer ce post.</label>
      <button type="button" disabled={busy || disabled || !checked || !workersStopped || !resolution} onClick={() => void perform("resolve")}
        className="rounded-xl bg-amber-800 px-4 py-2 font-semibold text-white disabled:opacity-50">Enregistrer la résolution manuelle</button>
    </div>}
    <button type="button" onClick={() => void load()} disabled={busy} className="mt-3 text-sm font-semibold text-sky-800 underline">Actualiser le suivi</button>
    {!!history?.attempts.length && <div className="mt-4 space-y-3"><h5 className="font-semibold">Historique des diffusions (50 dernières tentatives)</h5>
      {history.attempts.map(a => <details key={a.id} className="rounded-xl border bg-white p-3">
        <summary className="cursor-pointer text-sm font-semibold">{date(a.created_at)} — {labels[a.state] || a.state}</summary>
        {a.error_message && <p className="mt-2 text-sm text-red-800">{a.error_message}</p>}
        <p className="mt-2 text-xs text-slate-600">{a.source === "legacy" ? "Instantané historique reconstitué ; le texte réellement diffusé à l’époque peut être inconnu." : "Contenu capturé avant l’envoi."}</p>
        <pre className="mt-2 whitespace-pre-wrap font-sans text-sm">{typeof a.snapshot.content === "string" ? a.snapshot.content : "Contenu inconnu"}</pre>
        {typeof a.snapshot.image_alt === "string" && <p className="mt-2 text-xs">Texte ALT : {a.snapshot.image_alt}</p>}
        {typeof a.snapshot.image_url === "string" && safeHref(a.snapshot.image_url) && <a className="mt-2 block text-sm text-sky-800 underline" target="_blank" rel="noreferrer" href={safeHref(a.snapshot.image_url)}>Visuel archivé</a>}
        {a.published_url && safeHref(a.published_url) && <a className="mt-2 block text-sm text-sky-800 underline" target="_blank" rel="noreferrer" href={safeHref(a.published_url)}>Référence de diffusion (peut avoir été supprimée)</a>}
      </details>)}
      {history.events.filter(e => ["deletion_declared_and_reset", "uncertainty_resolved"].includes(e.event_type)).map(e => <p key={e.id} className="text-sm text-slate-700">
        {date(e.created_at)} — {labels[e.event_type]}. {e.deletion_declared ? "Suppression déclarée par l’utilisateur, non vérifiée par API." : e.reason_message}
      </p>)}
    </div>}
  </section>;
}
