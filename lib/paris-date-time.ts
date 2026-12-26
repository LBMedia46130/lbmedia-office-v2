const paris = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function parisDateTimeInput(instant: string | null) {
  const date = new Date(instant ?? "");
  return Number.isNaN(date.getTime()) ? "" : paris.format(date).replace(" ", "T");
}

export function parisDateTimeToUtc(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw new Error("Choisis une date et une heure de Paris.");
  }
  const wall = Date.parse(`${value}:00Z`);
  const candidates = [1, 2].map(hours => new Date(wall - hours * 3_600_000))
    .filter(date => Number.isFinite(date.getTime()) && parisDateTimeInput(date.toISOString()) === value);
  if (!candidates.length) throw new Error("Cette heure est inexistante dans le fuseau Europe/Paris.");
  if (candidates.length > 1) throw new Error("Cette heure est ambiguë. Choisis une autre heure de Paris.");
  return candidates[0].toISOString();
}
