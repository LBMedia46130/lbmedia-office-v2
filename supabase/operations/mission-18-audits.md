# Mission 18 — Audits et rapports commerciaux

## V2.8.0.8

Le commit applicatif `22da346` succède à `a40dfd5`. La grille de notation reste en version 1.1. Aucun changement de schéma, de dépendances ou de nombre d’appels au modèle.

Le moteur examine les liens, leurs libellés et les contenus accessibles, y compris les mentions intégrées. Il distingue contenu identifiable, contenu apparemment incomplet, absence de détection dans le périmètre et vérification insuffisante. Une exploration incomplète ne suffit pas à établir un défaut. Le contrôle automatisé ne certifie aucune conformité.

Le constat et l’action sont enregistrés dans les rubriques existantes. Pour les nouveaux audits, la phrase de périmètre définie par `scope` dans `lib/audit-report-copy.ts` identifie le nouveau rendu dans les limites enregistrées. Conserver ce préfixe pour maintenir la compatibilité des rapports et de leurs empreintes. Les rapports antérieurs gardent leur traitement initial. Les reformulations ciblent les constructions reconnues et préservent les extraits cités. Le rapport et la proposition reprennent les priorités de l’audit.

## Recette du 26 décembre 2026

- 128 tests locaux réussis dans les suites audit-report, audit-runs, openai-models-app, audit-mail-sql et commercial-tests-api. Définir LBMEDIA_TEST_TOOLS comme pour la mission 15B. Les variables facultatives DEMO_PDF et LEGACY_PDF désignent respectivement la sortie de démonstration et la référence antérieure à comparer.
- TypeScript, contrôle des différences et build réussis. ESLint ciblé sans erreur, avertissement existant sur le logo. PDF historique de référence identique octet pour octet. Contrôle visuel des deux pages du cas fictif de menuiserie, y compris les articles et contractions.
- Production Vercel sur main, commit `22da346`. Analyse indépendante de https://example.com/ avec le modèle réel. Une page, score 13/100, mentions non repérées dans le périmètre, vérification recommandée. Ce domaine documentaire ne représente pas une entreprise commerciale.
- Aucun enregistrement dans le CRM. Les champs affichés utiles au rapport ont été retranscrits dans le générateur local du même commit. Contrôle visuel des deux pages. Le téléchargement depuis une fiche en production et la génération d’un courriel commercial ne font pas partie de cette recette réelle. Aucun envoi ni changement de programmation.
- Version affichée dans AppSidebar uniquement. Le contrôle ESLint séparé du composant retrouve les mêmes trois erreurs react-hooks/set-state-in-effect et le même avertissement sur une image avant et après le changement de version.
