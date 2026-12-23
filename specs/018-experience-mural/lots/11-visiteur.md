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

**Séance, 23 décembre 2026.** Code : `server/visitor-audience.mjs`, `server/visitor-presence.mjs`, `server/outline-covers.mjs`, `src/visitor/use-visitor-stage.ts`, `src/visitor/VisitorPresentation.tsx`.

- **Objets cachés** : un visiteur ne change plus rien d’un objet caché par une étape masquée, même par requête fabriquée. L’étape elle-même ne fait que se déplacer, et son contenu la suit ou suit la zone qui le porte. Un visiteur ne commente pas non plus un post-it caché. Le refus vaut aussi pour les commandes des anciennes pages, et pour l’annulation d’un texte tant que l’étape est masquée.
- **Minuteur** : compte à rebours, pause, fin et son choisi par l’animation. Il continue pendant une coupure. Personne ne le règle depuis cette page.
- **Présentation** : « {nom} présente les zones. » invite à la rejoindre. La barre des membres s’affiche, sans ses commandes de conduite. Le tableau ne se modifie pas pendant ce temps. L’invitation écartée se retrouve en haut, sous « Rejoindre ». Une coupure ramène à l’étape atteinte entre-temps.
- **Laser et réactions** : un visiteur voit les deux et réagit.
- **Vote et mode privé** : une manche privée arrête la présentation et ferme les réactions ; qui arrive en plein vote le voit aussitôt.
- **Lien en lecture** : minuteur et étape présentée seulement, sans nom, sans liste, sans envoi. Une étape masquée s’y annonce comme telle.
- **Défaut corrigé** : sous HTTPS, le premier message d’un envoi groupé faisait croire la liaison encombrée. Les suivants, curseurs, liste ou réactions, attendaient ou se perdaient.
- Une lecture de la base qui échoue s’écrit une fois dans les journaux.

**Contrôles de la séance, 23 décembre 2026.**

- Types et construction sans erreur. Suite serveur complète : 2 603 tests, 2 540 passés, aucun échec, 63 ignorés faute de service externe.
- Après la fusion des zones, `visitor-stage`, `visitor-presence`, `visitor-covers`, `visitor-live`, `presentation-bar` et `workshop-live-timer` sous Chromium, Firefox et WebKit : 41 parcours sur 41 dans chacun. Les autres parcours sont à lire dans la CI.
- Écrans regardés à 1440 et 390 px, liens « Peut modifier » et « Peut voir ».
- Relecture de sécurité par un agent, fichiers laissés de côté la dernière fois compris : un constat bloquant et deux importants, corrigés avec leurs essais négatifs. L’étape masquée elle-même pouvait changer de taille ou de mise en forme, un objet caché pouvait suivre une zone sans rapport, et une réaction passait dans l’instant qui suit l’ouverture d’une manche privée. Deux constats mineurs corrigés aussi : le commentaire sur un post-it caché, et une panne de lecture muette. Ces corrections n’ont pas été relues. Aucune validation humaine.
- Constat mineur laissé : si l’objet présenté glisse sous une étape masquée sans changer d’étape, un lien en lecture ne l’apprend qu’à l’étape suivante. Non relus : le vote d’un visiteur sur un objet caché, le stockage des commentaires et la charge réelle.

**Pas encore vérifié :** la suppression par un visiteur d’un post-it commenté, son fil et l’annulation (lot 08) ; une image réutilisée depuis le tableau ; une image déposée depuis le bureau ; une salle de 120 personnes. Le droit d’un lien ne se change pas en place : passer à « Peut voir » demande un nouveau lien, et retirer l’ancien ferme la visite, ce qu’essaie déjà `visitor-presence.test.mjs`.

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
| Un visiteur ne déplace pas non plus un objet caché seul, même sous son rideau ; un essai qui l’admettait attend maintenant le refus | Ne refuser que le texte et le style | Une seule règle, plus facile à vérifier : ce qu’on ne voit pas, on ne le change pas | `guard` dans `outline-covers.mjs` |
| Un visiteur peut encore créer un objet sous un rideau par requête fabriquée | Le refuser aussi | Cela ne change aucun objet caché, et les membres le peuvent aussi. Noté dans TM-059 | `watch`, quand l’objet naît |
| Un lien en lecture lit « Une présentation est en cours. », sans nom | Nommer la personne, comme pour un contributeur | Ce lien ne dit pas qui est là | `visitor-audience.mjs` |
| Une étape masquée présentée laisse la vue d’un lecteur où elle est, avec « Étape masquée » dans la barre | Cadrer la zone neutre | Il faudrait donner un identifiant que ce lecteur ne reçoit pas | `VisitorPresentation.tsx` |
| Une présentation menée depuis le tableau se suit comme les autres, en lecture | Laisser le visiteur modifier, comme un membre | Un seul mode à comprendre ; la quitter rend la main | `VisitorPresentation.tsx` |
| Une même présentation reprend seule après une coupure | Reproposer l’invitation | La personne avait déjà choisi de la suivre | `joined` dans `use-visitor-stage.ts` |
| Le direct d’un lien en lecture, donc le minuteur, reste servi seulement si la contribution des visiteurs est permise sur le serveur | L’ouvrir dans tous les cas | Cette option règle déjà toute la liaison en direct ; l’ouvrir étendrait l’exposition par défaut sans accord du propriétaire | `visitorLive` dans `server/index.mjs` |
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

1. **Séance.** Laser en main d’un visiteur, commentaires et activités pendant une présentation, titres du plan dans la barre. À décider par le propriétaire : servir le minuteur à un lien en lecture quand la contribution est désactivée sur le serveur.
2. **Charge d’une salle.** Le direct ne décrit que les changements simples de texte et de géométrie ; après un autre geste, chaque page relit le tableau. Piste : étendre `projectionDelta` (`server/visitor-links.mjs`) aux créations, aux suppressions et à tous les champs, avec la projection de `readSnapshot`, puis remesurer à 120 personnes.
3. **Objets.** Poser un lien, réagir à un post-it, tourner, grouper, convertir une forme, fond de texte, styles de carte mentale, connecteur lâché dans le vide, post-it inséré dans une grille automatique, dupliquer un objet dont l’outil est retiré (un membre le peut : la commande devrait nommer sa source, comme `repeatsObject`), « Changer le collage », cellules d’un tableau aux colonnes typées.
4. **Outils absents.** Rechercher, importer un fichier autre qu’une image, et dans « Plus d’outils » : Carte, Document, Bloc de code, Graphique, maquette, copie liée, post-it en série.
5. **Commentaires.** Le nom choisi à l’entrée n’y paraît pas : les messages gardent un pseudonyme.
6. **Thème d’avatars** au choix de qui partage. Demande un réglage du tableau, donc une décision sur le schéma.

Points pour d’autres lots : la coquille commune demande 360 px de haut, donc une fenêtre de 414 × 320 fait défiler la page, pour les membres aussi ; « Relier à un autre objet » pourrait servir au clavier des membres ; « Étiquettes » choisi au clavier dans le menu d’un membre ouvre le volet sans y placer le clavier, donc la frappe suivante écrit dans le post-it ; les chemins `notePermissions` de `src/Canvas.tsx` ne servent plus à aucune page et peuvent partir.
