# Mission 19 — Pénélope et prospection commerciale

## Livraison V2.8.0.9 du 29 décembre 2026

Base vérifiée sur GitHub et Vercel, `main` à `0460b30` (V2.8.0.8). Livraison groupée des six corrections autorisée par Laurent. Version affichée dans AppSidebar, manifeste technique inchangé comme en mission 18. Le commit de livraison se retrouve avec `git log -1 --format=%H -- supabase/operations/mission-19-penelope.md`.

## Utilisation

La suggestion automatique motive le choix initial. L’approche commerciale retenue est celle du sélecteur ou du brouillon repris. Les consignes explicites de Laurent priment dans les limites des règles de fiabilité et de sécurité. Viennent ensuite le choix retenu, les faits confirmés, les signaux Dot et le conseil automatique. Un changement de choix conserve les textes existants. Utiliser « Retravailler l’e-mail », « Retravailler la trame d’appel » ou « Actualiser l’analyse » pour les adapter. Enregistrer pour reprendre plus tard.

- Création prioritaire sur le SEO quand le besoin de création est identifié et qu’aucun site existant n’est confirmé. Une présence inconnue ne suffit pas. Avec un site identifié, privilégier la modernisation si le besoin ou le diagnostic du domaine le justifie. Le détail du diagnostic reste facultatif.
- Le Lot et le métier ne déclenchent plus la radio. Il faut un signal radio explicite de Dot. Pour combiner Web et radio, il faut aussi un motif de campagne et une opportunité Web. Vérifier la couverture. Les précautions relatives aux professions réglementées et aux clientèles exclusivement professionnelles demeurent.
- Privilégier une réponse par e-mail, puis le téléphone, puis une visioconférence utile, y compris après audit. Aucune durée imposée. Un déplacement suppose une demande explicite de Laurent.
- En création de site, proposer une première intention graphique personnalisée de la page d’accueil, gratuite et sans engagement. Une simple réponse suffit. Laurent décide de sa préparation après manifestation d’intérêt. Aucun site gratuit, fichier, lien, délai ou rendez-vous préalable promis. Pour déroger à cette offre, indiquer « Ne pas proposer la projection gratuite ». Aucune génération visuelle.
- La relance Dot reprend le dernier message et les consignes enregistrées. Elle reste manuelle et soumise à échéance. Une réponse enregistrée bloque la relance. Office ne lit pas la boîte de réception et ne devine pas une réponse positive.

## Objets des courriels

L’objet du premier message annonce la prestation proposée et, si possible, le nom commercial, le métier ou le lieu. Le bénéfice seul ne suffit pas. En création, mentionner « site internet » ou « site web » et réserver la gratuité de la projection au corps du message. Si le modèle omet le site dans l’objet, Office propose localement un objet explicite sans nouvel appel. La refonte, le référencement, la radio, l’approche combinée et le choix personnalisé ont chacun leur consigne. Après audit, l’objet fait également apparaître la prestation.

En révision Dot, le champ facultatif `manualSubject` du brouillon JSON conserve l’objet saisi manuellement, y compris après restauration. Les objets des anciens brouillons sont conservés par précaution. Pour demander un nouvel objet, vider le champ avant la rédaction. Les contrôles de sécurité restent en place sans imposer de vocabulaire à la saisie manuelle. Après audit, un objet enregistré reste conservé à prestation inchangée. En relance Dot, reprendre l’objet précédent admissible sans doubler le préfixe de réponse. Les références de messagerie ne changent pas.

## Incident du 29 décembre

« Aucun site internet indépendant n’a été identifié à ce jour » désactivait le Web dans `channels`. La consigne de génération interdisait alors le site. La validation avant transport refusait aussi une création rédigée manuellement. Le filtre de présence inconnue acceptait la proposition elle-même. La simulation reproduit ce mécanisme sans consulter de véritable fiche.

La détection distingue le constat de la consigne portant sur une prestation. Le contrôle commun à la génération et à la validation avant transport indique le motif du refus. Les exigences positives de rédaction s’appliquent aux propositions du modèle. La saisie manuelle reste libre dans les limites des protections existantes. Une génération rejetée préserve le brouillon, sans appel de réécriture automatique. Les filtres de formulation ne remplacent pas la relecture.

## Recette locale

- Node 24, outils de test existants. Définir `LBMEDIA_TEST_TOOLS` sur leur répertoire, `DOT_PGLITE` sur son module `@electric-sql/pglite` et `DOT_FIXTURE` sur `supabase/tests/dot-19.json`. Données fictives, base temporaire en mémoire, transport simulé.
- 163 réussites, aucun échec et une relecture facultative ignorée faute d’archive `DOT_TER`. Suites dot-import, dot-prospection, openai-models-app, email-signature, commercial-tests-api, commercial-tests-sql, audit-mail-sql, audit-runs et audit-report. Cas A à F anonymisés et non-régression des consignes descriptives et d’exclusion. Objets personnalisés et génériques, révision, restauration et réponses vérifiés.
- `node scripts/check-dot-penelope.mjs` sans option payante. Six requêtes vérifiées hors ligne. Modèles et nombre d’appels inchangés. Aucune génération réelle pendant les contrôles locaux sans clé.
- TypeScript sans émission, ESLint ciblé, contrôle des différences et build de production local réussis. Chrome via `node supabase/tests/dot-ui.mjs` avec l’adaptateur local sur 127.0.0.1, port 56510, et le build configuré pour cet adaptateur. Import, historique, changement d’approche, révision, restauration, reprise, opposition et largeur mobile vérifiés. Aucun e-mail transmis.
- Aucun changement de schéma, du format Dot 1.1, des dépendances ou des transports. Aucune mutation des données réelles.

Le contrôle séparé d’AppSidebar retrouve les trois erreurs react-hooks/set-state-in-effect et l’avertissement sur l’image déjà présents en V2.8.0.8. Seule la version affichée change.

## Contrôle de production

Vérifier la correspondance entre le commit de main, le déploiement Vercel actif et la version affichée. La recette rédactionnelle est limitée à deux générations sans enregistrement ni envoi. Si nécessaire, revenir à la livraison précédente après accord, sans migration.
