# Lot 35 · Exports, versions et journal

**But.** Un export complet et net, des versions utiles à toute l’équipe. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. **Le point 1 corrige une perte de contenu : à faire en premier.**

**Zone.** `src/board-pdf.ts`, `src/board-pptx.ts`, `renderBoardRaster` dans `src/Canvas.tsx`, `server/versions.mjs`, `VersionsList` et `HistoryPanel` dans `src/App.tsx`. En parallèle de tous les lots.

**Référence publique.** [Exporter](https://support.mural.co/s/article/export-and-download-your-mural-s-content) : une fenêtre demande le format, puis tout le tableau, une partie à cadrer ou le plan ; jusqu’à 14 000 × 14 000 points. [Versions](https://support.mural.co/s/article/Version-History) : pour toute personne qui peut modifier ; on renomme, on supprime, on récupère des objets choisis. [Journal](https://support.mural.co/s/article/use-the-activity-log-and-recover-content).

**État vu**, 1440 px.

- Tableau avec deux zones et un post-it à côté, exporté en PDF : deux pages, **le post-it manque, sans aucun message**. Le PNG contient tout.
- Ctrl+E : sept formats, téléchargement immédiat, rien à choisir.
- 120 post-it : le PDF est une seule image de 2 048 points, soit 37 par post-it. Texte illisible.
- « Enregistrer une version » s’ouvre avec le focus sur « Fermer » : taper un nom ferme la fenêtre et change d’outil.
- Versions visibles du seul propriétaire. À la vingtième, on ne peut ni renommer ni supprimer : plus rien ne s’enregistre.
- Journal : « Objet supprimé · Camille Martin · 22 déc. 2026 ». Ni heure, ni objet concerné. Cent lignes au plus.

## À livrer

1. **Rien ne manque en silence.** Le PDF et le PowerPoint contiennent tout le tableau, d’office. « Une page par zone » devient un choix ; s’il laisse des objets de côté, la fenêtre dit combien avant de télécharger.
2. **Fenêtre d’export** unique, par Ctrl+E, le menu du titre et le clic droit : format, contenu (tout, sélection, partie à cadrer à la souris, plan), taille, fond blanc, du tableau ou transparent. Le dernier choix revient. Progression, annulation, message clair en cas d’échec.
3. **Netteté.** PNG : normale ou haute, jusqu’à 8 192 points de côté, avec la taille annoncée. PDF : texte lisible à 400 % sur un tableau de 120 post-it.
4. **Versions** ouvertes à toute personne qui peut modifier : voir, enregistrer, nommer, renommer, supprimer ses propres versions nommées. Le propriétaire garde la restauration du tableau entier et la suppression de toutes. Focus sur le nom, Entrée enregistre. Dates à l’heure de la personne.
5. **Récupérer une partie** d’une version : textes visibles dans l’aperçu, on choisit un ou plusieurs objets, « Récupérer » les pose sur le tableau, à leur place d’origine, sélectionnés. Une seule annulation.
6. **Journal** : heure, type d’objet, début du texte, « Voir » ; filtre par personne et par type ; « Afficher la suite » au-delà de cent lignes. Y ajouter arrivées, exports, votes et minuteur s’ils tiennent dans les données existantes.

## Où dans le code

- `renderBoardPdf` (`src/board-pdf.ts`, 15) : dès qu’il y a une zone, les pages sont les zones. `exportPdf` et `exportPptx` (`src/App.tsx`, 11 952 et 11 987) ne préviennent pas.
- Fenêtre : `exportCommands` (`src/App.tsx`, 15 745), `CommandDialog` (18 958), `exportImage` (11 789), `renderSelectedFramesPdf` (`src/board-pdf.ts`, 38).
- Netteté : `renderBoardRaster` (`src/Canvas.tsx`, 1 978) limite à 4 096 points pour le PNG et 2 048 pour une page (2 026 et 2 032). Pour le PDF, découper chaque page en carreaux dessinés l’un après l’autre : `renderBoardRaster` sait déjà rendre une partie. Budget actuel : 30 pages et 48 Mo (`src/board-pdf.ts`, 12).
- Versions : `isOwner` sur chaque commande et `maxVersions` (`server/versions.mjs`, 24 et 15). Focus : il manque `initialFocus` (`src/App.tsx`, 18 856). Aperçu : `src/VersionPreview.tsx`, `case 'versions'` (`server/index.mjs`, 2 076).
- Journal : `LIMIT 100` (`server/store.mjs`, 1 072 et 1 080), `historyLabel` et `HistoryPanel` (`src/App.tsx`, 18 653 et 18 734).

Aucune table nouvelle.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| « Tout le tableau » d’office | Une page par zone, comme aujourd’hui | C’est le choix de Mural, et le seul qui ne perd rien. |
| 8 192 points au lieu de 14 000 | Aller jusqu’à 14 000 | Une image de 14 000 points de côté demande près de 800 Mo au navigateur. Le PDF en carreaux et le SVG couvrent le très grand format. |
| Récupérer pose une copie | Remplacer l’objet actuel | Le travail fait depuis ne disparaît pas. |
| Archive HTML écartée | La livrer | Rare ; SVG, JSON et PowerPoint modifiable couvrent déjà l’usage. |

## Vérifier

- PDF et PowerPoint : sans zone ; avec zones et objets à côté ; zones imbriquées ; plan partiel ; 2, 120 et 2 000 objets. Compter les objets de l’export et ceux du tableau.
- Ouvrir les fichiers : agrandir le PDF à 400 %, regarder les textes accentués, les images, les cellules, les liaisons.
- Mémoire et durée mesurées sur le plus grand tableau ; annulation en cours ; navigateur qui refuse la taille.
- Contenu privé, anonyme ou masqué : jamais dans un export ni dans une version vue par un autre.
- Versions : éditeur, commentateur, lecteur, visiteur ; vingtième version ; deux personnes qui enregistrent ensemble. Récupérer un objet verrouillé, un tableau, une image, un nœud.
- 390 px, clavier, écrans regardés. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer` pour le point 4.

**Résultat.** À remplir par la sous-session.
