# ADR-0005 — Plusieurs administrateurs pour un espace de travail

Statut : proposé, appliqué sur la branche `codex/canevif-suite-v3`, éteint par défaut, à valider par le propriétaire
Date : 2026-12-23 ; auteur : agent de développement ; validateur : à compléter

## Contexte et contraintes

Seul le propriétaire administre un espace. Mural permet d’en charger plusieurs personnes. Les versions déjà publiées comptent sur un propriétaire unique (index `organization_owner`), et `organization_members.role` n’accepte que `owner` et `member`. La bascule roulante compare le schéma exact.

## Options et compromis

- **Plusieurs propriétaires** : casse l’index et la règle des versions publiées.
- **Troisième valeur de rôle dans la table existante** : table à reconstruire, retour en arrière impossible sans migration.
- **Table à part, dans un contrat facultatif** : rien d’existant ne change, et une ancienne image voit un simple membre. Il faut une seule fonction qui réunit les deux sources.

## Décision

1. Le propriétaire reste unique. `organization_admins` nomme les administrateurs, 20 au plus, et s’efface avec l’appartenance.
2. `createAdministratorRegister` est seul à répondre à « cette personne administre-t-elle cet espace ? ». Un essai statique refuse une autre comparaison dans les fichiers des espaces.
3. Restent au propriétaire : lever une conservation, ouvrir l’espace aux visiteurs et aux activités, lever la restriction de copie d’un niveau, céder l’espace.
4. **Un administrateur ne s’avantage pas** : ni rôle dans un salon, ni groupe dont il fait partie, ni contenus transmis, ni salon vidé vers un salon où il a un accès. Réponse 403.
5. Céder l’espace demande l’accord de la personne choisie, sous sept jours. Tout est revérifié à l’acceptation ; l’ancien propriétaire devient administrateur.
6. Le contrat regroupe d’emblée les tables des points 5, 6, 7, 9 et 10 du lot 18, pour une seule activation.

## Conséquences et risques qui restent

- La règle 4 empêche un geste direct, pas une entente : un administrateur peut inviter un second compte à lui, lui donner un accès ou le nommer administrateur. Le journal garde chaque geste, dans une réserve que les autres gestes ne vident pas.
- Un propriétaire suspendu par l’annuaire après une cession empêche le redémarrage si la connexion obligatoire est active. Ce défaut existait ; céder l’espace ouvre un chemin de plus vers lui.
- Une image antérieure refuse la base en mode roulant.

## Validation et retour arrière

Deux versions publiées, `21e63d8` et `e45dd7c`, exécutées sur une base avec et sans le contrat ; voir la [fiche du lot 18](../../specs/018-experience-mural/lots/18-administration-avancee.md) et le [guide d’exploitation](../operations/administration-avancee.md).
