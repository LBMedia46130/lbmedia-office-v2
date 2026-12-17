export default function AuditLauncher({
  value,
  change,
  loading,
  submit,
  sites,
  cancel,
  error,
}: {
  value: string;
  change: (value: string) => void;
  loading: boolean;
  submit: () => void;
  sites?: string[];
  cancel?: () => void;
  error?: string | null;
}) {
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!loading) submit();
      }}
    >
      <label className="block text-sm font-semibold text-slate-800">
        URL du site
        <input
          type="text"
          inputMode="url"
          required
          disabled={loading}
          value={value}
          onChange={(event) => change(event.target.value)}
          placeholder="https://www.exemple.fr"
          className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 font-normal text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
        />
      </label>
      {sites && (
        <>
          <p className="text-sm text-slate-600">
            L’audit sera rattaché à cette entreprise. Son site principal restera
            inchangé.
          </p>
          <div className="flex flex-wrap gap-2">
            {sites.map((site) => (
              <button
                type="button"
                disabled={loading}
                key={site}
                onClick={() => change(site)}
                className="break-all rounded-lg bg-blue-50 px-3 py-2 text-left text-xs font-semibold text-blue-700"
              >
                {site}
              </button>
            ))}
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        {cancel && (
          <button
            type="button"
            className="font-semibold text-slate-600"
            onClick={cancel}
          >
            Fermer
          </button>
        )}
        <button
          type="submit"
          disabled={loading || !value.trim()}
          className="rounded-xl bg-blue-600 px-5 py-3 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {loading
            ? "Analyse en cours…"
            : sites
              ? "Lancer l’audit"
              : "Analyser le site"}
        </button>
      </div>
    </form>
  );
}

export function siteUrl(value: string) {
  const url = value
    .trim()
    .replace(/^https?:/i, (scheme) => scheme.toLowerCase());
  return /^[a-z][a-z\d+.-]*:/i.test(url) ? url : "https://" + url;
}
