# Lot 35 · Exports, versions et journal

**But.** Un export complet et net, des versions utiles à toute l’équipe. Lignes « 35 » du [relevé](../../../docs/interne/ecarts-fonctionnels.md). **Le point 1 corrige une perte de contenu : il se lance seul, tout de suite.** La suite après le lot 09, qui touche le journal et les versions ; pas en même temps que le lot 32 (même fenêtre).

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

**Résultat de la suite (points 2 à 6).**
- **Point 2.** Une fenêtre « Exporter » (`src/board-export/`), par Ctrl+E, le menu du titre, le clic droit sur le fond et « Autres formats » d’une sélection. Format, contenu (tout, sélection, partie cadrée, une page par zone), taille, fond. Le dernier choix revient. Le nombre d’objets laissés de côté se lit avant de télécharger. L’avancement et « Annuler l’export » restent en bas de l’écran.
- **Point 3.** PNG normal (4 096 pixels de côté au plus) ou haut (8 192), dimensions annoncées ; le fichier a ces dimensions.
- **Point 4.** Renommer, supprimer et l’écran d’historique venaient du lot 09. Corrigé ici : le nom se tape dès l’ouverture, Entrée enregistre ; à vingt versions nommées, la raison du bouton éteint est écrite ; une version automatique porte sa date à l’heure de la personne.
- **Point 5.** Livré par le lot 09, rien à ajouter.
- **Point 6.** Heure, type, début du texte et accès à l’objet venaient du lot 09. Ajoutés : filtres par personne et par type, « Afficher la suite » au-delà de cent lignes.

**Décisions prises en autonomie, suite.**
- La fenêtre se ferme au lancement, l’export continue. Écarté : la garder ouverte, ce qui bloquerait le tableau. Retour en arrière : `runExport`.
- Le bouton dit ce qu’il fait (« Exporter les zones en PDF »). Écarté : « Télécharger », qui ne dit ni le format ni le contenu.
- Fond au choix pour le PNG, le PDF et le PowerPoint en images ; transparent pour le PNG seul. Écarté : le SVG, qui garde son fond blanc.
- Une sélection ou une partie cadrée ne revient pas comme dernier choix : elle ne vaut que pour son tableau.
- La liste d’actions (Ctrl+/) garde ses commandes d’export directes. Écarté : les faire passer par la fenêtre.
- Un objet supprimé donne son type au journal, jamais son texte. Écarté : le montrer, ce qui rouvrirait un contenu effacé.
- Les filtres du journal s’appliquent dans la page ; sous un filtre sans résultat, elle charge d’elle-même les lignes plus anciennes, dix pages au plus. Écarté : un filtre du serveur.
- Récupérer garde le clic qui pose la copie (lot 09). Écarté : la place d’origine, souvent occupée depuis.
- Une partie cadrée suit l’écran : ni étape masquée, ni branche repliée, ni objet hors des limites du tableau. En SVG, un objet coupé par le cadre garde tout son contenu, et la fenêtre le dit. Écarté : retirer la partie du SVG.
- Un seul export long à la fois. Écarté : plusieurs en parallèle, la mémoire du navigateur n’y suffit pas.

**Relecture indépendante de la suite** (`enterprise-security-reviewer`) : un défaut bloquant et quatre importants, corrigés avec leurs essais. Le SVG d’une partie contenait tout le tableau ; le PDF de zones choisies montrait les étapes masquées ; une sélection pouvait s’élargir à tout le tableau ; un PNG haut et un PDF s’annulaient en silence ; le journal relisait à chaque passage les objets supprimés en entier. Non repris, mineur : après un retrait de droits, un PDF ou un PNG haut finit son étape en cours avant de s’arrêter ; aucun fichier ne sort.

**Reste.**
- Attend le propriétaire, rien n’est construit : versions ouvertes aux éditeurs, versions automatiques gardées un an.
- Le texte du PDF est une image, donc ni cherché ni copié.
- `/history` n’a pas de limite de débit par compte, comme avant ce lot.
- Hors de ce lot : une quinzaine d’autres fenêtres s’ouvrent sans doute aussi avec le focus sur « Fermer » (lu dans le code, non essayé), car `autoFocus` n’agit pas dans `Dialog` ; `initialFocus` les corrige. Chercher `autoFocus` dans `src/`.
