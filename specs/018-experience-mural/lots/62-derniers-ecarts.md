# Lot 62 · Derniers écarts connus avec Mural

**But.** Demande du propriétaire, 23 décembre 2026 : « Là je vais plus faire de recette, à toi de tester et continuer ». Combler ce que [l’usage comparé](../../../docs/project/usage-compare.md), seconde partie, laisse « en partie » et qui ne demande ni service extérieur, ni nouveau droit. Tâche T77.

Dans cet ordre, après avoir vérifié que l’écart existe encore :

1. **Vote** : son début, sa fin et ses résultats arrivent chez les autres en moins d’une demi-seconde, au lieu de deux à trois.
2. **Verrous** (168, 169) : l’animateur déplace ou supprime plusieurs objets verrouillés sans détour ; deux niveaux de verrou pour tous les types.
3. **Sélection** (171) : poignée commune même avec une zone.
4. **Tourner** (199) : tableaux, documents, cartes et nœuds, si Mural le fait ; sinon le noter et passer.
5. **Mode privé** (309) : images et tableaux, contour neutre chez les autres sans rien révéler du contenu. Relecture de sécurité.
6. **Réglages avancés du partage** (rang 10) : trois onglets courts.
7. **SVG** net de très près (202), assaini comme aujourd’hui ; **PNG** jusqu’à 14 000 points si la mémoire le permet (359).
8. **Salon favori** (366) et réglages du salon (362).
9. **Copie liée** : courbure, bouts et tirets d’un connecteur ; écarts d’un tracé façonné quand on agrandit un groupe ; export Visio des traits coudés.

**Réservé au propriétaire, à ne pas construire** : dupliquer le tableau d’une autre personne et voir ses versions en tant qu’éditeur (360, 368), suppression définitive (367), GIF, photos, courriels, services reliés, options éteintes.

**Schéma SQLite.** Inchangé. Si un point l’exige, champ facultatif d’un objet ou accord de la session parente.

## Résultat

**Tous les points sont livrés ; le point 4 est noté, sans construction.** Trois relais : points 1 et 2, points 3, 4 et 6 à 9, puis point 5.

### Point 1 : vote

- **Vote.** Le début, la fin et l’effacement d’un vote envoient un signal sans contenu aux membres et aux visiteurs contributeurs. Chaque page relit alors le vote par sa route habituelle, avec ses propres droits. La relecture toutes les deux ou trois secondes reste en secours, et c’est elle qui met à jour le nombre de votants.
- **Mesuré** entre la demande et l’affichage, sur la même machine : le plus souvent de 30 à 360 ms sous les trois moteurs. Machine chargée, des pointes à 517, 558, 1 283 et 1 548 ms (les deux dernières sous WebKit).
- **Effacement.** Les résultats déjà affichés chez un visiteur ou un membre disparaissent avec le vote. Avant, ils restaient, et « Voir les résultats » menait à une erreur.
- **Contrôles.** `pnpm check`, `pnpm build` ; essais produit du vote et de la présence des visiteurs ; `voting` sous Chromium, Firefox et WebKit. L’essai coupe la relecture périodique et échoue si l’on retire le signal.
- **Relecture de sécurité** : rien de bloquant ; deux points importants corrigés (résultats restés après l’effacement, signal émis pour une demande rejouée).
- **Corrections relues** par une seconde relecture : les totaux d’un vote effacé partent aussi après une lecture refusée, lente ou coupée, et avec la fenêtre des résultats ouverte. Un nouveau vote les retire tout de suite chez le visiteur.
- **Restes mineurs.** Non essayés : une salle de 120 visiteurs derrière une même adresse, et la connexion d’entreprise obligatoire. Un visiteur qui avait vu les totaux comprend qu’ils ont été retirés. Un vote ouvert puis fermé en moins d’une demi-seconde peut lui échapper.

### Point 2 : verrous

