# Lot 75 · Une icône recadrée reste nette

**But.** Retour du propriétaire sur la septième préversion (`c2e490e9`), 24 décembre 2026 : « C’est normal que lorsqu’on recadre une image ou un pictogramme, ça ne soit plus vectoriel? Ce serait bien que ça le reste. » Sa vidéo montre une icône nette, recadrée à 84 × 52 pixels sur 192, qui devient floue à 400 % et perd son bouton de couleur.

**Cause.** Le recadrage écrivait une image ordinaire de quelques dizaines de pixels, sans rien qui dise de quelle icône elle venait ([lot 47](47-icones-vectorielles.md), limite 4).

1. **Net partout** : icône et émoji recadrés, à tout zoom, au bord coupé aussi, là où l’icône entière l’est déjà.
2. **Couleur** : le bouton reste et garde le cadrage. Un nouveau recadrage repart de l’icône entière ; « Image entière » la rend. Aperçu net pendant le recadrage.
3. **SVG importé** : dire ce qu’il devient, et ce que coûterait de le garder vectoriel.
4. **Photo** : recadrer ne réduit pas la définition, et recadrer deux fois ne dégrade pas.
5. **Exports** : PNG, SVG, PDF et PowerPoint en image. PowerPoint modifiable : même règle que pour une icône entière.
6. **Compatibilité** : une version précédente affiche l’objet ; aucun changement de schéma ; vérifications par le serveur.
7. **Gestes** : une annulation par geste, clavier, 390 px, trois moteurs.

## Résultat

Livré le 24 décembre 2026.

**Comment.** L’image recadrée garde ses pixels et porte en plus, dans des blocs PNG facultatifs, l’identifiant de l’icône et le coin gardé. Une version précédente y voit une image ordinaire. La page redessine le tracé de la liste fermée, coupé au cadre, seulement si les pixels sont bien ceux de cette partie de l’icône. Le serveur fait la même vérification avant un changement de couleur, et refuse un recadrage qui ment sur l’icône, la partie ou la couleur. L’information voyage avec l’image : copie, collage, modèle, bibliothèque, version.

**Émoji.** Le serveur ne sait pas le redessiner en pixels. L’image recadrée porte donc aussi l’image entière. La page vérifie que celle-ci est bien l’émoji, et que la partie montrée en vient. Le serveur vérifie l’identifiant, le cadrage et l’original, pas les pixels. Une photo ne porte jamais son original : ce qu’on a coupé fuirait vers les lecteurs.

**Icônes déjà recadrées.** Elles s’affichent comme avant. Pour en rendre une nette : la recadrer et valider sans rien changer. Une **copie** faite avant ce lot n’a plus son original et reste une image.

**Photo.** Le recadrage garde un point pour un point, jusqu’à 2 880 pixels. Jusqu’à 1 400, chaque recadrage repart de l’original : deux recadrages valent un seul. Le PNG est essayé d’abord, puis le WebP à 100, 96 et 90 %, au lieu de 90 % d’emblée. Au-delà de 1 400 pixels (seuls des SVG importés y arrivent), le second recadrage part du premier et « Image entière » ne revient que par l’annulation.

**SVG importé.** Canevif le transforme aujourd’hui en image de 2 880 pixels au plus grand côté, nette jusqu’à 400 % à sa taille de pose, plus au-delà si on l’agrandit. Le fichier SVG n’est pas gardé. Le garder vectoriel n’est ni simple ni sûr : il faudrait un filtre par liste fermée au serveur (scripts, liens, polices, images et styles externes, renvois en cascade), un nouveau type d’image dans les exports, les archives et les visiteurs, et un repli pour les anciennes versions. **Conseil** : un lot à part, avec sa propre relecture de sécurité, si des logos importés doivent être très agrandis.

**PowerPoint modifiable** : une icône recadrée n’y figure pas, comme une icône entière.

## Vérifications

