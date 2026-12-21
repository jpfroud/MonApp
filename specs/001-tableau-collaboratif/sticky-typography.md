# Mettre en forme plusieurs post-it

Le [parcours de Mural](https://support.mural.co/s/article/Update-text-formatting) permet d’appliquer des options communes à plusieurs objets. La priorité de cette tranche est la sélection de post-it, en complément du fond et de la taille du texte.

## Critères d’acceptation

- ST1. De deux à 200 post-it compatibles, la barre de sélection propose les boutons de gras et d’italique. Un état mixte est annoncé et visible. Le bouton applique le style à tous, puis le retire quand tous le portent. Une mise en forme propre à une plage de texte garde la priorité.
- ST2. La barre et le clic droit donnent accès à l’alignement du texte, distinct de la disposition des objets. En cas d’alignements différents aucune option n’est cochée. Un choix déjà commun ne provoque aucune écriture.
- ST3. Chaque action forme un lot atomique. Un seul retour arrière restaure les valeurs initiales y compris les champs implicites. Rétablir rejoue l’action. Le texte, les liens, le croquis, le fond, les dimensions et les autres propriétés restent intacts.
- ST4. Même périmètre que les lots de taille. Un lecteur, une sélection incomplète ou verrouillée, un objet lié ou masqué, un client déconnecté et un ancien serveur ne proposent aucune écriture. Une position, une génération ou la propriété visée modifiée par un autre éditeur fait refuser le lot entier. Un rejeu identique est sans effet supplémentaire.
- ST5. Un changement entre l’appui et le relâchement du bouton de gras ou d’italique ne doit jamais inverser la demande. Le service vérifie que le groupe reste complet à l’écriture. Une demande refusée pour conflit reste refusée après retour à la valeur de départ.
- ST6. En mode de réduction des animations, la transition de visibilité de la barre ne doit pas faire perdre le focus aux contrôles. Saisir une taille puis valider avec Entrée applique la valeur aux notes sélectionnées.

## Plan technique et revue

Réutiliser le lot de formatage WebSocket, son historique et sa transaction SQLite. Annoncer la capacité additive `stickyTypographyBatches` dans le tableau. La garde de chaque opération transporte la révision, le nom de propriété et la valeur observée. Le serveur limite cette garde au gras, à l’italique et à l’alignement. Une seule propriété commune est permise par lot. La suppression d’une valeur implicite reste bornée aux champs validés dans cette commande. Les anciens clients reçoivent uniquement des mises à jour standard déjà utilisées par les styles visiteurs. Aucun nouveau droit, schéma ou service.

Le choix d’un lot plutôt que de commandes individuelles conserve le refus intégral et une seule action d’historique. Une plage enrichie ne doit jamais être réécrite pour modifier le style de la note. Les tests contrôlent le résultat par relecture du tableau et observent les messages diffusés.

## Tâches

- [x] ST3–ST4 · Valider et appliquer des lots homogènes avec protection contre la concurrence et les rejeux.
- [x] ST1–ST3 · Partager les boutons, conserver la sélection et intégrer les commandes dans l’historique.
- [x] ST1–ST4 · Tester les droits, les refus, le rendu des états mixtes et l’annulation dans trois navigateurs.
- [x] ST5–ST6 · Vérifier deux onglets, le refus sur un groupe devenu incomplet, le rejeu du conflit et le focus du champ de taille.

## Police de plusieurs post-it

- ST7. La barre d'une sélection homogène de deux à 200 post-it autorisés propose **Format du texte**, puis **Police**. Sans sérif, Sérif et Monospace s'appliquent au texte entier, avec « Mixte » si les familles des passages diffèrent. Les marques indépendantes, liens, listes, apparence, texte, géométrie et groupe des notes restent intacts. Le choix crée aussi les défauts de police d'une note vide, conservés à la saisie suivante.
- ST8. `stickyRichFontBatches=1` négocie une capacité distincte auprès d'un membre épinglé à son compte prenant en charge listes et liens. L'enveloppe `op-batch-sticky-rich-font` contient les opérations sans modification de propriété d'objet et la garde `stickyRichFont` avec la révision, le texte exact, les formats avant/après, les dimensions, positions, parents et groupes. Le serveur compare les formats canoniques privés de leur seule famille, les incarnations, la composition de la sélection, la réplication, le verrouillage, la session et les droits en transaction. Les ateliers privés, la présentation et les sous-groupes restent exclus. Le budget réversible est de 512 Kio.
- ST9. Les formats et l'empreinte du lot sont enregistrés atomiquement. Un conflit sur un élément refuse toute la commande. Annuler et rétablir échangent les formats complets, réactualisent la révision observée et conservent les valeurs implicites. Un ancien serveur continue à servir les réglages individuels et scalaires compatibles sans interpréter la commande groupée. Les clients riches reçoivent leurs projections de format et les autres lisent les scènes ordinaires. L'ancien contrat de police des nœuds conserve ses reçus exacts. Aucun schéma supplémentaire.

### Recette

- 17 tests produit et témoins exacts `55ff74e`, `b101c3d` et `c9f4ec7` dans `mind-map-style-selection.test.mjs`, sous Node 24.22.3. Les contrôles couvrent 200 notes, état implicite/texte vide, marques enrichies, refus de groupe incomplet, verrou, concurrence de format ou géométrie, atelier privé, lecteur, capacité absente, rétablissement exact, rejeu reçu et réutilisation refusée comme écriture individuelle après retour à un ancien serveur. Les anciens reçus de police des nœuds restent rejouables.
- 12 parcours navigateur ciblés sur Chromium, Firefox et WebKit dans `mind-map-style-selection.spec.mjs` couvrent le format collectif des notes et nœuds, le mixte, le clavier et le focus, la restauration exacte, l'édition de la note vide et le repli sans la nouvelle capacité. Les 6 parcours de régression de typographie scalaire des notes et nœuds passent aussi sur les trois moteurs. TypeScript et Vite compilent.
