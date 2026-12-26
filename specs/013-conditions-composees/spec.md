# Conditions composées des prototypes

**Statut** · Cadrage de la tranche 013 du périmètre de parité

## Parcours et essais indépendants

### US1 · Composer et jouer la règle

Dans les propriétés d’un bouton de prototype, un éditeur ajoute facultativement une deuxième case à la condition existante. Les cases peuvent appartenir à des écrans différents du même tableau. Le bouton ouvre le premier écran si les deux cases sont cochées et l’autre écran dans les trois autres cas. Le lecteur voit les choix pendant son parcours, les conserve tant que sa lecture continue et peut repartir avec les cases décochées. Il peut activer le bouton à la souris, au clavier, au toucher et par la liste d’interactions.

**Essai indépendant** · Créer une scène avec deux cases, un bouton et deux arrivées. Jouer les quatre combinaisons dans des lectures indépendantes. Rejouer après la disparition et la remise en place de la deuxième case. Tester à 390 px et au clavier.

### US2 · Éditer une règle en collaboration

L’éditeur confirme une seule fois après avoir choisi les deux cases et les destinations. Il peut ensuite retirer la deuxième case, convertir le bouton en lien direct, annuler ou rétablir son édition. Une édition concurrente demande de relire la règle avant de réessayer. Les droits, les ateliers privés, les verrouillages et la révocation continuent de s’appliquer. Après une coupure, la règle confirmée par le serveur réapparaît à la reconnexion. En cas d’usage d’un client antérieur, une modification ordinaire du bouton reste possible et une action de navigation incompatible est refusée.

**Essai indépendant** · Deux éditeurs ouvrent la même règle et l’un change sa seconde case pendant le brouillon de l’autre. Vérifier le refus, la nouvelle lecture et la confirmation. Vérifier également l’utilisation à partir d’un client qui connaît les conditions à une seule case.

### US3 · Copier et retrouver le prototype

Une sélection complète peut être dupliquée ou collée dans un autre tableau compatible. Une règle de cette copie ouvre précisément ses propres écrans, selon ses propres cases. Une sélection qui omet une case ou un écran produit un bouton sans condition. Le fichier natif et la version enregistrée conservent les références valides. Une copie enrichie invalide ou non prise en charge ne crée aucun des objets du lot.

**Essai indépendant** · Copier puis réimporter une scène complète, jouer les quatre combinaisons et vérifier que les originaux restent indépendants. Vérifier un collage partiel, un collage refusé et une fermeture après envoi. Remonter le volume sur l’image précédente, puis sur l’image candidate. Distinguer les opérations de lecture en retour arrière des restaurations et exports effectués par une version qui ne comprend pas la règle enrichie.

## Exigences

- **FR-001** La règle composée référence deux cases distinctes et deux cadres distincts du tableau. Les objets admissibles et les règles à une seule case conservent les usages de 012.
- **FR-002** Quatre combinaisons sont possibles. La branche positive correspond aux deux valeurs cochées, et la branche de repli aux trois autres. Chaque activation ouvre au plus un écran. Le bouton reste inerte si une des cases est absente, invalide ou inaccessible dans la scène autorisée. Une destination absente neutralise son chemin.
- **FR-003** Les valeurs appartiennent à la lecture. Une nouvelle incarnation d’une case redémarre décochée, et une interaction préparée sur une ancienne incarnation ne reste pas activable. Changer les valeurs ne modifie pas la révision du tableau ni le rendu de fond.
- **FR-004** Une édition explicite ajoute, modifie ou retire toute la règle en une seule révision. La concurrence et les droits se contrôlent sur l’état confirmé côté serveur. Les refus et une rédaction interrompue ne réappliquent pas un brouillon. Une copie automatique ou un éditeur ancien ne peut pas écraser la seconde condition sous couvert d’une modification de navigation à une seule case.
- **FR-005** Le copier-coller, la duplication de sélection et les exports natifs remappent ou détachent toute la règle à partir de ses quatre références. Le lot contenant au moins une règle composée est atomique, y compris si une référence échoue, si des droits changent ou si l’acquittement est perdu. La copie de la définition peut se faire hors connexion, et la création du lot composé requiert une connexion d’édition compatible.
- **FR-006** Les versions enregistrées et la restauration utilisent la scène autorisée et sa projection validée. Un retour à l’image antérieure conserve les définitions sur le volume après une édition ordinaire. Le lecteur ancien laisse le bouton composé inerte. L’import ancien d’un fichier composé est refusé sans création partielle. L’opérateur effectue les exports et restaurations qui doivent conserver les conditions composées avec une image compatible.

## Critères de réussite

- **SC-001** Les quatre combinaisons donnent les destinations prévues dans Chromium, Firefox et WebKit. Les repères de largeur, clavier, toucher, remise à zéro et incarnation sont vérifiés.
- **SC-002** Les refus concurrence, ancien client, droits, verrouillage, atelier privé et cible invalide gardent le tableau et les reçus cohérents. Une écriture acceptée est confirmée une fois, même après reconnexion.
- **SC-003** La copie indépendante, le collage partiel, le refus du lot, les fichiers natifs en ligne et hors ligne et la restauration respectent FR-005 et FR-006. L’épreuve Linux atteste les images, le volume, les formats et les opérations effectivement exercés.

## Hypothèses et décisions de cadrage

Le premier cas composé est une conjonction de deux cases. Les variantes d’interface, variables et expressions générales restent dans le périmètre global et suivront des parcours dédiés. L’inspecteur réutilise ses sélecteurs accessibles avec des libellés de destination adaptés à la règle. Les preuves utilisent des comptes et des tableaux synthétiques. [Navigation à une case](../012-navigation-conditionnelle/spec.md) · [Périmètre global](../../docs/interne/perimetre-fonctionnel.md)
