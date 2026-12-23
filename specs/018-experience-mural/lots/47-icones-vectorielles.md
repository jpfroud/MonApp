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

## Résultat

Points 1, 2, 3 et 5 livrés le 23 décembre 2026. Point 4, émojis : constaté, pas corrigé (voir « Reste à faire »).

**Comment.** L’objet et son PNG ne changent pas. Le navigateur lit l’identifiant dans le PNG, demande au serveur les seuls tracés des icônes posées (`/api/icons`, 64 au plus par demande, sans compte), vérifie que les pixels de l’image sont bien ceux de l’icône, puis dessine le tracé. Les 81 premières icônes, qui ne portent pas d’identifiant, se reconnaissent à l’empreinte de leur image. Dans tous les autres cas, l’image reste : retouche, icône inconnue, hors ligne, serveur d’une version précédente.

**Où.** Canevas des membres et des visiteurs, présentation, copies liées, aperçu au glisser depuis la barre, image en grand, bibliothèque de contenu, miniatures de l’accueil. Le SVG porte le tracé. Le PDF trace les icônes que rien ne recouvre ; une icône recouverte, transparente ou avec légende reste dans l’image de la page. PNG et PowerPoint en image la dessinent à la taille demandée.

| Contrôle | Résultat |
|---|---|
| Les 2 605 tracés comparés au dessin de référence de 192 px, trois moteurs | au plus 9 points nettement différents sur 36 864 par icône |
| Bords à 5, 100, 400 % et à 2 000 px, densités 1 et 2, trois moteurs | huit points mêlés au plus sur la ligne du milieu |
| 500 icônes déplacées ensemble, calcul médian d’une image, PNG puis tracé | Chromium 19 à 22 ms puis 7 ; WebKit 9 à 16 puis 8 à 10 ; Firefox 25 à 34 puis 27 à 38 |
| PDF de 700 icônes et 1 200 connecteurs, Chromium | 3,2 s, contre 2,6 s sans tracés |
| Tableau créé sous `e45dd7c`, ouvert ici, puis rouvert sous `e45dd7c` | objets identiques, icônes affichées par les deux |
| Suite produit, avant les corrections de la relecture | 3 026 réussis, aucun échec, 66 laissés de côté |
| Parcours touchés, trois moteurs | icônes, image en grand, légendes, exports, présentation PowerPoint, bibliothèque, accueil : verts |
| Écrans à 1440 et 390 px | regardés |

**Relecture** par `enterprise-security-reviewer` : rien de bloquant, deux constats importants corrigés (redessin sans fin au-delà de 5 000 icônes différentes, calcul de recouvrement refait pour chaque morceau du PDF), quatre mineurs corrigés. Le septième est noté : les identifiants d’icônes passent dans l’adresse de la demande et peuvent figurer dans les journaux d’un proxy, sans le tableau.

## Décisions prises en autonomie

| Choix | Autres options | Raison | Revenir en arrière |
|---|---|---|---|
| Une route qui rend les tracés demandés | Charger les catégories (7 à 36 Ko chacune) | Seulement les icônes posées, comme demandé : 15 Ko pour les 160 icônes visibles de l’essai | `placed-icons.ts` |
| Vérifier les pixels dans le navigateur | Croire l’identifiant | Une image retouchée doit garder son apparence | `recognize-icon.ts` |
| Un tableau intégré à un autre site garde le PNG | Élargir sa politique de sécurité | Cette page ne joint que son propre contenu, et deux essais le garantissent | `keepIconImages`, dans `BoardEmbed.tsx`, avec la politique de `server/index.mjs` |
| PowerPoint : icône dans l’image de la diapositive | Un SVG à part avec image de secours | La diapositive est une seule image, déjà à la finesse maximale | `board-pptx.ts` |

## Reste à faire

1. **Émojis.** Même défaut, plus marqué : un émoji posé est une image de 144 px, dessinée par la police de la personne qui le pose. Rien n’y dit de quel émoji il s’agit, donc ceux déjà posés ne peuvent pas devenir nets. Recommandé, avec le catalogue du lot 51 : un jeu d’émojis SVG sous licence libre, une image fixe par émoji reconnue à son empreinte, et le SVG dessiné à sa place, comme ici. Agrandir seulement l’image alourdirait les tableaux sans rien changer là où la police est elle-même en pixels.
2. **Tableaux intégrés** à un autre site : décision du propriétaire, voir le tableau ci-dessus.
3. **PowerPoint modifiable** : les icônes n’y figurent pas, comme avant.
4. **Recadrer une icône** la change en image ordinaire de 192 px, comme avant.
