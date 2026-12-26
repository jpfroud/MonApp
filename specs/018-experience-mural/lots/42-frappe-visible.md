# Lot 42 · Texte des autres visible pendant la frappe

**But.** À plusieurs, voir une idée s’écrire au lieu de la voir surgir à la fin, et ne jamais effacer les mots d’un autre. Demandé par la session parente le 22 décembre 2026 ; le lot 20 laisse ce sujet de côté. Lignes « 42 » du [relevé](../../../docs/interne/ecarts-fonctionnels.md). **Le point 1 se lance seul, juste après le lot 20** : il corrige une perte de texte. La suite après le lot 24 et le point 1 du lot 30.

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

**Résultat, point 1 (23 décembre 2026).**

- Deux personnes qui écrivent dans le même post-it, bloc de texte ou forme gardent chacune leurs mots : « Idées nouvelles » enregistré pendant que l’autre tape « Idées anciennes » donne « Idées nouvelles anciennes », avec un message. Dans une note vide, chaque texte prend sa ligne.
- Deux changements du même mot, ou un texte effacé par l’un et complété par l’autre : le premier enregistré reste, le second revient à son auteur dans la fenêtre « Texte non ajouté ».
- Un texte fini hors ligne se réunit au retour du réseau, même après un rechargement de la page.
- « Annuler » ne retire que ses propres mots. Si l’autre a complété le texte depuis, rien ne change et un message le dit.

- Droit d’écriture ou accès au tableau retiré : un texte encore ouvert, déjà fini hors ligne ou en cours d’envoi revient à son auteur, même en gras. La fenêtre s’affiche aussi sur l’écran « Vous n’avez plus accès à ce tableau. ».

**Dans le code.** Le navigateur envoie toujours le texte de départ (`expectedText`, `stopEditing`). Sur un refus `text_changed`, `reviseText` (`src/App.tsx`) reprend aussi ce que la personne a tapé ensuite sur le même objet, réunit avec `src/text-edit-merge.ts` et renvoie sous un nouvel identifiant, trois fois au plus.

**Décisions prises en autonomie, point 1.**
- Un texte refusé revient dans la fenêtre du lot 24. Écarté : garder le champ ouvert avec « Copier mon texte ». Un refus peut arriver longtemps après, le champ fermé ou un autre ouvert ; une seule fenêtre couvre tous les cas.
- Deux moitiés d’un même mot ne se réunissent jamais. Écarté : réunir lettre par lettre, qui fabrique des mots que personne n’a écrits.
- Un texte mis en forme garde son fonctionnement : champ ouvert, brouillon à copier. Écarté : réunir aussi le gras et les couleurs.
- Le message de `text_changed` sur le serveur reste : seul « Rechercher et remplacer » l’affiche désormais.

**Contrôles, point 1.** Sur le code fusionné avec le lot 30 : types et construction réussis ; suite produit, 2 715 réussis, 0 échec, 63 sans objet ici ; `typing-together` (15 scénarios à deux navigateurs) et `private-workshop` (13), réussis sous les trois moteurs. Avant cette fusion, sous Chromium : 12 fichiers voisins réussis, et `typing-together` à `SLOW=250` pour les scénarios d’alors ; les deux derniers, sur l’accès supprimé, n’y ont pas été joués. Relecture par `enterprise-security-reviewer` : un constat bloquant, trois importants et deux mineurs, tous corrigés. Les corrections ont été relues avec la suite : voir plus bas.

**Écarts du point 1.**
- Carte modifiée hors ligne après le déplacement de son groupe : la correction est faite, sans essai dédié.
- Droit retiré juste après un envoi : un texte enregistré dont la réponse n’est pas arrivée peut être annoncé « non enregistré ».

**Résultat, points 2 à 6 (23 décembre 2026).**

- Le texte des autres apparaît pendant qu’ils tapent : post-it, texte, forme, nœud, titre de carte et de zone, libellé de liaison, cellule. À l’enregistrement, l’image ne bouge pas.
- Un contour et un nom, dans la couleur du curseur, disent qui écrit, dès l’ouverture du champ. Qui masque son curseur ne montre rien ; qui éteint « Afficher les curseurs » voit le texte sans contour ni nom.
- Une pause ne l’efface pas. Champ fermé, page fermée ou droit retiré : il part aussitôt. Réseau coupé : après cinq secondes.
- Pendant un mode privé, rien ne part vers personne : ni animateur, ni visiteur, ni page qui se reconnecte. Sous une étape masquée non plus. Un texte refusé pendant la manche, puis repris après, ne se montre qu’une fois enregistré.
- Le visiteur voit les membres écrire. L’inverse n’existe pas encore.
- L’écart du point 1 est traité : un texte fini hors ligne, page fermée, revient à son auteur si son droit a changé ou si son accès a été supprimé avant que la page ait relu ce texte. Le texte d’une cellule revient aussi, y compris quand la page est restée ouverte. L’écran « Vous n’avez plus accès » dit ce qui n’a pas pu se rendre.

