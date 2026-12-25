# Import des groupes Draw.io ordinaires

## Parcours et critères

Un propriétaire ouvre l’import Draw.io depuis la bibliothèque et sélectionne un fichier contenant des formes déjà prises en charge, des groupes ordinaires et des connecteurs attachés. L’aperçu conserve l’ordre et la géométrie des pages. La confirmation crée un tableau privé avec des formes et des liens natifs.

- **FR-001.** Accepter les groupes `group` émis par la commande Grouper de Draw.io. Un groupe ouvert a des coordonnées fixes mesurées depuis l’origine de son parent, sans transformation ni style supplémentaire. Chaque chaîne peut contenir jusqu’à huit groupes. Les feuilles conservent leurs positions par addition des translations source. Les couches et l’ordre des frères sont conservés.
- **FR-002.** Les descendants d’un même groupe extérieur sont regroupés sous un seul groupe Canevif. Les groupes imbriqués servent à calculer la géométrie. Après l’import, le déplacement collectif et Dissocier sont disponibles pour le groupe extérieur. Le propriétaire peut alors modifier une forme séparément. La hiérarchie des groupes Draw.io n’est pas éditable dans cet incrément.
- **FR-003.** Deux formes admissibles d’une même page conservent leurs références à travers un connecteur natif, y compris si elles appartiennent à deux groupes différents. Les connecteurs dont le parent est une couche restent indépendants. Ceux déclarés dans un groupe doivent relier deux formes du même groupe extérieur et suivent ce groupe. Le chemin continue d’être recalculé par Canevif.
- **FR-004.** Refuser un parent absent, un cycle, un parent feuille, une chaîne trop profonde, une coordonnée composée hors limites et un terminal de connecteur qui désigne un groupe. Les conteneurs spécialisés, `transparentBounds`, les groupes libellés, repliés ou transformés et les contenus actifs restent refusés. Appliquer les limites de fichier, pages, cellules et objets avant création. Les groupes consomment aussi une place dans la limite de 199 cellules graphiques par page.
- **FR-005.** Continuer à créer un tableau privé au seul clic de confirmation via l’import existant. Un fichier invalide bloque l’aperçu et la création. L’autorisation et la représentation stockée restent celles du tableau natif. Aucun format supplémentaire, appel externe ou changement d’export.

### Acceptation

1. Une page de recette représente un groupe ordinaire, un deuxième groupe indépendant et un groupe imbriqué avec décalage négatif. Les positions relatives des formes sont vérifiées par des valeurs numériques. Le lien du groupe et celui entre groupes restent attachés après rechargement. Le premier suit le groupe pendant son déplacement. L’autre garde les deux formes comme extrémités. Dissocier permet de modifier une seule forme.
2. Des pages synthétiques refusent au moins un cycle, un parent feuille, un terminal groupe, un lien détenu par un groupe qui sort de celui-ci, un style de groupe hors périmètre et les dépassements des bornes d’imbrication et de coordonnées. Les contrôles existants de contenu et de volume restent vérifiés.

## Plan technique

