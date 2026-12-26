"use client";

import { useEffect, useState } from "react";
import { parisScheduleInput } from "@/lib/wordpress-schedule-time";

type State = { late: boolean; warning?: string; status: string; date: string | null; link: string | null };

export default function WordPressSchedule({ id, officeDate, disabled, onChange }: {
  id: string; officeDate: string | null; disabled: boolean; onChange: () => void;
}) {
  const [state, setState] = useState<State | null>(null);
  const [date, setDate] = useState(() => parisScheduleInput(officeDate));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = `/api/publications/${id}/wordpress-schedule`;

  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const response = await fetch(path, { cache: "no-store", signal: controller.signal });
        const result = await response.json();
        if (!response.ok || !result.success) return setError(result.message);
        if (controller.signal.aborted) return;
        setState(result);
        if (result.status === "future") setDate(parisScheduleInput(result.date));
      } catch {
        if (!controller.signal.aborted) setError("Connexion à WordPress interrompue. Actualise le statut avant de réessayer.");
      }
    }
    void read();
    return () => controller.abort();
  }, [path]);

  async function act(action: "schedule" | "cancel" | "refresh" | "publish") {
    if (busy) return;
    if (action === "schedule" && !window.confirm("Programmer le contenu déjà exporté sur WordPress à l’heure de Paris indiquée ? Les horaires sociaux resteront inchangés.")) return;
    if (action === "publish" && !window.confirm("Publier maintenant le contenu déjà exporté sur WordPress ?")) return;
    if (action === "cancel" && !window.confirm("Annuler cette programmation et remettre l’article en brouillon ?")) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, expectedStatus: state?.status, expectedDate: state?.date, ...(action === "schedule" ? { date } : {}) }) });
      const result = await response.json();
      if (!response.ok || !result.success) return setError(result.message);
      setState(result);
      setDate(result.status === "future" ? parisScheduleInput(result.date) : "");
      onChange();
    } catch {
      setError("Connexion à WordPress interrompue. Actualise le statut avant de réessayer.");
    } finally { setBusy(false); }
  }

  const future = state?.status === "future";
  const mutable = state && ["draft", "pending", "future"].includes(state.status);
  const late = state?.late;
  const label = state?.status === "publish" ? "Publié sur WordPress" : future
    ? late ? "En attente de publication WordPress" : "Programmé sur WordPress"
    : state?.status === "draft" ? "Brouillon WordPress" : state?.status === "private" ? "Article privé" : state?.status === "pending" ? "En attente de relecture" : state ? "Article indisponible" : "Statut WordPress à vérifier";
  const confirmedDate = future && state.date && new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "medium", timeStyle: "short" }).format(new Date(state.date));
  const button = "rounded-xl border border-sky-200 bg-white px-4 py-2 text-sm font-semibold text-sky-900 disabled:opacity-50";

  return <section className="mt-4 grid gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4">
    <p role="status" className="font-semibold">{label}{confirmedDate ? ` · ${confirmedDate} (Paris)` : ""}</p>
    {state?.status !== "future" && state?.status !== "publish" && officeDate &&
      <p className="text-sm">Office conserve une date que WordPress ne confirme pas. Vérifie la programmation avant de la remplacer.</p>}
    {state?.link && <a className="text-sm underline" href={state.link} target="_blank" rel="noreferrer">{future ? "Permalien prévu" : "Lien public WordPress"}</a>}
    {state?.warning && <p role="status" className="text-sm text-amber-900">{state.warning}</p>}
    {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
    {mutable && <p className="text-sm">Ces actions utilisent le contenu déjà envoyé à WordPress. Après une modification, actualise le contenu avant de programmer ou publier.</p>}
    {mutable && <label className="grid min-w-0 w-full max-w-xs gap-1 text-sm font-semibold">
      Date et heure de publication WordPress (Europe/Paris)
      <input type="datetime-local" value={date} onChange={event => setDate(event.target.value)} disabled={disabled || busy}
        className="min-w-0 w-full rounded-xl border border-sky-200 bg-white p-2" />
    </label>}
    <div className="flex flex-wrap gap-2">
      {mutable && <button type="button" className={button} disabled={disabled || busy || !date} onClick={() => void act("schedule")}>
        {future ? "Modifier la programmation" : "Programmer sur WordPress"}</button>}
      {future && <button type="button" className={button} disabled={disabled || busy} onClick={() => void act("cancel")}>Annuler la programmation</button>}
      {mutable && <button type="button" className={button} disabled={disabled || busy} onClick={() => void act("publish")}>Publier maintenant</button>}
      <button type="button" className={button} disabled={disabled || busy} onClick={() => void act("refresh")}>Actualiser le statut WordPress</button>
    </div>
  </section>;
}