| Contrôle | Résultat |
|---|---|
| Recadrage, vérification et recoloration des 2 605 icônes, trois parties chacune (7 845) | aucune erreur, 3,9 Ko au plus |
| [Essais du serveur](../../../tests/product/cropped-icons.test.mjs) : un refus par cas (lecteur, verrou, atelier sans images, icône, partie, couleur ou émoji mensongers, travail d’une autre personne) | passent |
| [Parcours](../../../tests/browser/cropped-icons.spec.mjs) sous Chromium, Firefox et WebKit : netteté à 400 % en densité 1 et 2, couleur, annulations, exports PNG, SVG et PDF, 390 px, membre en lecture | passent |
| Recadrage et couleur sur un vrai PostgreSQL (24 essais) | passent |
| [Parcours groupé](../../../tests/browser/cropped-icons-everywhere.spec.mjs), icône recadrée et recolorée : miniature, recherche, présentation, version, bibliothèque, modèle, PowerPoint en image | net partout sur trois moteurs : 2 points de transition au plus par bord, contre 4 à 13 pour l’image étirée |
| Photo recadrée deux fois, écart moyen sur 255 avec l’original | 1 400 px : 1,51 puis 1,47 ; 2 880 px : 1,23 puis 1,49 |
| Base ouverte par `c2e490e9`, puis de nouveau par cette version | mêmes objets, recadrages affichés, « Image entière » marche |
| Suite produit complète, après les corrections de la relecture | 3 626 passent, 68 sautés, aucun échec |

**Relecture indépendante, sécurité comprise** (lecture seule) : aucun bloquant, un point important, sept mineurs. Corrigés : l’annulation d’un recadrage pouvait défaire une image réécrite à l’identique par une autre personne ; image cachée dans un émoji ; coût des icônes recadrées au serveur et dans la page ; mémoire des émojis ; reprise après une réponse perdue ; modèle de menaces. Le retour de version a été essayé ensuite : l’icône entière s’y perdait après un changement de couleur ; le serveur garde maintenant l’original, à la nouvelle couleur.

## Décisions prises en autonomie

| Choix | Autres options | Raison | Pour revenir |
|---|---|---|---|
| L’image recadrée se décrit elle-même | Un champ de plus dans l’objet | Aucun schéma à changer ; suit les copies et les modèles ; lisible par une version précédente | Ne plus écrire les blocs : les images restent valables |
| L’émoji recadré porte son image entière, une photo jamais | Tout porter, ou rien | Un émoji est public ; ce qu’on coupe d’une photo ne doit pas fuir | Retirer `encodeEmojiCrop` de `sharp-crop.ts` |
| Une ancienne icône recadrée redevient nette quand on valide de nouveau son cadrage | Convertir tous les tableaux | Aucune donnée réécrite sans geste | Retirer ce cas de `confirmImageCrop` |
| La couleur change même après un recadrage enregistré | Garder le refus | C’est la demande ; l’original se retrouve dans l’image | Remettre le refus dans `checkPictogramColor` |
| Le SVG importé reste une image | Le garder vectoriel | Ni simple ni sûr | Un lot à part |

## Limites

1. Une copie liée n’accepte aucune image, recadrée ou non : inchangé.
2. Dans un tableau intégré à un autre site, l’icône reste une image, comme l’icône entière.
3. Retour à une version précédente, essayé avec le serveur de `c2e490e9` : l’icône recadrée puis recolorée y retrouve son icône entière, dans sa couleur. Une icône collée déjà recadrée, qui n’a pas d’original enregistré, y reste une image. Un cas reste faux : « Image entière » validée ici sur une telle copie, puis annulée sous l’ancienne version depuis une page restée ouverte, rend le cadre mais y laisse l’icône entière. « Rétablir » la remet en ordre. Le corriger demanderait de changer l’ancienne version.
4. Écran de 1 440 px non regardé.
