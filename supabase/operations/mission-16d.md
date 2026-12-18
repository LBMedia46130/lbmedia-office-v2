# Mission 16D — Exclusion des envois concurrents après audit

Base fonctionnelle e940f86, affichage 2.8.0.4. Cette procédure complète la mission 16B et remplace ses consignes relatives aux réservations. Aucun accès à la production n’est nécessaire pour les tests.

## Points d’entrée et garantie

| Route sous `/api/audit-prospections/[id]` | POST | PUT, préparation puis confirmation |
|---|---|---|
| `/send` | initial ou renvoi avec `sendMode=resend` | test initial ou test du renvoi |
| `/follow-up/send` | relance | test de relance |

Les deux composants AuditProspectionSendButton et AuditProspectionFollowUp utilisent ces routes, y compris via CommercialTestButton. Le serveur vérifie l’utilisateur Office et les confirmations. Le dépôt ne contient pas de traitement automatisé appelant ces envois. Le scheduler éditorial reste inchangé. Le point de suivi à J+7 après relance reste une date. Aucune libération de réservation ne déclenche de travail.

Les RPC audit_mail_action et reserve_commercial_test prennent le verrou FOR UPDATE de la même ligne audit_prospections, relisent les deux journaux via audit_mail_idle, puis insèrent dans le journal propre à l’action. Les RPC requièrent READ COMMITTED pour cette décision afin de voir la réservation validée pendant une attente. L’édition normale utilise la même exclusion. Les index uniques partiels par journal restent en place. Chaque appel rend le verrou avant le réseau. Les enregistrements persistants bloquent les autres instances, y compris en cas de perte du processus. Chaque prospection reste indépendante.

La dernière étape check ou check_test pose une seule fois smtp_started_at. Elle revalide la révision, le lien entreprise-audit, le destinataire, les oppositions, les réponses, l’historique et l’échéance. Le serveur utilise le message réservé et compare à nouveau les PDF sélectionnés aux prévisualisations et aux octets à transmettre. Les tests comparent aussi l’empreinte de confirmation. Une relance vérifie le dernier message et l’échéance confirmés. Un renvoi dont l’échéance survient avant cette étape est bloqué. Pendant le transport, le journal exclut la relance. La prochaine opération exige une nouvelle décision commerciale.

## État et vérification humaine

| État | Interprétation et décision |
|---|---|
| pending sans smtp_started_at | Réservé. Examiner toute interruption. Les tests historiques sans audit_context sont à traiter comme indéterminés. |
| pending avec smtp_started_at | Départ autorisé, résultat encore inconnu. Bloquer les autres opérations. |
| failed | Préparation arrêtée avant SMTP ou refus explicite. Consulter smtp_result et le marqueur de départ. |
| uncertain | Délai dépassé, résultat incomplet ou ambigu. En cas de test accepté et d’échec de finalisation, rechercher reason=archive et les destinataires acceptés. |
| accepted commercial | Acceptation confirmée, archivage en attente ou en échec. La réservation reste active. |
| archived commercial ou accepted interne | Finalisation terminée. Une acceptation Exchange ne prouve pas la livraison. |

1. Suspendre les gestes sur le dossier. Identifier la prospection et l’UUID dans les deux journaux. Vérifier la fin de toute instance en cours. Aucun délai ne permet de lever le blocage.
2. Sauvegarder le périmètre et confronter les traces Exchange aux horodatages, enveloppes, identifiants SMTP, contenus, pièces et SHA-256. Vérifier les réponses, oppositions, échéances et tentatives postérieures. Une acceptation partielle exige un examen individuel. Sans preuve, maintenir le blocage.
3. Après autorisation individuelle, pour une acceptation commerciale déjà enregistrée, rejouer uniquement la finalisation SQL `archive` de la même tentative si le dossier reste compatible. Elle écrit le message, le suivi et le lien au journal dans une transaction idempotente. Aucun appel de route SMTP. Pour un pending avec résultat établi, inscrire uniquement le résultat vérifié puis finaliser. Pour un test, n’intervenir que sur son journal.
4. Si l’état est uncertain, si la révision a changé ou si un historique manque, préparer un rapprochement SQL individuel contrôlé sous verrou parent et verrou de tentative, avec simulation ROLLBACK, preuves conservées, validation humaine et contrôle des différences. Les RPC ordinaires interdisent de réécrire un résultat incertain. Aucune purge, relance, réexpédition ou remise en brouillon automatique.
5. Le script mission-16b-reconcile.sql reste inchangé. Il refuse toute activité additionnelle, y compris les tests, et exige une échéance et une réponse nulles. Simulation, application et annulation testées uniquement sur dossier synthétique. Aucun traitement des sept dossiers réels.

## Matrice permanente des appels simulés

Lecture par ligne puis colonne. I désigne le premier envoi, R le renvoi, L la relance et T le test correspondant. Chaque cellule donne les appels à sendMail de la première puis de la seconde requête.

| Première / seconde | I | R | L | TI | TR | TL |
|---|---|---|---|---|---|---|
| I | 1+0 | 1+0 | 1+0 | 1+0 | 1+0 | 1+0 |
| R | 1+0 | 1+0 | 1+0 | 1+0 | 1+0 | 1+0 |
| L | 1+0 | 1+0 | 1+0 | 1+0 | 1+0 | 1+0 |
| TI | 1+0 | 1+0 | 1+0 | 1+0 | 1+0 | 1+0 |
| TR | 1+0 | 1+0 | 1+0 | 1+0 | 1+0 | 1+0 |
| TL | 1+0 | 1+0 | 1+0 | 1+0 | 1+0 | 1+0 |

