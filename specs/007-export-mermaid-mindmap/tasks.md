# Tâches — Export Mermaid de carte mentale native

## Préparation

- [x] T001 Vérifier le profil Entreprise, la base Git, le dossier actif et les hooks Spec Kit.
- [x] T002 Aligner [les exigences](spec.md), [le plan](plan.md), [le contrat](contracts/export-mermaid.md) et [la checklist](checklists/portabilite.md) pour le lot local approuvé.

## US1 · Carte et branche complètes

- [x] T003 [US1] Écrire les oracles Node dans `tests/product/board-mindmap-mermaid-export.test.mjs` et navigateur dans `tests/browser/board-mermaid-export.spec.mjs`. Vérifier l’arbre réimporté, l’ordre, la feuille sans objet lien et les pixels de deux branches sur le canevas. FR-001, FR-002, FR-006, SC-001.
- [x] T004 [US1] Ajouter la sérialisation pure dans `src/board-mindmap-mermaid-export.ts`, en réutilisant la distinction de nœud natif et la grammaire commune avec `src/mermaid-mindmap.ts`. FR-001 à FR-003, FR-006.
- [x] T005 [US1] Constater le rouge Node sur le sérialiseur de référence, puis le passage des tests purs sur la branche.

## US2 · Refus et visibilité

- [x] T006 [US2] Écrire avant le code les oracles de nœud et de parent incorrects, cycle, doublon, sélection mixte, branche incomplète/repliée, limites et libellés insuffisamment portables. FR-003, FR-004, SC-002.
- [x] T007 [US2] Implémenter les gardes et messages dans le sérialiseur et le raccord carte mentale. Vérifier la visibilité calculée au déclenchement dans la projection actuelle. FR-004.

## US3 · Droits et non-régression

- [x] T008 [US3] Écrire les oracles navigateur lecteur autorisé, classification devenant restrictive, propriétaire toujours autorisé, disponibilité de la palette et absence d’écriture source. FR-005, FR-007, FR-008, SC-003 et SC-004.
- [x] T009 [US3] Relier le nouveau chemin dans `src/App.tsx` entre les gardes existantes, en conservant la voie Flowchart et le téléchargement à l’identique. FR-005, FR-007, FR-008.

## Vérification

- [x] T010 Vérifier Node et le typage/build isolés, puis les trois moteurs en série avec preuves et contrôle visuel selon [le guide](quickstart.md).
- [x] T011 Faire relire le diff, consigner le périmètre et les écarts résiduels. L’intégration est distincte de la validation de ce worktree.

Les tests sont écrits avant leur code. Les passages d’exécution rouge et vert sont consignés séparément, sans coche anticipée.

## Preuves locales du 2026-12-03

- Node 24.22.1. Le témoin rouge de référence montre deux nœuds Flowchart sans relation là où le fichier doit représenter le parent et son enfant en mindmap. Le témoin de revue Markdown échoue d’abord sur « **Préparer** », que Mermaid 12.4.1 interprète même entre guillemets. Après correction, les 44 tests purs couvrent les sept oracles d’export et les dialectes Mermaid existants. La syntaxe du fichier navigateur passe.
- Dérivée R4 avec les imports R5 et le raccord d’export. Le typage et le build réussissent. Les 322 ressources, les 149 fichiers serveur et les entrées de recette gardent la même empreinte avant et après. Le verrou et les dépendances R4 sont utilisés sans le SDK média. Le premier passage a passé 15 cas sur 18. Le scénario de refus conservait une sélection de deux objets après un clic de canevas. La correction passe par le plan du tableau et exerce le refus Markdown dans les trois moteurs.
- Dernier passage, 18 cas sur 18. Chromium, Firefox et WebKit passent chacun 6 cas, sans reprise ni cas ignoré. La vérification observe sur le canevas les pixels des trois branches, le refus après repli, la restriction de réplication, le réimport natif et la remise en place des branches après annulation et rétablissement. Les six tests serveur historiques de carte mentale passent également sur la dérivée avec bases en mémoire. La tentative précédente sur le worktree sans dépendances avait échoué au chargement de ws.
- Reçu local sous `.local/recette-export-mermaid/qualification-b46e881801c5/RECU.json`, SHA-256 `d26c4a9f41529409584d2c7f6e3cd3ab5b160ac13844240802a9679cf240d627`. Les rapports annexent la capture du rendu pour chaque moteur. Les sources et le raccord ont été comparés au worktree d’export après la recette. La qualification de l’image R5 complète est distincte.
- La revue indépendante a identifié le traitement Markdown des libellés cités dans le moteur Mermaid. Le filtre et les nouveaux oracles ont été vérifiés sur la dérivée, puis la revue corrigée a été acceptée pour le lot local.