- **Deux niveaux pour tous les types** : image, tableau, zone, forme, trait, carte, document, code. Seuls restent au verrou ordinaire les objets déjà dans une zone ou un groupe, et les copies liées.
- **Sans détour.** Au clic droit, l’animateur choisit « Déplacer sans déverrouiller » (souris ou flèches) ou « Supprimer malgré le verrou », zones et groupes compris. Une seule annulation, et chaque verrou garde son niveau.
- **Refus par le serveur** pour tous les autres, visiteurs compris, sur tous les chemins d’écriture relevés par la relecture. Un déclencheur propre à la connexion sert de filet ; le schéma du fichier est inchangé et `sqlite-v3` reste éteint.
- **Versions antérieures.** `63cd2828` et `7fd81eda` **ignorent ce niveau** : elles montrent un verrou ordinaire, qu’un éditeur peut lever. Au retour, un objet resté verrouillé retrouve son niveau ; un objet levé reste libre. Écrit dans [le guide](../../../docs/operations/rolling.md).
- **Relecture de sécurité** : rien de bloquant, trois points importants. Deux corrigés : un objet retiré malgré son verrou ne revient qu’à l’identique, et les totaux partent aussi sur un accès refusé. Le troisième, la limite des versions antérieures, est documenté mais demeure. Les corrections ont été relues à leur tour : deux points importants, corrigés (la corbeille refusait un retour légitime, l’aperçu en direct relisait trop de contenu). Ces deux retouches ont été relues par le dernier relais : rien de bloquant ni d’important. Deux mineurs corrigés : remis, un objet garde aussi son responsable de carte ; un champ absent vaut un champ vide.
- **Limites.** Une grille verrouillée ne se supprime pas sans être déverrouillée, ni un document ou un tableau à texte mis en forme. Le contrôle préalable au retour annonce ces tableaux (`object_holds_ignored`) sans refuser le retour. Mineurs, non corrigés : après un passage par une version antérieure, l’aperçu en direct d’un objet levé là-bas reste muet jusqu’au verrou suivant ; le coût de lecture de cet aperçu n’est pas mesuré. Le geste reste possible à l’animateur pendant une présentation, comme une modification ordinaire. Non essayé : un tableau de planification verrouillé dont une colonne voisine change de hauteur.

### Point 5 : mode privé

- **Images et tableaux privés.** Pendant la manche, ils se posent comme d’habitude : collage, dépôt, fichier, photo, panneau, cellules d’un tableur. Leur auteur les déplace, les redimensionne, les duplique, les supprime, et écrit le tableau case par case. Les pictogrammes et les émojis suivent la même règle.
- **Les autres** voient un contour neutre, aligné sur dix unités. Ni nature, ni nom, ni auteur, ni taille de fichier. Un visiteur ne reçoit pas de contour.
- **Rien ne se perd.** Le serveur garde le contenu dès l’envoi : un rechargement ou un redémarrage le relit. Réseau coupé, la page le garde et l’envoie au retour. Si la manche finit avant, un bandeau propose de le poser.
- **Révéler** garde les objets et leur place. Sans auteurs, places et tailles s’alignent sur dix unités, comme pour les autres objets privés.
- **Schéma inchangé, aucune table.** Le contenu occupe une ligne masquée de `board_objects`, effacée avec sa note, le départ de la personne ou la manche.
- **Versions antérieures.** `63cd2828` et `7fd81eda` montrent et publient un post-it vide à la place, jamais le contenu. Terminer les manches avant un retour ; le contrôle préalable annonce les tableaux concernés (`private_contents_ignored`). Écrit dans [le guide](../../../docs/operations/rolling.md).

**Preuves.** `pnpm check` et `pnpm build` verts. Suite produit entière sur l’état fusionné, serveur final : 3 420 essais, 3 353 verts, 67 ignorés, presque tous faute de version précédente fournie, aucun échec. Deux essais restés en retard sur les points 7 et 8 (`export-choice`, `oidc`) ont été remis en accord : le code avait raison. Après elle, seule la page a changé. Sous Chromium, Firefox et WebKit : `private-objects`, `private-workshop`, `private-empty-board`, `typing-previews`. Sous Chromium : visiteurs, frappe, collage, outils d’atelier, tableaux dynamiques, zones, export. Écrans regardés à 1440 et 390 px.

**Relecture de sécurité** : aucune fuite directe trouvée. Un point bloquant corrigé : une image tournée, renvoyée sans largeur, empêchait la révélation de toute la manche. Quatre importants corrigés, dont une révélation lourde recopiée en mémoire pour chaque participant, une image perdue si on la supprimait avant sa relecture, et un plafond qui refusait la dix-septième personne. Les corrections ont été relues deux fois ; la dernière relecture ne trouve plus rien de bloquant ni d’important. Une relecture des deux derniers mineurs et de la frappe des visiteurs a trouvé un important, corrigé : un tableau privé déplacé hors ligne effaçait le texte écrit entre-temps sur un autre appareil du même compte. Deux cas voisins, relevés par les relectures suivantes, sont corrigés aussi : une case ouverte et l’annulation d’un déplacement. La dernière relecture n’a plus laissé que deux cas du même genre, corrigés comme elle le demandait, avec un essai pour le plus important, sans relecture de plus. Mineur non essayé : un vrai second serveur qui tient la base pendant l’effacement des restes au démarrage.

**Limites.**

