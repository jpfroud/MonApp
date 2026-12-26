# Lot 49 · Menu et réglages du tableau aussi simples que ceux de Mural

**But.** Le propriétaire a parcouru Mural à l’écran, 23 décembre 2026, « pour que tu complètes éventuellement ce qui manque ou les choses trop différentes sur la manière de faire ». L’écart le plus visible est le menu du tableau : quatorze lignes dans Mural, plus de quarante commandes réparties en sous-menus chez nous (`src/App.tsx`, vers 19 200 ; `src/board-shell/BoardMenu.tsx`).

**Vu dans Mural.** Chevron à côté du titre, un seul panneau sans défilement : Rechercher (Ctrl+F) | Créer, Dupliquer | Favoris, Télécharger (Ctrl+E) | Publier comme modèle, Envoyer vers un écran | Informations ›, Options ›, Navigation › | Journal d’activité, Historique des versions, Neige | Supprimer.

1. **Menu court.** Quatorze lignes au plus, dans cet ordre, sans titre de groupe, avec raccourcis à droite. Les modèles et l’écran interactif restent hors périmètre. Tout ce que Canevif a en plus (vues Kanban, chronologie, jetons, intégrations, imports, accessibilité, groupes d’atelier, archivage…) reste joignable en deux gestes : fenêtre « Réglages du tableau », panneau d’outil concerné, « Partager › Réglages avancés », « Animer » ou fenêtre Actions. Dresser d’abord la table « commande, ancien endroit, nouvel endroit » dans cette fiche ; aucune commande ne disparaît.
2. **Informations ›** au survol, sans fenêtre : créé par, créé le, modifié le et par qui, emplacement (espace, salon).
3. **Navigation ›** au survol : détection automatique avec l’appareil reconnu, souris, pavé tactile, et la case « Cliquer et glisser pour déplacer la vue », une phrase chacun.
4. **Options ›** : « Réglages du tableau » et « Gérer les personnes ».
5. **Fenêtre « Réglages du tableau »**, une seule, bouton « Enregistrer » actif après un changement : nom, couleur du canevas en quatre pastilles et une couleur libre, taille infinie ou personnalisée, son du minuteur avec « Écouter », thème d’avatars des visiteurs (animaux, musique, voyage), « Transformer les liens collés en contenu ». Aujourd’hui ces réglages sont dispersés ; les deux derniers manquent. Le thème et l’interrupteur se rangent sans changer le schéma SQLite (réglages existants, drapeau de `snapshot`) ; sinon, le dire et les laisser au lot 44.
6. **Neige** : flocons légers derrière les barres, pour soi seul, coupés par « animations réduites » et sans effet sur la fluidité.
7. **Journal d’activité** : chaque ligne montre une vignette de l’objet créé ou supprimé, avec « Récupérer » ; un lot se déplie. Comparer et compléter.
8. **Historique des versions** : comparer la frise, son bandeau « sélection seulement » et son cadre bleu à la description de la [référence](../reference-mural.md), corriger ce qui diffère.
9. **Objet ajouté depuis un panneau quand la vue est très dézoomée** (sous environ 30 %) : la vue se rapproche en douceur jusqu’à le rendre lisible, 40 % dans la vidéo, et le titre s’ouvre à la saisie. Panneau « Tableaux et zones » : grandes tuiles illustrées, une phrase chacune, la zone en premier.
10. **Barre de présentation** en bas : précédent, « 1/1 », suivant, pointeur, minuteur, confettis, plein écran, plan, « Terminer ». Comparer ordre et contenu.

## Table « commande, ancien endroit, nouvel endroit »

« Réglages » désigne la fenêtre « Réglages du tableau » (menu › Options, ou « Actions »). Toute commande rangée dans « Réglages » est aussi dans « Actions » (Ctrl+/).

