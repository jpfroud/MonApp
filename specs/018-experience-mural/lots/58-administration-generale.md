# Lot 58 · Administration générale de l’application

**But.** Question du propriétaire à sa première recette, 23 décembre 2026 : « tu m’as dit admin par espace, mais pour tous les espaces, il n’y a pas une notion d’administrateur de l’application plus générale ? » Il voulait autoriser les liens visiteurs et n’a pas trouvé où. Tâche T73. Mural a un tableau de bord d’entreprise : [référence](../reference-mural.md), section 14, et sa documentation publique (`company-dashboard`, `general-settings-in-the-company-dashboard`, `workspace-management`).

**Aujourd’hui.** Aucun rôle au-dessus d’un espace. Les liens visiteurs demandent deux réglages d’installation, une commande sur la base si la connexion est obligatoire, un réglage par espace, une classification publiée, une classification sur le tableau, puis « Partager ».

1. **Rôle.** Quelques personnes désignées par l’exploitation (réglage ou commande, jamais depuis l’application la première fois), aucune au départ. Le serveur vérifie le rôle à chaque requête. Le rôle ne donne accès à **aucun contenu de tableau**, et la page le dit.
2. **Entrée.** « Administration générale » dans le menu du compte et dans celui des espaces, visible de ces seules personnes.
3. **Espaces.** Liste, recherche, propriétaire, nombre de membres et de tableaux, état ; confier un espace sans propriétaire présent ; créer un espace pour quelqu’un ; dire qui peut en créer.
4. **Comptes.** Recherche, état, dernière connexion, espaces ; suspendre, réactiver, fermer les sessions. Un compte géré par l’annuaire se lit seulement.
5. **Visiteurs, au même endroit.** Un réglage pour toute l’installation : fermé, lecture, modification ; durée maximale ; permis ou non sous connexion obligatoire. Chaque espace peut être plus strict, jamais plus large. La page montre chaque condition encore fermée, qui peut l’ouvrir, avec un lien direct.
6. **Moins d’étapes.** Un espace qui n’emploie pas les classifications ne devrait pas en exiger une pour un lien visiteur. Proposer la règle, avec ses conséquences ; ne rien élargir pour un espace existant sans geste de son propriétaire.
7. **Journal** propre à l’installation, et état de la connexion d’entreprise et de l’annuaire en lecture, sans secret.

**Contraintes.** Plan court avant le code, tests négatifs, relecture `enterprise-security-reviewer`, menace ajoutée, validation humaine laissée vide. Schéma SQLite inchangé, ou contrat facultatif jamais installé au démarrage. Éteint tant que personne n’est désigné. Retour à `63cd2828` essayé. Le lot 44 devra reprendre ce stockage.

**Calendrier.** Ne retarde pas la quatrième préversion : il va dans la suivante, sauf s’il est fini et relu avant le gel.

## Décisions prises en autonomie
