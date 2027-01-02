# Questions et décisions

| ID | Sujet | Statut (ouvert/proposé/validé/rejeté) | Options / preuve | Décision / justification | Validateur / date |
|---|---|---|---|---|---|
| D-001 | Périmètre et premier incrément | Validé | Directive de réalisation en autonomie et recette complète après présentation du premier parcours | Réaliser le tableau collaboratif en premier et garder l’inventaire de parité comme cap | Directive de l’utilisateur, 2026-11-29 |
| D-002 | Stack et architecture de la version locale | Validé | ADR-0002 et vérifications de rendu et de synchronisation | React, Canvas 2D, Node.js et SQLite WAL en mono-instance. Hébergement partagé à qualifier | Réalisation en autonomie, 2026-11-29 |
| D-003 | Politique de confidentialité et accès IA | Ouvert | À valider par le responsable | — | — |
| D-004 | Stratégie de versions des outils agentiques | Ouvert | Auto-update stable ou mises à jour contrôlées | — | — |
| D-005 | Plateforme CI et promotion des versions | Ouvert | GitHub/GitLab/autre | — | — |
| D-006 | Utilisation de Codex avec GStack en mode consultatif | Validé | Directive explicite de poursuivre en autonomie après communication du mode consultatif sous Windows | Appliquer les revues GStack et conserver la preuve autonome de la recette et de la CI | Directive de l’utilisateur, 2026-11-29 |
| D-007 | Licence du projet | Validé | AGPL, tous droits réservés, MIT-0, Unlicense. [Licences des composants](../../specs/018-experience-mural/lots/86-depot-professionnel.md#licences-tierces) | The Unlicense : le code de Canevif est placé dans le domaine public. Les composants tiers gardent leur licence | Propriétaire, 26 décembre 2026 : « Mettre Unlicense » |

Les décisions techniques structurantes deviennent un ADR. Ne jamais remplir le validateur au nom de l'utilisateur.

## Décisions prises en autonomie, à relire à la recette

Consigne du propriétaire, 22 décembre 2026 : prendre le choix recommandé et le tracer. Aucune ligne ci-dessous n’est validée par lui. Les choix propres à un lot sont d’abord dans sa fiche, sous le même titre.

| ID | Sujet | Choix retenu | Autres options | Raison, retour en arrière |
|---|---|---|---|---|
| A-001 | « Un vrai clone de Mural » | Mêmes fonctions, mêmes gestes, mêmes emplacements et mêmes résultats. Nom, logo, icônes, dessins et textes restent originaux | Reproduire aussi l’apparence exacte | Le propriétaire a demandé au départ une interface originale ; les visuels et la marque de Mural ne nous appartiennent pas |
| A-002 | Portée de l’autonomie | Elle couvre le développement et les préversions. Fusion de la PR, déploiement, données réelles, options désactivées par défaut et dépenses restent au propriétaire | Tout inclure | Gestes difficiles à annuler, réservés par ses consignes précédentes |
| A-003 | Tous les lots en même temps | Neuf sessions de plus ; elles poussent après le choix du commit de la préversion | Attendre la préversion pour les ouvrir | Gain de temps sans déstabiliser la préversion |
| A-004 | Administration | Développer aussi plusieurs administrateurs, la désactivation des comptes et le transfert des contenus (lot 18) | Seulement les lister | Mural les offre. Lot séparé, donc retirable |
| A-005 | Bibliothèque de contenu | La construire sans service extérieur payant ni clé, selon la fiche du lot 17 | Attendre un choix du propriétaire | Aucune dépense, aucun envoi de données à un tiers |
| A-006 | Écarts avec Mural | Audit complet dès maintenant, puis lots supplémentaires avant la clôture | Le faire au lot 12 | Les écarts visibles se corrigent avant la recette |
| A-007 | Commandes d’animation | Mode privé, rassembler, laser et modification du plan réservés aux animateurs, contrôlés par le serveur. Présenter reste ouvert à tous (lot 14) | Les laisser à tous les éditeurs, comme avant | Règle de l’aide de Mural. Une règle par commande, donc modifiable séparément |
| A-008 | Publication d’une préversion | Publier dès que Chromium et les jobs hors navigateur sont verts. Échecs Firefox et Safari, et défauts connus, écrits dans le guide | Attendre les trois moteurs verts | Le propriétaire attend une version à essayer. Les trois moteurs restent exigés à la clôture |
| A-009 | Durée de la CI | Parcours en six parties par moteur, une seule passe à la fois par PR | Garder trois parties | Résultat plus tôt ; mêmes scénarios, aucun retiré |
| A-010 | Commentaires | Posables partout sur le tableau, et plus seulement sur un objet (lots 08 et 14) | Seulement sur un objet | Comme dans Mural |
| A-011 | Icônes et images | Icônes libres livrées avec l’application (lot 21). Pas de recherche d’images sur Internet | Brancher un service d’images | Il faudrait un service extérieur, une clé et l’envoi des recherches à un tiers : au propriétaire de choisir |
| A-012 | Adresse collée | Affichée en carte, sans aller chercher le titre ni l’image de la page (lot 23) | Lire la page distante | Aucune sortie réseau par défaut depuis le serveur |
| A-013 | Texte des autres pendant la frappe | Lot à part (42), sauf la perte de texte à deux, corrigée en premier | L’ajouter au lot 20 | Touche à l’historique, au mode privé et à la charge avec 120 personnes |
| A-014 | Ordre des lots restants | D’abord ce qui fait perdre ou montrer du contenu, ensuite ce qui se voit le plus | L’ordre des numéros | Le quota est la vraie limite |
| A-015 | Lien pour « toute personne ayant un compte » | Développé, mais livré éteint (lot 22) | L’ouvrir d’emblée | L’inscription est libre : quiconque reçoit le lien pourrait créer un compte et entrer. Au propriétaire de l’allumer |
| A-016 | Taille visée pour une organisation en SSO | 5 000 comptes au total, 200 membres au plus par espace (précision du propriétaire, 23 décembre), 500 connectés, 120 éditeurs sur un tableau, 20 000 tableaux (lot 43) ; une seule instance, limite mesurée | Passer tout de suite à plusieurs instances et PostgreSQL | Le propriétaire annonce des centaines à des milliers de personnes. Mesurer avant de changer l’architecture ; chiffres à confirmer par lui |
| A-017 | Plusieurs pods, dimensionnés à chaud (demande du propriétaire, 23 décembre ; repère : 45 000 personnes) | PostgreSQL dans un pod dédié des descripteurs OpenShift, réalisé en dernier : décision du propriétaire, 23 décembre (lot 44). Placé après sa recette par la session parente | Le faire avant la recette | 113 fichiers du serveur contiennent du SQL propre à SQLite : les fonctions passent d’abord. L’ADR 0005 reste à valider |
| A-018 | Venir de Mural (demande du propriétaire, 23 décembre) | Par l’API de Mural, avec l’accès de l’organisation, dans un outil à part (lot 45) | Lire la base de Mural | Service hébergé : aucune copie de base n’est proposée publiquement. Aucun appel à Mural pendant le développement (article 2.5 de ses conditions) |
| A-019 | Visiteurs dans OpenShift (demande du propriétaire, 23 décembre, confirmée le 24) | Liens et contribution permis par défaut dans le modèle, `CANEVIF_VISITOR_LINKS=1` et `CANEVIF_VISITOR_CONTRIBUTION=1` (94c76e18) | Les laisser éteints | Il l’a demandé pour les prochaines préversions. Risques : TM-060 et TM-061 |
| A-020 | Bases pendant l’étape B du lot 44 | PostgreSQL choisi par réglage ; SQLite est restée la base par défaut jusqu’à la partie B2, qui l’a retirée : PostgreSQL seul désormais | Retirer SQLite dès l’étape B | Les préversions continuent pendant que le propriétaire essaie. A-017 est mis à jour : l’ADR 0007 est accepté depuis le 24 décembre |
| A-021 | IA (demande du propriétaire, 24 décembre) | Tout service compatible OpenAI, réglé par l’exploitation, plusieurs modèles à la fois (lot 68). Permise hors des espaces au départ | La refuser hors des espaces | Rien n’apparaît sans réglage. Reste au propriétaire : accepter le risque TM-080 avant un usage par d’autres personnes |
| A-022 | Langues (demande du propriétaire, 24 décembre) | Français, puis anglais, par parcours entiers (lot 69) | Tout traduire en une fois | Plusieurs milliers de textes ; la sixième préversion n’attend pas |
| A-023 | Données SQLite au retrait de SQLite (propriétaire, 24 décembre : « Pas besoin de reprendre les données. ») | L’étape B2 du lot 44 part d’une base PostgreSQL vide, sans reprise | Garder l’outil de reprise et le retour vers SQLite | Seules des données d’essai existent. L’ancien volume n’est jamais effacé par le guide |

## Décisions prises en autonomie dans les lots

Reportées des fiches des lots 18 à 55, et du lot 12, le 23 décembre 2026. **Aucune n’est validée par le propriétaire** ; celles qui attendent son choix sont réunies dans le [guide de recette](en-attente.md#à-décider-par-vous). Une ligne par décision, abrégée : la fiche donne la raison et le retour en arrière. Les lots 08 à 11 et 13 à 16 gardent les leurs dans leur fiche ; le lot 44 n’en a pas.

### [Lot 18 · Administration avancée](../../specs/018-experience-mural/lots/18-administration-avancee.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-18.1 | À montrer au propriétaire à la recette : la transmission au retrait. Elle donne à la personne choisie l’accès à des tableaux que le propriétaire de l’espace ne pouvait pas ouvrir. Il choisit « Moi » par défaut, voit un nombre et jamais un titre | — |
| A-18.2 | Quatre réserves au lieu de deux : un membre peut répéter les partages de ses propres tableaux, et le motif d’une classification ne doit partir ni avec eux, ni avec les contenus | — |
| A-18.3 | L’effacement du journal va par paquets de 100 : une réserve pleine demande quelques millisecondes à compter. La lecture ignore tout de suite ce qui dépasse | — |
| A-18.4 | Une invitation utilisée garde la personne pour sujet dans le journal, comme avant : la remplacer par l’identifiant du lien casserait le filtre « Objet » et les lectures par programme. Le journal ne dit donc pas quel lien a servi | — |
| A-18.5 | Révoquer une invitation déjà utilisée répond 404 : la personne est peut-être entrée. Révoquer deux fois ne se plaint pas | — |
| A-18.6 | La commande des comptes est dans `server/`, déjà empaqueté. Un compte qui garde un mot de passe local n’est rattaché à l’annuaire que s’il est désigné ; de même pour le propriétaire d’un espace | — |
| A-18.7 | Une personne qui modifie sans cesse ses tableaux ferait échouer chaque confirmation de son retrait. Après un premier refus, la boîte relit et prévient ; la confirmation suivante vaut pour tout ce que la personne possède à cet instant | — |
| A-18.8 | L’ancien retrait sans destinataire est aussi refusé quand il reste une archive récupérable | — |
| A-18.9 | Les marques U+200E, U+200F et U+061C restent admises dans un nom de personne : l’arabe et l’hébreu s’en servent | — |
| A-18.10 | Vingt administrateurs au plus, en plus du propriétaire ; vingt et un après une cession, car l’ancien propriétaire le devient toujours | — |
| A-18.11 | Une proposition vaut sept jours. Elle n’est montrée qu’aux deux personnes concernées, et l’administrateur n’en est pas averti | — |
| A-18.12 | L’en-tête `X-Canevif-Account` et le rôle affiché ne sont obligatoires que si le contrat est actif : sans lui, le comportement d’avant ne change pas | — |
| A-18.13 | Une invitation d’invité aura sa propre table, sans ligne parmi les invitations ordinaires. Sinon une image antérieure ferait entrer un membre | — |
| A-18.14 | La base elle-même empêche d’être à la fois invité et administrateur | — |
| A-18.15 | Le journal passe à cinq réserves : nominations, cession et retraits ont la leur, qu’un administrateur ne peut pas vider en renommant des salons | — |
| A-18.16 | À valider par le propriétaire. L’ancien propriétaire reste simple membre au lieu d’être retiré d’office : la commande ne touche à aucun tableau | — |
| A-18.17 | Le journal écrit « exploitation » comme auteur, sur deux lignes : l’ancien propriétaire, puis le nouveau. Il ne dit pas qui a lancé la commande | — |
| A-18.18 | Pas de sauvegarde imposée : la commande se défait en échangeant les deux personnes | — |
| A-18.19 | L’invitation ne préremplit pas le type : c’est un lien à copier, sans adresse, donc sans domaine à lire | — |
| A-18.20 | Un invité ne change pas la classification et ne pose pas de copie liée, même s’il écrit dans le tableau. Il peut copier un contenu : l’empêcher seulement dans la bibliothèque ne protégerait rien | — |
| A-18.21 | Quitter puis revenir : cinq départs par jour et par personne, puis attendre le lendemain. Ces règles de plafond valent aussi sans le contrat, car les retraits y étaient déjà comptés | — |
| A-18.22 | Un administrateur ferme des types, seul le propriétaire en rouvre. Il peut toutefois convertir un invité en membre, ce que le journal garde. À confirmer par le propriétaire | — |
| A-18.23 | L’ajout d’un fichier reste permis à l’invité, même d’un type qu’il ne pourra pas relire | — |
| A-18.24 | Le bouton « Placer X sur le tableau » s’annonce « Placer sur le tableau X » : son nom doit commencer par le texte affiché | — |
| A-18.25 | Un visiteur par lien ne reçoit pas les couleurs, même s’il contribue | — |
| A-18.26 | Les couleurs n’ont pas de nom : la table prévue n’en garde pas, et le code hexadécimal les annonce | — |
| A-18.27 | Un administrateur dispose des mêmes droits que le propriétaire sur les couleurs : rien ici ne donne un accès | — |

### [Lot 19 · Bibliothèque de contenu](../../specs/018-experience-mural/lots/19-bibliotheque.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-19.1 | Ligne `boards` à l’état 3 | Une table, qui bloque la mise à jour continue ; le stockage du navigateur, perdu au changement d’appareil |
| A-19.2 | Bibliothèque personnelle, vide au départ, comme la page publique la décrit | La partager (droits nouveaux) ; la remplir d’illustrations (lot 21) |
| A-19.3 | Ni vidéo, ni copie liée, ni commentaire, vote ou réaction, ni personne chargée d’une carte ; la fenêtre le dit | Tout copier, ce qui sortirait des données de leur tableau |
| A-19.4 | Pose par une route dédiée (`POST /api/boards/:id/scene-placements`), pas par le collage : les messages en direct ne transportent ni les colonnes d’un tableau posé ailleurs, ni plusieurs images. Le lot 31 peut la reprendre pour copier un tableau vers un autre | — |
| A-19.5 | L’annulation garde tout ce que quelqu’un a ajouté depuis : objet changé, verrouillé, commenté, relié, voté, confié à une personne, inscrit au plan ou à un classement de quiz en cours, noté pour la présentation, ou vue d’un tableau partagée | Retirer quand même |
| A-19.6 | 6 Mo par contenu au lieu de 8, et une pose refusée si le tableau dépasse alors 6 Mo, mises en forme et colonnes comprises, ou 7 Mo pour un contenu de 512 Ko au plus, du poids d’un collage | — |
| A-19.7 | Un compte envoie quatre contenus à la fois, 64 Mo par minute au plus, la plus petite demande comptant 256 Ko et un retrait le poids de ce qu’il relit ; un envoi muet est coupé au bout de 15 secondes | Aucune borne, car chaque contenu se vérifie sur le fil principal du serveur ; une file, où un envoi arrêté retenait tous les suivants |
| A-19.8 | Une copie survit au retrait d’accès, comme un tableau dupliqué ou un export | Une ligne à chaque fois, qui laissait une seule personne chasser du journal les autres événements |
| A-19.9 | Origine déclarée par la page. Le serveur vérifie le droit de copier du tableau nommé, sans prouver que le contenu en vient : en nommer un personnel évite la classification et le journal | Relire chaque objet dans le tableau, contournable puisqu’un lecteur peut déjà recopier ce qu’il voit |
| A-19.10 | Rien ne s’affiche avant la réponse du serveur, puis tout arrive ensemble | Un aperçu local à défaire en cas de refus |
| A-19.11 | Le panneau se ferme après la pose, comme les autres panneaux de la barre | — |
| A-19.12 | Couleurs d’étiquettes : elles arrivent avec le contenu, sans changer celles que le tableau emploie déjà, et repartent à l’annulation si plus personne ne les porte | — |
| A-19.13 | Au doigt, comme les icônes : balayer fait défiler, toucher pose, maintenir puis glisser choisit l’endroit | Prendre le contenu au premier mouvement, car au téléphone le tableau est au-dessus de la liste et le geste se confond avec le défilement |
| A-19.14 | Rétablir reprend les mêmes identifiants, sauf si le contenu a des cartes liées, qui en reçoivent de nouveaux | — |
| A-19.15 | Un contenu retiré par annulation n’entre pas dans les objets récupérables : la bibliothèque et « Rétablir » le rendent | L’y inscrire, ce qui chasserait des objets que d’autres peuvent encore récupérer |
| A-19.16 | Mode privé : la bibliothèque n’y est pas proposée, et une pose en attente part à la fin | Poser un contenu visible de tous pendant la manche |
| A-19.17 | « Abandonner » coupe aussi une demande déjà partie, et celles qui attendent derrière elle. Le serveur l’a peut-être écrite : le message le dit | Attendre la réponse, ce qui bloquait l’historique une minute devant un serveur muet |
| A-19.18 | Une demande peut-être écrite garde son numéro et attend la fin d’un refus passager (session à rouvrir, mode privé, outil retiré, trop d’envois) | La rendre à l’historique, où la refaire créait un doublon |
| A-19.19 | « Annuler » et Échap ferment la fenêtre d’enregistrement même pendant l’envoi, le disent, et retirent le contenu s’il a été enregistré malgré tout ; un second retrait part dix secondes plus tard, pour un envoi arrivé après le premier | Une fenêtre fermée au clavier et à la souris jusqu’à la réponse |
| A-19.20 | Un retrait refusé laisse deviner un ajout que la personne ne voit pas, un vote ou une note privée, sans dire lequel ni de qui. S’il n’y a rien, le contenu part vraiment : sonder un vote se voit | Retirer quand même, ce qui effacerait le travail d’une autre personne ; refuser tout retrait pendant un vote |
| A-19.21 | Pendant un vote, l’attente passe en bas de l’écran : en haut, elle couvrait le bouton qui rend le tableau modifiable | — |
| A-19.22 | Annuler un premier choix de couleur, de contour ou d’alignement rend ce que l’objet montrait (`src/resting-style.ts`) | — |
| A-19.23 | Étapes masquées du plan (lot 09) : ce qu’elles cachent n’entre pas dans la bibliothèque, et rien ne se pose sous leur rideau, avec le message des autres outils. Un contenu rendu par « Rétablir » revient derrière le sien | — |
| A-19.24 | La place d’un contenu se garde à l’enregistrement et vient avec la liste : un clic ou un glisser part avant même l’arrivée du dessin, un cadre à la bonne taille en tient lieu | Attendre la lecture, ce qui laissait sans effet et sans message un glisser commencé trop tôt ; un cadre approché, à côté des bords du tableau et de la grille magnétique |

### [Lot 20 · Gestes directs](../../specs/018-experience-mural/lots/20-gestes-directs.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-20.1 | La frappe complète le texte, curseur à la fin | Remplacer tout le texte |
| A-20.2 | Avec un objet inscriptible, chiffres et signes (`0 ? / , =`) s’écrivent aussi ; `+` et `-` gardent le zoom | Garder tous ces raccourcis, ou tout écrire |
| A-20.3 | Un tableau neuf naît vide, trois lignes et trois colonnes | Garder l’en-tête d’exemple « Nom, Statut, Responsable » |
| A-20.4 | Un clic à côté des lignes n’ouvre rien ; un double-clic à côté place le curseur à la fin | Tout sélectionner, comme avant |
| A-20.5 | Entrée, le menu et la création choisissent toujours tout le texte ; titre de zone, connecteur et carte aussi, au double-clic | Placer le curseur partout |
| A-20.6 | Ctrl+F depuis un texte ou une cellule ouverts ouvre la recherche du tableau, et garde ce qui est écrit | Laisser la recherche du navigateur |
| A-20.7 | Au doigt et au stylet, deux touchers ouvrent la saisie, un seul choisit | Ouvrir au deuxième toucher simple |
| A-20.8 | Tab ajoute la note suivante depuis n’importe où dans le texte | Garder la fin du texte seulement |
| A-20.9 | Dans une liste, Tab ne quitte jamais le texte ; Échap en sort. À la première puce d’un nœud de carte mentale, Tab ajoute toujours un enfant ; une cellule de tableau garde Tab pour ses boutons | Laisser Tab aller à la barre, ou à la note suivante |
| A-20.10 | Annuler, dans un texte ouvert où rien n’a changé, revient sur le geste d’avant : la zone, la note ou le tableau à peine posé disparaît | Laisser Annuler au champ, sans effet visible |
| A-20.11 | Annuler après un gras, une liste ou un collage, sans rien avoir tapé, rend le texte tel qu’à l’ouverture. Un gras choisi pour la frappe à venir s’ôte d’abord | Revenir geste par geste |
| A-20.12 | La frappe attend la fin de l’enregistrement précédent, puis s’écrit d’un bloc | La refuser par un message, ou ouvrir deux textes à la fois |
| A-20.13 | Échap, Tab, Maj+Tab et Entrée tapés pendant cette attente sont rejoués à leur place : la suite va dans la même note, la suivante ou une nouvelle branche. Quand Tab ou Maj+Tab n’ont rien à faire, la suite reste dans le texte ouvert | Les ignorer |
| A-20.14 | Un texte se ferme et le suivant s’ouvre dans le même affichage ; dans une grille, la frappe attend que la note soit confirmée | Laisser deux affichages successifs |
| A-20.15 | Une frappe toute effacée pendant l’attente garde la main sur Retour arrière ; l’objet choisi reste fermé | Rendre la touche au tableau |
| A-20.16 | Une branche de carte mentale demandée par Tab n’est pas créée si l’on est parti ailleurs avant la réponse du serveur | La créer sans l’ouvrir |
| A-20.17 | Une carte neuve s’ouvre par son titre, remplacé par la frappe | La laisser seulement choisie |
| A-20.18 | Poser une zone en grille, même autour d’une seule note choisie, ou une note dans une grille retire la sélection précédente | L’attendre |
| A-20.19 | Parcourir les objets au clavier (Tab, ou Alt avec une flèche, Origine, Fin ou H) rend le curseur au tableau | Garder le champ discret |
| A-20.20 | Un objet retiré, par `Suppr` ou « Annuler », ne reçoit plus la frappe, même si le serveur n’a pas encore répondu | Attendre la réponse |
| A-20.21 | `C`, `H`, `X`, `Z` tapés s’écrivent ; tenus une demi-seconde, ou tenus en appuyant sur le tableau, ils font leur geste | Les réserver toujours au geste |
| A-20.22 | Une ligne ou un connecteur garde double-clic ou Entrée pour son texte | Écrire dès la première lettre |
| A-20.23 | Une zone existante se renomme par double-clic ; un tableau choisi par sa bordure ne reçoit pas la frappe | Écrire dans le titre ou la première cellule |
| A-20.24 | Une icône glissée avant tout choix pose un sourire ; « Images » sans image déjà posée ouvre son panneau | Ne rien faire |
| A-20.25 | Dessiner et Importer ne se glissent pas | Activer le crayon là où on lâche |
| A-20.26 | Le dernier objet choisi se retient le temps de la visite | Le garder d’une visite à l’autre |
| A-20.27 | Pendant un glisser, la barre de l’objet sélectionné s’efface | La laisser |
| A-20.28 | Barre du bas : la note se pose dès que les outils passent en bas (839 px et moins) | Seulement au doigt, ou sous 600 px |
| A-20.29 | Terminer la note rend la vue d’avant, sauf si elle a bougé entre-temps | Rester sur la note |
| A-20.30 | Couleurs et formats du post-it au téléphone : appui long, ou « Plus d’outils » | Les retirer du téléphone |
| A-20.31 | Ordre au téléphone : Post-it, Dessiner, Photo, Texte, Formes, puis le reste sous « … » ; cibles de 44 px | Garder l’ordre du grand écran |
| A-20.32 | Plusieurs objets, ou un objet hors de la vue : raccourcis inchangés | Écrire dans tous, ou recentrer |

### [Lot 21 · Bibliothèque d’icônes](../../specs/018-experience-mural/lots/21-icones.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-21.1 | Pas de liste des icônes récentes | L’ajouter en mémoire locale |
| A-21.2 | Lucide et Tabler, dessins copiés dans le dépôt | Lucide seul ; une dépendance npm de plus |
| A-21.3 | Toute icône posée désormais porte le nouveau format, les 81 premières comprises | Garder deux formats à la pose |
| A-21.4 | Un identifiant publié garde son tracé pour toujours, et le script de génération y veille | Suivre les mises à jour des jeux |
| A-21.5 | Au doigt, maintenir 350 ms puis glisser | Glisser tout de suite, comme avant |
| A-21.6 | 30 icônes courantes, puis 25 catégories repliées | Tout afficher d’un coup |
| A-21.7 | 60 résultats, puis « Afficher plus d’icônes » | Tout afficher |
| A-21.8 | Sans icône pour tous les mots, montrer les plus proches et le dire | Ne rien montrer |
| A-21.9 | La recherche compare des mots entiers, puis des débuts de mots | Chercher aussi au milieu des mots |
| A-21.10 | Un mot composé se cherche aussi en un seul mot : « postit », « back-up » | Une liste d’exceptions |
| A-21.11 | Une recherche compte pour ses douze premiers mots | Tout chercher |
| A-21.12 | Au doigt, ouvrir Icônes ne place pas le curseur dans la recherche | L’y placer, comme sur ordinateur |
| A-21.13 | Au stylet, glisser sans attendre, comme à la souris | Maintenir d’abord, comme au doigt |
| A-21.14 | Corriger le canevas au-delà de 64 images | Le signaler au lot 20 |
| A-21.15 | De loin, dessiner en entier les objets sans fond | Le signaler au lot 20 |
| A-21.16 | Renommer cinq des 81 premières icônes : « Flèche vers la droite » au lieu de « Flèche droite », « Nuage » au lieu de « Cloud » | Garder leurs noms |
| A-21.17 | Rester dans cette fiche : ni émojis supplémentaires, ni panneau Images unique | Les ajouter, comme le proposait l’audit des écarts |
| A-21.18 | Quand l’animateur retire les images, le panneau déjà ouvert reste, et un clic explique le refus | Fermer le panneau |
| A-21.19 | Aucune limite de fréquence propre à la couleur | En ajouter une |

### [Lot 22 · Lien avec niveaux d’accès](../../specs/018-experience-mural/lots/22-lien-niveaux-acces.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-22.1 | « Restreint » par défaut, tableaux existants compris | Ouvrir d’office aux membres de l’espace |
| A-22.2 | La personne devient membre en ouvrant le lien | Un accès recalculé à chaque visite |
| A-22.3 | Aucune personne extérieure dans un espace de travail | L’ajouter comme invitée, à la façon de Mural |
| A-22.4 | Lien fermé et connexions ouvertes. Repasser à « Restreint » fait relire ses droits à chaque page ouverte ; une personne déjà entrée est membre et reste, comme le demande le point 5. « Retirer et repasser à Restreint » coupe sa page | Retirer d’un coup toutes les personnes entrées par le lien, car aucune donnée ne les distingue sans changer le schéma |
| A-22.5 | Le droit remonte. Une personne qui a moins que l’accès général reçoit ce droit en rouvrant le tableau ; la fenêtre le dit et propose « Baisser et repasser à Restreint » | Garder un droit moindre choisi à la main, impossible à distinguer d’une entrée plus ancienne |
| A-22.6 | Éteindre le réglage du serveur suspend le niveau « comptes » sans l’effacer. La fenêtre le montre au propriétaire | Effacer au démarrage, qui écrirait dans la base pendant une bascule |
| A-22.7 | `CANEVIF_GENERAL_ACCESS_ACCOUNTS=1` l’allume ; le modèle OpenShift ne l’expose pas | — |
| A-22.8 | Le choix se lit par tout membre, pour que la phrase à côté de « Copier le lien » soit exacte ; seul le propriétaire le règle | — |
| A-22.9 | Limite : 60 entrées par compte et 1 000 par adresse réseau toutes les cinq minutes | — |

### [Lot 23 · Liens en carte](../../specs/018-experience-mural/lots/23-liens-en-carte.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-23.1 | Une carte sobre, sans lire la page | Attendre l’accord pour tout livrer |
| A-23.2 | Un rectangle avec un lien | Un nouveau type d’objet, que la version précédente refuserait |
| A-23.3 | Le lien reste possible sur tous les objets qui l’acceptent déjà | Le retirer des formes |
| A-23.4 | Le site s’affiche en entier, `www.` compris : c’est lui qu’on vérifie avant d’ouvrir | Le raccourcir |
| A-23.5 | Les sites déjà ouverts sont retenus par personne et pour l’onglet seulement | Une mémoire durable, qui laisserait une trace sur un ordinateur partagé |
| A-23.6 | Une adresse sans `https://` ne devient une carte que si elle commence par `www.`, a un chemin ou finit par une terminaison courante : `notes.md` reste un texte. Dans le champ d’un lien, toute adresse avec un point est complétée | — |
| A-23.7 | Un titre peu parlant (`edit`, `watch`, `index.html`) laisse le nom du site seul | — |
| A-23.8 | Une invitation collée avec d’autres lignes, en mode privé ou dans un tableur devient « Tableau Canevif » sans son lien, et un message le dit | Garder son adresse, que les visiteurs liraient |
| A-23.9 | Dans un texte ou une consigne, l’adresse est sous les yeux : seuls les liens Canevif qui peuvent porter un jeton avertissent | Avertir partout |
| A-23.10 | L’ancien lien « Ouvrir le lien associé » en bas de l’écran est retiré : le bouton de l’objet le remplace. Il reste au clic droit et dans les propriétés | — |
| A-23.11 | Vu de loin, un objet de moins de 40 px à l’écran ne montre son bouton que s’il est choisi | — |

### [Lot 24 · Aucune commande perdue quand le serveur répond lentement](../../specs/018-experience-mural/lots/24-latence.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-24.1 | Retard posé sur les serveurs d’essai : `SLOW`, et `SLOW_HTTP` pour les réponses | Intercepter le direct dans chaque navigateur |
| A-24.2 | Attendre que l’état permette la commande | L’essayer, puis réessayer si elle est refusée |
| A-24.3 | Une annulation retenue vise l’action faite avant elle ; si celle-ci est refusée, rien d’autre n’est annulé | Défaire la dernière étape au moment du départ |
| A-24.4 | Touche tenue : un déplacement, une étape. Appuis distincts : autant d’étapes | Tout réunir |
| A-24.5 | Huit secondes sans progrès | Huit secondes en tout |
| A-24.6 | Annuler et Rétablir gardent leur aspect et prennent l’appui, mais se disent indisponibles (`aria-disabled`) le temps d’un enregistrement | Aucun signe |
| A-24.7 | Un geste retenu reste dessiné là où la personne l’a laissé | Ramener l’objet à sa place, puis le déplacer |
| A-24.8 | Une autre personne a touché l’objet pendant l’attente : geste, verrou, vidage et niveau abandonnés, avec un message | Rejouer par-dessus |
| A-24.9 | Un second onglet du même compte compte comme soi-même | Le traiter comme une autre personne |
| A-24.10 | « Déplacer la note » démarre tout de suite, seule l’écriture attend | Retenir l’ouverture du mode |
| A-24.11 | Les lignes de menu et les boutons de la barre restent en place pendant un enregistrement | Les retirer, comme avant |
| A-24.12 | La cellule de tableau ouverte suit sa ligne quand le tableau change de forme | La fermer |
| A-24.13 | Les cellules ajoutées par Ctrl+clic suivent aussi leurs lignes ; une copie de ligne ou un collage garde la cellule choisie d’avance | Garder les adresses d’avant |
| A-24.14 | Une zone agrandie, renvoyée sans les objets que l’animation retient, garde son rang | Lui donner un nouveau numéro |
| A-24.15 | Six scénarios modifiés. Ils vérifiaient l’ancien refus | Les garder |
| A-24.16 | « Monter », « Descendre » et « Retirer de la zone », dans une grille, restent indisponibles pendant leur écriture | Les retenir aussi |
| A-24.17 | Un texte saisi qui ne peut pas être enregistré revient dans la fenêtre « Texte non ajouté » du lot 14 | Un message de quelques secondes |
| A-24.18 | Un réglage de la barre qui inverse ce que l'écran montre (gras, titre, verrou) est abandonné si une autre personne vient de toucher l'objet | L'appliquer |
| A-24.19 | L'écart et la taille de plusieurs objets partent sans attendre, sauf en un seul lot | Tout retenir |
| A-24.20 | Un objet posé là où était une zone dont le déplacement attend y reste ; posé là où elle s'affiche, il part avec elle | Adopter les deux |
| A-24.21 | Le résultat d'une création n'est sélectionné que si la personne n'a rien choisi depuis | Toujours le sélectionner |
| A-24.22 | Une copie avec Alt demandée pendant un enregistrement se fait ensuite, sauf si une autre personne touche l’original. Sans rien en route, tout changement l’arrête, même depuis un autre onglet du même compte | La refuser pendant un enregistrement, comme le lot 29 |
| A-24.23 | Pas d'affichage anticipé pour les styles, duplications et vidages | Les afficher avant la réponse |
| A-24.24 | « Rien à annuler » n'est jamais remplacé par une autre annulation ; une commande sans effet le dit | Rester muet |
| A-24.25 | Un second `Ctrl+Z` pendant le retrait d'un contenu de la bibliothèque est retenu, puis défait l'étape d'avant | L'ignorer, comme le lot 19 |
| A-24.26 | Le retrait d'un contenu n'attend pas dans la file ses propres changements : il les attend, le dit et propose de réessayer | L'attente muette de la file |
| A-24.27 | Échap ou un clic dans le vide compte comme un choix, même si rien n'était sélectionné | Sélectionner le résultat à son arrivée |
| A-24.28 | Une étape « Zone seule » est rejouée même si une autre personne a déplacé son contenu | L'abandonner |
| A-24.29 | Les Étiquettes restent dans le menu pendant un enregistrement | Les retirer, comme avant |
| A-24.30 | La file affiche aussitôt les changements de la personne elle-même, et attend de montrer ceux des autres | Garder le rattrapage du lot 04 à côté de la file |
| A-24.31 | Un collage choisi puis abandonné après une attente revient dans sa fenêtre, avec le motif, sauf si l'accès ou le mode du tableau a changé | Un simple message |
| A-24.32 | Le bouton de disposition demande « grille » ou « libre », et ne fait rien si c'est déjà le cas | Inverser l'état du moment |
| A-24.33 | « Tout remplacer » retenu est abandonné si la recherche ou le texte de remplacement change entre-temps | L'appliquer avec les nouvelles valeurs |
| A-24.34 | La fenêtre des fichiers se ferme dès « Placer », même si la vidéo attend | La fermer à la pose |
| A-24.35 | Une bascule retenue garde ce que la personne voyait à l'appui | La recalculer au départ |
| A-24.36 | Le contenu complet ne compte pas dans le retard d'un client | Relever la limite de 8 Mo |

### [Lot 25 · Coller et déposer : images et textes](../../specs/018-experience-mural/lots/25-coller-deposer.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-25.1 | SVG converti en grande image | Garder le tracé, qui demande un nettoyage strict et une donnée nouvelle |
| A-25.2 | Bouton pause sur un GIF | Aucun, comme chez Mural |
| A-25.3 | Image tirée d’un autre onglet sans fichier joint : une carte de lien (lot 23) | Aller la chercher, ce qui est une sortie réseau |
| A-25.4 | Étiquette collée : le tableau d’arrivée garde sa couleur s’il connaît déjà ce nom, même sans couleur ; sinon, celle d’origine arrive avec le post-it. Annuler le collage retire les post-it, pas l’étiquette de la liste | Récrire les couleurs du tableau d’arrivée |
| A-25.5 | Six images à la fois, 12 Mo chacune. L’ancien total de 12 Mo est retiré : quatre photos de téléphone le dépassaient | — |
| A-25.6 | La vue tient aussi pour le premier texte, tableau ou graphique que l’on pose soi-même. Le premier objet d’une autre personne la recadre encore, comme avant | — |
| A-25.7 | Objets sans texte copiés seuls : « Sélection Canevif : 1 objet » pour les autres logiciels | — |
| A-25.8 | SVG refusé au-delà de 2 Mo ou de 100 000 éléments une fois ses renvois dépliés. Le HTML qu’il contient est retiré | — |
| A-25.9 | Le HTML copié garde, sans les montrer, toutes les données des objets, liens compris. Elles étaient avant lisibles dans le texte | Retirer les invitations, ce qui casserait les cartes recollées |
| A-25.10 | Le GIF joue dans une image du navigateur, sous le canevas percé à sa place : traits, sélection et objets passent devant | Au-dessus du canevas, une flèche en effaçait tout son rectangle ; redessiner le tableau à chaque image, plus lourd ; une bibliothèque, dépendance de plus |
| A-25.11 | « Coller comme image » est toujours proposé, avec un message s’il n’y a pas d’image : la page ne peut pas regarder le presse-papiers sans demander l’accord | — |
| A-25.12 | Un texte copié avec son image d’aperçu (Word) se colle en texte | L’image, comme avant |
| A-25.13 | `Entrée` sur une image la remplace toujours ; « Voir en grand » et « Remplacer l’image » sont au clic droit | — |
| A-25.14 | Les champs en pixels du recadrage disparaissent au profit des poignées et des flèches | — |
| A-25.15 | Dans des paragraphes séparés, une liste numérotée garde ses numéros écrits ; en post-it, puces et numéros tombent | — |

### [Lot 26 · Inviter, être prévenu, régler son compte](../../specs/018-experience-mural/lots/26-partage-compte-notifications.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-26.1 | Passer par la messagerie de la personne | Attendre un service d’envoi |
| A-26.2 | Le lien visiteur ne se recopie pas | Le garder lisible sur le serveur |
| A-26.3 | Une demande refusée n’est pas annoncée | L’annoncer, ce qui demande une donnée nouvelle |
| A-26.4 | Adresse inconnue en HTTPS : une invitation, jamais un accès direct | Lever `invite_required`, protection gardée |
| A-26.5 | La recherche rend le nom et une adresse masquée ; une adresse saisie ne désigne que son compte exact | Montrer les adresses, que tout propriétaire d’un tableau aurait pu relever |
| A-26.6 | L’adresse et le lien d’une invitation ne vivent que dans l’onglet ; le serveur connaît le rôle et l’échéance | Les garder, donnée nouvelle |
| A-26.7 | La phrase du lien visiteur s’ajoute et se change sur la même adresse ; l’enlever demande un nouveau lien | L’enlever sur place, le lien est lié à sa protection |
| A-26.8 | Prolonger un lien ne prolonge pas les visites ouvertes : le visiteur rouvre la même adresse | — |
| A-26.9 | Une demande acceptée avec un droit plus faible n’est pas annoncée ; « vu » se retient par navigateur | Une colonne nouvelle |
| A-26.10 | Accueil : la cloche se relit toutes les 4 s, contre 30 s sur un tableau, déjà prévenu en direct | — |
| A-26.11 | « Archives d’un membre retiré » : rien changé. Les remettre au propriétaire de l’espace lui ouvrirait des tableaux privés. La fenêtre de retrait dit déjà que seule cette personne peut les restaurer, si elle revient sous 90 jours | — |

### [Lot 27 · Téléphone et tablette](../../specs/018-experience-mural/lots/27-telephone.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-27.1 | « Choisir plusieurs » par toucher | Un cadre tracé au doigt, qui sert déjà à déplacer la vue |
| A-27.2 | Garder les autres outils sous « … » | S’en tenir aux notes, photos et dessins, comme Mural au téléphone |
| A-27.3 | Pas d’application de magasin | IOS et Android natifs, comptes payants |
| A-27.4 | « Choisir plusieurs » est aussi dans le menu du tableau, pour commencer sans objet. Dans ce mode, glisser un objet déplace tout le choix ; toucher le vide n’efface rien | — |
| A-27.5 | Le stylet compte comme un doigt pour l’appui long et le choix. L’outil Main n’a pas d’appui long | — |
| A-27.6 | « … » et l’appui long ouvrent le même menu. La corbeille et « … » ne se fixent à droite qu’au toucher | — |
| A-27.7 | Suivre : la page envoie la largeur et la hauteur avec la vue, sans rien stocker. Un visiteur ne les envoie qu’à un serveur qui les annonce (`viewSize`) ; sans elles, on suit le centre et le zoom, comme avant | — |
| A-27.8 | « Photo », sur petit écran, ouvre « Prendre une photo » et « Choisir des photos » | Laisser le téléphone proposer, car l’attribut `capture` supprime le choix |
| A-27.9 | « Terminer » en court sous 560 px, sur deux rangées | Une rangée qui défile, où la fin du dessin se perd |
| A-27.10 | Le doigt déplace la vue dès le premier trait au stylet, et trace de nouveau après « Terminer ». Une paume déjà posée laisse la place au stylet | — |
| A-27.11 | Rotation : au doigt, seule la poignée tourne l’objet, sur 44 px. Les coins, réservés à la souris, se confondraient avec le redimensionnement | — |
| A-27.12 | La zone en grille garde sa taille : sa largeur règle ses colonnes | — |

### [Lot 28 · Premiers pas, aide, mini-carte et clavier](../../specs/018-experience-mural/lots/28-premiers-pas-aide.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-28.1 | Qui voit le guide. Une personne dont rien ne montre qu’elle a déjà travaillé dans Canevif : aucun autre tableau créé, modifié ou favori, ni ouvert avec le droit de le modifier | Le montrer à chaque compte, donc aussi à ceux qui connaissent déjà l’outil |
| A-28.2 | « Déjà vu » dans le navigateur, par compte | Une préférence de compte, donc une colonne |
| A-28.3 | Le guide attend un moment calme : pas de vote, de manche privée, de présentation, de fenêtre, de volet ni de saisie en cours. S’il n’en trouve pas, il paraît à l’ouverture suivante | L’ouvrir tout de suite, par-dessus une animation |
| A-28.4 | Il ne s’ouvre jamais seul dans un navigateur piloté (`navigator.webdriver`), donc dans aucun parcours existant | Le marquer « vu » dans la configuration de chaque parcours |
| A-28.5 | Quatre étapes pour un éditeur invité, qui ne peut ni nommer ni partager le tableau | Montrer un bouton qu’il n’a pas |
| A-28.6 | Documentation dans l’application, dans un nouvel onglet pour garder le tableau sous les yeux | Un site à part ; un volet, trop étroit pour lire |
| A-28.7 | Elle ne décrit que ce qui marche par défaut. Appels, enregistrement et tableau intégré à un site n’y sont pas ; les liens sans compte tiennent en une phrase. À compléter si l’une de ces options est activée | — |
| A-28.8 | Des essais relient les textes à l’application : chaque nom entre guillemets doit être le texte entier d’une commande ou d’un titre, chaque limite chiffrée vient du code, et un parcours suit les chemins indiqués, rôle par rôle | Une relecture à la main à chaque version |
| A-28.9 | Mini-carte : silhouettes et couleurs, sans texte ni image | Une miniature fidèle ; à cette taille un texte ne se lit pas |
| A-28.10 | Elle ne montre que ce que la vue peut atteindre : ni objet transparent ou hors limites, ni contenu d’un autre groupe. Une étape masquée y paraît comme un rideau, le post-it privé d’une autre personne comme une place vide | Tout montrer, ce qui les trahirait |
| A-28.11 | Un volet pour les raccourcis, à la place de la fenêtre. `?` l’ouvre et le ferme. Les touches agissent sur le tableau pendant la lecture, sauf Suppr, Retour arrière et Alt+← : elles effaceraient la sélection ou quitteraient la page | — |
| A-28.12 | Une touche refusée n’est pas annoncée, même si un message l’explique | La griser avec sa raison, ce qui allonge une liste déjà longue |
| A-28.13 | Ni vidéo ni assistance par messagerie : au propriétaire d’en décider | — |
| A-28.14 | Style pendant une activité. En mode privé, dans un groupe ou pendant une présentation commune, le style passe entre formes et entre textes, mais il est refusé pour les post-it et les traits | Retirer la ligne, qui marche pour une forme ; lever le refus, qui protège aussi côté serveur |
| A-28.15 | Le bandeau de l’aide est fixe, et non collant. Firefox et WebKit faisaient remonter la page dès qu’on écrivait dans la recherche | Remettre la hauteur par du code |
| A-28.16 | « Post-it » et « Tableau » dans les annonces, là où la liste des objets écrit « Note » et « Grille ». Une couleur personnelle prend le nom de la plus proche dans la palette ; une forme sans fond dit son contour | — |
| A-28.17 | Choisir un type ne déplace pas la sélection, et « Tous les objets » fait partie du tour | Aller tout de suite au premier objet du type |
| A-28.18 | Le clavier ne revient au tableau qu’après un clic de souris | Le rendre aussi après Entrée, ce qui ferait perdre sa place à une personne au clavier |
| A-28.19 | La couleur d’origine d’un texte ne se dit pas, car elle suit le fond du tableau ; seule une couleur choisie se dit | — |

### [Lot 29 · Déplacer, dupliquer, aligner](../../specs/018-experience-mural/lots/29-deplacer.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-29.1 | Les repères reviennent aussi chez ceux dont le réglage enregistré dit « non » | Garder ce réglage |
| A-29.2 | Alt+glisser reprend la voie de Ctrl+D au lâcher | Étendre la règle du serveur |
| A-29.3 | Défiler au bord, sans page de Mural qui le dise | Attendre une preuve |
| A-29.4 | « + » et « − » gardent en place le milieu de ce qu’on voit de la sélection ; si elle est hors de l’écran, le centre de la vue | Zoomer autour d’un point invisible, qui l’éloigne encore |
| A-29.5 | Alt tire aussi une zone par son intérieur, et un objet verrouillé, comme Ctrl+D. Pour entourer des objets dans une zone, Maj ou Ctrl + glisser | — |
| A-29.6 | Le défilement au bord attend 180 ms, et ne vaut que pour un bord dont le geste s’est d’abord éloigné : prendre un objet posé là ne bouge pas la vue | — |
| A-29.7 | Une copie se fait au lâcher, avec ce que le plan masque alors. Si l’original a changé pendant le geste, rien n’est créé et un message le dit | — |
| A-29.8 | Maj n’agit pas sur une zone en grille, dont seule la largeur se règle, ni sur une copie liée | — |

### [Lot 30 · Animer : réactions, vote, mode privé, laser](../../specs/018-experience-mural/lots/30-animer-complements.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-30.1 | Aucun curseur pendant le mode privé | Curseurs gris et anonymes, comme Mural |
| A-30.2 | « Votent encore » en nombre, jamais en noms | La liste |
| A-30.3 | Des vues retenues se quittent par Échap après un message, et se libèrent si l’animateur perd sa connexion | Un blocage total |
| A-30.4 | Pendant la manche, le serveur refuse tout texte neuf dans un objet commun (`text_private_workshop`) : texte, description de carte, lien, texte alternatif, champs et cellules de tableau, croquis d’un objet rétabli, suggestion de document | Refuser le seul post-it |
| A-30.5 | Un texte commun ne s’ouvre plus et ne s’annule plus pendant la manche ; un message le dit | Laisser écrire, puis refuser |
| A-30.6 | La suite portée dans une note privée perd sa mise en forme. Une cellule de tableau refusée reste dans son champ, à enregistrer après la manche | — |
| A-30.7 | Une étiquette simple reste permise : règle déjà décidée et testée (`tests/product/board-tags.test.mjs`). Son nom se lit pourtant chez les autres | — |
| A-30.8 | « Plus tard » laisse le tableau modifiable ; l’estompage ne vaut que pour qui vote | Bloquer jusqu’à la réponse |
| A-30.9 | Une partie tracée retient les objets dont le milieu s’y trouve, et les zones entières | — |
| A-30.10 | Le nombre de personnes qui votent encore vous compte aussi et peut dater d’une seconde. Il garde les voix d’un objet supprimé | — |
| A-30.11 | Une vue retenue se quitte en deux demandes, par Échap ou par « Quitter », pour le doigt | — |
| A-30.12 | Le menu de l’avatar réserve les confettis à qui anime ; « Célébrer », en présentation, garde le droit du lot 09. Le serveur accepte donc ceux de toute personne qui peut réagir | — |
| A-30.13 | À cinquante personnes, chacun a au moins un émoji tant que l’écran en montre moins de 120 | — |
| A-30.14 | L’explication du mode privé attend la fin d’une saisie et ne vient pas chez qui anime | — |
| A-30.15 | La description de l’objet tient dans la colonne de texte existante, en signes invisibles : aucun changement de schéma | Une colonne nouvelle |
| A-30.16 | Pas de gomme pendant la manche : un dessin privé se retire en entier, avec Supprimer ou Annuler | — |
| A-30.17 | Une liaison devient un trait libre et perd ses attaches : l’objet relié est commun, le lien dirait à quoi l’on pense | — |
| A-30.18 | Sans auteurs, un dessin est refait à pas régulier sur des unités entières : son détail le plus fin se perd un peu | — |
| A-30.19 | Un ajout qui mêle images et autres objets est refusé en entier, avec un message : le poser à moitié séparerait ce qui va ensemble | — |
| A-30.20 | Les icônes suivent la même règle : leur image est une adresse comme une autre | — |
| A-30.21 | Les images gardées ne reprennent ni zone, ni groupe, ni nom de lien : la manche a pu les changer | — |

### [Lot 31 · Tableaux](../../specs/018-experience-mural/lots/31-tableaux.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-31.1 | Le premier clic choisit le tableau, malgré la référence interne | Écrire au premier clic |
| A-31.2 | La taille se calcule chez la personne qui écrit et part avec le texte | La recalculer partout |
| A-31.3 | Limites gardées : 24 lignes, 10 colonnes, 8 192 caractères | Les relever ici ; une version plus ancienne refuserait le tableau (lot 38) |
| A-31.4 | Une fusion garde les textes de toutes les cellules | N’en garder qu’un, comme Mural |
| A-31.5 | Les tailles enregistrées sont des proportions du cadre. Tirer un coin agrandit donc chaque rang, ici comme dans une version plus ancienne. Des rangs tous égaux n’enregistrent rien | — |
| A-31.6 | Seuls les rangs touchés s’ajustent : un tableau ancien ne change qu’à l’endroit où l’on écrit. Un rang ajusté à son contenu se resserre avec lui ; un rang tiré à la main reste | Tout ajuster à la première frappe |
| A-31.7 | Un mot de plus de 480 px se coupe au lieu d’élargir encore sa colonne | — |
| A-31.8 | Une cellule choisie garde son texte peint ; la première lettre le remplace, Entrée ou F2 l’ouvre, Suppr la vide | — |
| A-31.9 | Ctrl+D dans une cellule ouverte enregistre le texte puis double le tableau. Avec une ligne ou une colonne choisie par sa poignée, il la double | — |
| A-31.10 | Dans un tableau choisi, « + » et poignées s’écartent du milieu des côtés, réservé au départ des connecteurs | — |
| A-31.11 | Un style part avec le contenu inchangé, quand les colonnes ne sont pas typées : le serveur refuse alors un fond ou une taille calculés sur d’autres lignes, et la page recalcule | — |
| A-31.12 | Coller une plage enregistre d’abord ce qui était tapé : rien ne se perd, au prix de deux annulations | — |
| A-31.13 | La mise en forme d’une cellule tient dans `points`, à des adresses qu’une version plus ancienne ignore (`src/table-cell-format.ts`) | Le texte enrichi des cellules, qui vise des mots, demande un accès de plus et ne suit pas une cellule vide |
| A-31.14 | Sans cellule choisie, un réglage vaut pour tout le tableau et efface le même réglage porté par des cellules : ce qu’on demande se voit partout | — |
| A-31.15 | Une cellule fusionnée prend l’aspect de sa première cellule, comme les fonds | — |
| A-31.16 | La copie d’un tableau, ou d’un groupe de tableaux, se pose à droite ; dessous quand le bord du tableau blanc l’empêche ; à 24 px vers l’intérieur en dernier recours. Une copie qui tombe hors de sa zone n’en fait plus partie | — |
| A-31.17 | Un coin tiré s’arrête au texte et retient alors les tailles de chaque rang ; tant que tout tient, il n’enregistre que le cadre, comme avant. « Taille automatique » arrêtée laisse couper | — |
| A-31.18 | Colonnes typées : contenu et aspect partent ensemble si le serveur annonce `tableLookEdits`, sinon en deux écritures comme avant. Schéma SQLite inchangé | — |
| A-31.19 | Annuler ou rétablir est refusé, avec un message, si quelqu’un a changé depuis les fonds, tailles ou mises en forme du tableau : ils s’écrivent d’un bloc | Comparer aussi au serveur, qui demanderait un champ de plus |
| A-31.20 | Un visiteur qui peut écrire reçoit les dimensions du tableau blanc, pour poser sa copie dessous quand la droite manque | — |

### [Lot 32 · Fenêtre Actions](../../specs/018-experience-mural/lots/32-fenetre-actions.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-32.1 | Règles et synonymes écrits à la main | Une IA |
| A-32.2 | Garder les commandes propres à Canevif (Kanban, chronologie, jetons), après les autres | Les retirer |
| A-32.3 | Un septième bouton, « Exporter » : ces commandes existaient dans la fenêtre et n’entraient dans aucune des six catégories | Les ranger dans « Ouvrir » |
| A-32.4 | Sans nombre, la fenêtre propose 10 post-it ou 5 autres objets. Un nombre hors de 1 à 100 est refusé avec la raison | Ramener 101 à 100 sans le dire |
| A-32.5 | Un seul commentaire à la fois : il n’existe qu’avec son texte | Créer des commentaires vides |
| A-32.6 | Un minuteur déjà lancé n’est pas remplacé : la commande demande de l’arrêter d’abord | Écraser celui que tout le monde suit |
| A-32.7 | « Verrouiller un post-it », au singulier, vise la sélection ; « tous les post-it » et « Tout verrouiller » sont réservés à qui anime ; « Tout déverrouiller » est ouvert à tout éditeur, comme dans le menu du lot 40 | — |
| A-32.8 | Champ vide, Entrée ne lance rien tant qu’aucune ligne n’est choisie : sinon Ctrl+/ puis Entrée referait la dernière commande | — |
| A-32.9 | Français d’abord, quelques mots anglais acceptés (« sticky », « timer ») | Français seul |
| A-32.10 | Repartir du dernier rendu, sous condition | Toujours, ce qui écraserait le changement d’autrui ; ou bouton par bouton |
| A-32.11 | L’annulation reprend les champs changés ailleurs dans l’état confirmé juste avant la suppression | Recopier l’objet entier, ce qui casserait l’annulation d’un lot dont le serveur a vidé les liens |

### [Lot 33 · Zones et grilles](../../specs/018-experience-mural/lots/33-zones.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-33.1 | Les objets qui ne sont pas des post-it restent sous la grille | Les sortir, ou refuser comme aujourd’hui |
| A-33.2 | Titre intérieur pour les zones neuves seulement | Le déplacer partout, il recouvrirait un contenu déjà placé |
| A-33.3 | Une zone agrandie prend les objets verrouillés | Les laisser dehors, comme l’a livré le lot 01 |
| A-33.4 | Le serveur range la grille. Supprimer ou rétablir un post-it de grille est une opération ordinaire ; le serveur resserre la grille dans la même transaction | Un `delete` dans le plan `grid-areas`, comparé à toute la grille, qui aurait refusé dès que deux personnes agissent ensemble |
| A-33.5 | Un post-it verrouillé ne se supprime pas, une grille verrouillée ne perd aucun post-it, mais un voisin verrouillé suit le rangement | Le laisser en place, ce qui ferait un trou |
| A-33.6 | Un post-it que sa grille ne peut plus reprendre (disparue, verrouillée, pleine) revient sur le tableau, à côté d’elle, et la page le dit | Refuser, ce qui bloquait aussi toutes les annulations précédentes |
| A-33.7 | Récupéré depuis le volet Historique, un post-it revient en fin de grille : sa place n’est connue que de la page qui l’a supprimé | — |
| A-33.8 | Les déplacements ajoutés par le serveur n’apparaissent pas dans l’historique : ils en chasseraient les cent lignes utiles. L’auteur affiché reste celui du geste | — |
| A-33.9 | Une commande déplace au plus 1 200 post-it, et ces écritures comptent dans le débit de la connexion. Au-delà, elle est refusée avec sa raison | — |
| A-33.10 | Une grille qu’une copie, une archive ou une version ne sait pas décrire y devient une zone libre | Refuser toute la copie, comme avant |
| A-33.11 | Sans connexion, supprimer ou rétablir un post-it de grille attend la reconnexion et le dit | Le garder dans les brouillons, qu’une page plus ancienne ne saurait pas relire |
| A-33.12 | Le visiteur ne supprime toujours pas un post-it de grille (lot 11). Il reçoit désormais un refus clair ; avant, le serveur répondait par une erreur interne | — |
| A-33.13 | Deux gestes au même moment sur une grille restent tous les deux, à l’envoi comme à l’annulation : le geste est reporté sur la grille à jour, après le même voisin | Garder le refus « La zone ou un post-it a changé », fréquent maintenant qu’un post-it peut disparaître à tout moment |
| A-33.14 | L’auteur voit la grille rangée sans attendre le serveur | — |
| A-33.15 | Une copie décrit elle-même ses tableaux : type des colonnes, calculs, lignes et cellules mises en forme partent avec elle, et le serveur les compare au texte du tableau | Les faire recopier par le serveur depuis l’original, impossible d’un tableau blanc à l’autre |
| A-33.16 | Des tableaux libres, seuls dans la sélection, gardent leur voie d’avant | Tout passer par la nouvelle, sans rien gagner pour eux |
| A-33.17 | Une page ouverte avant la mise à jour refuse de coller une copie qui décrit un tableau (presse-papiers en version 4) | La laisser coller, elle perdrait le type des colonnes sans le dire |
| A-33.18 | Annuler une copie est refusé si quelqu’un a changé depuis les colonnes, une cellule ou la vue enregistrée du tableau, ou l’a commenté | Effacer son travail |
| A-33.19 | Annuler longtemps après rend ses colonnes à un tableau dont le texte n’a pas changé, même quand ses cellules mises en forme sont parties | Refuser toute l’annulation |
| A-33.20 | Un tableau blanc dont les colonnes dépassent 2 Mio s’ouvre sans elles : on y copie encore les tableaux seuls | Alourdir chaque ouverture |
| A-33.21 | Un tableau aux cellules mises en forme se supprime désormais, par le lot réversible seulement : l’annulation rend tout. Avant, il ne se supprimait pas | — |
| A-33.22 | Copier, dupliquer ou couper une zone libre emporte les grilles posées dedans, avec leurs post-it. Une grille suit la plus petite zone qui la contient ; entre une zone et sa copie superposées, chacune garde la sienne, placée au même endroit | — |
| A-33.23 | Supprimer une grille entière passe par le même lot que les zones libres, et revient avec son ordre, ses couleurs et le style de son titre | Le plan `grid-areas`, dont l’annulation perdait ces couleurs |
| A-33.24 | « Zone seule » laisse les post-it à leur place : dans la zone où la grille était posée si elle peut les recevoir, sinon sur le tableau | Tout refuser, ce qui bloquait aussi les annulations d’avant |
| A-33.25 | Une grille se dessine toujours par-dessus les zones libres | L’ordre de création, qui cachait son titre dès qu’une zone revenait ou naissait autour d’elle |
| A-33.26 | Un contenu mis en forme que le serveur ne garde plus, après trente minutes ou cent suppressions, revient sans le style de son texte, et la page le dit ; un tableau aux cellules mises en forme revient alors sous un autre identifiant | Ne rien rendre, comme avant |
| A-33.27 | Recréer un objet supprimé lui rend le style que le serveur garde encore, s’il revient avec le même texte. Avant, le serveur répondait par une erreur interne et la page renvoyait la demande sans fin | — |
| A-33.28 | Supprimer une zone ne compare pas son contenu à ce que l’auteur voyait, comme toute suppression : un texte fini par quelqu’un d’autre juste avant est perdu si l’auteur annule. La comparaison ne se fait qu’avec un contenu mis en forme | — |
| A-33.29 | Au-delà de 600 objets, une suppression est refusée avec leur nombre. Avec une photo lourde, des copies partent l’une après l’autre, en une seule étape d’annulation | — |
| A-33.30 | Avec un texte ou une cellule mis en forme, on supprime 100 objets à la fois au plus, comme le serveur sait les rendre ; la page le dit. Avant, elle annonçait 200 et le serveur refusait | — |
| A-33.31 | Une copie de post-it entre dans la grille de l’original. Plusieurs copies forment un bloc après le dernier choisi, dans l’ordre de la grille ; dans une sélection mêlée, seules les copies de post-it rangés y entrent | Chaque copie après son original, qui sépare ce qu’on vient de copier |
| A-33.32 | Coller range après le dernier post-it choisi, à la fin si la grille est choisie ou couvre le milieu de la vue, et sous le pointeur avec « Coller ici ». Une grille verrouillée laisse la copie sur le tableau ; une grille pleine le dit | — |
| A-33.33 | `Maj+Entrée` termine aussi le titre d’une zone, parce qu’il ne montre qu’une ligne | Garder le retour à la ligne, qui cachait la suite |
| A-33.34 | « Ajouter à › Zone » crée la zone aussitôt, son titre ouvert. Un seul objet suffit, et ce qu’elle recouvre en entier y entre aussi, comme quand on la dessine | La fenêtre d’avant, avec titre et aperçu ; elle reste pour le plan de présentation et sur un serveur plus ancien |
| A-33.35 | Une zone au titre intérieur se reconnaît à `shape: 'rectangle'`, que les versions d’avant acceptent sans rien en faire : elles montrent le titre au-dessus | Un champ nouveau, que `856a63a` refuserait |
| A-33.36 | Le titre d’une grille occupe une bande au-dessus de ses post-it et fait partie d’elle : on la prend par là, on y lâche un post-it, les liaisons s’arrêtent à son bord | Descendre les post-it enregistrés, que l’image d’avant remettrait en place |
| A-33.37 | Une zone créée autour d’objets garde 84 en haut pour son titre, et compte celui qu’une ancienne zone porte au-dessus d’elle. Une zone neuve entre dans celle où elle tient avec son titre ; sinon elle reste sur le tableau | Déplacer le contenu |
| A-33.38 | Un titre trop long finit par « … », au tableau, dans les exports et les vignettes, anciennes zones comprises | Plusieurs lignes, qui couvriraient le contenu ; la coupe muette d’avant, plus fréquente en taille 36 |
| A-33.39 | La couleur du titre suit le fond : claire sur un fond foncé | — |
| A-33.40 | Une zone se dessine après toute zone plus grande qui l’entoure, partout où elle se dessine. Sans cela, le fond plein d’une zone neuve cachait une zone verrouillée ou une grille, qui ne lui sont pas rattachées | Revenir à un fond translucide |
| A-33.41 | Un rideau du plan couvre aussi le titre d’une grille et ce qui est posé dessus, pour les participants, les vignettes et les pages publiques ; les commentaires le suivent. Un titre masqué ne part plus dans les données d’une page publique | Le laisser, invisible mais lisible dans la réponse |
| A-33.42 | Gardent leur titre au-dessus, pour ne pas couvrir un contenu déjà placé : la copie liée d’une grille, les modèles, le tableau de démonstration, les maquettes, les pages venues de draw.io, PDF, PowerPoint et Visio | — |
| A-33.43 | Dans le PowerPoint modifiable, le titre intérieur devient un texte de la diapositive | — |
| A-33.44 | Là où la copie est restreinte, ou sur un serveur plus ancien, le tableau arrive avec son texte seul et un message le dit | Refuser toute la copie |
| A-33.45 | Seuls les post-it se rangent en cases. Les autres objets d’une grille forment un bloc libre dessous. La largeur de la grille ne change pas à cause d’eux, mais on ne peut plus la réduire en deçà | — |
| A-33.46 | Un trait, une ligne ou un connecteur lâché sur les post-it les annote : il reste où il est, hors de la grille | Le descendre sous eux |
| A-33.47 | Un objet créé, collé ou doublé n’entre dans une grille que s’il tombe déjà sous les post-it | Le déplacer dès sa création |
| A-33.48 | Un groupe entre entier ou pas du tout. Un objet verrouillé suit sa grille, mais n’y entre pas et n’en sort pas. Le changement de type reste refusé dans une grille | — |
| A-33.49 | « Mettre au premier plan » explique la règle au lieu d’être grisée : la commande passe quand même la zone devant ses autres voisines | — |
| A-33.50 | Un objet verrouillé ne change de zone que si celle-ci change de taille dans le même geste, et ne bouge qu’avec elle. Une zone créée ou glissée autour de lui ne le prend pas : la fiche ne parle que d’agrandir. Une zone réduite le rend | — |
| A-33.51 | Le cadre du canevas borné se place quand on l’enregistre, au milieu du contenu visible, puis ne bouge plus. Si le contenu a changé depuis, « Recentrer le cadre » le replace | Un cadre qui suit le contenu, il bougerait sous les yeux des autres |
| A-33.52 | Le centre est dans une ligne masquée `:canvas` de `board_objects`, comme les étiquettes, et ne vaut que pour la version des dimensions écrite avec lui | — |
| A-33.53 | Avec l’outil Sélection, un objet sorti du cadre se choisit, se déplace et se supprime comme les autres ; un clic dans le vide hors du cadre lâche la sélection. Créer hors du cadre reste impossible | — |

### [Lot 34 · Formes, liaisons et dessin](../../specs/018-experience-mural/lots/34-formes-liaisons-dessin.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-34.1 | Croquis = groupe existant | Un nouveau type d’objet |
| A-34.2 | Un dessin repris plus tard fait un second croquis | Le joindre au premier |
| A-34.3 | Marqueur ajouté | Deux pointes |
| A-34.4 | Le groupe naît au deuxième trait, dans la même étape d’annulation, et non à la fermeture de l’outil. Rien ne se perd si la page se ferme ; un trait seul reste un objet ordinaire | — |
| A-34.5 | Gomme par touches : le plus long morceau garde l’objet et ses commentaires, les autres sont des traits neufs. Le serveur compare la révision vue : deux gommes sur un même trait n’en doublent pas les restes | Effacer puis redessiner, qui perdait l’objet |
| A-34.6 | Chez un visiteur, ce qui reste est redessiné et le trait d’origine supprimé : la liste fermée de ce qu’il peut modifier n’accepte pas la réécriture d’un tracé, et elle n’a pas changé | — |
| A-34.7 | La gomme par touches demande le direct. Hors connexion, un avis le dit et rien ne s’efface ; « Trait entier » marche toujours | — |
| A-34.8 | Rotation : un champ `turned` à côté de l’angle | Étendre `rotationActive`, car la version précédente refuserait toute modification de ces objets, même un déplacement |
| A-34.9 | Un groupe tourne avec une opération par objet et une seule annulation. Depuis la troisième tranche, elles partent dans un seul lot, accepté ou refusé en entier | — |
| A-34.10 | Bouts, tirets, courbe et silhouettes : un champ en plus d’une valeur que la version précédente connaît (`arrow`, `dashed`, `curve`, rectangle ou ellipse) | Étendre les listes, que cette version refuserait |
| A-34.11 | Un croquis entre dans le plan par un de ses traits | Une étape qui vise un groupe, donc une donnée nouvelle |
| A-34.12 | Un croquis ne se masque pas : le rideau ne couvrirait qu’un trait. L’avis conseille de l’entourer d’une zone et de masquer la zone | — |
| A-34.13 | Clic droit sur un croquis, « Plan de présentation » : il entre tel quel. Avant, une zone se créait autour de lui | — |
| A-34.14 | Un visiteur courbe une liaison par le menu « Courbure », sans la poignée | — |

### [Lot 35 · Exports, versions et journal](../../specs/018-experience-mural/lots/35-exports-versions-journal.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-35.1 | « Tout le tableau » d’office | Une page par zone |
| A-35.2 | Remplacée au lot 62 : 14 000 points si le navigateur annonce 8 Go de mémoire, 8 192 sinon | 14 000 partout, soit près de 800 Mo |
| A-35.3 | Récupérer pose une copie | Remplacer l’objet actuel, ce qui effacerait le travail fait depuis |
| A-35.4 | Pas d’archive HTML | La livrer |
| A-35.5 | PowerPoint modifiable : il reste par zone, il ne sait pas porter tous les objets | Le retirer |
| A-35.6 | Un objet à cheval sur le bord d’une zone compte parmi ceux « en dehors » : la page le coupe | Ne compter que les objets entièrement absents |
| A-35.7 | Zone écartée de la présentation : absente de l’export par zone, comme avant, et son contenu est compté | L’ajouter malgré le réglage |
| A-35.8 | La fenêtre se ferme au lancement, l’export continue | La garder ouverte, ce qui bloquerait le tableau |
| A-35.9 | Le bouton dit ce qu’il fait (« Exporter les zones en PDF ») | « Télécharger », qui ne dit ni le format ni le contenu |
| A-35.10 | Fond au choix pour le PNG, le PDF et le PowerPoint en images ; transparent pour le PNG seul | Le SVG, qui garde son fond blanc |
| A-35.11 | Une sélection ou une partie cadrée ne revient pas comme dernier choix : elle ne vaut que pour son tableau | — |
| A-35.12 | La liste d’actions (Ctrl+/) garde ses commandes d’export directes | Les faire passer par la fenêtre |
| A-35.13 | Un objet supprimé donne son type au journal, jamais son texte | Le montrer, ce qui rouvrirait un contenu effacé |
| A-35.14 | Les filtres du journal s’appliquent dans la page ; sous un filtre sans résultat, elle charge d’elle-même les lignes plus anciennes, dix pages au plus | Un filtre du serveur |
| A-35.15 | Récupérer garde le clic qui pose la copie (lot 09) | La place d’origine, souvent occupée depuis |
| A-35.16 | Une partie cadrée suit l’écran : ni étape masquée, ni branche repliée, ni objet hors des limites du tableau. En SVG, un objet coupé par le cadre garde tout son contenu, et la fenêtre le dit | Retirer la partie du SVG |
| A-35.17 | Un seul export long à la fois | Plusieurs en parallèle, la mémoire du navigateur n’y suffit pas |

### [Lot 36 · Accueil et salons](../../specs/018-experience-mural/lots/36-accueil-salons.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-36.1 | Restaurer rend le salon, pas les personnes invitées une par une | Tout rendre |
| A-36.2 | Garder la fenêtre de création | Ouvrir aussitôt un tableau vide |
| A-36.3 | La copie d’un tableau d’un espace de travail reste dans cet espace ; un tableau personnel peut entrer dans un salon de n’importe lequel des siens | Copier vers un autre espace |
| A-36.4 | Restaurer ne rend le salon que si la fenêtre l’a annoncé (`returnToSpaceId`). Une page plus ancienne, qui annonce un retour privé, l’obtient. Un simple lecteur du salon peut y restaurer son propre tableau | — |
| A-36.5 | Un tableau personnel qui entre dans un salon garde ses invités membres de l’espace. Les autres sortent ; invitations, demandes d’accès, lien visiteur, intégrations et jetons s’arrêtent | Tout retirer |
| A-36.6 | La fenêtre de déplacement compte les personnes qui gagnent ou perdent l’accès, sans les nommer, comme entre deux salons | La liste des noms, qui montrerait les membres d’un salon avant d’y entrer |
| A-36.7 | L’écran de première arrivée ne s’ouvre qu’après une inscription, dans la page, sans bloquer « Nouveau tableau » | Une fenêtre obligatoire, ou un écran pour les comptes déjà ouverts |
| A-36.8 | L’espace choisi dans la colonne propose son premier salon où l’on peut créer, puisqu’un nouveau tableau d’espace a toujours un salon | — |
| A-36.9 | Supprimer un salon est réservé au propriétaire de l’espace, qui choisit un autre salon ou « Sans salon, à leur propriétaire » | Ouvrir ce geste aux éditeurs du salon |
| A-36.10 | Les archives suivent la destination. Elles ne reviennent dans ce salon que si leur propriétaire y a accès ; sinon, pour lui seul | — |
| A-36.11 | Quitter un salon y laisse ses propres tableaux, qui restent à soi. Refusé si l’accès vient d’un groupe, même en partie | — |
| A-36.12 | Quitter un espace transmet au propriétaire de l’espace les tableaux actifs et les archives encore récupérables ; les archives au délai dépassé restent en place | Refuser aussi dans ce cas, car on ne peut pas toujours les révéler soi-même |
| A-36.13 | Tout départ confirme un aperçu signé, valable cinq minutes ; si la situation a changé, rien ne se fait et l’aperçu est relu | — |
| A-36.14 | La page est gardée par onglet, l’espace et le tri par navigateur : un nouvel onglet s’ouvre sur l’accueil. L’ordre des trois derniers salons change quand on quitte un salon, pas sous le pointeur | — |
| A-36.15 | Un tableau archivé s’ouvre à son adresse ordinaire ou depuis « Tableaux archivés », sans l’aperçu des copies liées | L’ouvrir aux autres membres |

### [Lot 37 · Documents sur le tableau](../../specs/018-experience-mural/lots/37-documents.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-37.1 | Tuile avec icône pour les documents bureautiques | Attendre un convertisseur |
| A-37.2 | L’objet `video`, déjà lié à un fichier, sert de tuile à tous les documents | Le nouveau type prévu ici, que la version précédente refuse de lire ; un retour en arrière aurait bloqué les tableaux |
| A-37.3 | La première page d’un PDF est dessinée par le navigateur de qui l’ajoute ou l’ouvre, puis gardée avec le tableau | Un convertisseur sur le serveur ; un dessin de fond chez chaque éditeur, retiré après relecture |
| A-37.4 | Anciens formats `.doc`, `.xls`, `.ppt` refusés, avec le conseil d’enregistrer en `.docx`… Leurs macros ne se détectent pas sans ouvrir le fichier | — |
| A-37.5 | L’extraction passe par la pose de contenu commune : une étape d’historique. Trente pages au plus à la fois, limite déjà en place. Elle n’est pas proposée sur un canevas borné, comme avant | — |
| A-37.6 | Une image et un document lâchés ensemble sont acceptés ; vingt documents au plus à la fois | — |
| A-37.7 | Le presse-papiers ne porte pas le fichier : la tuile le retrouve sur son tableau, et un message le dit ailleurs | Copier le fichier d’un tableau à l’autre, qui demande de vérifier les droits des deux côtés |
| A-37.8 | Déposer un PDF ne demande plus de confirmation : la tuile se pose, on extrait ensuite | — |
| A-37.9 | Documents à macros refusés | Un avertissement |

### [Lot 38 · Tableaux : objets dans les cellules](../../specs/018-experience-mural/lots/38-objets-dans-cellules.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-38.1 | Appartenance déduite de la position | Un lien enregistré |
| A-38.2 | Demander avant de supprimer le contenu | Tout supprimer |
| A-38.3 | Un objet verrouillé suit son tableau | Le laisser en place, ce qui le sortirait de sa cellule |
| A-38.4 | L’ajustement d’une cellule est une étape d’historique marquée `follows` : annuler ou rétablir la prend avec le geste qui l’a causée | Ne pas l’enregistrer, ce qui rendait fausses les annulations plus anciennes |
| A-38.5 | Un trait, une liaison ou une forme qui entoure d’autres cellules n’agrandit rien : c’est une annotation | — |
| A-38.6 | Masquer une ligne garnie est refusé avec un message | Rendre ses objets transparents, qui perdrait leur opacité et les laisserait dans les exports |
| A-38.7 | Un tableau supprimé seul revient sous ses objets à l’annulation, par un niveau plus bas. Si un fond le cachait alors, ce sont ses objets qui montent d’un niveau | — |
| A-38.8 | « Ligne et son contenu » se redemande si un objet y est arrivé depuis la question | — |
| A-38.9 | Aucun contrat facultatif pour les grands tableaux : le schéma les accepte | La commande d’exploitation, inutile ici |
| A-38.10 | Une cellule trop petite pour être lue, un visiteur et la vue Colonnes relient le tableau entier. Pas de liaison d’une cellule à une autre du même tableau | — |
| A-38.11 | La ligne visée est supprimée : la liaison revient au tableau entier | La supprimer aussi |

### [Lot 39 · Tableau dynamique et planificateur sur le canevas](../../specs/018-experience-mural/lots/39-tableau-dynamique-planificateur.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-39.1 | Planificateur fait de zones en grille | Un nouvel objet |
| A-39.2 | Garder le Kanban des cartes et la chronologie | Les remplacer |
| A-39.3 | Offert à tous | Le réserver à une offre, comme Mural |
| A-39.4 | Le planificateur est une zone libre qui contient des zones en grille marquées dans `points[0]`. Une version précédente garde ce point sans le lire | Un champ nouveau |
| A-39.5 | Le serveur range et étiquette dans la transaction de chaque écriture, quelle que soit la page. Les colonnes ont la même largeur et la même hauteur ; vingt au plus | — |
| A-39.6 | Une note qui entre dans une colonne perd les étiquettes des autres colonnes ; sortie vers le tableau, elle perd celle de sa colonne. Les notes d’une colonne supprimée se posent sous le planificateur et gardent leur étiquette | — |
| A-39.7 | Une étiquette reprend le titre, coupé à 32 caractères. Elle n’entre pas dans la liste des étiquettes du tableau | — |
| A-39.8 | Une note verrouillée garde ses étiquettes quand sa colonne change de nom : le verrou passe avant. Pendant un tour privé, les étiquettes ne suivent pas | — |
| A-39.9 | Un objet verrouillé ne change pas de place : le geste qui le déplacerait est refusé, même parti d’une autre colonne. Seule la hauteur commune peut changer autour de lui ; un verrou d’animateur la retient aussi quand il porte sur la zone ou une colonne | — |
| A-39.10 | Un visiteur ne peut ni renommer, ni déplacer, ni redimensionner un planificateur ou une colonne | — |
| A-39.11 | Une plage collée passe par-dessus les rangs masqués. Supprimer un choix qui en contient l’annonce dans le menu | — |
| A-39.12 | Pas de tuile pour les visiteurs, ni pour eux de commandes « Figer » et « Masquer » ; ils voient le résultat | — |
| A-39.13 | Une fusion à cheval sur la limite est figée en entier. Un en-tête qui prendrait plus de la moitié de la vue ne se fige pas ; un tableau tourné, trop petit pour être lu ou synchronisé non plus | — |
| A-39.14 | Une ligne masquée réduit le tableau et garde son contenu et sa taille. Un bouton au bord la rend, ainsi que le menu. Elle ne paraît pas dans les exports en image ; le CSV la contient | — |
| A-39.15 | Seules les adresses `http` et `https` écrites en entier deviennent des liens. Un clic montre l’adresse avant de l’ouvrir ; deux clics ouvrent la saisie | — |

### [Lot 40 · Barre d’objet, menus et verrous](../../specs/018-experience-mural/lots/40-barre-menus-verrous.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-40.1 | Cadenas visible en permanence | Au survol |
| A-40.2 | « Taille automatique » proposée quand le texte déborde | Agrandir la note |
| A-40.3 | L’opacité appartient à chaque couleur, pas à l’objet entier | Le champ `opacity`, qui pâlirait aussi le texte |
| A-40.4 | Le curseur s’arrête à 5 % ; « Transparent » reste un choix à part | — |
| A-40.5 | La transparence d’origine d’une zone sans couleur choisie ne passe pas à la couleur suivante (`plainAreaFill`) | — |
| A-40.6 | La taille revient depuis le coin haut gauche ; papier, contour et forme restent. Une note d’une zone en grille, ou qui sortirait du canevas, garde sa taille | — |
| A-40.7 | Changer de contenu garde les étiquettes et le lien. Une ancienne note qui porte texte et croquis garde les deux | — |
| A-40.8 | Les encres que l’application écrivait elle-même (fiches de lien, schémas importés, annulation sur fond sombre) comptent comme automatiques. Qui choisirait exactement une de ces teintes la verrait suivre le papier | — |
| A-40.9 | « Ardoise », dans le format du texte, vaut maintenant `#33404b`, comme dans la palette : un choix explicite, qui reste | — |
| A-40.10 | Décision du pilotage : un objet au verrou réservé ne se range pas dans une zone ; le rangement est refusé en une phrase, le verrou n’est jamais abaissé. Vaut aussi pour une personne qui anime : ce verrou n’existe pas dans une zone, elle le lève d’abord | — |
| A-40.11 | Pas de commande qui déverrouille, agit et reverrouille, contrairement à la première piste : un membre peut déjà lever un verrou de membre, et le verrou réservé reste refusé partout. Moins de code à protéger | — |
| A-40.12 | Le contenu d’un tableau prend le niveau « tout membre ». Déverrouiller le tableau libère aussi un objet verrouillé seul auparavant ; l’annulation rend l’état exact. Un objet au verrou réservé garde le sien et la page le dit | — |
| A-40.13 | La référence ne dit rien d’une sélection mêlée : agir sur le reste et le dire, comme la suppression le faisait déjà | — |
| A-40.14 | Cinq couleurs claires fixes, sans palette libre : le geste reste rapide et l’encre lisible | — |
| A-40.15 | Le raccourci n’agit que pendant la saisie, comme Ctrl+B ; il ne s’annonce que là | — |
| A-40.16 | La ligne masquée garde aussi le surlignage du texte précédent : un visiteur ou une page d’avant, qui ne l’envoie pas, le retrouve en annulant | — |
| A-40.17 | Si le report d’un surlignage dépasse les 128 plages ou 32 Kio d’un format, l’écriture de la personne passe et ces plages sont abandonnées : perdre du fluo vaut mieux que refuser un texte | — |

### [Lot 41 · Cartes mentales](../../specs/018-experience-mural/lots/41-cartes-mentales.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-41.1 | Un nœud déplacé emporte ses descendants | Le déplacer seul |
| A-41.2 | La disposition se déduit de la place des enfants | L’enregistrer |
| A-41.3 | Le repli est propre à chaque personne, gardé dans son navigateur | Le partager, ce qui changerait la vue des autres |
| A-41.4 | `Entrée` sur un nœud choisi ajoute un voisin au lieu d’ouvrir son texte, comme le demande le point 2. La frappe directe et le double-clic l’ouvrent toujours | — |
| A-41.5 | Les flèches seules passent d’un nœud à l’autre ; `Maj` et une flèche déplacent la branche | Garder le déplacement sur les flèches seules |
| A-41.6 | Une branche qui contient un nœud verrouillé ne se supprime pas ; un message le dit. Déplacée, elle laisse ce nœud en place, comme une sélection multiple | Supprimer le reste, qui laisserait le nœud verrouillé sans parent |
| A-41.7 | La taille suit le texte, pas la taille de police : la mise en forme commune compare les tailles qu’elle a lues. Une taille choisie à la main reste le minimum | — |
| A-41.8 | Le côté d’un enfant se déduit de sa place et de l’alignement de ses voisins | L’enregistrer, ce qui demanderait un champ nouveau |
| A-41.9 | Les « + » n’entourent qu’un nœud à la fois, le survolé sinon le choisi, et disparaissent quand le nœud fait moins de 28 px de haut à l’écran | — |
| A-41.10 | Copier ne prend que le nœud choisi, comme avant ; Couper prend sa branche | — |
| A-41.11 | La disposition refuse une carte dont un nœud à déplacer est verrouillé, groupé ou lié | — |
| A-41.12 | Le libellé suit la même règle pour toutes les liaisons, cartes mentales ou non : `labelPosition`, de 0 à 1 le long du trait, absent au milieu. Il se glisse une fois la ligne choisie, ou se règle dans la barre (début, milieu, fin) | Un décalage libre, qui se perdrait quand la liaison change de tracé |
| A-41.13 | Un seul drapeau de `snapshot`, `shapeLinkChoices`, annonce ces champs et ceux du lot 34 | — |
| A-41.14 | Le rattachement n’écrit que le parent ; les places partent en déplacements ordinaires, dans la même annulation | Un lot atomique, donc un contrat de plus |
| A-41.15 | Ctrl pendant le glissement déplace la branche sans la rattacher, comme pour une zone. Lâcher dans le vide ne détache rien. Un nœud principal lâché sur une autre carte s’y rattache avec la sienne | — |
| A-41.16 | Sans glisser : choisir la branche, puis le nouveau parent avec Maj, et « Rattacher à … » au clic droit | — |
| A-41.17 | Une branche qui change de côté se retourne. Une branche qui contient un nœud verrouillé, groupé ou lié ne se rattache pas | — |
| A-41.18 | Étiquette et rattachement sont refusés en mode privé, en sous-groupes et pendant une présentation. Un nœud principal n’a ni étiquette ni style de liaison | — |

### [Lot 42 · Texte des autres visible pendant la frappe](../../specs/018-experience-mural/lots/42-frappe-visible.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-42.1 | Un aperçu passager | Enregistrer toutes les secondes |
| A-42.2 | Le texte sans sa mise en forme ni le curseur de saisie | Tout montrer |
| A-42.3 | Aucun verrou sur une note en cours d’écriture | La réserver au premier |
| A-42.4 | Un texte refusé revient dans la fenêtre du lot 24 | Garder le champ ouvert avec « Copier mon texte » |
| A-42.5 | Deux moitiés d’un même mot ne se réunissent jamais | Réunir lettre par lettre, qui fabrique des mots que personne n’a écrits |
| A-42.6 | Un texte mis en forme garde son fonctionnement : champ ouvert, brouillon à copier | Réunir aussi le gras et les couleurs |
| A-42.7 | Le message de `text_changed` sur le serveur reste : seul « Rechercher et remplacer » l’affiche désormais | — |
| A-42.8 | Les aperçus suivent la règle du chat de curseur, `epoch` comprise | Une seconde règle, qui aurait pu diverger pendant une manche |
| A-42.9 | Une personne n’a qu’un aperçu, celui de l’onglet où elle écrit ; elle ne voit pas le sien dans un autre onglet | — |
| A-42.10 | Un objet où l’on a écrit pendant une manche reste muet jusqu’à la fermeture de son champ hors manche ; pour un tableau, toutes ses cellules, car une ligne insérée déplace celle où l’on écrit | Reprendre l’aperçu à la fin, qui montrerait ce qui a été tapé en privé |
| A-42.11 | Un brouillon qu’aucun droit ne peut plus envoyer se rend et ne se renvoie jamais. Il quitte l’appareil quand son auteur ferme la fenêtre. Un déplacement ou une couleur gardés par une page fermée ne se rendent pas : un message le dit | — |
| A-42.12 | Un aperçu de plus de 12 Kio ne part pas vers les visiteurs, dont la liaison est bornée ; ils voient le texte à l’enregistrement | — |

### [Lot 43 · Une organisation de milliers de personnes, en SSO](../../specs/018-experience-mural/lots/43-grande-organisation.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-43.1 | Compte sans espace plutôt que refus ou espaces créés d’office. Répartir les comptes dans des espaces automatiques aurait donné à des inconnus un espace commun | — |
| A-43.2 | Remplissage par défaut conservé, pour ne rien changer aux petites installations ; le réglage `0` est conseillé au-delà de 200 comptes | — |
| A-43.3 | 2 000 groupes et 2 000 membres, au lieu d’aucune limite : une demande reste ainsi sous 65 ms pour les autres | — |
| A-43.4 | 510 connexions par adresse : une attente dure aussi cinq minutes, deux fenêtres peuvent donc se suivre, et leur somme reste sous les 1 024 places. Une seule adresse ne ferme ainsi pas la porte aux autres | — |

### [Lot 45 · Venir de Mural avec ses tableaux](../../specs/018-experience-mural/lots/45-migration-mural.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-45.1 | Un dossier entre les deux. L’outil écrit un dossier, Canevif le lit | Canevif interroge Mural |
| A-45.2 | La conversion donne une archive native (`canevif-board`, version 2), importée par le chemin existant, plutôt qu’un import par lot qui ne garde ni mise en forme ni étiquettes. Le serveur revérifie tout | — |
| A-45.3 | Commentaires et votes en post-it à droite du tableau, plutôt que de vrais fils : un fil aurait un auteur sans compte Canevif | — |
| A-45.4 | L’outil exige `--conditions-lues` et n’accepte que l’adresse de Mural ou celle de cette machine | — |
| A-45.5 | Accès en mémoire seulement : une relance redemande la connexion, l’avancement est gardé | — |
| A-45.6 | Aucun changement du schéma SQLite. `board_import_requests` suffit à une relance sans doublon : l’identifiant du reçu vient de l’espace et du tableau Mural, son empreinte porte le passage et la version | — |
| A-45.7 | Import en masse réservé au propriétaire de l’espace, pas aux administrateurs : il crée des tableaux au nom d’autrui | — |
| A-45.8 | Un tableau revient seulement à un membre actif de l’espace. Sinon il va à l’importateur, dans un salon à part. Personne n’est invité | — |
| A-45.9 | Un tableau modifié dans Mural après son import est signalé, jamais remplacé : le remplacer effacerait le travail fait ici | — |
| A-45.10 | L’annulation archive, et seulement ce que personne n’a utilisé. Toute table liée au tableau compte comme un usage, sauf une liste fermée. Une table future retient donc le tableau par défaut | — |
| A-45.11 | Un tableau annulé peut revenir de Mural. Réimporter puis restaurer l’ancien donne deux tableaux, par deux gestes volontaires | — |
| A-45.12 | Personne seule : le même dossier, sans connexion directe à Mural, qui demanderait un secret d’application côté serveur | — |

### [Lot 46 · Bouton « Publier une préversion »](../../specs/018-experience-mural/lots/46-bouton-preversion.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-46.1 | L’étiquette est posée sur la branche par défaut ; la page donne le lien du code exact | Un jeton personnel en secret, ou finir la publication à la main |
| A-46.2 | Pour l’état non contrôlé, les phrases du guide qui racontent un essai sont retirées | Garder l’avertissement seul |

### [Lot 47 · Icônes nettes à toute taille](../../specs/018-experience-mural/lots/47-icones-vectorielles.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-47.1 | Une route qui rend les tracés demandés | Charger les catégories (7 à 36 Ko chacune) |
| A-47.2 | Vérifier les pixels dans le navigateur | Croire l’identifiant |
| A-47.3 | Un tableau intégré à un autre site garde le PNG | Élargir sa politique de sécurité |
| A-47.4 | PowerPoint : icône dans l’image de la diapositive | Un SVG à part avec image de secours |

### [Lot 48 · Partager simplement, y compris avec une personne sans compte](../../specs/018-experience-mural/lots/48-visiteurs-et-sso.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-48.1 | Le propriétaire de l’organisation seul ouvre les visiteurs ; un administrateur lit. La fiche disait « un administrateur » : le choix le plus fermé est retenu, comme pour les liens visiteurs jusqu’ici | — |
| A-48.2 | L’accord vaut pour la connexion réglée ce jour-là. La régler de nouveau referme les liens. Il tombe aussi quand l’espace change de propriétaire | — |
| A-48.3 | Tout changement du réglage retire les liens déjà donnés, même s’il élargit la durée : une seule règle, facile à annoncer | — |
| A-48.4 | Table séparée : le contrat du lot 18 est déjà publié dans une image, il ne peut plus changer. Une image qui ne connaît que lui refuse ensuite le mode roulant | — |
| A-48.5 | Une visite dure sept jours au plus, même par un lien d’un an : une place abandonnée se libère, et le visiteur rouvre le lien | — |
| A-48.6 | Un lien visiteur ne fait plus rejoindre le tableau sans geste. Une personne connectée mais sans accès choisit « Entrer en visiteur » ou « Entrer avec mon compte » | — |
| A-48.7 | Un lien dont le droit a changé porte une marque dans son empreinte. Aucun changement de schéma, et une image antérieure ne le reconnaît pas : elle le refuse au lieu de lui rendre l’ancien droit | — |
| A-48.8 | La liaison en direct se referme et se rouvre au changement de droit. Un lecteur ne se montre pas aux autres, un contributeur si : les deux continuités restent séparées. Ce retour ne compte pas dans la limite de connexions de l’adresse | — |
| A-48.9 | L’entrée ne dit plus d’avance si le lien permet de modifier : l’adresse est la même pour les deux droits. Elle annonce que le nom sera visible si c’est le cas | — |
| A-48.10 | Un lien donné avant la clé, ou une clé perdue, garde le remplacement avec sa question | — |
| A-48.11 | Des vues avec « Retour » plutôt que des onglets ou des volets dans la fenêtre | — |
| A-48.12 | Pas de clavier ouvert d’office au doigt, pour voir la fenêtre entière | — |

### [Lot 49 · Menu et réglages du tableau aussi simples que ceux de Mural](../../specs/018-experience-mural/lots/49-menu-et-reglages-du-tableau.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-49.1 | Les noms de Canevif restent (« Nouveau tableau », « Exporter », « Archiver »), déjà connus de l’aide et des parcours. « Discussion du tableau » reste au menu : elle porte la pastille des messages non lus | — |
| A-49.2 | « Informations » dit « Propriétaire » et non « Créé par » : le serveur ne garde pas le créateur d’un tableau transmis | — |
| A-49.3 | Les réglages partagés, le nom et la taille reviennent au propriétaire ; la couleur reste ouverte aux éditeurs et le son à qui anime, comme avant | — |
| A-49.4 | « Apparence du tableau » reste une fenêtre à part pour la grille et les guides | — |
| A-49.5 | Le point 8 garde notre « Enregistrer une version » au lieu du « + » de Mural : le bouton dit ce qu’il fait | — |

### [Lot 50 · Compte, espaces à rejoindre, personnes d’un tableau](../../specs/018-experience-mural/lots/50-compte-espaces-personnes.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-50.1 | « Gérer les personnes » s’ouvre dans un autre onglet | Quitter le tableau, comme Mural ; une saisie en cours serait interrompue |
| A-50.2 | Dernière modification au jour, pour le propriétaire seul. Une publication sans auteurs n’y compte pas : même le jour dirait qui a écrit | — |
| A-50.3 | 40 tableaux actifs hors salon par membre et par espace (`looseBoardLimit`), administrateurs exceptés. L’espace en admet 200 en tout : sans plafond, une seule personne le remplissait | — |
| A-50.4 | Contrat facultatif pour les espaces à rejoindre, leurs demandes et les événements refusés : accordé par la session de pilotage, quatrième table comprise, à valider par le propriétaire à sa recette | — |
| A-50.5 | Page d’une personne : « ses tableaux récents » veut dire les tableaux en commun, du dernier modifié au plus ancien | Les dater par ses gestes à elle, ce qui dirait quand elle travaille et trahirait une publication anonyme |
| A-50.6 | La liste CSV est une section et non un onglet : la fenêtre du lot 48 n’a pas d’onglets | — |
| A-50.7 | Propriétaire et administrateurs règlent la visibilité | Propriétaire seul, comme pour les visiteurs |
| A-50.8 | 150 membres et 50 entrées par jour pour l’entrée libre, cinq espaces visibles par propriétaire, 100 demandes par espace : nombres à valider par le propriétaire | — |
| A-50.9 | GStack : les skills de plan et de revue n’ont pas été lancés ; le cycle de la consigne commune (fiche, essais, relecteurs `enterprise-*`) les remplace | — |

### [Lot 51 · Contenu des panneaux d’outils](../../specs/018-experience-mural/lots/51-contenu-des-panneaux.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-51.1 | Émojis de Twemoji, CC BY 4.0, 0,85 Mo sur le serveur | Noto (3 fois plus lourd, sans drapeaux de pays dans ce paquet), Fluent (sans drapeaux ni familles) |
| A-51.2 | Le panneau montre les dessins qui se posent | La police du poste |
| A-51.3 | Neuf émojis d’Unicode 18 restent dessinés par la police, s’il y en a une | Les retirer |
| A-51.4 | Les émojis déjà posés restent des images | Les reconnaître |
| A-51.5 | Une pose attend le dessin, deux secondes au plus | Poser tout de suite avec la police |
| A-51.6 | Recherche active à l’ouverture, sauf au toucher | Partout |
| A-51.7 | Flèches gauche, haut, bas et double : repli en rectangle | Une flèche vers la droite |
| A-51.8 | Maj+F pour le mode concentration | Aucun raccourci |
| A-51.9 | Un champ facultatif porte la forme voulue ; une ancienne version refuse l’annulation | La laisser défaire à moitié |
| A-51.10 | « Verrouiller des objets… » réservé aux animateurs | Tout membre |
| A-51.11 | Les créations du clic droit sous « Ajouter du contenu » | À plat |
| A-51.12 | La taille s’affiche toujours ; son réglage disparaît | Le garder |
| A-51.13 | L’état « non lu » reste dans le navigateur ; ce qui précède la première ouverture est lu | Une table au serveur |
| A-51.14 | Masquer les commentaires vaut jusqu’au rechargement ; en ouvrir ou en écrire un les remontre | Le retenir |
| A-51.15 | Thèmes originaux ; les post-it de même couleur restent ensemble | Couleurs de Mural |
| A-51.16 | La tuile « Zone en grille » reste face à un serveur sans `areaLayouts` | La retirer partout |
| A-51.17 | « Trapèze » passe dans Organigramme | Le garder dans Formes |

### [Lot 52 · Modèles : l’emplacement et l’ajout ultérieur](../../specs/018-experience-mural/lots/52-modeles.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-52.1 | Un modèle est une ligne de `boards` à l’état 4, comme la bibliothèque à l’état 3 | Table facultative installée par script |
| A-52.2 | Le serveur relève lui-même le tableau publié | Contenu envoyé par la page, comme la bibliothèque |
| A-52.3 | Publier pour l’espace demande de modifier un tableau de cet espace, ou de posséder un tableau personnel | Le seul droit de copier |
| A-52.4 | Un tableau classé « copie réservée » ne se publie pas, même pour soi et par son propriétaire | Refus limité à l’espace |
| A-52.5 | Pas de nom d’auteur sur un modèle ; le journal garde le geste | Auteur affiché |
| A-52.6 | Les limites de la pose : 200 objets et 6 Mo ; 50 modèles par personne, 200 par espace | Limite propre aux modèles |
| A-52.7 | Outil « Modèles » soumis au réglage de l’outil « Bibliothèque de contenu » | Un réglage d’animation de plus |
| A-52.8 | Au téléphone et sur un écran très bas, « Modèles » est dans « Plus d’outils » | En tête de la barre du bas |
| A-52.9 | Vue inchangée après la pose, même si le modèle la dépasse | Zoom automatique |

### [Lot 53 · Tableau dynamique sur le canevas](../../specs/018-experience-mural/lots/53-tableau-dynamique-canevas.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-53.1 | Types choix, case, date et personne gardés dans `points` | Étendre les types de la fenêtre de données, que la version précédente refuserait de relire |
| A-53.2 | Trier range les lignes pour tout le monde et s’annule | Un tri propre à chacun, qui séparerait les numéros de ligne et les objets posés |
| A-53.3 | Un post-it déjà sur le tableau et glissé sur un tableau dynamique devient une ligne et disparaît, comme un post-it neuf. Celui d’une bibliothèque ou d’une copie garde son original. Un lot dont le milieu tombe sur le tableau entre en entier | — |
| A-53.4 | Un post-it vide, verrouillé, relié, dessiné, mis en forme, avec une étiquette, un lien ou des réactions reste posé : une cellule perdrait ce qu’il porte. Un message le dit | — |
| A-53.5 | Une personne est un nom écrit, pas un compte : personne n’est prévenu. Un visiteur ne reçoit pas la liste des membres | — |
| A-53.6 | La vue Colonnes n’est pas montrée dans la vidéo : elle suit la documentation publique | — |

### [Lot 54 · Une seule façon de présenter](../../specs/018-experience-mural/lots/54-une-seule-presentation.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-54.1 | « Arrêter », venu du lot 49, devient « Terminer » pour qui conduit : un seul mot pour finir. Qui suit garde « Quitter » | — |
| A-54.2 | Faire suivre reste ouvert aux éditeurs, comme avant ce lot ; le plan se prépare toujours quand on anime | — |
| A-54.3 | Une étape masquée est présentée sous son rideau à tout le monde. Une zone masquée garde son titre, comme avant ; un post-it, un texte ou une forme dit « Étape masquée » | — |
| A-54.4 | Une page ancienne suit un plan : une zone lui arrive comme avant, une autre étape comme un canevas ouvert et cadré. Elle ne peut pas en prendre la conduite | — |
| A-54.5 | Le quiz et les commentaires de zone restent liés aux zones de premier niveau : une étape qui n’en est pas une ne les propose pas | — |
| A-54.6 | « Couper les réactions sur mon écran » vaut pour son écran et jusqu’à la fermeture de la page ; les siennes s’affichent toujours | — |
| A-54.7 | « Outils des participants » garde ce nom, plus clair que « Barre personnalisée » | — |

### [Lot 55 · Voir bouger en direct, poser à côté](../../specs/018-experience-mural/lots/55-direct-et-place-libre.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-55.1 | Message `object-motion` à part, sur le passage de 100 ms des curseurs | Ajouter le geste au message des curseurs |
| A-55.2 | Un objet refusé retient tout le geste | Montrer les autres |
| A-55.3 | Ne pas dire qui déplace | Nom près de l’objet |
| A-55.4 | Un collage au clavier d’objets copiés cherche aussi une place libre | Seulement liens et textes |
| A-55.5 | Une zone ou une grille posée d’un clic n’évite pas les post-it | Se poser à côté |
| A-55.6 | Une zone libre et un grand objet verrouillé servent de fond : on pose dessus | Les éviter |

### [Lot 56 · Saisie visible et gardée](../../specs/018-experience-mural/lots/56-saisie-visible-et-gardee.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-56.1 | La frappe d’un visiteur passe par les gardes des membres, plus celles de ses modifications | Une seconde voie, qui aurait pu diverger |
| A-56.2 | Une page de visiteur restée sur la version précédente n’envoie rien et continue de lire | — |
| A-56.3 | Qui masque son curseur ne montre pas sa frappe, comme un membre | — |
| A-56.4 | Une saisie se garde deux heures, chiffrée avec la clé des brouillons du compte | — |
| A-56.5 | Un objet écrit pendant une manche privée n’est plus gardé tant que son champ n’a pas été fermé hors d’elle | — |
| A-56.6 | La question du navigateur avant de quitter reste | — |
| A-56.7 | La saisie d’une cellule se propose à la copie | Rouvrir la cellule, dont la place a pu changer |

### [Lot 57 · Carte mentale et cellules, derniers gestes](../../specs/018-experience-mural/lots/57-carte-mentale-et-cellules.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-57.1 | Le départ et la fin d’un vote arrivent toujours par une relecture, en deux à trois secondes | Un message de plus dans le direct, juste avant la préversion |
| A-57.2 | « Code », gras et italique valent pour toute la cellule ; un lien est l’adresse écrite | — |
| A-57.3 | Les couleurs automatiques d’une carte mentale ne s’enregistrent pas | — |

### [Lot 58 · Administration générale](../../specs/018-experience-mural/lots/58-administration-generale.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-58.1 | Le contrat s’installe par une option à part, `--application` | L’ajouter à la commande existante |
| A-58.2 | Un contrat abîmé refuse le démarrage ; `administrator --repair` le remet en état | Démarrer quand même, ce qui laisserait entrer un compte suspendu |
| A-58.3 | Dix personnes désignées au plus, jamais depuis la page | — |
| A-58.4 | Sept jours entre la suspension d’un propriétaire et la cession de son espace | — |
| A-58.5 | La règle des visiteurs vaut aussi pour les tableaux personnels, même sans personne désignée | — |
| A-58.6 | Tableaux sans classification : une case du propriétaire de l’espace, éteinte partout | — |
| A-58.7 | « Dernière connexion » est celle de la session ouverte la plus récente | Garder un historique, donnée de plus sur chaque personne |

### [Lot 79 · Recette d’ensemble](../../specs/018-experience-mural/lots/79-recette-d-ensemble.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-79.1 | Ctrl+V colle sous la souris quand elle est sur le tableau. Un contenu de taille voisine dessous, original ou copie d’avant, décale la copie à côté ; un objet au moins quatre fois plus grand la reçoit. Ailleurs, place libre près du milieu. Précise A-55.4 et A-33.32 | Toujours près du milieu |
| A-79.2 | Des lignes sans colonnes proposent d’abord un post-it par ligne ; la fenêtre reste, le texte y est à un clic. Une seule ligne reste un texte, sans fenêtre | Coller sans fenêtre, alors que Mural en ouvre une |
| A-79.3 | Chacun se voit dans la couleur que les autres lui voient | — |
| A-79.4 | Bandeau du mode privé en une phrase | — |
| A-79.5 | Une annonce sur le tableau dit à chaque éditeur que des groupes sont ouverts, et le sien | — |
| A-79.6 | « Rejoindre la présentation » reste un clic | Déplacer tout le monde d’office |
| A-79.7 | Visiteurs qui écrivent en mode privé : à décider par le propriétaire, rien de construit | — |

### [Lot 139 · Serveur et journal](../../specs/018-experience-mural/lots/139-serveur-journal.md)

| N° | Choix | Autre option |
|---|---|---|
| A-139.1 | Retenu par délégation (session de pilotage, 29 décembre 2026), **à revoir par le propriétaire** : quand quelqu’un lève un niveau posé par l’analyse automatique, l’administration apprend qu’il restreignait le tableau, sans savoir lequel. Si le tableau part ensuite de l’espace, la ligne de son départ le dit aussi, avec son identifiant | Nommer le niveau, qui dirait ce que l’analyse a trouvé (un seul niveau restreint au catalogue suffit déjà à le deviner) ; ou tout taire, et ne plus voir qu’une protection est tombée |
| A-139.2 | Retenu par délégation (session de pilotage, 29 décembre 2026), **à revoir par le propriétaire** : le propriétaire du tableau choisit seul un niveau moins strict pour l’IA ou les visiteurs, comme pour la copie. Un éditeur peut toujours choisir plus strict | — |

### [Lot 128 · La fin du chantier des ateliers](../../specs/018-experience-mural/lots/128-ateliers-fin.md)

Retenus par délégation le 28 décembre 2026 : choix recommandés, à revoir par le propriétaire.

| N° | Choix | Autre option |
|---|---|---|
| A-128.1 | Un navigateur garde une visite par lien visiteur, huit au plus. « Fermer la visite » ne ferme que celle de l’onglet | Une seule visite : un second lien ferme le premier |
| A-128.2 | Qui anime coupe les réactions des participants et des visiteurs pour tout le tableau, et garde les siennes ; chacun peut toujours les couper sur son écran | Les couper aussi pour qui anime |

### [Lot 12 · Clôture du développement](../../specs/018-experience-mural/lots/12-cloture.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-12.1 | Une grille prend un post-it dont le milieu tombe dedans ; vide, elle prend celui qu’elle recouvre d’au moins un quart. Ctrl suspend la prise | Prendre tout ce qu’elle touche |
| A-12.2 | Restent dehors : objets groupés, verrouillés, tournés ou masqués par le plan. Une colonne de planificateur ne prend rien | — |
| A-12.3 | Une zone neuve se réduit à 60 % de la vue sur un canevas borné ; une grille neuve garde 420 px de large | — |
| A-12.4 | Le guide attend la fin du minuteur pour s’ouvrir seul ; l’Aide l’ouvre toujours | Ne jamais l’ouvrir sur un tableau déjà rempli |
| A-12.5 | Limites de TM-071. Une carte déjà plus profonde que 200 niveaux s’ouvre et s’annule, sans nœud neuf au bout. Une image trop grande déjà enregistrée garde sa place, vide. Elle se supprime seule, mais ne se copie ni ne se rétablit | — |
| A-12.6 | Trois appels par compte | Un seul, qui gênerait un changement de tableau |
| A-12.7 | Une suspension ne ferme que les invitations dont l’auteur est connu | Fermer aussi les autres, comme au retrait, car l’annuaire agit sans geste d’un administrateur |
| A-12.8 | L’essai « the screen holder can always release the grant » change d’attente : le débit épuisé par une personne ne bloque plus l’animation. Il vérifie toujours que rendre l’écran ne rend pas de débit | — |
| A-12.9 | Restent dans le navigateur après une déconnexion les identifiants et dates des derniers tableaux et salons ouverts, sans nom | — |
| A-12.10 | Sur un tableau d’espace, l’adresse entière reste à qui administre l’espace | Ne montrer que le nom, qui ne départage pas deux homonymes |
| A-12.11 | Un tableau personnel garde les adresses entières : son propriétaire les a saisies | — |
| A-12.12 | Une grille qui refuse un dépôt n’écarte plus ses post-it | Les écarter puis les ramener |
| A-12.13 | Un modèle se refuse au-delà de 24 Mio de source, quatre fois la limite du contenu | — |

### [Lot 135 · Derniers points de confidentialité](../../specs/018-experience-mural/lots/135-derniers-points.md)

Pris par délégation : le propriétaire a demandé le 28 décembre 2026 de retenir les choix recommandés. **À revoir par lui.**

| Nº | Choix | Autre option |
|---|---|---|
| A-135.1 | Une étape masquée ne sort d’un export en image, PDF, PowerPoint ou CSV que pour qui peut la révéler ; les autres obtiennent un rideau « Étape masquée ». La fenêtre d’export le dit avant. Règle déjà retenue pour la copie | La laisser à tous ceux qui exportent, ou à personne |
| A-135.2 | La déconnexion efface aussi les identifiants des derniers tableaux et salons : remplace A-12.9 | — |
| A-135.3 | 300 inscriptions par mot de passe, par réseau et par cinq minutes, réglable : une salle de 120 personnes s’inscrit derrière une seule adresse (lot 138) | 100, qui en refusait vingt ; 500, comme en 1.0.5 |

Le navigateur de qui peut modifier reçoit toujours ce contenu : question 4 de [En attente](en-attente.md), encore ouverte.

### [Lot 125 · Fin du chantier serveur](../../specs/018-experience-mural/lots/125-fin-serveur.md)

Retenu par le pilotage, par délégation, le 29 décembre 2026. **À revoir par le propriétaire.**

| Réf. | Choix | Autre option |
|---|---|---|
| A-125.1 | Sur Kubernetes à un seul pod, Canevif éteint reste trois secondes à refuser les demandes (`CANEVIF_DEPARTURE_MS`), et la sonde le retire du Service après deux échecs d’une seconde. Chaque redémarrage coupe environ trois secondes de plus ; plus aucune demande ne reste muette jusqu’à deux minutes | Garder la coupure la plus courte : retirer le réglage et remettre la sonde à trois échecs de cinq secondes |

### [Lot 137 · Fin de l’accueil et du partage](../../specs/018-experience-mural/lots/137-accueil-fin.md)

| ID | Choix retenu | Écarté |
|---|---|---|
| A-137.1 | Retenu par délégation (session de pilotage, 29 décembre 2026), **à revoir par le propriétaire** : une personne connectée qui ouvre un lien visiteur trouve son nom prérempli, comme dans Mural. La page dit que les autres le verront si le lien permet de modifier, et qu’elle peut le vider. Complète A-48.6 | Laisser le champ vide, comme le préférait la relecture de sécurité |

### [Lot 142 · Comme dans Mural](../../specs/018-experience-mural/lots/142-comme-mural.md)

Décidé par la session de pilotage, par délégation, le 30 décembre 2026.

| ID | Choix retenu | Écarté |
|---|---|---|
| A-142.1 | `Ctrl+D` : la copie saute la place occupée et reste près de l’original (remplace la seconde partie d’A-31.16) | À droite, que la place soit libre ou non |
| A-142.2 | Un texte collé prend la taille d’un paragraphe, 46. Les textes existants ne changent pas ; plusieurs lignes restent des post-it | 23, comme avant |
| A-142.3 | Un clic sur un point de connexion ouvre le nouvel objet, curseur visible | Attendre la première lettre |
| A-142.4 | A-55.5, A-36.2 et la fin de vote confirmée à un ou deux votants tiennent | Les changer |
| A-142.5 | Le volet du planificateur ne s’ouvre plus à la pose ; « Titre et colonnes » l’ouvre | L’ouvrir d’office (lot 133) |
| A-142.7 | L’invitation à voter nomme la personne qui lance le vote, là où la liste des présents la montre ; rien n’est enregistré | « L’animation du tableau » pour tous |
| A-142.6 | Le premier objet d’une autre personne ne recadre plus la vue s’il est déjà visible (précise A-25.6) | Toujours recadrer |

### [Lots 145 à 148 · 1.0.10 et 1.0.11](../../specs/018-experience-mural/lots/148-lettres-et-essais.md)

Choisi par les agents, en autonomie, le 31 décembre 2026. **À revoir par le propriétaire.** Le détail et la façon de revenir en arrière sont dans chaque fiche.

| ID | Choix retenu | Écarté |
|---|---|---|
| A-145.1 | Renommage refusé par Windows : 20 secondes de reprise, puis décompression droit dans le dossier final, marqué en dernier ([fiche](../../specs/018-experience-mural/lots/145-version-1-0-10.md)) | Copier le dossier provisoire |
| A-146.1 | 118 modèles, un exemple rempli par zone, trois catégories de plus. Les méthodes déposées portent un autre nom ; les registres de marques n’ont pas été consultés ([fiche](../../specs/018-experience-mural/lots/146-bibliotheque-de-modeles.md)) | Un nombre rond, des modèles tout remplis, les noms d’origine |
| A-147.1 | Le PDF de Mural se lit dans le navigateur. Ce qui n’est pas sûr reste une image à sa place ([fiche](../../specs/018-experience-mural/lots/147-venir-de-mural-seul.md)) | Convertir sur le serveur ; deviner davantage |
| A-148.1 | La fenêtre d’un texte rendu laisse 1,5 seconde à un champ tout juste ouvert, puis recueille ce qui se tape encore | Attendre sans limite que le champ se ferme |

**Accord écrit du propriétaire**, 31 décembre 2026 : CVE-2026-159452 dans l’image PostgreSQL, [EXC-10](../security/controls.md#exceptions). Puis, à 17 h 48 UTC, la même faille dans la bibliothèque SQLite de Node 24.24.0, image de Canevif : EXC-11.

### [Batch 150 · English by default, documentation](../../specs/018-experience-mural/lots/150-english-documentation.md)

Owner’s request, 1 January 2027: « à chaque fois qu'un texte ne peut être que dans une langue, il faut qu'elle soit en anglais par défaut pour que le plus de monde comprenne » (“whenever a text can only be in one language, it must be in English by default so that as many people as possible understand”), then « Si la documentation dans le repo est en français uniquement, soit on fait une version en anglais, soit on fait en sorte que l'anglais soit le seul par défaut » (“If the documentation in the repo is in French only, either we make an English version, or we make English the only default”). The choices below are the agents’, made autonomously. **To be reviewed by the owner.** To go back: the French texts are in Git, before this batch.

| ID | Choice made | Set aside |
|---|---|---|
| A-150.1 | Two languages, English being the default file: README, user guide, installation guide. `GUIDE.md` and the version page are in English and link to the French guide | Both languages for every document, which would double each change |
| A-150.2 | English only for everything else a visitor, an operator or a contributor reads, including `AGENTS.md`, security and quality. Rules, exceptions EXC-xx, dates and scopes do not change; the owner’s words stay in French, followed by a translation | Keeping the French rules beside the English ones: two versions of a rule end up different |
| A-150.3 | `docs/interne/` and `specs/`, about 600,000 words of working notes, stay in French, with an English README each. Every new document is written in English | Translating everything |
| A-150.4 | File names do not change, even when French: published links and programs lead to them. Titles and their anchors are in English | Renaming the files |
| A-150.5 | In the English guides, the example folder is `kubernetes/our-site`, as in the former English README; the French guide keeps `kubernetes/chez-nous`. The name is free: nothing in Canevif depends on it | One French name in both |

### [Batch 149 · English by default, programs](../../specs/018-experience-mural/lots/149-english-programs.md)

Same request, same day, for what the programs say. Choices made autonomously by agents. **To be reviewed by the owner.**

| ID | Choice made | Set aside |
|---|---|---|
| A-149.1 | Scripts, logs, startup errors and administration commands speak English only. French option names stay, each with an English alias; typed answers accept both languages | Two languages side by side, which doubles each message; following the Windows language, which Linux scripts and Kubernetes cannot do |
| A-149.2 | A browser that asks for neither French nor English gets English. The saved choice, the browser’s own languages, then `CANEVIF_DEFAULT_LANGUAGE` still come first. To go back: `CANEVIF_DEFAULT_LANGUAGE=fr` | Keeping French as the last fallback |
| A-149.3 | The page now always names its language in `X-Canevif-Language`. Without it, the server follows the same order as the page. It translates its refusals into English itself only for a program, not for a page, which it recognizes by its other headers. The page’s catalogues are now in the image | Translating every answer on the server: pages already open use the French sentence as a key |
| A-149.4 | `kubernetes/base/postgres/comptes.sh` keeps its two French messages for now, and `postgres.yaml` its one: changing one character restarts the database of every installation with several pods in the middle of an update. The check demands English as soon as the PostgreSQL image changes, which restarts it anyway | Accepting a cut for two messages seen only when a password is wrong |
| A-149.5 | If the English texts cannot be loaded, the page asks once more, then opens in French and says so in English, with a button to reload | Refusing to open, or a page translated in part |
| A-149.6 | Workflow names are in English. `CI Success` and `Canevif product checks`, which rules refer to, did not change | Renaming everything |
| A-149.7 | Left in French: instructions given to AI models, labels of the trials, and the logs of our own CI tools (`scripts/ci/surveillance.mjs`, `scripts/ci/fusion.mjs`) | Translating them too, with no effect for people who use Canevif |

### [Batch 153 · Usable from any country](../../specs/018-experience-mural/lots/153-every-country.md)

Owner’s request, 2 January 2027. Choices made autonomously by an agent. **To be reviewed by the owner.**

| ID | Choice made | Set aside |
|---|---|---|
| A-153.1 | The home search index keeps each text as before, followed by its new form when that differs. Earlier versions, and the detection of sensitive content, search exactly as they did. Texts indexed earlier get their new form in the background, in small steps, one pod at a time | Replacing the text by its new form, which would blind both; reindexing everything at the first start, which would hold up a large installation |
| A-153.2 | A lone “1,200” is read as the person writes numbers: 1.2 in French, 1,200 in English. Two different signs, or the same one twice, leave no doubt and are read the same by everyone | One reading for all, wrong for half the world |
| A-153.3 | The invisible text of a PDF uses a font without drawings, made by Canevif | Embedding a font for each script, several megabytes each |
| A-153.4 | A CSV that is not in UTF-8 is read in the Windows encoding of the browser’s languages, if its letters really form words of that script | Asking the person for the encoding |
| A-153.5 | The page turns over for a right-to-left language, but none is offered: the rest is estimated in the sheet | Adding Arabic now |
| A-153.6 | Weeks start on the first day of the person’s country, whatever language they read | A setting, or Monday for all |
| A-153.7 | Video transcription stays in French: another language needs a place in the database and a change in pages already open | Forcing the person’s language without saying it, with a model that may know French only |

## Batch 156 · on the board

| No. | Choice made | Other option |
|---|---|---|
| A-156.1 | An object that stuck out of its area when it was deleted returns into it, if it comes back at the same place and still touches that area, which is neither locked nor a grid. An object put elsewhere stays out, as before | Accepting any object that names the area; sending the area and its content back in one batch, which large copies cannot do |
| A-156.2 | A gesture on a mind map waits for the map to settle after a text change, like a gesture on an object being saved | Moving the neighbours back afterwards, which undo would then not know about |
| A-156.3 | Content copied without plain text is read from its HTML, leaving out what the page hides. Images in it are used only when there are no words | Refusing it, with a message |
