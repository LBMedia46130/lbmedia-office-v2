# Publication Google Business Profile

## Paramètres et validation de la fiche

- Renseigner `GOOGLE_BUSINESS_CLIENT_ID`, `GOOGLE_BUSINESS_CLIENT_SECRET`, `GOOGLE_BUSINESS_REDIRECT_URI` et le chemin exact `GOOGLE_BUSINESS_LOCATION=accounts/{accountId}/locations/{locationId}` de la fiche LBMedia. L’URI de callback doit correspondre à celle autorisée pour le client OAuth de l’environnement.
- Vérifier le rôle du compte sur la fiche et l’accès du projet aux API Account Management, Business Information et Google My Business v4. L’interface indique l’état enregistré. « Vérifier la connexion » peut renouveler le jeton avant de lire la fiche et la liste des posts. Le faire en recette après autorisation.
- La migration `202612130001_google_business_delivery.sql` ajoute une colonne JSON nullable, une contrainte et un déclencheur à `publications`. Elle préserve les anciens statuts, dates et liens. Elle ne contient ni reprise de données, ni appel distant. Le déploiement doit disposer de la migration avant d’activer `ALLOW_GOOGLE_BUSINESS_PUBLISHING=true`.
- Google documente la création native via `scheduledTime` au format RFC 3339, la modification avec `PATCH` et la suppression avec `DELETE`. Confirmer le comportement de la fiche de recette avant ouverture du canal. Le premier contrôle réel peut se limiter à l’accès OAuth, à la fiche et à la liste des posts.
  [Ressource LocalPost](https://developers.google.com/my-business/reference/rest/v4/accounts.locations.localPosts) · [Modification](https://developers.google.com/my-business/reference/rest/v4/accounts.locations.localPosts/patch)

## Échéances et résultats incertains

- La planification est transmise à Google lorsque le contenu et l’URL WordPress sont prêts. Un article encore privé garde l’échéance dans Office. À partir de deux minutes avant l’heure demandée, Office ne programme plus automatiquement ce post. Une nouvelle date ou un clic explicite sur « Publier maintenant » est nécessaire. L’heure de départ reste visible.
- L’ordonnanceur existant `/api/scheduler/publish-due` reste protégé par `CRON_SECRET`. La dernière cadence consignée est horaire sur cron-job.org, tâche « LBMedia Office ». Cela peut retarder la reprise d’une attente locale, ou l’affichage du nouvel état Google. La cadence est à confirmer avant mise en production. Une mise à jour manuelle du statut est possible dans l’éditeur.
- Si l’API confirme une programmation, Office peut modifier la date ou annuler tant que Google confirme l’état `SCHEDULED` et une marge de deux minutes. Après une réponse incertaine, la synchronisation relit l’identifiant déjà connu et ne renvoie aucune écriture Google. Sans identifiant, l’opérateur doit vérifier le post dans Google avant toute décision. L’éditeur conserve le verrou de création.
- Maintenir les données de suivi lors d’un retour à une version précédente. Une planification Google déjà confirmée continue d’exister chez Google. L’arrêt du drapeau empêche les nouvelles mutations, même lorsqu’Office prend du retard dans la synchronisation.

## Mission 08C — livraison sur V2.8.0.5

Base Git 1f4c29f, reprise de 520a80e. Le parcours de programmation WordPress de 07B reste hors périmètre. Le callback exact /api/google-business/callback conserve le contrôle de session Office, le cookie d’état et le contrôle OAuth. Le scheduler ignore toute ancienne programmation Google sans suivi. Seule une demande explicite peut la transmettre. Le compteur pending distingue les réponses SCHEDULED et PROCESSING des publications LIVE.

### Déploiement soumis à autorisation

1. Vérifier le SHA GitHub et Vercel, les variables de production par leur nom, les accès et les traitements en cours. Contrôler la cadence de cron-job.org sans déclencher le scheduler. Relever uniquement les éléments nécessaires à la comparaison du post cible, y compris le visuel commun, l’éventuel lien et les traces de diffusion. Ne pas exporter de données métier dans Git.
2. Suivre PRODUCTION_RUNBOOK.md pour le gel coordonné, les sauvegardes chiffrées de la base et des visuels, le contrôle d’intégrité et la restauration isolée. Vérifier les contraintes, droits, déclencheurs, l’absence de conflit SQL et les migrations déjà appliquées. Suspendre en cas d’écart.
3. Sur autorisation de migration, appliquer uniquement 202612130001_google_business_delivery.sql en transaction avant le nouveau code. La colonne est lue aussi par le tableau de bord. Contrôler les lignes historiques, les droits et le cache de schéma PostgREST. Aucune modification RLS, RPC ou Storage.
4. Après accord, commit ciblé, push en avance rapide vers main et contrôle du déploiement Vercel avec diffusion Google désactivée. Garder la diffusion désactivée en preview. Vérifier les listes, l’éditeur, la connexion, la fiche et les posts existants. Un renouvellement OAuth peut actualiser la connexion Office. Contrôler les files avant reprise de l’ordonnanceur. L’activation en production exige un redéploiement et une file vérifiée.
5. Avec accord distinct pour la seule programmation du 29 décembre 2026 à 08 h 10 Paris (07 h 10 UTC), vérifier l’absence de doublon chez Google, le texte, l’image et l’accessibilité de l’article. En cas de doute, arrêter. Confirmer une fois dans l’éditeur puis relire le même post chez Google. Exiger SCHEDULED et scheduledTime égal à 2026-12-29T07:10:00Z, avec contenu et visuel vérifiés. Ne jamais utiliser la publication immédiate comme secours. Une attente Office ne valide pas cette étape.
6. Si nécessaire, revenir au déploiement précédent sous gel en préservant la colonne et ses protections. Contrôler tout post distant avant reprise. Une annulation ou modification réelle demande un accord spécifique. Conserver la version actuelle jusqu’à validation fonctionnelle.
