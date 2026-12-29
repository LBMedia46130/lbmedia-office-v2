# Mission 11B — Prospection depuis une opportunité Dot

## Utilisation

Sur la fiche entreprise, choisir « Préparer une prospection avec Pénélope » sur l’opportunité voulue. Chaque opportunité garde son propre brouillon. Relire le motif, la date et les sources. Choisir l’approche et ajouter, si besoin, une consigne. Si un diagnostic existe pour le même domaine et la même entreprise, son utilisation est facultative.

L’analyse sépare les faits, les informations rapportées et les hypothèses. Une présence de site inconnue appelle une vérification. Seule une absence confirmée permet de présenter le site comme inexistant. Les règles de rédaction, la validation des champs et les filtres de formulation complètent la relecture humaine.

Sans e-mail, la trame d’appel s’ouvre en premier. Copier ou enregistrer le contenu avant de changer de contexte. Une version précédente est restaurable. La génération laisse le contenu à l’écran. Un clic sur « Envoyer l’e-mail » enregistre automatiquement le brouillon modifié avant la demande d’envoi. Le bouton d’enregistrement manuel permet de le reprendre plus tard. Après envoi, consulter le message archivé et gérer la relance depuis la même page.

## Architecture et accès

Les fiches, contacts, opportunités de 11A, audits et diagnostics alimentent le contexte côté serveur. Les liens sources restent consultables par Laurent. Les titres et liens des sources restent dans Office. Le modèle reçoit des données séparées des consignes, avec masquage des numéros français et adresses électroniques dans le contexte. Éviter les renseignements sensibles dans les instructions libres.

Les modèles sont ceux de `openAIModels.editorial` et `openAIModels.followUp`. La signature et le transport Exchange OVH sont partagés avec la prospection après audit. Aucune pièce commerciale automatique. Le logo de signature est intégré au message. La relance réutilise le suivi existant. Une échéance est un rappel, sans déclencheur d’envoi. Aucun changement de l’ordonnanceur, des callbacks, de Storage, de Brevo ou des protections Vercel.

Conserver les variables Office existantes par environnement, sans exposer de clé privilégiée au navigateur.

