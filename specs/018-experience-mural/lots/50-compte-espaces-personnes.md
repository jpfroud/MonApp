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

**Résultat.** À remplir par la sous-session.

**Ajout du 23 décembre 2026** : après la création d’un espace, un nouveau tableau va dans cet espace, pas dans « Tableaux personnels ».
