# Lot 30 · Animer : réactions, vote, mode privé, laser

**But.** Ce que les lots 05 à 07 ont laissé de différent, vu avec quatre personnes en séance. Lignes « 30 » du [relevé](../../../docs/project/ecarts-mural.md). **Le point 1 se lance seul, juste après le lot 20** : il corrige une fuite et n’emploie aucun droit nouveau. La suite après les lots 08, 09 et 14, dont il emploie les droits.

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

**Vérifier.** Animateur, éditeur, lecteur, visiteur, une arrivée en cours de route. Point 1 : frappe au moment exact du lancement, note neuve, note commune, cellule de tableau ; aucun texte tapé après ne part chez les autres, lu sur le réseau. Vote : 0, 1 et 200 objets, objet supprimé ou verrouillé pendant le vote. Cinquante personnes qui réagissent vite. Un refus testé côté serveur par commande d’animateur. 390 px, clavier. Relecture par `enterprise-reviewer`, et `enterprise-security-reviewer` pour les points 1, 2, 7 et 8.

**Résultat.** À remplir par la sous-session.

**Reprise (23 décembre 2026).** Point 1 lu, rien de codé : aucun fichier de l'application n'a changé pour ce lot. Lu dans le code, pas encore reproduit à l'écran. Les numéros de ligne donnés plus haut sont dépassés ; ceux-ci valent sur `ac65519a`.

- **Où la page l'apprend** : messages `private-workshop-changed` et `snapshot` (`src/App.tsx`, 6716 et 6576). La seule suite donnée à une saisie est dans `src/Canvas.tsx`, 3865 : un texte simple continue dans le même champ, donc dans la note commune ; un texte mis en forme s'arrête, à copier.
- **Texte invisible** : `data-rich-preview` se règle dans `placeTextCaret` (`src/Canvas.tsx`, 5748), à partir de `draftLabel`. À reproduire d'abord : vérifier s'il est bien retiré quand la mise en forme s'arrête.
- **Serveur** : seule la création d'un post-it est refusée pendant une manche (`server/store.mjs`, 1735, `sticky_private_workshop`). La modification du texte d'un post-it commun passe. Une page qui n'a pas encore reçu l'annonce envoie donc à tous ce qui est tapé dans l'intervalle : corriger la page seule ne suffit pas.
- **À réutiliser** : `keepRefusedStickies` (`src/App.tsx`, 4675) fait déjà passer une note refusée, sa saisie et son champ dans une note privée, avec `takeText` et `reclaim(notes, true)`.
- **Piste, à valider** : à l'annonce, garder le texte déjà envoyé dans la note commune et porter la suite dans une note privée voisine ; une note encore en création est retirée du tableau, après l'enregistrement de la note privée pour ne rien perdre. Côté serveur, refuser un texte de post-it envoyé avant que la page ait vu la manche, sans bloquer une page plus ancienne ni la modification voulue d'une note commune.
- **Essais à changer** : `tests/browser/private-workshop.spec.mjs`, 462, attend aujourd'hui « Commun, sans coupure » sur le tableau et un brouillon mis en forme à copier. Celui de la cellule et du visiteur (523) attend que la cellule s'enregistre pendant la manche : la fiche ne dit pas de le changer.
- **Ensuite** : relecture par `enterprise-security-reviewer`, puis points 2 à 8 dans l'ordre.
