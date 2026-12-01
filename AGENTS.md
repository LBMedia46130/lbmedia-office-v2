<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Règles de développement LBMedia Office

## Périmètre et méthode de travail

- Ne jamais modifier une fonctionnalité sans rapport avec la demande.
- Examiner l'état Git et les différences locales avant toute intervention. Préserver les changements préexistants ; ne pas les intégrer à un commit sans examen et autorisation.
- Distinguer les faits vérifiés dans le dépôt, les hypothèses et la configuration des services restant à contrôler.
- Ne pas incrémenter le numéro de version sans autorisation. La version affichée et celle du manifeste ne constituent pas actuellement une source unique.

## Architecture et conventions

- Consulter les guides pertinents de `node_modules/next/dist/docs/` avant toute modification applicative concernée. Conserver intégralement le bloc Next.js initial de ce fichier.
- Respecter l'organisation : `app/` pour les pages, routes API et Server Actions ; `components/` pour l'interface par domaine ; `lib/` pour les types et services partagés ; `scripts/` pour les imports explicites.
- Conserver TypeScript strict, l'alias `@/`, les contrats API et la compatibilité des données et clients existants.
- Préserver les messages et l'interface en français, ainsi que l'identité visuelle officielle LBMedia, ses logos, couleurs et conventions d'interface.
- Vérifier les dépendances entre actualités, publications, planning et Pénélope, ainsi qu'entre entreprises, audits, prospections, Zoho et Gamma avant de modifier un parcours transversal.

## Supabase, données et sécurité

- Préserver les données existantes dans Supabase, y compris les historiques et fichiers Storage.
- Ne jamais exécuter de migration ou d'opération destructive sans autorisation explicite. Une autorisation de modifier le code ne vaut pas autorisation de migrer, purger ou réinitialiser les données.
- Réserver `supabaseAdmin` et les clés privilégiées au serveur. Ne jamais exposer de secrets, jetons, identifiants sensibles ou valeurs de configuration privées dans le code client, les journaux ou les comptes rendus.
- Vérifier l'autorisation côté serveur pour les opérations privilégiées ; préserver le contrôle d'accès Supabase, la restriction à l'utilisateur autorisé et l'authentification du scheduler.
- Inventorier explicitement les callbacks OAuth ; ne pas ouvrir globalement les chemins contenant `callback`.
- Documenter toute évolution nécessaire des tables, contraintes, procédures RPC, politiques RLS et buckets Storage avant son application autorisée.
- Ne pas lancer un script d'import ou appeler un service externe en écriture sans autorisation adaptée à l'opération.

## Éditorial, publications et Pénélope

- Distinguer une actualité (`news`), ses déclinaisons (`publications`), un groupe multisupport (`group_id`) et la mémoire éditoriale.
- Préserver la compatibilité des publications anciennes et indépendantes, notamment celles sans `news_id` ou sans `group_id`.
- Conserver la séparation entre le brief éditorial et le contenu final.
- Conserver un visuel identique pour les publications d'un même groupe multisupport. Préserver les protections contre l'écrasement par un éditeur obsolète et contre la régénération après diffusion d'un support du groupe.
- Une action visant un support ne doit pas modifier les contenus, statuts ou programmations des autres supports du groupe.
- Préserver les mécanismes de mémoire et de retour éditorial de Pénélope, notamment `editorial_history`, `editorial_topic_feedback` et leur utilisation dans la génération des sujets.
- Préserver l'autorisation explicite d'envoi Brevo et son invalidation lorsque le contenu concerné change.
- Vérifier chaque évolution de publication dans ses parcours manuel et automatique, avec et sans visuel.
- Prévenir les doublons en cas de double clic, concurrence, relance ou succès externe suivi d'un échec d'enregistrement local. Ne jamais republier automatiquement une diffusion dont le résultat est incertain.
- Préserver la traçabilité des diffusions antérieures avant toute remise en brouillon ou republication.
- Stocker les instants en ISO UTC, afficher les dates métier en `Europe/Paris` et expliciter le fuseau de saisie ; vérifier les changements d'heure.

## Zoho Books, Gamma et prospection

- Zoho Books reste le système de référence pour la facturation, les devis, les avoirs et leur numérotation. Ne pas recréer ou attribuer localement une numérotation comptable concurrente.
- Préserver les verrous anti-doublons, les contrôles côté serveur et les mécanismes de réconciliation Zoho. Un résultat externe incertain nécessite une vérification avant toute nouvelle tentative.
- Distinguer création d'un avoir brouillon, ouverture et imputation ; ne pas fusionner ces opérations implicitement.
- Vérifier le PDF Gamma attendu avant l'envoi d'un devis. Préserver la priorité du PDF corrigé correspondant à la génération actuelle et bloquer l'envoi si une pièce attendue est indisponible ou invalide.
- Préserver l'archivage des messages, pièces jointes et PDF de prospection ; distinguer acceptation SMTP et livraison effective.

## Validation, Git et déploiement

- Exécuter systématiquement `npm run build` après une modification applicative. Réaliser aussi les contrôles locaux adaptés au changement, sans effets externes non autorisés.
- Après validation du build et autorisation, effectuer un commit ciblé puis un push vers `origin main` pour permettre le déploiement Vercel. Ne pas embarquer de modifications étrangères à la demande.
- Ne pas effectuer de commit, push ou déploiement sans l'autorisation correspondante. Une demande de documentation ou d'analyse ne les autorise pas implicitement.
- Une évolution n'est considérée comme validée qu'après les tests fonctionnels sur Vercel. Un build réussi constitue une validation locale, pas une validation fonctionnelle finale.
- Documenter l'ordonnanceur réellement utilisé, sa fréquence et ses protections, ainsi que les variables requises par environnement, sans leurs valeurs sensibles. Le dépôt actuel ne déclare pas de cron Vercel dans `vercel.json` ; ne pas présumer que le scheduler est déclenché par Vercel.
- Rapporter les fichiers modifiés, les vérifications réalisées, leurs résultats et les limites restantes. Ne pas présenter un test non exécuté comme réussi.
