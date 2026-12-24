Préversion pour essayer la nouvelle interface, proche de celle de Mural. **Elle n’est pas prête pour la production.** À essayer avec Chrome, Edge ou Firefox, sur un projet OpenShift de recette ou sur un PC Windows avec Docker.

**[Guide : installer, essayer dans l’ordre, revenir en arrière](https://github.com/jpfroud/MonApp/releases/download/recette-canevif-c2e490e/GUIDE-ESSAI-BASCULE.md)**

**[Parcours de recette, à suivre pas à pas](https://github.com/jpfroud/MonApp/blob/c2e490e91f2469b3e6fe25ee468fa398509b1a9d/docs/quality/recette-proprietaire.md)**

## Pourquoi mettre à jour

Depuis `7d206f3`, la dernière mise en ligne : Canevif se lit en anglais, une zone emporte une carte mentale même en grille, le dernier éditeur se lit sur tout objet, et une IA de votre choix peut aider. Aucun défaut de sécurité connu n’oblige à quitter `7d206f3`.

Depuis `7fd81ed` : des ateliers plus sûrs. Les images et tableaux privés ne se perdent plus au rechargement, les votes s’annoncent aussitôt, la frappe rapide arrive en entier. Aucun défaut de sécurité connu n’oblige à quitter `7fd81ed`.

`63cd282` laisse voir trois textes pendant un mode privé. Les préversions `e45dd7c`, `21e63d8` et `856a63a` ont des **défauts de sécurité corrigés ici** : une personne connectée peut y ralentir le serveur pour tous, une image piégée peut ralentir les pages, et une image peut se montrer à tous pendant un mode privé. Mettre à jour dès que possible. En attendant, **pas de mode privé sensible, et pas de lien visiteur qui permet d’écrire**. Détail dans le guide.

## Ce qui change pour les participants

- **Anglais** : Canevif s’ouvre en anglais si le navigateur est en anglais. Chacun garde sa langue dans une même salle. Pour changer : sous la connexion, à l’entrée d’un visiteur, ou dans **Mon compte › Profil › Langue**. Le contenu des tableaux n’est pas traduit.
- **Zone** : elle emporte tout ce qu’elle entoure en entier, cartes mentales comprises. **Une zone en grille aussi**.
- **Dernier éditeur** : affichable sous tous les types d’objets, pas seulement les post-it.
- **Clic droit** sur un trait, un bord ou un bouton d’un tableau : le menu de Canevif s’ouvre.
- **Thèmes de couleurs** : aussi pour des textes.
- **IA**, seulement si l’exploitation en branche une : résumer, regrouper, réécrire, traduire, créer des post-it, une carte ou un schéma, faire un compte rendu, poser une question au tableau. Rien ne se pose sans accord.

## À savoir avant un atelier

- **Le texte de chacun se voit pendant qu’il l’écrit**, avec son nom, sauf en mode privé.
- **Le mode privé** couvre aussi textes, formes, dessins, images et tableaux. Chaque personne valide une fenêtre d’explication avant de commencer.
- **Avec une IA branchée, des textes du tableau partent vers elle** quand un membre le demande : la sélection, ou tout le tableau pour un compte rendu ou une question. Jamais un contenu de mode privé, ni une étape masquée à cette personne. Le dire à tous.
- **Les liens visiteurs sont permis par défaut** dans le modèle OpenShift. Rien ne s’ouvre avant qu’un propriétaire crée un lien ; le guide dit comment les refuser.
- **Tout éditeur peut déverrouiller un objet**, sauf si le verrou est réservé aux animateurs.
- **Un document déposé est lisible par tous les membres du tableau.** Canevif ne cherche pas les virus.
- **Un visiteur dont le lien dit « Peut modifier » a presque les mêmes outils qu’un membre.** Si vous venez de `21e63d8` ou de `856a63a`, retirer avant la mise à jour les liens déjà donnés qui permettent d’écrire.

## Changements depuis c0af0de

`c0af0de` a été préparée sans être publiée. Ce qui s’y ajoute :

- **Anglais**, pour les membres, les visiteurs et les participants.
- **Zones en grille** : elles prennent cartes mentales et zones libres. Un visiteur déplace aussi une zone qui contient une grille.
- **Visiteur au téléphone** : **Plus d’outils** ne paraît plus quand il est vide.
- **Safari** : le clavier garde sa place après un `Échap` très rapide.
- **PostgreSQL**, en option, à essayer à part sur une base vide. SQLite reste la base normale.

## Changements depuis 7fd81ed

- **Mode privé** : on peut y poser des images et des tableaux, gardés même si l’on recharge la page.
- **Verrou réservé aux animateurs** : il s’étend aux images, tableaux, zones, traits, cartes et documents hors d’une zone ou d’un groupe.
- **Vote** : début et fin presque immédiats chez tous.
- **Trait coudé** : tirer un segment pour le façonner. Sinon, il contourne seul une forme.
- **Invitation** : elle revient après la connexion, avec le compte utilisé, et attend **Rejoindre**.
- **Formes** : texte toujours entier, taille **Auto**.
- **Zone dans une sélection** : elle s’agrandit avec son contenu.
- **Consignes du plan** : gras, italique, souligné et listes. **Thèmes de couleurs** pour formes et zones. **Planificateur** en PowerPoint modifiable.
- **Frappe** : accents, dictée et émojis commencés pendant un enregistrement ne se perdent plus.
- **Images** : SVG net jusqu’à 400 %, PNG jusqu’à 14 000 pixels sous Chrome et Edge selon la mémoire du poste.
- **Salons** : favoris et description. **Réglages avancés** du partage en trois onglets.
- **Longues séances** : la page ne ralentit plus avec le temps, et révéler beaucoup d’images ne fige plus le tableau.
- **Coupure de réseau** : dite aussitôt, reprise dès le retour.

## Changements depuis 63cd282

- **Les objets des autres bougent en direct**, avant même d’être lâchés.
- **Un post-it de texte simple glissé sur un tableau dynamique devient une ligne.** `Ctrl+Z` le rend.
- **Présenter suit le plan** ; **Faire suivre** invite chacun à rejoindre, et chacun peut quitter.
- **Le lien visiteur garde la même adresse** quand son droit change. Sur un tableau personnel, il dure un mois si l’on ne choisit rien ; dans une organisation, sept jours au plus sauf réglage de son propriétaire.
- **Des points de liaison** entourent l’objet choisi, même pendant qu’on y écrit.
- **Tableau dynamique** : départ guidé, colonnes typées, tri, vue Colonnes. **Tableau simple** jusqu’à 100 lignes et 26 colonnes.
- **Modèles** : trois modèles prêts, et les vôtres.
- **Présenter** : un seul bouton, seul ou à plusieurs.
- **Panneaux** : tous les émojis, formes d’organigramme, bulles, flèches, symboles d’infrastructure. Icônes nettes à toute taille.
- **Texte** : surlignage, changement de type vers toutes les formes.
- **Liaison vers une cellule** d’un tableau.
- **Personnes** : une page entière, et l’invitation d’une liste en CSV. **Mon compte** en page entière.
- **Mode privé** : grilles liées, sous-titres et zones préparées attendent la fin de la manche.
- **Texte gardé** : un membre retrouve pendant deux heures ce qu’il écrivait avant un rechargement.
- **Administration générale**, éteinte au départ : règle des liens visiteurs, espaces, comptes et journal de toute l’installation. L’exploitation l’installe par une commande.
- **Lien visiteur sous connexion obligatoire** : nouveau. Il demande d’abord une commande de l’exploitation, qui complique le retour à une version d’avant, puis un réglage de l’espace.

## Changements depuis e45dd7c

- **Partager** : une fenêtre plus courte, et un seul lien à copier.
- **Liaisons et formes** : bouts variés, courbe à tirer, cylindre, nuage et bulles.
- **Lire de loin** : les textes restent visibles quand on dézoome, puis deviennent des traits. Au-delà de quelques milliers d’objets, le tableau est un peu moins fluide.
- **Encre lisible** : le texte passe en blanc sur un papier foncé, aussi sur les objets déjà créés.
- **À plusieurs** : réactions en direct, vote annoncé à chacun, vues retenues par l’animateur.
- **Documents** en tuiles, avec la première page des PDF.
- **Dessin** en un seul objet, gomme précise. **Tourner** toute forme, image ou groupe.
- **Cartes mentales** au clavier et à la souris. **Planificateur** en colonnes. Lignes figées ou masquées dans un tableau.
- **Administration** : choisir qui reçoit les tableaux d’un membre retiré. Annuaire jusqu’à 2 000 groupes.
- **Venir de Mural** : outil d’import, **jamais essayé contre le vrai Mural**. Dessins à main levée et grilles non repris. Lire d’abord les conditions de Mural.

## Défauts connus

- **IA** : elle se trompe parfois, et ne lit pas toujours un grand tableau en entier ; le volet le dit.
- **Page rechargée pendant une saisie** : le texte est perdu pour un visiteur, et sur un tableau protégé par l’organisation.
- **Verrou réservé aux animateurs, au retour** : les versions d’avant `7d206f3` l’ignorent pour les nouveaux types d’objets ; tout éditeur peut alors le lever.
- **Mise à jour** : très rarement, une demande est refusée au moment où l’ancien Canevif s’arrête. Recharger la page suffit.
- **Zone libre dans une grille, au retour** : sous une version d’avant, déplacer la grille laisse sur place le contenu de cette zone. Rien n’est effacé.
- **Images et tableaux privés, au retour** : terminer les manches avant. Une manche terminée sous une version d’avant `7d206f3` perd leur contenu.
- **Consignes mises en forme, au retour** : modifier le plan sous une version d’avant `7d206f3` efface gras, italique et souligné. Le texte reste.

Le guide donne la liste entière, ce qu’on peut faire en attendant, et ce qui n’est pas encore comme Mural.

## OpenShift

L’archive ZIP contient l’image Linux amd64 et les fichiers de déploiement. Depuis `c0af0de`, `7d206f3`, `7fd81ed`, `63cd282`, `e45dd7c`, `21e63d8` ou `856a63a`, aucune migration n’est demandée : conserver le volume, le nœud, l’adresse, les cookies et le SSO. **Terminer les votes et le mode privé avant la mise à jour, et avant un retour.** Pour revenir à `21e63d8` ou à `856a63a`, couper aussi les liens visiteurs : ces versions leur montrent le contenu des étapes masquées. Le guide dit comment. Aucune option désactivée n’est activée.

La mise à jour sans interruption reste à vérifier sur votre cluster ; le guide donne un essai de cinq minutes.

## Sur un PC Windows, avec Docker

Le guide donne les commandes à copier dans PowerShell : charger l’image, garder vos données du volume `canevif-donnees`, revenir en arrière, brancher une IA, essayer PostgreSQL. Elles ont été essayées dans PowerShell sous Linux, **pas sous Windows**.

## Vérifications

- **Parcours automatiques** : 2 702 réussis avec Chromium, 2 664 avec Firefox, 2 669 avec WebKit, aucun échec. Trois essais de Firefox, coupés faute de temps, ont réussi dans la passe suivante, sur le même code de Canevif.
- **Essais du serveur** : 3 592 réussis, aucun échec.
- **La [passe du commit](https://github.com/jpfroud/MonApp/actions/runs/51601129923) est rouge** pour deux travaux coupés par leur limite de temps, et pour deux alertes de détection de secrets : des mots de passe inventés, dans des essais, qui n’ouvrent rien. Le propriétaire du projet a accepté ces deux fausses alertes.
- **Image** : mise à jour depuis `c0af0de`, `7d206f3`, `7fd81ed`, `63cd282`, `e45dd7c`, `21e63d8` et `856a63a`, et retour à chacune, essayés avec les vraies images.
- **Sécurité de l’image** : aucune alerte critique, une haute (CVE-2026-146838) sans correctif, acceptée par le propriétaire du projet pour la recette jusqu’au 21 janvier 2027.
- **Deux langues** : une personne en français et l’autre en anglais sur le même tableau, sur grand écran et en largeur de téléphone.
- **PostgreSQL** : essayé avec PostgreSQL 16 sur une base vide, et reprise d’une petite base inventée, à sens unique.
- **IA** : essayée avec une IA imitée, pas avec un vrai modèle.
- **Pas essayé** : Windows, vrai cluster OpenShift, vrai Safari, vrai téléphone, vrai fournisseur d’identité. L’anglais n’a pas été relu par une personne anglophone.

Commit c2e490e91f2469b3e6fe25ee468fa398509b1a9d
