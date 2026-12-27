# Lot 103 · T126 — Photos perdues, imports et tableau dynamique qui faussent des données

**But.** Version 1.0.4 : une photo ajoutée ne disparaît plus en silence ; un tri, une somme ou un import ne change plus une donnée sans le dire.

**État.** Fini en local, relu, **pas poussé** : le lot attend « DÉGEL ». Ensuite : fusionner, rejouer les essais touchés, pousser.

## Causes et corrections

Essais joués d’abord sur `3850382`, où ils échouent, puis sur le code corrigé.

| Point | Cause | Correction | Essai |
|---|---|---|---|
| **G66** photos perdues pendant une saisie, « Présenter » ou « Faire suivre » | La pose vérifiait encore, une fois l’image prête, que rien n’avait bougé, et abandonnait sans un mot | L’image attend la fin de la saisie, avec un message, puis se pose ; une présentation ne l’arrête pas et sa vue ne bouge pas | `photos-kept` |
| **G67** coupure pendant la préparation, une ou plusieurs images, déposées ou collées | Même vérification, sur la connexion | L’ajout s’enregistre comme tout autre dès que l’écriture est ouverte. Droit retiré : la page le dit | `photos-kept` |
| **G93** « Importer une image » | Le volet sautait la fonction qui porte les messages | Il passe par elle | `photos-kept` |
| **G68** recharger pendant l’envoi d’un fichier | Envoi oublié par l’avertissement du navigateur | Compté, comme une image en attente | `photos-kept` |
| **G82, G83** visiteurs | Même silence | Même attente, mêmes messages ; quitter pendant la préparation prévient. L’option reste éteinte | `visitor-tools` |
| **G71** recadrage fermé sans un mot | Toute modification de l’image le fermait | Il suit l’image déplacée ou renommée ; dessin, taille ou verrou changés : il se ferme et dit pourquoi | `photos-kept` |
| **G9** export JSON refusé à l’import | Indentation, qui triplait la taille | Sans indentation. Au-delà de 15 Mo, le fichier est donné avec un avertissement | `photos-kept` |
| **G30** fichiers absents du JSON | Jamais dit | Leur nombre est dit à l’export | `photos-kept` |
| **G85** Entrée dans une date vide | Le champ vide s’écrivait | Seule une date effacée exprès vide la cellule | `dynamic-table` |
| **G95** année « 27 » enregistrée 0027 | Valeur du navigateur prise telle quelle | 2027, aussi dans la chronologie, qui refuse une année inachevée | `dynamic-table`, `timeline` |
| **G75** « 1 200 » absent des sommes | Espaces de milliers refusées | Acceptées, espaces insécables comprises | `table-column-calculations` |
| **G86** dates triées par jour du mois, « -5 % » avant « -12 % » | Tri de texte | Nombres avec leur unité, puis dates dans le temps, puis textes (`src/cell-order.ts`), dans les deux sortes de tableau | `dynamic-table` (produit) |
| **C81, G91, H122** texte d’une colonne « Case à cocher » remplacé | Clic, Entrée et Espace cochaient toujours, même en pleine saisie | Seule une cellule vide ou ☑ se coche | `dynamic-table` |
| **G97** « À faire » en double | Accent composé ou décomposé | Comparaison en forme composée | `dynamic-table` (produit) |
| **A80** dernière ligne, Entrée puis frappe | La cellule restait choisie, donc prête à être remplacée | Elle reste ouverte, curseur au bout | `dynamic-table` |
| **G96** code postal, téléphone, pourcentage d’Excel | Format d’affichage ignoré | Zéros imposés par un code et pourcentages affichés ; toute autre valeur reste exacte (`src/excel-number-format.ts`) | `excel-workbook-parser`, `dynamic-table` (produit) |
| **C85** apostrophe à l’aller-retour CSV | Protection de l’export relue comme du texte | Retirée si le fichier est exactement celui de Canevif. L’export protège toujours | `table-csv`, `board-text-csv` |
| **C86** ligne « sep=; » | Lue comme une donnée | Elle donne le séparateur | `table-csv` |
| Contenus masqués d’Excel et de PowerPoint | Importés sans le dire | Écartés et comptés : feuilles, lignes, colonnes, diapositives, objets | `excel-workbook-parser`, `hostile-office-files` |

