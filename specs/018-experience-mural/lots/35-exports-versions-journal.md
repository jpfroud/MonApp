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

**Vérifier.** PDF et PowerPoint sans zone, avec des objets à côté des zones, zones imbriquées, 2, 120 et 2 000 objets : compter les objets de l’export et ceux du tableau. Agrandir le PDF à 400 %. Mémoire et durée sur le plus grand tableau, annulation en cours. Contenu privé, anonyme ou masqué : jamais dans un export ni une version. Vingtième version, puis suppression. Récupérer un objet verrouillé, un tableau, une image, un nœud. 390 px, clavier. Relecture par `enterprise-reviewer`, puis `enterprise-security-reviewer` pour les points 4 et 5.

**Résultat.** À remplir par la sous-session.
