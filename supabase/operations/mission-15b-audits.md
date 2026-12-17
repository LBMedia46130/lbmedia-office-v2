# Mission 15B — Audits dans les fiches entreprises

Base de développement `e15a6c4` (Office 2.8.0.3). Livraison locale uniquement. L’application et la migration doivent être validées sur un environnement de recette isolé avant toute intervention en production.

## Fonctionnement

- La fiche sélectionne le dernier audit par défaut. Le paramètre `auditId` est contrôlé sur la liste de l’entreprise puis sur l’audit et sa prospection. Les liens depuis la prospection utilisent aussi `view=prospection#audits`. Le parcours Dot conserve ses propres liens commerciaux.
- Le formulaire partagé propose le site principal, les URL de l’historique et la saisie libre. Il ne modifie pas `companies.website`. Les documents, les relances, les visuels et les messages utilisent le site de l’audit. Les prompts gardent leurs instructions. Le rapport interne conserve son rendu et son impression dans un cadre dédié.
- La bibliothèque garde l’analyse indépendante et l’enregistrement manuel. Les deux écrans emploient le même traitement serveur `auditRecord` et le même moteur `app/api/audit/route.ts`. Un rattachement manuel n’est accepté que si l’audit est encore libre.
- La consultation du compte rendu utilise le générateur existant, vérifie le couple entreprise/audit et ne crée aucune prospection. Elle ne fournit pas de preuve de prévisualisation commerciale. Le téléchargement est privé et sans cache. La validation des pièces avant envoi reste dans le parcours commercial. Une proposition non envoyée dont l’empreinte dépendait d’un autre site peut nécessiter une régénération. Les anciennes pièces envoyées restent accessibles par le parcours d’archives.
- Les contrôles d’accès du proxy restent en place. Les nouveaux points d’entrée et la préparation de la prospection revérifient l’utilisateur Office côté serveur. Les clés privilégiées restent côté serveur.

## Suivi et limites

La fiche appelle `POST /api/companies/[id]/audit-runs` une seule fois par action volontaire. Le navigateur fournit un UUID et une URL. Le serveur vérifie l’entreprise, réserve une exécution et invoque le handler d’analyse existant directement. Aucun résultat de score fourni par le navigateur ne peut finaliser cette exécution. Le suivi persistant concerne les lancements depuis la fiche. Les clients indépendants existants conservent leurs contrats.

La RPC `public.website_audit_run` est en mode SECURITY INVOKER, avec chemin de recherche vide, réservée au rôle serveur. La table `website_audit_runs` est sous RLS, sans accès direct des rôles anon et authenticated. Une transaction courte prend un verrou consultatif par entreprise. L’index partiel limite à une analyse active par entreprise, y compris si deux onglets choisissent des sites différents. Les lectures ne renouvellent pas le délai. La RPC écrit le résultat et l’identifiant final dans la même transaction. Une seconde finalisation rend le résultat déjà enregistré. Les identifiants de résultats supprimés volontairement deviennent nuls.

Le suivi lit la dernière exécution à l’ouverture, au retour au premier plan et toutes les deux secondes pendant une analyse. La fiche conserve la référence en cours dans le stockage de session. Les dates sont enregistrées en timestamptz et affichées en Europe/Paris. Le traitement synchrone conserve `maxDuration = 60`. L'attente du navigateur pour le lancement est bornée à 75 secondes. Une consultation ou une réservation constate l’interruption après 90 secondes d’inactivité serveur. Une finalisation tardive d’une exécution interrompue est refusée. Aucun ordonnanceur, aucune relance automatique et aucune reprise garantie du calcul interrompu. Si la connexion est perdue, contrôler l’état et l’historique avant de décider d’un nouvel audit. En l’absence de consultation, une exécution périmée peut rester marquée active jusqu’au prochain accès.

