# Lot 21 · Écrire sans réfléchir

**But.** Cliquer, taper, et que le texte s’écrive là où on l’attend, sans jamais se perdre. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. **À lancer en premier** parmi les nouveaux lots : c’est l’écart qui se voit dès la première minute.

**Zone.** La saisie de texte dans `src/Canvas.tsx` et `shortcuts` dans `src/App.tsx`. En parallèle de tous les lots sauf 29, qui touche les mêmes gestionnaires d’événements.

**Référence publique.** [Formes](https://support.mural.co/s/article/working-with-shapes) et [Texte](https://support.mural.co/s/article/add-text-to-your-canvas) : on clique et on écrit. [Notes de 2025](https://www.mural.co/blog/product-release-notes-2025) : frappe dans un objet sélectionné (16/09) ; un clic place le curseur, deux prennent le mot, trois tout le texte (22/07) ; texte enregistré pendant la frappe (14/04). [Zones](https://support.mural.co/s/article/create-a-new-area) : le nom se tape aussitôt. [Post-it](https://support.mural.co/s/article/add-a-sticky-note) : double-clic puis Tab ajoute une note. [Raccourcis](https://support.mural.co/s/article/keyboard-shortcuts) : les seules lettres sans modificateur sont D, H, Z et X, plus C d’après les notes.

**État vu**, 1440 px.

- Post-it, rectangle, carré ou cercle sélectionné, on tape « note » : rien ne s’écrit, l’outil passe à la main, au texte, puis à la gomme. Après avoir posé un carré, « Dans la forme » a créé un post-it parasite contenant « la forme ».
- Zone neuve, par clic ou par glisser : même effet, le titre reste « Zone ». Un tableau neuf n’accepte pas non plus la frappe.
- Un clic sur un texte déjà choisi ne fait rien. Un double-clic l’ouvre avec tout le texte sélectionné : la frappe suivante l’efface.
- Quatre secondes de frappe dans une note, puis un rechargement : l’ancien texte est revenu.
- Double-clic sur un post-it déjà écrit, puis Tab : le focus part vers la barre d’outils, aucune note n’est ajoutée. Tab sur la première ligne d’une liste : le curseur quitte le texte et la suite de la frappe lance des raccourcis.

## À livrer

1. **Taper écrit.** Un seul objet qui porte du texte est sélectionné, déverrouillé, avec le droit de modifier : le premier caractère ouvre la saisie et s’ajoute au bout du texte. Post-it, forme, texte, titre, nœud de carte mentale ; pour une zone, son titre. Lettres accentuées, touches mortes (« ê », « ë »), chiffres, ponctuation et caractères AltGr compris. Une seule annulation rend le texte d’avant. Espace, Entrée, Suppr, Échap et flèches gardent leur rôle ; sur un nœud de carte mentale, le lot 24 changera Entrée et Tab.
2. **Aussitôt posé, aussitôt écrit.** Une forme, une zone ou un tableau qu’on vient de poser prend la frappe sans autre clic. Zone : le nom proposé est remplacé dès la première lettre. Tableau : la première cellule reçoit le texte, et le tableau arrive **vide**. Aujourd’hui il est rempli « Nom, Statut, Responsable » : la frappe donnerait « NomOrdre ».
3. **Les lettres ne changent d’outil que si rien n’est sélectionné.** Avec une sélection, V, N, T, R, O, L, P, F, E, `/`, `0` et `,` ne font plus rien, sauf écrire dans le cas 1. Même règle pour D, H et C maintenus. `+` et `-` gardent le zoom, comme chez Mural.
4. **Cliquer place le curseur.** Premier clic : l’objet est choisi. Clic suivant sur son texte : la saisie s’ouvre, curseur à l’endroit cliqué. Double-clic : le mot est sélectionné. Triple clic : tout le texte. Entrée ouvre avec le curseur au bout.
5. **Rien ne se perd.** Le texte part au serveur après deux secondes sans frappe, et au moins toutes les dix secondes ; les autres le voient avancer. Toute la saisie reste une seule annulation. Hors ligne, il repart à la reconnexion.
6. **Tab.** Après un double-clic sur un post-it, il ajoute la note suivante sans changer le texte ouvert. Dans une liste, un retrait impossible ne fait rien ; le curseur reste dans le texte.

## Où dans le code

- Cause du point 1 : `shortcuts` (`src/App.tsx`, vers 11 464) cherche la lettre dans `commandTools` même quand un objet est sélectionné. Le retour anticipé se place là, et avant `c`, `d`, `n` dans `onKeyboard` (`src/Canvas.tsx`, vers 7 443).
- Ouvrir la saisie : `beginEditing` (`src/Canvas.tsx`, 5 280) sur `keydown`, éditeur monté et focalisé dans le même appel, sans annuler l’événement : le navigateur écrit alors lui-même le caractère, touches mortes et saisie composée comprises. **Essayé le 22 décembre 2026 sous Chromium**, dans une page à part : la lettre reste si le champ prend le focus dans l’événement même, elle se perd s’il attend l’image suivante ; « ê » passe aussi. L’éditeur doit donc être monté de façon synchrone (`flushSync`), ou déjà présent et caché. À refaire sous Firefox et WebKit ; sinon passer le caractère à l’éditeur.
- Curseur : l’ouverture appelle toujours `textarea.select()` (4 141). `clickedText` (1 607) sait déjà traduire un, deux ou trois clics en passage ; il ne sert qu’une fois la saisie ouverte.
- Enregistrer : aujourd’hui `stopEditing` (5 721) envoie tout à la fin. Il faut envoyer sans fermer, mettre à jour la version attendue après chaque accusé, et réunir les envois en une annulation.
- Tab : 8 183 à 8 205.
- Texte d’exemple : `parseTableText` (`server/table-text.mjs`, 19) le rend pour tout tableau sans texte. Écrire des lignes vides à la création ; les tableaux déjà posés ne changent pas.
- Une centaine d’appuis sur une lettre seule dans `tests/browser` : ajouter Échap avant la lettre quand le test garde une sélection. Ne supprimer aucun test.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| La frappe s’ajoute au bout du texte | Remplacer tout le texte | L’aide ne le précise pas pour un objet déjà rempli. Ajouter ne détruit rien. |
| Il faut un premier clic pour choisir l’objet, un second pour écrire | Écrire dès le premier clic | La note ne dit pas lequel. Un premier clic qui ouvrirait la saisie empêcherait de déplacer et de mettre en forme. |
| Garder les lettres quand rien n’est sélectionné | Les supprimer, comme chez Mural | Elles ne gênent plus aucun geste de Mural et servent déjà ici. |
| D, H et C écrivent aussi quand un objet est sélectionné | Leur garder la priorité | Une lettre qui n’écrirait pas au milieu d’un mot serait le même défaut. Échap libère l’objet, et la barre garde ces outils. |
| Enregistrer sur le serveur pendant la frappe | Brouillon dans le navigateur | Les autres voient le texte avancer, et une panne du poste ne coûte que deux secondes. |

## Vérifier

- Taper « Écoute à 100 %, ça marche ? » sur chaque type d’objet sélectionné, vide puis rempli, puis « ê », « ñ », « @ », « € ». Saisie composée simulée par `Input.imeSetComposition`. Annuler une fois.
- Objet verrouillé, lecteur, commentateur, manche privée, objet que quelqu’un d’autre est en train d’écrire : rien ne s’écrit et aucun outil ne change.
- Clics : début, milieu et fin de ligne, texte pivoté, texte réduit automatiquement, zoom de 25 à 400 %, liste, lien. Déplacer un objet déjà choisi ne doit pas ouvrir la saisie.
- Enregistrement : rechargement, fermeture d’onglet, coupure du réseau, deux personnes dans la même note, objet supprimé ou verrouillé pendant la frappe, manche privée. Rien ne se duplique, rien n’est public trop tôt. Nombre d’envois mesuré avec dix personnes qui tapent.
- Visiteur : mêmes gestes sur ce qu’il a le droit de modifier.
- Les tests existants du laser, du connecteur temporaire et du stylo restent verts. Écrans regardés. Relecture par `enterprise-reviewer`.

**Résultat.** À remplir par la sous-session.
