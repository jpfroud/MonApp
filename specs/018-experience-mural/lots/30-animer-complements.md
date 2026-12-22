# Lot 30 · Animer : réactions, vote, mode privé, laser

**But.** Ce que les lots 05 à 07 ont laissé de différent, vu avec quatre personnes en séance. Issu du [relevé d’écarts](../../../docs/project/ecarts-mural.md). Tâche à inscrire par la session parente. Après le lot 14, qui fixe qui anime ; ce lot emploie ses droits et n’en crée pas.

**Zone.** `src/facilitation/`, `src/BoardReactions.tsx`, `server/live.mjs`, `server/voting*.mjs`, `server/private-workshop.mjs`. En parallèle de tous les lots sauf 08 et 14.

**Référence publique.** [Réactions](https://support.mural.co/s/article/express-yourself-with-reactions) : elles viennent au survol, et des clics rapides en font paraître davantage. [Confettis](https://support.mural.co/s/article/celebrate-with-confetti) : l’animateur, depuis son avatar. [Votes](https://support.mural.co/s/article/voting-sessions) : fenêtre chez chacun au départ, zone tracée puis mise en valeur, bulle à cliquer pour retirer, nombre de personnes qui votent encore, barre pour passer d’une session à l’autre. [Mode privé](https://support.mural.co/s/article/private-mode) : tout ce qu’on ajoute est privé, chacun valide un écran au départ. [Note du 17/03/2026](https://www.mural.co/blog/product-release-notes) : l’objet en cours d’écriture devient privé aussitôt. [Rassembler](https://support.mural.co/s/article/summon-collaborators-in-a-mural) : prendre la main sur les vues, puis les libérer. [Laser](https://support.mural.co/s/article/highlight-content-with-the-laser-pointer) : le trait suit le pointeur, Échap le range. [Minuteur](https://support.mural.co/s/article/use-the-timer-to-time-box-activities) : ajouter du temps et changer le son depuis le décompte.

## À livrer, dans cet ordre

1. **Mode privé lancé pendant une saisie.** Aujourd’hui, le texte disparaît de l’écran de son auteur, qui continue sans voir que sa note reste lisible de tous (quatre fois). Désormais, une note que son auteur est en train de créer devient privée au lancement, avec son texte, et reste visible pour lui seul. Le texte qu’il ajoutait à une note déjà commune lui est rendu dans une note privée, posée à côté ; la note commune garde son texte d’avant.
2. **Auteurs révélés.** « Dernière modification par » donne le nom quand l’animateur a choisi de montrer les auteurs. Rien, sinon.
3. **Réactions en direct.** La liste s’ouvre au survol et au clic, et reste ouverte. Huit émojis de Mural, plus 🤔 déjà présent. Chaque clic envoie ; les émojis montent sur le tableau de tous, plus nombreux quand on clique vite. Nom de la personne sur la première. Mouvement réduit : pastille fixe avec un compte.
4. **Vote.**
   - Au départ, une fenêtre chez chacun, avec « Commencer à voter ». Tant qu’on ne l’a pas validée, on ne modifie pas le tableau.
   - « Où voter » : tout le tableau, la sélection, ou une zone que l’animateur trace. Le reste du tableau est estompé pour tous.
   - Un clic sur un objet qu’on ne peut pas choisir le dit, une fois.
   - Un clic sur sa bulle propose de retirer un vote. Maj+clic reste.
   - Pendant le vote : « 3 personnes votent encore », en nombre seulement.
   - Après : une barre sur le tableau passe d’une session à l’autre ; la page des résultats supprime plusieurs sessions cochées.
5. **Laser.** Choisi dans le menu, il trace dès que la souris bouge. Au doigt et au stylet, il trace à l’appui. Échap le range, aussi en présentation, sans fermer celle-ci. Étoile près du nom sur le curseur de l’animateur.
6. **Confettis.** « Célébrer », dans le menu de son avatar et dans les Actions (lot 32) ; la barre de présentation relève du lot 09. Une pluie de trois secondes chez tous les présents.
7. **Rassembler et retenir.** Après « Rassembler », l’animateur peut « Garder les vues avec moi », puis « Les libérer ». Chacun voit qu’il est retenu et par qui. L’animateur voit combien de personnes le suivent. Une personne qui arrive pendant ce temps est amenée aussi.
8. **Minuteur.** Un clic sur le décompte : ajouter 1, 5 ou un nombre de minutes, même en pause ; changer le son.
9. **Petits défauts.** Fenêtre des outils : interrupteur et aperçu coupés à droite, « Limites levées » sur un tableau jamais limité. Verrouiller la sélection depuis Animer. Écran d’explication du mode privé à valider par chacun.
10. **Seconde étape : tout devient privé.** Textes, titres, formes et traits au crayon ajoutés pendant la manche, comme les post-it ; images et tableaux ensuite.

## Où dans le code

- 1 : le lancement met `rich` à vide (`src/Canvas.tsx`, 3 724), le calque du curseur disparaît (8 230) et `placeTextCaret` (5 382) sort avant d’ôter `data-rich-preview` : le champ reste transparent. Le parcours `private-workshop` lit la valeur du champ, pas l’écran : ajouter un contrôle de ce qui se voit. Rendre privé : `src/facilitation/use-private-mode.ts`.
- 2 : `publishNotes` (`server/store.mjs`, 2 812) n’appelle pas `remember` (`server/note-last-editor.mjs`).
- 3 : `reactionKinds` et `reactionInterval` (`server/live.mjs`, 38 à 40 et 697) ; `src/BoardReactions.tsx`. Séparer cette liste de celle des post-it (`server/sticky-reactions.mjs`, contrainte SQL). Regrouper les clics d’une personne en un message avec un nombre, tous les 200 ms, plafonné. Les nouveaux émojis ne partent qu’aux onglets qui les ont annoncés.
- 4 : `votableSelection` (`src/facilitation/VotingSetup.tsx`, 10), `VotingBar.tsx`, `VotingResults.tsx` ; bulles et `pressVote` (`src/Canvas.tsx`, 8 039 et 3 018), `src/canvas.css` (73). `server/voting-objects.mjs` accepte déjà une liste de 200 objets : la zone tracée se traduit en liste au départ. `countVoters` (`server/voting.mjs`) : compter les présents qui ont encore des votes.
- 5 : le trait ne part qu’à l’appui (`src/Canvas.tsx`, 6 594), alors que `activateLaserKey` (5 881) suit déjà le survol. Échap en présentation : `src/Presentation.tsx` (186).
- 6 et 7 : messages éphémères dans `server/live.mjs`, à côté de `requestFocus` (677) ; `room.followers` existe.
- 8 : `timer-extend` (`server/workshop.mjs`, 47 et 154), 60 secondes fixes aujourd’hui.
- 10 : `private_workshop_notes.text` porte déjà le style par une enveloppe (`server/private-note-style.mjs`) : l’étendre à d’autres types, sans colonne nouvelle.

Aucune donnée nouvelle. Drapeaux dans `snapshot` pour les réactions groupées, la durée libre du minuteur et la retenue des vues.

## Décisions prises en autonomie

| Choix | Autres options | Raison |
|---|---|---|
| Texte ajouté à une note déjà commune : rendu dans une note privée à côté | Rendre privée la note commune ; publier le texte | La note commune appartient à tous ; publier trahirait la personne. |
| Aucun curseur pendant le mode privé | Curseurs gris et anonymes, comme Mural | Un curseur près d’un contour désigne son auteur. Choix de confidentialité du lot 07, gardé. |
| Garder 🤔 dans les réactions | S’en tenir aux huit de Mural | Déjà utilisé, et rien ne se perd. |
| « Votent encore » en nombre, jamais en noms | Liste des personnes | Le vote est anonyme. Sous trois votants, garder la règle du lot 06. |
| Retenir les vues n’empêche pas de lire au clavier ni d’arrêter par Échap après un message | Blocage total | Personne ne doit rester coincé si l’animateur perd sa connexion. La retenue tombe avec lui. |

## Vérifier

- Quatre navigateurs : animateur, éditeur, lecteur, visiteur ; un arrive en cours de route.
- Point 1 : frappe continue au moment exact du lancement, note neuve, note commune, texte mis en forme, cellule de tableau. Test sur les messages réseau : aucun texte tapé après le lancement ne part chez les autres.
- Réactions : cinquante personnes qui cliquent vite, débit mesuré ; onglet resté sur l’ancienne version ; mouvement réduit.
- Vote : 0, 1 et 200 objets ; zone vide ; objet supprimé, déplacé ou verrouillé pendant le vote ; personne qui part ; visiteur.
- Droits : un test négatif côté serveur par commande réservée à l’animateur.
- 390 px, clavier seul, lecteur d’écran. Écrans regardés. Relecture par `enterprise-reviewer`, et `enterprise-security-reviewer` pour les points 1, 2, 4 et 10.

**Résultat.** À remplir par la sous-session.
