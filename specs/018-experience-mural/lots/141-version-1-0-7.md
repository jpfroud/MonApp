# Lot 141 · T164 — Préparer la 1.0.7

**But.** Relire ensemble les lots 139 et 140, corriger, éprouver, puis geler avec la rigueur de la [1.0.6](138-version-1-0-6.md). La fusion et le bouton restent au pilotage et au propriétaire.

**Règle d’arrêt.** Bloque un défaut nouveau par rapport à la 1.0.6, ou une perte par un geste ordinaire. Le reste va dans les limites connues.

## Relecture de l’ensemble

Deux agents neufs, en lecture seule : la réunion de deux textes, puis les rencontres des lots 139 et 140. **Deux bloquants**, tous deux dans la réunion des textes, reproduits puis corrigés.

| Corrigé, nouveau depuis la 1.0.6 | Essai rouge sans le correctif |
|---|---|
| **Bloquant.** Cellule dont la ligne est supprimée, doublée ou remplacée pendant la frappe : le texte se réunissait dans la ligne d’une autre personne. Il ne se réunit que si la ligne est prouvée, membres et visiteurs | `rich-together`, `merge-cell.test` |
| **Bloquant.** Mot corrigé pendant qu’un premier envoi tarde : « Idées de jiun de juin ». L’ancien envoi se règle d’abord, sous son numéro ; chacun garde son étape d’annulation | `rich-together` |
| Deux ajouts à la même place : le gras, la couleur ou le lien de l’un prenait les mots de l’autre. Chaque caractère garde maintenant son auteur, cellules comprises | `rich-text-merge.test`, dont 3 000 tirages, et `rich-together` |
| Deux lignes à puce ajoutées à la fin : une puce se perdait ; ligne insérée avant une puce : la puce changeait de ligne | `rich-text-merge.test` |
| Réponse perdue après un texte écrit sans liaison : le renvoi retirait le gras posé par l’autre | `rich-together` |
| Sous-groupe à navigation limitée ou présentation du tableau : un texte mis en forme était retenu sans rien dire. Il revient aussitôt, comme en 1.0.6 | `rich-together`, en sous-groupe |
| Fin d’une ligne complétée pendant que l’autre en ajoute une dessous : l’ajout allait sur la mauvaise ligne | `text-edit-merge.test` |
| Mise à jour pod par pod : l’annulation d’une grande copie, reçue par un serveur 1.0.6, sortait de l’historique. Elle reste, pour un second essai | `large-selection` |

Seconde relecture, un agent neuf, sur ces corrections : **aucun bloquant**. Un important, apporté par elles et jamais publié : une forme neuve écrite, puis vidée sans liaison après une réponse perdue, gardait son ancien texte. Corrigé (`rich-together`, rouge sans le correctif). `rich-together` et `large-selection` : 87 verts sur 87 sous les trois moteurs ; 44 parcours voisins sous Chromium, 442 sur 442.

### Laissé, sans perte

- Texte enregistré dont la réponse s’est perdue, page fermée aussitôt, puis mot remplacé par quelqu’un avant la réouverture : le mot d’origine revient à côté du nouveau.
- Texte enregistré, puis changé par quelqu’un avant sa réponse : il n’a pas d’étape d’annulation.
- Deux envois de suite sans réponse, puis l’objet verrouillé par quelqu’un et déverrouillé : un mot corrigé peut encore se doubler.
- Cellule réunie à la reprise d’un refus : l’avis de réunion précède d’un instant la réponse du serveur.
- Deux lignes pareilles hors de la cellule écrite, ou une autre cellule de la même ligne changée au même moment : pas de réunion, le texte revient à son auteur, comme en 1.0.6.
- Mise à jour pod par pod : rétablir la copie d’un tableau de cellules annulée en 1.0.7 peut être refusé par un pod encore en 1.0.6.