Les routes et les RPC sont exécutées sur des données synthétiques. Le second appel intervient pendant le premier transport. Le statut initial est valide pour la ligne. Les combinaisons incompatibles sont aussi arrêtées par les règles métier. Les deux courses SQL dédiées constatent directement l’attente via pg_blocking_pids avant validation du premier appel et refus du second. Aucune transaction de test ainsi maintenue ne contient de transport.

| Contrôles supplémentaires | Appels simulés par cas |
|---|---|
| R, TR, L, TL × refus 550, délai dépassé, échec d’archivage | 1 chacun, aucune répétition |
| R en cours, échéance atteinte puis L et TL | 1+0+0 |
| Deux dossiers distincts L et TI | 1+1 |
| I, TI, L, TL avec édition concurrente refusée puis réponse | 0 chacun |
| R, TR × contenu, échéance, nom, opposition, adresse modifiés avant départ | 0 chacun |
| R, TR avec PDF remplacé après réservation | 0 chacun |
| Deux courses SQL, droits, réconciliation, répétition de finalisation | 0 appel supplémentaire |

La suite node:test utilise PGlite. Pour le complément natif, utiliser exclusivement un cluster jetable vide sur 127.0.0.1:56528, cluster_name=mission16b, base postgres, avec AUDIT_TEST_PG=1, AUDIT_TEST_PASSWORD éphémère et LBMEDIA_TEST_TOOLS pointant vers les modules de recette pg et PGlite. Exécuter `node --test supabase/tests/audit-mail-sql.mjs`, puis arrêter le cluster. Les deux courses avec observation du verrou sont propres à ce mode.

## Dot

Les tests Dot sont rejoués après la migration. Dot conserve sa RPC dot_prospection_write et son champ dot_pending. La réservation de test refuse un dot_pending. Dans le sens inverse, la branche claim de 20261214225015_dot_prospections.sql ignore les tests pending ou uncertain. Après le dernier contrôle du test, une opération Dot peut donc commencer pendant ce transport ou malgré une incertitude. Cette asymétrie préexistante reste hors du correctif après audit. Proposition soumise à accord séparé pour vérifier ces deux états sous le verrou existant dans claim, tester les deux ordres, l’incertitude et deux dossiers indépendants.

## Livraison et retour arrière

1. Obtenir l’accord de Laurent. Reprendre les contrôles de 16C, sauvegardes chiffrées vérifiées, inventaires et contrôle des opérations en cours inclus. Vérifier que la migration 16B n’a jamais été appliquée et que les RPC historiques et les droits sont ceux attendus.
2. Suspendre tous les accès aux anciens parcours commerciaux et tests après audit, anciens déploiements et onglets compris, puis attendre la fin des requêtes en vol. Si cette exclusion ne peut pas être garantie, reporter la bascule. L’ancienne application peut lire le schéma enrichi. Ses envois commerciaux ignorent le verrou et ses tests après audit sans contexte sont refusés.
3. Appliquer uniquement 20261218200000_audit_mail_attempts.sql adaptée. Ajouts sans réécriture des historiques, remplacement des deux RPC de test à signature constante. Vérifier les colonnes, l’index partiel, RLS, les droits serveur, READ COMMITTED et le cache PostgREST. Aucune variable ni infrastructure nouvelle.
4. Après validation de la future livraison, vérifier le déploiement, le domaine, la version et les écrans authentifiés sans transport. Réouvrir uniquement lorsque toutes les requêtes commerciales utilisent le code protégé.
5. En cas de retour arrière, suspendre les mêmes parcours et examiner les deux journaux avant tout changement. Conserver table, colonnes, index, RPC, historiques et Storage. Une ancienne version ne peut reprendre les envois sans protection équivalente. Garder ces parcours suspendus jusqu’au correctif validé. Aucune restauration globale ni reprise automatique.

## Validation locale et fichiers concernés

174 tests réussis, dont les 107 existants. Sur PostgreSQL natif, 68 contrôles réussis, dont les deux courses supplémentaires. Les résultats se recouvrent. TypeScript, ESLint ciblé, build complet et Chrome local à 1 440 et 390 px validés avec données fictives. Aucun test de production.

- `app/api/audit-prospections/[id]/follow-up/send/route.ts`
- `app/api/audit-prospections/[id]/send/route.ts`
- `app/companies/[id]/page.tsx`
- `components/companies/AuditProspectionFollowUp.tsx`
- `lib/audit-mail-delivery.ts`
- `lib/commercial-test-email.ts`
- `supabase/migrations/20261218200000_audit_mail_attempts.sql`
- `supabase/operations/mission-16d.md`
- `supabase/tests/audit-mail-fixture.mjs`
- `supabase/tests/audit-mail-matrix.mjs`
- `supabase/tests/audit-mail-sql.mjs`
- `supabase/tests/audit-ui.mjs`
- `supabase/tests/commercial-tests-api.mjs`
- `supabase/tests/dot-prospection.mjs`
