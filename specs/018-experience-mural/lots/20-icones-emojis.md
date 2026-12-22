# Lot 20 · Icônes, émojis et panneau Images

**But.** Trouver l’icône ou l’émoji qu’on cherche, en français, du premier coup. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. Peut avancer en parallèle de tous les autres lots.

**Référence publique.** [Icônes](https://support.mural.co/s/article/add-icons) : grande bibliothèque, un mot-clé, un clic ajoute ou un glisser pose, puis taille et couleur. [Images, GIF et émojis](https://support.mural.co/s/article/add-images-to-your-mural), 26/01/2026 : un seul panneau, une seule recherche, des filtres « tout », « émojis », « GIF », « images » ; à l’ouverture, les émojis qu’on utilise le plus.

**État vu**, 1440 px. 81 icônes et 90 émojis, sans catégorie ni choix récents. Sur 26 mots courants cherchés dans Icônes, 9 ne donnent rien : banque, robot, hôpital, camion, argent, santé, femme, enfant, pizza. « Chat » donne une bulle et un chariot, pas l’animal. Émojis et images sont dans deux onglets, et la recherche n’existe que dans le premier.

## À livrer

1. **Icônes.** Les 2 140 dessins de la bibliothèque Lucide déjà installée, même trait que les actuels. Recherche en français, avec synonymes et sans accents, et par mot anglais. Avant toute recherche : les récentes, puis des catégories (personnes, bureau, argent, transports, lieux, santé, nature, technique, flèches, symboles…). Les 81 icônes actuelles gardent leur identifiant et leur nom.
2. **Émojis.** Les 1 932 émojis Unicode, avec leur nom et leurs mots-clés français, par groupes, choix récents en tête, couleur de peau au choix et mémorisée. Un émoji que le poste ne sait pas dessiner n’est pas proposé (drapeaux de pays sous Windows).
3. **Panneau Images.** Une recherche unique au-dessus des filtres « Tout », « Émojis », « Déjà sur ce tableau ». Pas d’onglet GIF ni photos : voir plus bas. Importer reste en tête.
4. **Couleur.** Le changement de couleur marche pour toutes les icônes, anciennes et nouvelles, seules ou en lot.
5. **Nettes à toute taille.** Une icône posée est une image de 192 px : agrandie, ou à 400 %, elle devient floue. Quand son dessin est connu, tracer le dessin au lieu de l’image, sur le tableau et dans les exports.
6. **Grande liste fluide.** Les lignes se dessinent en défilant ; première ouverture sous une seconde, clavier complet dans la grille.
7. **Licences.** Un fichier par source dans `public/licenses/`, lien depuis l’aide.

## Sources retenues

| Source | Contenu | Licence | Poids compressé |
|---|---|---|---|
| `lucide-react` 1.83.0, déjà installée | 2 140 icônes | ISC, une partie issue de Feather sous MIT | dessins 98 Ko |
| `lucide-static` 1.83.0, à la construction seulement | mots-clés anglais, tracés | ISC | 66 Ko |
| `emojibase-data` 18.0.0, à la construction seulement | noms, mots-clés et groupes français de 1 932 émojis | MIT ; noms issus d’Unicode CLDR, licence Unicode à citer | 45 Ko |

Poids mesurés le 22 décembre 2026. Aucun service extérieur, aucune clé. Écartées : OpenMoji, licence à partage identique ; Twemoji, dont les dessins demandent une attribution.

## Où dans le code

- Panneaux : `src/board-shell/IconsPanel.tsx`, `ImagesPanel.tsx`, `emojis.ts`, `PanelSearch.tsx`. Liste : `src/pictogram-labels.ts`, `src/pictograms.ts`.
- Une icône posée est une image PNG de 192 px à palette ; le serveur la reconnaît par une table de masques (`server/pictogram-masks.mjs`, 138 Ko pour 81 icônes). Étendue à 2 140, cette table pèserait environ 3,6 Mo : ne pas l’étendre.
- À la place : le navigateur dessine le masque depuis le tracé au moment de poser. Pour la couleur, `decodePictogram` (`server/pictogram-png.mjs`) accepte tout PNG au même en-tête et à la palette valide, et compare le masque avant et après. Le nom reste sur l’objet (`imageAlt`). Les masques déjà publiés ne changent pas d’un octet.
- L’ancien serveur refuse la couleur d’une icône nouvelle : drapeau dans `snapshot`. Sans lui, le panneau garde les 81 icônes.
- Netteté : l’objet ne change pas. Le navigateur compare le masque de l’image à celui du tracé qui porte le même nom ; en cas de doute, il garde l’image.
- Choix récents : dans le navigateur, par compte, comme les autres préférences de panneau.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Toute la bibliothèque Lucide | Tabler, Phosphor (MIT), Material Symbols (Apache 2.0) | Déjà installée, licence déjà citée, même trait que les icônes en place. Une seconde famille mélangerait les styles ; à revoir si des mots manquent encore. |
| Libellés français écrits par la sous-session | Libellés anglais seulement | L’interface est en français. Les mots anglais restent une aide à la recherche. |
| Émojis dessinés par le poste | Dessins fournis par un jeu tiers | C’est le cas aujourd’hui, sans licence ni poids en plus. L’image posée est la même pour tout le monde. |
| Pas d’icônes AWS, Azure ou Google Cloud | Les ajouter à Formes | Leurs conditions d’usage sont à lire par le propriétaire. Voir la section « compte, clé ou accord » du relevé. |
| Pas de GIF ni de photos | Les brancher | Fournisseurs à clé, avec conditions d’affichage. Même section. |

## Vérifier

- Les 26 mots de l’état vu, plus 100 mots courants d’atelier : au moins une icône juste pour neuf sur dix. Liste des mots sans résultat dans le compte rendu.
- Poser, glisser, recolorer, copier vers un autre tableau, exporter en PDF et en PNG, une icône ancienne et une nouvelle. Recharger.
- Icône agrandie à 600 px et zoom à 400 %, ancienne et nouvelle, recolorée, à l’écran et dans un PDF : contours nets, même forme que l’image.
- Refus côté serveur : PNG d’une autre taille, palette abîmée, masque changé en même temps que la couleur.
- Bascule : poser une icône nouvelle, revenir à la version précédente, l’objet s’affiche encore.
- Chromium, Firefox et WebKit : même rendu d’un émoji posé, polices absentes comprises.
- Panneau à 1440 et 390 px, clavier seul, lecteur d’écran sur la grille, écrans regardés. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
