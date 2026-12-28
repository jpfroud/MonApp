# Lot 121 · T146 — Défauts d’usage et d’apparence qui restent (1.0.5)

**But.** Corriger les défauts d’usage relevés par les enquêtes B, C, D, I et K sur `7ae1d12c`, après les avoir reproduits sur la tête actuelle (`62510811`).

**État.** Deux tranches en local, pas de push avant le « DÉGEL ». Les restes sont listés plus bas.

## Résultat

Chaque point a un essai qui échoue sur `62510811` et passe avec la correction.

| Point | Ce qui change |
|---|---|
| D30 | Une note écrite hors connexion dans deux onglets garde les deux textes. Chaque onglet a sa suite d’écritures : elles ne sont plus reprises comme une seule, et la réunion attend la réponse aux écritures de l’autre. Si elle échoue, le texte revient dans « Texte non ajouté ». |
| D7, B48 | Un texte changé entre-temps se dit sans parler de recherche. |
| D35 | La bulle du chat du curseur se pose à côté de la barre d’outils, plus dessous. |
| D41 | « Supprimer la zone et son contenu » s’arrête si un objet y est arrivé pendant la question ; de même pour un tableau garni. |
| K1, K41 | Qui anime choisit un objet verrouillé avec Ctrl+Maj+clic puis le déplace, ou le coupe avec Ctrl+X. Un membre reste devant le verrou. Ctrl+C était déjà permis (lot 108). |
| K28 | Maj, ou Ctrl+Maj, et glisser depuis un objet verrouillé trace un cadre ; sans mouvement, l’objet se choisit. |
| K29 | Ctrl+Alt+N, M, X, L et C répétés posent côte à côte. |
| K16 | La barre d’un post-it dessiné ouvre son croquis (crayon et gomme) au lieu des réglages de texte. |
| K24 | Une étape du plan se glisse à la souris par toute sa ligne ou sa tuile. |
| B10, B25, B26 | Le bord opposé reste en place à la taille minimale ; saisir une poignée sans la tirer ne change rien ; le coin le plus proche répond. |
| B12, C80 | Entrée valide une dimension ; une valeur impossible rend la vraie. |
| B15 | Un dessin choisi puis coupé à la gomme garde tous ses morceaux choisis. |
| B28 | Échap fait sortir du groupe ouvert au clavier. |
| B29 | Un bout de connecteur reposé à la même attache n’ajoute pas d’étape. |
| B54 | Couper une zone garnie hors connexion parle de la connexion. |
| C9 | Aligner des zones emmène leur contenu, choisi ou non avec elles ; chacune garde le sien même si elles se superposent. |
| C10 | Un objet placé hors de sa zone par ses coordonnées la quitte. |
| C82 | Un planificateur verrouillé garde sa place et sa largeur : retirer ou ajouter une colonne y est refusé, avec un message qui le dit. Règle validée par le pilotage le 28 décembre 2026. |
| C60 | Au téléphone, une date de la vue Kanban s’affiche entière. |
| C34 | L’aide dit que le repli d’une branche reste. (Texte seul, sans essai.) |

Sans essai propre : C34 (texte), le message de D7 et B48 (essais existants accordés au nouveau texte, geste hors connexion de D7 non rejoué), Ctrl+Alt+M, X et C de K29.

## Contrôles

- Essais du lot sous Chromium, Firefox et WebKit ; 21 parcours voisins sous Chromium (184 essais). Les suites entières restent à la CI.
- Suite produit entière jouée une fois, avant les corrections de relecture : onze fichiers en échec. Rejoués ensuite machine calme, avec les fichiers touchés : 94 réussis, 3 ignorés, et les 5 écarts attendus du banc.
- Relecture par un agent neuf en lecture seule : aucun bloquant, quatre importants, tous corrigés avec un essai ; mineurs 5 et 7 corrigés sans essai propre, 6 corrigé par le même calcul que la souris. 
- D30 relue à part, par un second agent neuf. Trouvé et corrigé : droit d’écrire retiré, un seul des deux textes revenait (défaut ancien) ; la réunion échouait dans plusieurs ordres de refus ; un mot tapé dans les deux onglets se doublait. La correction, relue à son tour, laissait un doublon rare et n’incluait pas les cellules page ouverte : corrigés. Huit essais rouges avant, verts sous les trois moteurs ; ces deux derniers points n’ont pas été relus. Toutes les suites refusées se réunissent maintenant en une fois, quand la dernière a sa réponse.
- Reste de cette relecture : entre le retrait de l’ancien brouillon et l’ajout du texte réuni, une page tuée à cet instant perdrait le texte. Le cas ordinaire est concerné aussi, avant ce lot.
- Fusionné avec la 1.0.4 (lot 123) : la réunion des onglets passe par le même mécanisme que les refus reçus quand la page s’en va (`src/leaving-page.ts`). Sans lui, un texte était perdu : essai rouge avant, vert sous les trois moteurs.
- Pas de regard sur écran à 390 px en dehors de l’essai du Kanban.

## Non reproduits, sans correction

- **D6** : le texte d’un onglet fermé hors connexion part de l’onglet resté ouvert, qu’il soit lui-même coupé ou non. Essais gardés dans `two-tabs-offline`.
- **C70, C71** : un texte dans une zone se redimensionne ; annuler ne déplace plus un objet verrouillé depuis. Déjà corrigés par la 1.0.4.
- **D45** : écartée par l’enquête elle-même (0 sur 6).

## Restes

- **Pas commencés** : K27, K32 (volet du planificateur), K59 (plus de 200 objets), K77 ; B4, B17, B46, B49, B52 ; C5, C11, C29, C30, C31, C32, C42, C55, C73 ; D5, D34 ; I9, I12.
- **K59** : la limite est écrite à trois endroits, le presse-papiers (`src/clipboard.ts`), le rangement (`src/App.tsx`) et le lot du serveur (`server/validation.mjs`). Un découpage doit tenir sous une seule annulation : à faire avec le lot 112.
- **C55** : détacher un objet verrouillé sans le bouger demande d’assouplir une règle du serveur (`releaseAreas`, `server/frame-hierarchy.mjs`).

## Propositions à trancher

- **I22**, journal des opérations jamais purgé : l’enquête a mesuré 707 octets par modification, soit environ 0,7 Go par million. Rien n’a été effacé ni remesuré. Annuler, l’historique, les versions et la reprise d’un envoi lisent ce journal. Proposition : le documenter dans l’exploitation avec une alerte sur la taille, puis décider d’une durée de garde par tableau dans un lot à part.
- **I29**, `/api/ready` reste à 200 quand le disque de la base est plein : la sonde ne fait que lire, exprès (`isDatabaseReady`). La passer à 503 couperait aussi la lecture à tous. Proposition : garder la sonde et surveiller l’espace disque de la base.

## Décisions prises en autonomie

- **Ctrl+Maj+clic arme le déplacement** pour qui anime, avec le mécanisme de « Déplacer sans déverrouiller ». Autre option : tout clic simple. Écartée : un fond d’atelier partirait par accident. Retour : retirer `onLockedPick`.
- **La mise en forme d’un objet verrouillé demande toujours de le déverrouiller**, conformément à la consigne du lot, qui ne cite que copier, couper et déplacer.
- **D41 refuse et explique** au lieu de supprimer seulement l’ancien contenu : la personne revoit la zone avant de recommencer.