Modifier le projecteur `src/drawio-scene.ts` après les contrôles XML existants. Classifier les cellules par type. Traverser les enfants de chaque couche dans l’ordre du document et contrôler la profondeur et l’accessibilité de toutes les cellules. Accumuler les translations et le `groupId` extérieur jusqu’aux formes. Résoudre les connecteurs après conversion des formes. Conserver les UUID natifs, le cadre de page, le point d’entrée privé et les limites communes. Les styles ordinaires et le comportement de la commande de groupement sont documentés par Draw.io. [Format et coordonnées](https://www.drawio.com/docs/reference/file-format/#25-mxgeometry) · [Groupement](https://www.drawio.com/docs/manual/editor/group-shapes-connectors/)

Huit niveaux est une borne d’import propre à ce lot et réversible. L’aperçu et la sauvegarde utilisent la même projection. Un groupe invalide entraîne le rejet de la page entière.

## Tâches

- [x] T001 Ajouter et observer le rouge du témoin de géométrie et de connexions dans les tests Node.
- [x] T002 Implémenter la projection et vérifier les cas défavorables et les plafonds en Node.
- [x] T003 Confirmer en navigateur natif le parcours aperçu, création privée et édition après rechargement.

## Preuves de recette

Le témoin Node reproduit le refus du groupe ordinaire avant correction. Les neuf cas Node passent après correction. Les deux parcours du fichier Playwright passent sur chacun de Chromium, Firefox et WebKit. Ils vérifient les formes et liens, le déplacement collectif, la dissociation, l’édition individuelle et la lecture privée du tableau après rechargement.

La recette locale utilise la dérivée Tableau `ecf89fc`, la correction du focus du nom issue de R6 `9f5e325` et les sources de cet incrément. TypeScript et Vite ont compilé cette dérivée sans SDK d’appels de groupe. Les entrées, les fichiers de l’interface et le serveur ont été vérifiés par empreinte. Les résultats restent attachés à ce build local.

## Import Draw.io en lot

- **FR-006.** Accepter `.drawio`, y compris un suffixe en majuscules, dans le sélecteur du lot de la bibliothèque. Le lecteur individuel prépare les mêmes groupes, formes et liaisons. Une ligne valide affiche le nombre de pages et un aperçu de la première page. La lecture source reste limitée à 2 Mio, 30 pages, 199 cellules graphiques par page et 512 objets, cadres inclus. Les limites du lot restent de huit fichiers, 6 Mio par scène, 12 Mio et 10 000 objets pour la demande.
- **FR-007.** Une sélection Draw.io refusée conserve sa ligne en erreur, sans aperçu. Tant que la ligne figure dans le lot, les autres aperçus restent consultables et la création reste inactive. Retirer le fichier rétablit la préparation normale. Une fermeture ou un retrait annule le travail associé selon les règles actuelles.
- **FR-008.** Confirmer le lot par le parcours existant. Chaque fichier crée un tableau dans la destination prévue, dans l’ordre affiché. La normalisation, les contrôles d’accès et le reçu du lot couvrent la même scène indépendante du format source. Après un reçu perdu, le rejeu exact retrouve les mêmes tableaux. Le lecteur autorisé retrouve le cadre, les groupes natifs et les extrémités des connecteurs après rechargement.

### Plan et vérification

Le répartiteur client de `DiagramBatchImport.tsx` choisit le lecteur Draw.io déjà utilisé par la bibliothèque. Il vérifie la taille avant d’allouer les octets du fichier et réutilise le SVG de première page. Le lecteur garde les refus du modèle Draw.io. La route de lot reçoit les couples nom et scène habituels. Son hachage canonique, sa validation et ses transactions restent communs à tous les fichiers.

1. Préparer un lot de Visio, Mermaid et Draw.io, dont un `.DRAWIO` valide avec groupes imbriqués. Observer les aperçus et les résumés de chaque ligne. Un autre Draw.io contient un cycle et un troisième dépasse 2 Mio. Chacun bloque la confirmation jusqu’à son retrait. Vérifier zéro POST et zéro tableau créé pendant la préparation.
2. Après retrait des deux Draw.io refusés et des autres fixtures invalides, perdre la première réponse du serveur puis réessayer. Vérifier identité du corps, même reçu, même destination et ordre, puis recharger. Les groupes et liens natifs du `.DRAWIO` sont présents. Un lecteur de l’espace peut lire le tableau et un compte extérieur reçoit 404.
3. Rejouer les tests des deux entrées Draw.io et du lot sur Chromium, Firefox et WebKit. Vérifier qu’aucune requête externe ne part pendant l’aperçu ou la création.

- [x] T004 Vérifier les critères ci-dessus, préparer les oracles et raccorder le lecteur au lot. Le typage ciblé et 11 tests Node passent. [Tests Node](../../.local/drawio-lot/tests-node.log)
- [x] T005 Faire relire le diff et exécuter la recette sur les trois moteurs. Conserver les preuves du build.

La compilation complète du candidat local part de R7 `e96d6ed` avec les dépendances épinglées. Les 24 parcours Draw.io et import en lot passent en série sur Chromium, Firefox et WebKit, huit par moteur. La revue indépendante confirme le contrôle du volume avant lecture et le réemploi du lecteur et du reçu existants.

Le rejeu du témoin final utilise le même build. Les trois moteurs montrent deux pages dans le résumé. La première figure dans le Blob SVG de l’aperçu. Le titre et la forme de l’annexe se retrouvent dans le tableau après rechargement. Le contrôle final lit le Blob produit par le dialogue. Le premier essai de l’oracle reste conservé avec le refus CSP de son appel de lecture par `fetch`.

[Recette initiale](../../.local/drawio-lot/navigateurs-b31833a08633/recu.json) · [Provenance du build](../../.local/drawio-lot/navigateurs-b31833a08633/provenance.json) · [Rejeu deux pages](../../.local/drawio-lot/deux-pages-bc4919a82b21/recu.json)

## Insérer une page Draw.io dans le tableau ouvert

- **FR-009.** Un propriétaire ou éditeur connecté ouvre « Insérer une page Draw.io » depuis les options du tableau ou la palette. Le même lecteur local valide le fichier entier. Un choix par numéro et titre distingue les pages de même nom. L’aperçu affiche uniquement la page choisie. Un fichier refusé, remplacé ou fermé ne déclenche aucune écriture.
- **FR-010.** La confirmation insère le cadre de page, les formes et les liaisons natives dans le tableau courant. Elle conserve les groupes et leurs extrémités, en un seul lot de 200 objets maximum, cadre compris, et de 512 Kio pour le message sérialisé. L’annulation retire le lot entier. Le rétablissement recrée des identifiants cohérents. Une reconnexion rejoue la même insertion en attente sans dupliquer les objets.
- **FR-011.** Les permissions, le SSO et la portée d’écriture actuels restent obligatoires. La présentation et le tour privé ferment ce parcours comme pour Mermaid. Avec une navigation d’atelier limitée, le cadre importé devient enfant du cadre assigné courant. Les objets de la page conservent leur parent. Le cadre assigné doit rester présent, déverrouillé et assez grand. Les limites de la branche englobante peuvent refuser le lot entier.

### Plan et vérification

Réutiliser le dialogue d’insertion du tableau, le lecteur Draw.io et le lot de créations avec accusé de réception. Sélectionner la scène d’un cadre par son rang dans le résultat du lecteur. Préparer le cadre avant ses formes et les formes avant les liens. Vérifier la taille de l’enveloppe réellement envoyée après placement. Rattacher uniquement les racines entrantes au cadre d’atelier. L’écriture et son historique suivent la transaction et les mécanismes de reprise existants.

1. Choisir la seconde de deux pages, confirmer une fois et observer uniquement cette page dans le tableau, avec ses groupes et liens. Vérifier un seul lot reçu par un lecteur, une annulation complète et un rétablissement avec les relations remappées.
2. Refuser un fichier invalide et une page dont le message dépasse 512 Kio sans émission. Vérifier le refus du lecteur, la fermeture sur rétrogradation et le rejeu du lot exact après perte de confirmation. Comparer les révisions pour écarter une écriture partielle ou en double.
3. Vérifier un atelier qui accepte la page imbriquée, un refus de placement hors gabarit et un refus atomique lorsque la branche ne dispose plus d’assez de places.

- [x] T006 Raccorder le dialogue et le placement de page au tableau existant.
- [x] T007 Vérifier la limite d’objets et la hiérarchie par les tests Node. Préparer les régressions navigateur de sélection, de taille, de droits et d’historique. Le typage et les 21 tests Node ciblés passent.
- [x] T008 Faire relire le diff et exécuter les parcours navigateur sur les trois moteurs.

La revue indépendante est favorable. Le build local Windows sous Node 24.22.3 passe les 21 tests Node ciblés et les 24 parcours navigateur, soit quatre cas Draw.io et quatre régressions Mermaid par moteur sur Chromium, Firefox et WebKit. En atelier, un dépassement de capacité ne publie aucune révision. L’annulation et le rétablissement recréent le sous-cadre, les groupes et les extrémités, avec le cadre assigné intact. Le reçu authentifie les entrées, les actifs servis et les résultats de la recette sur la boucle locale HTTP.

[Reçu local](../../.local/drawio-page/recette-9626954719cf/RECU-DRAWIO-PAGE.json) · [Résultats navigateur](../../.local/drawio-page/recette-9626954719cf/navigateurs.json)

## Conserver les liens web des formes Draw.io

- **FR-012.** Importer le lien web porté par `UserObject` ou `object` sans espace de noms lorsque l’enveloppe identifie une forme feuille déjà prise en charge. Elle contient une seule cellule `mxCell` et fournit son identifiant et son éventuel libellé. Les connecteurs et le placement de groupe utilisent cet identifiant. Le même lecteur couvre la bibliothèque, le lot et l’insertion dans le tableau ouvert. [Format des liens Draw.io](https://www.drawio.com/docs/reference/file-format/#29-links)
- **FR-013.** Valider l’URL absolue HTTP(S) avec la règle des liens natifs Canevif et conserver le résultat dans `linkUrl`. L’indication Draw.io `linkTarget="_blank"` est facultative. L’aperçu affiche le libellé sans ancre et sans requête vers la destination. L’ouverture depuis le tableau demande l’action explicite existante sur le lien. Le lien doit rester disponible après rechargement et après annulation suivie de rétablissement dans le tableau ouvert.
- **FR-014.** Refuser atomiquement les autres enveloppes, les attributs actifs, les destinations ambiguës, les liens relatifs, les liens de page et les actions Draw.io. Les liens contenus dans du HTML ou un style et les images externes restent refusés. Une erreur empêche la création du tableau ou l’écriture du lot avant affichage d’un aperçu. Les limites de taille, les droits et la validation serveur des objets s’appliquent à chaque entrée.

### Plan et vérification

Restreindre le filtre XML et le projecteur aux enveloppes prévues. Réutiliser le normaliseur des liens, le champ natif et la validation serveur. Le changement ne demande ni schéma de données ni route supplémentaire.

1. Importer une forme liée dans un groupe et reliée à une autre forme. Vérifier le libellé, les extrémités, le groupe, le lien et l’absence de requête pendant l’aperçu et la création. Comparer les objets relus après rechargement.
2. Insérer une page liée dans un tableau ouvert. Vérifier le lien après rechargement et le cycle d’annulation et de rétablissement. Rejouer les parcours sur Chromium, Firefox et WebKit.
3. Vérifier le rejet du document entier si une page contient un lien actif, un wrapper invalide ou un doublon d’identifiant. Vérifier l’absence de POST, de lot WebSocket et de requête hors origine à la préparation.

- [x] T009 Valider et projeter les liens web des formes dans le lecteur commun.
- [x] T010 Vérifier les liens persistants, l’insertion et la préparation sans requête réseau.
- [x] T011 Faire relire le diff et exécuter les recettes des trois moteurs sur le build candidat.

Le build local passe le typage et les 12 tests Node ciblés. Les 21 cas navigateur passent, sept sur chacun des moteurs Chromium, Firefox et WebKit. Les essais relisent le lien dans le tableau créé ou inséré, vérifient l’intégration au lot mixte et constatent le maintien des règles d’accès et des refus du lecteur. La revue indépendante a vérifié la normalisation du lien, la structure des enveloppes et le maintien des contrôles XML avant projection. [Journal Node](../../.local/drawio-link-product.log) · [Journal navigateur](../../.local/drawio-link-final.log) · [Compilation](../../.local/drawio-link-build.log)
