# Lot 132 · T151 — Préparer la 1.0.5

**But.** Relire ensemble les lots 110 à 126, corriger, éprouver, puis geler la 1.0.5 avec la rigueur de la [1.0.4](123-version-1-0-4.md). La fusion et le bouton restent au pilotage et au propriétaire.

**État.** Gelée sur `1fe58579`. Passe verte, image et essais réels réussis. Détail : [contrôles](../../../docs/operations/publication/controles.md).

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

### Second passage : lots 116, 121, 122 et 126

Un agent neuf, page et scripts réunis. **Aucun bloquant** : un important et un mineur, reproduits puis corrigés. Les cinq corrections du lot 126 jamais relues tiennent.

| Corrigé | Déjà en 1.0.4 | Essai rouge sans le correctif |
|---|---|---|
| Accent ou texte composé commencé avant la réponse du serveur, puis clic sur le tableau : le texte composé disparaissait sans message | Non | `composed-typing` |
| Étiquette renommée ou supprimée, premier post-it retiré par quelqu’un, « Annuler » : l’étiquette revenait sans sa couleur | Pas sous cette forme | `undo-left-alone` |
| Fichiers : la page renonçait à 120 ou 150 s selon la fenêtre, parfois avant le serveur. Une seule source, `server/transfer-pace.mjs` : 150 s pour un envoi, 278 s pour un téléchargement, deux pouvant se partager la liaison | Non | `fichier-lent`, à la main : 8 Mio à 1 Mbit/s, 68 s dans chaque sens |
| Firefox : dans un titre de zone, un texte composé qui contient un saut de ligne envoyait le curseur à la fin | Non | `area-title:78` |

Les deux corrections du lot 126 sans essai en ont un : style collé et verrou d’animation (`undo-left-alone`), rouges sans elles, sous les trois moteurs.

### Troisième passage : lot 120, et sa rencontre avec les lots 110 et 111

Un agent neuf. **Aucun bloquant** : un important et trois mineurs.

| Corrigé | Déjà en 1.0.4 | Essai rouge sans le correctif |
|---|---|---|
| Export en image : ce que le plan masque pouvait encore se lire par un double | Oui | `hidden-content-exports` |
| CSV sans titres, à virgules, avec un point-virgule par ligne : colonnes mal coupées | Non | `table-csv` |
| Grande copie pendant que la vue ou les limites changent : objets d’avant, cadre d’après | Pas pour la vue ni les limites, que la 1.0.4 ne copiait pas | `long-gestures` |

**Photo JPEG sans marque de fin** : le lot 120 la refusait, la 1.0.4 l’acceptait. Elle s’ajoute de nouveau si elle est entière, y compris sous WebKit ; une photo coupée reste refusée. La page lui rend sa marque, puis lui ajoute des points quelconques : s’il en manquait, l’image change. Essayé sur douze photos, coupées à près de soixante endroits, sous les trois moteurs : la seule acceptée n’avait perdu que son dernier octet. Essai : `faithful-files`.

**Réglages d’une version plus récente** (lot 134, relu ici) : un tableau dynamique garde ce que la 1.0.6 y range, au lieu de l’effacer quand son style change. Déplacer ou insérer une colonne les fait encore partir. Essai : `table-later-settings`.

### Quatrième passage : lot 115, et sa rencontre avec 112, 114 et 116

Un agent neuf. **Aucun bloquant** : un important et trois mineurs, nouveaux depuis la 1.0.4.

| Corrigé | Essai, rouge sans le correctif |
|---|---|
| Droit d’écrire retiré pendant une coupure, en mode privé : seule la dernière cellule d’un tableau privé revenait à son auteur. Tout le tableau se repose si le droit revient, et tout son texte se copie | `workshop-details` |
| Quiz dont le temps est écoulé : l’invitation à répondre restait affichée | `workshop-details` |
| « Démarrer les groupes » refusé : un second clic dans les trois secondes ne faisait rien | `workshop-details` |

