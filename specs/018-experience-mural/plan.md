# Plan · 018 Expérience du tableau au plus près de Mural

## Principe

La logique du tableau (synchronisation, droits, historique, présentation, ateliers) est conservée. L’interface est recomposée : `BoardEditor` garde l’état et les commandes, de nouveaux composants de présentation reçoivent des données et des actions. Aucune donnée n’est transformée pour l’interface seule.

```
BoardEditor (état, commandes, synchronisation)
 ├─ Canvas                      plein écran, sans marge
 ├─ board-shell/BoardTitleBar   haut gauche · menu du tableau, annuler, Actions
 ├─ board-shell/BoardTopActions haut droite · Animer, volets, partage, aide, compte
 ├─ board-shell/BoardToolbar    gauche · deux blocs, « Plus d’outils »
 │   └─ board-shell/ToolPanel   panneau de l’outil actif
 ├─ board-shell/BoardPresence   bas centre · réactions, participants, inviter
 ├─ board-shell/BoardNavigation bas droite · mini-carte, zoom, concentration
 └─ aside.side-panel            carte flottante à droite, un volet à la fois
```

## Choix

1. **Menus** : `BoardContextMenu` reçoit des sous-menus et sert au clic droit, au menu du tableau et au menu Animer. Un seul composant à tester pour le clavier, le tactile et les lecteurs d’écran.
2. **Panneaux d’outils** : les palettes existantes (post-it, texte, zones, pictogrammes) gardent leur glisser-déposer et passent dans `ToolPanel`. Formes, connecteurs, tableaux et images y entrent aussi.
3. **Noms accessibles** : inchangés quand la notion reste la même. Les aides de test (`tests/browser/support.mjs`) portent les nouveaux chemins ; un test n’est réécrit que si la disposition qu’il décrit change.
4. **Barre d’outils en bas** : réservée aux écrans compacts. La préférence « En bas » sur ordinateur disparaît, comme les onglets « Vues du tableau » et l’ouverture automatique du plan.
5. **Votes** : une session de vote est une activité dont le bulletin est une liste d’objets. Elle utilise `board_activities` et les deux tables de réponses existantes, avec `settings.voting`. Aucune table n’est ajoutée : le contrat de bascule compare le schéma physique exact (`server/store.mjs`, `expectedRollingSchemas`) et refuserait tout ajout pendant une mise à jour continue. Le résultat enregistré garde la forme des réponses libres, donc l’image `856a63a` le lit sans erreur après un retour arrière.
6. **Mode privé** : le tour privé existant garde ses contrôles d’accès et de publication. La note s’écrit sur le canevas de son auteur, avec forme, taille et couleur, sans changement de table. Les autres reçoivent seulement un contour, jamais le texte ni l’auteur.
7. **Compatibilité** : une route dédiée (`/voting`, choisie à la place de `?voting=1` : [ADR-0003](../../docs/adr/0003-votes-sur-les-objets.md)) évite qu’un onglet resté ouvert sur l’ancienne interface reçoive une activité inconnue. Une route absente répond 404 et l’interface masque la commande.
8. **Marges de cadrage** : `fit()` et `focusFrame()` calculent aujourd’hui un centrage symétrique. Ils reçoivent l’espace réellement libre entre les barres flottantes, pour que « Tout afficher », la recherche et le plan ne cachent rien sous une barre.
9. **Préférences locales retirées** : `canvas-dock-placement` et `canvas-startup-panel` ne sont plus lues. Les clés restantes dans un navigateur sont sans effet.
10. **Liaisons** : les côtés de départ et d’arrivée occupent les points 3 et 4 de `points`, ignorés par l’image précédente. Déplacer ou détacher un bout est une mise à jour ordinaire. Drapeaux `connectorDropLines` et `lineEndRelease`.
11. **Zones** : un geste sur une zone est un seul lot atomique `op-batch-area`, annoncé par `areaBatches`. Une zone libre et son contenu réunissent jusqu’à 600 objets, qui gardent toutes leurs commandes. Seules les zones en grille restreignent leurs notes.

## Risques

| Risque | Parade |
|---|---|
| Régression silencieuse dans un fichier de 18 000 lignes | Tranches courtes, suites Chromium complètes entre deux tranches, revue indépendante |
| Perte de texte avec `Échap` devenu enregistrement | Même chemin que la validation explicite, y compris conflit et hors ligne, tests dédiés |
| Fuite du contenu privé | Contrôle serveur, trames WebSocket vérifiées dans les tests avec trois comptes |
| Bascule entre deux versions | Schéma physique inchangé, données lisibles par `856a63a`, test de contrat du schéma conservé |
| Barres qui masquent le contenu | Marges de cadrage pour tout afficher, présentation et recentrage |

## Tranches

1. Coquille du tableau (E1) et gestes de base (E2).
2. Barre d’objet et menus (E3).
3. Animation, votes, mode privé, partage, volets (E4).
4. Accueil (E5) et visiteur (E6).
5. Recette sur trois moteurs, revue indépendante, préversion OpenShift.

