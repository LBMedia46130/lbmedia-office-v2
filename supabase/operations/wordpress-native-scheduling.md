# Programmation native WordPress — 07C

## Mise en production du 26 décembre 2026

La V2.8.0.7 reprend 07B (`28a47d3`) sur 08C (`f6c7dc4`). Le code applicatif `2568d84` a été déployé sur Vercel, puis redéployé avec le mode natif en production uniquement. La recette couvre les lectures et la préservation des données. Les écritures WordPress en conditions réelles restent à valider sur accord spécifique.

- Avant intervention, aucune échéance WordPress dans Office ou dans l’inventaire REST des articles futurs. Fuseau du site confirmé à Europe/Paris.
- Point chiffré 17B2 à 20 h 20 UTC. La rotation automatique conserve deux points quotidiens sur C et a retiré les copies 08C et 07C de ce volume. Copies rétablies depuis J et empreintes vérifiées. La prochaine rotation pourra les retirer à nouveau de C. Restauration hors ligne de 67 tables et 1 985 lignes sans écart, une table système vide omise et 277 objets relus.
- Migration `202612260001_wordpress_schedule.sql` enregistrée sous `20261226202259_wordpress_schedule`. La colonne nullable `publications.wordpress_schedule_state` réserve les opérations sur le canal website. Le déclencheur protège le marqueur et bloque la suppression pendant une opération ou une programmation native. Aucun changement de RLS, RPC ou Storage. Contrôle transactionnel des 46 publications, marqueur initial vide, déclencheur actif et lecture PostgREST réussie.
- 92 tests applicatifs simulés, huit groupes d’interface LinkedIn, contrôles SQL locaux et Chrome à 1 366 et 390 px réussis. TypeScript, contrôle Git et build réussis. ESLint ciblé sur le lot applicatif sans erreur, trois avertissements. Le contrôle distinct de la barre latérale pour le versionnement reproduit trois erreurs et un avertissement présents avant 07C. Seul le numéro de version a changé.
- Dans Office en production, consultation du tableau de bord, des actualités, du planning et du panneau WordPress. Statut publié et permalien confirmés par lecture du billet 2975. Programmations LinkedIn et Google Business du 29 décembre à 8 h 10 conservées. Aucune commande réelle d’article ou de diffusion sociale pendant la recette.

## Configuration et limites

Le serveur utilise `WORDPRESS_URL`, `WORDPRESS_USERNAME` et `WORDPRESS_APP_PASSWORD`. Le mode `WORDPRESS_NATIVE_SCHEDULING` est activé uniquement en production. Le second verrou `ALLOW_WORDPRESS_PUBLISHING` doit autoriser les changements volontaires de statut. Sa valeur sensible existante est masquée, son changement a été refusé par le contrôle automatique. Ne pas déduire son ouverture de la réussite des lectures. Conserver les écritures désactivées en prévisualisation.

L’utilisateur exporte le contenu WordPress avant programmation. Office convertit l’heure de Paris en UTC et relit le statut et la date après écriture. En cas de réponse incertaine, attendre deux minutes puis actualiser le statut. Ne pas renvoyer automatiquement la demande. Avant toute bascule, vérifier les programmations héritées sans marqueur. Ne pas réactiver l’ancien traitement pendant une programmation native ou une opération incertaine.

WordPress gère la mise en ligne. L’accès à Santé du site nécessite une session administrateur et le diagnostic des événements planifiés est absent de l’API disponible. La ponctualité de WP-Cron reste à vérifier. Aucun appel manuel à wp-cron.php.

La tâche LBMedia Office de cron-job.org appelle chaque heure `/api/scheduler/publish-due`, protégé par `CRON_SECRET`. La console affichait 45 réponses HTTP 200 le 26 décembre. Aucun déclenchement manuel ni changement. Le statut Office peut suivre avec retard. Pour Google en attente, prévoir un passage Office après l’accès public de l’article et au moins deux minutes avant l’échéance. Une programmation LinkedIn à 8 h 10 traitée par cette tâche seule risque d’attendre 9 h. Ne pas déplacer les horaires automatiquement.

## Recette restante

Sur accord explicite, vérifier le verrou d’écriture en production, puis tester sur un article autorisé la programmation, le déplacement, l’annulation et la mise en ligne effective. Comparer les heures, le contenu Elementor, Rank Math, le visuel et les liens. Contrôler le journal des tâches et la consultation publique anonyme. Ne pas modifier les deux planifications sociales du 29 décembre pour cette recette.
