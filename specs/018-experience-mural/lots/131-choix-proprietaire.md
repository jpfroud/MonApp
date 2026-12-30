# Lot 131 · T148 — Les choix du propriétaire (1.0.6)

**But.** Appliquer les quinze choix que le propriétaire du projet a acceptés par écrit le 28 décembre 2026 (« Oui j’accepte. […] fais les choix recommandés »), et trois choix annexes de la session parente.

**État.** Fait, dans la 1.0.6 en préparation.

## Choix et effets

| Nº | Choix, accepté le 28 décembre 2026 | Effet | Essai | État |
|---|---|---|---|---|
| 1 | Un éditeur invite, au plus avec son propre droit, sauf réglage du tableau ou de l’espace | Il voit et annule ses seules invitations. Elles se ferment dès qu’il perd ce droit : rétrogradé, retiré, réglage fermé. Changer ou retirer un accès, l’accès général, le lien visiteur, les groupes et la propriété restent au propriétaire | `editor-invitations` | Fait |
| 2 | Tout membre crée un salon ; l’espace peut le réserver | Plus aucun second espace proposé à qui est déjà membre d’un espace | `editor-invitations` | Fait |
| 3 | Qui crée un salon en devient éditeur | Administration comprise ; le salon étant vide, aucun tableau ne s’ouvre | `editor-invitations` | Fait |
| 4 | Déplacer un tableau vers un autre de ses espaces | Le propriétaire choisit un salon qu’il peut modifier ; l’aperçu dit qui gagne, qui perd et ce qui se ferme ; un changement entre-temps l’annule | `board-between-spaces` | Fait |
| 5 | Un visiteur en lecture voit et suit les seuls animateurs, réglage éteint au départ | Réglage du tableau. Le visiteur reste invisible ; rien d’autre ne lui arrive, ni noms des participants ni curseurs | `visitor-animators` | Fait |
| 6 | Pas de réactions pendant une manche privée | Refusées par le serveur, boutons éteints ; celles en attente au début sont jetées | `workshop-quiet` | Fait |
| 7 | Un visiteur relit les totaux d’un vote terminé pendant le mode privé | Totaux seulement ; étapes masquées toujours cachées, plan toujours fermé | `visitor-without-facilitation` | Fait |
| 8 | Contours d’une série affichés ensemble, sans auteurs | Risque accepté, écrit au modèle de menaces (TM-048) | sans code | Fait |
| 9 | Laser visible même curseur masqué | Déjà le cas ; l’option et le guide le disent | `workshop-quiet`, pas vu rouge avant | Fait |
| 10 | L’auteur d’un fil le suit d’office et peut arrêter | Vaut pour les fils ouverts à partir de cette version | `workshop-quiet` | Fait |
| 11 à 15 | Confidentialité et comptes | Tableau fermé tu à l’administration ; niveau retiré du catalogue ; modèle suspendu avec son tableau ; vingt transmissions par tableau et par jour ; association d’une identité, autorisée un jour et une fois. [Détail](../../../docs/security/corrigees.md) | `closed-board-levels`, `board-templates`, `ownership`, `identity-removal`, `oidc` | Fait |

Annexes : E65, un post-it écrit hors ligne avant une manche anonyme manquée revient à son auteur (`late-private-writing`) ; H110, les dates du tableau dynamique suivent la langue de la personne (`dynamic-table`) ; G62 inchangé.

Demande de la session parente du même jour : les étapes masquées du plan restent masquées dans une copie pour qui peut les voir ; les autres reçoivent la copie sans leur contenu, et la fenêtre le dit avant. Vaut pour la copie, le modèle, la bibliothèque, l’archive JSON et la version rouverte (`covered-elsewhere`).

## Ce qui suit un tableau qui change d’espace

| Chose | Effet |
|---|---|
| Personnes ajoutées au tableau | Gardent leur droit si elles sont de l’espace d’arrivée, le perdent sinon |
| Droits venus du salon de départ | Perdus ; ceux du salon d’arrivée s’ajoutent |
| Invitations en attente, accès général, lien visiteur, intégrations | Fermés, à recréer |
| Classification | Repart du réglage de l’espace d’arrivée ; un tableau restreint ne sort pas |
| Copies liées | Restent liées seulement si les deux tableaux sont dans le même espace |
| Journaux | « Sorti » au départ, « arrivé » à l’arrivée ; aucun espace ne lit le nom de l’autre |

## Schéma

Étape `0007-regles-des-membres`, accord de la session parente du 28 décembre 2026 : une table neuve, `organization_member_rules`, additive. Aucune table existante ne change. Sans ligne, les choix 1 et 2 sont ouverts.

## Décisions prises en autonomie

