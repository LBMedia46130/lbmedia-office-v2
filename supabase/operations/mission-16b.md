# Mission 16B — Envoi initial et renvoi après audit

Base a636328, version affichée 2.8.0.4. Aucun changement de prompt, moteur, transport Dot ou scheduler. Le chemin existant POST /api/audit-prospections/[id]/send conserve le mode resend. PUT reste réservé au test interne. Les clients doivent être rechargés après mise à jour.

## Livraison après accord

1. Vérifier la branche distante et les autres missions, les deux sauvegardes chiffrées Git, base, fichiers locaux et Storage et leur exploitation. Réaliser les tests locaux sur données fictives. Suspendre les gestes d’envoi, fermer les anciens onglets et vérifier les opérations en cours. Ne jamais tester le scheduler en l’appelant.
2. Examiner le registre des migrations (15B a été inscrite à distance sous 20261217200603). Après autorisation, appliquer uniquement 20261218200000_audit_mail_attempts.sql dans une transaction. Vérifier la colonne nullable client_report_path de audit_prospection_messages, la table vide audit_mail_attempts avec RLS, l’index unique partiel, les refus anon/authenticated et le droit serveur de lecture et d’exécution de audit_mail_action. Pas de nouveau bucket. La migration est additive, la version précédente peut lire les données mais ne connaît pas les réservations.
3. Vérifier la disponibilité RPC via PostgREST. Déployer le commit autorisé, vérifier READY et le domaine officiel. Conserver OFFICE_ALLOWED_USER_ID, SUPABASE_SECRET_KEY, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY et les variables OVH_SMTP_* existantes. Aucune nouvelle variable. Le scheduler horaire cron-job.org, authentifié par Bearer CRON_SECRET, reste indépendant.
4. Recette authentifiée en lecture seule. Contrôler un brouillon, une archive, les oppositions, Dot, le suivi et les trois états de verrouillage. Aucun essai SMTP ou IA sans accord distinct. Les choix en cours restent sur le navigateur et la prospection pour une même tentative précédente. Les PDF réellement envoyés déterminent les choix au renvoi suivant. Une prévisualisation commerciale doit être renouvelée après rechargement. Le panneau de lecture ne fournit aucune validation commerciale.
5. Pour revenir en arrière, suspendre les envois et vérifier le journal avant de revenir au déploiement a636328. Conserver toutes les tables, messages et archives. L’ancienne application ignore les opérations bloquées et peut remettre une prospection à ready. Maintenir les envois concernés suspendus jusqu’à vérification et correction. Aucun retour global de base.

## Vérification d’un incident

Une opération pending signifie en cours ou interrompue, uncertain signifie résultat incertain, accepted signifie acceptée par Exchange mais archivage à terminer. Les trois bloquent toute nouvelle tentative. Ne pas expirer ce verrou automatiquement. Vérifier auprès d’Exchange l’heure, l’identifiant SMTP, les destinataires et toute acceptation partielle, puis comparer le journal, les empreintes des fichiers privés et l’historique. Une acceptation ne prouve pas la livraison. Une réponse perdue après archivage se vérifie dans le journal archived et dans le message correspondant.

Après vérification et accord explicite, seule une tentative accepted dont la révision est intacte peut être finalisée sans SMTP par l’action archive de audit_mail_action avec les mêmes identifiants. Le rejeu de cette finalisation ne crée pas de deuxième message. Toute autre incertitude exige une réconciliation individuelle, jamais un changement de statut à l’aveugle. Une préparation échouée peut laisser une copie privée associée à la tentative. Aucune purge automatique.

## Réconciliation individuelle, distincte de la livraison

Le script mission-16b-reconcile.sql est réservé au seul dossier examiné en 16A. L’empreinte porte sur l’entreprise, l’audit, la prospection hors statut et le message initial. Elle permet de cibler les deux adresses sans les inscrire dans Git. Ne pas remplacer l’empreinte en cas de divergence.

