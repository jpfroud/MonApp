# Lot 138 · T161 — Préparer la 1.0.6

**But.** Relire ensemble les lots réunis pour la 1.0.6, corriger, éprouver, puis geler avec la rigueur de la [1.0.5](132-version-1-0-5.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** Gelée sur `678fa2ee`. Passe verte, image et essais réels réussis. Détail : [contrôles](../../../docs/operations/publication/controles.md).

**Règle d’arrêt.** Bloque un défaut nouveau par rapport à la 1.0.5, ou une perte par un geste ordinaire. Le reste va dans les limites connues.

## Relecture de l’ensemble

### Premier passage : lots 122, 125, 135 et 136, et leurs rencontres

Trois agents neufs en lecture seule, page et serveur, sécurité, puis lot 135 ; un quatrième sur les corrections.

| Corrigé | Déjà en 1.0.5 | Essai rouge sans le correctif |
|---|---|---|
| **Bloquant.** À plusieurs pods, l’étoile « favori » échouait sur tout tableau que ce pod ne tient pas | Non | `pod-relay` |
| Chaque export prenait le verrou d’écriture commun, même sans rien à inscrire au journal : le service pouvait attendre avec lui. Il lit d’abord ; s’il a écrit, les droits se relisent avant l’envoi | Non | `long-gestures` ; la relecture des droits est sans essai |
| Un visiteur supprime un texte puis annule : le fond et l’étape revenaient sans que les pages ouvertes l’apprennent | Non | `visitor-covers` |
| Un commentaire renvoyé seul après cinq secondes pouvait paraître sous un autre compte, connecté entre-temps dans un autre onglet | Non | `comment-account`, côté serveur |
| Lien visiteur protégé : le compte des essais se revoit juste avant chaque calcul | Non | `passphrase-tries` |
| Export JSON : la fenêtre ne disait plus qu’il contient les étapes masquées | Non | `hidden-step-exports` |

### Deuxième passage : lot 133, et ses rencontres avec 125, 135 et 136

Un agent neuf. **Aucun bloquant.**

| Corrigé | Déjà en 1.0.5 | Essai rouge sans le correctif |
|---|---|---|
| Texte collé avec une adresse : sa hauteur était estimée, puis corrigée plus tard. Après une reprise du texte, le collage ne s’annulait plus | Oui | `link-cards` |
| Le même, verrouillé puis déverrouillé : son annulation était refusée. Vu par le banc, graine 16031 | Oui | `link-cards` |
| Téléchargement que le journal ne peut pas noter : le refus dit pourquoi et invite à réessayer | Non | `board-export-audit` |

### Troisième passage : lot 134, visiteurs d’abord

Un agent neuf. **Aucun bloquant** : six importants, trois mineurs.

| Corrigé, nouveau depuis la 1.0.5 | Essai rouge sans le correctif |
|---|---|
| Tableau aux colonnes typées : ses mots mis en forme manquaient en SVG, et dataient en PDF, en PowerPoint et en présentation | `table-word-files` |
| Nom de choix ou filtre tapé, puis un clic hors du volet : perdu | `table-column-views` |
| Un visiteur coupait un tableau qui porte un lien sous un mot, et ne pouvait plus le coller | `visitor-table-links` |
| Tableau intégré : les adresses sous les mots, les vues et les choix absents des cellules ne sont plus publiés | `table-extras` |
| Modèle : les choix d’une colonne « Personne » n’y entrent plus | `table-extras` |
| Vue ajoutée : un mot en lien s’ouvrait sans montrer son adresse. Elle s’affiche en entier, puis un second geste l’ouvre, comme sur le tableau blanc ; visiteurs compris | `table-word-links` |
| Un geste de visiteur rétabli n’ajoute aucun lien | `visitor-table-links`, sur la règle seule |

Laissé : un très grand tableau aux réglages presque pleins peut dépasser 8 192 points et se faire refuser à la copie. Rare, non reproduit.

### Quatrième passage : lot 127, et ses rencontres

Un agent neuf. **Aucun bloquant** : trois importants, trois mineurs.

| Corrigé, nouveau depuis la 1.0.5 | Essai rouge sans le correctif |
|---|---|
| Un texte annoncé « gardé sur cet appareil » s’effaçait à la déconnexion faite depuis l’accueil. Il attend le retour de son auteur, chiffré, puis part | `writing-losses` |
| Une page 1.0.5 du même navigateur l’effaçait après deux heures. Il se date maintenant de façon à durer ses quatorze jours | `writing-losses`, sur la date |
| Session finie sur un tableau ordinaire : les textes commencés attendent leur auteur dans cet onglet | `hidden-writing` |
| Cellule d’arabe ou d’hébreu : un mot en gras faisait passer la ligne à gauche | `right-to-left`, en SVG |

Laissé : en SVG, une étiquette ou un nom de tableau qui mêle hébreu et ponctuation peut ne pas suivre l’ordre de l’écran ; une cellule quittée à l’instant où la session se renouvelle, puis est refusée, peut perdre son texte (déjà en 1.0.5, lu, non reproduit).

### Cinquième passage : lot 128, et ses rencontres

Un agent neuf. **Aucun bloquant, aucun important**, cinq mineurs. Quiz, minuteur et calcul des votes n’y ont pas été relus : le lot n’y touche pas côté serveur.

| Corrigé | Essai rouge sans le correctif |
|---|---|
| « Fermer la visite » dans un onglet : un second onglet du même lien proposait de revenir au tableau, sans le lien | `workshop-ends` |
| Ajout de plusieurs étapes au plan arrêté par une coupure : rien ne le disait | `workshop-ends` |
| « L’animation a coupé les réactions » restait affiché une fois les réactions rendues | Sans essai |

Laissé : une page 1.0.5 restée ouverte, qui anime aussi, garde les réactions coupées sans pouvoir les rendre ; recharger la page suffit. « Le plan contient déjà ces objets » peut aussi viser des objets supprimés entre-temps.

### Sixième passage : les corrections du cinquième

Un agent neuf. **Aucun bloquant**, trois importants et trois mineurs, tous vérifiés dans le code.

| Corrigé | Essai |
|---|---|
| Même parcours, étendu aux textes des fenêtres | `hidden-writing`, rouge sans le correctif sous Chromium |
| Même parcours : une page ouverte ailleurs effaçait ce texte. Apporté par la correction précédente, jamais publié | `hidden-writing`, même essai |
| Texte rendu à son auteur : le tableau ordinaire passait pour protégé jusqu’au départ | `tests/product/hidden-writing` |
| Onglet fermé pendant « Fermer la visite » : l’autre gardait ce départ sans limite de temps ; dix secondes maintenant | Sans essai |
| Ajout au plan interrompu : le nombre annoncé pouvait être faux d’une étape. Le tableau demande de vérifier le plan | `workshop-ends` |

### Septième passage : lot 130, et ses rencontres

Un agent neuf. **Aucun bloquant, aucun important**, quatre mineurs, tous apportés par le lot.

| Corrigé | Essai rouge sans le correctif |
|---|---|
| Un visiteur entendait « Sans texte » sur une carte synchronisée qui montre un titre | `spoken-board` |
| Téléphone tourné en écrivant dans un post-it déjà là : la vue d’avant ne revenait pas | `turned-while-writing` |
| Mac : Cmd+Option+F, Z, Y, D ou G lançait la commande sans Option | `spoken-board` |
| Départ qui attend la fin de l’enregistrement : une aide technique qui clique ailleurs sans appui ne l’arrêtait pas | Sans essai |

Non vérifié : vrais lecteurs d’écran, Mac, iPhone et claviers physiques.

### Huitième passage : lot 137, code et sécurité

Deux agents neufs. **Deux bloquants**, nouveaux ; aucun critique, élevé ni moyen côté sécurité ; sept mineurs, tous corrigés.

| Corrigé | Essai rouge sans le correctif |
|---|---|
| Bloquant. « Précédent » changeait la page de l’accueil sous une fenêtre ouverte : l’emplacement d’un tableau en création suivait, sans le dire | `home-share-finish`, H97 |
| Bloquant. Même geste : une fenêtre ouverte depuis une tuile se fermait sans question. « Précédent » vaut maintenant Échap pour la fenêtre, et la page dessous reste. Une page qui a son adresse, comme une rubrique de l’administration, se quitte toujours avec sa boîte, comme en 1.0.5 | `home-share-finish`, H97 |
| Ouvrir un objet pour y écrire déplaçait la vue même quand il se voyait bien, et sur téléphone sans la rendre. Vu aussi par la CI. La vue ne bouge que si l’objet est surtout caché, jamais sur téléphone | `area-in-place`, `composed-typing`, `workshop-ends` |
| Liens d’invitation préparés et pas encore copiés : fermer demande d’abord | `home-share-finish`, K51 |
| Déconnexion refusée deux fois : « Réessayer » ne la refaisait plus | Sans essai |
| Nouvelle recherche : l’espace choisi reste | Sans essai |
| Lien gardé par une page 1.0.5 pendant la mise à jour : il sert encore une fois | Sans essai |
| Traces d’un compte à la fin de sa session, nom de visiteur compris ; phrase de la demande d’accès | Sans essai |

### Neuvième passage : point 10 du lot 135 et grands gestes du 125, code et sécurité

Point 10 : lu, sans défaut. Grands gestes, deux agents neufs : **un bloquant**, un important ; côté sécurité, rien de bloquant ni d’important.

| Corrigé, nouveau | Essai rouge sans le correctif |
|---|---|
| Bloquant. Grouper ou dissocier des textes ou des formes posés sous les post-it d’une grille était refusé ; la 1.0.5 l’acceptait. La grille se range ensuite, comme avant | `group-batch` |
| Important. Groupe écrit, accusé perdu, page reprise par l’autre version : le geste s’annonçait refusé alors qu’il était fait. Les deux versions partagent maintenant le même reçu | `group-batch` |

Laissé : « Grouper » manque au clic droit entre 201 et 600 objets, le raccourci et la palette y suffisent ; au-delà de 200 objets, une page qui passe d’un pod 1.0.6 à un pod 1.0.5 juste après l’écriture se croit refusée ; deux grands groupes par seconde passent, comme pour les zones.

### Dixième passage : lot 131, sécurité deux fois, code et rencontres

Trois agents neufs. **Un bloquant**, d’effet modéré ; côté sécurité, rien de bloquant ni d’élevé.

| Corrigé, nouveau | Essai |
|---|---|
| Bloquant. Visiteur en lecture, animateurs montrés : « +N » n’ouvrait rien, et au téléphone certains animateurs restaient hors d’atteinte | `visitor-animators`, rouge sans le correctif |
| Vue « Tableau » ajoutée : dates sous leur forme brute, à l’écran, à la lecture et dans un export | `table-column-views`, rouge sans le correctif |
| Sauvegarde préparée pendant qu’un masque ou un droit change : elle ne part plus | `covered-elsewhere` |
| Sauvegardes de plusieurs tableaux : la règle des étapes masquées vaut déjà au serveur ; un essai la garde, et la page dit combien manquent | `covered-elsewhere` |
| Vu par la CI. Import Mural d’un espace : son salon neuf y inscrivait l’importateur, ce qui bloquait l’import. Un salon préparé pour les tableaux d’autres personnes reste fermé à qui le crée | `mural-import`, `editor-invitations`, rouges sans le correctif |
| Vu par la CI. La pastille du nombre de notifications contredisait le nom annoncé du bouton « Mon compte » | `comment-preview`, rouge sans le correctif |
| Hors connexion, qui anime ne pouvait plus exporter un tableau à étapes masquées ; le fichier part, avec un avis | Sans essai |

Laissé, au choix d’une personne : les droits d’inviter et de créer un salon s’ouvrent dès la mise à jour, comme le propriétaire l’a accepté, et les nouveautés le disent ; l’export CSV du journal ne signale pas une ligne retenue ; changer les règles des membres s’inscrit sans dire laquelle. L’aperçu d’un déplacement ne dit pas encore qu’un espace conserve le tableau : le refus vient à la confirmation, sans rien modifier. Une date dont un mot est mis en forme reste brute.

### Trouvé par la CI, nouveau, corrigé

- « Texte non ajouté » montrait du texte technique autour de la phrase à rendre (lot 133) : `board-facilitators`.
- Coller puis couper aussitôt retirait l’objet collé en laissant l’ancien contenu dans le presse-papiers (lot 136) : `undo-rest`.
- Brouillon de tableau rouvert après une coupure : il ne disait plus sur quels réglages il s’appuyait, et pouvait écraser les vues changées depuis par quelqu’un (lot 134) : `table-fields-drafts`.
- Ctrl+E ouvrait l’export pendant qu’on écrit un texte dans un volet (lot 133) : `board-frame-format-exports`.

### Laissé, sans perte

- Mise à jour pod par pod : après une connexion d’entreprise finie sur un pod en 1.0.6, une page servie par la 1.0.5 ouvre l’accueil au lieu du tableau demandé.
- Une lecture lente dont le second essai est refusé s’arrête à 17 secondes.
- La 1.0.5 ne connaît pas la ligne « fichier téléchargé » du journal : pendant la mise à jour ou après un retour, dans un journal plein, elle la range avec les modifications et en efface d’autant. Elle ignore aussi `CANEVIF_AI_SPACES`.
- Zone supprimée par « Zone seule » alors qu’une flèche rangée dedans est reliée à la zone : le premier essai peut demander d’attendre, le second passe. Lu, non reproduit.
- Un nœud de carte mentale allongé près d’une étape masquée, puis Tab : la relecture craignait une boîte trop petite. Non reproduit, même avec des réponses retardées ; un essai le surveille (`mind-map-neighbours`).
- Copier ou retirer plus de 200 objets : si quelqu’un change un seul d’entre eux avant « Annuler », toute l’étape se perd. Déjà en 1.0.5 jusqu’à 200.
- Modifier, déplacer ou résoudre un commentaire ne nomme pas le compte affiché. Déjà en 1.0.5.

## Rouges de CI, causes établies

| Rouge | Cause |
|---|---|
| `pod-relay`, 1012 au lieu de 1008 | L’essai. Une personne retirée du tableau : le pod qui porte sa page l’apprend aussi par la base et peut la couper (1012) avant que l’adieu du pod du tableau (1008) ne lui parvienne. Rejoué à coup sûr en retardant cet adieu de 40 ms. Relais inchangé depuis la 1.0.5. Dans les deux cas, plus rien n’arrive à la page et chaque pod refuse son retour ; l’essai vérifie maintenant ces deux points, qu’il ne regardait pas |
| Parcours arrêtés en masse par « 429 », `3a89bef1` | Le lot 135 limite les inscriptions par réseau, et un seul serveur de la CI sert tous les parcours. Le serveur d’essai en admet 10 000 ; le plafond livré passe de 100 à 300 |
| `outline-nesting:289`, `outline-navigation:425`, `presentation-outline:641` | Voulu, lot 136 : l’étape revient avec l’objet que le journal remet. Chaque essai vérifie ce retour, et qu’un autre objet du même identifiant n’en hérite pas. Un lien vers l’étape, copié avant la suppression, reste périmé |
| `organization-sso-runtime`, `scim-runtime` | Voulus, lot 122 : message de réglage en français ; retour de connexion marqué `/?oidc=signed`, adresse interne et fixe, sans droit ni jeton |
| `table-copies:147` | Voulu, lot 136 : « Couper » écrit dans le presse-papiers au moment de la touche, avant de rien retirer. L’essai regardait l’ancien chemin |
| `type-grid:118` | Voulu, lot 136 : l’objet qui reste s’annule, l’autre est laissé tel quel, et la page le dit |
| `handles-and-fields:71` | L’essai allait plus vite que la page ; même rouge avec la vraie 1.0.5 quand les réponses tardent de 250 ms |
| `table-everyday:56`, WebKit, deux fois | Un défaut, déjà en 1.0.5, établi par la trace. À moins de 6 px du bord, un double-clic n’ouvre la cellule que par la poignée du trait. Deux clics en moins de 20 ms touchaient le tableau avant qu’elle existe : il se choisissait seulement. Le tableau ouvre maintenant la cellule lui-même. L’essai neuf retire la poignée : le même geste échouait à coup sûr dans les trois moteurs |
| `connector-cells:51`, WebKit chargé, ici | Un défaut, déjà en 1.0.5 (3 rouges sur 24, ici comme là-bas). Le bout d’une liaison accrochée à une cellule se trouve sur un trait du tableau, dont la poignée le recouvrait au survol : tirer le bout changeait la taille du tableau. Tant que la liaison est choisie, les poignées de ce tableau s’effacent. L’essai pose maintenant la main avant d’appuyer : rouge sans le correctif dans les trois moteurs |
| `hidden-writing:246`, WebKit chargé, ici : 7 sur 24 | L’essai. Sa coupure laissait parfois passer l’écriture : la note était enregistrée, rien ne se perdait. La coupure se fait maintenant dans la page : 40 sur 40 |
| `leaving-while-saving:37`, WebKit, une fois | L’essai. Il changeait l’adresse avant que l’accueil l’écoute ; il attend maintenant l’accueil |
| `workshop-interruptions:229`, WebKit, une fois | L’essai, trop court. La trace montre la page du membre figée environ trois secondes, puis « Temps écoulé » affiché, une demi-seconde avant la fin de l’attente. La cause de cet arrêt n’est pas établie ; 24 verts sur 24 ici. L’attente couvre maintenant les dix secondes d’affichage |
| `focus-table:121`, vues « Colonnes » | Voulu, lot 134 : un menu remplace les boutons. L’essai y passe et vérifie toujours où va le clavier |
| `private-workshop:592`, une fois | Le hasard. La place d’un texte repris sans auteurs se tire au sort sans regarder l’objet d’origine : elle tombe à moins de 60 de son bord 0,28 % du temps, mesuré sur 200 000 tirages. L’écarter trahirait l’auteur. Code inchangé depuis la 1.0.5 ; l’essai refuse maintenant la place exacte du bord |
| `focus-table:140` et `administration:62`, trois moteurs, passe de `b825e9b3` | Un défaut, apporté par la première version de la correction de « Précédent », jamais publié : elle retenait aussi une adresse tapée et les rubriques de l’administration. Corrigé ; essais inchangés |
| `home:194`, Firefox, une fois | Un défaut, ancien : 7 fois sur 25 sous charge, 6 sur 25 avec la vraie 1.0.5. À la création du premier salon, le clavier allait par moments sur « Accès et réglages » et non sur le titre. L’accueil donnait le clavier au titre après l’affichage, parfois plus tard que `keep-focus` ; il le fait maintenant avec. 25 sur 25 ensuite |
| `visitor-workshop:23`, WebKit, une fois au lot 130 et une ici | Un défaut. « Fermer la visite » pouvait afficher « Visite indisponible » : la liaison coupée relançait une lecture, refusée, qui remplaçait le départ. Un essai rejoue cette suite de réponses : rouge sans le correctif sous WebKit seul |
| `library-import-menu:50`, WebKit, une fois | Un défaut. WebKit refuse parfois le clavier à l’instant où une fenêtre se ferme ; la seconde demande arrivait après que `keep-focus` eut choisi un voisin. Elle part maintenant aussitôt. Sous charge : 7 rouges sur 70 avant, 40 verts sur 40 après |
| `private-workshop:1078`, WebKit chargé, une fois | L’essai. La fenêtre d’explication vient après 0,7 s de calme ; les clics envoyés de l’extérieur s’écartaient davantage sur une machine chargée. Ils partent maintenant de la page, à son heure. Rouge si les clics ne comptent plus comme activité |
| `pod-trials`, suite entière chez le lot 134 | La charge. À charge égale, deux passages alternés avec la vraie 1.0.5 : tous verts, mêmes attentes ; la CI le passe |
| `board-plain-text` | Voulu, lot 133 : 2 000 objets au lieu de 200 |
| `live-health`, compte en dette, 370 ms | L’essai : sur une machine lente, il mesurait avant que la retenue commence. Il attend maintenant qu’elle ait commencé |

## Bancs à graines neuves

| Banc, lots 122, 125 et 136 (`724aca30`) | Graines | Résultat |
|---|---|---|
| Annuler sans cesse, avec pannes, deux pods | 16001 à 16003 | Sans défaut |
| Croquis | 16021 et 16022 | Sans défaut |
| Gestes au hasard, 0 et 30 objets | 16031 à 16033 | 16031 rouge, par moments ; la vraie 1.0.5 aussi. Corrigé, voir le deuxième passage : 6 rouges sur 12 avant, 8 verts sur 8 après |
| Deux pods de versions différentes, avec la vraie 1.0.5 (lot 133 compris) | 16041 à 16043 | Sans défaut |

Ensemble réuni, tous les lots de la 1.0.6. Une correction du groupement est venue ensuite (`b825e9b3`), avec ses propres essais.

| Banc, `231b1384` | Graines | Résultat |
|---|---|---|
| Annuler sans cesse, avec pannes, deux pods | 17001 à 17003 | Sans défaut |
| Croquis | 17021 et 17022 | Sans défaut |
| Gestes au hasard, 0 et 30 objets | 17031 à 17036 | 12 verts sur 12 |
| Deux pods de versions différentes, avec la vraie 1.0.5 | 17041 à 17043 | Sans défaut |

120 personnes, 5 000 objets, `b825e9b3` face à la vraie 1.0.5, trois passages chacune en alternance :

| | 1.0.5 | Tête |
|---|---|---|
| Accusé médian | 104 à 105 ms | 102 à 105 ms |
| Accusé, 95ᵉ centile | 169 à 199 ms | 156 à 181 ms |
| Arrivée, 95ᵉ centile | 1 245 à 1 252 ms | 887 à 979 ms |

Après l’arrivée du lot 131 (`ec3f904f`), graines 18001, 18002, 18021, 18031 à 18034 et 18041 à 18043 : sans défaut, dont 8 verts sur 8 au hasard et cinq pages croisées sur cinq.

## Page d’une version, serveur de l’autre

- Vraie 1.0.5 (`1fe58579`) et tête (`724aca30`), lots 122, 125 et 136 : cinq parcours sur cinq, dans les deux sens. Rejoué sur l’ensemble (`231b1384`) : cinq sur cinq.

## Étape 0007 en vrai, k3s à trois nœuds

Paquet d’essai de `ec3f904f`, vrais ZIP de la 1.0.5 et de la 1.0.4. Le banc (`changement-postgres`) vérifie maintenant qu’une table ajoutée arrive vide, et qu’un réglage des membres fait en 1.0.6 se retrouve après le retour et la remontée. Refait au gel, avec la 1.0.0 à un pod.

| Départ | Mise à jour, retour, remontée | Coupure la plus longue |
|---|---|---|
| 1.0.5, plusieurs pods | 229 tables identiques à chaque passage, réglage gardé | 0 ms |
| 1.0.4, un pod | 229 tables identiques à chaque passage, réglage gardé | 9 s |

## Gel sur `678fa2ee`

- **Passe `52535227202`**, verte au premier essai : Chromium 3 817, Firefox 3 774, WebKit 3 778, aucun échec. Image de la CI `sha256:e5ef9d54…`.
- **Essais réels**, sur cette image et ses ZIP : [contrôles](../../../docs/operations/publication/controles.md).
- **PowerShell tué à chaque commande** : 21 reprises sur 21. Le banc donnait toujours à PowerShell le même numéro de processus, ce qu’un PC ne fait pas : un conteneur resté de la coupure d’avant portait alors le même nom. Il le change maintenant à chaque lancement.
- **Failles** : EXC-06 seule pour l’image de Canevif. Pour celle de PostgreSQL, les 18 acceptées et une nouvelle, CVE-2026-160591 dans `vim`, publiée le 27 décembre, présente aussi avec la 1.0.5. Acceptée par le propriétaire le 29 décembre 2026 ([EXC-09](../../../docs/security/controls.md#exceptions)), elle seule.

## Décisions prises en autonomie

| Choix | Autre option | Pourquoi, et comment revenir |
|---|---|---|
| 300 inscriptions par réseau en cinq minutes, accord du pilotage | 100 | Une salle de 120 personnes. Revenir : `CANEVIF_REGISTRATIONS_PER_NETWORK` |

## Reste

- Une relecture humaine de la sécurité reste à faire.
