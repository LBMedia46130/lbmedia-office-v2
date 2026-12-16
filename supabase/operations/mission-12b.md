# Mission 12B • Relances LinkedIn

## Livraison soumise à l’accord de Laurent

La base de développement est le commit 2952806 de la version 2.8.0.0. Le changement est isolé de la programmation WordPress et des travaux Google Business en attente.

1. Recontrôler le SHA de production et les modifications intervenues sur main. Vérifier la sauvegarde, la disponibilité du mode LinkedIn transactionnel et l’absence de conflit sur les noms SQL. Contrôler les traitements en cours avant de prendre un verrou DDL.
2. Sur un environnement de recette isolé, appliquer uniquement [la migration 12B](../migrations/20261216130000_linkedin_followups.sql) avant le code. Vérifier la clé étrangère, le déclencheur, l’index partiel, les politiques et les droits. Tester avec des données fictives et des services simulés.
3. Après autorisation explicite pour la base de production, appliquer le même fichier dans une transaction. Ne pas lancer un lot de migrations. Ne pas activer les relances avant la fin des vérifications. Le nouveau code lit la colonne dès le chargement du planning, des listes et lors de la diffusion.
4. Après autorisation distincte pour la livraison applicative, intégrer le seul commit de la mission, vérifier les tests, puis pousser sur origin main pour Vercel. Vérifier le SHA réellement promu.
5. Sur Vercel, vérifier les listes, les statuts, le retour à l’actualité et les historiques. Toute génération facturée, publication ou préparation de données réelles nécessite un accord spécifique. Ne pas forcer le scheduler de production.
6. Si un retour est nécessaire, préserver la colonne, les lignes, les contraintes et les historiques. Avant de revenir à un binaire antérieur ignorant les contrôles du lien, identifier les relances prêtes ou planifiées et organiser leur mise en sécurité avec Laurent. Ne pas rediffuser un résultat incertain.

## Contrat et intégrité

- Un commentaire sur un post publié reste dans l’éditeur pour correction et copie. Aucun envoi de commentaire.
- La route `/api/publications/[id]/follow-ups` liste les enfants en GET. Son POST distingue `generate` et `save`. Seul l’utilisateur autorisé est accepté. Le mode transactionnel est requis pour la création.
- Chaque proposition reçoit un UUID, réutilisé comme clé primaire du brouillon à chaque tentative de sauvegarde. Une réponse incertaine doit être réessayée avec cette même clé. Après fermeture ou rechargement, vérifier la liste avant de générer une nouvelle proposition. Un brouillon distinct peut volontairement reprendre le même texte.
- La relation immuable `source_publication_id` référence le post original. La base impose un parent LinkedIn publié, rattaché à une actualité, sans parent et dont une diffusion a réussi. Le brouillon a ses propres révision, programmation et historique. Ses champs `news_id` et `group_id` sont nuls. Aucun historique ancien n’est réécrit.
- La contrainte `publications_source_fk` bloque la suppression du parent et la cascade depuis l’actualité. L’unicité sur `(news_id, channel)`, les RPC et les politiques RLS restent en place. La fonction de contrôle est privée et s’exécute avec les droits de l’appelant.
- Le texte WordPress provient de la déclinaison enregistrée dans Office avec repli sur le contenu de l’actualité. Le contexte reprend l’instantané LinkedIn réussi le plus récent, jusqu’à 20 relances précédentes et les consignes. La photo et son texte alternatif proviennent de l’instantané. Le visuel peut être remplacé dans l’éditeur de la relance.
- L’application ajoute le permalien séparément. Avant réservation, le contrôle manuel et automatique exige le même permalien HTTPS sur l’origine WordPress configurée et une réponse HTML publique sans redirection ni formulaire de mot de passe détecté. Un échec bloque l’envoi. En cas de changement du permalien, vérifier la source avant de préparer une nouvelle relance. La vérification ne garantit pas que le contenu distant est resté inchangé.
- Saisir les heures en Europe/Paris. Les heures locales ambiguës ou inexistantes sont refusées. Stockage en UTC. Une échéance indique l’heure à partir de laquelle la publication est éligible.

## Configuration existante

Aucune nouvelle variable. Pour chaque environnement applicatif, vérifier `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `OFFICE_ALLOWED_USER_ID`, `LINKEDIN_WORKFLOW_MODE`, `WORDPRESS_URL` et `OPENAI_API_KEY`. Les identifiants serveur WordPress existants sont utilisés par le résolveur de liens si nécessaire. Conserver la connexion LinkedIn et les autorisations existantes. En local, utiliser exclusivement des doubles de test et des valeurs fictives.

Selon le [guide de production](../PRODUCTION_RUNBOOK.md), cron-job.org appelle chaque heure `GET /api/scheduler/publish-due` avec un Bearer `CRON_SECRET`. La fréquence actuelle du service externe reste à confirmer avant livraison. L’appel interne LinkedIn utilise une clé de tentative stable et vérifie la date et la révision. Aucun changement de tâche, d’authentification, de pare-feu, de callback ou de bucket.

## Recette locale

- Exécuter `node --test supabase/tests/*-app.mjs supabase/tests/linkedin-follow-up.mjs supabase/tests/linkedin-followup-api.mjs`, puis le scénario PostgreSQL isolé de `supabase/tests/linkedin-transactions.mjs`. En exécution native, utiliser un cluster jetable dédié sur la boucle locale, port 55479, avec `LBMEDIA_SQL_NATIVE=1`, `LBMEDIA_SQL_TEST_MODULE_DIR` vers les outils isolés et `LBMEDIA_WRITE_METRICS=0` pour préserver les mesures historiques du dépôt.
- Contrôler les tests Dot dans une seconde base jetable, ESLint ciblé, `npm run build` et `tsc --noEmit`.
- Sur ordinateur et mobile, ouvrir l’actualité de maintenance fictive. Modifier et copier un commentaire. Rédiger une relance avec consignes, modifier le texte, enregistrer, retrouver le brouillon, valider, programmer, déplacer et annuler. Vérifier le planning, le lien et l’absence de mutation du post initial. Simuler séparément l’envoi avec et sans visuel et les erreurs réseau.
