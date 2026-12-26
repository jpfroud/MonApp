# Lot 15 · Administration

**But.** Une partie « Administration » claire et complète, comparable à celle d’un espace de travail Mural. Tâche T30. Après le lot 04.

**Demande.** Le propriétaire, 22 décembre 2026 : « c’est bien d’avoir une partie "admin" aussi j’imagine qu’il y a ça dans mural, peut être que c’est déjà prévu ».

**État vu par la session parente** (1440 px). « Gérer l’organisation », dans la colonne de l’accueil, est réservé au propriétaire de l’organisation. Une page y empile dix sections repliées : membres et invitations, groupes d’annuaire, connexion SSO, invitations aux activités, liens visiteurs, classification, détection des informations, classification automatique, rétention et gel, journal d’audit. Les fonctions existent (`src/WorkspaceLibrary.tsx`, `src/Organization*.tsx`, `src/DirectoryGroups.tsx`) ; la présentation date d’avant le nouvel accueil.

**Référence publique**, à lire avant de dessiner : `support.mural.co`, « Manage your workspace », « Members page in the company dashboard », « Add admins to your workspaces, rooms, and murals », « Deactivate and reactivate members and guests ». Compléter `reference-mural.md` d’une section courte avec les adresses lues. Ne jamais se connecter à Mural.

## À livrer, sans changement de schéma ni de droits

1. Une page Administration avec sa propre navigation, une adresse par rubrique, et des rubriques regroupées : Vue d’ensemble, Membres, Groupes et connexion, Partage et visiteurs, Données et classification, Journal d’audit.
2. **Vue d’ensemble** : nombre de membres, de salons et de tableaux, invitations en attente, réglages à vérifier. Seulement ce que le serveur sait déjà et que cette personne a le droit de lire ; aucun titre de tableau privé.
3. **Membres** : une vraie table avec recherche, tri, filtre par rôle, invitation, changement de rôle et retrait avec confirmation, qui dit ce que deviennent les contenus.
4. Chaque rubrique existante garde toutes ses fonctions et ses refus. États vides, chargement, erreurs, clavier, 390 px.

## Miniatures des tableaux chargés

Demande du propriétaire, 22 décembre 2026 : « la miniature d’un tableau dans mural c’est ce qu’il y a dans le tableau en miniature, pas un dessin générique ». Le lot 10 le fait déjà (vu à 1440 px par la session parente). Reste un cas : au-delà de 1 200 objets, 4 Mo lus ou 6 Mo de dessin (`src/home/board-previews.ts`), la tuile reste un fond à points, comme un tableau vide.

- Montrer une vraie miniature aussi pour ces tableaux : lecture allégée côté serveur, avec les mêmes droits que l’ouverture du tableau, et dessin simplifié des petits objets. Sans changement de schéma.
- Vérifier les images importées, les zones, les connecteurs et les tracés dans la miniature, et sa mise à jour après une modification.
- Aucun texte d’une note privée ni auteur anonyme dans cette réponse. Mesurer le coût avec 50 tableaux.

## À proposer, sans le développer

**Fait** : [fiche du lot 18](18-administration-avancee.md).

Lister, avec ce que chaque point demande en droits ou en données, ce que Mural offre et qui manque ici. À examiner : plusieurs administrateurs, désactiver puis réactiver un compte, distinguer membres et invités, transférer les contenus d’une personne qui part, administrer plusieurs espaces ensemble. Le propriétaire choisit ensuite. La facturation est hors sujet.

**Vérifier.** Un membre ordinaire et un visiteur n’atteignent ni la page ni ses données, y compris par l’adresse et par l’API. Écrans regardés à 1440 et 390 px. Relecture par `enterprise-reviewer` et `enterprise-security-reviewer`.

**Résultat.** Livré le 22 décembre 2026.

