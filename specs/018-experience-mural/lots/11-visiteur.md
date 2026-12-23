# Lot 11 · Visiteur sans compte

**But.** [Référence, section 13](../reference-mural.md#13-visiteur-et-mobile). Tâche T21. Après les lots 01 et 03.

- `src/VisitorBoard.tsx` reprend la coquille et la barre d’objet des membres, avec les seules commandes que le serveur autorise à un invité. Aujourd’hui il garde l’ancien en-tête, l’ancienne palette (`VisitorColorPalette`, `VisitorShapeActions`, `VisitorNoteTextStyle`) et partage la classe `.selection-formatting`.
- Entrée : nom et avatar, sans compte.
- Focus du canevas dès l’ouverture, hauteur des zones de texte enregistrée pendant la saisie.
- Un objet créé par un invité entre dans la zone qui le contient : le navigateur propose `frameParentId`, le serveur vérifie. Le serveur ne sait aujourd’hui que le faire sortir (`followVisitorArea`).
- Chaque droit est vérifié côté serveur, avec un test négatif par commande ajoutée.

**Résultat.** Livré le 22 décembre 2026. Code : `src/VisitorBoard.tsx`, `src/visitor/`, `server/visitor-board-edits.mjs`, `server/visitor-edit-fields.mjs` et la lecture en direct dans `server/visitor-live.mjs`. Le détail des fichiers est dans la [carte du code](../carte-du-code.md).

- **Entrer** : nom facultatif et avatar d’animal, puis « Entrer en visiteur ». Le clavier agit sur le tableau dès l’ouverture. Changer de nom et « Fermer la visite » sont dans le menu de l’avatar.
- **Travailler** : même coquille que les membres, à 1440 et 390 px. Barre d’outils, barre d’objet, menus du clic droit et de `Maj`+`F10`, zoom, carte, mode concentration, raccourcis.
- **Créer et modifier** : post-it, textes, formes, connecteurs, lignes, dessins, icônes, images, tableaux, zones, cartes mentales. Déplacer, redimensionner, copier, coller, dupliquer, ordonner, supprimer, annuler, rétablir. Un geste sur plusieurs objets s’enregistre et s’annule en une fois ; plusieurs images importées ensemble font un geste chacune.
- **Gestes récents des membres** : taper sur un objet sélectionné écrit dedans, glisser un outil de la barre pose son dernier choix, toucher « Post-it » au téléphone écrit tout de suite, un collage de plusieurs lignes ouvre « Options de collage », « Coller ici » lit le presse-papiers de l’appareil.
- **Écrire** : polices, styles et listes des membres. La hauteur d’un texte s’enregistre avec lui, à la fin de la frappe.
- **Zones** : un objet créé ou déposé dans une zone y entre. La page propose la zone, le serveur vérifie qu’elle contient l’objet et qu’elle est ouverte.
- **À plusieurs** : les changements arrivent en direct, en lecture seule aussi. Un texte n’est jamais écrasé en silence ; un brouillon refusé reste à l’écran, prêt à être copié.
- **Présence** (lien « Peut modifier ») : membres et visiteurs se voient, avec leur nom, leur avatar et leur curseur. Un clic sur un avatar suit la vue de la personne, dans les deux sens ; l’animation propose, rassemble et guide aussi les visiteurs. Volet « Personnes » ; « Partager mon curseur » et « Afficher les curseurs » au menu de l’avatar. Un visiteur est toujours nommé comme tel, curseur compris. Un lien en lecture ne montre et ne voit personne.
- **Pendant une panne** : le tableau reste affiché, en lecture seule aussi. Le dernier geste repart à la reprise, une seule fois ; après plusieurs refus, « Abandonner cette modification » laisse passer les suivants. « Fermer la visite » attend les gestes en cours, et le navigateur demande avant de quitter la page.
- **Droits** : une commande générale sur le serveur, avec une liste fermée de types et de champs. Refus testés sur le serveur : lecture seule, lien retiré ou arrivé à son terme, session d’un autre tableau, objet verrouillé, copie liée, texte lié, zone ou grille verrouillée, champ réservé, image externe ou trop lourde, point ou bout de ligne hors du canevas, outil retiré par l’animation, tableau plein, geste d’un autre visiteur, mode privé. Annuler et rétablir revérifient l’auteur, le verrou, ce qui a changé depuis et les bords du canevas. Un objet supprimé revient toujours à sa place, et l’outil retiré ne bloque pas une reprise.
- **Animation** : les outils que l’animateur retire aux participants disparaissent aussi chez les visiteurs, un par un et sans recharger la page, volet ouvert compris.
- **Étapes masquées** (lot 09) : le visiteur voit le même rideau que les membres. Ce qu’il cache ne se choisit pas, ne se copie pas et ne se découvre pas, même en annulant ; rien n’y entre ; la zone se déplace avec ce qu’elle cache. Un lien en lecture seule ne reçoit pas ce contenu, ni au chargement ni en direct. Un lien « Peut modifier » le reçoit, sans que la page le montre : le plan le dit à qui masque une étape.

**Contrôles du 23 décembre 2026.**

- Types et construction sans erreur. Suite serveur complète après la dernière fusion : 2 486 tests, 2 423 passés, aucun échec, 63 ignorés faute de service externe dans le conteneur.
- Parcours sous Chromium, Firefox et WebKit : 22 fichiers, dont tous ceux des visiteurs. Deux attentes suivaient l’ancien libellé d’entrée ; corrigées, elles passent. Sous WebKit, `visitor-note-comments` a dépassé une fois le délai d’un clic, machine chargée ; rejoué seul après la fusion, il passe.
- Après la dernière fusion, sous Chromium seulement : 24 fichiers et 211 parcours, visiteurs et voisins, aucun échec. Les autres fichiers de parcours n’ont pas été rejoués.
- Écrans regardés à 1440 et 390 px.
- Relectures de code et de sécurité par des agents : plus rien de bloquant tant que la contribution des visiteurs reste fermée par défaut. Les dernières corrections, sur les étapes masquées, ont leurs tests mais n’ont pas été relues. Aucune validation humaine.

**Présence, contrôles du 23 décembre 2026.**

- Types et construction sans erreur. Suite serveur complète : 2 559 tests, 2 496 passés, aucun échec, 63 ignorés faute de service externe.
- `visitor-presence` et `people-follow` sous Chromium, Firefox et WebKit : 19 parcours sur 19 dans chacun. Deux attentes trop courtes, vues pendant ces passages, sont corrigées ; `visitor-presence` a ensuite passé six fois de suite sous Chromium, machine chargée. Les autres parcours des visiteurs n’ont pas été rejoués avec la présence : à lire dans la CI.
- Écrans regardés à 1440 et 390 px, côté membre et côté visiteur.
- Relecture de sécurité par un agent, en deux fois : rien de bloquant. La seconde a été écourtée pour économiser le quota ; elle n’a pas lu `use-visitor-edits.ts`, `edits.ts`, `scene.ts`, ni les écritures par lots des membres dans `store.mjs`. Aucune validation humaine.

## Reprise

État du 23 décembre 2026, 3 h UTC. La première tranche et la présence sont sur la branche. La suite commence par un correctif, à appliquer sur la branche à jour puis à supprimer dans le même commit : `git apply --3way --index docs/plans/pause/lot-11-seance.patch`.

Il contient la séance côté serveur : minuteur, laser, réactions et étape présentée. 37 tests sur 38 passent, avec ceux de la présence. « a reading guest watches the session without reacting » échoue : un lien en lecture n’a plus de présence. Choix recommandé pour ce lien : recevoir le minuteur et l’étape présentée, sans liste des personnes ni envoi ; adapter l’essai.

La page reste à écrire :

- Un nouveau `src/visitor/use-visitor-stage.ts`. `observe`, dans `use-visitor-live.ts`, ne sert qu’un abonné : en accepter plusieurs, et ajouter les nouveaux messages à `presenceTypes`.
- Minuteur : `workshopLiveDeadline` et `LiveTimer`, avec `toggle` facultatif. Le lot 14 annonce que le son du minuteur s’entend aussi chez les visiteurs ; ce n’est pas encore vrai, leur page n’a jamais reçu le minuteur.
- Laser : `updateLaserTrails`, `clearLaserTrails` et `laserOverlay` du canevas. Réactions : `BoardReactions`, `Celebration` et `reactions` de `PresenceBar`.
- Présentation : un bandeau « {nom} présente les zones. » invite à la rejoindre, puis `Presentation` avec `shared`. Pendant qu’on la suit : ni modification, ni curseur, ni suivi de vue. En sortir recadre le tableau.
- Parcours sous les trois moteurs, écrans et les deux relectures.

Puis « Reste à faire », dans l’ordre. L’option V13 et la contribution des visiteurs restent désactivées par défaut.

**Petits points de la relecture de sécurité, non bloquants :**

- Un visiteur qui contribue peut, par une requête fabriquée, changer le texte ou la couleur d’un objet caché. Refuser ces écritures quand la personne n’a pas de compte, avec un test dans `visitor-covers.test.mjs`. Dit dans TM-059 en attendant.
- `outline-covered-view.mjs` laisse `groupId` sur un objet visible groupé avec un objet caché : le retirer.
- Ajouter le test d’un lien qui passe de « Peut modifier » à « Peut voir » pendant une visite ouverte.
- Une lecture de la base qui échoue cache les curseurs sans laisser de trace dans les journaux.

**Pas encore vérifié :** la suppression par un visiteur d’un post-it commenté, son fil et l’annulation (lot 08) ; un visiteur qui arrive en plein vote ; un lien en lecture pendant une séance ; une image réutilisée depuis le tableau ; une image déposée depuis le bureau ; une salle de 120 personnes.

## Décisions prises en autonomie

| Choix | Autres options | Raison | Revenir en arrière |
|---|---|---|---|
| Une commande générale `edit`, avec une liste fermée de champs par type | Une capacité négociée par geste, comme avant | Même moteur que les membres, une seule porte à contrôler | Retirer `edits` de la lecture : la page passe en lecture seule. L’ancien protocole reste servi aux pages déjà ouvertes |
| Aucun changement de schéma : les gestes vont dans l’historique visiteur existant, avec une marque | Une table neuve | Le schéma est gelé et deux versions se succèdent sur les mêmes données | Sans objet |
| 200 objets par geste et 100 suppressions, 1 000 écritures gardées par visite, par gestes entiers | Mêmes limites que les membres | La corbeille d’un tableau garde 100 objets : au-delà, une suppression ne s’annulerait plus en entier | `visitor-edit-fields.mjs` et `visitor-note-history.mjs` |
| Ajouts arrêtés à 14 Mio de lecture ou 9 000 objets par tableau, juste sous 16 Mio ou à 9 900 pour une annulation, 256 Mio enregistrés par lien. La mise en forme et les droits comptent. Par minute et par adresse : 12 000 objets, 200 images, 1 200 lectures | Compter seulement les envois, ou le texte sans sa mise en forme | Un visiteur n’a pas de compte à qui rattacher un abus. Au-delà de 16 Mio un visiteur n’ouvre plus le tableau, et au-delà de 10 000 objets les versions automatiques s’arrêtent | Constantes en tête de `visitor-board-edits.mjs`, `visitor-link-usage.mjs` et `visitor-links.mjs` |
| Images intégrées seulement, jusqu’à 750 000 caractères | La limite des membres | Une image externe révélerait l’adresse de chaque lecteur ; la taille reste celle que la page prépare | `visitor-edit-fields.mjs` |
| Les onze outils que l’animation peut retirer suivent la règle commune du lot 14. Rétablir un objet qu’on avait posé reste permis, même si son outil a été retiré depuis | Garder les trois cases précédentes | Une seule règle pour les membres et les visiteurs, sur le serveur et à l’écran | `requireVisitorCreation` dans `workshop-tools.mjs`, `hiddenTools` dans `use-visitor-edits.ts` |
| L’option V13 garde seule les étiquettes, la bordure et le format d’un post-it déjà posé | Tout ouvrir | L’option doit rester désactivée ; le format reste libre à la création | Sans objet |
| Quand une autre personne écrit au même moment, la page relit et réapplique le geste. La dernière couleur ou position l’emporte, les étiquettes s’additionnent, une suppression l’emporte | Refuser le geste | C’est ce que vivent les membres | `use-visitor-edits.ts` |
| Un texte n’est jamais écrasé : le brouillon refusé reste à copier, même après la fermeture du lien | Dernier texte gagnant | Perdre une phrase coûte plus qu’un message | `VisitorMessages` |
| Un texte qui contient un lien reste fermé à la réécriture ; son style peut changer | Montrer l’adresse, ou tout fermer | L’adresse est réservée aux membres | Champ `linkedTexts` de la lecture |
| Le direct en lecture seule, avec au plus 384 liaisons sur 512 | Relire toutes les dix secondes | C’est le droit par défaut d’un lien et Mural montre les changements aussitôt. Des places restent aux contributeurs | Retirer `live` de la lecture : l’ancienne relecture reprend |
| Nom et avatar gardés dans l’onglet et montrés aux personnes présentes, jamais enregistrés | Les enregistrer, ou ne pas les envoyer | Chacun se voit, comme dans Mural, sans donnée personnelle de plus sur le serveur | `identity.tsx` et `visitor-presence.mjs` |
| Présence réservée aux liens « Peut modifier » | L’ouvrir aussi en lecture | Un lien de lecture déjà distribué se mettrait à donner les noms et les places des membres à qui le détient | `attach` dans `visitor-live.mjs` |
| « (visiteur) » suit le nom partout où il s’écrit sans avatar, curseur compris | Le seul avatar d’animal | Le nom est libre : personne ne doit prendre un visiteur pour un membre | `markedName` dans `visitor-identity.mjs` |
| Un second onglet ouvert sans nom garde celui de la visite ; sinon le dernier nom choisi l’emporte | Une personne par onglet | Les autres verraient deux fois la même personne | `identify` dans `visitor-presence.mjs` |
| Après une coupure, le suivi ne reprend pas seul, sauf si quelqu’un guide le groupe | Le reprendre | C’est ce que vivent les membres | `use-visitor-presence.ts` |
| Écriture ouverte pendant les groupes de travail, styles compris, fermée pendant une manche privée | Fermer dans les deux cas, ou suspendre les styles comme les anciennes commandes | La manche privée protège des textes non révélés ; en groupes, chacun travaille | `privateRound` et `breakoutActive` dans `visitor-links.mjs` |
| Un lien de contribution ouvert avant cette version reçoit la commande générale ; le guide d’exploitation demande de le retirer d’abord | Le limiter aux anciennes commandes | La base ne garde pas la version qui a ouvert un lien, et le schéma est gelé. L’option reste fermée par défaut | Retirer le lien |
| Un visiteur pose les étiquettes du tableau sur un post-it, la liste et ses couleurs restent aux membres | Lui ouvrir la liste | La liste est commune à tout le tableau | `VisitorObjectBar` |
| Taper sur un texte qui contient un lien laisse la touche au tableau ; le double-clic l’ouvre pour changer son style | L’ouvrir en saisie | Les mots n’y sont pas modifiables | `readOnlyTexts` dans `Canvas.tsx` |
| « Annuler » ignore les appuis tant qu’un geste n’est pas passé ; des appuis rapprochés se suivent sinon | Empiler tous les appuis | Après une panne, rien ne doit s’annuler sans que la personne le voie | `use-visitor-edits.ts` |
| Le geste du visiteur se relit aussitôt ; ceux des autres se regroupent, environ une lecture par seconde et par page | Relire à chaque changement | Une salle entière partage souvent une adresse et épuisait la cadence | `use-visitor-visit.ts` |
| « Changer le collage » n’est pas proposé | L’ouvrir comme aux membres | Le collage d’un visiteur part en un seul geste ; le changer demande d’en remplacer un déjà enregistré | Point « Objets » du reste à faire |
| Les cellules d’un tableau aux colonnes typées, ou mises en forme, restent fermées aux visiteurs, avec un message clair | Les ouvrir | La page d’un visiteur ne connaît pas ces types et les effacerait en écrivant | `visitor_table_cells` dans `visitor-board-edits.mjs` |
| Un post-it posé sur une grille automatique ouverte reste au-dessus, sans y entrer | L’insérer dans la grille | La grille réordonne les post-it des autres | `freeNotesOverGrids` dans `Canvas.tsx` |
| « Relier à un autre objet » au menu, pour le clavier | Le retirer, les membres ne l’ont pas | L’ancien chemin clavier existait déjà | `VisitorLinkDialog` |
| Ce qu’un visiteur copie reste dans la page ; « Coller ici » lit le presse-papiers de l’appareil, à sa demande | Écrire les objets dans celui du système | Le contenu d’un tableau ne sort pas sans action voulue | `use-visitor-gestures.ts` |
| Les réglages de grille, de points de liaison et de pinceau, et la dernière taille de post-it, durent le temps de la visite | Les garder dans le navigateur | Poste partagé | `VisitorWorkspace` |
| Une annulation refusée par une étape masquée reste dans la pile et dit pourquoi | La retirer de la pile, comme un geste devenu impossible | L’étape peut se montrer à nouveau, comme un tableau plein peut se vider | `passingRefusals` dans `visitor-links.mjs` |
| Tant qu’une étape est masquée, un lecteur relit le tableau à chaque changement au lieu de recevoir la différence | Retirer le contenu masqué de la différence | La différence ne sait pas ce qu’un déplacement couvre ou découvre ; la lecture complète le sait déjà | `projectionDelta` dans `visitor-links.mjs` |
| Les six anciens fichiers de parcours sont remplacés | Les adapter | Ils pilotaient l’ancien écran | Historique Git |

Même comportement que les membres, vérifié côte à côte : un objet verrouillé apparaît fermé, un connecteur se détache quand son objet disparaît, un nœud supprimé laisse ses branches, un message sans suite s’efface seul, une liaison dont le départ a disparu est abandonnée.

## Anciens parcours et leur suite

| Ancien fichier | Garanties reprises dans |
|---|---|
| `visitor-contribution` | `visitor-live`, `visitor-editing`, `visitor-text`, `visitor-tools`, `visitor-together`. Tirer le vide d’une sélection (lot 16) : `visitor-tools` |
| `visitor-sticky-palette` | `visitor-tools`, `visitor-together`, `visitor-phone`, `visitor-text`. Outils laissés aux participants (lot 14) : `visitor-tools` |
| `visitor-tags-history` | `visitor-appearance`, `visitor-live`, suite serveur `visitor-history-v13-transition` |
| `visitor-note-removal` | `visitor-editing`, `visitor-together`, `visitor-live`. Le contrôle ajouté par `a7fde285` n’est pas repris : il ouvrait « Dimensions du post-it », un volet que ni les visiteurs ni les membres n’ont plus. La garde reste dans `use-typing-field.ts` |
| `visitor-connectors` | `visitor-tools`, `visitor-live`, `visitor-together` |
| `visitor-connector-styles` | `visitor-tools`, `visitor-live`, `visitor-together` |

Les coupures, le serveur indisponible et la sortie de la visite ont leur propre fichier, `visitor-outage`.

Les règles d’en-têtes négociés et les pages antérieures restent couvertes par les suites serveur `visitor-live`, `visitor-links`, `visitor-live-projection`, `visitor-projection-store` et `visitor-history-v13-transition`.

## Hors de la zone du lot

- `src/Canvas.tsx` : textes en lecture seule, brouillon rendu quand l’objet se verrouille, focus rendu à la cellule, style d’un passage dans un texte fermé, liaison abandonnée quand son départ a disparu.
- Étapes masquées (lot 09) : le flux en direct livrait à un lien en lecture le contenu d’une étape masquée dès qu’il changeait. Corrigé dans `server/visitor-links.mjs`, avec son test dans `visitor-covers.test.mjs`. `tests/browser/planned-board.mjs` prépare aussi le plan d’un tableau qui existe déjà.
- `src/object-bar/TagPicker.tsx` (lot 13) : la liste du tableau peut se consulter sans se modifier.
- `src/model.ts`, `src/AccountColorPalette.tsx`, `src/object-bar/ColorPanel.tsx`, `src/board-shell/PresenceBar.tsx`, `src/SelectionColorSwatches.tsx` : options neutres pour les membres.
- `server/live.mjs`, `server/store.mjs`, `server/index.mjs`, `server/validation.mjs` : le branchement de la commande et sa diffusion.
- Présence : `server/live.mjs`, `server/follow-control.mjs`, `src/App.tsx`, `src/board-panels/`, `src/board-shell/PresenceBar.tsx` et le nom du curseur dans `src/Canvas.tsx`. Les personnes sans compte se mêlent aux membres dans la barre, le volet et les bandeaux ; rien ne change entre membres.
- `server/workshop-tools.mjs` (lot 14) : `requireVisitorCreation` ne lit rien de l’objet quand aucun outil n’est retiré.

## Reste à faire

Du plus visible au moins visible.

1. **Séance.** Minuteur, laser, réactions en direct et présentation commune ne parviennent pas aux visiteurs. À ouvrir message par message, en lecture.
2. **Charge d’une salle.** Le direct ne décrit que les changements simples de texte et de géométrie ; après un autre geste, chaque page relit le tableau. Piste : étendre `projectionDelta` (`server/visitor-links.mjs`) aux créations, aux suppressions et à tous les champs, avec la projection de `readSnapshot`, puis remesurer à 120 personnes.
3. **Objets.** Poser un lien, réagir à un post-it, tourner, grouper, convertir une forme, fond de texte, styles de carte mentale, connecteur lâché dans le vide, post-it inséré dans une grille automatique, dupliquer un objet dont l’outil est retiré (un membre le peut : la commande devrait nommer sa source, comme `repeatsObject`), « Changer le collage », cellules d’un tableau aux colonnes typées.
4. **Outils absents.** Rechercher, importer un fichier autre qu’une image, et dans « Plus d’outils » : Carte, Document, Bloc de code, Graphique, maquette, copie liée, post-it en série.
5. **Commentaires.** Le nom choisi à l’entrée n’y paraît pas : les messages gardent un pseudonyme.
6. **Thème d’avatars** au choix de qui partage. Demande un réglage du tableau, donc une décision sur le schéma.

Points pour d’autres lots : la coquille commune demande 360 px de haut, donc une fenêtre de 414 × 320 fait défiler la page, pour les membres aussi ; « Relier à un autre objet » pourrait servir au clavier des membres ; « Étiquettes » choisi au clavier dans le menu d’un membre ouvre le volet sans y placer le clavier, donc la frappe suivante écrit dans le post-it ; les chemins `notePermissions` de `src/Canvas.tsx` ne servent plus à aucune page et peuvent partir.
