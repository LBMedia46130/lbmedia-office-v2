# Mission 11A — Veille Dot 1.1

## Utilisation

Dans Prospection, choisir « Importer une veille Dot ». Coller le document ou choisir un fichier JSON, puis lancer l’analyse. Seules les lignes sans correspondance sont présélectionnées. « Tout sélectionner » inclut uniquement les lignes dont la décision est prise. Les liens permettent de vérifier chaque fiche avant de choisir un rattachement ou de confirmer un établissement distinct.

Le bilan donne accès aux fiches. Pour compléter un lot ou reprendre une erreur, relancer l’analyse. Pour une même entreprise absente, choisir « Rattacher à la ligne » et conserver la première ligne sélectionnée. Cette option exige une seule fiche nouvelle compatible, avec le même SIRET ou, sans SIRET, le même nom et la même commune, sans divergence de SIREN ni de code postal. Si le rapprochement reste ambigu, importer la première fiche puis relancer l’analyse. Deux SIRET distincts permettent de confirmer deux établissements dans le même lot.

La recherche légale de la fiche reprend le nom, les identifiants disponibles et le code postal. L’audit se lance depuis la fiche ou le détail Dot si le site proposé diffère. L’import ne contacte aucun site, prestataire légal, service d’IA, Zoho, Gamma ou serveur de messagerie. Les statistiques de Prospection restent celles des propositions issues des audits.

## Contrat et stockage

- POST /api/companies/dot sous le proxy Office et contrôle serveur de l’utilisateur autorisé. Variables existantes NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, OFFICE_ALLOWED_USER_ID et SUPABASE_SECRET_KEY (serveur uniquement pour les deux dernières). Aucun ordonnanceur.
- Paramètres JSON raw (texte Dot), action (preview ou import) et, pour import, choices (indices à partir de zéro vers create, distinct ou identifiant de fiche). Le serveur recalcule les rapprochements. Limites choisies de 1 Mo et 100 lignes. Le nom, un support et au moins un indice d’identité sont nécessaires. Les identifiants sont vérifiés en longueur et en cohérence SIREN/SIRET. Leur existence relève de la recherche légale.
- Une création renseigne companies comme prospect actif au stade new, avec le secteur et les coordonnées disponibles. Le responsable devient contact principal dans company_contacts si son prénom et son nom sont connus. Un rattachement ne modifie ni fiche ni contact.
- Une seule ligne opportunities par opportunité, y compris pour Web + Radio. source porte Dot, description reprend le motif et dot_payload conserve la ligne complète, y compris les valeurs nulles et les sources. dot_version conserve 1.1 et dot_imported_at est un timestamptz affiché en Europe/Paris. date_detection reste un jour civil. Le formulaire de modification ordinaire ne remplace pas ces métadonnées.
- Le format ne contient pas d’identifiant d’opportunité. dot_key est le SHA-256 du contenu canonique, indépendant de la position de la ligne, de l’ordre des clés et des listes. Une modification du contenu peut donc constituer une nouvelle opportunité. Supprimer volontairement l’opportunité supprime aussi son empreinte.
- Le SIRET exact unique identifie une fiche. Les autres indices proposent un choix, y compris le SIREN commun à plusieurs établissements, les contacts secondaires, le domaine, le téléphone, le nom et la commune. Aucun rattachement tacite. Les URL sont contrôlées syntaxiquement, sans requête DNS ni vérification du contenu distant.

## Préparation Supabase

Migration 20261214205918_dot_opportunities.sql. Le fichier tests/dot-schema.sql reproduit les colonnes, défauts, contraintes, index et RLS observés le 14 décembre 2026 sur les trois tables. Il est exclusivement destiné à une base jetable vide. Le rôle service_role dispose du contournement RLS. Aucune politique ne donne accès à anon ou authenticated. Le délai maximal d’attente d’un verrou de migration est de trois secondes.