- **Page Administration** : sa propre colonne, six rubriques, une adresse par rubrique (`#administration=<espace>&rubrique=<nom>`), retour du navigateur, saisies gardées d’une rubrique à l’autre. Les réglages sont ouverts d’emblée.
- **Vue d’ensemble** : membres, salons, tableaux et invitations en attente avec leur limite, puis les réglages à vérifier, chacun avec un lien vers sa rubrique. Des nombres seulement, aucun titre.
- **Membres** : table avec recherche, tri, filtre par rôle, accès aux salons, tableaux possédés et statut. Un crayon ouvre les accès, enregistrés d’un coup ; « … » retire la personne, dit ce que deviennent ses contenus et, si le retrait est refusé, pourquoi. Sous 1 240 px, la table passe à deux colonnes.
- **Menu sous le nom de l’espace** : inviter, gérer, changer d’espace, créer une organisation.
- **Miniatures** : tout tableau montre maintenant son contenu, quelle que soit sa charge. Le serveur prépare une lecture allégée (`GET /api/boards/:id/preview`), avec les droits et les masques de l’ouverture. La miniature suit chaque modification.

**Coût des miniatures** (Chromium, temps total par tuile, de la lecture au dessin).

| Tableau | Lecture entière | Lecture allégée |
|---|---|---|
| 300 notes | 234 ms | 133 ms |
| 1 500 notes et images | 628 ms | 265 ms |
| 4 000 notes | 1 336 ms | 287 ms |
| 9 000 notes | 2 886 ms | 132 ms |

Pour 50 tableaux chargés, 127 224 objets : 21,7 Mo au lieu de 41,6 Mo. La première préparation occupe le serveur 2 s en tout, 117 ms au plus par tableau ; les suivantes 70 ms en tout. La mémoire du serveur passe de 124 à 310 Mo, dont 24 Mo au plus de miniatures gardées ; les mêmes tableaux lus en entier la portent à 360 Mo. Le premier écran de l’accueil est complet en 1,8 à 2,4 s. Mesures refaites trois fois sur la version finale : les premières annonçaient 1,4 s et 228 Mo.

**Écarts.**

- Plusieurs administrateurs, comptes désactivés, transfert des contenus, membres et invités, plusieurs espaces : [lot 18](18-administration-avancee.md).
- Invitations en attente : un nombre et une date d’expiration, sans révocation. Canevif invite par lien, sans adresse. La révocation est au lot 18.
- Le rôle d’une personne se change salon par salon ; l’espace n’a qu’un propriétaire.
- Pas d’actions sur plusieurs lignes, ni de date d’arrivée ou de dernier accès : ces dates ne sont pas enregistrées.
- Miniatures : un texte illisible à cette taille devient un trait clair ; au-delà de 3 Mo d’images par tableau, les suivantes deviennent des blocs neutres.

## Contrôles

- **Suite produit** complète sur `74fe912d` : 2 124 tests, 2 065 réussis, 0 échec, 59 ignorés par leurs propres conditions. Après la dernière fusion, les tests des deux côtés : 161 réussis, 3 ignorés, 0 échec.
- **Parcours navigateur**, tous les fichiers sous Chromium, sur `51e01ee6` : 368 fichiers, 1 295 réussis, 4 ignorés, 1 échec. L’échec, `private-workshop:508`, est déjà relevé dans [integration.md](integration.md) ; rejoué seul, il échouait une fois sur trois, et passe six fois sur six après la fusion. Après la dernière correction et une fusion de la branche, 84 fichiers, tous ceux qui passent par l’accueil, l’administration ou le compte et ceux que les autres lots venaient de changer : 398 réussis, 0 échec. Après la fusion suivante, 11 fichiers des deux côtés : 64 réussis, 0 échec. Avant ces fusions, les parcours d’historique et de refus avaient été répétés 18 fois : 180 réussis, 0 échec.
- **Firefox et WebKit** : joués par la CI, pas ici. Sur `12f3ffc8`, qui contient le lot et ses premières corrections, ses 13 parcours passent sous les deux moteurs. Les corrections de `9771deea` et `8538c11c`, avec leurs quatre parcours nouveaux, attendent la passe suivante.
- **Écrans regardés** à 1440 et 390 px : les six rubriques, les boîtes de retrait et d’accès, l’accueil avec 50 tableaux. Après ces fusions, revus : la table des membres, les boîtes d’accès et de retrait, l’accueil et ses miniatures. Largeurs 1 240, 1 100 et 900 px contrôlées par un parcours.
- **Tableaux tirés au hasard** : 526 tableaux et 116 955 objets dessinés sans erreur, préparation de 26 ms au plus.

