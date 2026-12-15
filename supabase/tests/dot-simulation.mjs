// Réponses de démonstration déterministes, sans appel externe.
export const call = {
  introduction:
    "Bonjour, Laurent Barrès de LBMedia, à Saint-Céré. Est-ce un bon moment pour parler de la reprise du Beffroi ?",
  motif:
    "Je vous appelle pour vous proposer de faire connaître votre carte et les temps forts du restaurant à Souillac.",
  questions: [
    "Quels menus aimeriez-vous mettre en avant ?",
    "Prévoyez-vous des animations ou des soirées à faire connaître ?",
    "Quel numéro souhaitez-vous privilégier pour les réservations ?",
  ],
  proposition:
    "Je pourrais vous aider à présenter vos menus et vos événements en ligne et imaginer avec vous une campagne radio locale pour accompagner la reprise.",
  conclusion:
    "Si l’idée vous intéresse, je serais heureux de passer vous rencontrer au restaurant.",
};
export const emails = [
  {
    subject: "La reprise du Beffroi à Souillac",
    body: "Bonjour,\n\nÀ l’occasion de la reprise du Beffroi, je vous propose de mettre en valeur vos menus et vos éventuelles animations en ligne. Une campagne radio locale pourrait aussi faire connaître la reprise.\n\nSeriez-vous disponible pour en parler au restaurant ?",
  },
  {
    subject: "Faire connaître vos créations à Gramat",
    body: "Bonjour,\n\nÀ l’occasion de l’ouverture de votre atelier-boutique à Gramat, je me permets de vous écrire.\n\nInstallé à Saint-Céré, je dirige LBMedia, une agence de communication de proximité.\n\nPour une création sur mesure, la coupe et les finitions disent beaucoup du savoir-faire de l’atelier. Je pourrais vous accompagner pour présenter quelques pièces en ligne et faciliter les demandes d’essayage.\n\nUne campagne radio locale pourrait aussi faire connaître la boutique et vos services de retouche.\n\nSeriez-vous disponible pour en discuter à l’atelier ?\n\nBien cordialement,",
  },
  {
    subject: "Votre nouvelle adresse et le salon de thé à Rodez",
    body: "Bonjour,\n\nAvec votre déménagement à Rodez et l’ouverture du salon de thé, vos clients ont deux bonnes raisons de redécouvrir votre boutique.\n\nJe vous propose de vérifier avec vous que votre nouvelle adresse et vos horaires sont cohérents en ligne, puis de mettre en valeur le salon de thé aux côtés de vos glaces artisanales.\n\nSi cette piste vous intéresse, je serais heureux d’en parler avec vous.\n\nBien cordialement,",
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
  "Pistes de discussion facultatives\n" + call.questions.map((q) => "• " + q).join("\n"),
  "Proposition — " + call.proposition,
  "Conclusion — " + call.conclusion,
].join("\n\n");
export const analyses = [
  {
    synthese: "Accompagner la reprise du restaurant à Souillac.",
    faits:
      "La fiche contient un numéro de téléphone et aucune adresse électronique. La présence d’un site reste inconnue.",
    signaux:
      "Dot rapporte une reprise et deux numéros de réservation différents.",
    potentiel:
      "La reprise donne une raison de reprendre contact avec la clientèle locale. L’intérêt du restaurateur reste à établir.",
    besoins:
      "Faciliter la consultation de la carte et les réservations. Faire connaître les éventuelles animations.",
    angle:
      "Échanger sur les menus et les temps forts que le restaurateur souhaite mettre en avant.",
    services:
      "Présentation en ligne de la carte et campagne radio locale à étudier ensemble.",
    canal: "Téléphone.",
    vigilance:
      "Les deux numéros peuvent être valables. Ne rien présumer sur le site.",
    verification:
      "Confirmer le numéro à privilégier, les menus et les animations prévues.",
  },
  {
    synthese:
      "Présenter le savoir-faire de couture et faire connaître l’atelier de Gramat.",
    faits:
      "La fiche comprend une adresse professionnelle et un téléphone. La civilité du destinataire reste à confirmer.",
    signaux:
      "Dot signale une ouverture récente et suggère une création de site. Seule l’activité Web figure dans l’import.",
    potentiel:
      "Des exemples de réalisations peuvent aider une clientèle locale à se projeter avant un essayage. L’ouverture offre aussi une occasion de parler de l’atelier à la radio.",
    besoins:
      "Montrer des créations, expliquer les retouches et faciliter les demandes d’essayage.",
    angle: "Partir des pièces sur mesure et proposer un échange à l’atelier.",
    services:
      "Galerie numérique et, en complément, possibilité d’une campagne radio de proximité.",
    canal: "E-mail professionnel.",
    vigilance:
      "Aucune absence de site ni capacité financière ne sont établies.",
    verification:
      "Demander quels supports existent et quelles réalisations pourraient être présentées.",
  },
  analysis,
];