| Commande | Ancien endroit | Nouvel endroit |
|---|---|---|
| Rechercher dans le tableau | Menu | Menu, en premier |
| Nouveau tableau, Dupliquer | Menu | Menu ; aussi « Actions » |
| Ajouter aux favoris, Exporter | Menu | Menu |
| Créé, modifié, emplacement | Fenêtre « Informations du tableau » | Menu › Informations, au survol |
| Informations du tableau (description, statut) | Menu | Menu › Informations › Informations du tableau ; aussi « Actions » |
| Détection automatique, Souris, Pavé tactile, Cliquer et glisser | Menu › Navigation | Menu › Navigation, avec une phrase chacun |
| Gérer les personnes | « Partager » | Menu › Options ; « Partager » reste |
| Discussion du tableau, Journal d’activité, Historique des versions | Menu | Menu |
| Archiver, Quitter le tableau | Menu | Menu, en dernier |
| Renommer | Menu | Réglages › Général, champ « Nom du tableau » ; « Actions » › Renommer le tableau |
| Couleur du canevas | Affichage › Apparence du tableau | Réglages › Général ; la fenêtre « Apparence » reste (« Plus de couleurs ») |
| Taille du canevas | Affichage › Apparence du tableau | Réglages › Général ; la fenêtre « Apparence » reste |
| Son du minuteur | Animer › Minuteur | Réglages › Général ; le minuteur le garde |
| Avatars des visiteurs, Transformer les liens collés | N’existaient pas | Réglages › Général |
| Apparence, Couverture, Vue de départ, Vérifier l’accessibilité | Menu › Affichage | Réglages › Affichage |
| Grille, Curseurs, Partager mon curseur, Dimensions des formes, Voir hors limites | Menu › Affichage | Réglages › Affichage |
| Vue Kanban, Chronologie, Table des cartes | Menu › Vues et présentation | Réglages › Vues et présentation |
| Plan de présentation, Ordre de présentation, Présenter, Prévisualiser le prototype | Menu › Vues et présentation | Réglages › Vues et présentation ; la barre du haut garde Plan et Présenter |
| Fichiers du tableau, image, CSV, Excel, Word | Menu › Insérer et importer | Réglages › Insérer et importer |
| Mermaid, Draw.io, organigramme CSV, copie liée | Menu › Insérer et importer | Réglages › Insérer et importer |
| Notifications, Intégrer en direct, Jetons de lecture API, Jetons de création de notes | Menu › Accès et collaboration | Réglages › Accès et collaboration |
| Classification du tableau, Déplacer vers un salon | Menu | Réglages › Accès et collaboration |
| Résultats des votes, Question à choix, Activités, Groupes d’atelier, Présentation commune, Enregistrer l’écran | Menu › Atelier (si l’on n’anime pas) | Réglages › Atelier dans le même cas ; « Animer » sinon, inchangé |

**Vérifier.** Captures avant et après à 1440 et 390 px, trois moteurs ; clavier, lecteur, animateur, éditeur, visiteur ; menu entier visible à 768 px de haut. Les parcours qui passaient par l’ancien menu sont adaptés, jamais retirés (`openBoardMenu`, `showBoardOptionsGroup` dans `tests/browser/support.mjs`).

**Résultat.** Menu de treize lignes pour un propriétaire, entier à 768 px de haut. Points 1 à 10 livrés, sauf la couleur libre du canevas et les tuiles du point 9, confiées au lot 51 ; limites ci-dessous.

