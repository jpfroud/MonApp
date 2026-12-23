# Lot 50 · Compte, espaces à rejoindre, personnes d’un tableau

**But.** Suite de la même vidéo du propriétaire ([lot 49](49-menu-et-reglages-du-tableau.md)). Pages hors du canevas.

1. **Personnes du tableau**, page entière ouverte par « Gérer les personnes » : recherche, compteurs, filtres tous, membres, invités ; onglet des invitations en attente ; colonnes nom, adresse, type, état, dernière visite, dernière modification, droit, peut télécharger, dupliquer, inviter ; actions sur une ou plusieurs personnes, export CSV, « Inviter ». N’afficher une adresse ou une date de visite qu’à qui y a déjà droit ; relecture de sécurité.
2. **Inviter une liste** : « Partager › Réglages avancés », troisième onglet, fichier CSV d’une colonne d’adresses, un droit pour tous, aperçu avant l’envoi, adresses refusées dites une à une, plafond et cadence côté serveur. La fenêtre elle-même est au [lot 48](48-visiteurs-et-sso.md).
3. **Espaces à rejoindre** : dans le compte, page « Espaces » : les siens, avec « Quitter » ; puis ceux de l’organisation que leur administrateur a rendus visibles, avec le nombre de membres et l’administrateur, et « Rejoindre » ou « Demander à rejoindre ». Visibilité et entrée libre fermées au départ, réglées par l’administrateur de chaque espace, tracées au journal. Règle d’accès nouvelle : plan court, tests négatifs, relecture `enterprise-security-reviewer`.
4. **Réglages du compte** en pages avec colonne à gauche : profil (photo, prénom, nom, adresse, nom affiché, mot de passe, suppression du compte), navigation, notifications, espaces, applications. Le profil et les notifications existent ([lot 26](26-partage-compte-notifications.md)) : comparer, regrouper, compléter. Avec une identité d’organisation, ce que gère l’annuaire se lit sans se modifier.
5. **Notifications** en une grille : une ligne par événement (mention, réponse, commentaire sur mon contenu, tout commentaire des tableaux rejoints, première entrée dans un de mes tableaux, arrivée par mon invitation, nommé animateur, nouveau tableau dans un salon favori), une case par canal disponible. Sans envoi de courriels configuré, la colonne le dit.
6. **Page d’une personne** : ses tableaux récents que celui qui regarde peut ouvrir, et « Modifier le profil » chez soi.

Hors périmètre : modèles, connecteurs GitHub et Slack, double authentification (à proposer au propriétaire ; le SSO la porte).

**Contraintes.** Aucun changement du schéma SQLite : ce qui en demanderait un (sans doute la visibilité des espaces) se décrit ici pour le lot 44. Aucune option activée par défaut. Retour vers `e45dd7c` essayé.

**Ajout du 23 décembre 2026** : après la création d’un espace, un nouveau tableau va dans cet espace, pas dans « Tableaux personnels ».

**Résultat.** En cours, 23 décembre 2026. Livré : point 4 en partie, page du point 1, ajout du 23 décembre.

- **Réglages du compte** : profil, navigation, notifications, espaces, sessions. Colonne à gauche, une adresse par page (`#compte=…`), depuis « Mon compte ». Sur un tableau, « Mon profil » reste une fenêtre et mène aux autres pages.
- **Personnes du tableau** : « Gérer les personnes » ouvre chez le propriétaire une page entière, dans un autre onglet (`#personnes=…`). Recherche, compteurs, filtres, droits et retraits en lot, export CSV, invitations en attente, « Inviter ». Les autres gardent la fenêtre.
- **Nouveau tableau** : il va dans l’espace choisi, dès la création de cet espace. Sans salon, il se range dans l’espace et seule la personne qui le crée y a accès.
- **Inviter une liste** : section de « Réglages avancés », fichier CSV de 50 adresses et 64 Ko au plus, aperçu, refus dits un à un. Aucun courriel ne part : les liens se copient ensemble. 60 invitations par minute et par compte.
- **Espaces à rejoindre et avis choisis** : contrat facultatif, voir le plan court. Réglage et demandes dans « Administration › Membres », liste sous « Mes espaces », demandes dans la cloche, une case par type d’avis, trois avis nouveaux.
- **Contrôles** : types et construction sans erreur. Suite produit entière après fusion, 3 159 essais : 3 092 réussis, 66 ignorés, 1 arrêté par son délai (`activity-history-runtime`, 0,5 s seul, trois réussites sur trois ensuite). Sous les trois moteurs : `board-people`, `board-settings`, `account-settings`, `my-spaces` et `organization-suspensions` verts. Écrans regardés à 1440 et 390 px.
- **Relectures de sécurité** : trois lectures indépendantes par un agent. Un défaut bloquant corrigé : la date d’une personne trahissait l’auteur d’une publication anonyme. Aussi corrigés : plafond contourné par la copie, la restauration et la transmission ; accès général non relu avant un retrait. Contre-relecture : plus rien de bloquant. Risques restants : TM-074. Une relecture humaine reste à faire.