## Relectures

`enterprise-reviewer` et `enterprise-security-reviewer`, sur le code et sur la fiche 18. Chaque défaut corrigé a un test, vu en échec avant la correction quand il portait sur un comportement.

- **Serveur** : des dessins hors norme coûtaient trop cher (200 traits de 8 192 points, 1 516 ms ramenées à 140 ; 200 lignes, 22,6 Mo ramenés à 10 Ko) ; une archive conservée proche de sa date limite n’était pas signalée ; une écriture préparée pour un autre compte passait.
- **Écran** : identité expirée confondue avec un refus ; clavier perdu après un retrait ; invitation d’un ancien compte encore affichée ; réglages de partage non relus ; salons illisibles présentés comme absents ; colonne de l’accueil visible un instant à la place de celle de l’administration ; image impossible à décoder qui bloquait les miniatures suivantes.
- **Fiche 18** : pièges ajoutés aux points 1, 5, 6, 7 et 10, et deux défauts existants, points 11 et 12.
- **Relecture des corrections** : une miniature trop lente restait vide jusqu’à la modification du tableau ; des tuiles sorties de l’écran laissaient partir plus de deux dessins à la fois ; « Précédent » cachait une boîte ouverte et bloquait la page ; il ramenait aussi dans un espace refusé, dont le message restait après son retour ; l’échec d’un autre espace faisait croire les salons illisibles ; après un changement de compte, les boîtes Sessions, Archives, Activité et le menu du compte restaient ouverts.
- **Seconde relecture des corrections** : « Précédent » pendant l’enregistrement des accès fermait la boîte et abandonnait les salons restants sans le dire, défaut né de la correction précédente ; après « Précédent », le focus restait sur un bouton caché ; la panne d’un espace voisin s’affichait encore en haut de la page ; des salons pas encore relus étaient dits absents ; un test ne prouvait pas ce qu’il annonçait.
- **Troisième relecture**, rien d’important : « Suivant » vers un tableau coupait encore un enregistrement ; la correction précédente faisait perdre le focus après la création du premier espace, et la recherche ne disait plus que des salons manquaient. L’accueil a repris son code d’avant : seule l’administration lit les salons espace par espace.

**Reste à faire.** Côté code, rien, hors échec que la CI montrerait sous Firefox ou WebKit. Une personne doit encore valider la page, qui change des droits d’accès, et essayer dans Chrome deux « Précédent » de suite pendant un enregistrement : le navigateur peut sauter l’adresse que la page remet, et aucun parcours automatique ne le reproduit.

## Décisions prises en autonomie