- **Un invité de l’espace n’invite pas**, même éditeur : il ferait entrer des personnes que l’espace ne connaît pas. Retour : `allowedHere`, `board-inviters.mjs`.
- **L’invitation d’un éditeur porte son compte** à la suite de l’empreinte. Une 1.0.4 ne la trouve pas : le lien reste fermé après un retour, au lieu d’ouvrir sans vérifier son auteur.
- **Cinquante invitations pour le propriétaire, vingt par éditeur**, deux cents pour tous les éditeurs d’un tableau.
- **Le lien d’un éditeur ne relève personne** : qui a déjà un accès le garde tel quel. Comme depuis la 1.0.5, un membre qui ouvre le lien le consomme ; seule la personne qui l’a créé peut l’essayer.
- **Un droit perdu efface les liens donnés**, sans retour quand il est rendu. Propriétaire suspendu ou parti de l’espace : aucun éditeur n’invite.
- **Cinq salons par jour** pour un membre qui n’administre pas l’espace : et les cinq dernières places, sur vingt, restent à l’administration.
- **Une personne seulement invitée dans des espaces** peut encore créer le sien avec son premier salon ; le champ le dit.
- **Vingt tableaux sortis** par personne, par espace et par jour. La ligne du départ garde l’identifiant du tableau : l’espace doit pouvoir le retrouver.

## Essais adaptés

Une quinzaine d’essais supposaient qu’une personne qui administre l’espace crée un salon sans y entrer. Elle en sort maintenant avant l’essai (`outsideRoom`, `tests/product/support.mjs`) : ce qu’ils vérifient ne change pas. Trois autres disaient « un éditeur n’invite pas » : ils le vérifient pour un commentateur.

## Relectures de sécurité

Relectures indépendantes, en lecture seule, chacune suivie d’une relecture des corrections.

- **Choix 1 à 3, 6, 7, 10** : deux points importants, cinq mineurs, puis quatre mineurs. Corrigés, sauf deux, écrits en TM-063 : une personne retirée peut revenir par le lien d’un éditeur complice ; sur un tableau personnel, l’avis d’arrivée ne nomme pas l’éditeur.
- **Le reste, choix 14 compris** : aucun point bloquant, cinq importants, douze mineurs. Les importants sont corrigés, chacun avec son essai. Relecture des corrections : aucun bloquant, un important (réouverture d’une version au-delà de deux cents étapes masquées, maintenant refusée) et six mineurs, dont quatre corrigés. Restent : un modèle devenu indisponible laisse deviner sa cause (TM-078) ; une personne désactivée dans un espace à connexion obligatoire n’associe pas son identité pour un autre, sans que l’écran dise pourquoi.

- **Une troisième, sur ces dernières corrections et sur la liste de conservation** : aucun bloquant, un important, cinq mineurs. Corrigés, sauf un : si la base se tait au moment d’un départ, une autorisation d’association court jusqu’à son échéance, un jour au plus. Ces corrections-là ont leurs essais, sans nouvelle relecture.

## Liste de conservation

Demande de la session parente du même jour, sans schéma : un tableau que la personne n’ouvre pas y porte une référence, propre à elle et à l’espace, qui n’ouvre rien. Le repère de page ne compare plus l’identifiant qu’une page propose. Essais `board-retention`, `organization-administrators`, parcours `organization-retention`.

## Limites gardées

- Un champ de texte encore ouvert pendant une manche anonyme manquée se validait ensuite sous le nom de son auteur (TM-067) : fermé par la 1.0.8.
- Une version rouverte garde les masques d’aujourd’hui sur les étapes qu’elle contient ; une zone masquée créée depuis n’y est pas.
- L’administration de l’espace quitté ne peut pas retenir un tableau, sauf par la classification ou la conservation (TM-098).
- Pendant une mise à jour, une 1.0.4 ou une 1.0.5 encore en service n’applique aucun des contrôles nouveaux.

## Contrôles, 29 décembre 2026

Sur l’état fusionné avec la 1.0.6 en préparation :

- **Suite produit entière**, après la fusion des lots 127 à 138 : 4 488 essais, 58 ignorés, 5 échecs, les cinq écarts attendus entre SQLite et PostgreSQL.
- **Parcours du lot et de ses voisins** : 21 fichiers, 168 scénarios, sous Chromium, Firefox et WebKit. Deux délais dépassés sous WebKit (`templates:170`, `hidden-writing:246`), verts rejoués seuls, le second avec la correction de la branche.
- Les deux derniers commits du lot 138 sont arrivés ensuite : types, textes, et les essais qu’ils touchent côté serveur.
- **Étape 0007** (`member-rules-step`), depuis la 1.0.4 et la 1.0.5 : posée pendant le service, deux versions côte à côte, retour puis remontée avec les réglages, sauvegardes d’avant et d’après restaurées. `version-return` joué avec la 1.0.5.
- **Écrans** regardés à 1440 et 390 px le 28 décembre : partage d’un éditeur, règles des membres, nouveau salon, aperçu du déplacement, suivi par un visiteur, réglages du tableau, modèle suspendu, export, association.
- Types, textes, détection de secrets.
