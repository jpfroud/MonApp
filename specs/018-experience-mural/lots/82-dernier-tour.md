# Lot 82 · T97 — Dernier tour des écarts

**But.** Reprendre ce qui restait à portée avant la onzième préversion. Règle du propriétaire : « dès que je vais voir une façon de faire trop différente de ce que mural offre, ça voudra dire que tu as mal fait ton travail. »

## Résultat

| Point | Ce qui change |
|---|---|
| Visiteur contributeur : étirer | Il tire le coin d'une sélection de plusieurs objets, comme un membre. Le serveur refuse un tracé qui serait déformé, et non agrandi |
| Visiteur : chercher | `Ctrl+F` et « Rechercher » cherchent dans les seuls objets qu'il a déjà reçus ; un objet rendu invisible n'y paraît pas |
| `Ctrl+D` répété sur le même original | La seconde copie se pose un pas plus loin |
| PDF exporté | Le texte se cherche et se copie. Ce qu'un objet recouvre, qu'une zone coupe ou qui passe au bord de la page n'y est pas écrit |
| Frappe d'un collègue | Son gras, ses couleurs et ses listes se voient pendant qu'il écrit |
| Cloche | Un groupe « 30 derniers jours », comme Mural |
| Téléphone | Boutons des barres à 44 px de haut ; le point de connexion n'est plus coupé en deux |
| Relevé des écarts | Relu ligne à ligne dans le code : ce qui reste est en tête de [`ecarts-mural.md`](../../../docs/interne/ecarts-fonctionnels.md) |

**Pas construit : les voix d'un vote sur l'image et le PDF.** Les pages d'aide « [Voting sessions](https://support.mural.co/s/article/voting-sessions) » et « [Export and download](https://support.mural.co/s/article/export-and-download-your-mural-s-content) » n'en disent rien. Le CSV donne déjà les nombres. À regarder devant Mural.

## Décisions prises en autonomie

1. Le texte d'un PDF est invisible, posé sur la même image qu'avant : l'aspect ne change pas.
2. Dans le doute, un texte n'est pas écrit dans le PDF plutôt que d'y révéler un contenu caché.
3. L'adresse d'un lien en cours de frappe n'est pas envoyée : l'autre page montre le mot souligné.
4. Une mise en forme trop longue pour un message est laissée de côté ; le texte, lui, passe toujours.
5. Rien ne change dans la base. Une page ou un serveur d'avant ignore la mise en forme de la frappe.

## Limites

- Un PDF de toutes les zones, réservé à qui peut déjà les lire, montre le contenu d'une étape encore couverte pour les autres. L'image le faisait déjà ; le texte suit.
- Frappe dans une cellule : le texte se voit, sans sa mise en forme.

- Un visiteur étire 200 objets au plus d'un geste, contenu des zones compris, comme un membre.
- Un très grand dessin, vers 11 000 points, peut dépasser la taille d'un envoi de visiteur : le refus est affiché. Estimé, non mesuré.
- La recherche d'un visiteur trouve aussi un texte alternatif ou un titre de zone masqué, comme celle d'un membre ; sa page les avait déjà reçus.

## Contrôles

- Deux relectures indépendantes, sécurité et code. Corrigés avec leur essai : tracé réécrit en plusieurs étirements, texte caché par un surlignage ou une ligne épaisse mais copiable dans le PDF, objet collé au bord qui quittait sa zone, style d'un collègue masqué par un champ ouvert, long texte invisible aux visiteurs.
- Journée d'usage à deux navigateurs, 1440 × 900 et 390 × 844 : créer à la suite, écrire, grouper, dupliquer, chercher, commenter, minuter, écrire au téléphone. Aucun autre écart trouvé.
- Aucun appareil réel. Safari et Firefox : moteurs d'essai seulement.

## Réservé au propriétaire

Visiteurs qui écrivent en mode privé, leurs réactions, modèles et panneau des commentaires ; SVG gardé vectoriel ; contenus lus sur d'autres sites ; courriels ; GIF et photos ; intégrations ; appels.
