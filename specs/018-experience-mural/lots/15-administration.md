# Lot 15 · Administration

**But.** Une partie « Administration » claire et complète, comparable à celle d’un espace de travail Mural. Tâche T30. Après le lot 04.

**Demande.** Le propriétaire, 22 décembre 2026 : « c’est bien d’avoir une partie "admin" aussi j’imagine qu’il y a ça dans mural, peut être que c’est déjà prévu ».

**État vu par la session parente** (1440 px). « Gérer l’organisation », dans la colonne de l’accueil, est réservé au propriétaire de l’organisation. Une page y empile dix sections repliées : membres et invitations, groupes d’annuaire, connexion SSO, invitations aux activités, liens visiteurs, classification, détection des informations, classification automatique, rétention et gel, journal d’audit. Les fonctions existent (`src/WorkspaceLibrary.tsx`, `src/Organization*.tsx`, `src/DirectoryGroups.tsx`) ; la présentation date d’avant le nouvel accueil.

**Référence publique**, à lire avant de dessiner : `support.mural.co`, « Manage your workspace », « Members page in the company dashboard », « Add admins to your workspaces, rooms, and murals », « Deactivate and reactivate members and guests ». Compléter `reference-mural.md` d’une section courte avec les adresses lues. Ne jamais se connecter à Mural.

## À livrer, sans changement de schéma ni de droits

1. Une page Administration avec sa propre navigation, une adresse par rubrique, et des rubriques regroupées : Vue d’ensemble, Membres, Groupes et connexion, Partage et visiteurs, Données et classification, Journal d’audit.
2. **Vue d’ensemble** : nombre de membres, de salons et de tableaux, invitations en attente, réglages à vérifier. Seulement ce que le serveur sait déjà et que cette personne a le droit de lire ; aucun titre de tableau privé.
3. **Membres** : une vraie table avec recherche, tri, filtre par rôle, invitation, changement de rôle et retrait avec confirmation, qui dit ce que deviennent les contenus.
4. Chaque rubrique existante garde toutes ses fonctions et ses refus. États vides, chargement, erreurs, clavier, 390 px.

## Miniatures des tableaux chargés

Demande du propriétaire, 22 décembre 2026 : « la miniature d’un tableau dans mural c’est ce qu’il y a dans le tableau en miniature, pas un dessin générique ». Le lot 10 le fait déjà (vu à 1440 px par la session parente). Reste un cas : au-delà de 1 200 objets, 4 Mo lus ou 6 Mo de dessin (`src/home/board-previews.ts`), la tuile reste un fond à points, comme un tableau vide.

- Montrer une vraie miniature aussi pour ces tableaux : lecture allégée côté serveur, avec les mêmes droits que l’ouverture du tableau, et dessin simplifié des petits objets. Sans changement de schéma.
- Vérifier les images importées, les zones, les connecteurs et les tracés dans la miniature, et sa mise à jour après une modification.
- Aucun texte d’une note privée ni auteur anonyme dans cette réponse. Mesurer le coût avec 50 tableaux.

## À proposer, sans le développer

Lister, avec ce que chaque point demande en droits ou en données, ce que Mural offre et qui manque ici. À examiner : plusieurs administrateurs, désactiver puis réactiver un compte, distinguer membres et invités, transférer les contenus d’une personne qui part, administrer plusieurs espaces ensemble. Le propriétaire choisit ensuite. La facturation est hors sujet.

**Vérifier.** Un membre ordinaire et un visiteur n’atteignent ni la page ni ses données, y compris par l’adresse et par l’API. Écrans regardés à 1440 et 390 px. Relecture par `enterprise-reviewer` et `enterprise-security-reviewer`.

**Résultat.** À remplir par la sous-session.