- **Réglages partagés** (thème d’avatars, liens collés) : `server/board-settings.mjs`, dans une ligne masquée de `board_objects`, sans changer le schéma, comme les étiquettes. Un duplicata les garde. Seules les pages qui les connaissent les reçoivent.
- **Thème d’avatars** : l’animal du visiteur ne change pas dans les messages ; le dessin et le nom se déduisent du thème. Un lien en lecture ne l’apprend jamais.
- **Neige** : flocons en CSS, sans travail pour le canevas, cochée pour soi seul jusqu’à la fermeture de la page.
- **Journal** : vignette (famille, forme, couleur, jamais le texte) sur les ajouts et les suppressions ; au moins trois ajouts ou suppressions sans pause font une ligne à déplier, et « Récupérer » rend ceux qui peuvent l’être, d’un geste qui s’annule en une fois. Un objet déjà récupéré ailleurs n’arrête pas les autres ; le volet en fait le compte.
- **Historique** : courbe d’activité derrière la frise, cadre bleu et « Sélection seulement » sur une version passée.
- **Présentation** : l’ordre était déjà celui de Mural ; le bouton de fin dit « Terminer ». Un participant à la présentation d’une autre personne garde « Quitter ».
- **Vue éloignée** : sous 30 %, un objet posé depuis un panneau ou tiré de la barre se rapproche jusqu’à 40 %, ou moins s’il ne tiendrait pas dans la vue. Au-dessus, la vue ne bouge pas. Les tuiles du panneau « Tableaux et zones » reviennent au lot 51, sur décision du pilotage.

**Preuves (23 décembre).** Écrans du menu, des réglages, du journal et de l’historique regardés à 1440 et 390 px. Points 1 à 8 et 10 : 18 fichiers de parcours sous les trois moteurs ; ceux qui échouaient, essais à accorder et un défaut du journal, corrigés puis rejoués. Point 9 : 21 fichiers sous Chromium, où `board-dock-add` et `area-in-place` ont échoué (le second accordé au lot 40, puis vert), et 12 sous Firefox et WebKit. Suite produit entière jouée une fois, sous forte charge : 7 lignes en échec, vertes une fois leurs fichiers rejoués à part. Relectures : `enterprise-security-reviewer` (points 1 à 5) et `enterprise-reviewer` (6, 7, 8, 10), rien de bloquant, les points importants corrigés sauf les essais notés aux limites. Le point 9 et les corrections de la seconde relecture n’ont pas été relus. Suites entières finales : à lire dans la CI.

## Décisions prises en autonomie

- Les noms de Canevif restent (« Nouveau tableau », « Exporter », « Archiver »), déjà connus de l’aide et des parcours. « Discussion du tableau » reste au menu : elle porte la pastille des messages non lus.
- « Informations » dit « Propriétaire » et non « Créé par » : le serveur ne garde pas le créateur d’un tableau transmis.
- Les réglages partagés, le nom et la taille reviennent au propriétaire ; la couleur reste ouverte aux éditeurs et le son à qui anime, comme avant.
- « Apparence du tableau » reste une fenêtre à part pour la grille et les guides.
- Le point 8 garde notre « Enregistrer une version » au lieu du « + » de Mural : le bouton dit ce qu’il fait.

## Limites

- Le journal garde 100 suppressions récupérables par tableau : au-delà, le bouton dit « Récupérer 100 sur 105 ».
- Supprimé, un objet d’une étape masquée montre dans le journal son type, sa forme et sa couleur, jamais son texte ; le type s’y lisait déjà avant ce lot.
- La neige passait devant la barre de l’objet sélectionné : levé par le [lot 90](90-neige.md), qui remplace ces flocons.
- Le Firefox des essais plante pendant l’analyse axe d’`organization-guest-files` et d’`organization-space-colors` ; même plantage sur la branche sans ce lot.
- Sans essai propre : réglages dans une organisation sans preuve SSO, dernier auteur pendant et après une manche anonyme, absence des réglages dans l’export, les versions, la recherche et l’API.
- `board-dock-add` échouait par moments avant ce lot : un document posé à 135 px du centre. Il passe, une fois joué, depuis la fusion du lot 53, qui a changé cet essai.
- **Couleur libre du canevas : non faite.** Une contrainte SQLite n’accepte que les fonds de la liste ; à étudier avec le lot 44.
- La carte d’accueil d’un visiteur montre un animal tant que le tableau n’est pas ouvert, même avec un autre thème.
- Le nom et la couleur n’ont pas de contrôle de version : entre deux onglets, le dernier enregistrement gagne, comme avant ce lot.
- Un contributeur en projection qui n’a rien reçu depuis un changement de thème peut garder l’ancien dessin jusqu’à la prochaine modification.