Vérifier la [durée des fonctions Vercel](https://vercel.com/docs/functions/configuring-functions/duration) sur l’environnement cible. Les 60 secondes déclarées sont compatibles avec les limites publiées de Fluid Compute. La configuration effective du projet et le temps réel du site et de l’IA restent à vérifier. Si le plafond serveur change, réexaminer le délai SQL avant livraison. Aucun changement de scheduler ou de variable n’est prévu.

## Validation locale

| Contrôle | Résultat |
|---|---|
| Tests existants détectés dans les 12 fichiers utilisant node:test | 85 réussis, aucun ignoré, réponses Dot simulées |
| Tests de la mission dans audit-runs.mjs | 11 réussis, aucun ignoré |
| PostgreSQL isolé | PGlite 17.5 et cluster natif éphémère avec deux connexions, réservation et finalisation concurrentes, RLS, interruption, rejeu, historique et cohérence |
| Suites LinkedIn supplémentaires | 23 groupes applicatifs simulés et 31 groupes PostgreSQL isolés |
| TypeScript et ESLint ciblé | Réussite, aucun avertissement ESLint |
| npm run build | Réussite, Next.js 16.3.0 |
| Chrome | 1440 × 1000 et émulation tactile 390 × 844, 22 captures locales |

Le moteur est vérifié par son identifiant de blob Git `e630c93b75f04676dec49653b3242139296109ca` après normalisation des fins de ligne. Pour la page de référence fictive, la grille 1.1 produit 31/100 au global avec 15 en positionnement, 65 en conversion, 47 en SEO, 5 en SEO local et 13 en GEO. La synthèse simulée et les pages analysées sont également contrôlées.

Le navigateur utilise une session fictive et un adaptateur local. Le POST payant est intercepté. Les écrans, les actions de préparation, le téléchargement et le générateur du PDF client s’exécutent sur le build local. Vérifications effectuées sur les deux formats pour le lancement avec site renseigné, saisie disponible sans site, choix d’un site antérieur, double clic, second onglet, rechargement, sélection du résultat, consultation de l’ancien audit, brouillon et annulation d’un changement, rejet d’un audit étranger, PDF, historique, filtre, ouverture et rattachement indépendant. La persistance transactionnelle, les erreurs, les simulations de transport et les données de génération sont testées séparément. Pas de test sur téléphone physique, d’impression matérielle, d’analyse distante, d’appel IA payant ou de message réel.

### Reproduire les essais

1. Utiliser un checkout sans fichier .env ni identifiants réels. Installer les dépendances verrouillées. Définir `LBMEDIA_TEST_TOOLS` vers un dossier d’outils isolé contenant `@electric-sql/pglite`, `pg` et `playwright-core`. Définir `DOT_PGLITE` vers le paquet PGlite et `LBMEDIA_SQL_TEST_MODULE_DIR` vers le dossier d’outils. Les tests existants Dot utilisent `DOT_FIXTURE` et `DOT_TER` avec trois dossiers et six réponses fictives. Les deux jeux employés localement sont disponibles dans build/dot.json et build/ter.json, hors Git.
2. Exécuter `node --test supabase/tests/audit-runs.mjs` en mémoire. Pour la variante native, démarrer un cluster PostgreSQL **jetable vide** sur 127.0.0.1:56527, nommé mission15b, avec un mot de passe éphémère. Définir `AUDIT_TEST_PG=1` et `AUDIT_TEST_PASSWORD` pour ce seul processus. Arrêter le cluster après les essais. Aucun test de cette mission n’accepte une URL de base distante.
3. Pour le build de recette et Chrome, utiliser exclusivement `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:56510`, des valeurs fictives pour `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `OFFICE_ALLOWED_USER_ID` et `OPENAI_API_KEY`. Exécuter `npm run build`, `npx tsc --noEmit`, ESLint sur les fichiers concernés puis `node supabase/tests/audit-ui.mjs`. Le script réserve les ports locaux 56510 et 56511. Chrome doit être installé. Les captures sont dans build/recette-15b.

## Livraison après autorisations distinctes

1. Contrôler la référence de destination, les éventuels changements intervenus depuis e15a6c4 et la disponibilité d’une restauration. Préparer d’abord une base de recette isolée reproduisant le schéma 2.8.0.3. Ne pas utiliser les réglages simulés pour une livraison réelle.
2. Vérifier les UUID, les champs de résultats et les anciennes contraintes. Contrôler que la requête ci-dessous renvoie zéro. En cas d’écart, suspendre l’application du SQL et analyser les dossiers sans les réaffecter automatiquement.

```sql
select count(*) as incoherences
from public.audit_prospections p
left join public.website_audits a on a.id = p.website_audit_id
where p.website_audit_id is not null
  and (a.id is null or a.company_id is distinct from p.company_id);
```

3. Après accord pour la base ciblée, appliquer dans une fenêtre adaptée uniquement `20261217183327_website_audit_runs.sql`. La transaction ajoute la table, la RPC, les droits et index, ainsi qu’une clé étrangère composite différée entre prospection et audit. Elle conserve les relations existantes et l’origine Dot. Prévoir le verrouillage bref des tables pendant la création d’index et la validation de la contrainte. Aucun bucket ni ancien fichier n’est modifié.
4. Vérifier RLS, refus des rôles publics, droits de la RPC et prise en compte du schéma par PostgREST. Vérifier les comptes et les liens historiques. Confirmer les variables Office et Supabase existantes et le maintien du bucket privé audit-client-reports. Aucune variable supplémentaire en production.
5. Après accord de livraison, intégrer le commit ciblé et déployer d’abord en recette Vercel. Rejouer les scénarios avec services simulés, vérifier les durées, l’interruption et l’absence de doublon. Le passage en production, la migration de production et tout test réel nécessitent l’accord de Laurent.

## Retour arrière

Suspendre les nouveaux lancements. Attendre la fin des traitements ou vérifier leur interruption par lecture. Conserver les identifiants des exécutions et réconcilier les résultats incertains. Restaurer la version applicative antérieure validée sur Vercel. Le schéma est additif et peut rester en place avec la 2.8.0.3. Contrôler la bibliothèque, les historiques et les archives sans relancer les traitements. Ne supprimer ni table, ni audit, ni document. Toute évolution inverse du schéma ferait l’objet d’une opération séparée, après sauvegarde et autorisation.

## Fichiers du commit

- `app/api/audit-prospections/[id]/follow-up/generate/route.ts`
- `app/api/audit-prospections/[id]/generate-pdf/route.ts`
- `app/api/audit-prospections/[id]/generate-proposal/route.ts`
- `app/api/audit-prospections/[id]/generate/route.ts`
- `app/api/audit/[auditId]/route.ts`
- `app/api/audit/save/route.ts`
- `app/api/companies/[id]/audit-runs/route.ts`
- `app/api/companies/[id]/audits/[auditId]/pdf/route.ts`
- `app/api/companies/prospection/history/route.ts`
- `app/audit/[auditId]/page.tsx`
- `app/audit/history/page.tsx`
- `app/audit/page.tsx`
- `app/companies/[id]/auditProspectionActions.ts`
- `app/companies/[id]/audits/[auditId]/page.tsx`
- `app/companies/[id]/page.tsx`
- `app/companies/prospection/history/page.tsx`
- `app/companies/prospection/page.tsx`
- `components/companies/AttachAudit.tsx`
- `components/companies/AuditLauncher.tsx`
- `components/companies/AuditProspectionEditor.tsx`
- `components/companies/AuditProspectionFollowUp.tsx`
- `components/companies/AuditProspectionGenerator.tsx`
- `components/companies/AuditTable.tsx`
- `components/companies/CompanyAuditPanel.tsx`
- `lib/audit-prospection-pdfs.ts`
- `lib/audit-prospections.ts`
- `lib/audit-record.ts`
- `lib/audit-run.ts`
- `lib/website-audits.ts`
- `supabase/migrations/20261217183327_website_audit_runs.sql`
- `supabase/operations/mission-15b-audits.md`
- `supabase/tests/audit-runs.mjs`
- `supabase/tests/audit-ui.mjs`
