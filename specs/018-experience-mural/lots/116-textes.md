# Lot 116 · T143 — Écrire, mettre en forme, coller et étiqueter

**But.** Version 1.0.5 : corriger ce que les enquêtes A, D, H et K ont relevé sur `7ae1d12c`. **État.** Première livraison faite ; le reste est dans « Reprise ».

## Corrigé

| Défaut | Maintenant |
|---|---|
| Objet verrouillé ou supprimé pendant la frappe (A66, A67, A83, D36) | Le texte revient aussitôt, avec la suite de la phrase |
| Deux textes réunis se collent (A69) | Une espace les sépare |
| Étiquette que l’autre vient de renommer (A27) | Refus expliqué, si le nouveau nom est déjà arrivé |
| Ctrl+Z lettre par lettre (H94) | Un mot à la fois dans tous les champs du tableau |
| Ctrl+Entrée, clic ou deux Échap juste après Tab (A51, A16) | Le second texte s’écrit, puis rien ne reste choisi |
| Puces : Retour arrière, 64e ligne, gras avant « - » (A73, A32, A31) | La puce s’ôte ; la suite s’écrit hors liste, avec un message ; le gras reste |
| Mots coupés (K75), dernière ligne rognée (A62), fondu (A40), guillemets (A63), thaï et tiret conditionnel (A37, A38) | Le texte rétrécit d’abord ; les autres coupes suivent les mots |
| Étiquettes (K78, A9, A10, A11, A48) | Chacune a sa puce ; émojis entiers ; plus de doublon invisible ; couleur choisie appliquée et dite ; la recherche suit le nouveau nom |
| Collage (A17, A57, A78, A18, A46, A47, A41, A55) | Puces ôtées s’il le faut, texte tel qu’il est écrit, niveaux gardés, signes de code gardés, image posée après la saisie, message en français |
| Long document (K2) | Au-delà de cent paragraphes ou d’un paragraphe trop long, il se colle en plusieurs textes d’environ 1 500 caractères, annulés d’un coup ; la fenêtre dit combien |
| « Ranger en grille » mélange une rangée posée à la main (A19, K54) | Même ordre de lecture que les zones |
| Couleur et forme d’un post-it voisin (K60) | Reprises jusqu’à une note et demie de distance ; une note presque touchée seulement, d’une zone à l’autre |
| Recherche (A35, A21, A22), nom de modèle (A39), clavier russe (A36) | Corrigés |

Essais : `writing-and-tags` (produit et navigateur), `writing-together`, `typing-together:347`, et pour le complément `external-board-paste`, `arrange`, `sticky-proximity` et `visitor-text`. Ceux des lignes ci-dessus échouent sur la branche sans le lot. Le premier correctif d’A31 ne marchait pas : son essai l’a montré, il est refait.

## Non reproduits, ou déjà corrigés

- A74 : une mise en forme par le serveur pendant la frappe, une fois sous Chromium, sans perte. L’enquête la voyait par intermittence : non exclu.
- D44, moitié « Tab entre post-it », et D46 : le code les traite déjà. Lu, pas rejoué.

## Décisions prises en autonomie

- **Mot courant** : 25 lettres au plus. Il rétrécit jusqu’à 9 unités sur un post-it et 7 px dans une forme, puis se coupe. Une adresse se coupe toujours. Revenir : `isCommonWord`, `src/word-breaks.ts`.
- **Trait d’union** : la ligne peut se couper après lui, comme dans un navigateur ; sans cela « pourrions-nous » rétrécissait trop dans un modèle livré.
- **Étiquettes sans couleur** : une puce chacune au lieu d’un bandeau « premier nom, +N ».
- **`__mot__`** : un seul mot en minuscules ASCII garde ses signes ; `__Deux mots__` devient gras.
- **Clic pendant l’attente** : il finit le texte, et ne fait que cela.
- **Quatre niveaux de liste** : toujours refusés, avec le message exact ; une liste décalée d’un bloc est acceptée.
- **Essais modifiés** : liste décalée, puce au milieu d’un mot, bandeau d’étiquettes et couleur d’une étiquette connue, rayon du voisin et rangement en grille d’objets inégaux décrivaient l’ancien comportement.

## Contrôles

- Relecture indépendante : un important et huit mineurs, tous corrigés.
- Seconde relecture, limitée à K2, K54 et K60 : un bloquant ancien (un visiteur ne pouvait pas coller un texte avec un lien), cinq importants et trois mineurs. Tous corrigés sauf un mineur : dans un long document réparti, un titre garde son gras mais pas sa taille. Ces dernières corrections n’ont pas été relues.
- `writing-together` : neuf sur neuf sous les trois moteurs, après ces corrections.
- Après fusion de la branche : 19 fichiers de parcours sous Chromium (204 verts, un essai de l’ancien comportement, adapté) ; 134 fichiers produit, un échec corrigé (`template-reading`), puis les fichiers touchés rejoués, verts.
- `canvas-sticky-text-scale:57`, WebKit : un échec dans une passe chargée ; ensuite vingt sur vingt avec le lot, vingt sur vingt sur `6251081a`. Cause non établie.
- Fusion de la 1.0.4 : les textes rendus passent tous par `returnText`, la mécanique du lot 123. Firefox a montré un défaut du lot, corrigé : une lettre composée effaçait la saisie d’une carte, d’une flèche ou d’un titre (`unsaved-writing`). Ensuite, vingt et un fichiers voisins sous Firefox et WebKit, tous verts.
- Huit étiquettes longues sur des post-it de 72 à 180 unités, à 1440 et 390 px, avant et après : même taille et même place du texte, première étiquette raccourcie puis « +7 », comme avant.
- Post-it, étiquettes et formes regardés à 1440 et 390 px. Ce regard a trouvé un « « » resté seul en fin de ligne ; corrigé, avec son essai.

## Reprise

- À plusieurs : D49, D52, D47, D24, D44 pour les cartes mentales.
- Frappe : A30, A53 (un objet texte vide bloque encore l’export PowerPoint modifiable), A70, A72.
- Tailles et collage : A58, A13, D8. K2 : un document de plus de 100 lignes ne se colle toujours pas en post-it, et 256 Ko reste la limite.
- Exports : A54, A71, A81. Claviers et langues : A42, A23, A44, A64, A85, A86.
- Écriture de droite à gauche (A3, A4, A14) : ordre par ligne dans `visitRichCanvasText`, puis curseur et sélection, puis exports. Lot à part.
