# Lot 14 · Droits et animation

**But.** Combler quatre écarts avec Mural ([référence, section 9](../reference-mural.md#9-animation)) qui demandent de toucher aux droits ou aux données. Tâche T29. Après les lots 04, 06 et 07.

**Accord.** Le propriétaire a accepté le 22 décembre 2026 d’ajouter ces quatre points, donc une commande de droits, un rôle et des champs nouveaux. Cet accord ne couvre ni une migration de données réelles, ni un déploiement.

1. **Quitter un tableau.** Un participant retire son propre accès, depuis le menu ⋮ de l’accueil et le menu du titre, après confirmation. Dire ce qui arrive à ses objets, à ses favoris et à ses brouillons. Un propriétaire seul ne peut pas quitter son tableau. Un accès reçu par un salon ou un groupe d’annuaire ne se retire pas ainsi : l’expliquer.
2. **Plusieurs animateurs.** Le propriétaire donne et retire ce rôle à des membres. Lister dans le plan chaque commande aujourd’hui réservée au propriétaire (minuteur, verrous, outils, mode privé, vote, présentation, rassemblement) et dire laquelle s’ouvre. Partage, suppression et gestion des rôles restent au propriétaire. Un visiteur n’anime pas.
3. **Une case par outil.** Post-it, texte, tableaux et import se masquent aussi, chacun séparément. Le serveur refuse ce qui est masqué ; l’interface ne fait pas que le cacher.
4. **Son commun du minuteur.** L’animateur le choisit pour tous ; chacun peut couper le son sur son appareil.

**Méthode.** Écrire d’abord un plan court dans cette fiche : matrice des droits, champs facultatifs absents des tableaux existants, compatibilité pendant une bascule et après un retour à la préversion précédente, copies et sauvegardes. Le faire relire par `enterprise-reviewer` avant le code, puis relire le code par `enterprise-security-reviewer`. Un ADR pour le rôle d’animateur.

**Vérifier.** Tests négatifs pour chaque droit, côté serveur : lecteur, commentateur, éditeur, animateur, visiteur, ancien membre, droit retiré pendant l’action. Concurrence entre deux animateurs. Parcours à trois navigateurs, à 1440 et 390 px.

## Plan

Écrit avant le code le 22 décembre 2026. Rôle d’animateur : [ADR-0004](../../../docs/adr/0004-role-animateur.md).

**Ce que fait Mural**, relu le 22 décembre 2026 dans sa documentation publique (`designate-facilitators`, `manage-mural-members`, `custom-toolbar`, `use-the-timer-to-time-box-activities`, `facilitation-superpowers`) : le propriétaire seul désigne les animateurs, dans « Personnes », en cliquant une personne puis « peut animer » dans la liste des droits ; une étoile les signale ; un animateur garde tous les outils ; masquer un outil n’empêche pas de copier un objet déjà posé ; le son est choisi par l’animateur, « Aucun » compris, et tout le monde l’entend. Quitter un tableau n’y est pas décrit.

### Matrice des droits

`=` : inchangé. **En gras** : ce que ce lot ouvre. Un visiteur et un ancien membre n’animent jamais.

| Commande | Visiteur | Lecteur, commentateur | Éditeur | Animateur | Propriétaire |
|---|---|---|---|---|---|
| Minuteur : lancer, ajouter, pause, reprendre, arrêter | non | non | non | **oui** | oui |
| Minuteur : choisir le son commun (nouveau) | non | non | non | **oui** | oui |
| Minuteur : couper le son sur son appareil | oui | oui | oui | oui | oui |
| Outils des participants : régler | non | non | non | **oui** | oui |
| Outils masqués : créer quand même | non | non | non | **oui** | oui |
| Outils masqués : copier un objet présent, annuler une suppression | selon son lien | non | **oui** | oui | oui |
| Verrou d’animation : poser, lever, par lot | non | non | non | **oui** | oui |
| Verrou ordinaire | non | non | oui = | oui | oui |
| Vote sur les objets : lancer, supprimer | non | non | non | **oui** | oui |
| Vote sur les objets : terminer | non | non | si le réglage le permet = | **oui** | oui |
| Question à choix : lancer, fermer | non | non | non | **oui** | oui |
| Mode privé : lancer | non | non | oui = | oui | oui |
| Mode privé : régler, révéler avant la fin, terminer la manche d’un autre | non | non | si le réglage le permet = | **oui** | oui |
| Mode privé : lire le texte des autres avant la fin | non | non | non | **non** | non |
| Groupes d’atelier : ouvrir, répartir, fermer | non | non | non | **oui**, un seul meneur à la fois | oui |
| Activités, présentation commune, rassemblement, laser | selon la commande = | = | oui = | oui | oui |
| Classement public d’un quiz, lien d’activité sans compte | non | non | non | non | oui = |
| Révélation préparée d’une zone, vue de départ, limites du canevas | non | non | non | non | oui = |
| Partager, inviter, changer ou retirer un droit, désigner un animateur, voir les adresses | non | non | non | non | oui = |
| Renommer, versions, couverture, intégrations, archiver, transmettre | non | non | non | non | oui = |
| Quitter le tableau (nouveau) | sans objet | **oui** | **oui** | **oui** | non |

Les droits se vérifient dans la transaction de chaque commande. L’interface les reflète sans les remplacer.

### Où sont gardées les données

Aucune table, colonne, index ni déclencheur nouveau : le schéma reste identique octet pour octet, donc la bascule et le retour restent possibles sans migration.

- **Fiche d’animation du tableau** : une ligne close de `board_activities`, la table des animations, comme le vote de l’[ADR-0003](../../../docs/adr/0003-votes-sur-les-objets.md). Son champ JSON `settings` vaut `{ "voting": false, "facilitation": { … } }`. Son rang est négatif : elle n’est jamais l’activité la plus récente. Elle n’existe pas tant qu’aucun réglage nouveau n’est fait ; absente, tout se passe comme aujourd’hui.
- `facilitation.members` : pour chaque animateur, l’empreinte de sa portée d’écriture (`board_draft_scopes`). La désignation ne vaut que si la personne est encore éditrice avec cette même portée. Un droit perdu puis rendu, même par l’image précédente, ne redonne donc jamais le rôle. 50 animateurs au plus.
- `facilitation.tools` : liste des outils masqués et version du réglage. Les trois colonnes existantes restent écrites : `images` tant que les images ou les icônes sont proposées, `shapes` tant que les formes ou les cartes mentales le sont, `drawing`. Si l’image précédente change ce réglage, sa version ne correspond plus : ses trois cases font foi et les autres outils réapparaissent.
- `facilitation.timerSound` : carillon, cloche, marimba ou aucun ; absent, le carillon.

Le déclencheur `board_workshop_tools_guard` ne connaît que le propriétaire. Pour un animateur, ou pour une copie permise, le serveur lève la limite le temps d’insérer la ligne, dans la même transaction, puis la rétablit, y compris en cas d’erreur. Le déclencheur reste la seconde barrière pour tous les autres.

### Bascule, retour, copies

| Moment | Effet |
|---|---|
| Première mise en service | rien ne change tant qu’un réglage nouveau n’est pas fait |
| Page ouverte avec l’ancienne interface | elle garde ses trois cases ; un refus du serveur s’affiche |
| Interface nouvelle, serveur ancien | les commandes nouvelles restent masquées : le serveur les annonce dans `snapshot` |
| Retour à la préversion précédente | seul le propriétaire anime ; formes, images et dessin restent limités, les autres outils réapparaissent ; chacun retrouve son son ; les verrous posés restent, le propriétaire les lève |
| Retour à l’image `856a63a`, sans le vote sur les objets | comme ci-dessus, et la fiche paraît en fin d’historique des activités sous le nom « Réglages de l’animation », sans réponse |
| Nouvelle mise en service ensuite | les animateurs restés éditeurs retrouvent leur rôle |
| Dupliquer, modèle, archive exportée, version | rien n’est repris, comme les membres et les outils aujourd’hui |
| Archiver, restaurer | les désignations sont effacées avec les accès |
| Transmettre la propriété | la nouvelle personne sort de la liste ; l’ancienne redevient simple éditrice |
| Sauvegarde de la base | la fiche y est comprise |

### 1. Quitter un tableau

`GET` et `DELETE /api/boards/:id/membership`. Même traitement qu’un retrait par le propriétaire, déclenché par la personne elle-même.

- **Retiré** : l’accès, le favori, les brouillons d’écriture, les notifications du tableau, les post-it privés en attente, le rôle d’animateur. **Gardé** : objets, commentaires, réactions et votes donnés, toujours à son nom.
- **Avant de partir**, l’interface attend l’enregistrement de ses modifications ; hors ligne, elle le refuse.
- **Refus expliqués** : propriétaire (« transmettez ou archivez »), accès venant d’un salon ou d’un groupe d’annuaire, en tout ou en partie : rien n’est alors retiré.
- Entrées : menu ⋮ de l’accueil et dernier groupe du menu du titre, avec confirmation. Après le départ, retour à l’accueil.

### 2. Plusieurs animateurs

`PUT /api/boards/:id/facilitators/:userId`, propriétaire seul, vers un membre éditeur. Un lecteur ou un commentateur doit d’abord devenir éditeur. Chaque membre voit qui anime (étoile), sans adresse. La perte du rôle prend effet à la commande suivante et ferme les groupes d’atelier menés par cette personne ; minuteur, vote et verrous en place restent. Deux animateurs : les commandes gardent leurs versions et jetons actuels ; le second reçoit un refus et relit l’état. Une organisation garde trace de la désignation et du départ dans son journal.

### 3. Une case par outil

Dix cases, dans l’ordre de la barre : post-it, texte, formes et connecteurs, icônes, images, cartes mentales, tableaux et zones, dessin, autres contenus (carte, document, code, graphique), importer.

- Le refus se fait à l’unique point d’écriture des objets (`writeOperation`), donc aussi pour les lots, les zones en grille, les conversions et les copies liées. Une conversion vers un type masqué est une création.
- **Permis malgré tout** : remettre un objet supprimé, copier à l’identique un objet encore présent (comme dans Mural), révéler une manche privée.
- **Importer** : le serveur refuse l’envoi de fichiers, la pose de leurs pages et les vidéos. Un fichier lu dans le navigateur (CSV, Excel, Word, Mermaid, Draw.io) donne des objets ordinaires : ils sont refusés si leur propre outil est masqué, sinon le serveur ne peut pas les distinguer d’objets posés à la main.
- Un visiteur contributeur suit les mêmes limites pour ce que son lien lui permet de créer.

### 4. Son commun

Action `timer-sound` de `POST /workshop`. Le choix part avec l’état du minuteur à tous, visiteurs compris. « Couper le son sur cet appareil » est gardé dans le navigateur. L’ancien choix local ne sert plus que face à un serveur ancien.

### Décisions prises en autonomie

| Choix | Autres options | Raison | Revenir en arrière |
|---|---|---|---|
| Rôle gardé dans une ligne JSON existante | table dédiée avec migration ; marque dans la portée d’écriture | aucune migration, retour possible sans geste d’exploitation ; changer la portée ferait perdre des modifications en cours | effacer la ligne : le propriétaire redevient seul animateur |
| Un animateur est d’abord éditeur | l’ouvrir aux lecteurs | il pose des verrous et écrit ; Mural le range au-dessus d’« éditer » | élargir le contrôle dans `server/facilitation.mjs` |
| Mode privé, activités, rassemblement et présentation restent ouverts à tout éditeur | les réserver aux animateurs, comme Mural | ne retirer aucun droit existant sans demande du propriétaire | un seul contrôle à changer par commande |
| Copie à l’identique permise pour un outil masqué | tout refuser | c’est ce que fait Mural ; la copie n’ajoute aucun contenu nouveau | retirer l’exception dans `server/workshop-tools.mjs` |
| Dix cases au lieu des sept demandées par la fiche | garder « formes et cartes mentales » et « images et icônes » ensemble | « une case par outil », comme dans Mural | regrouper les cases dans `ToolsCard` |
| Accès mixte (direct et salon) : départ refusé en entier | retirer la seule part directe | la personne croirait être partie et garderait l’accès | accepter le retrait partiel dans `membership` |

**Résultat.** À remplir par la sous-session.