Laissé : un texte privé tapé dans les cinq secondes qui précèdent une grosse révélation peut être annoncé « non confirmé » alors qu’il est sur le tableau. Rien ne se perd, et le message invite à regarder le tableau.

### Cinquième passage : lot 117, et sa rencontre avec 114, 115, 116 et 121

Un agent neuf. **Aucun bloquant** : quatre importants, nouveaux depuis la 1.0.4, reproduits puis corrigés. Deux autres sont venus ensuite.

| Corrigé | Essai, rouge sans le correctif |
|---|---|
| Au clavier, un bouton qui s’éteint passait la main à son voisin : Entrée reprenait un vote, quittait le tableau ou, maintenue, retirait plusieurs étiquettes. Le clavier reste maintenant autour du bouton | `focus-kept` |
| Objet choisi à la souris, puis un bandeau qui s’en va : `Suppr` effaçait l’objet sans l’attente annoncée | `focus-kept` |
| Bouton cliqué à la souris puis éteint : le raccourci suivant (`N`) ne faisait rien. C’était le rouge de `private-workshop:882` | `focus-kept` |
| Pincer sur une note privée pendant qu’on y écrit fermait son texte | `pinch-over-objects` |
| Recadrage validé par Entrée : `Suppr` ne faisait plus rien avant une autre touche ou un clic. Signalé par le lot 136 | `canvas-image-crop` |
| Firefox, fenêtre très basse : une couleur rejointe au clavier restait à moitié cachée | `visitor-tools:719` |

### Sixième passage : lot 119, et une séance entière

Deux agents neufs, l’un sur 117 et 119 avec le reste, l’autre de l’accueil à l’export. **Aucun bloquant, aucun important.** Lecture partielle : ni l’invitation nominative, ni les moteurs d’export n’y ont été relus.

Corrigé, nouveau depuis la 1.0.4 : « Remplacer » pouvait réunir deux lignes, car une espace cherchée trouve maintenant un retour à la ligne. Pour remplacer, elle ne le trouve plus. Essai : `search-filters`.

Laissés pour la 1.0.6, sans perte :

