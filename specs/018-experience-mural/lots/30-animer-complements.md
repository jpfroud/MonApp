# Lot 30 · Animer : réactions, vote, mode privé, laser

**But.** Ce que les lots 05 à 07 ont laissé de différent, vu avec quatre personnes en séance. Lignes « 30 » du [relevé](../../../docs/interne/ecarts-fonctionnels.md). **Le point 1 se lance seul, juste après le lot 20** : il corrige une fuite et n’emploie aucun droit nouveau. La suite après les lots 08, 09 et 14, dont il emploie les droits.

**Zone de l’interface.** Menu Animer, réactions, vote. **Ce qui se voit le plus** : au lancement du mode privé, qui est en train d’écrire ne voit plus son texte, et sa note reste lisible de tous.

**Référence publique.** [Réactions](https://support.mural.co/s/article/express-yourself-with-reactions), [confettis](https://support.mural.co/s/article/celebrate-with-confetti), [votes](https://support.mural.co/s/article/voting-sessions), [mode privé](https://support.mural.co/s/article/private-mode), [rassembler](https://support.mural.co/s/article/summon-collaborators-in-a-mural), [laser](https://support.mural.co/s/article/highlight-content-with-the-laser-pointer), [minuteur](https://support.mural.co/s/article/use-the-timer-to-time-box-activities). [Note du 17/03/2026](https://www.mural.co/blog/product-release-notes) : l’objet en cours d’écriture devient privé aussitôt.

1. **Mode privé lancé pendant une saisie**, en premier. La note qu’on est en train de créer devient privée, avec son texte, et reste visible pour son auteur. Ce qu’on ajoutait à une note commune passe dans une note privée posée à côté ; la note commune garde le texte déjà reçu avant le lancement.
2. **Vote.** Fenêtre « Commencer à voter » chez chacun au départ. « Où voter » : tout, la sélection ou une zone tracée ; le reste est estompé. Un clic sur un objet exclu le dit une fois. Un clic sur sa bulle retire une voix. « 3 personnes votent encore ». Ensuite, une barre passe d’une session à l’autre, et plusieurs sessions se suppriment ensemble.
3. **Réactions en direct** : liste ouverte au survol et au clic, les huit de l’aide (😂 😮 👍 👏 ❤️ 🎉 😢 👎) et 🤔, déjà présent ; ils montent sur le tableau de tous, plus nombreux quand on clique vite, nom de la personne sur la première. Mouvement réduit : une pastille avec un compte.
4. **Laser** : il trace dès que la souris bouge, à l’appui au doigt et au stylet ; Échap le range (en présentation : lot 09). **Étoile** près du nom sur le curseur de l’animateur.
5. **Rassembler** : « Garder les vues avec moi », puis « Les libérer ». Chacun voit qu’il est retenu et par qui ; une personne qui arrive est amenée aussi.
6. **Minuteur** : un clic sur le décompte ajoute 1, 5 ou un nombre de minutes, même en pause, et change le son. **Confettis** depuis son avatar, avec le bouton du lot 09.
7. **Auteurs révélés** : « Dernière modification par » donne le nom si l’animateur a choisi de montrer les auteurs. **Petits défauts** : fenêtre des outils coupée à droite, « Limites levées » annoncé sur un tableau jamais limité (ne rien dire), écran d’explication du mode privé à valider.
8. **Seconde étape** : textes, titres, formes et traits ajoutés pendant la manche deviennent privés, comme les post-it ; images et tableaux ensuite. Plus de limite à vingt objets par personne.

**Dans le code.** 1 : `rich` vidé au lancement (`src/Canvas.tsx`, 3 724) et `data-rich-preview` jamais ôté (5 382), le champ reste transparent ; `tests/browser/private-workshop.spec.mjs` (447) exige aujourd’hui que la note reste commune, à corriger. 2 : `src/facilitation/VotingSetup.tsx` (10), `pressVote` (`src/Canvas.tsx`, 3 018) ; `server/voting-objects.mjs` accepte déjà 200 objets, la zone tracée devient une liste. 3 : `server/live.mjs` (38 et 697), à séparer de `server/sticky-reactions.mjs` ; un message par personne toutes les 200 ms, plafonné. 4 : `src/Canvas.tsx` (6 594 et 5 881). 5 : à côté de `requestFocus` (`server/live.mjs`, 677). 6 : `timer-extend` (`server/workshop.mjs`, 47). 7 : `publishNotes` (`server/store.mjs`, 2 812). 8 : `server/private-note-style.mjs`. Aucune donnée nouvelle ; drapeaux dans `snapshot`. Version longue : `git show c27b175b:specs/018-experience-mural/lots/30-animer-complements.md`.

**Décisions prises en autonomie.**
- Aucun curseur pendant le mode privé. Écarté : curseurs gris et anonymes, comme Mural. Un curseur près d’un contour désigne son auteur ; choix du lot 07.
- « Votent encore » en nombre, jamais en noms. Écarté : la liste. Le vote est anonyme.
- Des vues retenues se quittent par Échap après un message, et se libèrent si l’animateur perd sa connexion. Écarté : un blocage total.
- Pendant la manche, le serveur refuse tout texte neuf dans un objet commun (`text_private_workshop`) : texte, description de carte, lien, texte alternatif, champs et cellules de tableau, croquis d’un objet rétabli, suggestion de document. Effacer, ranger, colorer et copier un texte déjà lisible passent. Écarté : refuser le seul post-it.
- Un texte commun ne s’ouvre plus et ne s’annule plus pendant la manche ; un message le dit. Écarté : laisser écrire, puis refuser.
- La suite portée dans une note privée perd sa mise en forme. Une cellule de tableau refusée reste dans son champ, à enregistrer après la manche.
- Une étiquette simple reste permise : règle déjà décidée et testée (`tests/product/board-tags.test.mjs`). Son nom se lit pourtant chez les autres. **Décision à montrer au propriétaire** : la règle actuelle est gardée pour les étiquettes, les commentaires, le titre du tableau, les consignes de présentation et les jalons, tous lus par les autres pendant la manche. La fenêtre de lancement et l’aide le disent.

**Vérifier.** Animateur, éditeur, lecteur, visiteur, une arrivée en cours de route. Point 1 : frappe au moment exact du lancement, note neuve, note commune, cellule de tableau ; aucun texte tapé après ne part chez les autres, lu sur le réseau. Vote : 0, 1 et 200 objets, objet supprimé ou verrouillé pendant le vote. Cinquante personnes qui réagissent vite. Un refus testé côté serveur par commande d’animateur. 390 px, clavier. Relecture par `enterprise-reviewer`, et `enterprise-security-reviewer` pour les points 1, 2, 7 et 8.

**Résultat du point 1 (23 décembre 2026).** Fait, fusionné avec les lots 24 et 25 et poussé. Points 2 à 8 non commencés ; T42 reste ouverte.

- **Note neuve** : elle quitte le tableau et devient privée avec son texte ; la frappe continue. Si quelqu’un d’autre y a écrit, elle reste commune.
- **Note, forme ou carte commune** : elle garde le texte reçu avant le lancement ; la suite passe dans une note privée à côté.
- **Page en retard** : le serveur refuse, la page rend le texte à son auteur, en note privée ou à copier.
- **Reproduit** : l’essai serveur échoue sans la correction. L’ancien essai du navigateur exigeait lui-même la fuite (« Commun, sans coupure »).
- **Contrôles** : après fusion, suite produit 2 665 réussis, 0 échec, 63 ignorés ; `private-workshop`, 13 essais verts sous trois moteurs. Avant la fusion, deux échecs WebKit (564, 761) au premier passage, puis verts huit fois ; cause non établie. La fusion du lot 24 perdait le texte refusé d’une forme ou d’une carte : corrigé (`typedTexts`). Sept fichiers voisins, 73 essais, sous Chromium seulement. Vu à 1440 et 390 px.
- **Relecture de sécurité** : rien de bloquant. Trois points importants corrigés : suggestions de document, texte perdu d’une carte ou d’une forme, texte d’un collègue supprimé. La correction n’a pas été relue.
- **Restes mineurs** : une réponse courte déjà présente sur le tableau (« Oui ») passe dans un objet neuf ; raccourcir un texte ou trier un tableau est refusé ; « Remplacer » perd le texte proposé s’il est refusé ; coût de la recherche des textes communs non mesuré ; le message couvre un instant le bandeau du mode privé ; à 390 px, la note voisine dépasse à droite.

**Résultat des points 2 à 7 (23 décembre 2026).** Faits. Point 8 non commencé ; T42 reste ouverte.

- **Vote** : fenêtre chez chacun, « Une partie du tableau » tracée, reste estompé, nombre de personnes qui votent encore, clic sur sa pastille, votes précédent et suivant, suppression de plusieurs votes.
- **Réactions** : neuf émojis, liste au survol et au clic, un nom par série, pastille avec compte en mouvement réduit. **Confettis** depuis son avatar, pour qui anime.
- **Laser** au survol, Échap le range ; **étoile** devant le nom sur le curseur.
- **Rassembler** : « Garder les vues avec moi », « Les libérer », « Arrêter le suivi ». Le serveur le faisait déjà ; seuls les libellés et la sortie par Échap changent.
- **Minuteur** : 1, 5 ou N minutes, en pause aussi ; le son se change en cours.
- **Mode privé** : auteur nommé par « Dernière modification par » si l’animateur l’a choisi, explication à valider. **Fenêtre des outils** : plus coupée, « Limites levées » seulement après des limites.
- **Contrôles** : après fusion des lots 27, 28, 42 et 43, `pnpm check` vert ; six fichiers touchés, 51 essais verts sous chacun des trois moteurs ; douze fichiers voisins sous Chromium seulement, verts. Suite produit : 2 740 réussis, 2 échecs, 3 annulés, 63 ignorés, jouée en même temps que les parcours ; les trois fichiers en cause, rejoués seuls, passent. Vu à 1440 et 390 px. Après une dernière fusion (lots 18, 24, 37 et 41) : `pnpm check`, 77 essais produit ciblés et sept parcours sous Chromium (78 essais) ; ni la suite produit entière, ni Firefox, ni WebKit n’ont été rejoués.
- **Relectures** : sécurité, un point important : le compte « votent encore » montait quand un objet était supprimé et trahissait un choix ; corrigé et testé. Code, six points importants corrigés : clic après survol qui fermait la liste, émojis coupés en vol à cinquante personnes, sortie d’une vue retenue, Suppr actif pendant le tracé, explication absente si les éditeurs peuvent terminer, échec de suppression muet. Les corrections n’ont pas été relues.

**Décisions prises en autonomie, points 2 à 7.**
- « Plus tard » laisse le tableau modifiable ; l’estompage ne vaut que pour qui vote. Écarté : bloquer jusqu’à la réponse.
- Une partie tracée retient les objets dont le milieu s’y trouve, et les zones entières.
- Le nombre de personnes qui votent encore vous compte aussi et peut dater d’une seconde. Il garde les voix d’un objet supprimé.
- Une vue retenue se quitte en deux demandes, par Échap ou par « Quitter », pour le doigt.
- Le menu de l’avatar réserve les confettis à qui anime ; « Célébrer », en présentation, garde le droit du lot 09. Le serveur accepte donc ceux de toute personne qui peut réagir.
- À cinquante personnes, chacun a au moins un émoji tant que l’écran en montre moins de 120.
- L’explication du mode privé attend la fin d’une saisie et ne vient pas chez qui anime.

**Restes.** Pas d’étoile chez les visiteurs. Un onglet visiteur ouvert avant la mise à jour montre une pastille vide pour un émoji nouveau. Changer le son pendant l’envoi d’un « + 1 min » peut être perdu. « Verrouiller la sélection » depuis Animer (relevé, ligne 331) n’est pas fait. Rendu à cinquante personnes : calcul et serveur testés, fluidité à l’écran non mesurée.

**Résultat du point 8 (23 décembre 2026).** Fait pour les textes, formes, lignes, flèches et dessins. Images et tableaux non faits : ils restent refusés pendant la manche.

- **Créer** : au clavier, depuis la barre d’outils ou le menu du tableau, l’objet naît privé, garde son aspect, se déplace, s’agrandit, change de couleur, se duplique, se supprime et s’annule. À la révélation, il paraît où il a été dessiné.
- **Les autres** ne reçoivent qu’un cadre, place et taille arrondies à dix unités : ni texte, ni nature, ni tracé, lu sur le réseau.
- **Limites** : 200 objets par personne au lieu de 20, 1 000 par manche.
- **Page en retard** : l’objet refusé par le serveur devient privé chez son auteur.
- **Règle commune avec le lot 42** : `createWritingVisibility` (`server/private-writing.mjs`), exposée par `store.writingVisibility`.
- **Verrouiller la sélection** depuis Animer : troisième choix de la fenêtre, pour verrouiller comme pour déverrouiller.
- **Relecture de sécurité des points 2 à 7** : deux fuites du vote corrigées. Coller une modification disait quels objets avaient des voix ; rejouer son vote après une suppression faisait monter « votent encore ».
- **Relecture de sécurité du point 8** : rien de bloquant. Corrigés : tracé publié sans auteur qui gardait le zoom de sa main ; relecture coûteuse de tous les tracés ; dessin perdu quand l’animation retire l’outil ; redessiner sans l’outil ; identifiant supprimé réemployé ; tailles de post-it exactes ; quota compté en octets ; texte anonyme signé à la première correction. Ces corrections n’ont pas été relues.

- **Contrôles** : après fusion, `pnpm check` ; suite produit 2 794 réussis, 0 échec, 64 ignorés ; neuf parcours sous Chromium (78 essais). Juste avant la dernière fusion : seize parcours sous Chromium (134 essais), et les quatre fichiers touchés sous Firefox et WebKit ; un échec WebKit sur 28, non reproduit en quinze reprises, attribué à la fenêtre d’explication encore ouverte, que l’essai attend désormais. Base relue par `21e63d8` avant les corrections de la relecture, qui ne changent pas le format. Vu à 1440 et 390 px.

**Décisions prises en autonomie, point 8.**
- La description de l’objet tient dans la colonne de texte existante, en signes invisibles : aucun changement de schéma. Écarté : une colonne nouvelle.
- Pas de gomme pendant la manche : un dessin privé se retire en entier, avec Supprimer ou Annuler.
- Une liaison devient un trait libre et perd ses attaches : l’objet relié est commun, le lien dirait à quoi l’on pense.
- Sans auteurs, un dessin est refait à pas régulier sur des unités entières : son détail le plus fin se perd un peu.

**Restes du lot.**
- **À décider par le propriétaire** : supprimer un objet pendant un vote fait baisser le nombre de votants, règle écrite de l’ADR-0003 (§ 4), donc laisse deviner qui a voté pour lui dans un petit groupe.
- Les réactions en direct des membres passent pendant une manche privée, sans place ni auteur en trop. Supprimer plusieurs votes envoie une demande par vote.
- Une image plus ancienne (`21e63d8`) ouvre la base et montre un objet privé comme un post-it : terminer les manches avant un retour.
- Écriture à la main, couleur ou épaisseur habituelles : reconnaissables même sans auteurs. La lecture de la manche n’a pas de limite de débit propre.

**Résultat, images pendant le mode privé (23 décembre 2026).** Faille fermée. Avant, une page en retard sur l’annonce de la manche, ou un client modifié, pouvait montrer une image à tous : l’essai le constate sur `e45dd7c` et `21e63d8`, tous deux touchés.

- **Ce qu’une personne pouvait voir** : l’image, son texte alternatif et le nom de qui l’a posée ; une image remplacée ; un dessin refait. Dans les mêmes conditions, un fichier, une couverture ou une vignette de PDF n’étaient pas contrôlés non plus.
- **Le serveur refuse** toute image neuve ou remplacée, seule ou en lot, sous n’importe quel type d’objet, ainsi qu’un dessin refait, un fichier, une couverture et une vignette. La révision ne bouge pas et rien ne part vers les autres.
- **Restent permis** : agrandir un dessin, rétablir telle quelle une image retirée depuis moins de trente minutes, retirer une couverture.
- **La personne garde ses images** : collées, déposées, choisies ou refusées par le serveur, elles attendent dans la page. À la fin, un bandeau propose « Poser mes images » ou « Abandonner » ; un clic sur le tableau n’en pose aucune, quitter la page avertit, et une image que le tableau refuse retourne attendre.

**Décisions prises en autonomie, images.**

- Un ajout qui mêle images et autres objets est refusé en entier, avec un message : le poser à moitié séparerait ce qui va ensemble.
- Les icônes suivent la même règle : leur image est une adresse comme une autre.
- Les images gardées ne reprennent ni zone, ni groupe, ni nom de lien : la manche a pu les changer.

**Limites, images.**

- Les images gardées ne vivent que dans l’onglet : une fermeture forcée ou un accès retiré les perd.
- Pendant la manche, tourner un dessin commun est refusé, comme tourner tout autre objet ; un dessin de moins d’une unité ne s’agrandit pas.
- Un client modifié peut encore faire dériver un dessin commun par très petits pas : il ne dévoile que ce que son auteur choisit d’envoyer. De même pour les couleurs de cellules d’un tableau commun.
- Annuler pendant la manche un remplacement fait avant elle est refusé, bien que l’ancienne image ait déjà été vue.

**Résultat, tableaux pendant le mode privé (23 décembre 2026).** Même refus que les images : aucun tableau neuf, vide, rempli ou copié, ne part vers les autres, et la page le garde pour la fin (« Poser mon tableau »). Un tableau retiré puis rétabli tel quel passe ; écrire dans une cellule d’un tableau commun reste refusé, le texte revient à son auteur.

- **Pourquoi pas de tableau privé** : son texte peut remplir à lui seul les 8 192 caractères de la note, description comprise, et une version précédente publierait son code brut dans un post-it.
- **Retour** : une base de cette version, manche en cours, est relue par `e45dd7c` et `21e63d8`, qui ferment la manche, puis par celle-ci. Aucun changement de schéma. Ces deux versions gardent la fuite.
- **T42** : la fuite est fermée ; créer une image ou un tableau en privé reste à faire, avec le lot 44.

**Reprise, images privées (lot 44).** Pour qu’une image ou un tableau naisse privé au lieu d’attendre, il faut le garder hors de la note : la colonne actuelle admet 8 192 caractères, une image jusqu’à 750 000. Proposition, à soumettre avant tout changement de schéma :

- table `private_workshop_images (round_id, user_id, note_id, url)`, clé étrangère vers la note, effacée avec elle ; lue par son auteur seul ;
- objection connue : après un retour, l’ancienne version ignore la table et montre un post-it vide ; si elle ferme la manche, l’image est perdue ;
- écarté : `board_attachments`, dont l’ancienne version montre la liste à tous.
