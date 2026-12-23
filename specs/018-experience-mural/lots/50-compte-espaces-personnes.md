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
- **Contrôles** : types et construction sans erreur. Suite produit entière après fusion, 3 159 essais : 3 092 réussis, 66 ignorés, 1 arrêté par son délai (`activity-history-runtime`, 0,5 s seul, trois réussites sur trois ensuite). Sous les trois moteurs : `board-people`, `board-settings`, `account-settings`, `my-spaces` et `organization-suspensions` verts. Écrans regardés à 1440 et 390 px.
- **Relectures de sécurité** : trois lectures indépendantes par un agent. Un défaut bloquant corrigé : la date d’une personne trahissait l’auteur d’une publication anonyme. Aussi corrigés : plafond contourné par la copie, la restauration et la transmission ; accès général non relu avant un retrait. Contre-relecture : plus rien de bloquant. Risques restants : TM-074. Une relecture humaine reste à faire.

**Décisions prises en autonomie.**

- « Gérer les personnes » s’ouvre dans un autre onglet. Écarté : quitter le tableau, comme Mural ; une saisie en cours serait interrompue. Retour : changer `window.open` dans `src/App.tsx`.
- Dernière modification au jour, pour le propriétaire seul. Une publication sans auteurs n’y compte pas : même le jour dirait qui a écrit.
- 40 tableaux actifs hors salon par membre et par espace (`looseBoardLimit`), administrateurs exceptés. L’espace en admet 200 en tout : sans plafond, une seule personne le remplissait. Un départ, une remise par un administrateur ou la suppression d’un salon peuvent le dépasser. Les deux nombres sont à valider par le propriétaire.
- Contrat facultatif pour les espaces à rejoindre, leurs demandes et les événements refusés : accordé par la session de pilotage, à valider par le propriétaire à sa recette. Pas encore écrit.

**Limites.** Pas de dernière visite : Canevif ne l’enregistre pas. Prénom, nom affiché, photo et suppression du compte n’ont pas de place dans la base actuelle. Pas de page « Applications » : les connecteurs sont hors périmètre. Dans la grille des notifications, seules les cartes attribuées se coupent ; les courriels ne sont pas proposés, faute d’envoi. Retour vers `e45dd7c` non essayé ; ces tranches n’ajoutent aucune donnée d’un format nouveau. Retirer un accès envoie encore l’adresse dans l’URL et ne vérifie pas un droit changé entre-temps. Page Personnes non mesurée sur un gros historique. Connexion obligatoire essayée côté serveur, pas dans le navigateur.

## Reprise

Dans cet ordre, une tranche poussée à la fois :

1. **Inviter une liste** (point 2) : troisième onglet de « Réglages avancés » dans `src/sharing/ShareDialog.tsx`. Prévenir le lot 48. Réutiliser `useInvitations` ; plafond et cadence à poser côté serveur, sur `/invite` et `/share`.
2. **Contrat facultatif** (points 3 et 5), sur le modèle de `server/organization-visitor-options-schema.mjs`. Trois tables : réglage par espace (visible, entrée libre, fermés au départ), demandes en attente, événements refusés par compte. Conditions de la session de pilotage :
   - absent au départ, jamais créé au démarrage, installé par la commande d’exploitation existante si possible ;
   - schéma de base inchangé, retour essayé vers `63cd2828` et `e45dd7c` ;
   - dire dans le runbook si une image qui ne connaît que le contrat du lot 18 refuse le mode roulant une fois ces tables installées, comme le signale le lot 48 ;
   - demandes bornées en nombre et en débit, visibles des seuls responsables, sans révéler un espace invisible ;
   - plan court, tests négatifs et relecture de sécurité avant le push.
3. **Page d’une personne** (point 6) : ses tableaux récents que celui qui regarde peut ouvrir.
4. Notifications qui n’existent pas encore : première entrée dans un tableau, arrivée par invitation, nommé animateur, nouveau tableau dans un salon favori.
