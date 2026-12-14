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