La migration ajoute quatre colonnes facultatives et un index unique partiel. Elle conserve les politiques RLS et les privilèges des tables. Vérifier que les politiques existantes protègent aussi les coordonnées incluses dans le JSON. Les fonctions dot_snapshot() et dot_import(text,jsonb) sont SECURITY INVOKER, avec exécution réservée au rôle serveur parmi les rôles API. Aucun nouveau bucket.

La première RPC lit les identités et les empreintes en un résultat. La seconde verrouille brièvement les écritures sur les fiches et contacts et vérifie la révision des identités avant insertion. Un changement concurrent impose une nouvelle analyse pour les lignes restantes. Une exception annule seulement la ligne concernée. Mesurer la taille du résultat et le temps de verrouillage sur un volume représentatif avant mise en service.

## Retour arrière sans perte

1. Conserver ou restaurer l’application 2.7.3.0 et retirer la prévisualisation concernée si nécessaire. Pour suspendre les RPC après autorisation, exécuter `revoke execute on function public.dot_import(text,jsonb), public.dot_snapshot() from service_role;` et vérifier has_function_privilege pour les trois rôles API.
2. Conserver les lignes, les quatre colonnes et l’index. Ne pas supprimer de fiche, car les contacts et les opportunités en dépendent par suppression en cascade. Contrôler les nombres de fiches et d’opportunités, y compris les lignes dont dot_key est renseignée. Les opportunités restent consultables comme opportunités ordinaires en 2.7.3.0.
3. Pour réactiver après correction et autorisation, rétablir uniquement le GRANT de la migration et tester la prévisualisation avant toute écriture. Ne pas rejouer le DDL sur un schéma déjà migré.

## Contrôles avant 11B

- Sur Vercel Preview, la route refuse les écritures Dot. La variable OFFICE_ALLOWED_USER_ID reste obligatoire pour cette prévisualisation. Ne jamais désactiver le contrôle du proxy.
- Pour la recette Chrome isolée, utiliser un worktree sans fichier .env, compiler avec le serveur fictif local 127.0.0.1 port 56510, renseigner LBMEDIA_TEST_TOOLS (dossier contenant node_modules avec playwright-core et @electric-sql/pglite) et DOT_FIXTURE, puis exécuter node supabase/tests/dot-ui.mjs. Les captures optionnelles dans DOT_SCREEN restent hors Git.
- Avant chaque mission, vérifier git status et git worktree list, puis git fetch origin main et git rev-list --left-right --count HEAD...origin/main. Créer le worktree à partir de la référence actualisée. Après livraison, synchroniser main par git merge --ff-only origin/main uniquement si le dossier est propre et la synchronisation autorisée.

- Exécuter node --test supabase/tests/dot-import.mjs. Les tests sans dépendance externe utilisent des données fictives. Pour inclure le test SQL, définir DOT_PGLITE vers le module local @electric-sql/pglite (testé avec 0.3.15). DOT_FIXTURE accepte le chemin du fichier de référence à trois lignes, conservé hors dépôt.
- Pour le test à deux connexions, utiliser uniquement un cluster PostgreSQL 17 jetable nommé dot_disposable, sur la boucle locale au port 55491, utilisateur local dot_test, base postgres. DOT_NATIVE désigne le dossier node_modules contenant pg et DOT_TEST_PASSWORD le mot de passe éphémère. Le test initialise un schéma vierge et vérifie que les deux transactions attendent le même verrou.
- Sur environnement de recette autorisé, vérifier les droits PostgREST et RLS avec les rôles réels, le collage et le fichier, les erreurs, le bilan, la modification de fiche, la recherche légale et l’accès manuel à l’audit. Tester aussi les opportunités historiques sans données Dot et les propositions commerciales existantes.
- Avant 11B, définir les champs à transmettre à Pénélope et la priorité entre les informations de la fiche et celles de la veille. Traiter le texte Dot et les sources comme des données non fiables, jamais comme des instructions.
