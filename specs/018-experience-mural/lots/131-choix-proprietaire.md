# Lot 131 · T148 — Les choix du propriétaire (1.0.6)

**But.** Appliquer les quinze choix que le propriétaire du projet a acceptés par écrit le 28 décembre 2026 (« Oui j’accepte. […] fais les choix recommandés »), et trois choix annexes de la session parente.

**État.** En cours, commits locaux. Aucun envoi avant le « DÉGEL ».

## Choix et effets

| Nº | Choix, accepté le 28 décembre 2026 | Effet | Essai | État |
|---|---|---|---|---|
| 1 | Un éditeur invite, au plus avec son propre droit, sauf réglage du tableau ou de l’espace | Il voit et annule ses seules invitations. Elles se ferment dès qu’il perd ce droit : rétrogradé, retiré, réglage fermé. Changer ou retirer un accès, l’accès général, le lien visiteur, les groupes et la propriété restent au propriétaire | `editor-invitations` | Fait |
| 2 | Tout membre crée un salon ; l’espace peut le réserver | Plus aucun second espace proposé à qui est déjà membre d’un espace | `editor-invitations` | Fait |
| 3 | Qui crée un salon en devient éditeur | Administration comprise ; le salon étant vide, aucun tableau ne s’ouvre | `editor-invitations` | Fait |
| 4 | Déplacer un tableau vers un autre de ses espaces | — | — | En dernier |
| 5 | Un visiteur en lecture voit et suit les seuls animateurs, réglage éteint au départ | — | — | À faire |
| 6 | Pas de réactions pendant une manche privée | Refusées par le serveur, boutons éteints ; celles en attente au début sont jetées | `workshop-quiet` | Fait |
| 7 | Un visiteur relit les totaux d’un vote terminé pendant le mode privé | Totaux seulement ; étapes masquées toujours cachées, plan toujours fermé | `visitor-without-facilitation` | Fait |
| 8 | Contours d’une série affichés ensemble, sans auteurs | Risque accepté, écrit au modèle de menaces | sans code | À écrire |
| 9 | Laser visible même curseur masqué | Déjà le cas ; l’option et le guide le disent | `workshop-quiet`, pas vu rouge avant | Fait |
| 10 | L’auteur d’un fil le suit d’office et peut arrêter | Vaut pour les fils ouverts à partir de cette version | `workshop-quiet` | Fait |
| 11 à 15 | Confidentialité et comptes | Détail ajouté après publication | — | À faire |

Annexes : E65 (post-it hors ligne rendu à son auteur), H110 (dates du tableau dynamique), G62 (inchangé).

## Schéma

Étape `0007-regles-des-membres`, accord de la session parente du 28 décembre 2026 : une table neuve, `organization_member_rules`, additive. Aucune table existante ne change. Sans ligne, les choix 1 et 2 sont ouverts.

## Décisions prises en autonomie

- **Un invité de l’espace n’invite pas**, même éditeur : il ferait entrer des personnes que l’espace ne connaît pas. Retour : `allowedHere`, `board-inviters.mjs`.
- **L’invitation d’un éditeur porte son compte** à la suite de l’empreinte. Une 1.0.4 ne la trouve pas : le lien reste fermé après un retour, au lieu d’ouvrir sans vérifier son auteur.
- **Cinquante invitations pour le propriétaire et cinquante pour l’ensemble des éditeurs**, comptées à part.
- **Cinq salons par jour** pour un membre qui n’administre pas l’espace : la limite de vingt salons par espace ne se remplit pas d’un coup.
- **Une personne seulement invitée dans des espaces** peut encore créer le sien avec son premier salon ; le champ le dit.

## Constaté en chemin

- `postgres-schema.test` (« published steps are frozen ») échoue déjà avant ce lot : l’étape 0006 n’est pas gelée. Les étapes 0006 et 0007 se gèlent à la publication de leur version.
