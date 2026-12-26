# Spécification · Navigation conditionnelle de prototype

**Branche** · `codex/canevif-prototype-conditions`

**Créée le** · 3 décembre 2026

**Statut** · Cadrage local

**Demande** · Permettre de jouer un scénario de prototype dont la destination change selon un choix du lecteur. Cette tranche prolonge la [parité du prototypage](../../docs/interne/perimetre-fonctionnel.md), les écrans liés et la [case interactive](../011-controles-prototype/spec.md).

## Scénarios utilisateur et recette

### US1 · Composer et jouer un embranchement · P1

Un éditeur choisit une case interactive et les deux écrans de destination pour un bouton de prototype. Le lecteur peut essayer les deux chemins à partir d’un même écran.

**Priorité** · Un formulaire de consentement ou une option de commande devient testable dans le tableau.

**Essai indépendant** · Créer un écran avec **Ajouter une option** et **Continuer**, puis deux écrans d’arrivée. Jouer la même scène dans deux lectures simultanées.

1. Un bouton possède un lien direct. L’éditeur ouvre la commande d’ajout de condition et retrouve la destination directe comme proposition pour l’état décoché. Il choisit une autre destination pour l’état coché. Le bouton devient conditionnel lorsque l’éditeur applique.
2. La première lecture laisse la case décochée, la deuxième la coche. La coche laisse les deux lecteurs sur leur écran. Le même bouton les conduit ensuite aux destinations prévues. La scène et sa liste d’interactions suivent la même règle.
3. Le lien direct d’un ancien bouton fonctionne comme avant. Sur un bouton conditionnel, le retour au lien direct affiche la destination décochée proposée et demande une action explicite pour appliquer le changement.
4. Si l’éditeur annule, si le brouillon est incomplet ou si le bouton est modifié par un autre éditeur pendant la saisie, aucune liaison proposée n’écrase la définition actuelle.

### US2 · Jouer un choix dans le parcours · P2

L’éditeur peut relier un bouton à une case d’un autre écran du même tableau. Une lecture retient ses choix sur plusieurs écrans. La remise à zéro, une nouvelle lecture, un rechargement et une reprise sans continuité démontrée repartent avec les cases décochées.

**Priorité** · Le choix fait dans une première étape doit pouvoir orienter la suite d’un parcours.

**Essai indépendant** · Cocher au premier écran, avancer vers un deuxième écran qui utilise cette valeur puis observer les deux issues après retour et remise à zéro.

1. Un lecteur coche au premier écran et emprunte la branche cochée au second. Une autre lecture ouverte directement au second écran emprunte la branche décochée.
2. Si une mise à jour confirmée retire la case ou la destination du choix courant pendant un rendu, la commande concernée ne navigue plus sur l’ancienne cible. Une case restaurée peut redevenir utilisable avec la nouvelle incarnation décochée.
3. Un lecteur peut suivre les liens en lecture seule. La révocation ferme sa lecture. Le rôle lecteur, un objet verrouillé et une restriction d’atelier interdisent les écritures prévues par les droits existants.

### US3 · Copier et rétablir un parcours · P3

Un éditeur peut copier un parcours complet et le rejouer sur des objets indépendants. Une sauvegarde de la définition peut être ouverte de nouveau sur une version qui comprend la fonctionnalité.

**Priorité** · Les prototypes se transmettent et évoluent comme les autres objets du tableau.

**Essai indépendant** · Exporter puis réimporter un parcours complet dans un tableau indépendant, copier un sous-ensemble séparément, puis ouvrir le volume sur les deux versions de recette.

1. La copie complète rétablit les références entre les objets copiés. Une copie partielle qui omet la case ou l’un des écrans laisse le bouton sans règle conditionnelle et sans lien direct implicite. Les choix du lecteur ne voyagent dans aucune copie.
2. Une définition contradictoire envoyée en création, import ou collage est refusée avant toute écriture partielle. Recharger, dupliquer ou restaurer retrouve les définitions valides et les droits en vigueur.
3. Le prédécesseur conserve les objets et les liens directs historiques lorsqu’il ouvre un volume de retour compatible. Le bouton conditionnel y reste inerte. Le candidat revenu sur la même copie retrouve la règle. Vérifier aussi l’entrée JSON et le presse-papiers contenant la définition enrichie, avec validation atomique et reçu distinct.

### Cas limites

