// Réponses de démonstration déterministes, sans appel externe.
export const call = {
  introduction:
    "Bonjour, Laurent Barrès de LBMedia. Est-ce que je peux vous prendre une minute à propos de la réouverture du Beffroi ?",
  motif:
    "J’ai vu deux numéros pour les réservations. Lequel souhaitez-vous mettre en avant ?",
  questions: [
    "Comment vos clients réservent-ils aujourd’hui ?",
    "Avez-vous des services ou des jours que vous aimeriez mieux faire connaître ?",
  ],
  proposition:
    "On pourrait réunir la carte et les réservations sur une page simple et relayer la réouverture à la radio autour de Souillac.",
  conclusion:
    "Auriez-vous dix minutes cette semaine pour en parler sur place ?",
};
export const emails = [
  {
    subject: "Les réservations du Beffroi à Souillac",
    body: "Bonjour,\n\nPour la réouverture du Beffroi, quel numéro souhaitez-vous privilégier pour les réservations ? Nous pourrions mettre en avant votre carte en ligne et annoncer la reprise à la radio autour de Souillac.\n\nPuis-je passer vous en parler cette semaine ?",
  },
  {
    subject: "Montrer les créations de Mode Créa à Gramat",
    body: "Bonjour Fako Diarra,\n\nPour une retouche ou une pièce sur mesure, voir quelques réalisations aide à se décider avant de pousser la porte de votre atelier.\n\nChez LBMedia, nous pourrions réfléchir avec vous à une galerie de créations qui facilite les demandes d’essayage et aide les habitants de Gramat à vous trouver.\n\nAuriez-vous dix minutes cette semaine pour en discuter ?",
  },
  {
    subject: "Trouver le nouveau salon de thé à Rodez",
    body: "Bonjour Nicolas Quatrefages,\n\nDepuis votre déménagement, la page Contact et Google Maps semblent indiquer deux adresses différentes. Est-ce toujours le cas ?\n\nJe vous propose de vérifier ensemble les informations pratiques et de rendre le salon de thé plus visible dans les recherches locales à Rodez.\n\nPuis-je vous appeler cette semaine ?",
  },
];
export const analysis = {
  synthese: "Faire connaître la nouvelle adresse et le salon de thé.",
  faits: "La fiche de Rodez comporte un site et une adresse électronique.",
  signaux:
    "Dot signale un déménagement et un écart entre la page Contact et Google Maps.",
  potentiel:
    "Une intervention ciblée paraît pertinente si la confusion persiste. L’intérêt du dirigeant reste à établir.",
  besoins:
    "Faciliter l’accès à la boutique et faire connaître le salon de thé.",
  angle: "Proposer une vérification des informations pratiques.",
  services: "Visibilité locale et mise à jour des coordonnées.",
  canal: "E-mail bref au dirigeant.",
  vigilance: "Le site a pu être corrigé depuis la détection.",
  verification:
    "Vérifier l’adresse affichée sur les deux supports avant envoi.",
};
export const script = [
  "Introduction — " + call.introduction,
  "Motif — " + call.motif,
  "Questions\n" + call.questions.map((q) => "• " + q).join("\n"),
  "Proposition — " + call.proposition,
  "Conclusion — " + call.conclusion,
].join("\n\n");
