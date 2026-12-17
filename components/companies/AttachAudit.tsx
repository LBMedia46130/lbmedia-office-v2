"use client";
import { useState } from "react";

type Company = { id: string; name: string; website: string | null };

export default function AttachAudit({
  auditId,
  refresh,
}: {
  auditId: string;
  refresh: () => Promise<void>;
}) {
  const [companies, setCompanies] = useState<Company[] | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const button =
    "rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 disabled:opacity-50";
  async function act() {
    setError("");
    setBusy(true);
    try {
      const response = companies
        ? await fetch("/api/audit/" + auditId, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ companyId: selected }),
          })
        : await fetch("/api/companies");
      const data = await response.json();
      if (!response.ok) throw new Error(data.message);
      if (!companies) setCompanies(data.companies);
      else {
        setCompanies(null);
        await refresh();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Rattachement indisponible.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      {companies && (
        <div className="grid w-56 gap-2">
          <input
            type="search"
            className={button}
            placeholder="Rechercher une entreprise"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected("");
            }}
          />
          <select
            aria-label="Entreprise à rattacher"
            className={button + " w-full"}
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
          >
            <option value="">Choisir une entreprise</option>
            {companies
              .filter((c) =>
                (c.name + " " + (c.website || ""))
                  .toLowerCase()
                  .includes(query.trim().toLowerCase()),
              )
              .map((c) => (
                <option value={c.id} key={c.id}>
                  {c.name} {c.website}
                </option>
              ))}
          </select>
          <button
            className={button}
            disabled={busy}
            onClick={() => {
              setCompanies(null);
              setSelected("");
              setQuery("");
              setError("");
            }}
          >
            Annuler
          </button>
        </div>
      )}
      <button
        className={button}
        disabled={busy || (!!companies && !selected)}
        onClick={act}
      >
        {companies ? "Confirmer" : "Rattacher"}
      </button>
      {error && (
        <p role="alert" className="max-w-56 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
