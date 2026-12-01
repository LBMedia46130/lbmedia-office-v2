# Implémentation LinkedIn — rapport de validation locale

## Périmètre

Future 2.7.1.0 ; version affichée maintenue à 2.7.0.0. Aucun déploiement, commit,
push, changement de données ou de droits en production. Zoho /send est intact.
Les outils et moteurs de test sont installés uniquement dans des répertoires
temporaires ; package.json et package-lock.json applicatifs sont inchangés.

## Fonctionnement livré

- Bouton de remise en brouillon sur un LinkedIn published en mode transactional.
  Confirmation explicite de suppression déclarée, jamais présentée comme vérifiée
  par API ; l'archive précédente reste liée à la tentative correspondante.
- Édition, validation, republication et nouvelle programmation explicite. Visuel,
  ALT, brief, hashtags et liens conservés ; l'éditeur n'écrase pas une révision
  plus récente ni une image historique héritée de news.
- Historique affichant les 50 dernières tentatives et les événements de reset/
  résolution récents, instantanés textuels et liens vers visuels/références. Toutes
  les archives restent dans la base ; le panneau limite le volume retourné.
- Erreurs confirmées distinctes des résultats incertains. Une tentative bloquante
  désactive les mutations ; résolution manuelle avec vérification et confirmation
  de fin du worker, sans émission de post. Aucun déverrouillage automatique.
- Réservation, démarrage unique, finalisation et mutations passent par les RPC.
  Le contenu envoyé vient exclusivement de l'instantané réservé. Les timeouts
  après le début du POST et réponses ambiguës restent incertains.
- Succès distant suivi d'un échec de persistance : aucune nouvelle tentative
  automatique ; le suivi demande une résolution explicite.

## Dépendances adaptées sans refonte des autres intégrations

PublicationEditor et trois routes nouvelles (historique, reset, résolution),
route de publication LinkedIn et scheduler ; PATCH et générations des publications ;
visuels groupés et transmission du lien WordPress à LinkedIn. Les liens WordPress
des autres supports restent synchronisés ; LinkedIn conserve son lien et signale
une synchronisation différée si son état interdit une mutation.

Les tables editorial_history/editorial_topic_feedback, la génération des sujets
Pénélope et les intégrations Zoho, Brevo, Facebook, Google Business sont préservées.
Les gardes du visuel s'appliquent nécessairement aux autres membres d'un même groupe.

## Compatibilité et retour arrière

Voir README.md pour la séquence complète : legacy -> paused -> migrations 0000 à
0003 -> transactional avec flag SQL false -> activation SQL autorisée séparément.
Une absence de schéma sous transactional provoque un refus, jamais un retour à
l'envoi non réservé. Les anciennes instances doivent être terminées avant 0002.

Avant 0002, le mode legacy reste compatible avec le schéma ancien ou les seules
fondations. Après 0002, revenir au mode paused avec ce code compatible : ne pas
redéployer l'ancien commit qui ignore les réservations. Conserver archives,
colonnes et protections ; aucun down.sql destructif automatique.

## Tests reproductibles

- node supabase/tests/linkedin-app.mjs : services externes entièrement simulés,
  refus d'accès, bascule, doubles appels, erreurs réseau, timeouts, finalisation,
  non-régression des PATCH des quatre autres supports et destination des secrets.
- node supabase/tests/linkedin-ui.mjs avec LBMEDIA_UI_TEST_MODULE_DIR vers les
  outils React/jsdom temporaires : reset/correction/validation/publication,
  double clic, résolution, suivi indisponible, legacy/paused et reprogrammation.
- node supabase/tests/linkedin-transactions.mjs avec LBMEDIA_SQL_NATIVE=1 et
  LBMEDIA_SQL_TEST_MODULE_DIR vers pg temporaire : PostgreSQL natif loopback,
  migrations, rollback d'une migration en erreur, ACL, archives et deux connexions.
- Les bibliothèques de test ne font pas partie des dépendances de l'application.

Les mesures réelles sont dans tests/NATIVE_RESULTS.json : comparaison de 30
écritures avant/après les gardes, transaction délibérément retenue 150 ms et
borne de trois secondes pour l'attente du mutex. Ce microbenchmark local n'est
pas une estimation de la latence Vercel/Supabase ni un test de charge production.

Résultats : 29 groupes SQL/migrations et 8 contrôles multi-connexion réussis sur
PostgreSQL natif 17.12 ; 23 groupes applicatifs simulés et 7 groupes React réussis.
Le rollback d'une migration DDL en erreur a été vérifié sans altération des lignes
initiales. Une sauvegarde JSON des données fictives puis leur restauration dans un
schéma reconstruit par les migrations a conservé les empreintes des publications,
tentatives, événements et verrous. Ce test ne certifie pas pg_dump/pg_restore de
production ni Storage. La pause de retour arrière conserve les archives et laisse finish/resolve
terminer les tentatives en vol, sans relancer de post.

Mesures locales de la dernière exécution : médiane des écritures sans contention
0,25 ms avant gardes, 0,33 ms après ; p95 0,44 ms avant et 0,47 ms après
(variabilité locale, pas de conclusion de gain). Une transaction retenue 150 ms
induit 159,33 ms d'attente ; le dépassement du délai du mutex échoue vers
3013 ms. Pendant la phase externe d'un envoi, une écriture d'un autre support
a terminé en 0,99 ms : le verrou SQL ne reste pas détenu pendant les appels réseau.

## Limites de validation

PostgreSQL de production relevé : 17.6 ; serveur natif de test disponible : 17.12.
Les services LinkedIn/OpenAI/WordPress/Supabase et le navigateur réel ne sont pas
contactés par les tests. Les tests React valident le DOM et les interactions,
sans constituer une recette visuelle complète dans un navigateur.

La sauvegarde/restauration de production et des fichiers Storage, les ACL réelles
après application, PostgREST et Vercel doivent encore être validés dans les étapes
autorisées. L'utilisateur doit confirmer ces étapes avant toute production et
avant de considérer l'évolution fonctionnellement validée.
