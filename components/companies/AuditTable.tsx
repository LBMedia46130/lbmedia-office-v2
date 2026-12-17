import type { ReactNode } from "react";

// Lignes en cartes sur téléphone, mêmes actions et mêmes cellules sur les deux écrans.
export const auditRowClass = [
  "align-top",
  "max-md:grid",
  "max-md:grid-cols-[1fr_auto]",
  "max-md:items-center",
  "max-md:gap-2",
  "max-md:p-3",
  "max-md:[&>td]:p-0",
  "max-md:[&>td:nth-child(2)]:col-span-2",
  "max-md:[&>td:nth-child(3)]:col-start-2",
  "max-md:[&>td:nth-child(3)]:row-start-1",
  "max-md:[&>td:nth-child(4)]:col-span-2",
  "max-md:[&>td:last-child]:col-span-2",
  "max-md:[&>td:last-child>div]:flex-row",
  "max-md:[&>td:last-child>div]:flex-wrap",
  "max-md:[&>td:last-child>div]:items-center",
  "max-md:[&>td:last-child>div]:justify-start",
].join(" ");

export default function AuditTable({ children }: { children: ReactNode }) {
  return (
    <table className="min-w-full divide-y divide-slate-200 max-md:block max-md:w-full">
      <thead className="bg-slate-50 max-md:sr-only">
        <tr>
          {["Date", "Site", "Score", "Entreprise", "Statut", "Actions"].map(
            (label, index) => (
              <th
                key={label}
                scope="col"
                className={
                  "px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-500 " +
                  (index === 2
                    ? "text-center"
                    : index === 5
                      ? "text-right"
                      : "text-left")
                }
              >
                {label}
              </th>
            ),
          )}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 bg-white max-md:block">
        {children}
      </tbody>
    </table>
  );
}
