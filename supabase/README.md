# Préparation SQL — LinkedIn, future version 2.7.1.0

## État de livraison

Scripts préparés pour validation humaine le 1 décembre 2026. **Aucune modification
de droit en production, publication réelle, migration Supabase, suspension,
déploiement, commit ou push n'a été effectué.** Un lot distinct de sauvegarde en
lecture seule a ensuite été explicitement autorisé et exécuté : base et 42 visuels,
restauration locale contrôlée, deux copies chiffrées. Résultats et limites de la
répétition Windows dans [PRODUCTION_RUNBOOK.md](PRODUCTION_RUNBOOK.md), qui contient
désormais le parcours simplifié validé à utiliser pour la maintenance.
Les migrations ont été exécutées uniquement sur des bases fictives locales
(PostgreSQL embarqué puis PostgreSQL natif multi-connexion). Le code applicatif
est implémenté localement, sans déploiement. La version reste 2.7.0.0 ; Zoho /send
reste intact.

La livraison ne constitue pas une activation en production : les tests locaux
sont documentés dans IMPLEMENTATION_VALIDATION.md ; la validation Vercel reste nécessaire.
Ne pas exécuter automatiquement ces scripts au prochain déploiement.

## Relevé de production vérifié

Sources : export de structure query(2), puis export complet query(4). Les 15
sections attendues sont présentes une fois chacune : column_acl, column_types,
constraints, default_privileges, effective_table_privileges, environment,
function_dependencies, non_internal_triggers, policies, possible_indirect_writers,
public_schema_acl, relation_security, role_attributes, role_memberships, uuid_function.

- PostgreSQL 17.6 ; inspection effectuée comme postgres, BYPASSRLS confirmé.
- 8 colonnes news, 29 colonnes publications, types natifs pg_catalog uniquement.
- UUID natif pg_catalog.gen_random_uuid disponible ; aucune extension ajoutée.
- UNIQUE(news_id,channel), mais pas d'unicité des supports par groupe indépendant.
- publications.news_id référence news avec ON DELETE CASCADE.
- Pas de clé étrangère entrante supplémentaire rapportée par le catalogue.
- RLS active et non forcée sur news/publications/linkedin_connection ; aucune
  politique pour ces tables. anon/authenticated n'ont donc pas accès aux lignes
  ordinaires par ces tables malgré leurs grants DML, hors capacités administratives.
- Aucun trigger applicatif, dépendance de fonction de catalogue ou writer textuel
  candidat rapporté. Cela ne prouve pas l'absence de SQL dynamique, d'outillage
  externe, de tâche planifiée ou de webhook ; inventorier ces usages avant bascule.
- Pas de droits spécifiques par colonne. service_role a BYPASSRLS, sans héritage
  vers postgres visible. Les rôles navigateur n'ont pas cet attribut.
- Sens des appartenances : postgres est membre de service_role/anon/authenticated,
  et non l'inverse. authenticator peut sélectionner les rôles API ; ce n'est pas
  une preuve qu'anon hérite de service_role.
- Les grants de public donnent USAGE, pas CREATE aux rôles API.
- Les privilèges par défaut de postgres/supabase_admin accordent très largement
  tables et EXECUTE aux rôles API : chaque nouvel objet est refermé explicitement.
- TRUNCATE est effectivement accordé à anon, authenticated et service_role sur
  news/publications. La RLS ne protège pas cette opération. Ce droit SQL ne prouve
  pas l'existence d'un endpoint HTTP public permettant de l'exécuter.

## Ordre exact des migrations proposées

1. **202612010000_linkedin_prerequisites.sql** : vérifier postgres/PG17 et BYPASSRLS,
   retirer TRUNCATE sur les seules tables news/publications à PUBLIC et aux trois
   rôles API ; vérifier que le droit n'est pas encore hérité. Aucun autre grant
   historique ni privilège par défaut global n'est changé.
2. **202612010001_linkedin_foundation.sql** : révision bigint, trois tables nouvelles,
   contraintes/index, fermeture ACL/RLS. Aucun statut ni contenu existant réécrit.
3. **202612010002_linkedin_transactions.sql** : schéma privé, RPC et gardes, flag
   initialement désactivé. À partir de cette étape les anciens UPDATE LinkedIn
   directs sont refusés : ne pas appliquer sous le code ancien actif.
4. **202612010003_linkedin_legacy.sql** : initialiser les archives/visuels des
   LinkedIn published existants sans modifier leurs lignes. Refuser les groupes
   doublonnés/incohérents plutôt que les corriger automatiquement. Script
   réexécutable sous pause sans multiplier les archives ; les autres migrations
   échouent volontairement sur collision de noms.

Chaque migration est transactionnelle avec délais bornés. Elles ne constituent
pas une transaction unique : conserver LinkedIn suspendu si une étape échoue.

## Conservation et compatibilité des suppressions

Les archives conservent publication_id comme identifiant historique, sans FK
vers publications/news. Les marqueurs visuels conservent aussi leur origine sans
FK. La seule FK RESTRICT nouvelle relie un événement à une tentative archivée :
elle ne concerne pas les tables actives et ne bloque pas leurs suppressions.

