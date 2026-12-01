# Mise en production contrôlée — parcours LinkedIn, future V2.7.1.0

Procédure préparée le 1 décembre 2026 pour `J:\lbmedia-office-v2` (PowerShell,
Windows), Supabase et Vercel. **Document de préparation : aucune étape de
production n'est autorisée par sa rédaction.** Les commandes ci-dessous sont à
exécuter ultérieurement, uniquement après les autorisations indiquées.

La version affichée reste **2.7.0.0**. Le commit de production connu est
`97bf174c3f58123b49703f6b567aff6cf590ee89`. AGENTS.md est conservé sans changement.
La route Zoho `/send` reste intacte, non suivie et hors livraison.

## Parcours simplifié validé : procédure à utiliser

L'utilisateur a validé une seule fenêtre de maintenance, pour un opérateur
unique. Ce parcours remplace les restrictions par IP/ID et la multiplication des
environnements décrites plus bas ; les détails techniques et retours arrière
restent disponibles comme référence. Aucun nouveau parcours applicatif ajouté.

1. Sur autorisation : arrêter cron-job.org, fermer les onglets Office et neutraliser
   les anciens déploiements par la règle Hostname différent du domaine habituel
   → Deny. Vérifier la fin des anciennes invocations pendant la durée configurée.
2. Commit/push des seuls 39 fichiers du manifeste, variable Vercel préparée en
   `paused` avant le push ; vérifier le nouveau SHA réellement servi.
3. Prendre le checkpoint final sous maintenance, conserver la sauvegarde initiale
   déjà vérifiée et contrôler la cohérence base/visuels.
4. Appliquer 0000 → 0001 → 0002 → 0003, avec arrêt à la première erreur et contrôles
   de droits/invariants. Déployer le même code en `transactional`, flag SQL false.
5. Après accord pour la recette, activer le parcours et effectuer reset/correction.
   La republication exige toujours une autorisation explicite distincte. Cron
   reste arrêté jusqu'au résultat validé et à l'examen des échéances accumulées.

L'activation n'exige pas de règle par publication pour cet outil à utilisateur
unique : anciennes URL bloquées, cron arrêté et opérateur informé constituent
les barrières retenues. Pas de retour legacy après 0002. La version reste
2.7.0.0. Aucun des lots de maintenance ci-dessus n'est autorisé par cette page.

### Résultat du lot de sauvegarde explicitement autorisé

Sauvegarde réalisée en lecture seule le 1 décembre 2026, hors Git :

- Archive PostgreSQL custom complète, schéma SQL, rôles sans mots de passe,
  inventaire et empreintes de **54 tables**, dont **17 tables public**. Le dump
  et les empreintes utilisent le même snapshot transactionnel exporté.
- **42 visuels news-visuals**, **96 657 888 octets**, copiés puis téléchargés une
  seconde fois avec SHA-256 identiques. Aucun visuel éditorial manquant ni URL
  éditoriale externe au bucket. Métadonnées avant/après identiques au snapshot.
- Restauration réelle sur PostgreSQL local **17.12** : les **54 tables** sont
  présentes, avec nombres de lignes et empreintes identiques à la source.
- Restauration locale des objets et de leurs métadonnées ; relecture HTTP sur
  127.0.0.1 : octets et types MIME identiques pour les **42 visuels**. Il s'agit
  d'un contrôle des fichiers/objets, pas d'un clone hébergé de l'API Storage.
- Deux copies d'une archive **AES-256-GCM**, environ **94 Mo**, sur les volumes
  C: et J:, avec accès NTFS restreint. Déchiffrement de contrôle et vérification
  de chaque fichier réussis ; empreintes des copies identiques. Ce sont deux
  emplacements locaux, pas une copie hors ordinateur.
- Récupération possible via le compte Windows (DPAPI), ou via le **mot de passe
  de la base valide au moment de la sauvegarde** et les paramètres de récupération
  joints. Conserver ce mot de passe même en cas de rotation future ; aucune clé
  ou valeur de mot de passe n'est incluse dans Git ou les comptes rendus.

Adaptations de répétition Windows, consignées dans le journal privé : extension
Supabase Vault indisponible dans ces binaires, avec **zéro secret Vault en
production** ; huit entrées de plateforme omises uniquement de la liste de
répétition. Les appartenances/options des rôles sont restaurées, avec l'admin
local comme grantor à la place des grantors gérés de Supabase. L'archive originale
et le fichier roles.sql ne sont pas modifiés. Une reprise hébergée devra utiliser
une cible Supabase compatible et ses rôles/extensions gérés ; cette répétition
ne prétend pas répliquer toute la plateforme sur Windows.

Les serveurs PostgreSQL de répétition et le serveur HTTP local sont arrêtés.
Les originaux temporaires restent protégés par ACL ; aucune purge n'a été faite.
Les chemins et journaux privés sont indiqués par les marqueurs du cache opérateur
`node_modules/.cache/lbmedia-release`, ignoré par Git. La copie chiffrée secondaire
est dans `J:\LBMediaOffice-Backups\20261201-185234Z`.

Ce checkpoint précède la maintenance : cron est toujours actif. Il faudra un
checkpoint final cohérent pendant la fenêtre autorisée. Aucune migration,
modification de droit, suspension, publication, création de clé, commit, push ou
déploiement n'a été réalisé par ce lot. L'accès GitHub existant et le droit de
push sur le dépôt Office ont également été vérifiés en lecture seule.

## 1. Responsabilités et conditions préalables

Dans ce document :

- **Codex local** : peut préparer les fichiers, contrôler Git, les migrations et
  les tests fictifs. Ces opérations n'autorisent aucune connexion de production.
- **Codex après autorisation** : peut exécuter des commandes précisément convenues
  si les outils, accès privés et cibles vérifiées sont disponibles. Chaque lot
  autorisé doit préciser son périmètre : lecture/sauvegarde, commit/push,
  déploiement, migrations, activation, puis publication réelle.
- **Utilisateur / opérateur** : identifie les services réellement configurés,
  utilise les tableaux de bord et authentifications privées, approuve les
  interruptions, vérifie LinkedIn et autorise explicitement le contenu à publier.
  Codex peut l'assister ; aucun secret ne doit être copié dans le chat.

**État vérifié localement :** les clients `psql`, `pg_dump`, `pg_restore`,
`pg_dumpall`, Supabase CLI, Vercel CLI, Docker et AWS CLI ne sont pas sur PATH.
Leur installation/configuration n'est pas effectuée par cette procédure.
Les outils temporaires des tests ne constituent pas une chaîne de sauvegarde.

Les reprises du scheduler externe, la disponibilité PITR,
les protections des anciennes URL et la restauration complète de Supabase
restent à vérifier. **Ces points ne sont pas des garanties déjà acquises.**

### Environnement Vercel confirmé par l'utilisateur

- Domaine habituel à préserver : `lbmedia-office-v2.vercel.app`.
- Offre : Hobby ; protection actuelle : Standard Protection.
- Firewall disponible avec règles personnalisées, expressions régulières et
  action Deny. Aucune règle créée ni activée lors du relevé utilisateur.
- Intention de la règle à préparer : refuser les autres noms d'hôte du projet
  afin de neutraliser les URL des anciennes versions, en conservant le domaine
  habituel. La syntaxe, les exceptions et la couverture effective doivent être
  vérifiées dans Vercel avant toute activation autorisée.

