# Canevif — Brief produit

Le cadrage du 2026-11-29 et la directive de réalisation en autonomie sont consignés dans le registre du produit.

## Résultat attendu

Canevif est un espace de travail visuel où une équipe peut réfléchir, dessiner, animer un atelier, présenter ses décisions et poursuivre le travail sur le même tableau. Une personne doit pouvoir passer de la prise de notes à la modélisation ou à la planification sans recréer son contenu dans un autre outil.

La cible est la parité des usages documentés de Miro, avec les facilités d’animation de Mural comme repère complémentaire. Les modèles de tableaux et leur catalogue sont différés. Les objets et formats nécessaires pour reconstruire les mêmes parcours restent dans le périmètre. L’inventaire suit les fonctionnalités natives, les surfaces spécialisées et les dépendances partenaires. [Périmètre fonctionnel](../interne/perimetre-fonctionnel.md)

La fluidité doit se vérifier lorsque plus de 100 personnes modifient effectivement le même tableau. Le premier seuil proposé est de 120 éditeurs actifs en même temps. La navigation à la souris et au trackpad, les déplacements d’objets, l’interpolation des curseurs distants et les transitions des panneaux doivent rester lisibles et réactifs sous cette charge. [Protocole de validation](../plans/current.md)

## Utilisateurs et parcours

- Les éditeurs travaillent ensemble sur des notes, des formes, des schémas et des objets structurés. Les invités autorisés peuvent participer à un seul tableau.
- Les animateurs préparent des ateliers, donnent le rythme, contrôlent l’attention et recueillent les contributions et les décisions.
- Les lecteurs et commentateurs suivent des mises à jour ou donnent leur avis avec des permissions limitées.
- Les administrateurs gèrent les équipes, l’accès, les intégrations et le cycle de vie des données.

Ces rôles viennent des usages de référence. Le premier parcours les réduit à un propriétaire qui partage un tableau, des éditeurs invités et un lecteur. Les utilisateurs réels et la politique de déploiement seront identifiés avant la mise en service.

## Direction d’interface

Le canevas occupe l’essentiel de l’écran. Le bandeau affiche l’emplacement du tableau, l’état de connexion, les participants et le partage. Une barre horizontale en bas du canevas regroupe la sélection, la navigation et la création. Le volet latéral affiche les propriétés ou le plan du tableau quand ils sont utiles. Les raccourcis et la palette de commandes donnent accès aux actions plus rares.

Canevif adopte une identité originale avec un canevas clair, des panneaux graphite et un accent cyan réservé aux états interactifs. Les animations rendent lisibles la sélection, le mouvement local, les changements de caméra et les mises à jour distantes. L’interface respecte la préférence de mouvement réduit. La navigation au clavier, l’édition du texte et l’accès aux objets via un plan lisible font partie des critères d’usage.

## Premier incrément

Le propriétaire crée un tableau et donne à un collègue le droit de l’éditer. Sur deux navigateurs, ils ajoutent des notes et des formes, les déplacent et éditent leur texte. Ils voient les changements et leur présence en direct. Après une interruption réseau et un rechargement, ils retrouvent le même tableau. Un lecteur autorisé peut suivre les changements et ses tentatives de modification sont refusées côté serveur.

Ce parcours inclut le panoramique, le zoom, la sélection, l’état de synchronisation et la reprise. Il doit passer les scénarios de concurrence, d’intégrité et de charge avant d’être présenté comme utilisable à 120 éditeurs actifs. [Critères et preuves attendues](../plans/current.md)

## Critères de réussite

- Les sessions convergent sur les modifications confirmées et retrouvent leur état après coupure ou redémarrage. Les droits limitent l’accès au tableau et la révocation ferme l’ancienne portée d’édition.
- La qualification suit 120 éditeurs actifs sur un tableau d’au moins 5 000 objets. La recette doit vérifier la fluidité avec des navigateurs, la latence en charge mixte et le déploiement partagé. T009 suit le rendu et l’installation. T169 vérifie la publication complète des imports volumineux, le rejeu et l’intégrité après coupure. [Tâches et critères](../../specs/001-tableau-collaboratif/tasks.md) · [Recette](../quality/product-recipe.md)

## Données et exploitation

Le premier incrément manipule des identités de test, des droits, des coordonnées d’objets, du texte, des opérations versionnées et des sessions de présence. Les preuves de test emploient des données synthétiques. Les pièces jointes, l’audio et la vidéo, les fournisseurs IA, les connecteurs et la résidence des données ont leurs propres décisions de traitement avant activation.

Le profil Entreprise est actif. L’implémentation locale repose sur React, Canvas 2D, TypeScript, Node.js 24, WebSocket et PostgreSQL, avec un seul serveur à la fois. La qualification du service partagé et les décisions de confidentialité, de mises à jour de l’outillage et de CI hébergée restent ouvertes. [Architecture](../architecture/overview.md) · [Profil](../engineering/active-profile.md) · [Plan courant](../plans/current.md)

L’hébergement, le budget et le responsable d’exploitation restent à définir avant la mise en service.

La directive de réalisation en autonomie et les critères du premier parcours sont consignés dans le registre. [Décisions](decisions.md) · [Recette produit](../quality/product-recipe.md)