## Décisions prises en autonomie

| Décision | Autre option | Raison | Pour revenir |
|---|---|---|---|
| Une image prête attend la fin de la saisie sans limite de temps, et retient qui quitte la page | La poser sans la choisir | Demande du pilotage ; la frappe n’est pas interrompue | `src/images/use-patient-placement.ts` |
| Archive de plus de 15 Mo : fichier donné, avec un avertissement | La refuser, comme avant pour les tableaux mis en forme | Un fichier trop lourd vaut mieux qu’aucune copie | `exportBoard` |
| 03/02 se lit 3 février, sauf si une date de la colonne ne se lit que mois en tête | Suivre la langue de la page | Le tri vaut pour tout le monde | `cellOrder` |
| Un pourcentage importé s’écrit « 7,5 % » ; les sommes le comptent, en pourcentage s’il n’y a que cela, sinon en centièmes | Garder 0.075 | La cellule montre ce que montrait Excel | `numberDisplay` |
| Une cellule qui contient vraiment « '=… » en reçoit une seconde à l’export | La perdre à la relecture | Aller-retour exact | `takesApostrophe` |
| Les attentes de trois essais CSV et d’une somme ont changé | – | Elles décrivaient les comportements C85 et G75, à corriger | – |

## Contrôles

- Essais nouveaux joués d’abord sur le code d’avant : ils échouent. Pas pour la chronologie, ni pour les essais ajoutés après la relecture.
- Chromium, Firefox et WebKit, sur le code final : 17 fichiers et l’essai du visiteur, aucun échec. Un essai y est ignoré sous Firefox et sous WebKit ; aucun de ce lot.
- Chromium, avant les corrections de la relecture : 30 autres fichiers voisins, 287 essais, aucun échec. Non rejoués ensuite.
- Suite produit : 4 027 essais, lancée avant la relecture sur une machine chargée ; 22 échecs. Rejoués à part, il en reste six, identiques sur `3850382` (cinq liés à SQLite, et `access-matrix`, « chaque route écrite dans le serveur est rangée dans la table »). Les essais de tableaux et de CSV ont été rejoués sur le code final.
- `pnpm check`, `pnpm check:texts`, détection de secrets. Fenêtre d’import Excel regardée à 1440 et 390 px.

## Relecture

Un agent neuf, en lecture seule. **Un bloquant, corrigé** : une image, ou un CSV, choisie pendant une manche privée et prête après sa fin partait sur le tableau commun, visible de tous. Déjà dans la 1.0.3. Elle reste maintenant à son auteur, qui la pose ou l’abandonne (`private-objects`, quatre essais). Isolé et transmis au lot 100 pour la 1.0.3.

Corrigés aussi : « Remplacer l’image » attend comme un ajout ; pourcentages comptés dans les sommes ; dates avec heure ; apostrophe écrite par l’auteur ; texte d’une colonne de cases montré dans la vue « Colonnes » ; 30 diapositives comptées sans les masquées.

Laissé : une zone d’atelier verrouillée pendant la préparation, ou un canevas devenu trop petit, refuse encore l’image, avec un message.

## Reste

- Dates de jalon, de l’audit et des autres champs « date » : non reprises ici.
- L’import d’organigramme et de personnes par CSV ne lit pas la ligne « sep=; ».

## Texte proposé pour les nouveautés de la 1.0.4

- **Photos** : ajoutées pendant que vous écrivez, présentez ou perdez la liaison, elles se posent ensuite. Si votre droit de modifier est retiré, la page le dit.
- **Recadrage** : il reste ouvert si quelqu’un déplace l’image, et dit pourquoi il se ferme.
- **Export JSON** : trois fois plus léger. Il prévient s’il dépasse 15 Mo et compte les fichiers qu’il n’emporte pas.
- **Tableaux** : dates triées dans le temps, « 1 200 » compté dans les sommes, année « 27 » lue 2027. Cocher n’efface plus un texte.
- **Import Excel et CSV** : codes postaux, téléphones et pourcentages comme dans le classeur. Lignes, colonnes, feuilles, diapositives et objets masqués : laissés de côté et comptés.
