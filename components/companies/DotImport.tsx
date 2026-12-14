"use client";

import { Fragment, useRef, useState } from "react";
import type { Preview, Report } from "@/lib/dot";
import DotDetails, { presence } from "./DotDetails";

const labels = {
  new: "Nouvelle entreprise",
  existing: "Entreprise existante",
  possible: "Doublon potentiel",
  duplicate: "Opportunité déjà importée",
  invalid: "Données invalides",
};
const primary =
  "rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-50";
const secondary =
  "rounded-xl border border-slate-300 bg-white px-4 py-2 font-semibold hover:bg-slate-50";
type Choices = Record<number, string>;

export default function DotImport() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [raw, setRaw] = useState("");
  const [rows, setRows] = useState<Preview[]>([]);
  const [report, setReport] = useState<Report>();
  const [choices, setChoices] = useState<Choices>({});
  const [selected, setSelected] = useState<number[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [readOnly, setReadOnly] = useState(false);
  const lock = useRef(false);
  function reset(value: string) {
    setRaw(value);
    setReport(undefined);
    setRows([]);
    setError("");
    setSelected([]);
    setChoices({});
  }
  async function submit(action: "preview" | "import") {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/companies/dot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          raw,
          choices: Object.fromEntries(selected.map((i) => [i, choices[i]])),
        }),
      });
      const data = await response.json();
      if (!response.ok || !(data.rows || data.report)) {
        setError(data.message || "Session expirée. Reconnectez-vous.");
        return;
      }
      reset(raw);
      if (data.rows) {
        setReadOnly(data.readOnly === true);
        const list: Preview[] = data.rows;
        const safe = list.flatMap((r, i) => (r.status === "new" ? [i] : []));
        setChoices(Object.fromEntries(safe.map((i) => [i, "create"])));
        setSelected(safe);
        setRows(list);
      } else setReport(data.report);
    } catch {
      setError(
        "Réponse indisponible. Relancez l’analyse pour vérifier les enregistrements.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function toggle(i: number, on: boolean) {
    setSelected((prev) =>
      on ? [...new Set([...prev, i])] : prev.filter((n) => n !== i),
    );
  }
  const missingParent = selected.some((i) => {
    const parent = rows[i]?.shared;
    return (
      parent &&
      choices[i] === "line:" + parent &&
      !selected.includes(parent - 1)
    );
  });
  return (
    <div className="mt-5 flex justify-end text-sm">
      <button className={primary} onClick={() => dialog.current?.showModal()}>
        Importer une veille Dot
      </button>
      <dialog
        ref={dialog}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        onClose={() => reset("")}
        aria-label="Importer une veille Dot"
        className="m-auto max-h-[92dvh] w-[96vw] max-w-7xl rounded-3xl bg-white text-slate-900 shadow-xl backdrop:bg-slate-950/50"
      >
        <fieldset disabled={busy} className="min-w-0 p-5 sm:p-8">
          <p className="text-xs font-bold uppercase tracking-widest text-blue-600">
            Prospection · Dot 1.1
          </p>
          <h2 className="my-3 text-2xl font-bold">
            {report ? "Compte rendu de la veille" : "Importer une veille Dot"}
          </h2>
          {report ? (
            <div className="space-y-3">
              <div className="grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
                <p>
                  Entreprises créées <strong>{report.created}</strong>
                </p>
                <p>
                  Opportunités rattachées à des fiches existantes{" "}
                  <strong>{report.attached}</strong>
                </p>
                <p>
                  Doublons ignorés <strong>{report.ignored}</strong>
                </p>
                <p>
                  Éléments non sélectionnés <strong>{report.skipped}</strong>
                </p>
              </div>
              {report.errors.map((e) => (
                <p key={e} className="text-red-700">
                  {e}
                </p>
              ))}
              {report.links.map(({ name, id }, i) => (
                <a
                  key={i}
                  href={"/companies/" + id}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block font-semibold text-blue-700"
                >
                  Ouvrir la fiche · {name} ↗
                </a>
              ))}
            </div>
          ) : !rows.length ? (
            <>
              <p>
                Collez le JSON ou choisissez un fichier .json de 1 Mo et 100
                opportunités maximum.
              </p>
              <textarea
                aria-label="Contenu JSON"
                className="my-4 h-52 w-full rounded-xl border border-slate-300 p-4 font-mono"
                value={raw}
                onChange={(e) => reset(e.target.value)}
              />
              <input
                type="file"
                aria-label="Fichier JSON"
                accept=".json"
                className="max-w-full file:mr-3 file:rounded-xl file:bg-blue-50 file:px-4 file:py-2 file:text-blue-700"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  reset("");
                  if (
                    !file.name.toLowerCase().endsWith(".json") ||
                    file.size > 1000000
                  )
                    return setError(
                      "Choisissez un fichier .json de 1 Mo maximum.",
                    );
                  setBusy(true);
                  try {
                    reset(await file.text());
                  } catch {
                    setError("Impossible de lire ce fichier.");
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </>
          ) : (
            <>
              <p>
                Seules les nouvelles fiches sont présélectionnées. Confirmez
                chaque rapprochement avant de sélectionner la ligne. Les fiches
                existantes restent intactes.
              </p>
              <div className="my-4 flex flex-wrap gap-2">
                <button
                  className={secondary}
                  onClick={() =>
                    setSelected(rows.flatMap((_, i) => (choices[i] ? [i] : [])))
                  }
                >
                  Tout sélectionner
                </button>
                <button className={secondary} onClick={() => setSelected([])}>
                  Tout désélectionner
                </button>
                <button className={secondary} onClick={() => reset(raw)}>
                  Modifier le JSON
                </button>
              </div>
              <div className="max-h-[48dvh] overflow-auto rounded-xl border border-slate-200">
                <table className="w-full text-left text-sm [&_td]:p-3 [&_th]:p-3">
                  <thead className="sticky top-0 bg-slate-100">
                    <tr>
                      {[
                        "Choix",
                        "Entreprise",
                        "Commune (dép.)",
                        "Activité",
                        "Supports",
                        "Priorité",
                        "Site",
                        "Rapprochement",
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(
                      (
                        {
                          item: d,
                          status,
                          error: issue,
                          matches,
                          related,
                          shared,
                        },
                        i,
                      ) => (
                        <Fragment key={i}>
                          <tr className="border-t border-slate-200 align-top">
                            <td>
                              <input
                                aria-label={"Ligne " + (i + 1)}
                                type="checkbox"
                                disabled={!choices[i]}
                                checked={selected.includes(i)}
                                onChange={(e) => toggle(i, e.target.checked)}
                              />
                            </td>
                            <td className="font-semibold">
                              {i + 1}. {d?.entreprise}
                            </td>
                            <td>
                              {[d?.ville, d?.departement]
                                .filter(Boolean)
                                .join(" · ")}
                            </td>
                            <td>{d?.activite}</td>
                            <td className="capitalize">
                              {d?.activites.join(" + ")}
                            </td>
                            <td>{d?.priorite || "—"}</td>
                            <td>
                              {d && presence(d.presence_site, d.site_internet)}
                            </td>
                            <td className="min-w-56">
                              <strong
                                className={
                                  status === "new"
                                    ? "text-emerald-700"
                                    : status === "invalid"
                                      ? "text-red-700"
                                      : "text-amber-800"
                                }
                              >
                                {status === "duplicate" && issue
                                  ? "Doublon interne"
                                  : labels[status]}
                              </strong>
                              {issue && <p>{issue}</p>}
                              {shared ? (
                                <p>
                                  Si c’est le même établissement, choisissez la
                                  fiche de la ligne {shared}.
                                </p>
                              ) : (
                                related && (
                                  <p>
                                    Proche de la ligne {related}. Si la fiche
                                    est commune, importez-la puis relancez
                                    l’analyse.
                                  </p>
                                )
                              )}
                              {(status === "existing" ||
                                status === "possible") && (
                                <select
                                  aria-label={"Décision ligne " + (i + 1)}
                                  className="mt-2 block w-56 rounded-lg border p-2"
                                  value={choices[i] || ""}
                                  onChange={(e) => {
                                    setChoices({
                                      ...choices,
                                      [i]: e.target.value,
                                    });
                                    toggle(i, !!e.target.value);
                                  }}
                                >
                                  <option value="">Choisir une action…</option>
                                  {shared && (
                                    <option value={"line:" + shared}>
                                      Rattacher à la ligne {shared} ·{" "}
                                      {rows[shared - 1].item?.entreprise}
                                    </option>
                                  )}
                                  {matches.map((m) => (
                                    <option key={m.id} value={m.id}>
                                      Rattacher à {m.label}
                                    </option>
                                  ))}
                                  {!matches.some((m) => m.exact) && (
                                    <option value="distinct">
                                      Confirmer une fiche distincte
                                    </option>
                                  )}
                                </select>
                              )}
                              {matches.map((m) => (
                                <a
                                  key={m.id}
                                  className="mt-1 block max-w-xs text-blue-700 underline"
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  href={"/companies/" + m.id}
                                >
                                  {m.label} ↗
                                </a>
                              ))}
                            </td>
                          </tr>
                          {d && (
                            <tr>
                              <td colSpan={8}>
                                <DotDetails item={d} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {!!rows.length && readOnly && (
            <p className="mt-3 text-blue-800">
              Prévisualisation en lecture seule. Aucune donnée ne sera
              enregistrée.
            </p>
          )}
          {missingParent && (
            <p role="alert" className="mt-3 text-amber-800">
              Sélectionnez aussi la ligne qui crée la fiche commune.
            </p>
          )}
          {error && (
            <p role="alert" className="mt-3 text-red-700">
              {error}
            </p>
          )}
          <div className="mt-5 flex flex-wrap justify-end gap-3">
            <button
              className={secondary}
              onClick={() => dialog.current?.close()}
            >
              {report ? "Fermer" : "Annuler"}
            </button>
            <button
              className={secondary}
              disabled={!raw.trim()}
              onClick={() => submit("preview")}
            >
              {rows.length || report ? "Relancer l’analyse" : "Analyser"}
            </button>
            {!!rows.length && (
              <button
                className={primary}
                disabled={!selected.length || missingParent || readOnly}
                onClick={() => submit("import")}
              >
                Importer la sélection ({selected.length})
              </button>
            )}
            {busy && <span role="status">Traitement en cours…</span>}
          </div>
        </fieldset>
      </dialog>
    </div>
  );
}
