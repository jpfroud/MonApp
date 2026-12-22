# Lot 42 · Texte des autres visible pendant la frappe

**But.** À plusieurs, voir une idée s’écrire au lieu de la voir surgir à la fin, et ne jamais effacer les mots d’un autre. Demandé par la session parente le 22 décembre 2026 ; le lot 20 laisse ce sujet de côté. Lignes « 42 » du [relevé](../../../docs/project/ecarts-mural.md). **Le point 1 se lance seul, juste après le lot 20** : il corrige une perte de texte. La suite après le lot 24 et le point 1 du lot 30.

**Zone de l’interface.** Tout texte du tableau, vu par les autres. **Ce qui se voit le plus** : pendant qu’une personne écrit, sa note reste vide chez les autres, et rien ne dit que quelqu’un écrit.

**Référence publique.** L’aide de Mural ne décrit pas ce que voient les autres pendant la frappe. Seul indice, [note du 17/03/2026](https://www.mural.co/blog/product-release-notes) : un objet en cours d’écriture devient privé dès que le mode privé démarre, donc il était montré avant. Le propriétaire, qui connaît Mural, confirmera à la recette.

1. **Deux personnes dans le même texte**, en premier. Aujourd’hui, sur un post-it ou un texte, la dernière qui ferme efface les mots de l’autre sans message ; sur une forme, sa saisie est refusée et disparaît. Garder les deux textes quand les ajouts se réunissent sans ambiguïté, le premier enregistré d’abord. Sinon, laisser le champ ouvert avec « Copier mon texte ».
2. **Le texte apparaît chez les autres pendant la frappe**, une demi-seconde après au plus : post-it, texte, forme et nœud, neufs ou déjà remplis. La taille des lettres et celle du texte libre suivent.
3. **Qui écrit** : un contour et le nom de la personne, dans la couleur de son curseur. Une seconde personne peut écrire au même endroit ; elle voit ce nom avant de commencer.
4. **Fin de la frappe** : le texte enregistré remplace l’aperçu sans saut. Saisie abandonnée, page fermée, droit retiré : l’aperçu part aussitôt. Réseau coupé : après cinq secondes.
5. **Mode privé** : au lancement, tous les aperçus disparaissent et le serveur refuse les suivants, même partis avant. Aucun texte ni nom ne passe tant que la manche dure.
6. **Ensuite** : cellules de tableau, titres de zone, libellés de liaison, puis le visiteur, par sa propre vue filtrée.

**L’aperçu n’est jamais une modification.** Il ne va ni dans la base, ni dans l’historique, les versions, le journal, la recherche, les exports ou les notifications. Une saisie reste une seule annulation. Copier ou dupliquer la note prend le texte enregistré.

**Charge.** Au plus quatre envois par seconde et par personne ; au-delà de 2 000 caractères, un seul. Le serveur garde le dernier état de chacun et saute un envoi à qui reçoit lentement. Mesurer avant et après avec `scripts/load.mjs` : 120 personnes dont 30 qui écrivent, sans ralentir les modifications enregistrées de plus de 10 %.

**Dans le code.** 1 : `stopEditing` (`src/Canvas.tsx`, 5 721) n’envoie `expectedText` que pour les formes, lignes et cartes (`guarded`) ; `856a63a` le contrôle déjà. Garder le champ jusqu’à la réponse, comme le fait le texte mis en forme. Le message de `text_changed` (`server/store.mjs`, 170) parle d’une « recherche » : le réécrire. `src/document-edit-merge.ts` compare bloc par bloc et ne suffit pas. 2 à 5 : prendre pour modèle `server/cursor-chat.mjs`, déjà borné et vidé aux bons moments dans `server/live.mjs` (départ 458, envoi 1 003, mode privé 2 044, droit retiré 2 115). Envoi depuis `updateEdit` (`src/Canvas.tsx`, 5 479). Drapeau dans `snapshot`, aucune donnée nouvelle.

**Décisions prises en autonomie.**
- Un aperçu passager. Écarté : enregistrer toutes les secondes. Chaque pause entrerait dans l’historique et les versions, et le mode privé arriverait trop tard.
- Le texte sans sa mise en forme ni le curseur de saisie. Écarté : tout montrer. Le gras apparaît à la fin ; l’envoi reste petit.
- Aucun verrou sur une note en cours d’écriture. Écarté : la réserver au premier. Une personne partie en laissant un champ ouvert bloquerait les autres.

**Vérifier.** Deux puis trois navigateurs, éditeur, lecteur, connexion lente ou coupée. Point 1 : post-it, texte, forme, texte en gras, cellule, note supprimée ou verrouillée pendant la saisie ; aucun mot perdu sans message. Point 5 : frappe au moment exact du lancement, contrôlée sur le réseau et pas seulement à l’écran. Accents et saisie composée. Un lecteur d’écran n’annonce pas l’aperçu. Relecture par `enterprise-reviewer` et `enterprise-security-reviewer`.

**Résultat.** À remplir par la sous-session.
