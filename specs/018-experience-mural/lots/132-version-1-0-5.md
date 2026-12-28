# Lot 132 · T151 — Préparer la 1.0.5

**But.** Relire ensemble les lots 110 à 126, corriger, éprouver, puis geler la 1.0.5 avec la rigueur de la [1.0.4](123-version-1-0-4.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** En cours : la chaîne des lots de la page pousse encore.

**Règle d’arrêt.** Bloque un défaut nouveau par rapport à la 1.0.4, ou une perte par un geste ordinaire. Un défaut déjà en 1.0.4, vu seulement par un banc avec pannes, va dans les limites connues.

## Relecture de l’ensemble

### Premier passage : lots 110, 111, 112, 113, 118 et 124

Trois agents neufs en lecture seule, serveur, page et sécurité. **Aucun bloquant.** Un quatrième a relu les corrections : aucun bloquant, deux importants.

| Corrigé | Déjà en 1.0.4 | Essai rouge sans le correctif |
|---|---|---|
| Objet relié supprimé : il ne revenait plus par « Annuler » si quelqu’un avait changé, verrouillé ou privé de son autre objet la liaison | Non | `linked-deletion` |
| Suppression refusée : les liaisons de l’objet étaient détachées quand même | Non | `linked-deletion` |
| Hors ligne, supprimer puis annuler : l’objet était supprimé puis recréé, sans ses réactions | Non | `linked-deletion` |
| Rétablir puis annuler cette suppression, dans une zone : l’objet revenait à une ancienne place | Non | `linked-deletion` |
| Vu à la relecture des corrections : la liaison d’un objet supprimé par quelqu’un ne s’annulait plus pour qui l’avait tracée | Non | `overtaken-step`, `hand-route` |
| À plusieurs pods, chaque grand import ou grande copie passait pour un retrait de droit : lectures en cours coupées, réponse retardée | Import par lot seulement | `pod-rights` |
| Un import annoncé puis arrêté gardait la place des autres | Non | `creation-bodies` |
| Contrôles de liaison d’un visiteur, comptés comme ses messages | Oui | `visitor-live-projection` |
| Codes de participation échus, comptés dans la part du propriétaire | Non | Sans essai propre |

**Une seule cause pour les quatre premiers.** Le lot 113 (B7) détachait les liaisons dans la même étape que la suppression, que le lot 112 ne reconnaissait plus comme une suppression. L’étape ne contient plus que la suppression. La liaison prend à part les points où on la voit, sans perdre son lien ; ses points d’avant reviennent avec l’objet.

## Rouges de CI, causes établies

| Rouge | Cause |
|---|---|
| `content-library:196`, WebKit | L’essai lit une image encore vide ; il la relit |
| `desks`, session fermée | Les sessions se relisent toutes les 5 s (lot 124) : la liaison peut se fermer avant que le refus ne parte. L’essai admet les deux fins et vérifie toujours que rien n’est écrit |
| `organization-sso-runtime` | Le message du secret OIDC a changé (lot 118) |
| `comparaison`, Kubernetes, plusieurs pods | Règle de séparation des pods voulue (lot 118), sans sa raison dans l’essai |
| `board-synced-frame`, `breakout-frame-copies` | Tracé voulu du lot 113 : trait droit entre objets presque alignés, copie qui garde ses points là où on les voit |
| `canvas-context-menu` | Un clic simple dans une sélection ne garde que l’objet cliqué (lot 112). L’essai gardait sans le savoir l’objet verrouillé ; un objet tourné se groupe |
| `board-document-merge` | Message reformulé (lot 114) |
| `board-svg` | Une couleur prise à une autre adresse est refusée à l’import (lot 111) |
| `postgres-schema`, `version-button`, `rights-tables` | Étape 0006 pas encore gelée ; réglé par le lot 125 |

## Bancs à graines neuves

Avant la fin de la chaîne ; tous seront rejoués, avec d’autres graines, sur l’ensemble réuni.

| Banc, sur `b2ab911d` | Graines | Résultat |
|---|---|---|
| Annuler sans cesse, avec pannes, deux pods | 13201 à 13206 | Sans défaut |
| Croquis | 13271 à 13274 | Sans défaut |
| Gestes au hasard, 0 et 30 objets | 13281 à 13286 | 13284, 30 objets : rouge une fois sur deux |

**13284, cause établie** : un texte importé avec une hauteur qui ne suit pas son contenu (71,8 au lieu de 36). La page corrige la hauteur pendant qu’il se déplace dans un groupe ; annuler ce déplacement compare l’ancienne et se fait refuser, comme les étapes d’avant. Même famille que 4504 et 4604 en 1.0.4, où cette graine est verte au seul essai fait. Aucun geste de la page ne crée un tel texte.

## Décisions prises en autonomie

| Choix | Autre option | Pourquoi, et comment revenir |
|---|---|---|
| Le lien d’une liaison vers l’objet supprimé reste écrit | Le détacher après coup | Comme en 1.0.4 : l’objet qui revient retrouve ses liaisons sans rien écrire. Revenir : `settledLines`, `src/released-lines.ts` |
| Un import se coupe après 30 s sans rien, ou sous 16 Kio/s | La règle des fichiers, 64 Kio/s | Un gros import par une liaison lente aboutissait en 1.0.4. Revenir : `creationBodies`, `server/index.mjs` |

## Reste

- La flèche revient à ses anciens points quand l’objet part avec sa zone, un tableau garni, un texte mis en forme ou malgré un verrou. Comme en 1.0.4.
- Dupliquer un tableau découvre ses étapes masquées dans la copie. Déjà en 1.0.4, choix du [lot 09](09-plan-partage.md) : au propriétaire de le revoir.
- Une relecture humaine de la sécurité reste à faire.
