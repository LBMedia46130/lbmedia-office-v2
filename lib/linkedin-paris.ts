const paris = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function parisInput(iso: string | null) {
  return iso ? paris.format(new Date(iso)).replace(" ", "T") : "";
}

export function parisInstant(input: string) {
  const time = Date.parse(input + ":00Z");
  // Les deux décalages possibles à Paris pour les programmations actuelles.
  const matches = Number.isFinite(time) ? [1, 2].map(hours => new Date(time - hours * 3600000).toISOString())
    .filter(iso => parisInput(iso) === input) : [];
  if (matches.length !== 1) throw new Error("Heure inexistante ou ambiguë à Paris. Choisis une autre heure.");
  return matches[0];
}
