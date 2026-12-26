# Lot 57 · Carte mentale et cellules, derniers gestes

**But.** Fermer les rangs 4, 5, 6 et 9 de la [comparaison d’usage](https://github.com/jpfroud/MonApp/blob/544bd85a2301d912e1625ef48988d746d773a5f0/docs/project/usage-compare.md). Tâche T72. Référence : [reference-mural.md](../reference-mural.md), sections 15 à 17.

1. **Carte mentale.** Le nœud se pose sous le pointeur, avec un texte d’attente sélectionné. Couleurs de branche et bout de flèche : ce qui ne dépend pas de l’option éteinte `CANEVIF_MIND_MAP_BRANCH_STYLES`, qui reste éteinte. Dire dans la fiche ce que l’option apporte de plus.
2. **Clic droit dans une cellule.** Un menu court, propre à la cellule, avec « Coller » ; les commandes de ligne et de colonne passent par leur poignée. Aucune commande ne disparaît : la fiche dit où elle est passée.
3. **Saisie dans un tableau dynamique.** Petite barre gras, italique, code, lien au-dessus de la cellule.
4. **Barre de vote.** Refermer l’écart décrit dans la comparaison, s’il est petit et sûr.

**Hors du lot.** Schéma SQLite, activation d’une option éteinte, copie d’un dessin ou d’un texte de Mural.

**Essais.** Clavier, 390 px, deux personnes, trois moteurs, retour à `63cd2828`.

## Résultat

**Carte mentale** (`0fd9eb7c`). L’outil arme un nœud qui suit le pointeur ; un clic le pose, Échap ou un autre outil annule. Il s’ouvre en saisie avec un texte d’attente teinté, « Sujet » ou « Idée », que la première lettre remplace. Au clavier, au téléphone et depuis « Plus d’outils », il se pose au centre. Chaque branche qui part du sujet prend l’une de huit couleurs, ses descendants la suivent, et chaque trait finit par une flèche au bord du nœud. Tout cela se calcule à l’affichage : rien n’est enregistré.

**Ce que l’option `CANEVIF_MIND_MAP_BRANCH_STYLES` apporte de plus** : choisir soi-même la couleur, l’épaisseur, le trait plein ou pointillé et les bouts d’une branche, réglages enregistrés et partagés. Un style choisi l’emporte sur la couleur automatique. Elle reste éteinte.

**Menu d’une cellule** (`c2981cb6`). Clic droit, ou Maj+F10 sur une cellule choisie. Où sont passées les commandes :

| Commande | Place |
|---|---|
| Ajouter un post-it dans la cellule (tableau simple), Copier la cellule, Coller, Vider, Fusionner, Défusionner | menu de la cellule |
| Insérer, dupliquer, masquer, réafficher, supprimer une ligne ; figer la première ligne | clic droit ou second clic sur la poignée de ligne ; aussi « Ligne › » |
| Les mêmes pour une colonne ; figer la première colonne | poignée de colonne ; aussi « Colonne › » |
| Figer jusqu’à cette cellule, Ne plus figer, Exporter en CSV, et toutes les commandes de l’objet (copier, dupliquer, ordre, verrou, supprimer…) | « Tableau › » |

« Coller » répartit une plage de tableur à partir de la cellule. Pendant la saisie, le menu du navigateur reste, pour la correction.

**Barre de saisie d’une cellule** (`136c7d01`). Dans un tableau dynamique : Gras, Italique, Code (police à chasse fixe), Ajouter un lien. Au-dessus de la cellule, en dessous pour l’en-tête. Alt+F10 y entre, Échap rend la cellule. À 390 px elle recule pour rester entière, boutons de 44 px au doigt.

**Barre de vote** (`f49bb366`). À 1440 px, une seule rangée dès que la personne a voté ; la consigne n’occupe la seconde qu’avant son premier vote. L’avertissement « À un ou deux votants… » reste au lancement, dans l’invitation, avant de terminer et dans les résultats ; il quitte la barre, sauf pour les lecteurs d’écran sur « Participer ».

## Contrôles

- Nouveaux essais `mind-map-placing`, `table-cell-menu`, `table-cell-text-bar` et `voting` adapté : verts sous Chromium, Firefox et WebKit. Deux personnes et 390 px compris.
- Parcours voisins des tableaux : verts, sous les trois moteurs pour `table-contents`, `table-tools`, `table-view`, `connector-cells`, `table-independent-duplicate` ; sous Chromium seul pour `dynamic-table`, `table-cells`, `table-cell-formats`, `typing-previews`, `table-cell-guard`, `table-paste-range`, `table-rich-cell`.
- Suite produit : 3 316 essais, 3 249 réussis, 0 échec, 67 ignorés. Les corrections de la relecture sont arrivées pendant ce passage : les 171 essais des fichiers qui touchent aux tableaux et à l’écran visiteur ont été rejoués après, tous réussis.
- Retour à `63cd2828`, par son code pris dans Git et non par son image Docker : tableau dynamique avec gras, italique, code et lien, et carte mentale relus à l’identique ; l’ancienne version y écrit ; remise à niveau sans perte.
- Relecture par un agent : rien de bloquant, cinq points importants. Quatre corrigés : Espace pendant la pose d’un nœud, adresse de lien perdue quand l’autre personne insère une ligne, copie d’une colonne masquée, collage dans une cellule fusionnée. Le cinquième est dans les limites. Corrigés aussi : outil armé pendant le mode privé, barre d’une cellule figée (non regardée à l’écran), menu de cellule d’un visiteur qui ne peut plus écrire.
- Regardé à 1440 et 390 px : menu de cellule, barre de saisie, barre de vote. Carte mentale à 1440 px seulement.

## Décisions prises en autonomie

- **Délai du vote laissé tel quel.** Le départ et la fin arrivent par une relecture toutes les deux à trois secondes. Prévenir aussitôt demande un message de plus dans le direct des membres et dans celui des visiteurs : pas « petit et sûr » avant la préversion.
- « Code » met toute la cellule en chasse fixe, et gras ou italique toute la cellule : la mise en forme de Canevif est par cellule. Un lien est l’adresse écrite dans la cellule, sans texte de remplacement.
- La carte mentale garde ses couleurs automatiques sans rien enregistrer, pour rester lisible par les versions précédentes.

## Limites

- Sur un réseau lent, écrire juste après Gras, Italique, Code ou Ctrl+B, avant que les colonnes du tableau tout juste choisi soient chargées, peut faire refuser la frappe : l’enregistrement en cours vide alors le brouillon. Lu dans le code, non reproduit ; cela existait déjà pour Ctrl+B. Frappe immédiate essayée sans ralentissement : rien de perdu.
- Un visiteur n’a ni « Copier la cellule » ni « Coller » dans le menu. Le clavier passe par la même saisie que chez un membre ; non essayé en visiteur.
- Un trait droit de carte mentale peut passer sous un nœud voisin. La couleur d’une branche peut changer si l’on supprime une branche sœur, et deux branches créées au même instant peuvent différer d’un écran à l’autre jusqu’au rechargement.
- À 390 px, la barre de vote garde ses commandes sous le texte.
