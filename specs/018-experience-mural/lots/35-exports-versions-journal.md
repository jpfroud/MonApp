# Lot 35 · Exports, versions et journal

**But.** Un export complet et net, des versions utiles à toute l’équipe. Lignes « 35 » du [relevé](../../../docs/project/ecarts-mural.md). **Le point 1 corrige une perte de contenu : il se lance seul, tout de suite.** La suite après le lot 09, qui touche le journal et les versions ; pas en même temps que le lot 32 (même fenêtre).

**Zone de l’interface.** Exporter, Versions, Journal. **Ce qui se voit le plus** : le PDF et le PowerPoint laissent de côté, sans le dire, tout ce qui est hors d’une zone.

**Référence publique.** [Exporter](https://support.mural.co/s/article/export-and-download-your-mural-s-content) : une fenêtre demande le format, puis tout le tableau, une partie à cadrer ou le plan ; jusqu’à 14 000 × 14 000 points. [Versions](https://support.mural.co/s/article/Version-History) : pour toute personne qui peut modifier ; on renomme, on supprime, on récupère des objets choisis. [Journal](https://support.mural.co/s/article/use-the-activity-log-and-recover-content).

1. **Rien ne manque en silence.** PDF et PowerPoint contiennent tout le tableau, d’office. « Une page par zone » devient un choix ; s’il laisse des objets de côté, la fenêtre dit combien avant de télécharger.
2. **Fenêtre d’export** unique, par Ctrl+E, le menu du titre et le clic droit : format, contenu (tout, sélection, partie à cadrer à la souris, plan), taille, fond. Le dernier choix revient. Progression, annulation, échec expliqué.
3. **Netteté** : PNG normal ou haut, jusqu’à 8 192 points de côté, taille annoncée ; PDF lisible à 400 % sur un tableau de 120 post-it.
4. **Versions** : focus sur le nom, Entrée enregistre ; renommer ; supprimer une version nommée, seul moyen de sortir du blocage à vingt ; dates à l’heure de la personne.
5. **Récupérer une partie** d’une version : textes visibles dans l’aperçu, on choisit un ou plusieurs objets, « Récupérer » les pose à leur place d’origine, sélectionnés, une seule annulation.
6. **Journal** : heure, type d’objet, début du texte, « Voir » ; filtre par personne et par type ; « Afficher la suite » au-delà de cent lignes.

**À confirmer par le propriétaire avant de l’allumer.** Ouvrir les versions aux éditeurs, comme Mural : aujourd’hui réservées au propriétaire, elles montrent des contenus effacés depuis. Le construire éteint. Garder les versions automatiques un an, de plus en plus espacées, au lieu de 90 jours : volume à mesurer d’abord.

**Dans le code.** `renderBoardPdf` (`src/board-pdf.ts`, 15) : dès qu’il y a une zone, les pages sont les zones ; `exportPdf` et `exportPptx` (`src/App.tsx`, 11 952 et 11 987) ne préviennent pas. Fenêtre : `exportCommands` (15 745), `CommandDialog` (18 958), `renderSelectedFramesPdf` (`src/board-pdf.ts`, 38). Netteté : `renderBoardRaster` (`src/Canvas.tsx`, 1 978) limite à 4 096 points, 2 048 par page ; découper chaque page en carreaux. Versions : `isOwner` et `maxVersions` (`server/versions.mjs`, 24 et 15) ; il manque `initialFocus` (`src/App.tsx`, 18 856) ; `src/VersionPreview.tsx`. Journal : `LIMIT 100` (`server/store.mjs`, 1 072), `HistoryPanel` (`src/App.tsx`, 18 734). Aucune table nouvelle.

**Décisions prises en autonomie.**
- « Tout le tableau » d’office. Écarté : une page par zone. C’est le choix de Mural, et le seul qui ne perd rien.
- 8 192 points au lieu de 14 000. Écarté : 14 000, soit près de 800 Mo de mémoire. Le PDF en carreaux et le SVG couvrent le très grand format.
- Récupérer pose une copie. Écarté : remplacer l’objet actuel, ce qui effacerait le travail fait depuis.
- Pas d’archive HTML. Écarté : la livrer. SVG, JSON et PowerPoint modifiable couvrent déjà l’usage.

- PowerPoint modifiable : il reste par zone, il ne sait pas porter tous les objets. Écarté : le retirer. Il annonce lui aussi ce qu’il laisse de côté. Retour en arrière : `exportPptx`.
- Un objet à cheval sur le bord d’une zone compte parmi ceux « en dehors » : la page le coupe. Écarté : ne compter que les objets entièrement absents.
- Zone écartée de la présentation : absente de l’export par zone, comme avant, et son contenu est compté. Écarté : l’ajouter malgré le réglage.

**Vérifier.** PDF et PowerPoint sans zone, avec des objets à côté des zones, zones imbriquées, 2, 120 et 2 000 objets : compter les objets de l’export et ceux du tableau. Agrandir le PDF à 400 %. Mémoire et durée sur le plus grand tableau, annulation en cours. Contenu privé, anonyme ou masqué : jamais dans un export ni une version. Vingtième version, puis suppression. Récupérer un objet verrouillé, un tableau, une image, un nœud. 390 px, clavier. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer` pour les points 4 et 5.

**Résultat.**
- **Point 1 livré.** « Exporter en PDF » et « Exporter en PowerPoint » contiennent tout le tableau. « Exporter les zones en PDF » et « … en PowerPoint » donnent une page par zone ; le menu dit avant, et un message après, combien d’objets restent en dehors. Le PDF se compose d’images de 2 048 pixels au plus qui se recouvrent (`src/pdf-page-tiles.ts`) : deux pixels par unité jusqu’à 14 000 × 14 000 au total.
- Défauts trouvés en route et corrigés : fonds de texte absents du PowerPoint ; jsPDF confondait deux images de même taille et de même début, la seconde page pouvait montrer la première.
- Contrôles du point 1 : vrais fichiers ouverts avec Poppler et pdf.js ; 120 objets comptés sur 120, 2 000 sur 2 000 (1,1 s et 1,9 s) ; aucun raccord sur un aplat à cinq grossissements ; net à 400 %. Suite produit : 2 013 tests, 1 955 réussis, 58 ignorés, aucun échec. Onze fichiers de parcours, 23 scénarios sous chacun des trois moteurs. Écrans regardés à 1440 et 390 px.
- **Point 3, en partie.** La diapositive du tableau entier passe de 2 048 à 8 192 pixels de côté, avec repli à 4 096 puis 2 048 si le navigateur manque de mémoire (`src/board-export/largest-image.ts`) ; une surface restée vide est détectée. Vérifié sur le fichier d’un tableau de 120 objets, trois moteurs. Reste le PNG « normal ou haut » : il attend la fenêtre.

- **Relecture indépendante du point 1** (`enterprise-reviewer`) : dix constats, tous corrigés. Les principaux : le PowerPoint modifiable compte maintenant ce qui n’est pas rattaché à une zone ; un plan plein de photos s’exporte de nouveau, la finesse baisse au lieu d’échouer ; un grand titre de zone n’est plus coupé ; un objet transparent oublié au loin n’écrase plus la page ; le nom de chaque zone devient un signet du PDF ; copies liées et objets seulement posés sur une zone choisie sont annoncés. Rejoué ensuite : onze fichiers de parcours, 24 scénarios par moteur, et la suite produit.
- Limites connues : le texte du PDF est une image, donc ni cherché ni copié ; par Ctrl+E, le nombre d’objets laissés de côté n’apparaît qu’après le téléchargement, en attendant la fenêtre.

**Reprise.** À faire, dans l’ordre :
1. **Fenêtre d’export (point 2)**, code nouveau dans `src/board-export/` : `ExportDialog.tsx`, sa feuille de style, un module pur (formats, contenus permis, taille annoncée, nombre de pages, et les comptes de `src/export-coverage.ts` : `objectsOutsidePages` par zone, `objectsOutsideBranches` pour la version modifiable, `objectsLaidOver` pour des zones choisies) et le dernier choix gardé dans le navigateur. `Dialog` de `src/ui.tsx` accepte `initialFocus`. Contenus : tout, sélection, partie à cadrer, plan (une page par zone). Format et contenu en listes, bouton « Télécharger ».
2. Branchements dans `src/App.tsx`, chercher les noms : raccourci Ctrl+E et `exportCommandMode` (remplacer la palette par la fenêtre, sans toucher à `CommandDialog`, zone du lot 32) ; `boardMenuSections`, groupe « Exporter » → une seule entrée « Exporter… » ; `canvasContextActions` → « Télécharger » ; dossier « Télécharger » du menu d’un objet → « Autres formats… » avec la sélection. Les fonctions existent : `exportImage`, `exportSvg`, `exportPdf(byFrame)`, `exportPptx(editable, byFrame)`, `downloadTextCsv`, `exportBoard`, `exportSelectionImage`.
3. **54 fichiers de parcours** passent par `showBoardOptionsGroup(page, 'Exporter')` : écrire d’abord une aide commune dans `tests/browser/support.mjs` qui choisit le format dans la fenêtre, puis les convertir en une fois.
4. PNG : `renderBoardImage` (`src/Canvas.tsx`) reçoit son côté comme `renderBoardPage` ; « haut » passe par `largestImage`. Fond blanc, transparent ou couleur du tableau. Annulation : modèle dans `exportPptx` (`AbortController`).
5. Partie à cadrer : rectangle tiré sur le canevas, puis retour dans la fenêtre ; `renderBoardPdf` et `renderBoardImage` acceptent déjà une surface.
6. Points 4 à 6 au signal de la session parente. Versions ouvertes aux éditeurs : règle de Mural demandée par la session parente, contrôlée par le serveur, supprimer réservé au propriétaire ; à noter comme décision et à faire relire par `enterprise-security-reviewer`.
