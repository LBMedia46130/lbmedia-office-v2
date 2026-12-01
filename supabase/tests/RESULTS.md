# Résultats de validation locale — future 2.7.1.0

## Dernière campagne

- SQL/migrations : 29 groupes réussis sur PostgreSQL natif 17.12.
- Concurrence réelle : 8 contrôles réussis avec deux connexions indépendantes.
- Services applicatifs/API : 23 groupes réussis, tous les services externes simulés.
- Interface React/DOM fictif : 7 groupes réussis, y compris reprogrammation.

La campagne SQL inclut les inspections avant/après, les quatre migrations, le
rollback DDL après erreur injectée et une restauration logique des données fictives, les ACL/RPC, la conservation de l'éditorial
et des archives, les suppressions directes et par cascade, les rejeux, révisions,
résultats incertains, résolutions et scripts de pause/activation.

La concurrence native vérifie deux réservations concurrentes (une gagnante),
deux autorisations de POST concurrentes (une gagnante), un éditeur concurrent,
une suppression bloquée, une ancienne sélection du scheduler et la contention.
Les chiffres détaillés reproductibles figurent dans NATIVE_RESULTS.json.

Le moteur natif est exécuté exclusivement sur 127.0.0.1:55479. Le harnais crée
puis supprime une base fictive lbmedia_linkedin_test_* ; aucun DATABASE_URL ni
fichier .env n'est chargé par les tests. Les outils et binaires sont installés
dans des répertoires temporaires ; aucune dépendance du projet n'est ajoutée.

## Contrôles de livraison

TypeScript et build Next.js : réussis. ESLint ciblé : aucune erreur ; avertissement
préexistant next/no-img-element dans PublicationEditor, sans changement du rendu
vers next/image. git diff --check et vérification des nouveaux fichiers sans erreur.

## Limites

Production relevée : PostgreSQL 17.6. Serveur natif de test disponible : 17.12.
Les fixtures reproduisent le schéma et les permissions pertinents, pas les données
réelles ni l'infrastructure Supabase/PostgREST. Aucune publication LinkedIn réelle.
Les tests React ne sont pas une recette visuelle complète dans un navigateur.
La sauvegarde/restauration de production et de Storage, les ACL après application
et la recette Vercel restent à autoriser et vérifier.

## Campagne SQL précédente

Avant l'implémentation applicative, 26 groupes avaient également réussi en mémoire
avec PGlite 0.3.14 (PostgreSQL 17.5) et PGlite 0.5.8 (PostgreSQL 18.3).
Le contrôle natif multi-session ci-dessus complète cette première vérification.

Version maintenue à 2.7.0.0 ; Zoho /send intact ; aucune opération de production,
aucun commit, push ni déploiement.