Vérification directe en lecture seule du tableau de bord, après connexion de
l'utilisateur : projet et offre Hobby confirmés ; domaine habituel et production
Ready sur le commit `97bf174c3f58123b49703f6b567aff6cf590ee89` ; Vercel
Authentication activée avec Standard Protection. Aucun secret de bypass
d'automatisation ni domaine d'exception n'est affiché dans les listes consultées.
Le Firewall indique zéro règle personnalisée. Son formulaire propose **Hostname**,
**Does not equal** et **Deny** : la règle simple à soumettre à autorisation est
donc `Hostname Does not equal lbmedia-office-v2.vercel.app` → `Deny`.
Elle bloquera aussi les Preview et les autres alias du projet ; ce périmètre est
intentionnel pour les versions reliées à la production. Le formulaire exploré a
été fermé en abandonnant les changements, sans création ni activation de règle.
L'accès technique Vercel et la disponibilité des réglages sont confirmés ; leur
efficacité sur les anciennes URL restera à vérifier après activation autorisée.

### Sauvegardes Supabase : vérification directe en lecture seule

Après connexion de l'utilisateur, le tableau de bord du projet Office confirme :

- Offre **Free** : aucun backup planifié disponible ; PITR non disponible sur
  l'offre actuelle. Aucune souscription ni modification de plan effectuée.
- Bucket **news-visuals** présent et public. Les autres buckets existants ne
  doivent pas être modifiés par l'intervention LinkedIn.
- Protocole **S3 activé**, région `eu-west-1`, mais **aucune clé S3 créée**.
- Connexion PostgreSQL directe disponible en IPv6 ; **Session pooler sur 5432**
  proposé comme alternative IPv4, sans supplément. Ses paramètres ont été
  consultés sans révéler ni changer le mot de passe de la base.

La voie retenue est une sauvegarde logique locale de PostgreSQL, accompagnée
d'une copie des octets Storage et de leur inventaire. Elle ne nécessite pas
d'abonnement supplémentaire. Pour Storage, privilégier les accès serveur déjà
configurés localement et l'API Storage ; ne créer une clé S3 que si nécessaire et
après autorisation distincte. L'accès au tableau de bord ne fournit pas le mot
de passe PostgreSQL : sa disponibilité et l'installation des clients sont les
prérequis techniques restants avant une sauvegarde restaurable.

Préparation locale complémentaire : clients officiels PostgreSQL **17.12**
téléchargés depuis EDB, archive contrôlée avec le SHA-256 publié par l'éditeur ;
`psql`, `pg_dump`, `pg_dumpall` et `pg_restore` répondent à `--version`.
Ils sont disponibles en cache local ignoré par Git, sans installation de service
Windows ni changement du PATH. Un assistant local de saisie du mot de passe est
préparé : stockage chiffré Windows DPAPI, répertoire à accès restreint, hors des
fichiers versionnés, aucune connexion réseau depuis cet assistant. La présence
d'un mot de passe saisi ne vaut ni validation de connexion ni autorisation de
sauvegarder ou migrer la production.

Contrôle de connexion ensuite explicitement autorisé et réussi : PostgreSQL
**17.6**, rôle et base attendus, transaction en **lecture seule**. La validation
TLS complète utilise le certificat public indiqué par le tableau de bord
Supabase (Download certificate), conservé uniquement dans le cache opérateur ;
le premier essai avec les seules autorités publiques génériques a été refusé,
sans désactivation de TLS ni de la vérification du nom d'hôte. Le mot de passe
saisi localement est donc valide. Seules les métadonnées de connexion ont été
lues : aucune donnée métier, sauvegarde, migration ou écriture n'était autorisée
dans ce contrôle et aucune n'a été exécutée. Le prochain lot de sauvegarde et
de vérification de restauration demande une autorisation distincte.

Aucune sauvegarde, restauration, requête SQL métier, création de clé ou migration
n'a été exécutée pendant cette inspection. Les moyens sont identifiés, mais la
restaurabilité n'est pas encore vérifiée ; elle le sera lors du lot autorisé.

### Ordonnanceur confirmé par l'utilisateur

Relevé communiqué par l'utilisateur le 1 décembre 2026, sans modification de
configuration ni suspension :

- Service externe : **cron-job.org** ; nom de la tâche : **LBMedia Office**.
- Fréquence réelle : **toutes les heures** ; tâche **active**.
- Les huit dernières exécutions visibles retournent **HTTP 200 OK**.
- Dernière exécution relevée : **1 décembre 2026 à 18h00:54**, heure telle que
  rapportée ; fuseau de l'interface à confirmer avant conversion en UTC.
- La réponse JSON confirme une publication Brevo détectée, bloquée volontairement
  par `ALLOW_BREVO_PUBLISHING`, sans erreur technique rapportée pour cette
  exécution. Ce résultat ne prouve ni une publication LinkedIn ni son arrêt.

Le prérequis d'identification de l'ordonnanceur est levé. Le gel opérationnel
reste à réaliser ultérieurement, sur autorisation : **la tâche n'est pas
suspendue**. Restent à relever avant ce gel la destination/méthode configurées,
le fuseau, les délais, les reprises éventuelles et les possibilités de vérifier
la fin d'une exécution. Ne pas exposer les URL privées ou headers d'autorisation.
Ce relevé n'établit pas à lui seul l'absence d'autres déclencheurs.

### Fiche privée d'intervention à remplir avant GO

Conserver hors Git : identités des projets Supabase et Vercel, domaine et alias
de production, toutes les URL de déploiements encore accessibles, SHA déployés,
environnements Preview/Production, opérateur et fenêtre Europe/Paris + UTC.
Ajouter : ordonnanceur réel, propriétaires, cadence, délais/retries et files,
autres producteurs LinkedIn, durée maximale réelle des fonctions Vercel,
preuves d'arrêt, politiques Firewall/Deployment Protection disponibles,
sauvegardes et empreintes, cible isolée de restauration et résultat du test.
Choisir aussi la publication de recette, ses pairs et le responsable autorisant
son unique republication. Ne pas inscrire ces identifiants privés dans ce dépôt.

## 2. Livraison exacte et contrôles locaux

**Codex local** prépare et vérifie. **Utilisateur** autorise séparément le commit
et le push ; ils ne sont pas effectués maintenant.

La liste exhaustive des **39 fichiers** à intégrer est
[`operations/release-files.txt`](operations/release-files.txt), un chemin par ligne.
Elle comprend 18 fichiers applicatifs et 21 fichiers SQL/documentation/tests.
Les modifications WordPress/générations sont les dépendances nécessaires du lien
et du visuel partagés avec LinkedIn, sans refonte de ces intégrations.

AGENTS.md est déjà suivi et inchangé : il est conservé dans l'arbre livré, sans
nouvelle modification à indexer. Exclure explicitement :

- `app/api/zoho/estimates/[estimateId]/send/route.ts` ; son SHA-256 initial est
  `83B5CCBFB83E9C9D810F2D15F70613EEC540AF23DA34CCA7644A1EEAFB197057`.
- `.env*`, `.vercel`, `.next`, dépendances, dumps, exports de production,
  sauvegardes Storage, fichiers d'authentification et outils temporaires.

Avant la fenêtre, vérifier que les sources et empreintes des quatre migrations
sont celles validées, que `origin` pointe vers le dépôt attendu (sans publier
d'éventuel jeton d'URL), que `main` n'a pas divergé et que l'index est vide.
Si `origin/main` a évolué, arrêter et revoir le diff ; aucun push forcé.

Contrôles prévus sur l'état final : ESLint ciblé sur les fichiers applicatifs,
tests fictifs documentés dans IMPLEMENTATION_VALIDATION.md, `git diff --check`,
`npm run build`. Le build déjà validé ne dispense pas de le relancer après une
nouvelle modification applicative. Aucun script d'import ou de publication.
Le build est `next build` ; aucune migration automatique n'est prévue.