**Dans le code.** `server/typing-previews.mjs` garde les aperçus en mémoire et leurs limites ; `server/typing-targets.mjs` relit dans la base, avant chaque envoi, si l’objet peut se montrer ; `flushTyping` (`server/live.mjs`) diffuse toutes les 100 ms. Page : `src/typing/typing-previews.ts`, `use-typing.ts` et `draw-typing-mark.ts`. Brouillons rendus : `readStrandedDrafts` (`src/board-outbox.ts`) et `giveBackStranded` (`src/App.tsx`). Aucune écriture durable, aucun changement de schéma.

**Décisions prises en autonomie, points 2 à 6.**
- Les aperçus suivent la règle du chat de curseur, `epoch` comprise. Écarté : une seconde règle, qui aurait pu diverger pendant une manche.
- Une personne n’a qu’un aperçu, celui de l’onglet où elle écrit ; elle ne voit pas le sien dans un autre onglet.
- Un objet où l’on a écrit pendant une manche reste muet jusqu’à la fermeture de son champ hors manche ; pour un tableau, toutes ses cellules, car une ligne insérée déplace celle où l’on écrit. Écarté : reprendre l’aperçu à la fin, qui montrerait ce qui a été tapé en privé.
- Un brouillon qu’aucun droit ne peut plus envoyer se rend et ne se renvoie jamais. Il quitte l’appareil quand son auteur ferme la fenêtre. Un déplacement ou une couleur gardés par une page fermée ne se rendent pas : un message le dit.
- Un aperçu de plus de 12 Kio ne part pas vers les visiteurs, dont la liaison est bornée ; ils voient le texte à l’enregistrement.

**Mesure.** `node scripts/load.mjs --seconds 20 --typists 30` : 120 personnes, 5 000 objets, 80 ms de réseau simulé, deux passages alternés de chaque. Confirmation d’une modification (p95) : 106 ms sans frappe, 108 à 110 ms avec 30 personnes qui écrivent, soit 2 à 4 % de plus. Hors réseau simulé, le serveur passe d’environ 26 à 29 ms. Aperçu affiché en 145 ms (médiane) et 234 ms (p95) ; 39 Kio/s par personne ; aucune déconnexion ni erreur. Mesure faite avant les corrections de la relecture, qui ne changent pas ce chemin sans étape masquée.

**Contrôles, points 2 à 6.** Sur le code fusionné : types et construction réussis ; suite produit, 2 818 réussis, 0 échec, 64 sans objet ici. `typing-previews`, `typing-together`, `private-workshop` et `visitor-presence` : 59 parcours réussis sous chacun des trois moteurs. Neuf fichiers voisins sous Chromium : 87 réussis. À `SLOW=250` sous Chromium, deux fusions plus tôt, `typing-together` et `typing-previews` : 35 réussis. Les commits arrivés juste avant l’envoi n’ont reçu que les types, la construction et les essais du lot sous Chromium. Trois relectures par `enterprise-security-reviewer`, corrections du point 1 comprises : aucun constat bloquant, huit importants, tous corrigés, chacun avec un essai sauf le message affiché sur l’écran d’accès perdu. Les corrections de la dernière relecture n’ont pas été relues à leur tour.

**Écarts des points 2 à 6.**
- Manche lancée et terminée pendant que la page est coupée : la page l’ignore, et le texte du champ resté ouvert se montre au retour. L’enregistrer l’aurait montré aussi. Le corriger demande de garder la trace des manches passées.
- Étapes masquées avec image : chaque relecture coûte environ 0,5 ms par image de 740 Ko. Elle n’a lieu qu’après une écriture, mais un tableau très chargé et très actif la paie à chaque envoi.
- SSO obligatoire : chaque envoi recontrôle l’accès de chaque destinataire, comme pour une modification. Charge non mesurée dans ce cas.
- Page restée ouverte, droit retiré : un déplacement ou une couleur encore en route disparaissent sans message, comme avant.
- Session expirée avec un champ ouvert : le texte disparaît sans message. Ce défaut semble antérieur au lot.
- Accès supprimé et clé de l’appareil indisponible : le brouillon reste, chiffré, sur l’appareil, sans message.