- Un vieux fil résolu, jamais ouvert, peut paraître « Non lu » une fois après la mise à jour.
- « Tout sélectionner » dans la recherche laisse de côté les idées d’une branche repliée, que le nombre annoncé compte.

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
| `draft-history` | Un retrait trop grand vaut un niveau de liste (lot 116). Quatre vrais niveaux restent refusés |
| `canvas-rich-text:837`, Firefox, une fois sur deux | L’essai, et pas depuis la 1.0.5 : 6 rouges sur 12 aussi avec la vraie 1.0.4. La saisie simulée passe par une composition, qui cache le panneau de format un instant ; l’essai le croyait fermé et envoyait un Échap de moins. Le texte n’est jamais perdu. Corrigé : 12 verts sur 12 |
| `docker-windows`, interrompu | La suite a grandi : 11 min 40 par PowerShell, l’une après l’autre dans 20 minutes. Elles passent côte à côte |
| `canvas-sticky-sequence-input:220` | Un progrès du lot 116 : le texte retenu quand le droit d’écrire disparaît est rendu dans une fenêtre. L’essai le vérifie |
| `drawio-import:25` | Un mot passe à la ligne à son trait d’union (lot 116) |
| `canvas-sticky-double-click:129` | Les post-it créés au clavier se posent côte à côte (nouveauté) ; l’essai vérifie qu’aucun n’en couvre un autre |
| `pictograms-catalog:6` | La transparence d’un SVG s’écrit à part de la couleur (lot 120) |
| `board:554` | Qui anime coupe un objet verrouillé (lot 121). L’essai le vérifie, et `locked-shortcuts` vérifie le refus pour un membre |
| `visio-image-budgets` | La correction JPEG lit le fichier avant de le décoder ; l’essai supposait un départ immédiat. Il l’attend, et rougit toujours si deux conversions partent ensemble |
| `code-block:36` | Tous les textes d’un SVG gardent leurs espaces (lot 120) ; l’essai prenait le titre pour le code |
| `visitor-outage:277`, WebKit, vu rouge deux fois | L’essai, et le même en 1.0.4. La page réessaie aussi seule : si elle le fait juste avant le clic, le bouton a disparu. Mécanisme rejoué en retardant ce clic. Sans lui, 23 verts sur 23 ici et autant avec la vraie 1.0.4, machine chargée comprise |
| `private-workshop:882`, WebKit | Un vrai défaut du lot 117, corrigé (cinquième passage) : 5 rouges sur 8 avec lui, 0 sur 8 sans lui et avec la vraie 1.0.4. Reste une part de l’essai : la fenêtre d’explication, que l’animateur voit aussi depuis le lot 115, prenait son clic. 8 verts sur 8 |
| `private-workshop:1124`, Chromium | Non reproduit : 12 verts sur 12, machine chargée. Le rouge venait d’une série interrompue, sur une lecture du serveur sans objets. Cause non établie |
| `visitor-note-comments:211`, WebKit | Non reproduit : 10 verts sur 10, machine chargée. Cause non établie |
| `people-follow:261`, WebKit | Non reproduit : 8 verts sur 8 sur la tête et autant avec la vraie 1.0.4, machine chargée. Cause non établie |
| `pod-trials`, attente au-delà de 10 s | La charge de la machine. Trois passages côte à côte avec la vraie 1.0.4 : les deux versions passent deux fois et dépassent la troisième, 11,4 s ici et 11,0 s en 1.0.4. Rien de perdu ni de doublé |
| `live-health`, compte en dette | L’essai : sur une machine lente, la retenue était presque finie avant d’être mesurée. Il envoie un tiers de plus, et la retenue dure 6,5 s pour 1,1 s exigée |
| `facilitator-lock:567`, `sticky-quick-actions` | Message voulu du lot 115 : un membre lit que seules les personnes qui animent lèvent ce verrou |
| `mind-map:10`, `start-view:5`, `visitor-presence:385` | Voulus, lot 119 : 100 % garde le centre de la vue, « Tout afficher » montre tout, un avatar touché ouvre son menu |
| `board-facilitators:94` | Nom voulu : « Bibliothèque de contenu et modèles » |
| `board-image-drop`, Firefox | Comme `visio-image-budgets` : le fichier se lit avant d’être décodé, l’essai comptait trop tôt |
| WebKit, partie 1 sur 6, coupée à 60 minutes | La suite a grandi : 3 495 parcours. Huit parties de 36 minutes environ, au lieu de six ; tous les essais restent |
| `postgres-schema`, `version-button`, `rights-tables` | Étape 0006 pas encore gelée ; réglé par le lot 125 |

## Bancs à graines neuves

Avant la fin de la chaîne ; tous seront rejoués, avec d’autres graines, sur l’ensemble réuni.

| Banc, sur `b2ab911d` | Graines | Résultat |
|---|---|---|
| Annuler sans cesse, avec pannes, deux pods | 13201 à 13206 | Sans défaut |
| Croquis | 13271 à 13274 | Sans défaut |
| Gestes au hasard, 0 et 30 objets | 13281 à 13286 | 13284, 30 objets : rouge une fois sur deux |

**13284, corrigé par le [lot 126](126-annuler-fin.md)** : la hauteur d’un texte importé se corrigeait pendant son déplacement dans un groupe, et l’annulation, qui comparait l’ancienne, se faisait refuser avec toutes les étapes d’avant. Rejouée huit fois sur `18ba035e` : sans défaut.