1. Après installation et autorisation, vérifier le retour de non-remise auprès de Laurent, l’adresse initiale archivée, le destinataire corrigé, la projection privée, la date du 17 décembre 2026 à 23 h 18 min 52 s (Paris), l’absence de réponse, de relance, d’opposition et de toute autre activité. Sauvegarder la ligne et son historique. Obtenir une fenêtre sans édition.
2. Exécuter d’abord le fichier tel quel en session administrateur transactionnelle. Il verrouille une seule correspondance, compare l’empreinte et vérifie que seul le statut change. ROLLBACK est la valeur par défaut. Toute erreur impose un arrêt.
3. Seulement après accord individuel, dans une copie privée remplacer le dernier rollback par commit. Vérifier sent, les dates, les deux adresses, le même identifiant SMTP, une seule entrée initiale et le même PDF. Recharger la fiche et vérifier le récapitulatif sans confirmer l’envoi.
4. Pour annuler uniquement cette correction après accord, remettre le script en simulation et passer undo à true. Le contrôle doit réussir sur l’état intact. Après validation distincte, remplacer le dernier rollback par commit dans la copie privée. Ce retour rétablit le blocage initial. Refuser ce retour dès toute nouvelle activité. Aucun traitement groupé.

## Contrôles de développement

Le relevé en lecture seule compte sept dossiers ready avec sent_at, dont le dossier étudié et six autres. Aucun dossier Dot parmi eux. L’empreinte individuelle couvre les adresses constatées, la projection liée et l’archive. Aucun statut n’a été changé en production.

Sur le build de référence a636328 avec données synthétiques, Chrome à 1440 et 390 px a reproduit la case compte rendu cochée par défaut, le blocage avec la seule projection consultée, le déblocage immédiat après décochage et le retour de la case cochée après rechargement. Le contrôle de version restait indépendant de l’aperçu général. Rien ne démontre une obligation de consulter le rapport quand la case reste décochée, ni la séquence exacte de la session historique.

Le build local modifié a passé TypeScript, ESLint ciblé, 107 tests (96 scénarios antérieurs, dont les simulations HTTP adaptées à la confirmation et aux RPC, 11 supplémentaires), le contrôle PostgreSQL natif à deux sessions et les recettes Chrome à 1440 × 1000 et 390 × 844. Les services de test restent simulés. Le jeu SQL vérifie également la simulation de réconciliation, son application sur données fictives, son retour et le refus d’un dossier différent.

Pour rejouer, reprendre les outils et fixtures isolés des missions 14B et 15B sans fichier .env, uniquement avec les clés factices et Supabase local sur 127.0.0.1:56510. Exécuter les fichiers de tests node:test de supabase/tests avec node --test. Le mode natif de audit-mail-sql.mjs requiert un cluster neuf mission16b sur 127.0.0.1:56528, AUDIT_TEST_PG=1 et AUDIT_TEST_PASSWORD temporaire. Après npm run build, exécuter node supabase/tests/audit-ui.mjs une fois normalement puis avec MAIL_UI=1. Les captures commerciales synthétiques se trouvent dans build/recette-16b hors Git.

## Fichiers de la mission

- `app/api/audit-prospections/[id]/generate/route.ts`
- `app/api/audit-prospections/[id]/preview-pdf/route.ts`
- `app/api/audit-prospections/[id]/route.ts`
- `app/api/audit-prospections/[id]/send/route.ts`
- `app/companies/[id]/page.tsx`
- `components/companies/AuditProspectionEditor.tsx`
- `components/companies/AuditProspectionSendButton.tsx`
- `lib/audit-prospection-messages.ts`
- `lib/audit-prospections.ts`
- `supabase/tests/audit-ui.mjs`
- `supabase/tests/commercial-tests-api.mjs`
- `supabase/tests/dot-prospection.mjs`
- `supabase/tests/email-signature.mjs`
- `supabase/migrations/20261218200000_audit_mail_attempts.sql`
- `supabase/operations/mission-16b-reconcile.sql`
- `supabase/operations/mission-16b.md`
- `supabase/tests/audit-mail-fixture.mjs`
- `supabase/tests/audit-mail-sql.mjs`
