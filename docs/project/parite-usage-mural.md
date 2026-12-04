# Parité d’usage avec Mural

La recette de création et de manipulation sur le canevas est prioritaire. Les références Mural servent à identifier les choix disponibles et le nombre d’étapes pour les utiliser. L’interface de Canevif garde sa propre identité. Les critères de charge et d’installation du projet restent des conditions de livraison.

## Parcours prioritaire · Post-it et objets du canevas

| Parcours | Comportement à prouver dans Canevif |
|---|---|
| Créer et écrire | Un double-clic crée une note et place le curseur de texte. La taille automatique profite des dimensions de la note et le texte est centré par défaut. La saisie, le rendu confirmé et les exports utilisent la même logique d’ajustement. Cas de référence · « C’est quand même pas mal », texte plus long, zoom et note portant une taille explicite. |
| Redimensionner | La souris annonce la direction de l’ajustement en survolant les prises d’une note sélectionnée. Les bords et les coins suivent le même cycle que les autres gestes de sélection. Une fois la taille confirmée, le prochain double-clic crée une note de ces dimensions pour ce compte sur ce tableau. Une annulation et les gestes d’un autre participant ne modifient pas cette préférence. |
| Agir au clic droit | Le menu d’objet permet de couper, copier, coller et dupliquer, d’agir sur le verrou et l’ordre des calques, de déplacer, de commenter, de gérer le lien et de supprimer selon les droits et le type d’objet. Les cibles indisponibles n’exposent aucune écriture. Le choix reste utilisable au clavier et dans un petit espace. |
| Agir dans la sélection | Les actions de couleur, verrouillage, déplacement et changement de taille du texte restent à portée de la sélection. Le mode automatique est explicite et réversible. L’action Déplacer agit sur l’objet sélectionné. Les commandes de lien se distinguent du lien sur une sélection de texte. |
| Mettre en forme | Choisir une famille locale, appliquer gras, italique, soulignement et barré sur les surfaces compatibles. Choisir la couleur du texte et son alignement. Créer et continuer des listes à puces ou numérotées, imbriquées jusqu’à trois niveaux, et gérer un lien sur une portion de texte. La disponibilité dépend du type d’objet. Vérifier la copie, les exports, la collaboration et l’historique des modifications. |

Le report de dimensions après redimensionnement vient de la recette utilisateur. La documentation publique décrit les prises de redimensionnement et le retour à la taille par défaut. Les essais Canevif vérifient séparément le report de dimensions. [Redimensionnement des post-it](https://support.mural.co/s/article/Customize-sticky-notes)

La référence distingue les commandes de sélection des commandes contextuelles. Elle décrit les tailles directes, les styles et les listes, ainsi que le lien d’objet et le lien posé sur du texte. [Menus d’objet](https://support.mural.co/s/article/using-mural-on-an-interactive-display) · [Mise en forme](https://support.mural.co/s/article/Update-text-formatting) · [Lien d’objet](https://support.mural.co/s/article/link-an-object) · [Lien sur du texte](https://support.mural.co/s/article/Hyperlink-text) · [Familles de caractères](https://learning.mural.co/lessons/add-titles-and-text-boxes)

## Recette de parité

Vérifier le parcours complet avec souris, clavier et tactile sur les moteurs pris en charge. Comparer les contrôles réellement accessibles depuis la sélection avec ceux décrits dans la documentation. Pour chaque famille d’objets, relever les actions acceptées par un éditeur, un lecteur, un objet verrouillé et un tableau partagé. Vérifier les résultats confirmés après rechargement et depuis une seconde session. Conserver les liens vers les tests et les lacunes dans l’inventaire global. [Périmètre global](feature-parity.md)
