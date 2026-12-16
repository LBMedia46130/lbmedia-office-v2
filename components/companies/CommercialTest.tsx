"use client";

import { useEffect, useRef, useState } from "react";
import { testAddress } from "@/lib/test-address";

type Quote = {
  key:string; fingerprint:string; company:string; subject:string;
  files:string[]; recipient:string; to:string;
};
const refreshEvent = "lbmedia-test-history";
const secondary = "rounded-xl border border-blue-300 bg-white px-4 py-3 text-sm font-bold text-blue-800 hover:bg-blue-50 disabled:opacity-50";

export function CommercialTestButton({url,payload,disabled}:{
  url:string; payload:Record<string,unknown>; disabled:boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const [busy,setBusy] = useState(false);
  const [quote,setQuote] = useState<Quote & {source:string}>();
  const [notice,setNotice] = useState("");
  const [error,setError] = useState(false);
  const source = JSON.stringify([url,payload]);

  async function submit(confirming:boolean) {
    if (lock.current || disabled || (confirming && (!quote || source !== quote.source))) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    setError(false);
    try {
      const test = confirming
        ? {stage:"confirm", key:quote?.key, fingerprint:quote?.fingerprint}
        : {stage:"prepare"};
      const response = await fetch(url,{
        method:"PUT", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({...payload,test}),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        setError(true);
        setNotice(result.message || "Test indisponible. Consultez l’historique avant de continuer.");
      } else if (confirming) {
        setNotice(result.message);
      } else if (result.to === testAddress && result.key && result.fingerprint) {
        setQuote({...result,source});
        dialog.current?.showModal();
      } else throw Error();
    } catch {
      setError(true);
      setNotice(confirming ? "Résultat inconnu. Vérifiez Exchange et l’historique avant tout nouvel essai." : "Préparation du test impossible.");
    } finally {
      if (confirming) {
        dialog.current?.close();
        setQuote(undefined);
        window.dispatchEvent(new Event(refreshEvent));
      }
      lock.current = false;
      setBusy(false);
    }
  }

  return <div className="min-w-0 max-w-full">
    <button className={secondary} type="button" disabled={disabled || busy} onClick={()=>submit(false)}>
      {busy ? "Test en cours…" : "Envoyer un e-mail de test"}
    </button>
    {notice && <p role="status" className={"mt-2 max-w-md text-sm " + (error?"text-red-700":"text-emerald-800")}>{notice}</p>}
    <dialog ref={dialog} aria-label="Confirmer l’envoi de test"
      onCancel={event=>{if(lock.current) event.preventDefault()}}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[min(30rem,92vw)] overflow-y-auto rounded-3xl bg-white p-6 text-left text-slate-900 shadow-xl backdrop:bg-slate-950/50">
      {quote && <>
        <p className="text-xs font-bold uppercase tracking-widest text-blue-700">Test interne · LBMedia</p>
        <h2 className="my-3 text-xl font-bold">Envoyer un e-mail de test</h2>
        <div className="rounded-xl bg-blue-50 p-4 text-sm text-blue-900">
          Destinataire unique
          <strong className="block text-base">{testAddress}</strong>
        </div>
        <dl className="my-4 space-y-3 break-words text-sm">
          {[["Entreprise",quote.company],["Objet",quote.subject],["Pièces jointes",quote.files.join(" · ") || "Aucun PDF"]].map(([label,value])=>
            <div key={label}><dt className="font-semibold text-slate-500">{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <p className="break-words text-sm leading-5 text-slate-600">Aucun envoi au prospect ({quote.recipient}). Le brouillon et le suivi commercial restent inchangés.</p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" className={secondary} disabled={busy} onClick={()=>dialog.current?.close()}>Annuler</button>
          <button type="button" disabled={busy || disabled || source !== quote.source} onClick={()=>submit(true)}
            className="rounded-xl bg-blue-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">
            {busy ? "Envoi du test…" : "Confirmer l’envoi du test"}
          </button>
        </div>
      </>}
    </dialog>
  </div>;
}

type Entry = {created_at:string; test_recipient:string; status:string; subject:string; test_type:string; reversed_at:string|null};
const labels:Record<string,string> = {
  pending:"En cours ou à vérifier", accepted:"Accepté par Exchange",
  failed:"Échec", uncertain:"Résultat incertain · vérifier Exchange",
};
export function TestHistory({id}:{id:string}) {
  const [open,toggle] = useState(false);
  const [entries,show] = useState<Entry[]|null>();
  useEffect(()=>{
    if(!open) return;
    let active = true;
    let generation = 0;
    async function read() {
      const request = ++generation;
      try {
        const response = await fetch("/api/audit-prospections/"+id+"/test-email",{cache:"no-store"});
        if (!response.ok) throw Error();
        const data = await response.json();
        if (active && generation===request) show(data);
      } catch { if(active && generation===request) show(null); }
    }
    void read();
    window.addEventListener(refreshEvent,read);
    return ()=>{active=false; window.removeEventListener(refreshEvent,read)};
  },[id,open]);
  return <details onToggle={e=>{toggle(e.currentTarget.open); if(!e.currentTarget.open) show(undefined)}} className="my-3 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
    <summary className="cursor-pointer font-semibold">Historique des tests internes</summary>
    {entries === undefined ? "Chargement…" : entries === null ? "Historique indisponible." : !entries.length ? "Aucun test enregistré." :
      <ol aria-label="30 derniers tests">{entries.map((e,i)=><li className="mt-3 break-words border-t border-slate-100 pt-2" key={i}>
        <strong>{new Date(e.created_at).toLocaleString("fr-FR",{timeZone:"Europe/Paris"})} · {labels[e.status]}</strong>
        <p>{e.test_recipient} · {e.subject}</p>
        {e.test_type==="reclassified" && <p>{e.reversed_at ? "Requalification annulée" : "Ancien envoi requalifié en test interne"}</p>}
      </li>)}</ol>}
  </details>;
}
