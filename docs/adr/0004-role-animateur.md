# ADR-0004 — Plusieurs animateurs sur un tableau

Statut : proposé, appliqué sur la branche `codex/canevif-suite-v3`, à valider par le propriétaire
Date : 2026-12-22 ; auteur : agent de développement ; validateur : à compléter

## Contexte et contraintes

Seul le propriétaire anime : minuteur, votes, verrous d’animation, outils des participants, groupes. Mural permet au propriétaire de donner ce rôle à d’autres membres. Le propriétaire a accepté le 22 décembre 2026 d’ajouter un rôle et des champs, sans migration de données réelles.

La bascule entre deux images compare le schéma SQLite exact (`docs/operations/rolling.md`). `board_members.role` n’accepte que quatre valeurs. Le déclencheur des outils d’atelier ne connaît que le propriétaire.

## Options et compromis

- **Cinquième valeur de rôle, ou table dédiée** : le plus clair, avec suppression en cascade. Mais une migration explicite, une image de transition et la fin du retour simple vers la préversion précédente.
- **Marque dans la portée d’écriture du membre** : même durée de vie que le droit d’éditer. Mais changer cette valeur ferait refuser les modifications en cours de la personne désignée, et un rôle caché dans un identifiant se relit mal.
- **Fiche JSON dans `board_activities`** : la table des animations, déjà employée ainsi par l’ADR-0003. Aucun changement de schéma. Il faut l’écarter des listes d’activités et protéger soi-même la durée de vie du rôle.

## Décision

1. Une ligne close, de rang négatif, porte `settings = { "voting": false, "facilitation": … }`. `server/facilitation.mjs` est seul à la lire et à l’écrire. Les listes d’activités et de votes l’ignorent déjà.
2. **Être animateur, c’est être propriétaire, ou éditeur désigné.** La désignation garde l’empreinte SHA-256 de la portée d’écriture du membre à ce moment. Une portée est détruite dès que la personne perd le droit d’éditer ; la désignation tombe avec elle, quelle que soit l’image en service. Elle tombe aussi quand l’accès donné en propre est retiré, même si un groupe maintient le droit d’éditer. Transmettre le tableau retire le rôle aux deux personnes concernées et le laisse aux autres. La fiche garde le numéro de la dernière transmission connue : après une transmission faite par une version précédente, qui ne la met pas à jour, plus aucune désignation ne vaut, même si le tableau revient à son premier propriétaire.
3. **Commandes réservées aux animateurs**, règle de l’aide publique de Mural appliquée commande par commande : minuteur et son commun, votes et questions, outils des participants, verrou d’animation, groupes d’atelier, mode privé, rassembler, retenir la vue du groupe, masquer les curseurs des participants, laser, modification du plan de présentation et de l’ordre des zones présentées. Restent ouverts selon le rôle : présenter, activités, proposer sa vue, suivre, réagir, voter, lire les résultats. Un éditeur perd donc quatre commandes qu’il avait : mode privé, rassemblement, laser et plan. Chacune tient à un contrôle séparé.
4. Le propriétaire seul désigne et retire. Un animateur ne partage pas, ne voit aucune adresse, ne lit aucun texte privé, n’archive ni ne transmet. Un visiteur ne peut pas l’être.
5. Chaque commande vérifie le rôle dans sa propre transaction, jamais d’après une valeur gardée en mémoire ou envoyée par la page.
6. Le déclencheur des outils reste en place. Pour une écriture permise au-delà de ses trois cases, le serveur suspend la limite du tableau autour d’une seule insertion, dans la même transaction, et la rétablit toujours.
7. Le rôle s’annonce par `facilitator` sur la liste des membres et par un drapeau du message `snapshot`. Sans lui, l’interface se comporte comme avant.

## Conséquences et risques qui restent

- Un administrateur de la base peut modifier la fiche, comme toute autre ligne.
- Dans l’image `856a63a`, la fiche paraît dans les activités sous le nom « Réglages de l’animation » : dernière activité affichée si le tableau n’en a pas d’autre, sinon en fin d’historique. Elle n’y a aucun effet, mais ses réglages arrivent aux membres : identifiants, empreintes et outils masqués, aucun secret.
- Tant que la table ne contient que des fiches, SQLite peut donner un rang nul ou négatif à une activité ordinaire. L’ordre reste juste ; seul le contenu dit ce qu’est une ligne, jamais son rang.
- Après un retour à la préversion précédente, seul le propriétaire peut lever les verrous posés par un animateur.
- Un animateur peut gêner un atelier : masquer les outils, arrêter le minuteur ou un vote, poser des verrous que le propriétaire devra lever avant d’archiver. Le propriétaire lui retire le rôle d’un geste.
- **À valider par le propriétaire** : un animateur peut clore un vote dès le premier bulletin, donc laisser deviner un choix, et terminer la manche privée d’un autre, donc révéler les notes de tous. Mural ouvre les mêmes commandes.
- Une manche privée ouverte avant la mise à jour par une personne qui n’est pas animatrice ne peut plus être terminée par elle, sauf si elle avait laissé cette possibilité à tous : le propriétaire ou un animateur la termine.

## Validation et retour arrière

Tests négatifs par commande et par rôle, droit retiré pendant l’action, deux animateurs simultanés, schéma comparé octet pour octet, image précédente lancée sur des données écrites par la nouvelle, puis retour. Résultats dans la [fiche du lot 14](../../specs/018-experience-mural/lots/14-droits-animation.md).

Revenir en arrière : remettre l’image précédente, sans geste sur la base. Pour retirer le rôle partout, supprimer les lignes de `board_activities` dont `settings` contient un objet `facilitation`, jamais d’après leur rang : `DELETE FROM board_activities WHERE json_type(settings, '$.facilitation') = 'object'`.

## Liens

[Fiche du lot 14](../../specs/018-experience-mural/lots/14-droits-animation.md) · [ADR-0003](0003-votes-sur-les-objets.md) · [Bascule](../operations/rolling.md) · [Menaces](../security/threat-model.md)