- Deux cases portent le même nom. L’éditeur peut distinguer leur écran et leur position dans la liste.
- La destination est l’écran courant. Le choix reste sur place et ne crée pas une entrée d’historique.
- Le lecteur peut choisir un écran dans le sélecteur. L’embranchement pilote l’action du bouton, et les droits continuent de s’appliquer aux écrans.
- Le cadre destiné à l’autre choix est indisponible. Le choix dont la destination reste active continue de fonctionner. Lorsque la case a disparu de la scène autorisée, la règle entière est inactive.
- Deux objets interactifs se recouvrent, ou l’état du prototype change pendant le décodage. La règle utilise les contrôles du rendu courant et les références confirmées.

## Exigences

### Exigences fonctionnelles

- **FR-001** Un éditeur autorisé peut ajouter, modifier ou retirer une règle sur un objet déjà admissible comme lien de prototype. Les liens directs existants conservent leur chemin d’édition.
- **FR-002** Une règle associe une case interactive de ce tableau à une destination explicite par état. Les deux destinations sont des cadres distincts de ce tableau. Un bouton emprunte un lien direct ou une règle conditionnelle.
- **FR-003** La conversion entre lien direct et règle conditionnelle est atomique. Une comparaison avec le lien confirmé à l’ouverture du brouillon empêche l’écrasement d’une édition concurrente. Le verrouillage et les restrictions d’atelier gardent leurs effets.
- **FR-004** Le choix de la case appartient à une lecture. Il influe seulement sur le bouton lorsque le lecteur l’active. La souris, le clavier, le toucher et la liste d’interactions utilisent la même destination.
- **FR-005** Le lecteur ne suit que les références de la scène qu’il est autorisé à voir. Il neutralise la destination absente pour l’état courant et toute la règle si la case est absente ou invalide. Un rendu en retard ne réintroduit aucune commande périmée.
- **FR-006** Un changement de choix ne modifie ni le tableau ni le rendu de fond. La fermeture, un lien qui démarre une nouvelle lecture, la remise à zéro, une restauration d’identité et une perte de droits respectent le cycle de vie des cases interactives.
- **FR-007** Un fichier ou une sélection complète remappe les références et préserve le lien direct ou la règle. Une copie partielle ne laisse aucun renvoi conditionnel vers les objets de l’original. Les définitions invalides ne produisent aucune création partielle.
- **FR-008** La validation du retour distingue le refus de formats enrichis par le prédécesseur, la lecture de la copie de volume, les opérations autorisées sur l’autre contenu et la restauration de la définition sur le candidat.
- **FR-009** Les entrées de création et de modification acceptent des références déclaratives. Les conditions n’ouvrent aucun nouveau droit et ne stockent ni choix du lecteur ni commande exécutable.

### Entités principales

- **Bouton de prototype** · Objet du tableau, avec sa géométrie, son libellé et sa liaison.
- **Règle conditionnelle** · Référence à une case interactive et à deux destinations, distincte d’un lien simple.
- **Lecture** · Instance personnelle disposant des valeurs de case et de l’historique des écrans.

## Critères de réussite

- **SC-001** Depuis deux lectures du même écran, les deux choix mènent aux deux destinations prévues sur Chromium, Firefox et WebKit. Chaque activation ouvre un seul écran. Le parcours est utilisable au clavier et au toucher à 390 px.
- **SC-002** Pour chaque cas de concurrence, de verrouillage, de révocation et de référence retirée, aucune activation ni modification indue n’est observée. La confirmation atomique produit une révision, et les activations de lecture en produisent zéro.
- **SC-003** La duplication et l’aller-retour par le fichier natif retrouvent toutes les références d’une règle complète. Les copies partielles et les refus laissent zéro référence vers un objet de la sélection manquante ou de l’original.
- **SC-004** L’essai des deux images Linux distingue le même volume restauré et les formats d’entrée enrichis. Les preuves lient les versions exactes, l’état vérifié et les droits, ainsi que l’absence de modifications partielles.
- **SC-005** Le changement local de case ne relance aucun calcul d’image. Une mise à jour confirmée invalide une commande périmée dès que le lecteur applique cette mise à jour.

## Hypothèses

La tranche traite une case et deux destinations par bouton. Les conditions composées, textes saisis, variables, variantes, scripts, génération et widgets constituent d’autres parcours du périmètre de parité. La maquette et l’inspecteur suivent le style Canevif existant. Les témoins utilisent des comptes et des données synthétiques.

La référence Miro documente le parcours avec des écrans reliés et prévisualisés. Les exemples Figma documentent un usage de conditions avec choix de case. Les règles décrites ici sont celles de Canevif. [Navigation de prototype dans Miro](https://help.miro.com/hc/en-us/articles/26654269713682-Miro-Prototypes) · [Exemples de prototypage conditionnel dans Figma](https://help.figma.com/hc/en-us/articles/17146044893591-Advanced-prototyping-examples)