- 8 Mo par personne et 32 Mo par manche. Près du plafond, un refus dit que la manche est presque pleine, à 250 Ko près par personne.
- Dans un tableau privé, on n’écrit que le texte des cases ; couleurs, liens et colonnes se règlent après la révélation.
- Cartes, zones, tableaux dynamiques, documents et fichiers attendent toujours la fin.
- La base et ses sauvegardes contiennent les images privées pendant la manche, avec le compte de leur auteur.
- Même compte, deux appareils : si chacun écrit le même tableau privé hors ligne, le dernier envoi l’emporte. De même pour une case validée pendant la courte lecture de l’autre contenu.
- Un visiteur dont la liaison reste encombrée ou coupée pendant toute une manche ne la voit pas passer : le texte alors tapé peut se montrer en direct à son retour, avant l’enregistrement.
- Non mesuré : la mémoire du serveur quand une manche de 32 Mo se révèle devant une salle pleine.

### Visiteurs et mode privé (ajout du pilotage)

- **Frappe après la révélation.** Un visiteur dont le champ était ouvert au lancement ne se voyait plus écrire avant l’enregistrement. Son aperçu reprend dès sa première frappe après la manche. La révélation seule ne montre rien. Pour tous, un champ fermé puis aussitôt rouvert après la manche se montre aussi. Un membre dont le champ reste ouvert garde l’ancienne règle : son texte, qui a pu être écrit en privé, attend la fermeture.
- **Ce que fait Mural.** L’[aide publique sur le mode privé](https://support.mural.co/s/article/private-mode) dit que chacun ne voit que ses ajouts et que les autres voient des contours, jusqu’à la fin. Elle ne parle ni des visiteurs ni des invités. Les deux autres pages lues, sur les invitations et sur l’animation, n’en disent rien non plus : leur droit de poser pendant la manche reste **inconnu**.
- **Pour qu’un visiteur contributeur pose en privé, rien n’est construit.** Il faudrait un lot entier, avec relecture de sécurité obligatoire :
  - une table neuve : `private_workshop_notes` exige un compte, qu’un visiteur n’a pas. C’est un accord de schéma à demander, et une version antérieure ignorerait ces notes ;
  - ses routes de lecture et d’écriture, avec les plafonds, le retrait du lien, la fin de la visite et la reprise après rechargement ;
  - la révélation sous son nom de visiteur ou sans auteur, et les contours, qu’il ne reçoit pas aujourd’hui ;
  - la page du visiteur, qui n’a ni objets privés ni barre de manche ;
  - les essais de fuite déjà écrits pour les membres, repris pour chaque sortie.
  - Une première tranche limitée aux post-its et aux textes éviterait les images et les tableaux.

### Points 3, 4 et 6 à 9 (second relais)

**Points 3, 6, 7, 8 et 9 livrés ; point 4 noté, sans construction.** Schéma SQLite inchangé.

- **Point 3, zone dans une sélection.** La poignée commune agrandit la zone et tout son contenu en une seule écriture et une seule annulation. Elle n’apparaît pas si la zone contient un objet verrouillé ou une grille.
- **Point 4, rotation.** L’aide publique de Mural ne dit pas si les tableaux, documents, cartes et nœuds tournent. Rien n’est construit.
- **Point 6, partage.** « Réglages avancés » a trois onglets : « Lien visiteur », « Invitations », « Tableau ».
- **Point 7, images.** Un SVG collé est dessiné jusqu’à 2 880 points au lieu de 1 400, et n’est toujours jamais gardé en SVG. Le PNG « Haute » atteint 14 000 points de côté dans un navigateur qui annonce au moins 8 Go, 8 192 ailleurs, dont Firefox et Safari.
- **Point 8, salons.** Étoile sur la carte et dans le menu du salon, filtre « Favoris », salons favoris dans la page Favoris et en tête de l’accès rapide. La personne qui gère le salon lui donne une description de 300 caractères, visible par ses membres.
- **Point 9, liaisons.** La copie liée d’une zone montre la courbure, les bouts et les tirets espacés. Les écarts d’un tracé façonné suivent l’échelle quand ses deux objets sont dans la sélection. L’export Visio accepte les traits coudés, à angles droits et attachés aux formes.

**Preuves.** `tsc` et `pnpm build` verts. Essais produit ciblés verts : lots, échelle, export, Visio, copies liées, salons, journal. Sous Chromium, Firefox et WebKit : `canvas-selection-scale`, `export-window`, `paste-and-drop`, `canvas-image-crop`, `home*`, `board-synced-*`, `board-visio-export` et les parcours du partage. Écrans regardés à 1440 et 390 px pour le partage, à 1280 et 390 px pour les salons. La suite produit entière a dépassé sa limite de temps ici : ses quatre échecs, des délais, passent relancés seuls. `administration:260`, qui plantait déjà sous Firefox avant ce relais, passe depuis la correction d’un lot voisin.

**Relecture de sécurité** : rien de bloquant. Corrigés : le journal, que l’on pouvait vider de ses suppressions en décrivant un salon en boucle ; une description écrasée par une fenêtre ancienne ; la mémoire de l’export sous Firefox et Safari ; un SVG placé dans un SVG. Restent, mineurs : une ouverture de lien de cellule refusée coûte jusqu’à six lectures, sans limite propre ; le recadrage d’une grande image ne vérifie côté serveur que sa place ; une version précédente du serveur qui supprime un salon laisse sa description en base ; les filtres d’un SVG ne sont pas bornés.

**Limites.**

- Recadrer une image de plus de 1 400 points la remplace : l’annulation rend l’image entière, mais on ne peut plus élargir le cadre plus tard.
- Mural compte 14 000 × 14 000 points en surface ; Canevif limite chaque côté, donc un tableau très allongé garde moins de points.
- Le type de salon de Mural (ouvert, privé) n’est pas construit : ce serait un nouveau droit d’accès.
- Le fichier Visio n’a pas été ouvert dans Visio. Réimporté dans Canevif, un trait coudé redevient droit : l’import ne lit pas encore les coudes.
- La copie liée montre encore la forme de base d’une silhouette ajoutée après coup, comme le cylindre.

## Décisions prises en autonomie

- **Signal sans contenu** plutôt que l’état du vote dans le message. Les droits, l’anonymat et les totaux restent contrôlés à un seul endroit, au prix d’une lecture de plus. Retour en arrière : retirer les appels à `votingChanged` dans `server/index.mjs` ; les pages reprennent la relecture périodique.
- **Lectures réparties sur 120 ms**, pour qu’une salle entière ne lise pas au même instant.
- **Une zone grandit avec son contenu**, comme un seul dessin. Retour en arrière : retirer `scaleBatches` du message `snapshot`.
- **Partage** : le lien et ses droits dans le premier onglet, les entrées à usage unique et les groupes dans le deuxième, l’intégration et la propriété dans le troisième.
- **SVG gardé en image**, plus fine, plutôt qu’en SVG assaini : aucun code à filtrer ni à relire.
- **Favoris et descriptions des salons** rangés comme les favoris de modèles, dans des lignes de `boards` à l’état 4 : ni table, ni accord de schéma à demander. Une version précédente du serveur les ignore et les garde.
- **Relais après le point 1.** Le contexte atteignait la limite prévue, et le point 2 touche les droits : mieux vaut une session neuve qu’un verrou à moitié posé.
- **Verrou dans une ligne masquée** plutôt qu’un champ de l’objet, qu’une version antérieure refuserait à l’import. Prix : ces versions ignorent le niveau. Retour en arrière : retirer `objectHolds` du message `snapshot` masque les commandes, les verrous posés restent tenus.
- **« Déplacer sans déverrouiller » au clic droit**, et non un déplacement direct : un objet verrouillé ne bouge pas par mégarde.
- **Retour à l’identique seulement** pour un objet retiré malgré son verrou : ni un membre ni l’animateur ne le ramène libre ou modifié.
- **Un rectangle accepte désormais le verrou d’animation** sans le registre v3 ; quatre essais existants ont été adaptés à cette règle.
- **Relais après le point 2.** Le point 5 demande un nouveau rangement de données privées : mieux vaut une session neuve.
- **Contenu privé dans une ligne masquée** plutôt qu’une table : aucun accord de schéma à demander, et une version antérieure ne peut pas le montrer. Retour en arrière : retirer `contents` de l’état de la manche ; la page remet alors images et tableaux en attente jusqu’à la fin.
- **Annonce sans refus** dans le contrôle préalable au retour : ces lignes n’abîment rien, et la personne qui exploite décide.
- **Plafonds de 8 et 32 Mo**, la part de chacun comptée par paliers de 250 Ko : 120 personnes peuvent poser une petite image, sans qu’un refus mesure les fichiers des autres.
- **Une image remplacée au moment où la manche commence** se pose à côté de l’objet commun, qui garde la sienne.
- **Le visiteur retrouve son aperçu à sa première frappe**, sans fermer son champ : il n’écrit rien en privé, son champ refuse la saisie pendant la manche. Retour en arrière : retirer `resumes` dans `use-visitor-presence.ts`.
- **L’essai de la taille du PNG fixe la mémoire annoncée** : il dépendait de la machine et échouait ici.
