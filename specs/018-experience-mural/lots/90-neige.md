# Lot 90 · T111 — Une vraie neige, qui tombe dans le tableau

**But.** Retour du propriétaire sur la 1.0.0, 26 décembre 2026 : « La neige est beaucoup mieux sur Mural […] On dirait des gouttes d’eau plutôt, et quand on se déplace, ce n’est pas réaliste […] ça remonte bizarrement. »

**Cause.** 42 ronds cerclés de bleu, animés en CSS et accrochés à l’écran : ils restaient en place quand le tableau bougeait.

## Résultat

- Six dessins à nous : étoile fine, étoile à fourches, pétales, fougère, plaque hexagonale, cœur à losanges. Aucun contour. Un seul bleu gris très pâle, à opacité variée : il se voit sur un fond clair et paraît blanc cassé sur un post-it ou un fond sombre.
- Environ 200 flocons sur un écran de 1920 × 910, de 5 à 30 px, beaucoup de petits. Les plus petits sont de simples étoiles, pour ne pas redevenir des points. Chute, balancement et rotation propres à chacun, 30 px par seconde environ.
- La neige se déplace avec le tableau, dans la même image. Ce qui sort par un bord revient par l’autre.
- Au zoom, chaque flocon garde sa place parmi les objets et grossit à peine (de 0,75 à 1,25 fois). La neige qui manque paraît en douceur, celle qui est en trop s’efface.
- Toujours pour soi seul, coupée par « animations réduites », absente de l’impression, transparente au pointeur. Elle passe maintenant **sous** la barre de l’objet choisi : la limite notée au [lot 49](49-menu-et-reglages-du-tableau.md) est levée.

| Fond clair | Fond sombre |
|---|---|
| ![Neige sur un tableau clair, contenu inventé](90-neige/clair.png) | ![Neige sur un tableau sombre, contenu inventé](90-neige/nuit.png) |

**Code.** `src/snow/` : `snowfall.ts` (places et mouvement, calculs purs), `flake-shapes.ts` (planche de dessins), `Snow.tsx` (canevas et boucle). `src/Canvas.tsx` donne sa vue à chaque dessin (`snow.current?.follow(camera)`).

## Mesures

| | Référence | Canevif |
|---|---|---|
| Flocons visibles, 1920 × 910 | environ 200 | de 160 à 245 selon l’essai |
| Chute médiane | de l’ordre de 30 px/s | de 25 à 38 px/s |
| Tableau déplacé | neige à 1 à 3 px près | moins de 2,5 px d’écart entre deux images, sous les trois moteurs |

Fluidité sous Chromium **sans carte graphique**, 1 000 post-it, déplacement continu, images par seconde :

| | Neige éteinte | Allumée, au repos | Allumée, en déplacement |
|---|---|---|---|
| Avant, deux passes | 52,8 et 60 | 60 et 60 | 59,8 et 60 |
| Après, deux passes | 59,8 et 60 | 60 et 60 | 59,2 et 54,8 |

La première colonne est aussi prise en déplacement. Allumée, la neige ajoute environ 0,4 ms de calcul par image. Éteinte, elle n’ajoute aucune image : la boucle n’existe pas. Sans carte graphique, quelques images peuvent donc manquer pendant un déplacement neige allumée.

## Contrôles

- `tests/product/snowfall.test.mjs`, 6 essais : déplacement exact, zoom, grand saut, long trajet, cadrage rapide sans paquet, une heure de chute, fenêtre redimensionnée.
- `tests/browser/snow.spec.mjs`, 4 parcours sous les trois moteurs : suivi du tableau, image par image contre un objet, zoom, arrêt. Le parcours du [lot 49](49-menu-et-reglages-du-tableau.md) regardait 42 éléments animés ; il regarde maintenant que l’image peinte change.
- Suite produit : 3 943 essais, 3 880 réussis, 58 ignorés, 5 écarts attendus et déjà connus. Jouée avant la dernière retouche du zoom et avant la fusion du lot 88.
- Captures regardées à 1920, 1440 et 390 px, sur fonds clair, blanc, rose et nuit ; déplacement et zoom filmés image par image.
- Relecture indépendante : rien de bloquant. Corrigés : paquet de flocons au dézoom rapide, essai aveugle à ce défaut, suivi non essayé pendant le geste, bord vide sur un très grand écran. Les corrections n’ont pas été relues.

## Décisions prises en autonomie

| Décision | Autre option | Raison | Pour revenir |
|---|---|---|---|
| Au zoom, la place suit le tableau, la taille presque pas | Grossir comme les objets | Ni géants à 400 %, ni poussière à 5 % | `flakeZoom` |
| Un seul bleu gris pour tous les fonds | Une couleur par fond | Se lit sur clair, sombre et post-it | `ink`, `flake-shapes.ts` |
| La neige passe devant les pastilles de commentaire et les curseurs | Derrière | Ils sont dans le tableau, comme avant ce lot ; le clic les atteint | Ordre des couches de `src/canvas.css` |
| Deux points par pixel au plus | Finesse de l’écran | Au-delà, rien ne se voit et chaque image coûte plus | `measure`, `Snow.tsx` |

## Ce qui n’est pas prouvé

- La fluidité sur un vrai ordinateur, avec carte graphique, et sur un téléphone.
- Le comportement de Mural au zoom n’a pas été mesuré : le nôtre est un choix.
- L’arrêt onglet caché vient du navigateur, qui n’appelle plus la boucle ; aucun essai ne le joue.
- Les exports ne lisent pas ce canevas ; aucun essai ne le vérifie.
