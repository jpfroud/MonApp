# Spécification du contrôle interactif de prototype

- **Branche** · `codex/canevif-prototype-controles`
- **Créée le** · 2026-12-03
- **Statut** · Brouillon prêt pour la planification
- **Périmètre** · Premier contrôle à état dans le [prototype cliquable du tableau](../001-tableau-collaboratif/spec.md#cliquer-de-laccueil-aux-autres-écrans-dun-prototype)

## Scénarios utilisateurs et recette

### US1 · Composer et jouer une case à cocher — P1

Un éditeur place une case à cocher interactive dans un écran depuis **Composants de maquette**, la déplace et lui donne un libellé visible. Un membre autorisé à lire le tableau peut jouer ce contrôle dans **Prévisualiser le prototype**, même avec un rôle de lecture seule.

**Valeur** · Le lecteur peut essayer un choix sur l’écran sans modifier la maquette de l’équipe.

**Test indépendant** · Créer un écran avec une case et un bouton de navigation. Ouvrir le prototype dans une session de lecture et vérifier que chaque contrôle a son propre effet.

1. Un éditeur ajoute puis renomme une case. Dans le prototype, la case apparaît à son emplacement sur l’écran et son nom accessible correspond au libellé du tableau. Elle démarre décochée.
2. Le lecteur active la case au clic, au toucher ou en ciblant la case au clavier puis en appuyant sur Espace. Chaque activation change l’état une fois. Le lecteur voit et peut faire annoncer le nouvel état. La commande garde le focus et l’écran reste en place pendant le changement.
3. Sur ce même écran, le bouton relié ouvre toujours sa destination. Une case décorative créée avant cette évolution et un lien de navigation préexistant conservent leur comportement.
4. Le lecteur tente de modifier la définition de la case. Les commandes d’édition restent indisponibles et toute tentative d’écriture par un lecteur est refusée par les droits du tableau.

### US2 · Reprendre ou réinitialiser une lecture personnelle — P2

Chaque lecteur dispose de ses propres choix. Quitter un écran puis y revenir ne perd pas le choix en cours. Un lien partagé ouvre l’écran demandé avec l’état initial.

**Valeur** · Deux personnes peuvent parcourir la même maquette sans influencer leurs démonstrations.

**Test indépendant** · Ouvrir un même prototype dans deux sessions de lecture et produire des choix opposés sur une case.

1. Une personne coche la case et navigue vers un autre écran, puis revient. Sa case est encore cochée. Dans l’autre session, la case reste décochée. Les objets et la révision du tableau sont identiques avant et après les interactions.
2. Sur l’écran initial avec une case cochée, **Recommencer le prototype** est disponible même sans historique de navigation. L’action ramène à l’écran de départ de l’ouverture, efface le parcours et remet toutes les cases à l’état initial.
3. Fermer puis rouvrir le lecteur ou recharger la page démarre une nouvelle lecture. Une personne qui ouvre le lien obtenu avec **Copier le lien de cet écran** trouve l’écran demandé et des cases décochées si elle a accès au tableau. Une personne sans accès ne voit ni l’écran, ni ses libellés, ni ses contrôles.
4. Lorsqu’un éditeur retire un contrôle pendant une lecture, son état local disparaît avec lui dès la réception de cette modification. Si le contrôle est restauré après que le retrait a été reçu, il redevient disponible à l’état initial. Si l’accès au tableau est retiré, le lecteur est fermé quand Canevif constate ce retrait.

### US3 · Transmettre la maquette et revenir à une version antérieure — P3

Un éditeur qui dispose des droits de copie ou d’export peut transmettre la définition de la case, puis retrouver une maquette jouable dans une version de Canevif qui prend en charge les contrôles interactifs.

**Valeur** · Le prototype circule avec ses composants sans transporter les choix faits pendant une démonstration.

**Test indépendant** · Cocher une case en lecture. Copier le contrôle dans une autre maquette, réimporter le tableau depuis un export JSON et restaurer une version enregistrée sur une copie de recette.

1. La copie, la duplication et la réimportation dans la version candidate retrouvent le contrôle, son libellé et son état initial. Modifier la copie ne change ni l’objet d’origine ni les choix d’une autre lecture. Le retour à une version de tableau enregistrée conserve la définition qui figurait dans cette version.
2. Les exports statiques gardent le rendu du tableau. Cocher une case dans le lecteur ne change ni ces exports ni la définition exportée en JSON.
3. Le prédécesseur ne reconnaît pas le type de contrôle ajouté. Sa validation stricte rejette un import JSON ou un collage de tableau qui contient la nouvelle définition. Le fichier d’origine est conservé. Un échec est explicite et ne crée pas de tableau partiel.
4. Avant de qualifier un retour de service, utiliser une copie du même état déjà enregistré sur deux images identifiées. Observer l’ouverture, une modification ordinaire, la sauvegarde et le redémarrage du candidat. Le candidat doit retrouver le contrôle, la modification et les droits. Si l’image précédente bloque une étape, le retour sur ces données demeure indisponible jusqu’à qualification d’une procédure compatible.

### Cas limites

- Le libellé est du texte et reste présenté comme tel. Un fichier importé ne peut ni lancer un script ou une requête, ni déclencher une navigation externe en activant la case.
- Un dessin, un contrôle placé hors de l’écran ou un objet caché ne deviennent pas des cibles par leur seule apparence. Un contrôle appartenant à un cadre imbriqué apparaît uniquement sur son écran. Les recouvrements conservent l’ordre visuel du tableau.
- Le déplacement ou le renommage confirmé d’une case conservée garde son choix local. Après réception d’un retrait, un rendu tardif de l’ancien écran ne peut réintroduire son contrôle ni son état.
- Une case n’est pas à la fois un contrôle à état et un lien de navigation du prototype. Une définition contradictoire est refusée avant qu’elle ne modifie un tableau.
- Un petit écran permet d’atteindre la case au toucher et au clavier sans déplacer ou zoomer le tableau partagé.

## Exigences

### Exigences fonctionnelles

- **FR-001.** Les éditeurs autorisés peuvent créer, placer, renommer et retirer une case explicitement interactive. Les règles existantes d’édition, de verrouillage et de portée du tableau s’appliquent.
- **FR-002.** Dans le lecteur du prototype, une case visible sur l’écran courant porte un libellé accessible et présente ses deux états. Le clic, le toucher et Espace changent l’état sur place.
- **FR-003.** Le joueur applique le cadrage et l’ordre visuel des interactions existantes. Les liens entre écrans et leurs raccourcis conservent leur fonctionnement.
- **FR-004.** Chaque nouvelle ouverture commence avec toutes les cases décochées. Le choix reste propre à cette ouverture et à ce contrôle lors des déplacements entre écrans, du retour arrière dans le prototype et d’une mise à jour sans retrait de ce contrôle.
- **FR-005.** **Recommencer le prototype** restaure l’écran de départ et les états initiaux, puis vide l’historique de navigation. Fermer puis rouvrir, recharger ou ouvrir un lien partagé crée une nouvelle lecture. Le lien transporte seulement la destination et relève des droits existants sur le tableau.
- **FR-006.** Une action de lecture ne modifie ni les objets, ni l’historique, ni la révision du tableau. Les autres lecteurs ne reçoivent pas le choix, qui ne figure dans aucun journal, lien, export ou donnée persistée.
- **FR-007.** La réception du retrait d’une case efface son état et son interaction. La révocation de l’accès ferme le lecteur via le contrôle d’accès existant. Un rendu retardé ne peut rendre une interaction accessible après ce retrait.
- **FR-008.** Une case est indépendante d’un lien de navigation. Les définitions non reconnues ou contradictoires sont refusées sans application partielle lors de l’import ou du collage.
- **FR-009.** La définition du contrôle, y compris son libellé, survit aux opérations autorisées de copie, duplication, import JSON et historique de versions dans la version candidate. Les formats d’image, PDF et SVG gardent le dessin statique du tableau.
- **FR-010.** La documentation de recette identifie les deux images par source et empreinte et indique le résultat du retour sur un tableau contenant une case. Le refus connu du JSON par le prédécesseur est documenté indépendamment du comportement du volume sauvegardé.

### Entités principales

- **Contrôle de prototype** · Une case définie sur un objet du tableau, rattachée à un écran et munie d’un libellé. Sa définition suit les droits et les révisions existants.
- **Ouverture du lecteur** · Un parcours individuel dans les écrans du tableau autorisé, avec un état coché ou décoché propre à chaque case rencontrée.
- **Lien de prototype** · Une destination vers un cadre, soumise à l’autorisation déjà requise pour le tableau.

## Critères de réussite

- **SC-001.** Pour chacun des trois moteurs couverts par la recette, une case correctement placée et nommée change d’état exactement une fois par activation au clavier et au clic. À 390 px de large, le parcours tactile cible la case et produit le même résultat. Un lien de navigation dans le même écran continue à ouvrir sa destination.
- **SC-002.** Deux lecteurs autorisés peuvent conserver des états opposés pendant un aller-retour entre deux écrans. Les objets, la révision et l’historique restent identiques. Une ouverture depuis le lien copié et un redémarrage depuis le premier écran retrouvent toutes les cases décochées.
- **SC-003.** La recette couvre un éditeur, un lecteur, une personne sans accès et une révocation pendant la lecture. Aucun cas sans droit ne révèle un contrôle ni ne change un objet. Un retrait pendant le rendu ne laisse ni contrôle interactif périmé, ni choix réutilisé après restauration.
- **SC-004.** La copie et la réimportation candidate restituent la définition sans état de lecture. L’import sur le prédécesseur refuse le JSON enrichi, et le reçu distingue ce refus de l’essai séparé de retour sur une copie du volume. Les résultats des deux images sont consignés avec leurs empreintes.

## Hypothèses et compatibilité

- La première tranche porte sur une case booléenne avec un état initial décoché. Le lecteur de prototype des membres reste la surface de lecture. Les droits des tableaux, des liens et des vues publiques conservent leur périmètre actuel.
- Un lien partagé ouvre le cadre choisi comme point de départ de sa propre lecture. Les versions et copies emportent la définition du contrôle. Elles ne prolongent aucune session de lecture.
- Le prédécesseur de référence est l’image Linux amd64 construite depuis `d19628a`, manifeste `sha256:396e710f081f6256a5bb6a07d603382163778bad4cab9817320b831e0e8b37cb`. Sa qualification existante ne couvre pas la future définition de case. Le code de départ `5778027e9e630d0374a08c1bd4031b639593fbf5` rejette déjà les champs d’objet qu’il ne reconnaît pas. Si le prédécesseur retenu pour la promotion est différent, son image doit passer la même recette. [Reçus d’images précédents](../../docs/plans/current.md) · [Validation de la définition](../../server/validation.mjs#L573)

## Suites ouvertes du prototypage

- Boutons radio, onglets et champs simulés avec les comportements de clavier et d’accessibilité de leurs contrôles natifs.
- Composants réutilisables, instances et variantes, édition visuelle, superpositions, conditions et transitions.
- Génération de maquettes et passage documenté vers les outils de design et de code.
- Widgets de données et widgets personnalisés, avec leurs capacités d’exécution, leurs droits et leurs critères de partage et de recette.

Chaque suite conserve des cas utilisateurs, ses limites et sa preuve de recette. [Inventaire de parité](../../docs/project/feature-parity.md) · [Matrice de recette](matrice-recette.md)
