"use client";
import { CommercialTestButton } from "@/components/companies/CommercialTest";
import { facts, factKeys, consistentFacts } from "@/lib/dot-facts";
import CommercialEmailPreview from "@/components/companies/CommercialEmailPreview";
import { composeCommercialEmail } from "@/lib/email-signature";
import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  approaches,
  sections,
  type Work,
  type Draft,
  type Approach,
} from "@/lib/dot-prospection";

const primary =
  "rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50";
const secondary =
  "rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50";
const input =
  "mt-1 block w-full rounded-xl border border-slate-300 bg-white p-3 text-sm font-normal text-slate-800";
const panel = "rounded-3xl bg-white p-6 shadow-sm space-y-4";
function snapshot(w: Work): Draft {
  const { previous, ...rest } = w;
  void previous;
  return rest;
}
export default function DotProspection({
  initial,
  url,
  revision,
  addresses,
  callAllowed,
  active,
  audit,
  archived = false,
}: {
  initial: Work;
  url: string;
  revision: string | null;
  addresses: string[];
  callAllowed: boolean;
  active: boolean;
  audit: boolean;
  archived?: boolean;
}) {
  const router = useRouter();
  const [work, set] = useState(initial);
  const [saved, save] = useState({ revision, work: initial });
  const [tab, select] = useState<"email" | "call" | "analysis">(
    archived && initial.call ? "call" : !addresses.length ? "call" : "email",
  );
  const [notice, notify] = useState("");
  const [error, warn] = useState("");
  const [busy, wait] = useState("");
  const [confirm, ask] = useState(false);
  const lock = useRef(false);
  const [review, reviewAddresses] = useState(addresses);
  const [uncertain, blockSend] = useState(false);
  const dirty =
    !saved.revision || JSON.stringify(saved.work) !== JSON.stringify(work);
  function change(values: Partial<Draft>) {
    set({ ...work, ...values });
    ask(false);
    notify(values.orientation && (work.body || work.call || work.analysis)
      ? "Approche modifiée. Les textes existants sont conservés. Révisez-les avec Pénélope pour appliquer ce choix."
      : "");
    warn("");
  }
  function restore() {
    if (!work.previous) return;
    set({ ...work.previous, previous: snapshot(work) });
    ask(false);
    notify("Version précédente restaurée. Enregistrez pour la conserver.");
  }
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify("Texte copié.");
    } catch {
      warn("Copie indisponible. Sélectionnez le texte pour le copier.");
    }
  }
  async function run(action: string) {
    if (lock.current || archived) return;
    lock.current = true;
    wait(action);
    notify("");
    warn("");
    ask(false);
    let smtpRequested = false;
    try {
      let revision = saved.revision;
      if (action === "send" && dirty) {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "save",
            revision,
            work:
              saved.revision && work.previous === saved.work.previous
                ? { ...work, previous: snapshot(saved.work) }
                : work,
          }),
        });
        const entry = await res.json();
        if (
          !res.ok ||
          !entry.success ||
          !entry.revision ||
          entry.work.recipient !== work.recipient
        ) {
          warn(
            entry.message || "Brouillon non enregistré. Aucun envoi effectué.",
          );
          return;
        }
        revision = entry.revision;
        set(entry.work);
        save({ revision, work: entry.work });
      }
      smtpRequested = action === "send";
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          revision,
          action,
          ...(action === "send"
            ? {
                confirmedRecipientEmail: work.recipient,
                addresses,
                reviewedAddresses: confirm ? JSON.stringify(review) : undefined,
              }
            : {
                work:
                  action === "save" &&
                  saved.revision &&
                  work.previous === saved.work.previous
                    ? { ...work, previous: snapshot(saved.work) }
                    : work,
              }),
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        if (action === "send" && result.addresses) {
          reviewAddresses(result.addresses);
          ask(result.addresses.includes(work.recipient));
        } else if (action === "send" && response.status >= 500) {
          blockSend(true);
          router.refresh();
        }
        warn(result.message || "Opération impossible. Vérifiez la fiche.");
        return;
      }
      if (action === "save") {
        set(result.work);
        save({ revision: result.revision, work: result.work });
        notify("Brouillon enregistré. Aucun envoi effectué.");
      } else if (action === "send") {
        blockSend(true);
        notify(result.message);
        router.refresh();
      } else {
        const keepSubject = action === "email" && work.subject.trim() && work.manualSubject !== false;
        set({
          ...work,
          ...result.result,
          ...(action === "email" && { manualSubject: !!keepSubject }),
          ...(keepSubject && { subject: work.subject }),
          previous: snapshot(work),
        });
        notify("Proposition de Pénélope à relire. Aucun envoi effectué.");
      }
    } catch {
      if (smtpRequested) blockSend(true);
      warn(
        smtpRequested
          ? "Résultat incertain. Vérifiez Exchange et l’historique avant toute nouvelle action."
          : "Réponse indisponible. Le contenu reste affiché.",
      );
    } finally {
      lock.current = false;
      wait("");
    }
  }
  const canSend =
    active &&
    work.recipient &&
    addresses.includes(work.recipient) &&
    work.subject.trim() &&
    work.body.trim() &&
    consistentFacts(work.subject + " " + work.body, work) &&
    !uncertain;
  return (
    <fieldset disabled={!!busy} className="min-w-0 space-y-4">
      <section className={panel}>
        <h2 className="text-xl font-bold">
          {archived
            ? "Préparation conservée"
            : "Préparer une prospection avec Pénélope"}
        </h2>
        {archived ? (
          <p>{work.orientation}</p>
        ) : (
          <>
            <label className="block text-sm font-semibold">
              Approche commerciale retenue
              <select
                className={input}
                value={work.orientation}
                onChange={(e) =>
                  change({ orientation: e.target.value as Approach })
                }
              >
                {approaches.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-semibold">
              Instructions complémentaires pour Pénélope
              <textarea
                className={input}
                maxLength={2000}
                rows={2}
                placeholder="Par exemple, raccourcis le message ou mets en avant le savoir-faire."
                value={work.instructions}
                onChange={(e) => change({ instructions: e.target.value })}
              />
            </label>
            <details className="text-sm">
              <summary className="cursor-pointer font-semibold text-blue-700">
                Faits que je confirme personnellement (
                {work.confirmed?.length || 0})
              </summary>
              <p className="my-2">
                Cochez uniquement ce que vous avez vérifié pour cette
                entreprise. Les autres événements seront écartés. Actualisez
                l’analyse après une modification.
              </p>
              {factKeys.map((k) => (
                <label className="flex items-center gap-2 py-1" key={k}>
                  <input
                    type="checkbox"
                    checked={work.confirmed?.includes(k) ?? false}
                    onChange={(e) =>
                      change({
                        confirmed: e.target.checked
                          ? [...(work.confirmed || []), k]
                          : (work.confirmed || []).filter((f) => f !== k),
                        analysis: null,
                      })
                    }
                  />
                  {facts[k]}
                </label>
              ))}
            </details>
            {audit && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={work.useAudit}
                  onChange={(e) => change({ useAudit: e.target.checked })}
                />
                Utiliser le diagnostic du site existant
              </label>
            )}
          </>
        )}
        <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4">
          {(["analysis", "email", "call"] as const).map((t) => (
            <button
              key={t}
              aria-pressed={tab === t}
              className={
                tab === t
                  ? "rounded-xl bg-blue-100 px-4 py-2 text-sm font-bold text-blue-800"
                  : secondary
              }
              onClick={() => {
                select(t);
                ask(false);
              }}
            >
              {
                {
                  analysis: "Analyse commerciale",
                  email: "E-mail",
                  call: "Trame d’appel",
                }[t]
              }
            </button>
          ))}
        </div>
        {!archived && (
          <button
            className={primary}
            disabled={tab === "call" && !callAllowed}
            onClick={() => run(tab)}
          >
            {busy === tab
              ? "Pénélope prépare votre contenu…"
              : tab === "analysis"
                ? work.analysis
                  ? "Actualiser l’analyse"
                  : "Analyser l’opportunité"
                : tab === "email"
                  ? work.body
                    ? "Retravailler l’e-mail"
                    : "Rédiger l’e-mail"
                  : work.call
                    ? "Retravailler la trame"
                    : "Préparer la trame d’appel"}
          </button>
        )}
        {tab === "analysis" &&
          (work.analysis ? (
            <dl className="space-y-3 text-sm">
              {Object.entries(sections).map(([k, label]) => (
                <div key={k}>
                  <dt className="font-bold text-blue-800">{label}</dt>
                  <dd className="whitespace-pre-line leading-6">
                    {work.analysis?.[k as keyof typeof sections]}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-sm text-slate-600">
              L’analyse distingue les faits, les informations rapportées et les
              hypothèses commerciales.
            </p>
          ))}
        {tab === "call" && (
          <>
            {!callAllowed && (
              <p role="alert">
                Appel bloqué. Consultez le suivi commercial avant toute prise de
                contact.
              </p>
            )}
            <label className="block text-sm font-semibold">
              Trame d’appel
              <textarea
                className={
                  input +
                  " leading-6 [field-sizing:content] min-h-32 max-h-[42rem]"
                }
                readOnly={archived}
                rows={work.call ? 21 : 5}
                maxLength={5000}
                value={work.call}
                onChange={(e) => change({ call: e.target.value })}
                placeholder="Préparez vos questions et votre proposition de rendez-vous."
              />
            </label>
            <button
              className={secondary}
              disabled={
                !work.call || !callAllowed || !consistentFacts(work.call, work)
              }
              onClick={() => copy(work.call)}
            >
              Copier la trame
            </button>
          </>
        )}
        {tab === "email" && (
          <>
            {addresses.length ? (
              <label className="block text-sm font-semibold">
                Destinataire
                <select
                  className={input}
                  disabled={archived}
                  value={work.recipient}
                  onChange={(e) =>
                    change({ recipient: e.target.value, greeting: "" })
                  }
                >
                  <option value="">Choisir une adresse</option>
                  {addresses.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="text-sm text-amber-900">
                Sans adresse, vous pouvez préparer le texte et la trame.
                Complétez la fiche pour envoyer.
              </p>
            )}
            {!archived && (
              <details className="text-sm">
                <summary className="cursor-pointer">
                  Salutation · {work.greeting || "Bonjour,"}
                </summary>
                <label className="block mt-2">
                  Civilité et nom confirmés uniquement
                  <input
                    className={input}
                    placeholder="Monsieur Diarra ou Madame Dupont"
                    maxLength={90}
                    value={work.greeting || ""}
                    onChange={(e) => change({ greeting: e.target.value })}
                  />
                </label>
                <p>
                  La prochaine rédaction utilisera cette salutation. Laissez
                  vide en cas de doute.
                </p>
              </details>
            )}
            <label className="block text-sm font-semibold">
              Objet
              <input
                className={input}
                maxLength={240}
                readOnly={archived}
                value={work.subject}
                onChange={(e) => change({ subject: e.target.value, manualSubject: !!e.target.value.trim() })}
              />
            </label>
            {!archived && work.subject.trim() && work.manualSubject !== false && (
              <p className="text-xs text-slate-600">
                Objet conservé en révision. Videz ce champ pour en demander un nouveau.
              </p>
            )}
            <label className="block text-sm font-semibold">
              Message
              <textarea
                className={
                  input +
                  " leading-6 [field-sizing:content] min-h-32 max-h-[42rem]"
                }
                rows={work.body ? 17 : 4}
                maxLength={10000}
                readOnly={archived}
                value={work.body}
                onChange={(e) => change({ body: e.target.value })}
              />
            </label>
            {work.body && (
              <div className="rounded-xl bg-slate-50 p-3 text-sm">
                <strong>Aperçu avant envoi · Aucun PDF</strong>
                <CommercialEmailPreview body={work.body} />
              </div>
            )}
            <button
              className={secondary}
              disabled={!work.body || !consistentFacts(work.body, work)}
              onClick={() =>
                copy(composeCommercialEmail(work.body, "preview").text)
              }
            >
              Copier le message
            </button>
          </>
        )}
      </section>
      {!archived && (
        <section className={panel}>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className={primary}
              disabled={!dirty}
              onClick={() => run("save")}
            >
              {dirty ? "Enregistrer le brouillon" : "Brouillon enregistré"}
            </button>
            {work.previous && (
              <button className={secondary} onClick={restore}>
                Restaurer la version précédente
              </button>
            )}
            {tab === "email" && (
              <button
                className={secondary}
                disabled={!canSend}
                onClick={() =>
                  addresses.length > 1 ||
                  (saved.work.recipient &&
                    saved.work.recipient !== work.recipient)
                    ? ask(true)
                    : run("send")
                }
              >
                {busy === "send" ? "Envoi en cours…" : "Envoyer l’e-mail"}
              </button>
            )}
            {tab === "email" && <CommercialTestButton url={url} disabled={!canSend || dirty || !!busy}
              payload={{action:"send", revision:saved.revision, confirmedRecipientEmail:work.recipient,
                addresses, reviewedAddresses:JSON.stringify(addresses)}} />}
          </div>
          {tab === "email" && (
            <p className="text-xs text-slate-600">
              {work.recipient ? "Destinataire · " + work.recipient + " — " : ""}
              Enregistrez le brouillon avant un test. L’envoi commercial enregistre automatiquement les modifications.
            </p>
          )}
          {!active && <p>Fiche inactive. Envoi désactivé.</p>}
          {confirm && canSend && (
            <div className="space-y-3 rounded-xl bg-amber-50 p-4 text-sm">
              <p>
                Vérifiez l’adresse choisie parmi les coordonnées disponibles.
                Envoyer à <strong>{work.recipient}</strong> avec l’objet «{" "}
                {work.subject} » ?
              </p>
              <button className={primary} onClick={() => run("send")}>
                Confirmer l’envoi
              </button>{" "}
              <button className={secondary} onClick={() => ask(false)}>
                Annuler
              </button>
            </div>
          )}
        </section>
      )}
      {!archived &&
        tab !== "analysis" &&
        !consistentFacts(
          tab === "call" ? work.call : work.subject + " " + work.body,
          work,
        ) && (
          <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm">
            Vérifiez les faits dans « Faits que je confirme personnellement » ou
            retirez les événements non confirmés.
          </p>
        )}
      {notice && (
        <p
          role="status"
          className="rounded-xl bg-blue-50 p-3 text-sm text-blue-900"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded-xl bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
    </fieldset>
  );
}