Commandes de préparation du commit, **seulement à l'étape autorisée** :

```powershell
Set-Location -LiteralPath 'J:\lbmedia-office-v2'
$releaseFiles = @(Get-Content -LiteralPath 'supabase/operations/release-files.txt')
if ($releaseFiles.Count -ne 39 -or
    (@($releaseFiles | Sort-Object -Unique)).Count -ne 39) { throw 'Manifest invalide' }
foreach ($releaseFile in $releaseFiles) {
    if (-not (Test-Path -LiteralPath $releaseFile -PathType Leaf)) { throw 'Fichier manquant' }
}
$alreadyStaged = @(git diff --cached --name-only)
if ($LASTEXITCODE -ne 0 -or $alreadyStaged.Count -ne 0) { throw 'Index non vide ou Git en erreur' }
git add -- $releaseFiles
if ($LASTEXITCODE -ne 0) { throw 'Indexation interrompue' }
$stagedFiles = @(git diff --cached --name-only)
if ($LASTEXITCODE -ne 0) { throw 'Lecture index impossible' }
if (Compare-Object ($releaseFiles | Sort-Object) ($stagedFiles | Sort-Object)) {
    throw 'Index différent du manifest : ne pas committer'
}
git diff --cached --check
if ($LASTEXITCODE -ne 0) { throw 'Diff invalide' }
git diff --cached --stat
# Revue humaine finale, build réussi et autorisation avant les deux commandes :
# git commit -m "Secure LinkedIn redrafting and delivery workflow"
# git push origin main
```

Après commit, consigner le nouveau SHA, le résultat du push et le manifeste
effectivement committé. Comparer à nouveau le hash Zoho ; il doit rester
non suivi. Aucun `git add .`, aucune modification de numéro de version.

**GO 0 :** livraison relue, contrôles locaux réussis, manifeste exact, pas de
changement étranger et fiche privée complète. Sinon : rester en préparation.

## 3. Comprendre les trois barrières et leurs limites

| État | Code déployé | SQL | Ce qui est permis |
| --- | --- | --- | --- |
| État actuel | ancien commit, ignore le mode | schéma ancien | envois historiques possibles |
| Gel externe | ancien puis nouveau code | schéma ancien | aucune nouvelle entrée LinkedIn autorisée ; vider les requêtes en vol |
| `paused` | nouveau code, variable serveur explicite | ancien, partiel ou complet | pas de nouvel envoi LinkedIn ni mutation via les routes adaptées |
| `transactional`, flag SQL `false` | nouveau code uniquement | 0000–0003 complètes | lectures, refus des nouveaux départs ; finalisation/résolution contrôlée possible |
| `transactional`, flag SQL `true` | nouveau code uniquement | 0000–0003 contrôlées | nouveaux départs autorisés, sous contrôle des entrées externes |

