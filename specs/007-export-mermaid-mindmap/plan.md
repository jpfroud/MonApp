# Plan technique — Export Mermaid de carte mentale

**Branche Git** `codex/mermaid-export-mindmap` · **Base** `32b44e9` · **Date** 2026-12-03

**Spécification** [Critères et parcours](spec.md)

**Statut** Raccord et recette locale sur dérivée sans SDK terminés. Intégration dans R5 et qualification de l’image complète suivies séparément.

## Résumé

Faire reconnaître une sélection de nœuds de carte mentale natifs par la commande existante **Exporter la sélection en Mermaid**. Un cas accepté donne un fichier `mindmap` portable et réimportable. La topologie vient de la scène courante. L’ensemble des nœuds émis vient de la sélection explicite.

## Contexte technique

- Client TypeScript/React et téléchargements Blob existants. Tests Node 24 et Playwright sous Chromium, Firefox et WebKit.
- Une vérification au déclenchement dans la scène projetée, puis une sérialisation bornée à 200 nœuds, profondeur relative de 12, 240 points de code par libellé et 64 Kio en UTF-8. Travail proportionnel à une lecture de scène, puis tri et parcours de la sélection. Aucun calcul ajouté pendant le dessin ou la synchronisation.
- Aucun nouveau stockage, paquet, appel réseau, changement de modèle serveur ni nouveau point d’entrée public.

## Constitution

- I, IV et VIII. Critères et témoin rouge avant l’implémentation, relecture indépendante, preuves de l’aller-retour, des droits et des régressions Flowchart avant intégration.
- II, V et VI. Sérialisation locale et réversible avec le même téléchargement. Réutilisation du projet et de ses contrôles de livraison ordinaires. L’ancienne image pourra relire les mêmes tableaux.
- III et VII. Même sélection de base et même autorisation. Conservation des contrôles de contexte et de l’époque de réplication. Relecture indépendante avant le code conformément à la délégation. Contrôle de conception relu entre la recherche et le contrat, sans approbation prétendue.

## Structure et séquence

1. **Test rouge.** Ajouter un module produit ciblé et des cas navigateur au parcours `tests/browser/board-mermaid-export.spec.mjs`. Comparer l’arbre réimporté à la topologie attendue avec `prepareMermaidScene` ou l’import réel. Capturer le rendu du canevas à une vue définie après réimport et vérifier la présence des branches en plus des objets. Les commandes et preuves sont dans le [guide](quickstart.md).
2. **Sérialisation.** Dans un module pur `src/board-mindmap-mermaid-export.ts`, vérifier les nœuds, les relations et la complétude, trier les frères, vérifier chaque libellé et émettre dans l’ordre parent-avant-enfants. Réutiliser les plafonds Mermaid existants lorsque partagés. La validation de génération suit le [contrat](contracts/export-mermaid.md). Éviter d’introduire le code de placement/import dans le chargement statique d’App. Utiliser le véritable parseur comme oracle dans les tests pour prévenir les dérives de limites et de grammaire.
3. **Raccord étroit.** Dans `src/App.tsx`, garder la commande, la palette, le téléchargement et les avis existants. Après `nativeDiagramSelection()`, sélectionner la nouvelle branche si la sélection contient un nœud de carte mentale. Envoyer seulement les objets explicitement sélectionnés au sérialiseur et la scène autorisée issue de `projectObjects(sync)` pour valider la parenté. Une branche repliée est incomplète si elle masque un descendant. Toute sélection mixte échoue dans la branche carte mentale. Les autres sélections restent traitées par `boardSelectionMermaid`.
4. **Droits et preuve.** Le raccord synchrone reste entre `requireExportAccess`, le contrôle du contexte et de la preuve d’organisation, puis `downloadBoardContent(epoch, …)`. Garder les contrôles de mode, de session, d’accès et de copies liées. Recette ciblée multi-moteur après autorisation de charge, puis contrôles ordinaires avant intégration.

**Fichiers concernés après revue** `src/App.tsx`, nouveau sérialiseur, tests produit et navigateur ciblés. Entrées conservées `src/board-mermaid-export.ts`, `src/mermaid-mindmap.ts`, `src/mermaid-scene.ts`. Documents de conception [recherche](research.md), [modèle](data-model.md), [contrat](contracts/export-mermaid.md), [validation](quickstart.md).

## Points de revue

| Point | Décision proposée et témoin |
| --- | --- |
| Sélection et confidentialité | Sélection explicite seulement. Une lecture de la topologie confirme la complétude sans récupérer d’autres données. Cas carte, sous-arbre, feuille, repli, morceau, plusieurs racines et mélange. |
| Ordre et intégrité | Haut vers bas pour une fratrie, égalité départagée par l’ordre courant de scène. Parents, ordre, forme, repli et descendants comparés au réimport. |
| Langage et portabilité | Trois silhouettes documentées et libellé simple avec guillemets délimiteurs sur une seule ligne. Refus des libellés nécessitant un encodage que le lexer et l’import Canevif ne partagent pas. |
| Régression d’accès | Exécuter un parcours avec un lecteur autorisé, puis classification, retrait de droits et propriétaire. Couvrir les protections déjà validées en plus de la commande nouvelle. |
| Complexité et performance | Scan synchrone et borné par la scène déjà chargée et la sélection limitée. Aucun changement de canal serveur ni de dépendance. Préserver le fichier Flowchart de référence à l’octet près. |
