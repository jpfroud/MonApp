# Lot 109 · T132 — Comptes et connexions

**But.** Renforcer les comptes et les connexions pour la 1.0.4, sans fermer la porte aux vraies personnes. Aucun changement de schéma.

## Fait

| Sujet | Règle retenue | Essais |
|---|---|---|
| Identité associée | Visible dans « Mon compte », signalée 30 jours sur l’accueil, retirable avec le mot de passe, autres sessions fermées. Preuve de moins de cinq minutes si un espace exige cette connexion ; geste de l’exploitation pour son propriétaire | `identity-removal`, parcours `oidc-automatic` |
| Témoin de session | En HTTPS, `__Host-canevif_session` ; l’ancien nom n’est plus relu. En HTTP local, rien ne change | `sign-in-shares` |
| Calculs de mots de passe | Deux à la fois par processus, tour de rôle par réseau, place prise avant de compter l’essai | `sign-in-shares`, `visitor-passwords` |
| Essais de connexion | Douze par adresse e-mail ; douze à part pour un appareil connu ou une session ouverte ; compteur propre à l’inscription | `sign-in-shares`, `oidc-account` |
| Réseaux | Plafond par /64, plus large par /48, puis par lien reconnu ; pas de plafond commun à l’entrée. Une connexion commencée reste, scellée, dans le navigateur ; elle ne sert qu’une fois | `sign-in-shares`, `public-ingress`, `service/shared` |
| Adresse non prouvée | Nombre au démarrage, commande `address` pour lister et libérer | `identity-removal` |
| Annuaire | « True » et « False » en texte acceptés dans une modification ; prénom, nom et attributs d’entreprise ignorés, avec ou sans chemin | `scim-protocol` |
| Restauration | Sessions, visites, liens, intégrations, jetons et invitations fermés | `service/restore-closes`, `check-compose-postgres.sh` |
| Installation Windows | Identifiants retirés des adresses affichées | Motif joué sous PowerShell 7 ; suite Windows en CI |

## Décisions prises en autonomie

- **Quatre places par réseau, puis soixante attentes de quinze secondes au plus** : avec quatre places seules, la cinquième personne d’une même salle était refusée. Comptes et visiteurs ont des tours séparés.
- **Ancien témoin encore posé, jamais relu, à plusieurs pods** : les pods d’avant reconnaissent la nouvelle session pendant la mise à jour. À retirer dans la version suivante (`formerCookie`).
- **Propriétaire d’un espace à connexion obligatoire** : retirer son identité fermerait l’espace à tous. L’application refuse, la commande demande un accord écrit.
- **Restauration** : les liens de visite sont fermés aussi, faute de savoir lesquels ont été retirés depuis. La commande et le guide l’annoncent avant ; les accès encore valables fermés sont comptés à la fin.
- **Signalement d’une association** calculé depuis sa date, sans table nouvelle ; « C’est bien moi » se retient par navigateur.

## Relecture de sécurité

Relecture indépendante du 27 décembre : aucun point bloquant, cinq importants, cinq mineurs. Corrigés : usage unique du témoin quelle que soit son écriture, attente dans une même salle, plafond d’un lien au-dessus de celui d’un réseau large, commandes des adresses, compte employé par la restauration, essais par la vraie route, masquage sans `http://`.

## Reste

- **Mise à jour à plusieurs pods** : une session ouverte sur un pod d’avant se reconnecte sur un pod neuf ; une connexion par l’organisation commencée sur un pod neuf échoue si elle revient sur un ancien, et se recommence. L’affinité de la Route limite ces cas. Pas d’essai avec l’image précédente.
- **Ancienne session** : elle reste dans « Sessions » jusqu’à son échéance, sept jours au plus ; la personne peut la fermer.
- **Un seul pod sans `CANEVIF_KEYS`** : un redémarrage oublie les appareils connus et les connexions en cours.
- **File de calcul** : pas de limite commune à tous les réseaux ; durée non mesurée avec des milliers de réseaux.
- **Codes d’accès des animations** : une restauration peut en ramener un encore valable, soixante minutes au plus après sa création.

## Contrôles, 28 décembre 2026

- Suite produit complète avant fusion : 4 046 essais, 58 ignorés, cinq écarts hors attendus. Quatre corrigés et rejoués ; le cinquième, l’épreuve à plusieurs pods, dépassait un délai sous charge et passe, jouée seule.
- Après fusion de `497a8548` : fichiers touchés, 118 essais réussis. La suite entière n’est pas rejouée.
- Huit parcours sous Chromium, Firefox et WebKit : 27 réussis par moteur, aucun ignoré, avant la fusion.
- Suite Windows sous PowerShell 7 : 16 réussis, avec un Docker imité. La commande de restauration a été jouée sur un PostgreSQL jetable ; son passage par Compose ne l’a pas été, faute de Docker ici.
