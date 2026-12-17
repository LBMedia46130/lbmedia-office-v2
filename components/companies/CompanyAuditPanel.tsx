"use client";

import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import type { WebsiteAuditSummary } from "@/lib/website-audits";
import type { AuditRun } from "@/lib/audit-run";
import AuditLauncher, { siteUrl } from "./AuditLauncher";

type Props = {
  companyId: string;
  website: string | null;
  audits: WebsiteAuditSummary[];
  selected?: string;
  initialOpen: boolean;
  commercial: boolean;
  proposal?: string;
  sentProposal?: string;
  results: ReactNode;
  children: ReactNode;
};

const views = [
  "Résultats",
  "Rapport détaillé",
  "PDF",
  "Historique",
  "Prospection",
] as const;
type View = (typeof views)[number];
const action =
  "rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50";
const date = (value: string) =>
  new Date(value).toLocaleString("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Paris",
  });

export default function CompanyAuditPanel({
  companyId,
  website,
  audits,
  selected,
  initialOpen,
  commercial,
  results,
  proposal,
  sentProposal,
  children,
}: Props) {
  const router = useRouter();
  const [switching, startTransition] = useTransition();
  const [open, setOpen] = useState(initialOpen);
  const [view, setView] = useState<View>(
    commercial ? "Prospection" : "Résultats",
  );
  const [launch, setLaunch] = useState(false);
  const [url, setUrl] = useState(website || "");
  const [run, setRun] = useState<AuditRun | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [documentUrl, setDocumentUrl] = useState("");
  const posting = useRef(false);
  const commerce = useRef<HTMLDivElement>(null);
  const stay = useRef(false);
  function pendingChanges() {
    return !!commerce.current?.querySelector('[data-audit-dirty="true"]');
  }
  const latest = audits[0];
  const current = audits.find((a) => a.id === selected);
  const busy = checking || run?.status === "running";
  const endpoint = `/api/companies/${companyId}/audit-runs`;
  const base = `/companies/${companyId}`;
  const pending = "audit-run-" + companyId;
  const report = `${base}/audits/${selected}`;
  const pdf = `/api/companies/${companyId}/audits/${selected}/pdf`;

  function select(id: string) {
    if (
      id !== selected &&
      pendingChanges() &&
      !window.confirm(
        "Des modifications commerciales peuvent être perdues. Changer d’audit ?",
      )
    )
      return;
    stay.current = true;
    setOpen(true);
    setLaunch(false);
    setView("Résultats");
    setDocumentUrl("");
    startTransition(() =>
      router.replace(base + "?auditId=" + id, { scroll: false }),
    );
  }

  useEffect(() => {
    function protect(e: BeforeUnloadEvent) {
      if (pendingChanges()) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, []);

  // Après un rechargement, seule la lecture est autorisée. Un POST n'est jamais rejoué.
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    let reading = false;
    async function check() {
      if (reading || disposed) return;
      clearTimeout(timer);
      reading = true;
      try {
        const response = await fetch(endpoint, {
          cache: "no-store",
          signal: AbortSignal.timeout(12000),
        });
        if (!response.ok) throw new Error();
        const { run: state }: { run: AuditRun | null } = await response.json();
        if (disposed) return;
        const expected = sessionStorage.getItem(pending);
        if (
          expected &&
          state?.id !== expected &&
          state?.status !== "running" &&
          posting.current
        ) {
          timer = setTimeout(check, 1500);
          return;
        }
        setRun(state);
        setError("");
        setChecking(false);
        if (state?.status === "running") {
          sessionStorage.setItem(pending, state.id);
          timer = setTimeout(check, 2000);
        } else if (expected) {
          sessionStorage.removeItem(pending);
          if (state?.id !== expected) {
            setError(
              "Aucune exécution confirmée. Vérifiez l’historique avant de relancer.",
            );
          } else if (state.audit_id && !stay.current && !pendingChanges()) {
            setOpen(true);
            setLaunch(false);
            setView("Résultats");
            setDocumentUrl("");
            startTransition(() =>
              router.replace(base + "?auditId=" + state.audit_id, {
                scroll: false,
              }),
            );
          }
        }
      } catch {
        if (!disposed) {
          setChecking(true);
          setError(
            "Suivi indisponible. Vérifiez l’état avant de lancer un audit.",
          );
        }
      } finally {
        reading = false;
      }
    }
    void check();
    window.addEventListener("focus", check);
    return () => {
      disposed = true;
      clearTimeout(timer);
      window.removeEventListener("focus", check);
    };
  }, [base, endpoint, pending, revision, router]);

  async function submit() {
    if (busy || posting.current) return;
    const runId = crypto.randomUUID();
    sessionStorage.setItem(pending, runId);
    stay.current = false;
    posting.current = true;
    setChecking(true);
    setError("");
    setRevision((n) => n + 1);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        signal: AbortSignal.timeout(75000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runId, url: siteUrl(url) }),
      });
      const data = await response.json();
      if (data.run && sessionStorage.getItem(pending) === runId)
        sessionStorage.setItem(pending, data.run.id);
      if (!response.ok && response.status < 500) {
        sessionStorage.removeItem(pending);
        setError(data.message || "Lancement refusé.");
        setChecking(false);
        return;
      }
    } catch {
      /* La lecture suivante vérifie une éventuelle réussite côté serveur. */
    } finally {
      posting.current = false;
    }
    setRevision((n) => n + 1);
  }

  return (
    <section
      id="audits"
      className="mt-8 min-w-0 scroll-mt-20 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          className="min-w-0 basis-full text-left sm:flex-1"
          aria-expanded={open}
          aria-controls="audit-workspace"
          onClick={() => setOpen(!open)}
        >
          <span className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-widest text-blue-700">
            Audit du site{" "}
            <span className="rounded-full bg-blue-100 px-2 py-1 tracking-normal">
              {audits.length} audit{audits.length > 1 ? "s" : ""}
            </span>
          </span>
          <span className="mt-2 block break-words text-sm font-semibold">
            {latest?.website_url || "Aucun audit enregistré"}
          </span>
          {latest && (
            <span className="mt-1 block text-xs text-slate-600">
              Dernier audit le {date(latest.created_at)}
            </span>
          )}
          <span className="mt-2 block text-sm font-semibold text-blue-700">
            {open ? "Replier ▴" : "Consulter les audits ▾"}
          </span>
        </button>
        {latest && (
          <span className="rounded-xl bg-blue-100 px-3 py-2 text-xl font-bold text-blue-900">
            {latest.global_score}
            <small className="text-xs"> /100</small>
          </span>
        )}
        <button
          type="button"
          disabled={busy || switching}
          onClick={() => {
            setOpen(true);
            setLaunch(true);
            setUrl(website || "");
          }}
          className="rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          + Nouvel audit
        </button>
      </div>
      <div
        role="status"
        aria-live="polite"
        className="mt-2 break-words text-sm font-medium"
      >
        {run?.status === "running" && (
          <p className="rounded-xl bg-blue-100 p-3 text-blue-900">
            {run.stage === "saving"
              ? "Enregistrement des résultats…"
              : "Analyse du site en cours…"}{" "}
            {run.website_url}
          </p>
        )}
        {run?.error_message && (
          <p className="text-amber-800">
            {run.website_url} · {run.error_message}
          </p>
        )}
        {run?.audit_id && !audits.some((a) => a.id === run.audit_id) && (
          <button className={action} onClick={() => select(run.audit_id!)}>
            Ouvrir le nouvel audit enregistré
          </button>
        )}
        {error && (
          <p className="text-red-700">
            {error}{" "}
            <button
              className="underline"
              onClick={() => {
                setChecking(true);
                setRevision((n) => n + 1);
              }}
            >
              Vérifier l’état
            </button>
          </p>
        )}
      </div>
      <div
        hidden={!open}
        id="audit-workspace"
        className="mt-4 border-t border-slate-200 pt-4"
      >
        {launch && (
          <div className="mb-5 rounded-xl border border-blue-100 bg-white p-4">
            <AuditLauncher
              value={url}
              change={setUrl}
              loading={busy}
              submit={submit}
              sites={[
                ...new Set(
                  [website, ...audits.map((a) => a.website_url)].filter(
                    (v): v is string => !!v,
                  ),
                ),
              ]}
              cancel={() => setLaunch(false)}
            />
          </div>
        )}
        {current && (
          <>
            <label className="block text-xs font-bold text-slate-700">
              Audit sélectionné
              <select
                className="mt-2 w-full min-w-0 truncate rounded-xl border border-slate-300 bg-white p-3 text-sm font-medium"
                value={current.id}
                disabled={switching}
                onChange={(e) => select(e.target.value)}
              >
                {audits.map((a) => (
                  <option value={a.id} key={a.id}>
                    {date(a.created_at)} · {a.website_url} · {a.global_score}
                    /100
                  </option>
                ))}
              </select>
            </label>
            <div className="my-4 flex flex-wrap gap-1 border-b border-slate-200">
              {views.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={view === item}
                  onClick={() => {
                    setView(item);
                    setLaunch(false);
                  }}
                  className={
                    "border-b-2 px-2 py-2 text-sm font-semibold " +
                    (view === item
                      ? "border-blue-600 text-blue-700"
                      : "border-transparent text-slate-600 hover:text-blue-700")
                  }
                >
                  {item}
                </button>
              ))}
            </div>
            {switching ? <p>Chargement de l’audit…</p> : null}
            <div hidden={switching} key={current.id}>
              {view === "Résultats" && (
                <>
                  {results}
                  <button
                    type="button"
                    className={action + " mt-4"}
                    onClick={() => setView("Prospection")}
                  >
                    Accéder à la prospection →
                  </button>
                </>
              )}
              {view === "Historique" && (
                <div className="divide-y divide-slate-200">
                  {audits.map((a) => (
                    <button
                      type="button"
                      key={a.id}
                      onClick={() => select(a.id)}
                      className="flex w-full flex-wrap items-center gap-3 py-4 text-left text-sm hover:text-blue-700"
                    >
                      <span>{date(a.created_at)}</span>
                      <strong className="order-first basis-full break-all sm:order-none sm:flex-1">
                        {a.website_url}
                      </strong>
                      <span>{a.global_score}/100</span>
                      <span className="font-semibold text-blue-700">
                        Ouvrir →
                      </span>
                    </button>
                  ))}
                </div>
              )}
              {open && view === "Rapport détaillé" && (
                <iframe
                  title="Rapport interne"
                  className="h-[72vh] w-full rounded-xl bg-white"
                  src={report + "?embedded=1"}
                />
              )}
              {open && view === "PDF" && (
                <>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={action}
                      onClick={() => setDocumentUrl(pdf)}
                    >
                      Prévisualiser le compte rendu
                    </button>
                    <a className={action} href={pdf + "?download=1"} download>
                      Télécharger le PDF client
                    </a>
                    {proposal && (
                      <button
                        type="button"
                        className={action}
                        onClick={() => setDocumentUrl(proposal)}
                      >
                        Proposition commerciale
                      </button>
                    )}
                    {sentProposal && (
                      <button
                        type="button"
                        className={action}
                        onClick={() => setDocumentUrl(sentProposal)}
                      >
                        Proposition envoyée
                      </button>
                    )}
                  </div>
                  <p className="my-3 text-sm text-slate-600">
                    Pour un envoi, vérifiez les pièces dans la rubrique
                    Prospection.
                  </p>
                  {documentUrl && (
                    <>
                      <a
                        className="mb-3 inline-block text-sm font-medium text-blue-700 underline"
                        href={documentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Ouvrir le PDF dans un nouvel onglet
                      </a>
                      <iframe
                        title="Aperçu du PDF"
                        className="h-[65vh] w-full rounded-xl"
                        src={documentUrl}
                      />
                    </>
                  )}
                </>
              )}
              <div hidden={view !== "Prospection"} ref={commerce}>
                {children}
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