La suppression directe ou la cascade depuis news reste donc possible. Les gardes
refusent seulement la suppression d'une publication avec une tentative reserved,
sending ou uncertain. Ce blocage temporaire est intentionnel et doit produire
un message compréhensible dans l'interface, pas une erreur brute de base.
Les archives restent après suppression et leurs identifiants sans ligne active
ne sont pas des erreurs d'intégrité. Les lignes publiées non encore archivées
sont capturées par la garde avant leur suppression.

Le bootstrap marque ses instantanés reconstructed_from_current_record : il ne
prétend pas reconstituer le contenu exact diffusé historiquement. Les URL/dates
manquantes restent NULL. Aucun identifiant LinkedIn n'est inventé depuis une URL.
Les références de brouillons historiquement incohérentes sont signalées par le
précontrôle ; aucune correction automatique n'est exécutée.

Les URL archivées et verrous ne sauvegardent pas les octets Storage. Sauvegarder
les fichiers, conserver leurs chemins immuables et empêcher leur écrasement ou
nettoyage tant qu'ils sont référencés. Ne pas ajouter de politique Storage globale
sans audit et autorisation. Le visuel effectif est celui de l'instantané/verrou,
ce qui préserve aussi une ancienne image héritée de news après sa modification.

## Contrats des fonctions transactionnelles

Toutes les RPC publiques sont SECURITY DEFINER, propriété de postgres, avec
search_path = pg_catalog, pg_temp et références applicatives qualifiées. EXECUTE
est retiré à PUBLIC/anon/authenticated, puis accordé seulement à service_role.
Les helpers et le contexte d'écriture résident dans un schéma privé inaccessible
aux rôles API. Aucun secret, header ni corps brut d'API n'est archivé.
L'identité utilisateur passée par le serveur doit venir d'une session vérifiée ;
le navigateur ne choisit jamais l'acteur enregistré.

- reserve_linkedin_attempt : canal, statut, révision, échéance due du scheduler,
  acteur et clé d'idempotence vérifiés ; capture immuable des données à envoyer.
L’envoi doit utiliser exclusivement attempt.snapshot : ne pas recharger le contenu
ou l’image de news après la réservation. Un refus certain doit être distingué des
5xx/timeouts ambigus ; aucun échec ambigu ne doit être classé linkedin_refused.

- start_linkedin_send : une seule réponse may_send=true. Seul cet appelant peut
  effectuer une fois le POST créant le post. Un rejeu retourne false. L'upload du
  média peut précéder cette étape, mais aucun POST de publication ne le peut.
- finish_linkedin_attempt : identifiant ET révision contrôlés, finalisation
  idempotente et transactionnelle. Le succès actualise la publication et fige le
  visuel ; un résultat incertain bloque toute nouvelle tentative. Les codes
  d'erreur sont limités à une liste avec messages fixes, sans texte externe brut.
- reset_linkedin_after_declared_deletion : published uniquement, confirmation et
  auteur obligatoires, archivage lié à la tentative précédente, passage en draft,
  effacement des références actives et programmation, révision augmentée. Aucun
  changement d'éditorial, de news, du groupe ou des autres supports. Déclaration
  explicitement non vérifiée par l'API ; requête rejouée sans second événement.
- edit_linkedin_publication : champs autorisés uniquement, révision attendue,
  aucune mutation pendant tentative bloquante ni contournement du reset/finish.
- update_linkedin_shared_visual : changement atomique de l'image commune avant
  toute diffusion seulement, avec les révisions LinkedIn capturées avant génération.
  Le verrou historique bloque cette fonction même après le reset du dernier support.
- resolve_linkedin_attempt : décision humaine explicite et tracée, auteur/motif
  contrôlés. Pour sending/uncertain, exiger aussi la confirmation de fin de l'ancien
  worker. Ne jamais libérer sur expiration seule. Une présence/absence déclarée
  n'est pas une vérification API ; la date réelle inconnue reste NULL.

Les tentatives incertaines n'expirent jamais automatiquement. Sans idempotence
fournisseur, une garantie absolue de diffusion exactement une fois n'est pas
possible lors d'une réponse perdue : la procédure impose arrêt du worker et
vérification manuelle avant une décision consciente de relance. Les erreurs
techniques brutes doivent être mappées côté serveur, sans les exposer ni les loguer
avec des tokens. Ne pas transformer une erreur de finalisation après succès
externe en autorisation de renvoyer le post.

L’attente du mutex est bornée à trois secondes ; une contention excessive échoue
sans publier ni écraser les données.

Le mutex transactionnel commun sérialise les écritures SQL news/publications,
pris avant les verrous de lignes, y compris les cascades et changements de visuel.
Il ne couvre aucun appel réseau. Il ne modifie pas les données des autres supports,
mais introduit une contention potentielle à mesurer en préproduction. L'ordre des
verrous évite une course entre publication, génération, reset et suppression.

## Corrections indispensables / recommandations ultérieures

Indispensables : ACL/RPC fermées, retrait ciblé de TRUNCATE pour ne pas contourner
les gardes, réservation, révisions, traitement des incertitudes, archives sans
cascade ni FK bloquante vers les lignes actives, verrou visuel et bascule compatible.

