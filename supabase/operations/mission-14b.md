# Mission 14B — Tests internes OVH

Base fb9311a, version affichée 2.8.0.2. Aucun déploiement dans cette mission.

## Utilisation

Enregistrer le brouillon Dot ou la prospection après audit et vérifier les PDF requis. Pour une relance, utiliser le contenu préparé dans l’éditeur. Cliquer sur « Envoyer un e-mail de test », contrôler l’entreprise, l’objet préfixé, les documents et le destinataire unique contact@lbmedia.fr. Confirmer volontairement. Les scripts de test ne nécessitent ni SMTP réel ni appel IA.

Les trois routes d’envoi existantes acceptent PUT pour les deux phases du test et POST pour l’envoi commercial. La préparation ne réserve rien. La confirmation recalcule le contenu, les fichiers et leurs empreintes, la révision commerciale et le dernier identifiant de test. L’identifiant de confirmation est la clé primaire. La réservation verrouille la prospection et vérifie l’opposition. Les contrôles sont répétés avant SMTP. Une confirmation devenue obsolète ou déjà consommée ne doit jamais être rejouée. Une nouvelle intention explicite est requise après un succès.

La route GET test-email expose à l’utilisateur autorisé les 30 derniers tests de cette prospection. Les archives privées conservent les contenus et les empreintes des fichiers. Les PDF et le logo ne sont pas dupliqués en stockage. Aucun changement de bucket. Le journal garde ses identifiants même si le dossier disparaît. Il n’existe pas de suppression en cascade ni d’accès direct anon ou authenticated. Le serveur lit avec service_role et écrit via deux procédures limitées. Les tests ne créent pas de référence de fil commercial.

## Résultat SMTP à vérifier

Un résultat accepted correspond à l’acceptation par Exchange. Un rejet explicite ou un échec avant transport donne failed. Une perte de réponse après soumission donne uncertain. Si toute finalisation échoue, la réservation reste pending. Les deux derniers cas bloquent les nouveaux tests de ce dossier. Ne jamais libérer automatiquement le verrou. Vérifier les traces Exchange, l’heure, l’objet et le Message-ID avant de décider. Si l’état reste inconnu, conserver le blocage. Après validation distincte, réconcilier la ligne technique sous contrôle administrateur avec preuve, date et opérateur, sans modifier la prospection. Ne pas relancer un envoi commercial en guise de test.

## Livraison 14C après accord de Laurent

1. Vérifier GitHub, le domaine Vercel, la base fb9311a, les changements en attente, les sauvegardes Git, Supabase et Storage et la restauration. Refaire les tests en environnement isolé. Conserver les variables serveur existantes, notamment OFFICE_ALLOWED_USER_ID, SUPABASE_SECRET_KEY et OVH_SMTP_*. Aucune nouvelle variable ni tâche planifiée.
2. Examiner les migrations effectivement enregistrées, les contraintes, les droits et les politiques. Appliquer seulement 20261216210000_commercial_email_tests.sql en transaction unique. Si l’outil encapsule déjà le SQL dans une transaction, lui confier uniquement le corps transactionnel. Vérifier la table vide, la RLS, les droits des deux fonctions et les index. La version 2.8.0.2 peut continuer à fonctionner avec cette table.
3. Après autorisation, livrer le code avec la version 2.8.0.3 dans un commit séparé. Contrôler READY, le domaine, la version, les boutons et l’historique. Aucun test SMTP réel sans accord distinct. Recharger les onglets ouverts avant la livraison.
4. Traiter séparément le dossier Le Beffroi, hors activité sur la fiche. Vérifier la sauvegarde et l’absence de nouvelle démarche, réponse ou opposition. Après accord spécifique, exécuter operations/beffroi-reclassify.sql dans une session administrateur, en une transaction. Ne pas remplacer l’empreinte embarquée si elle ne correspond plus. Réexaminer alors le dossier avec Laurent. Le contrôle porte sur l’entreprise, l’opportunité, la prospection et le message, en UTC. Les tests locaux substituent uniquement en mémoire l’empreinte d’un exemple synthétique.
5. Le script sauvegarde les quatre lignes et la tentative originale dans le journal technique, contrôle cette copie, puis retire précisément le message interne du registre commercial et la tentative de la liste active. Il conserve le corps historique et le HTML disponibles, sans inventer d’enveloppe MIME. Vérifier après rechargement le statut brouillon, l’adresse commerciale, les confirmations, l’analyse, l’absence d’échéance et de premier envoi commercial, la présence du test requalifié et les oppositions. N’envoyer aucun message à cette étape.

## Retour arrière

En cas d’erreur avant validation SQL, annuler la transaction. Après validation, conserver le journal technique et les archives. Si Laurent souhaite annuler la requalification et que le dossier est intact, utiliser operations/beffroi-undo.sql après vérification et accord. Il refuse tout changement de ligne, message ou test ultérieur et conserve la trace de l’annulation. Toute évolution du dossier impose une analyse manuelle. Ne pas restaurer globalement la base.

Pour revenir à l’application précédente, vérifier les opérations en cours, réaffecter le déploiement Vercel de fb9311a et contrôler le domaine. L’ancienne version ne bloque pas les adresses de test. Suspendre les essais et ne pas changer les destinataires. Garder la migration additive en place. Ne pas écraser la branche principale.

## Recette reproductible

Dans un worktree sans fichier .env, utiliser les paramètres fictifs locaux des tests Dot. DOT_PGLITE pointe vers le paquet PGlite isolé. Exécuter node --test supabase/tests/commercial-tests-api.mjs supabase/tests/commercial-tests-sql.mjs supabase/tests/dot-prospection.mjs et la suite de référence. Pour les captures, utiliser LBMEDIA_TEST_TOOLS, DOT_FIXTURE, DOT_SCREEN et SIGNATURE_OUTPUT avec des données de recette. Après le build local, exécuter séparément dot-ui.mjs, email-signature-ui.mjs et delivery-ui.mjs dans supabase/tests. Ne jamais cibler une base de production.
