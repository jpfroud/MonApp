# Lot 42 · Texte des autres visible pendant la frappe

**But.** À plusieurs, voir une idée s’écrire au lieu de la voir surgir à la fin, et ne jamais effacer les mots d’un autre. Demandé par la session parente le 22 décembre 2026 ; le lot 20 laisse ce sujet de côté. Lignes « 42 » du [relevé](../../../docs/project/ecarts-mural.md). **Le point 1 se lance seul, juste après le lot 20** : il corrige une perte de texte. La suite après le lot 24 et le point 1 du lot 30.

**Zone de l’interface.** Tout texte du tableau, vu par les autres. **Ce qui se voit le plus** : pendant qu’une personne écrit, sa note reste vide chez les autres, et rien ne dit que quelqu’un écrit.

**Référence publique.** L’aide de Mural ne décrit pas ce que voient les autres pendant la frappe. Seul indice, [note du 17/03/2026](https://www.mural.co/blog/product-release-notes) : un objet en cours d’écriture devient privé dès que le mode privé démarre, donc il était montré avant. Le propriétaire, qui connaît Mural, confirmera à la recette.

1. **Deux personnes dans le même texte**, en premier. Aujourd’hui, sur un post-it ou un texte, la dernière qui ferme efface les mots de l’autre sans message ; sur une forme, sa saisie est refusée et disparaît. Garder les deux textes quand les ajouts se réunissent sans ambiguïté, le premier enregistré d’abord. Sinon, laisser le champ ouvert avec « Copier mon texte ». Sans réseau, le champ se ferme et la saisie rejoint la file, comme aujourd’hui. Tout refus reçu ensuite, et un droit d’écriture retiré pendant la saisie, rendent le texte de la même façon.
2. **Le texte apparaît chez les autres pendant la frappe**, une demi-seconde après au plus, une seconde pour un long texte : post-it, texte, forme et nœud, neufs ou déjà remplis. La taille des lettres et celle du texte libre suivent.
3. **Qui écrit** : un contour et le nom de la personne, dans la couleur de son curseur. Une seconde personne peut écrire au même endroit ; elle voit ce nom avant de commencer. Qui masque son curseur n’envoie ni aperçu ni nom, comme pour le chat de curseur. Qui éteint « Afficher les curseurs » voit le texte, sans contour ni nom.
4. **Fin de la frappe** : le texte enregistré remplace l’aperçu sans saut. Saisie abandonnée, page fermée, droit retiré : l’aperçu part aussitôt. Réseau coupé : après cinq secondes. Une pause pour réfléchir ne l’efface pas : tant que le champ est ouvert, un signal sans texte part toutes les deux secondes.
5. **Mode privé** : au lancement, tous les aperçus disparaissent et le serveur refuse les suivants, même partis avant (`epoch`, comme le chat). L’ordre d’effacer peut manquer à une connexion lente : le navigateur efface aussi de lui-même à `private-workshop-changed` et à chaque `snapshot`, puis ignore tout aperçu pendant la manche.
6. **Ensuite** : cellules de tableau, titres de zone, libellés de liaison, puis le visiteur, par sa propre vue filtrée.

**L’aperçu n’est jamais une modification.** Il ne va ni dans la base, ni dans l’historique, les versions, le journal, la recherche, les exports ou les notifications. Une saisie reste une seule annulation. Copier ou dupliquer la note prend le texte enregistré.

**Contrôles du serveur et charge.** L’objet existe, porte un texte, n’est ni verrouillé ni copie liée, et la personne peut écrire. Au plus 8 192 caractères, la limite d’un objet ; garder retours à la ligne et tabulations, retirer les autres caractères de contrôle. Un aperçu refusé est ignoré, sans message. Quatre envois par seconde et par personne ; au-delà de 2 000 caractères, un seul. Le serveur garde le dernier état de chacun et saute un envoi à qui reçoit lentement. Ajouter une frappe à `scripts/load.mjs`, qui n’en a pas, et mesurer avant et après : 120 personnes dont 30 qui écrivent, sans ralentir les modifications enregistrées de plus de 10 %.

**Dans le code.** 1 : `stopEditing` (`src/Canvas.tsx`, 5 721) n’envoie `expectedText` que pour les formes, lignes et cartes (`guarded`) ; `856a63a` le contrôle déjà. Connecté, garder le champ jusqu’à la réponse, comme le fait le texte mis en forme. Un refus est définitif (`terminalOperationErrors`, `server/store.mjs`, 164) et `finishPending` efface alors le brouillon (`src/App.tsx`, 2 880) : le reprendre avant. Nouvel essai avec un nouvel identifiant et le texte relu, trois fois au plus. Droit retiré : `stopEditing(false)` (`src/Canvas.tsx`, 3 721). Le message de `text_changed` (`server/store.mjs`, 170) parle d’une « recherche » : le réécrire. `src/document-edit-merge.ts` compare bloc par bloc et ne suffit pas. 2 à 5 : prendre pour modèle `server/cursor-chat.mjs`, déjà borné et vidé aux bons moments dans `server/live.mjs` (départ 458, envoi 1 003, mode privé 2 044, droit retiré 2 115). Envoi depuis `updateEdit` (`src/Canvas.tsx`, 5 479). Le modèle refuse les retours à la ligne et plus de 160 caractères : ne pas reprendre cette limite. Drapeau dans `snapshot`, et aperçus envoyés aux seuls navigateurs qui les annoncent à la connexion (`server/live.mjs`, 1 632). Aucune donnée nouvelle.

**Décisions prises en autonomie.**
- Un aperçu passager. Écarté : enregistrer toutes les secondes. Chaque pause entrerait dans l’historique et les versions, et le mode privé arriverait trop tard.
- Le texte sans sa mise en forme ni le curseur de saisie. Écarté : tout montrer. Le gras apparaît à la fin ; l’envoi reste petit.
- Aucun verrou sur une note en cours d’écriture. Écarté : la réserver au premier. Une personne partie en laissant un champ ouvert bloquerait les autres.

**Vérifier.** Deux puis trois navigateurs, éditeur, lecteur, connexion lente ou coupée. Point 1 : post-it, texte, forme, texte en gras, cellule, note supprimée ou verrouillée pendant la saisie, droit retiré, saisie finie hors ligne puis reconnexion ; aucun mot perdu sans message. Point 5 : frappe au moment exact du lancement, contrôlée sur le réseau et pas seulement à l’écran, avec une connexion très lente. Curseur masqué. Un navigateur resté sur la version précédente. Accents et saisie composée. Un lecteur d’écran n’annonce pas l’aperçu. Relecture par `enterprise-reviewer` et `enterprise-security-reviewer`.

**Résultat, point 1 (23 décembre 2026).** Les points 2 à 6 ne sont pas commencés.

- Deux personnes qui écrivent dans le même post-it, bloc de texte ou forme gardent chacune leurs mots : « Idées nouvelles » enregistré pendant que l’autre tape « Idées anciennes » donne « Idées nouvelles anciennes », avec un message. Dans une note vide, chaque texte prend sa ligne.
- Deux changements du même mot, ou un texte effacé par l’un et complété par l’autre : le premier enregistré reste, le second revient à son auteur dans la fenêtre « Texte non ajouté ».
- Un texte fini hors ligne se réunit au retour du réseau, même après un rechargement de la page.
- « Annuler » ne retire que ses propres mots. Si l’autre a complété le texte depuis, rien ne change et un message le dit.

**Dans le code.** Le navigateur envoie toujours le texte de départ (`expectedText`, `stopEditing`). Sur un refus `text_changed`, `reviseText` (`src/App.tsx`) reprend aussi ce que la personne a tapé ensuite sur le même objet, réunit avec `src/text-edit-merge.ts` et renvoie sous un nouvel identifiant, trois fois au plus.

**Décisions prises en autonomie, point 1.**
- Un texte refusé revient dans la fenêtre du lot 24. Écarté : garder le champ ouvert avec « Copier mon texte ». Un refus peut arriver longtemps après, le champ fermé ou un autre ouvert ; une seule fenêtre couvre tous les cas.
- Deux moitiés d’un même mot ne se réunissent jamais. Écarté : réunir lettre par lettre, qui fabrique des mots que personne n’a écrits.
- Un texte mis en forme garde son fonctionnement : champ ouvert, brouillon à copier. Écarté : réunir aussi le gras et les couleurs.
- Le message de `text_changed` sur le serveur reste : seul « Rechercher et remplacer » l’affiche désormais.