| Banc, treize lots réunis (`44531597`) | Graines | Résultat |
|---|---|---|
| Annuler sans cesse, avec pannes, deux pods | 14001 à 14006 | Sans défaut |
| Gestes et pannes au hasard, deux pods | 14011 à 14014 | Sans défaut |
| Croquis | 14021 à 14024 | Sans défaut |
| Gestes au hasard, 0 et 30 objets | 14031 à 14036 | Sans défaut |
| Deux pods de versions différentes, avec la vraie 1.0.4 | 14041 à 14043, puis 14051 à 14053 | Sans défaut |
| Page d’une version, serveur de l’autre (`pages-croisees`) | | 5 parcours sur 5 |
| 120 personnes qui écrivent, 5 000 objets, face à la vraie 1.0.4 | | Écriture confirmée en 139 ms pour 95 % (1.0.4 : 140), entrée en 1,4 s dans les deux |

## Page d’une version, serveur de l’autre

Vraie 1.0.4 (`314df6d0`) et tête du 28 décembre au soir. À rejouer sur le commit gelé.

- **HTTPS, dans les deux sens** (`pages-croisees`) : déplacer, supprimer et écrire pendant l’arrêt, tout s’enregistre sur l’autre version. La session se reprend sans nouvelle connexion, contrairement au passage de la 1.0.3 à la 1.0.4.
- Direct, annulation, puis série privée de 60 post-it, révélée et vue par l’autre personne : réussis dans les deux sens.
- **Deux pods de versions différentes**, pages et pannes au hasard : graines 13221 à 13223, sans défaut.

## Liaisons coudées déjà posées

La vraie 1.0.4 et la 1.0.5 ouvrent les mêmes tableaux :

- **Trois modèles de Canevif** (« Processus par couloirs », « Cinq pourquoi », « Parcours usager »), quinze liaisons coudées et des courbes : aucun pixel ne change.
- **Un schéma tout en coudes**, fait pour montrer les cas : les deux crochets entre objets presque alignés deviennent des traits droits, l’aller et le retour confondus se séparent et montrent chacun leur texte, un texte coupé s’affiche en entier. [Avant et après](132/liaisons.png).

## Gel sur `1fe58579`

- **Passe `52414734045`**, verte au premier essai. Image de la CI `sha256:8cbcea78…`. Essais réels : [contrôles](../../../docs/operations/publication/controles.md).
- **Bancs rejoués** sur `1d30df93`, graines 15001 à 15043 : un écart, 15035, le même avec la vraie 1.0.4 : un texte importé avec une hauteur impossible. À reprendre en 1.0.6.
- **Classement du quiz**, vu par la CI : ma correction du clavier le prenait trop tôt dans une section, et la page ne pouvait plus le donner au titre. Une section attend maintenant 0,6 seconde ; une fenêtre ou un volet le garde aussitôt.
- **Kubernetes à un pod** : une demande partie pendant l’arrêt peut rester sans réponse 39 à 134 secondes, avec les vraies 1.0.0, 1.0.3 et 1.0.4 comme avec la 1.0.5. Cause non établie, confiée au lot 125.

## Décisions prises en autonomie

| Choix | Autre option | Pourquoi, et comment revenir |
|---|---|---|
| Le lien d’une liaison vers l’objet supprimé reste écrit | Le détacher après coup | Comme en 1.0.4 : l’objet qui revient retrouve ses liaisons sans rien écrire. Revenir : `settledLines`, `src/released-lines.ts` |
| Un import se coupe après 30 s sans rien, ou sous 16 Kio/s | La règle des fichiers, 64 Kio/s | Un gros import par une liaison lente aboutissait en 1.0.4. Revenir : `creationBodies`, `server/index.mjs` |

## Reste

- La flèche revient à ses anciens points quand l’objet part avec sa zone, un tableau garni, un texte mis en forme ou malgré un verrou. Comme en 1.0.4.
- Dupliquer un tableau découvre ses étapes masquées dans la copie. Déjà en 1.0.4, choix du [lot 09](09-plan-partage.md) : au propriétaire de le revoir.
- Une relecture humaine de la sécurité reste à faire.