| Sujet | Choix | Autres options | Raison, retour en arrière |
|---|---|---|---|
| Adresse d’une rubrique | Dans le fragment, `#administration=<espace>&rubrique=<nom>`, une étape d’historique par rubrique | Un chemin `/administration/…` | Le reste de l’accueil n’a pas d’adresse, et le serveur ne reçoit pas celle-ci. Pour revenir : `src/admin/admin-place.ts` |
| Adresse refusée | Adresse effacée. Une personne extérieure lit le même message, que l’espace existe ou non ; un membre lit « réservée à son propriétaire » | Un seul message pour tous | Ne pas révéler l’existence d’un espace à qui n’en est pas membre. Une identité à revérifier propose « Vérifier mon identité » |
| Entrée | Menu sous le nom de l’espace, comme Mural, **et** une ligne « Administration » dans la colonne pour le propriétaire | Le menu seul | Le propriétaire doit la trouver sans la chercher. Pour revenir : retirer la ligne de `HomeSidebar` |
| Changer d’espace | Dans ce même menu, avec la création d’une organisation | Garder la liste déroulante du navigateur | Même geste que dans Mural |
| Lectures nouvelles | `GET …/overview` et `GET …/members?details=1`, pour le seul propriétaire | Assembler dans le navigateur les lectures existantes | Aucun droit nouveau ; la page tient en deux lectures. L’ancienne liste des membres reste identique |
| Tableaux possédés | Un nombre par personne, jamais un titre | Ne rien dire avant le refus du retrait | Le retrait est refusé tant qu’il reste des tableaux actifs : il faut savoir combien |
| Suspension | Dite seulement si l’annuaire de cet espace l’a décidée | Dire toute suspension | Une décision prise par un autre espace ne regarde pas celui-ci |
| Rôles | Les accès aux salons d’une personne, enregistrés ensemble | Un enregistrement par salon | L’espace n’a que « propriétaire » et « membre », et le lot ne change pas les droits. Mural enregistre aussi d’un coup |
| Réglages | Ouverts, une saisie gardée quand on change de rubrique | Les garder repliés | Chaque rubrique est courte ; Mural les montre ouverts |
| Table étroite | Deux colonnes et un tri par liste sous 1 240 px | Défilement horizontal | Aucune commande cachée hors de l’écran |
| Miniature d’un tableau chargé | Lecture allégée du serveur, dessinée par le même code que l’export | Image préparée sur le serveur ; miniature enregistrée | Aucune bibliothèque nouvelle, aucune donnée stockée, mêmes droits que l’ouverture. Pour revenir : `src/home/board-previews.ts` sait encore lire le tableau entier |
| Images dans une miniature | 3 Mo au plus par tableau, les plus grandes d’abord | Les réduire sur le serveur | Pas de bibliothèque d’images sur le serveur |
| Compte changé dans un autre onglet | Écriture refusée si l’en-tête `X-Canevif-Account` désigne un autre compte ; acceptée s’il manque | Le rendre obligatoire | Un onglet resté ouvert sur l’ancienne version continue de marcher. Le lot 18 le rend obligatoire avec plusieurs administrateurs |
| Coût des miniatures | 10 s de préparation au plus par compte et par minute, puis illustration | Aucune limite | Une personne ne peut pas ralentir les autres. Réglage : `share` dans `server/board-preview.mjs` |
| « Précédent » pendant un enregistrement | Sans effet, même vers un tableau : la boîte reste ouverte jusqu’à la réponse, huit secondes au plus par écriture, comme pour Échap et « Annuler ». Ensuite, « Précédent » la ferme avec sa rubrique. Fermer l’onglet ou quitter le site coupe toujours l’enregistrement | Fermer la boîte, finir en silence et annoncer le résultat ailleurs | Dans Canevif, aucun accès retiré à moitié sans que la personne le sache. Même règle que pour quitter un tableau. Pour revenir : `useHeldAddress` et `addressHeld` dans `src/admin/admin-place.ts` |
| Compte changé, accueil ouvert | Tout se ferme ; le nom de l’ancien compte reste dans le coin, avec le message qui demande de rouvrir la bibliothèque | Passer seul au nouveau compte | Comportement d’avant le lot, vérifié par `library-search` : la page ne change pas de compte sans le dire |
| Homonymes | Adresse dans la table, les boîtes et le filtre du journal ; identifiant court dans le journal | L’adresse partout | Le journal ne montrait volontairement aucune adresse |
| Mot de passe perdu, fichiers, couleurs de l’entreprise | Au lot 18, points 8 à 10 | Dans ce lot | Relevés par l’audit pendant le lot. Ils touchent à la connexion ou demandent des données nouvelles |
| Journal qui déborde, caractères trompeurs dans les noms | Au lot 18, points 11 et 12 | Dans ce lot | Défauts d’avant le lot, communs à toute l’application |
| GStack | Version 1.104.2.0 gardée | Mettre à jour | Version épinglée par le projet |