`LINKEDIN_WORKFLOW_MODE` est une variable **serveur**, jamais `NEXT_PUBLIC`.
Absente, elle vaut `legacy` ; une valeur inconnue vaut `paused`.
Changer une variable Vercel exige un nouveau déploiement et ne modifie pas les
anciennes versions. [Documentation Vercel](https://vercel.com/docs/environment-variables/managing-environment-variables).

Le flag SQL n'existe qu'après 0002. `operations/pause_linkedin.sql` n'est donc
pas utilisable avant cette migration. Il bloque les nouvelles tentatives, sans
annuler une requête distante déjà partie. Il ne neutralise **jamais** l'ancien
code : celui-ci peut envoyer à LinkedIn avant de tenter son UPDATE Supabase.
Après 0002, cet UPDATE serait refusé, alors que le post pourrait déjà exister.

Le scheduler appelle la fonction LinkedIn en interne : bloquer uniquement
`/api/publications/*/publish-linkedin` au bord du réseau est insuffisant.
**Les deux méthodes GET et POST de `/api/scheduler/publish-due` peuvent publier.**
Ne jamais appeler cette URL pour tester sa santé ou son blocage en production.

## 4. Identifier, suspendre puis prouver l'arrêt des producteurs

**Utilisateur** pilote les tableaux de bord et les services externes.
**Codex**, après autorisation de lecture, peut aider à inventorier et analyser
les preuves ; il ne présume pas que le scheduler est un cron Vercel.

1. Recenser les accès manuels : onglets Office, URL de production, alias,
   anciennes URL immuables, Preview, sessions et machines locales `next dev/start`
   utilisant la base de production, scripts/curl et appels API enregistrés.
2. Consulter la tâche **LBMedia Office sur cron-job.org**, confirmée active et
   horaire, et compléter les méthodes, destinations, fuseau, délais et reprises.
   Corréler sa configuration avec les logs Vercel, sans la déclencher manuellement.
   Vérifier également Windows Task Scheduler, CI, Make/n8n/Zapier ou équivalents
   s'ils existent, ainsi que Supabase Cron/pg_cron, pg_net, webhooks et Edge
   Functions. L'absence de déclaration dans Git ne prouve pas leur absence.
3. Suspendre effectivement ces tâches, leurs retries, files et traitements déjà
   distribués. Consigner heure, dernier appel, prochain déclenchement désactivé
   et preuve du fournisseur. Un simple changement d'URL n'annule pas une file.
4. Inventorier tout producteur LinkedIn direct hors Office et l'arrêter pour la
   fenêtre. Les envois Brevo déjà délégués au fournisseur sont indépendants : ne
   pas les annuler sans demande distincte.
5. Fermer les éditeurs et stopper les écritures sur news/publications et les
   visuels : opérateur seul, imports/générations suspendus, pas de poste local
   connecté à la production. Un utilisateur Office bloqué n'arrête pas un script
   privilégié ; vérifier chaque writer recensé.
6. Installer, après autorisation, une barrière Vercel réellement applicable aux
   anciennes URL et aux alias : refuser le scheduler et les entrées de publication
   LinkedIn sur toutes les versions, Production et Preview comprises. Vérifier
   la couverture réelle, l'ordre des règles, les variantes de chemin et les
   exemptions/bypass. Ne pas supposer qu'une protection Preview couvre la
   production ou qu'une règle couvre les anciens déploiements sans preuve.
   [Firewall](https://vercel.com/docs/vercel-firewall),
   [Deployment Protection](https://vercel.com/docs/deployment-protection).
   Pour les anciennes URL, préférer une interdiction complète d'accès à ces
   déploiements. Pendant le gel, bloquer également les écritures éditoriales et
   générations via le domaine canonique, et l'ouverture des pages d'actualité
   susceptibles d'écrire lors d'un GET. La seule interdiction des méthodes POST
   ne constitue donc pas une mise en maintenance suffisante. Préserver les seuls
   accès de diagnostic en lecture expressément recensés.
7. Pendant cette suspension, préparer une règle de recette future : publication
   uniquement depuis le domaine canonique, pour le chemin de l'ID approuvé et
   l'opérateur autorisé ; refus des autres chemins/hosts. Le scheduler reste
   entièrement bloqué. Si la configuration disponible ne permet pas cette
   restriction, **ne pas activer globalement le SQL pour le premier test**.
8. Les anciennes versions doivent être rendues inaccessibles aux entrées
   mutantes, y compris pour un utilisateur authentifié. Un ancien onglet ou un
   cookie de bypass ne doit pas contourner le gel. Si aucune barrière vérifiable
   n'est possible, une mise hors service des anciens déploiements exige une
   autorisation distincte ; sans solution, NO-GO.

Ne pas révoquer ou effacer par défaut les jetons LinkedIn partagés : c'est une
écriture hors procédure, et les anciens déploiements peuvent lire la même table
`linkedin_connection`. Une rotation du secret cron ou une nouvelle variable
d'environnement ne suffit pas à arrêter les anciennes versions.

### Prouver la fin des anciennes exécutions

Après la fermeture des entrées, attendre la durée maximale **réelle** d'une
exécution configurée dans Vercel, plus la vidange attestée des files/retries.
Consigner cette durée depuis le tableau de bord ; ne pas inventer un délai de
60 secondes. Vérifier qu'aucune invocation ancienne n'est encore active et
qu'aucun nouveau départ n'apparaît depuis la fermeture. Corréler logs Vercel,
fournisseur scheduler et état LinkedIn réel, sans exporter les headers/secrets.

Les anciennes tentatives n'ont pas d'archive transactionnelle : l'absence de
ligne `sending` ne prouve rien avant migration. Toute requête interrompue après
un POST externe, timeout ou statut divergent impose arrêt et vérification
manuelle par l'utilisateur sur LinkedIn. Ne jamais republier pour « vérifier ».
Ne pas tuer indistinctement les connexions Supabase : elles peuvent appartenir
aux autres modules. Après migration, consulter en plus les tentatives
`reserved/sending/uncertain` ; aucune n'est libérée par expiration seule.

La suspension du scheduler partagé arrête aussi ses déclenchements WordPress,
Facebook et Brevo. Choisir une fenêtre sans échéance d'autres supports et faire
accepter cette suspension temporaire. Si ce n'est pas possible, replanifier
l'intervention plutôt que modifier les intégrations ou laisser le scheduler actif.

**GO 1 :** déclencheurs identifiés et désactivés, anciennes entrées bloquées,
workers vidés et résultats distants réconciliés. Sinon : aucune migration 0002,
aucune activation. Les preuves doivent être enregistrées, pas seulement supposées.

## 5. Déployer d'abord le nouveau code en pause, sur le schéma ancien

**Utilisateur** règle Vercel et autorise commit/push/déploiement.
**Codex après cette autorisation** peut indexer le manifeste exact, committer,
pousser et contrôler les résultats. Ces opérations restent interdites aujourd'hui.

1. Avant le push vers `origin main`, définir explicitement
   `LINKEDIN_WORKFLOW_MODE=paused` pour le futur déploiement **Production**.
   Définir aussi Preview en pause ; ne pas supposer qu'il hérite de Production.
   Les Preview de tests doivent utiliser une base fictive et des services simulés,
   jamais une copie avec des jetons de production actifs.
2. Appliquer les commandes de commit de l'étape 2, après contrôle final du build.
   Pousser uniquement le commit ciblé autorisé ; le lien Git/Vercel peut lancer
   automatiquement le déploiement. La variable doit donc être prête **avant**.
3. Vérifier sur Vercel le projet, le SHA exact, l'état Ready, l'environnement
   Production et l'alias canonique. Ne pas se contenter d'un build Preview.
   Ne lancer aucun script SQL depuis le build.
4. Avec la session utilisateur autorisée, lire uniquement
   `/api/publications/<id-selectionne>/linkedin-history` : réponse `mode: paused`,
   `blocked: true`, sans interrogation du futur schéma. Refaire le contrôle sur
   les alias autorisés. Une page de login n'est pas une preuve de mode.
   Ne pas ouvrir une actualité pour faire ce contrôle (voir étape 10).
5. Contrôler de nouveau les anciens workers et les barrières de l'étape 4.

Cette séquence réalise **legacy actuel → nouveau code paused**, sans passage
inutile en production du nouveau code en legacy. Avant 0002, legacy serait
techniquement compatible, mais n'est pas utilisé comme étape active de recette.

**GO 2 :** bon SHA réellement servi en pause sur le schéma ancien ; zéro activité
LinkedIn. Échec : garder le gel externe, corriger ou redéployer le code compatible
en pause ; ne pas migrer pour tenter de réparer un mauvais déploiement.

## 6. Sauvegarde restaurable et cohérente, avant toute migration

**Utilisateur** fournit un emplacement chiffré, les accès privés et un
environnement isolé de restauration. **Codex après autorisation de sauvegarde**
peut exécuter les lectures et calculer les empreintes. Créer/restaurer une base
ou un bucket de test exige aussi l'autorisation de cette cible ; jamais production.

### 6.1 Préparer les outils et connexions Windows

Installer une distribution officielle de clients PostgreSQL 17 (version 17 à
jour, compatible serveur 17.6), AWS CLI pour l'API S3 Storage et les outils de
restauration isolée retenus. Vérifier versions et chemins exécutables. Ne pas
utiliser un `pg_dump` antérieur à la version majeure du serveur.

L'opérateur configure localement, hors dépôt et avec ACL NTFS limitées, des
fichiers `PGSERVICEFILE` et `PGPASSFILE`. Aucun mot de passe dans une commande,
URI imprimée, transcription ou variable publiée. Les services privés proposés :

- `lbmedia_prod_read` : base source, lectures de sauvegarde autorisées ;
- `lbmedia_prod_apply` : même projet confirmé, rôle postgres pour les migrations ;
- `lbmedia_restore_isolated` : cible sans réseau sortant, distincte de production.

Utiliser l'hôte/utilisateur du panneau Supabase Connect, connexion directe ou
pooler **session** compatible avec l'accès réseau Windows. Ne pas choisir le
pooler transactionnel 6543 pour ces opérations. Vérifier TLS et certificat
(`sslmode=verify-full` avec CA adaptée), sans désactiver la validation TLS.
Ne pas réinitialiser le mot de passe de la base pour faciliter une sauvegarde.

Exemple d'emplacement privé, à créer seulement lors de l'intervention autorisée :

```powershell
$backupRoot = Join-Path $env:LOCALAPPDATA 'LBMediaOffice-Backups'
$backupStamp = [DateTime]::UtcNow.ToString('yyyyMMdd-HHmmssZ')
$backupDir = Join-Path $backupRoot $backupStamp
# Vérifier d'abord chiffrement, ACL, espace libre et absence de synchronisation publique.
New-Item -ItemType Directory -Path $backupDir -ErrorAction Stop | Out-Null
# PGSERVICEFILE et PGPASSFILE pointent vers les fichiers privés préparés par l'opérateur.
```

Créer un journal privé daté, une copie chiffrée indépendante et une durée de
rétention approuvée. Le dump contient potentiellement comptes, messages et
jetons fournisseurs : traiter son intégralité comme sensible.

### 6.2 Capturer la base et la configuration

Maintenir le gel des écritures éditoriales et Storage pendant la capture.
Vérifier identité de cible, rôle, version et horloge par une requête de lecture
privée. Archiver les relevés des 15 sections, des comptes par canal/statut et
les anomalies. Les identifiants et résultats détaillés restent hors Git.

```powershell
psql --dbname='service=lbmedia_prod_read' -X --quiet --no-password -v ON_ERROR_STOP=1 --csv `
  --file='supabase/inspection/linkedin_preflight_export.sql' `
  --output=(Join-Path $backupDir 'preflight.csv')
if ($LASTEXITCODE -ne 0) { throw 'Préflight incomplet' }
psql --dbname='service=lbmedia_prod_read' -X --quiet --no-password -v ON_ERROR_STOP=1 --csv `
  --file='supabase/inspection/linkedin_before.sql' `
  --output=(Join-Path $backupDir 'before.csv')
if ($LASTEXITCODE -ne 0) { throw 'Précontrôle incomplet' }
pg_dump --dbname='service=lbmedia_prod_read' --no-password --format=custom `
  --file=(Join-Path $backupDir 'database.dump')
if ($LASTEXITCODE -ne 0) { throw 'Sauvegarde base échouée' }
pg_dump --dbname='service=lbmedia_prod_read' --no-password --schema-only `
  --file=(Join-Path $backupDir 'schema.sql')
if ($LASTEXITCODE -ne 0) { throw 'Sauvegarde schéma échouée' }
pg_dumpall --dbname='service=lbmedia_prod_read' --no-password --roles-only --no-role-passwords `
  --file=(Join-Path $backupDir 'roles.sql')
if ($LASTEXITCODE -ne 0) { throw 'Sauvegarde rôles échouée' }
pg_restore --list (Join-Path $backupDir 'database.dump') `
  --file=(Join-Path $backupDir 'archive-list.txt')
if ($LASTEXITCODE -ne 0) { throw 'Archive illisible' }
```

Le dump custom est une capture transactionnellement cohérente du périmètre
accessible ; vérifier sa couverture réelle, notamment données `public`, Auth,
métadonnées Storage, fonctions, politiques, triggers, séquences, extensions et
autres schémas applicatifs. Tout refus d'accès ou exclusion non expliquée bloque
la suite. Les rôles/ACL et paramètres de plateforme demandent une vérification
distincte ; les mots de passe exclus doivent être restaurables par une procédure
privée. Exporter/inventorier aussi les versions d'extensions et les configurations
non contenues dans le dump (Auth, buckets, politiques, Vercel, ordonnanceurs).
Les outils natifs et leurs options sont documentés par PostgreSQL :
[pg_dumpall](https://www.postgresql.org/docs/17/app-pg-dumpall.html),
[pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html).

Activer/vérifier la rétention des sauvegardes plateforme/PITR si disponibles
dans le plan réel et noter le point de restauration ; ne pas les présumer actifs.
Elles sont une protection complémentaire, et **ne sauvegardent pas les octets
Storage**. [Supabase Backups](https://supabase.com/docs/guides/platform/backups).

### 6.3 Sauvegarder les visuels et leur inventaire

Sauvegarder **tout le bucket `news-visuals`**, incluant les images communes et
historiques, et inventorier toute URL concernée située dans un autre bucket ou
chez un hébergeur externe. Une URL archivée seule ne protège pas son contenu.
Conserver chemins, tailles, dates, types MIME, cache/metadata et empreintes des
octets ; ne pas compter ETag comme SHA-256. Préserver aussi la configuration du
bucket et les métadonnées DB Storage de la capture précédente.

L'utilisateur relève l'endpoint S3, la région et configure un profil privé
`lbmedia-storage-backup`. Ne pas afficher les clés. Même si la clé autorise des
écritures, ce lot ne doit faire que LIST/GET/HEAD. Exemple futur :

```powershell
# $storageEndpoint et $storageRegion viennent du projet vérifié, sans valeurs dans Git.
aws s3api list-objects-v2 --bucket news-visuals --profile lbmedia-storage-backup `
  --endpoint-url $storageEndpoint --region $storageRegion --output json |
  Set-Content -LiteralPath (Join-Path $backupDir 'storage-before.json') -Encoding utf8
if ($LASTEXITCODE -ne 0) { throw 'Inventaire Storage échoué' }
aws s3 sync s3://news-visuals (Join-Path $backupDir 'news-visuals') `
  --profile lbmedia-storage-backup --endpoint-url $storageEndpoint `
  --region $storageRegion --only-show-errors
if ($LASTEXITCODE -ne 0) { throw 'Copie Storage échouée' }
```

Laisser la pagination CLI active et vérifier son résultat complet. **Jamais de
`--delete`**, jamais inverser source et destination pendant la sauvegarde.
Relancer LIST après copie et comparer clés/tailles/dates/ETag avant/après ; une
mutation impose une nouvelle capture cohérente. Lire et archiver via HEAD les
métadonnées utiles de chaque objet ; vérifier que les noms d'objets sont
représentables sous Windows, sans collisions de casse/chemins. Sinon utiliser
un export conservant les clés exactement, pas une copie locale silencieusement
incomplète. [API S3 Storage](https://supabase.com/docs/guides/storage/s3/compatibility).

Produire un manifeste SHA-256 de chaque fichier copié, ainsi que des dumps,
inventaires et SQL approuvés. Recalculer après la copie chiffrée indépendante.
Comparer nombre d'objets, sommes des tailles et chemins avec l'inventaire S3 ;
re-télécharger indépendamment au minimum tous les visuels référencés par les
LinkedIn et leurs archives/groupes et comparer leurs octets.

Exemple de manifeste local (ne contient pas de clé d'accès ; reste néanmoins
privé car il révèle les noms des fichiers sauvegardés) :

```powershell
$backupHashes = @(Get-ChildItem -LiteralPath $backupDir -File -Recurse -ErrorAction Stop |
  Where-Object { $_.Name -ne 'sha256-manifest.json' } |
  ForEach-Object {
    [pscustomobject]@{
      RelativePath = $_.FullName.Substring($backupDir.Length).TrimStart('\')
      Bytes = $_.Length
      Sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256 -ErrorAction Stop).Hash
    }
  })
$backupHashes | ConvertTo-Json -Depth 4 |
  Set-Content -LiteralPath (Join-Path $backupDir 'sha256-manifest.json') -Encoding utf8
```

### 6.4 Vérifier par une vraie restauration isolée

**Un dump lisible et des hashes ne suffisent pas.** La recette précédente a
restauré des données fictives JSON ; elle n'a pas validé la restauration complète
du projet de production ni Storage.

1. Préparer une cible Supabase/PostgreSQL 17 compatible, avec les extensions et
   rôles administrés attendus, **sans accès réseau sortant ni application
   connectée**. La base restaurée peut contenir cron, webhooks, Vault et jetons
   de production ; ils ne doivent jamais pouvoir se déclencher.
2. Définir et répéter la recette exacte de restauration sur cette cible. Le
   fichier de rôles contient des rôles gérés par Supabase : ne pas le jouer
   aveuglément dans un autre projet. Revoir les collisions avec les rôles et
   schémas de plateforme ; garder le dump original intact. La recette validée
   doit rétablir les propriétaires et ACL, pas masquer les erreurs par
   `--no-acl`/`--no-owner` sans reconstruction contrôlée de ces droits.
3. Après préparation de cette cible vide et validation des rôles, la restauration
   de l'archive s'effectue contre **le seul service isolé**, par exemple :

   ```powershell
   pg_restore --dbname='service=lbmedia_restore_isolated' --no-password `
     --exit-on-error --single-transaction (Join-Path $backupDir 'database.dump')
   if ($LASTEXITCODE -ne 0) { throw 'Restauration non validée' }
   ```

   Cette commande suppose une cible effectivement compatible et préparée, pas
   un projet Supabase quelconque déjà initialisé. En cas d'erreur, arrêter et
   mettre au point la recette hors production ; ne pas ignorer les erreurs pour
   obtenir un résultat vert. Consigner commandes et adaptations réellement
   éprouvées dans le journal privé avant GO. Aucun `--clean` contre production.
4. Comparer source figée et cible restaurée : comptes, empreintes des lignes
   news/publications, données Pénélope et autres modules, fonctions, triggers,
   politiques, droits effectifs/hérités, contraintes, séquences et références.
   Vérifier spécialement les publications historiques sans news/group_id.
   Les références de comparaison doivent provenir du point B0 : si d'autres
   modules continuent d'écrire, utiliser des contrôles capturés dans le même
   snapshot PostgreSQL exporté que le dump, ou convenir d'une fenêtre de gel
   plus large. Ne pas comparer une base vivante plus récente au dump et déclarer
   des différences légitimes comme une restauration réussie ou une corruption.
5. Restaurer les objets dans un bucket **isolé vide**, endpoint et profil
   `lbmedia-storage-restore-isolated` explicitement distincts. Recréer la
   configuration/métadonnées nécessaires, copier dans le sens local → isolé,
   sans `--delete`, puis comparer toutes les clés et empreintes des octets
   re-téléchargés, MIME et cache. Une URL de ligne pointant encore vers la
   production ne prouve pas la restauration de l'image : lire la cible isolée.
6. N'attacher aucune application à cette copie avant neutralisation des
   intégrations et identifiants de production **dans la copie seulement**.
   Pour les tests applicatifs Vercel, utiliser des fixtures fictives et des mocks,
   plutôt que déclencher des services depuis les données restaurées.

La documentation Supabase distingue restauration logique, configurations de
plateforme et objets Storage. Le clonage d'un projet peut copier des mécanismes
actifs : ne pas créer un clone en ligne avant d'avoir traité ce risque.
[Restauration](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore),
[clonage](https://supabase.com/docs/guides/platform/clone-project).
Ne pas substituer un `supabase db dump` par défaut au dump complet : son périmètre
et les options diffèrent selon la version CLI.

**GO 3 :** sauvegarde B0 figée, copie indépendante vérifiée, base et visuels
effectivement restaurés, recette et durée de restauration mesurées. Si le test
utilisait une sauvegarde plus ancienne, refaire la capture finale et en vérifier
les empreintes/inventaires ; restaurer aussi cette capture finale avant migration.
Sans restauration probante : aucune migration de production.

## 7. Appliquer les migrations, une à une, sous gel

**Utilisateur** autorise explicitement l'application des quatre fichiers par
leur nom/empreinte. **Codex après autorisation** peut les exécuter avec le client
préparé, ou l'utilisateur peut les appliquer dans SQL Editor comme postgres.
Choisir un seul canal ; ne pas doubler une exécution CLI par SQL Editor.

Juste avant : confirmer le projet, rôle `postgres`, PG17, B0 disponible,
nouveau code toujours `paused`, aucun worker, barrières actives et absence de
changement de structure depuis le relevé approuvé. Si le préflight diffère,
arrêter et analyser fonctions indirectes, droits hérités et nouveaux types.

Chaque fichier contient son propre BEGIN/COMMIT et ses délais. Exécuter
séparément avec `psql -X --no-password -v ON_ERROR_STOP=1`, **sans ajouter
`--single-transaction`** à ces migrations. Exemple pour la première seulement :

```powershell
psql --dbname='service=lbmedia_prod_apply' -X --no-password -v ON_ERROR_STOP=1 `
  --file='supabase/migrations/202612010000_linkedin_prerequisites.sql'
if ($LASTEXITCODE -ne 0) { throw 'ARRÊT : migration non validée' }
```

| Ordre | Fichier dans `supabase/migrations/` | Contrôle obligatoire avant de poursuivre |
| --- | --- | --- |
| 1 | `202612010000_linkedin_prerequisites.sql` | postgres/PG17, service_role BYPASSRLS ; aucun TRUNCATE effectif, même hérité, sur news/publications pour anon/authenticated/service_role |
| 2 | `202612010001_linkedin_foundation.sql` | revision bigint à 0 pour l'existant, trois tables, contraintes/index et ACL/RLS fermées ; comptes et données historiques inchangés |
| 3 | `202612010002_linkedin_transactions.sql` | sept RPC + gardes installées ; propriétaire postgres, SECURITY DEFINER et search_path fixe ; flag SQL false ; contexte privé inaccessible aux rôles API |
| 4 | `202612010003_linkedin_legacy.sql` | archives et verrous initialisés sans réécriture des lignes actives ; aucune incohérence de groupe ignorée ; notification de rechargement PostgREST émise |

Les fichiers 1 à 3 ne sont pas conçus pour être rejoués aveuglément : une
collision de noms exige diagnostic. Le quatrième est réexécutable sous pause,
sans multiplier les archives ; ne pas l'utiliser pour corriger automatiquement
des données incohérentes. Si le fichier échoue, sa transaction est annulée mais
les fichiers précédents restent appliqués. Sous SQL Editor, vérifier la sortie
de transaction et faire ROLLBACK si la session est encore en état d'erreur.

Archiver dans le journal privé l'heure UTC, empreinte du fichier, résultat et
position atteinte. Pas de `supabase db push`, de réparation automatique de
l'historique de migrations ni d'application d'un dossier SQL non revu.

**GO 4, après chaque fichier :** résultat sans erreur et contrôle correspondant
réussi. À toute anomalie : garder nouveau code paused et les barrières, ne pas
appliquer le fichier suivant. Après 0002, aucun retour au vieux code d'envoi.

## 8. Contrôles après migration, avant toute activation

**Codex après autorisation de lecture** ou **utilisateur** exécute :

```powershell
psql --dbname='service=lbmedia_prod_read' -X --quiet --no-password -v ON_ERROR_STOP=1 --csv `
  --file='supabase/inspection/linkedin_after.sql' `
  --output=(Join-Path $backupDir 'after.csv')
if ($LASTEXITCODE -ne 0) { throw 'Contrôle après migration échoué' }
```

Valider la présence de toutes ses sections et examiner les valeurs ; un code
de sortie 0 ne signifie pas automatiquement que les invariants sont satisfaits :

- Trois nouvelles tables : RLS active/forcée, aucun SELECT navigateur ;
  service_role SELECT seulement, pas INSERT/UPDATE/DELETE/TRUNCATE direct.
- Exactement les sept signatures RPC attendues, owner postgres, definer et
  search_path fixé ; EXECUTE refusé à anon/authenticated, accordé à service_role.
  Examiner aussi PUBLIC et les appartenances effectives du relevé : aucun chemin
  hérité ne doit rouvrir l'accès. Helpers privés inexécutables par ces rôles,
  service_role sans USAGE du schéma privé.
- Zéro TRUNCATE effectif pour les trois rôles sur news/publications. Ce retrait
  ciblé est indispensable ; ne pas élargir ici aux privilèges des autres modules.
- Flag `enabled=false`, aucun contexte d'écriture résiduel, aucun doublon actif,
  aucun actif sans publication, aucun published sans archive correspondante.
  Pour cette installation initiale, aucune tentative reserved/sending/uncertain.
- Comptes news/publications identiques à B0 ; empreintes des colonnes originales
  identiques (exclure seulement la nouvelle linkedin_revision du calcul).
  Contrôler images, ALT, groupe, références, programmation et Pénélope.
- Archives historiques explicitement reconstruites depuis la ligne actuelle,
  dates/identifiants inconnus non inventés, visuels communs verrouillés. Ne pas
  nettoyer les objets Storage référencés ni les écraser après la bascule.

La FK RESTRICT ajoutée relie **événement → tentative**, pas les publications
actives ni news. La cascade existante news → publications reste en place ; les
gardes bloquent intentionnellement les suppressions avec tentative active ou
incertaine. Ne pas supprimer une vraie actualité pour tester cette compatibilité :
la recette locale fictive couvre ces cas, à compléter sur une Preview fictive.

Conserver le relevé de contraintes et la présence des gardes. Les archives sans
ligne active sont légitimes après suppression ; ne pas les « réparer » par purge.

**GO 5 :** tous les droits/invariants corrects, historique complet, données
originales et octets inchangés. Sinon : rester paused, pas d'activation.

## 9. Passer en transactional, SQL toujours fermé

**Utilisateur** change la variable Vercel et autorise le redéploiement du
**même SHA** avec `LINKEDIN_WORKFLOW_MODE=transactional` en Production.
**Codex après autorisation** peut contrôler SHA, environnement et réponses.

1. Garder `enabled=false` et les barrières externes, dont le scheduler bloqué.
2. Redéployer pour que la variable soit effectivement prise en compte.
3. Vérifier le SHA, l'alias et `linkedin-history` authentifié :
   `mode: transactional`, révision et archives accessibles, aucune erreur de
   schéma/cache. Le champ `blocked` de cette réponse décrit les tentatives,
   **pas le flag SQL** ; sa valeur false n'est pas une preuve d'activation SQL.
4. Si nécessaire, confirmer le rechargement PostgREST par l'opérateur. Contrôler
   les signatures/grants et le cache RPC ; un test technique de refus peut être
   préparé contre un UUID fictif vérifié inexistant, flag false, sans créer de
   publication. Il ne passe pas par le publisher et ne contacte pas LinkedIn.
   Ne jamais utiliser un ID réel pour un test de réservation improvisé.
5. Vérifier les accès autorisés/refusés via les lectures et les tests fictifs.
   Ne pas tester le refus du scheduler en l'appelant : une erreur de règle aurait
   des effets sur tous les supports. Valider ses règles via les outils de
   configuration du fournisseur/Firewall et leurs preuves, sans déclenchement.

Le nouveau code n'a aucun repli sur legacy si une RPC manque. Garder la pause et
corriger la configuration plutôt que rouvrir l'envoi historique.

**GO 6 :** nouveau code transactional sain, flag SQL false, anciennes URL
neutralisées, scheduler arrêté et restriction de recette prête. Toujours aucun
envoi réel. Prendre un point de sauvegarde B1 avec archives/visuels et vérifier
ses empreintes ; conserver aussi B0, sans l'écraser.

## 10. Première recette fonctionnelle réelle, strictement ciblée

**Utilisateur** confirme la suppression LinkedIn, choisit/corrige le contenu,
autorise le reset puis, séparément, **une seule publication externe**.
**Codex après autorisation** peut accompagner l'interface et les contrôles de
lecture ; aucune publication n'est implicite dans l'autorisation de migrer.

### 10.1 Choisir le cas et éviter les effets de bord de navigation

Choisir une publication Office `channel=linkedin`, `status=published`, dont
l'utilisateur a supprimé manuellement l'ancienne diffusion sur LinkedIn.
Avant ouverture, relever confidentiellement la ligne complète, son news_id,
group_id, références de diffusion, programmation, contenu/brief/hashtags/liens,
visuel effectif/ALT et empreintes des autres membres du groupe et de la mémoire
éditoriale. Aucun actif ou incertain associé. Vérifier l'image restaurable.

**Point existant du code :** `/publications/[id]` redirige une publication liée
vers `/news/[news_id]`. Cette page crée par UPSERT les déclinaisons manquantes
lors de sa lecture. Pour ne pas créer d'autres supports pendant cette recette,
choisir une publication indépendante (`news_id` absent), ou vérifier auparavant
que les cinq déclinaisons de l'actualité existent déjà. Sinon arrêter et choisir
un autre cas ; ne pas créer de lignes annexes sans accord distinct.

Vérifier en lecture la validité de la connexion LinkedIn et de sa date
d'expiration, sans sélectionner/afficher les tokens. L'utilisateur confirme la
bonne Page et les droits de publication. Toute reconnexion OAuth serait une
opération distincte, après neutralisation des anciennes versions.

### 10.2 Ouvrir seulement la recette, remettre en brouillon et corriger

1. Obtenir l'accord pour activer le parcours du cas sélectionné, sans autoriser
   encore de publication. Le scheduler reste arrêté et bloqué, tous ses retries
   suspendus. Appliquer la règle limitée à l'opérateur, l'ID et le domaine
   canonique préparée à l'étape 4 ; anciennes URL toujours bloquées.
2. Avec autorisation SQL explicite, exécuter
   `supabase/operations/activate_linkedin.sql` comme postgres, via le même canal
   contrôlé que les migrations. Il refuse actifs/incertains et archives manquantes.
   **Le flag est global, pas limité à un ID.** La limitation du premier test
   provient des barrières et du contrôle des accès, à maintenir sans exception.
   Ouvrir les seules routes d'édition/reset nécessaires pour le cas approuvé et
   sa page, en maintenant les autres restrictions de maintenance. L'ouverture de
   la route de publication externe peut rester fermée jusqu'à l'autorisation
   distincte de l'étape 10.3.
3. Ouvrir l'éditeur et l'historique. Vérifier l'archive de la diffusion précédente,
   sa qualification historique et le verrou visuel.
4. Cliquer « Remettre en brouillon », lire et confirmer que la précédente
   publication a été supprimée manuellement. Sans confirmation : aucune mutation.
   Avec confirmation autorisée : un seul reset, état draft, programmation et
   références de diffusion active effacées ; données éditoriales conservées.
5. Contrôler l'événement `deletion_declared=true`, `deletion_api_verified=false`,
   auteur/date et lien à l'archive. Ne pas présenter cette déclaration comme une
   vérification API. Aucun autre support ni mémoire Pénélope modifiés ; visuel
   commun toujours verrouillé, y compris après remise en brouillon.
6. Corriger le contenu demandé et sauvegarder, puis valider en `ready`, sans
   date de programmation. Recharger et contrôler contenu, brief, ALT, hashtags,
   liens, visuel et historique. Ne pas régénérer le visuel historique.

**GO 7 :** brouillon/correction/validation conformes, pairs et Pénélope inchangés.
Si un contrôle échoue, fermer le flag et les entrées ; aucun envoi pour tester.

### 10.3 Autoriser puis publier exactement le contenu approuvé

Présenter à l'utilisateur le contenu final, l'image, l'ALT, les hashtags/liens et
la Page destinataire dans l'interface privée. Attendre son **autorisation
explicite de republier cette publication une fois maintenant**.

Un clic « Publier sur LinkedIn », une seule fois. Ne pas recharger en renvoyant
une requête, répéter le clic, lancer le scheduler ou envoyer un curl de secours.
Contrôler la tentative, son instantané/révision, sa finalisation et le résultat
directement sur LinkedIn : une diffusion unique du contenu approuvé, ID/URL
actifs cohérents, état succeeded/published et archive antérieure toujours présente.
Les programmations et contenus des autres supports doivent rester identiques.

Si timeout, erreur réseau, 5xx, succès externe sans persistance ou résultat
inconnu : **aucune relance**. Fermer les nouveaux départs par pause SQL et
barrière, attendre la fin attestée du worker, puis contrôler LinkedIn manuellement.
Utiliser la résolution manuelle tracée seulement après ce contrôle et autorisation
de la décision. Déclarer présence ou absence ne vérifie rien par API. Si l'absence
est confirmée et une nouvelle tentative souhaitée, demander une nouvelle
autorisation de publication ; jamais de retry automatique.

Après succès, refermer temporairement les nouveaux départs avec
`operations/pause_linkedin.sql` sur autorisation et maintenir le scheduler
suspendu pendant la revue. Garder le code transactional pour les lectures et
éventuelles résolutions. Une pause SQL conserve archives et visuels.

**GO 8 :** test réel unique conforme, résultat utilisateur validé, aucun actif ou
incertain et aucune modification collatérale. Ce résultat ne constitue pas encore
une autorisation de reprise globale ou de changement de version.

## 11. Recette complémentaire et reprise maîtrisée

Sur Vercel **Preview isolée, données fictives et services simulés uniquement** :
vérifier rendu responsive/identité LBMedia, historique, erreurs confirmées et
incertaines, résolution, révision obsolète, double clic, reprogrammation, retour
en brouillon, visuel groupé verrouillé et absence de modification des autres
supports. Rejouer les cas de concurrence sur PostgreSQL isolé multi-connexion,
jamais avec des appels LinkedIn réels. Une Preview reliée aux vrais fournisseurs
n'est pas un environnement simulé. Consigner cette configuration avant tests.

Sur la production, compléter par des lectures ciblées : absence d'erreurs ACL/
PostgREST, état des nouvelles tables, historiques anciens et publications
indépendantes, pas de fuite de motif technique, pas de changement des données
Pénélope ou autres supports. Ne pas naviguer vers des pages connues pour écrire
si cela doit créer de nouvelles données. Toute autre écriture nécessite un cas
explicitement autorisé.

Avant de réactiver le scheduler partagé, **utilisateur et Codex en lecture**
inventorient toutes les échéances dépassées et files de retries, sur **tous** ses
supports. Une reprise peut envoyer immédiatement ces éléments : ne pas la traiter
comme un test de santé. Préserver les dates ; ne pas purger/replanifier en masse.
Faire autoriser le traitement de ce backlog, puis :

1. Confirmer code transactional, archives complètes et zéro tentative bloquante.
2. Autoriser et activer le flag SQL si encore fermé.
3. Ajuster les barrières pour n'ouvrir que le nouveau déploiement de production ;
   les anciennes URL restent neutralisées, les Preview ne visent pas production.
4. Réactiver une seule source scheduler identifiée, sans retries historiques
   non examinés ; conserver une preuve de sa nouvelle destination.
5. Observer ses premiers passages autorisés et les tentatives/révisions. Une
   sélection obsolète doit être refusée, jamais provoquer de repli legacy.
6. En cas d'anomalie : refermer entrées et flag, puis réconcilier ; pas de retry
   automatique d'un résultat incertain.

La réouverture des publications manuelles générales est également une décision
explicite après cette recette. La version **reste 2.7.0.0** tant que l'ensemble de
l'évolution n'a pas été validé fonctionnellement et son incrément autorisé.

## 12. Retour arrière selon le point atteint

La première action est toujours d'arrêter les **nouveaux départs**, sans détruire
les preuves. Une pause n'annule pas un POST LinkedIn déjà accepté.

| Point atteint | Mesure sûre | À ne pas faire |
| --- | --- | --- |
| Avant commit/push | rester sur le déploiement actuel ; lever le gel seulement après accord et contrôle des files | publier ou migrer pour vérifier une hypothèse |
| Nouveau code paused, avant 0002 | conserver la pause ; corriger ou redéployer un code compatible après accord ; 0000/0001 peuvent rester en place | rétablir TRUNCATE ou retirer la colonne pour « nettoyer » |
| 0002 appliquée, même si 0003 échoue | garder nouveau code compatible en pause et flag false ; analyser/réparer en avant sous autorisation | Instant Rollback vers 97bf174 ou un code legacy ; supprimer gardes/tables |
| Transactional, flag false | garder flag false ; redeployer le même code en paused si nécessaire ; conserver schéma et archives | ouvrir legacy pour contourner une erreur RPC |
| Reset/correction, pas encore de nouvelle diffusion | fermer flag/entrées ; conserver brouillon et archives, décider d'une correction ciblée autorisée | effacer l'événement de déclaration ou recréer un faux statut published |
| Reserved/sending/uncertain | fermer nouveaux départs ; conserver finish/resolve compatibles, prouver fin du worker, contrôle LinkedIn puis résolution tracée | libérer sur délai, supprimer tentative ou relancer automatiquement |
| Diffusion réelle effectuée | conserver les deux historiques, contrôler/réconcilier le post ; corriger en avant après décision | restaurer B0 pour faire disparaître l'envoi, supposer qu'une restauration supprime LinkedIn |
| Reprise globale en cours | suspendre source/retries et barrières, pause SQL, inventorier tous les résultats externes en vol | restaurer la base pendant que des workers peuvent encore finaliser |

Un Instant Rollback réutilise un ancien build et son environnement ; ce n'est pas
un retour arrière sûr du couple code/schéma.
[Documentation Vercel](https://vercel.com/docs/instant-rollback).

**Pause d'urgence après 0002 :** appliquer, sous autorisation opérationnelle,
`operations/pause_linkedin.sql`, fermer scheduler et nouvelles entrées. Garder
transactional pour permettre finalisation/résolution contrôlée ; passer tout le
code en paused peut empêcher la résolution dans l'interface. Une bascule de
variable Vercel requiert un déploiement, donc n'est pas un coupe-circuit immédiat.
Ne pas interrompre un worker pour prétendre prouver l'absence de post.

### Restauration exceptionnelle de données

Aucun `down.sql` destructif automatique n'est prévu. Le retrait des objets de
sécurité et archives ferait perdre des preuves et réouvrirait les doublons.
Le retour applicatif sûr conserve le schéma additif et répare en avant.

Une vraie corruption exige une autorisation distincte de restauration, arrêt de
tous les writers/jobs concernés et snapshot de l'état incident B2 (tentatives,
archives, autres modules, Storage et logs). Restaurer d'abord B0/B1 sur la cible
isolée selon la recette éprouvée, comparer avec B2 et préparer une réparation
ciblée. Une restauration complète à B0 ferait perdre aussi les écritures
légitimes des autres modules postérieures à B0 : elle ne peut être automatique.

Si une restauration complète s'impose malgré cela, l'utilisateur décide du point
et du périmètre, sauvegarde les différences et applique la procédure plateforme
répétée, avec Storage/roles/configuration et protection réseau. Avant toute
réouverture, réconcilier les actions externes réellement effectuées (LinkedIn,
mais aussi les autres services), rétablir un code compatible et garder la pause.
Une publication distante ne disparaît jamais par restauration SQL ; sa suppression
éventuelle sur LinkedIn relève d'une décision manuelle séparée.

## 13. Feuille de validation à signer

- GO 0 : manifeste/build/tests/SHA et fiche environnement complets.
- GO 1 : tous les producteurs arrêtés, anciennes entrées neutralisées, workers
  terminés et résultats distants réconciliés ; suspension partagée acceptée.
- GO 2 : nouveau SHA Production confirmé en paused sur schéma ancien.
- GO 3 : B0 base + Storage + configuration, restauration complète isolée réussie.
- GO 4 : chaque migration autorisée par nom/hash, appliquée et contrôlée.
- GO 5 : droits/héritages, invariants, archives et données originales conformes.
- GO 6 : transactional déployé, SQL false, lectures PostgREST conformes, B1.
- GO 7 : reset/correction/validation du cas approuvé, sans effet collatéral.
- GO 8 : autorisation externe distincte, republication unique constatée et tracée.
- GO final : recette Vercel complémentaire, backlog examiné et reprise autorisée ;
  incrément de version soumis à une décision ultérieure.

À chaque NO-GO, consigner le point exact et appliquer la ligne correspondante
du retour arrière. Aucun jalon ne vaut autorisation implicite du suivant.
