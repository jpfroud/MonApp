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
| 8 | Contours d’une série affichés ensemble, sans auteurs | Risque accepté, écrit au modèle de menaces (TM-048) | sans code | Fait |
| 9 | Laser visible même curseur masqué | Déjà le cas ; l’option et le guide le disent | `workshop-quiet`, pas vu rouge avant | Fait |
| 10 | L’auteur d’un fil le suit d’office et peut arrêter | Vaut pour les fils ouverts à partir de cette version | `workshop-quiet` | Fait |
| 11 à 15 | Confidentialité et comptes | Détail ajouté après publication | — | Un sur cinq fait |

Annexes : E65 (post-it hors ligne rendu à son auteur), H110 (dates du tableau dynamique), G62 (inchangé).

## Schéma

Étape `0007-regles-des-membres`, accord de la session parente du 28 décembre 2026 : une table neuve, `organization_member_rules`, additive. Aucune table existante ne change. Sans ligne, les choix 1 et 2 sont ouverts.

## Décisions prises en autonomie

- **Un invité de l’espace n’invite pas**, même éditeur : il ferait entrer des personnes que l’espace ne connaît pas. Retour : `allowedHere`, `board-inviters.mjs`.
- **L’invitation d’un éditeur porte son compte** à la suite de l’empreinte. Une 1.0.4 ne la trouve pas : le lien reste fermé après un retour, au lieu d’ouvrir sans vérifier son auteur.
- **Cinquante invitations pour le propriétaire, vingt par éditeur**, deux cents pour tous les éditeurs d’un tableau.
- **Le lien d’un éditeur ne relève personne** : qui a déjà un accès le garde tel quel, et le lien reste pour une autre personne.
- **Un droit perdu efface les liens donnés**, sans retour quand il est rendu. Propriétaire suspendu ou parti de l’espace : aucun éditeur n’invite.
- **Cinq salons par jour** pour un membre qui n’administre pas l’espace : et les cinq dernières places, sur vingt, restent à l’administration.
- **Une personne seulement invitée dans des espaces** peut encore créer le sien avec son premier salon ; le champ le dit.

## Essais adaptés

Une quinzaine d’essais supposaient qu’une personne qui administre l’espace crée un salon sans y entrer. Elle en sort maintenant avant l’essai (`outsideRoom`, `tests/product/support.mjs`) : ce qu’ils vérifient ne change pas. Trois autres disaient « un éditeur n’invite pas » : ils le vérifient pour un commentateur.

## Relectures de sécurité

Deux relectures indépendantes en lecture seule, sur les choix 1 à 3, 6, 7 et 10. La première : deux points importants et cinq mineurs. La seconde, sur les corrections : quatre mineurs. Corrigés, sauf deux, écrits en TM-063 : une personne retirée peut revenir par le lien d’un éditeur complice ; sur un tableau personnel, l’avis d’arrivée ne nomme pas l’éditeur. Le plafond ajouté ensuite pour l’un des choix 11 à 15 n’a pas été relu.

## Contrôles, 28 décembre 2026

- Suite produit entière avant la dernière fusion : 4 177 essais, 58 ignorés, 16 échecs. Cinq écarts attendus ; dix venaient de l’étape 0006 pas encore gelée ou d’une requête de `visitor-links.mjs`, corrigées depuis sur la branche ; un, le guide, refait. Après fusion : neuf fichiers rejoués, seul échec, l’étape 0007 pas encore gelée. `version-button` n’a pas été rejoué après fusion et échouera pour la même raison.
- Parcours sous Chromium, Firefox et WebKit : `member-choices`, `board-sharing-dialog`, `home-rooms`, `administration`, `organization-audit`, `comment-follows`. Un échec sous WebKit (`administration:601`), réussi rejoué seul : cause non établie. Une quarantaine d’autres parcours sous Chromium seul.
- Types, textes, détection de secrets. Pas joués : retour à la 1.0.4, deux versions ensemble, sauvegarde et restauration avec l’étape 0007.

## Reprise

Ordre conseillé. Les constats détaillés des choix 11 à 15 sont chez la session parente, hors du dépôt.

1. **Choix 5.** Réglage de tableau éteint au départ, dans la ligne `:settings` (`board-settings.mjs`, comme `editorsInvite`), sans schéma. Un lien en lecture n’a aucune présence aujourd’hui : `visitor-live.mjs` ne la donne qu’en contribution, et `visitor-presence.mjs` suppose un invité (`presence.guest`). Lui ouvrir une présence muette : liste réduite aux animateurs (`rosterMessage`), `follow` accepté vers eux seuls, ni curseur, ni nom, ni réaction reçus de lui. Fermer aussitôt quand le réglage s’éteint, quand la personne n’anime plus, pendant une manche ou un vote.
2. **Choix 11 et 12, ensemble** : une seule règle « cette personne ouvre-t-elle ce tableau ? », appliquée au journal, à son export et aux effets annoncés. `organization-audit.mjs` (`summary`, `auditCsv`, filtre `affected`), `organization-classification-automation.mjs`, `board-classification.mjs`, `classification-impact.mjs`.
3. **Choix 13** : `readable`, `board-templates.mjs`.
4. **Choix 15** : `account-profile.mjs`, `oidc.mjs`, `organization-sso-gate.mjs`. Garder possible la toute première association.
5. **Annexes** : E65 (`private-writing.mjs`, `fromPrivateRound` dans `live.mjs`), H110 (dates du tableau dynamique).
6. **Étape 0007** : rejouer `tests/postgres/service` avec deux versions, sauvegarde et restauration, retour à la 1.0.4 puis nouvelle montée. La geler après l’étape 0006 : `node scripts/postgres-schema.mjs --freeze`.
7. **Choix 4, en dernier** : `BoardSpaceMove.tsx`, `board-space-move.mjs` (aperçu signé, à reprendre), `requireBoardSpace` dans `organizations.mjs`, qui refuse aujourd’hui un autre espace. À traiter : accès directs de personnes hors de l’espace d’arrivée, groupes, invitations, lien visiteur, activités ouvertes, intégrations, classification et plancher réservé, copies liées, modèles, conservation, SSO des deux espaces, journal des deux espaces, limites de tableaux.
8. Écrans à 1440 et 390 px : fenêtre Partager d’un éditeur, « Ce que les membres peuvent faire », réglage du tableau. Pas encore regardés.
