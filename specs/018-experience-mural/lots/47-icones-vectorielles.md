# Lot 47 · Icônes nettes à toute taille

**But.** Une icône agrandie reste parfaitement nette. Demande du propriétaire, 23 décembre 2026, avec la capture d’une ambulance agrandie aux bords flous : « Les icônes doivent être du SVG. »

**Cause.** Une icône posée est un PNG de 192 × 192 ([lot 21](21-icones.md), décision 2), étiré à l’affichage.

**Piste, à vérifier.** Le PNG porte l’identifiant de l’icône et sa couleur, et le tracé vectoriel est déjà livré avec l’application (`server/icons/paths/`). Garder l’objet et son PNG comme aujourd’hui, pour les anciennes versions et le retour arrière, mais **dessiner le tracé** partout où l’identifiant est reconnu et le PNG intact. Les icônes déjà posées deviennent nettes sans migration.

1. **Canevas** à tout zoom et sur écran dense, pendant le déplacement, le redimensionnement et la rotation, et au dézoom ; vue visiteur, présentation, curseur de pose, copie liée, bibliothèque.
2. **Exports** : vrais tracés dans le SVG et le PDF ; rendu à la taille demandée dans le PNG, la miniature et PowerPoint (SVG avec image de secours si le format le permet).
3. **Couleur, contour, opacité** et dernière couleur : inchangés. Les anciennes icônes et les anciens pictogrammes compris ; ce qui n’a pas de tracé connu reste une image.
4. **Émojis** : dire ce qu’il en est, et les rendre nets s’ils ont le même défaut.
5. **Sécurité** : aucun SVG reçu du navigateur ni d’un fichier importé n’est interprété comme une icône ; seul le tracé de la liste fermée est dessiné. Pas de catalogue entier chargé pour afficher un tableau : seulement les icônes posées, et une page ancienne ou hors ligne garde le PNG.

**Vérifier.** Icône à 5, 100, 400 % et à 2 000 px de large, densités 1 et 2, trois moteurs ; bords comparés avant et après ; 500 icônes au déplacement ; tableau créé sous `e45dd7c`, puis retour vers cette version. Aucun changement du schéma SQLite.

**Résultat.** À remplir par la sous-session.
