export const optOut =
  "Si vous ne souhaitez plus recevoir de sollicitations commerciales de ma part, il vous suffit de me le préciser en réponse à cet e-mail.";

// Les brouillons anciens peuvent déjà contenir une invitation à répondre.
export function editableCopy(body: string) {
  return body
    .replaceAll(optOut, "")
    .replace(
      /(^|[.!?]\s+|\n)(?:si vous ne souhaitez (?:pas|plus)|vous pouvez (?:aussi )?me répondre si vous ne souhaitez plus|pour ne plus recevoir|pour vous opposer)[^.!?\n]*(?:sollicit|contacté|recevoir|prospection|messages|courriels|e-mails)[^.!?\n]*[.!?]?(?=\s|$)/giu,
      (sentence, lead: string) =>
        /répon|répli|préciser|signaler|indiquer/i.test(sentence)
          ? lead
          : sentence,
    )
    .trim();
}
export function commercialBody(body: string) {
  const copy = editableCopy(body);
  return copy ? copy + "\n\n" + optOut : "";
}
