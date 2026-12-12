"use client";

import { useId } from "react";

export default function VisualOptions({ instructions, onInstructions, onFile, disabled }: {
  instructions: string;
  onInstructions: (value: string) => void;
  onFile: (file: File) => void;
  disabled: boolean;
}) {
  const instructionsId = useId();
  return (
    <div className="mb-5 grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
      <div>
        <label htmlFor={instructionsId} className="block text-sm font-semibold text-slate-900">
          Instructions pour le visuel
        </label>
        <textarea
          id={instructionsId}
          value={instructions}
          onChange={event => onInstructions(event.target.value)}
          disabled={disabled}
          maxLength={1500}
          rows={2}
          placeholder="Facultatif. Ex. montrer la mise à jour d’un site, sans scène de chantier."
          className="mt-2 w-full resize-y rounded-xl border border-slate-300 px-3 py-2 text-sm disabled:opacity-50"
        />
      </div>
      <label className="inline-flex cursor-pointer flex-col gap-1 rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800">
        Importer un visuel
        <input type="file" accept="image/png,image/jpeg,.png,.jpeg,.jpg"
          disabled={disabled}
          className="max-w-60 text-xs font-normal"
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onFile(file);
          }}
        />
        <span className="text-xs font-normal text-slate-600">PNG ou JPEG, 4 Mo maximum</span>
      </label>
    </div>
  );
}