- **Page d’une personne** (`#personne=…`) : son nom et les 30 derniers tableaux en commun ; la vôtre montre vos tableaux et « Modifier le profil ». On y va par l’avatar d’une tuile, le volet Personnes ou la page Personnes. Sans tableau en commun, elle n’existe pas.
- **Contrôles de la page d’une personne** : suite produit entière, 3 264 essais : 3 197 réussis, 67 ignorés, 0 échec ; puis débit séparé et essais touchés rejoués. `person-page`, `board-people`, `people-follow` et `home-departures` verts sous les trois moteurs. Relecture de sécurité par un agent : rien d’important.
- **Contrôles du contrat** : suite produit entière avant la dernière fusion, 3 210 essais : 3 144 réussis, 66 ignorés, 0 échec ; après la fusion, les essais touchés, 60 réussis. `space-openings` vert sous les trois moteurs. Axe n’y est pas joué sous Firefox sur la page des demandes : il fait tomber le navigateur, comme dans `mural-import`.
- **Retour** : essayé vers `63cd2828` et `e45dd7c`, par leur code pris dans Git et non par leurs images Docker. Démarrage classique accepté, mode roulant refusé une fois le contrat installé, rien de perdu au retour.
- **Relecture de sécurité du contrat** : deux lectures par un agent, aucun défaut bloquant. Corrigés : retour d’une personne retirée ou d’un invité par l’entrée libre, places réservées, journal vidé par des bascules, fermeture empêchée par une attaque. Risques non acceptés : TM-076.

**Décisions prises en autonomie.**

- « Gérer les personnes » s’ouvre dans un autre onglet. Écarté : quitter le tableau, comme Mural ; une saisie en cours serait interrompue. Retour : changer `window.open` dans `src/App.tsx`.
- Dernière modification au jour, pour le propriétaire seul. Une publication sans auteurs n’y compte pas : même le jour dirait qui a écrit.
- 40 tableaux actifs hors salon par membre et par espace (`looseBoardLimit`), administrateurs exceptés. L’espace en admet 200 en tout : sans plafond, une seule personne le remplissait. Un départ, une remise par un administrateur ou la suppression d’un salon peuvent le dépasser. Les deux nombres sont à valider par le propriétaire.
- Contrat facultatif pour les espaces à rejoindre, leurs demandes et les événements refusés : accordé par la session de pilotage, quatrième table comprise, à valider par le propriétaire à sa recette.
- Page d’une personne : « ses tableaux récents » veut dire les tableaux en commun, du dernier modifié au plus ancien. Écarté : les dater par ses gestes à elle, ce qui dirait quand elle travaille et trahirait une publication anonyme.
- La liste CSV est une section et non un onglet : la fenêtre du lot 48 n’a pas d’onglets.
- Propriétaire et administrateurs règlent la visibilité. Écarté : propriétaire seul, comme pour les visiteurs. À valider par le propriétaire.
- 150 membres et 50 entrées par jour pour l’entrée libre, cinq espaces visibles par propriétaire, 100 demandes par espace : nombres à valider par le propriétaire.
- GStack : les skills de plan et de revue n’ont pas été lancés ; le cycle de la consigne commune (fiche, essais, relecteurs `enterprise-*`) les remplace.

**Plan court : espaces à rejoindre et avis choisis.** Contrat facultatif `sqlite-space-openings-v1`, quatre tables, accordé par la session de pilotage.

- *Installation* : absent au départ. La commande `migrate-workspace-administration.mjs` l’ajoute après l’administration et les réglages des visiteurs. Un démarrage n’installe rien et refuse un contrat partiel.
- *Règle d’accès* : le propriétaire et les administrateurs d’un espace le rendent visible, puis choisissent l’entrée sur demande ou libre. Fermé au départ. Visible veut dire visible de tous les comptes de l’installation : il n’existe pas de niveau au-dessus de l’espace. Entrer donne le rôle membre et aucun tableau.
- *Ce qui ne se dit pas* : un espace inconnu, invisible, déjà le sien, ou en connexion obligatoire sans preuve d’identité reçoit la même réponse. Un refus n’est pas annoncé au demandeur.
- *Bornes* : 100 demandes en attente par espace, 10 récentes par compte, 30 jours, 12 gestes par minute et par compte. Une personne retirée ou refusée ne profite plus de l’entrée libre.
- *Avis* : chacun coupe ses types d’avis. Trois avis nouveaux : première entrée par l’adresse du tableau, arrivée par invitation, nommé animateur. Une ligne par personne, tableau et événement. Le titre et le nom se lisent avec les droits du moment.
- *Retour* : une image plus ancienne ignore ces tables ; elle ne montre aucun espace, n’y fait entrer personne et envoie tous les avis. En mode roulant, elle refuse de démarrer.

**Limites.** Pas de dernière visite : Canevif ne l’enregistre pas. Prénom, nom affiché, photo et suppression du compte n’ont pas de place dans la base actuelle. Pas de page « Applications » : les connecteurs sont hors périmètre. Dans la grille des notifications, seules les cartes attribuées se coupent tant que le contrat n’est pas installé ; les courriels ne sont pas proposés, faute d’envoi. Retirer un accès envoie encore l’adresse dans l’URL et ne vérifie pas un droit changé entre-temps. Page Personnes non mesurée sur un gros historique. Connexion obligatoire essayée côté serveur, pas dans le navigateur. « Nouveau tableau dans un salon favori » n’existe pas : les salons favoris ne sont pas gardés par le serveur, à voir au lot 44. Arriver dans un espace par invitation ne crée pas d’avis.