Hors périmètre : réduction globale des droits TRIGGER/REFERENCES/MAINTAIN,
modification des privilèges par défaut du projet, politiques RLS des autres modules,
refonte d'OAuth ou d'intégrations. Ces recommandations seront proposées séparément.
Aucun changement des tables editorial_history/editorial_topic_feedback : la mémoire
et les retours de Pénélope restent conservés et la publication garde son identité.

## Modes applicatifs de compatibilité

LINKEDIN_WORKFLOW_MODE est une variable serveur, jamais NEXT_PUBLIC :

- legacy (défaut) : schéma actuel, comportement historique ; aucune table nouvelle
  n’est requise. Pas de nouveau reset ni de résolution accessibles.
- paused : aucune nouvelle publication LinkedIn et aucune mutation LinkedIn via
  les routes adaptées ; le scheduler conserve les programmations et traite les
  autres supports. Aucun markFailed pour les publications LinkedIn ignorées.
- transactional : RPC obligatoires, révision et idempotence ; aucun repli sur
  l’ancien envoi si le schéma est absent ou indisponible. Le flag SQL privé doit
  aussi être activé pour démarrer une tentative. Une valeur inconnue met en pause.

Le suivi contrôle la session utilisateur ; le secret cron ne donne pas accès aux
resets ou résolutions. Les champs d’un éditeur obsolète restent conservés à l’écran,
mais les mutations sont bloquées jusqu’au rechargement volontaire des données.

## Bascule et validations avant toute production

La procédure opérationnelle Windows/Supabase/Vercel est désormais
[PRODUCTION_RUNBOOK.md](PRODUCTION_RUNBOOK.md). Elle précise les responsabilités,
les autorisations, les critères GO/NO-GO, les sauvegardes/restaurations, la recette
réelle ciblée et le retour arrière par étape. Le manifeste exact des 39 fichiers
de livraison est [operations/release-files.txt](operations/release-files.txt).

Ordre retenu : gel des déclencheurs et des anciennes URL, nouveau code directement
en paused sur le schéma ancien, sauvegarde base/Storage restaurée en isolation,
migrations 0000 -> 0001 -> 0002 -> 0003, contrôles, puis transactional avec flag
SQL false. L'activation SQL et chaque publication réelle exigent des autorisations
distinctes. Le scheduler reste arrêté pendant la première recette réelle.

Le commit 97bf174 ignore le futur flag SQL : celui-ci ne suffit PAS à l'arrêter.
Les anciennes versions ne doivent plus recevoir d'entrées mutantes et leurs
workers doivent être terminés avant 0002. Le premier nouveau déploiement n'a pas
besoin de passer par legacy ; il est préparé en paused avant le push autorisé.

La version reste 2.7.0.0. Aucune opération de production, aucun commit/push ni
incrément de version n'est autorisé par ces documents.

Une pause via operations/pause_linkedin.sql empêche les nouveaux départs des RPC
compatibles mais autorise finish/resolve à terminer les tentatives déjà en cours.
Elle n'efface et ne remet en file aucune publication.

## Retour arrière sans perte

Avant COMMIT d'une étape : erreur -> rollback de cette transaction. Une étape
précédemment validée reste présente ; LinkedIn doit rester suspendu.
Après application : désactiver LinkedIn, laisser les finalisations finir, déployer
un code compatible désactivé. Conserver toutes les tables, révisions, archives,
marqueurs et droits protecteurs. Les autres supports restent utilisables.

Ne pas réactiver directement l'ancien code 2.7.0.0 : il ignore les réservations et
ses écritures LinkedIn seraient refusées. Aucun down.sql destructif automatique,
aucun DROP ni effacement de journal. Ne pas rétablir TRUNCATE dans le retour
arrière normal ; si un besoin administratif apparaît, autorisation distincte et
comparaison avec l'ACL sauvegardée. Une restauration réelle de backup peut écraser
des données récentes : opération séparée, explicitement autorisée.

## Tests et limites

Voir IMPLEMENTATION_VALIDATION.md, tests/RESULTS.md et tests/NATIVE_RESULTS.json.
Les tests de transactions peuvent tourner avec PGlite ou un PostgreSQL natif local :
LBMEDIA_SQL_NATIVE=1 et LBMEDIA_SQL_TEST_MODULE_DIR vers une installation temporaire
contenant pg. La cible native est fixée à 127.0.0.1:55479 et une base éphémère au
nom lbmedia_linkedin_test_*. Aucun DATABASE_URL, .env ou identifiant de production
n’est accepté par le harnais. La base fictive est supprimée en fin de test.

Les tests natifs incluent deux connexions indépendantes, contention, sélection
obsolète et délai du mutex. Les tests applicatifs utilisent exclusivement des
services injectés/simulés ; les tests React utilisent un DOM fictif.

Les résultats locaux ne remplacent pas les tests Vercel, PostgREST et Storage sur
un environnement isolé autorisé. Aucune publication réelle n’est autorisée dans
cette préparation. Build, ESLint ciblé et diff check sont requis avant livraison.
