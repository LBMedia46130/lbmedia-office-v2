# Mission 10 — Préparation locale du 14 décembre 2026

Version affichée 2.7.2.0. Branche `codex/mission-10` issue de `25b4d62`. Aucun commit, déploiement, changement distant ou envoi. Les horaires métier ci-dessous sont en heure de Paris.

## Diagnostic

Le [billet WordPress 2975](https://lbmedia.fr/maintenance-site-internet/) est public. La [réponse REST](https://lbmedia.fr/wp-json/wp/v2/posts/2975?_fields=id,slug,date_gmt,status,link,modified_gmt) indique `publish`, le slug `maintenance-site-internet` et une date de publication à 09 h 00 min 05 s. Le passage du planificateur relevé à 09 h 00 min 51 s est postérieur à cette date. La date WordPress seule ne prouve ni l'heure exacte de mise en ligne ni le processus qui a déclenché la publication.

Dans Office, l’unique déclinaison website associée à cet identifiant et son actualité étaient encore en `scheduled`. La date prévue était 09 h, la date de publication était vide et l’URL enregistrée était la forme courte `https://lbmedia.fr/?p=2975`, dont la redirection canonique a été confirmée en mission 10B. Les déclinaisons LinkedIn et Facebook étaient publiées. Le planificateur de cette version sait publier sur WordPress puis confirmer le succès dans Office. Il ne relit pas un billet déjà publié indépendamment pour synchroniser les statuts. Cela explique la persistance de l’écart. Une programmation native est plausible. Les traces ne prouvent pas le déclencheur initial ni la valeur historique du verrou WordPress.

## Configuration et sécurité

- Dans la copie principale, `.env.local` contenait les deux valeurs Meta inversées. Les valeurs de `META_PAGE_ID` et `META_PAGE_ACCESS_TOKEN` ont été permutées et leur forme vérifiée localement. Pas de validation distante du jeton.
- Dans cette même copie, `.env.development.local` et `.env.production.local` masquent le jeton et désactivent la diffusion automatique pour Next en local. Ces trois fichiers restent ignorés par Git. Redémarrer les éventuels processus locaux pour recharger la configuration. Les variables déjà exportées dans le shell sont prioritaires. Ne pas injecter directement le fichier brut ni simuler Production avec les identifiants réels.
- Sur Vercel, `ALLOW_FACEBOOK_PUBLISHING` est ciblée uniquement sur Production. Les deux variables Meta sont aussi affectées à Preview. Après accord, retirer uniquement la cible Preview de chacune, conserver Production, puis vérifier les affectations et les anciens déploiements Preview pouvant garder leur configuration. Ne pas révéler les valeurs. Ne pas activer `ALLOW_WORDPRESS_PUBLISHING` ou `ALLOW_BREVO_PUBLISHING`.
- Auparavant, le contrôle d’autorisation Facebook ne couvrait que le planificateur. Désormais, le serveur exige aussi un environnement Vercel Production pour les deux parcours Facebook. En Production, le parcours manuel conserve ses contrôles et le parcours automatique exige en plus l’autorisation. Contrôler que la variable système `VERCEL_ENV` est disponible à l’exécution avant mise en service. Son absence bloque la diffusion. Le connecteur n'a pas confirmé cette exposition. Réservation Facebook, appels Meta et moteur LinkedIn inchangés.
- Selon le [guide de production](../PRODUCTION_RUNBOOK.md), cron-job.org appelle chaque heure la route `/api/scheduler/publish-due` via la tâche LBMedia Office authentifiée par Bearer `CRON_SECRET`. Ne pas appeler cette route pour un test en production. Vérifier les résultats par support dans la réponse du prochain passage normal.

## Affichage

Le tableau de bord, le planning, les actualités et les éditeurs indiquent le canal, la raison et la distinction entre blocage, planification, échec et publication. L’état « Bloquée » est calculé à la lecture pour une programmation conservée. Il couvre les autorisations automatiques, la suspension LinkedIn, l’approbation Brevo manquante et l’absence de planification automatique Google Business. Il ne reconstitue pas les anciens incidents, les réservations concurrentes ou le résultat externe. Une campagne peut déjà être programmée chez Brevo. Avant toute levée de verrou, vérifier également les échéances dépassées qui redeviennent éligibles dès le prochain passage. En cas de doute sur une diffusion, vérifier le support externe avant toute reprise.

## Réconciliation ponctuelle, sur autorisation distincte

Aucune migration de schéma. Le [script 2975](./reconcile-wordpress-2975.sql) est hors migrations et termine par `rollback`. Aucune exécution sur Supabase distant pendant les travaux.

1. Obtenir l’accord de Laurent. Écarter toute diffusion concurrente et conserver les verrous WordPress et Brevo. Relire le billet via le GET public ci-dessus. Arrêter si l'identifiant, le statut, le slug, le lien ou la date GMT diffèrent des constantes SQL.
2. Relire et sauvegarder les deux lignes Office et relever les états des autres supports. Vérifier les déclencheurs éventuels. Exécuter d’abord la simulation en transaction. Toute divergence impose un nouvel examen. Ne pas relâcher les gardes.
3. Vérifier le résultat simulé. Après validation de l’écriture, utiliser une copie contrôlée avec uniquement le dernier `rollback` remplacé par `commit`. Le script verrouille les deux lignes, refuse les associations ambiguës ou les données modifiées et accepte un état déjà réconcilié.
4. Relire les deux statuts publiés, l’heure et l’URL du billet, l’absence de date programmée et l’intégrité des autres supports. En cas d’écart, suspendre toute nouvelle tentative et analyser la sauvegarde. Aucun appel de publication WordPress.

## Fichiers dans le worktree

- Contrôles serveur et calcul d’état — `lib/delivery-locks.ts`, `lib/delivery-status.ts`, `app/api/scheduler/publish-due/route.ts`, `app/api/publications/[id]/publish-facebook/route.ts`.
- Interface — `app/page.tsx`, `app/planning/page.tsx`, `app/news/page.tsx`, `app/news/[id]/page.tsx`, `app/publications/[id]/page.tsx`, `components/news/DeliveryWarning.tsx`, `components/news/DeclinationTabs.tsx`, `components/news/PublicationEditor.tsx`.
- Tests — `supabase/tests/facebook-app.mjs`, `supabase/tests/delivery-ui.mjs`, `supabase/tests/wordpress-reconcile-local.mjs`.
- Opérations — `supabase/operations/reconcile-wordpress-2975.sql` et le présent rapport.

## Contrôles et livraison

- 51 tests réussis dans les six suites facebook-app, linkedin-app, wordpress-article-link-app, publication-generation-app, visual-app et openai-models-app. Build Next, TypeScript et contrôle des espaces Git réussis. Les deux erreurs et deux avertissements ESLint ciblés sont déjà présents sur la base de départ (pureté, effet React, dépendances, image).
- Chrome sur build local avec services simulés et données fictives, bureau et mobile 390 px. Quatre états vérifiés, alertes WordPress et Brevo, Facebook manuel désactivé, annulation disponible, zéro écriture. Le test exige une copie sans fichiers d’environnement, un build avec Supabase fictif sur le port 56510 et un dossier d’outils `LBMEDIA_TEST_TOOLS` avec playwright-core. Le serveur Next de test utilise le port 56511.
- PostgreSQL local jetable sur le port 56512 avec pg dans le même dossier d’outils. Simulation annulée, refus sur slug divergent, erreur forcée sans écriture partielle, correction, préservation du support voisin et seconde exécution sans effet. Ce test utilise un schéma minimal fictif.
- Après accord, examiner uniquement la liste ci-dessus, préparer un commit isolé puis valider sur une recette Vercel isolée sans accès aux services réels. Refaire les contrôles d’affichage, de reprise et de refus hors Production. Vérifier le périmètre des variables, les programmations à échéance et la réconciliation. Obtenir le feu vert explicite avant changement de version, push et déploiement. Contrôler ensuite les écrans et le prochain passage normal en lecture seule. En cas de régression, préparer le retour au déploiement précédent avec accord, sans rejouer les publications.
- Ne pas embarquer les autres branches. À leur intégration ultérieure, réconcilier manuellement la route du planificateur et PublicationEditor avec 07B et 08B, ainsi que la fiche actualité avec 07B. Aucun fichier commun détecté avec 09B.