- Authentification et base — `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `OFFICE_ALLOWED_USER_ID`.
- Génération — `OPENAI_API_KEY` côté serveur.
- Exchange — `OVH_SMTP_HOST`, `OVH_SMTP_USER`, `OVH_SMTP_PASSWORD`, avec les réglages existants `OVH_SMTP_PORT`, `OVH_SMTP_SECURE`, `OVH_SMTP_FROM_NAME`.
- La nouvelle route refuse les actions quand `VERCEL_ENV` vaut `preview`. Pour les tests, utiliser des paramètres fictifs et une base jetable.

## Migration préparée et ordre de livraison

La vérification du catalogue Supabase en lecture seule a montré un audit obligatoire et unique pour chaque prospection, des messages reliés aux prospections et la RLS activée sur les deux tables. Le schéma local en reproduit les colonnes et contraintes utiles. La migration 11B est testée uniquement sur des bases isolées.

1. Avant livraison, contrôler la présence de la migration Dot 11A, les contraintes d’origine et la sauvegarde. Attendre l’autorisation d’application.
2. Appliquer `20261214225015_dot_prospections.sql` **avant le code 11B**. Le tableau de bord et l’historique lisent la nouvelle colonne. La transaction limite l’attente de verrou à trois secondes. Si elle échoue, vérifier le schéma et les verrous avant de la reprendre.
3. Vérifier la clé unique de `opportunities(id, company_id)`, la clé étrangère composite de `audit_prospections` et l’unicité de `dot_opportunity_id`. La contrainte `prospection_origin` impose exactement une origine, audit ou opportunité. Les lignes historiques conservent leur audit et leurs messages. Les colonnes JSONB `dot_work`, `dot_pending` et `dot_attempts` conservent préparation, réservation et tentatives.
4. Contrôler que la RLS reste active. La fonction `dot_prospection_write(uuid,timestamptz,text,jsonb)` est SECURITY INVOKER, avec chemin de recherche vide. Parmi les rôles API, seul `service_role` peut l’exécuter. Vérifier le refus pour `anon` et `authenticated`. La route vérifie la session et l’utilisateur Office autorisé.
5. Contrôler les deux origines dans l’historique, puis les captures et le rendu de la livraison. Aucun prospect réel à créer pour la recette.

## Envoi et reprise

Le destinataire unique doit appartenir à la fiche, aux contacts ou à l’opportunité. En présence de plusieurs adresses ou si les coordonnées changent, l’interface exige une vérification supplémentaire. Les actions liées aux audits avec leurs pièces jointes conservent leurs contrôles dédiés.

### Complément 11B bis

La migration 11B inédite intègre le registre prospection_stops, protégé par RLS et réservé au service serveur. Aucun script supplémentaire à appliquer sur la production 2.7.3.0. Si la migration initiale a déjà été essayée dans une base jetable, repartir d’une base de recette vide. Le déclencheur preserve_prospection_stop et la reprise initiale protègent les arrêts non qualifiés. Contrôler leur nombre et les droits des fonctions avant livraison. La fonction qualify_prospection_stop rattache la décision à son historique. Aucun mécanisme de levée automatique.

Sur la fiche, ouvrir « Suivi commercial », choisir la démarche, puis le motif. Une qualification commerciale clôt uniquement cette démarche. Une opposition explicite s’applique à la personne identifiée, à l’adresse ou à l’entreprise. Les oppositions sans envoi préalable sont également possibles. Une opposition ne doit être saisie qu’après vérification de sa portée. Une correction après erreur nécessite une intervention autorisée. Les contrôles prospection_allowed et sales_call_allowed couvrent respectivement les adresses de l’envoi et les trames d’appel. Chaque contrôle exploite les identifiants disponibles. Les homonymes, coordonnées communes et entreprises sans identifiant nécessitent une vigilance humaine. Aucun appel n’est composé par Office.

> La [mission 19](mission-19-penelope.md) révise cette règle de suggestion et précise la stratégie de contact et de projection visuelle. Le paragraphe suivant décrit le comportement historique de 11B.

La suggestion associe le Web et la radio pour les commerces de proximité du Lot. Hors Lot, elle privilégie le Web sauf signal radio explicite. Une actualité, un audit du domaine favorable (score global à partir de 80, SEO et visibilité locale à partir de 75) et l’absence de besoin Web relevé permettent une suggestion radio seule. Ces seuils sont des repères éditoriaux internes, sans estimation de vente. Laurent peut modifier le choix. L’adresse de courriel, le téléphone et les liens ne sont pas nécessaires au modèle. Une salutation nominative n’est ajoutée qu’après indication explicite.

Pour vérifier les six requêtes sans frais, utiliser DOT_FIXTURE et lancer `node scripts/check-dot-penelope.mjs`. Toute exécution réelle nécessite l’autorisation explicite des appels payants. Le script ne contacte ni SMTP ni Supabase.

La RPC verrouille l’entreprise et la prospection, vérifie la révision et réserve l’envoi avant SMTP. Une acceptation archive dans `audit_prospection_messages` le texte, le HTML signé, le destinataire, l’objet, l’heure et l’identifiant SMTP. Elle ne confirme pas la livraison. Une relance acceptée propose un suivi à J+7. La saisie de date est à 9 h à Paris.

En cas d’échec certain avant acceptation, vérifier l’erreur et le destinataire avant une nouvelle confirmation. En cas de doute ou d’échec d’archivage, laisser la réservation en place. Rapprocher l’heure, l’objet, le destinataire et la trace Exchange. Après preuve et autorisation, faire finaliser la réservation d’origine côté serveur avec sa révision et son jeton, en enregistrant le résultat vérifié. Aucun déblocage programmé, aucune réémission automatique.

Pour revenir en arrière, suspendre les écritures Dot et contrôler les réservations en cours. Conserver les colonnes et données. Si des dossiers Dot existent, utiliser une version qui les filtre des anciens parcours d’audit avant de rétablir l’ancienne interface. Ne pas réimposer un audit obligatoire et ne supprimer aucune ligne.

## Recette reproductible

- Dans une copie sans fichier d’environnement, renseigner `DOT_FIXTURE` avec le chemin du JSON 1.1 en UTF-8 et `DOT_PGLITE` avec le chemin du module PGlite installé hors application. Exécuter `node --test supabase/tests/dot-import.mjs supabase/tests/dot-prospection.mjs supabase/tests/*-app.mjs`. Vérifier que le test d’intégration est exécuté.
- Pour PostgreSQL natif, utiliser exclusivement un cluster jetable local vide nommé `dot_disposable` sur le port 55491, avec le rôle de test `dot_test`, `DOT_TEST_PASSWORD` et `DOT_NATIVE` pointant sur le dossier des modules contenant pg. Exécuter uniquement `node --test supabase/tests/dot-prospection.mjs` sur ce cluster.
- Après build local, indiquer le dossier de test contenant Playwright via `LBMEDIA_TEST_TOOLS`. Lancer séparément `node supabase/tests/dot-ui.mjs` et `node supabase/tests/delivery-ui.mjs`. Les captures facultatives vont dans `DOT_SCREEN`. Les simulations de rédaction et de transport vérifient le parcours sans évaluer la qualité d’une réponse réelle ou la délivrabilité.
- Avant 11C, revoir le ton des simulations et la règle d’arrêt. Réserver la validation visuelle définitive à la livraison 2.7.4.0. Prévoir séparément une vérification autorisée de la génération et du transport sur des destinataires de test.

## 11B quater — contrôles et livraison

Sur chaque opportunité, Laurent coche les faits personnellement vérifiés avant rédaction. Ces choix accompagnent le brouillon et sa version précédente. Une modification invalide l’analyse affichée. Les événements sensibles restent soumis aux contrôles de formulation à la génération, à la copie dans Office et à l’envoi Dot. Ces filtres ne vérifient pas la réalité des faits. Relire les éléments factuels, le destinataire et la portée des confirmations avant de solliciter un prospect.

La composition commerciale ajoute la mention d’opposition au corps, avant la signature. Vérifier la prévisualisation et les versions texte et HTML pour un premier message et une relance des deux parcours. Les signatures des autres échanges restent inchangées. En cas de demande par réponse, enregistrer l’opposition dans le suivi. Aucune lecture automatique de la boîte de réception.

Une adresse ou un numéro identifiant un seul autre contact de la même entreprise permet de distinguer des homonymes. Une boîte partagée reste bloquée. « Documenter une adresse partagée » ajoute une note datée dans prospection_stops.shared_notes. Cette opération ne retire aucune opposition. Contrôler les droits de note_shared_address et distinct_namesake comme ceux des autres fonctions serveur.

Pour rejouer les six réponses sans IA, renseigner DOT_TER avec le fichier local 11b-ter-reponses.json et DOT_FIXTURE avec le lot 1.1 correspondant. Exécuter les tests indiqués plus haut sur base isolée. Aucun identifiant réel d’envoi n’est nécessaire.

### Ordre de livraison après accord de Laurent

1. Vérifier l’état de main, le diff de la branche et l’historique des migrations réelles. En cas de divergence, réconcilier en branche puis refaire les tests avant tout changement. Ne pas rejouer 11A si elle est déjà appliquée.
2. Vérifier la sauvegarde restaurable, le nombre de démarches arrêtées et les réservations. Suspendre les envois commerciaux pendant la bascule. Si une ancienne variante de 11B a déjà été appliquée, préparer une migration différentielle au lieu de rejouer le fichier.
3. Après autorisation, appliquer une seule fois la migration 11B révisée avant le code. Vérifier les origines, les arrêts non qualifiés, les droits RPC et la RLS. En cas d’écart, suspendre la bascule.
4. Après validation de la version cible, aligner la version affichée et le manifeste, refaire le build et livrer la révision validée. Contrôler les deux parcours sans envoi et sans créer de prospect de test en production.
5. Si un retour est nécessaire, préserver les registres et historiques. Ne pas réactiver une version qui ignorerait les oppositions. Maintenir les envois suspendus jusqu’au contrôle des réservations et des protections.

## Fichiers créés

- `app/api/companies/[id]/dot/[opportunityId]/route.ts`
- `app/companies/[id]/dot/[opportunityId]/page.tsx`
- `components/companies/DotProspection.tsx`
- `lib/dot-context.ts`
- `lib/dot-penelope.ts`
- `lib/dot-prospection.ts`
- `lib/prospection-exchange.ts`
- `supabase/migrations/20261214225015_dot_prospections.sql`
- `supabase/tests/dot-prospection-schema.sql`
- `supabase/tests/dot-prospection.mjs`
- `supabase/tests/dot-simulation.mjs`
- `supabase/operations/mission-11b-dot.md`

## Fichiers modifiés

- `app/api/audit-prospections/[id]/assets/route.ts`
- `app/api/audit-prospections/[id]/follow-up/send/route.ts`
- `app/api/audit-prospections/[id]/generate-pdf/route.ts`
- `app/api/audit-prospections/[id]/generate-proposal/route.ts`
- `app/api/audit-prospections/[id]/generate/route.ts`
- `app/api/audit-prospections/[id]/preview-pdf/route.ts`
- `app/api/audit-prospections/[id]/send/route.ts`
- `app/api/companies/prospection/history/route.ts`
- `app/companies/prospection/history/page.tsx`
- `app/companies/prospection/page.tsx`
- `components/companies/AuditProspectionFollowUp.tsx`
- `components/companies/CompanyOpportunities.tsx`
- `lib/audit-prospections.ts`
- `supabase/tests/dot-ui.mjs`