Une préversion est publiée dès que les tranches 1 et 2 sont cohérentes, puis à la fin de chaque tranche.

## Hors périmètre

Modèles, IA générative, qualification longue de charge à 120 éditeurs (après la recette du responsable), activation de V2, V13 et du style de branche.

## Existant réutilisé

| Besoin | Code déjà en place |
|---|---|
| Menu contextuel accessible | `src/BoardContextMenu.tsx`, à compléter par des sous-menus |
| Glisser un objet depuis une palette | `usePlacementDrag`, `StickyPalette`, `TextPalette`, `ZonePalette`, `PictogramPalette` |
| Enchaînement de post-it | `saveAndContinueSticky()` dans `src/Canvas.tsx` |
| Réponses, visiteurs, clôture, limites de débit | `server/activities.mjs` |
| Tour privé et publication | `server/private-workshop.mjs` |
| Minuteur en direct | `WorkshopLiveTimer`, `server/workshop.mjs` |

## Chemins à couvrir par les tests

```
Coquille
 ├─ canevas pleine page, volet ouvert, fermé, étroit, hauteur réduite
 ├─ titre : renommer, Entrée, Échap, droit retiré pendant la saisie
 ├─ menus : clavier, sous-menu, fermeture, retour du focus
 └─ panneaux d’outils : clic, glisser, Échap, tactile
Saisie
 ├─ Échap : texte enregistré, conflit, hors ligne, objet supprimé par un pair
 ├─ Tab : même style, position libre suivante
 └─ double-clic : carré jaune, dernier format choisi
Vote
 ├─ ouvrir, voter, retirer, limite de voix, objet supprimé, clore, supprimer
 ├─ visiteur, lecteur, droit retiré, onglet ancien, deux onglets
 └─ résultats : tri, CSV, affichage sur le canevas
Mode privé
 ├─ trois comptes : trames WebSocket sans texte ni auteur
 └─ fin : tout publier, avec ou sans nom, reprise après redémarrage
```

## Défaillances prévues

| Chemin | Défaillance | Traitement attendu |
|---|---|---|
| `Échap` avec conflit | Un pair a modifié le même texte | Copie locale conservée et message existant, aucune fermeture silencieuse |
| Vote sur un objet supprimé | L’objet disparaît avant la clôture | Voix rendue : l’objet supprimé quitte les bulletins et le résultat. Un objet supprimé après la clôture garde son texte dans le classement |
| Voix simultanées depuis deux onglets | Dépassement de la limite | Version du bulletin vérifiée côté serveur, second envoi refusé et relu |
| Fin du mode privé pendant une saisie | Texte non envoyé | Saisie enregistrée puis publiée, ou reproposée à l’auteur |
| Panneau ouvert sur petit écran | Objet sélectionné masqué | Barre d’objet replacée dans l’espace libre |

## Revue technique du 22 décembre 2026

Revue GStack `plan-eng-review`. Le responsable a demandé un travail autonome ; les recommandations sont appliquées sans question. Périmètre conservé.

1. [CRITICAL] (confiance 10/10) `server/store.mjs:535` — les nouvelles tables prévues au choix 5 auraient empêché la bascule. Corrigé par les choix 5 à 7.
2. [CRITICAL] (confiance 9/10) `src/Canvas.tsx:3108` — `width - 160` et `height - 150` centrent le contenu sans tenir compte des barres. Corrigé par le choix 8.
3. [INFORMATIONAL] (confiance 9/10) `tests/browser/support.mjs:30` — l’aide `useLegacyCanvasLayout` fixe l’ancienne disposition pour une grande partie des parcours. Elle ouvre désormais le plan par son bouton, sans préférence cachée.
4. [INFORMATIONAL] (confiance 8/10) `server/activities.mjs:50` — une seule activité ouverte par tableau. Une session de vote et une activité ne se chevauchent pas ; le message l’indique.
5. [INFORMATIONAL] (confiance 7/10) `src/App.tsx` — chaque nouveau composant de barre est mémorisé, car `BoardEditor` se redessine à chaque changement de présence.

Avis extérieur : non lancé sur le plan. La revue indépendante et la revue de sécurité portent sur le code (T23).

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | not run | demande explicite du responsable |
| Outside Review | — | Independent 2nd opinion | 0 | skipped | prévue sur le code, T23 |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 1 | ISSUES OPEN | 5 issues, 0 critical gaps, remèdes intégrés au plan |
| Design Review | `/plan-design-review` | UI/UX gaps | 0 | not run | `design-review` prévue sur l’écran construit |
| DX Review | `/plan-devex-review` | Developer experience gaps | 0 | not run | sans objet |

- **OUTSIDE COVERAGE:** aucune revue extérieure du plan.
- **VERDICT:** ENG terminée, remèdes intégrés, prêt à implémenter.

NO UNRESOLVED DECISIONS
