# Plan de réalisation · Texte enrichi sur le canevas

**Branche** · `codex/canevif-texte-selection` · **Socle** · `140cb9801bbe67ad104c47fe1fc3fb6fa7e7cf8d` · [Exigences](spec.md)

## Architecture et contexte

TypeScript et React pour l’éditeur, Canvas 2D et les aperçus, Node 24, WebSocket et SQLite pour les écritures confirmées. Les composants de l’inspecteur, le rendu des post-it, le stockage du tableau, les comparaisons d’incarnation et les reçus restent les chemins de référence. Aucun fournisseur tiers ou style distant n’est nécessaire. Les entrées et les rendus utilisent le [contrat des données](data-model.md). Le [contrat d’édition](contracts/editing.md) décrit les écritures, l’historique, les sessions mixtes et le retour. La [recette](acceptance.md) relie chaque preuve à une exigence.

```text
Utilisateur → sélection d’un texte + brouillon → validation explicite
           → comparaison d’autorité et de version → transaction SQLite
           → même scène confirmée → éditeur / Canvas / accessibilité / sorties
```

Le texte des libellés garde son champ canonique. Les styles et les listes forment un complément déclaratif qui ne modifie pas la lecture du texte par la recherche ou l’API existante. Les cellules utilisent la lecture et les écritures de grille dans leur propre domaine, avec les identités de ligne et de colonne et la génération de la disposition. Un ancien tableau sans identités stables peut garder sa lecture simple. L’activation de la mise en forme d’une cellule commence par l’attribution des identités via la commande de grille existante.

## Surfaces et ordonnancement

| Surface | Rendu et commandes prévues |
| --- | --- |
| Post-it, texte libre, titre | Tous les styles, format de base de la sélection, listes et liens de plage. Taille automatique du post-it conservée. |
| Forme à libellé et nœud de carte mentale | Styles et liens de plage. Listes lorsque le libellé accepte plusieurs lignes. Les gestes d’édition du nœud restent accessibles hors d’une liste active. |
| Cellule textuelle de grille | Styles, liens de plage et listes dans l’éditeur de cellule multiligne. La vue compacte présente un aperçu et donne accès au texte complet. Portée à la grille d’origine et aux deux droits existants sur une copie liée. |
| Libellés de cadre, carte et liaison | Conserver les commandes historiques et leurs droits. Le style d’objet s’étend seulement là où une surface peut le restituer et le signaler. Une nouvelle commande de plage sur un libellé spécialisé passe les mêmes tests de lecture et de navigation avant d’être annoncée. |
| Document, formule, champ typé | Conserver le format, la projection et la validation propres au domaine. |

T008d.1 réutilise le codec de liste et la transaction de cellule existants. Une négociation indépendante sur la connexion membre sépare le rendu local des listes du moteur des libellés de canevas. Une lecture moins récente conserve les marques qu’elle comprend. Une écriture sur une cellule listée compare le format complet, et l’écriture d’une autre cellule conserve les listes de la grille. Les archives compatibles et la duplication utilisent le codec commun. Le témoin de retour utilise le serveur précédent et une base SQLite synthétique. Les cellules des grilles liées et les liens de plage gardent leurs propres parcours dans T008d.

T008d.2 réutilise l’éditeur de lien de plage, le validateur HTTP(S) et la transaction de cellule. La négociation se fait indépendamment des listes. La vue membre relit les droits, la cellule et le lien confirmés avant de l’ouvrir. Le lecteur voit les destinations dans une action explicite qui empêche les préchargements et n’ajoute aucun lien aux projections invitées. L’archive réutilise le choix d’inclure les liens de sélection et les exports textuels conservent leur texte simple. L’aperçu privé conserve les données autorisées, et l’ouverture depuis cet aperçu reste un parcours distinct.

T008d.3 affiche les styles et listes dans les cellules des grilles visibles à l’intérieur d’un cadre lié. La version d’aperçu 6 réutilise les droits des deux tableaux et la révision source. Elle transporte des positions locales de cellule avec le format sans destination, dans le budget restant après les libellés et les croquis. Les clients antérieurs conservent leur aperçu. T008d.4 couvre séparément la grille liée autonome et l’ouverture de liens.

**Première livraison intégrable** · US1 sur post-it et texte libre, famille locale, souligné et barré sur une plage, lecture à deux sessions et aller-retour natif, avec compatibilité serveur et annulation. Les sélecteurs préexistants de taille, d’alignement et de couleur restent utilisables. La preuve peut être indépendante des listes et des liens. Les exigences US2, US3, US4 et les autres surfaces restent au programme de 014. La première tranche active par surface les variantes que le lecteur et les protections savent restituer.

## Réemploi et interfaces

- **Éditeur et lecture.** Réutiliser l’inspecteur, le mécanisme de sélection et récupération de la position de `CommentMentionField.tsx`, le traitement de composition du textarea et les métriques du post-it. Le texte en édition a une source unique. La couche visuelle se nourrit de segments React ou Canvas contrôlés. Les commandes de liste et de style sont séparées de la saisie IME. Un essai technique vérifie sélection, défilement, composition et mouvement du caret avant de choisir entre un textarea avec miroir et un éditeur structuré. Dans les deux cas, seules des données typées passent la frontière.
- **Rendu.** Partager un calcul pur de segments, lignes, retraits, métriques et géométrie des liens entre l’éditeur, Canvas et les rendus visuels. Une police est identifiée par un jeton de catalogue compilé, servi de la même origine avec licence et empreinte. Les styles de poids et d’italique sont connus et un fallback local a des résultats définis. En absence de glyphe, afficher le texte par le fallback disponible ou un refus explicite dans une sortie à police fermée. Le moteur de mise en page ne tente aucun chargement depuis le contenu.
- **Écriture.** Déclarer une capacité de version et de surface avec le premier instantané, puis l’invalider au changement de session ou de connexion. Comparer les valeurs canoniques et la révision de création dans la transaction avant mutation. Réutiliser la fermeture des tentatives de prototype, la comparaison de document, la validation commune des objets et la portée de grille. Le serveur annonce la capacité mais décide seul de l’autorisation. Le reçu idempotent est antérieur à la garde d’une nouvelle écriture et reste sous les droits actuels.
- **Compatibilité du volume.** Les métadonnées riches des objets et de leurs versions restent dans des tables SQLite additives. L’ancien JSON de scène en est exempt afin que les projections historiques qui propagent les champs restants ne puissent pas transmettre une destination enrichie. Une garde native refuse une réécriture du contenu ou une suppression/restauration d’un objet enrichi issue d’une ancienne écriture. La voie compatible ouvre un permis de portée objet dans la transaction et le retire avant de la valider. Une exception annule le permis et les écritures en bloc. Sur ancienne image réelle, qualifier mises à jour de géométrie, écritures sur objets simples, séquence A→B→A et lectures publiques. Voir [le contrat](contracts/editing.md#compatibilité-du-volume).
- **Transmission.** Garder les sorties texte en texte, et partager la projection des marques pour les formats compatibles. Le JSON natif et la sélection Canevif utilisent le même validateur avant écriture. Les copies entre tableaux, vues liées et sorties historiques conservent les restrictions de réplication et les contrôles d’accès déjà en place. Le [tableau des sorties](acceptance.md#sorties) précise les garanties.

## Risques à lever avant livraison

La copie d’objets enrichis réemploie le codec d’archive, le remappage des objets et le lot d’édition du tableau. Les objets et leurs formats sont publiés à la même confirmation. La coupe demande un reçu du presse-papiers, puis compare la scène attendue dans la transaction de suppression. L’annulation vérifie les révisions exactes du journal des suppressions. Les cas de test distinguent l’annulation de la coupe et le rétablissement d’une copie à de nouveaux identifiants. [Contrat de copie](contracts/editing.md#copier-dupliquer-et-couper-les-objets-enrichis)

| Point de décision | Risque concret | Preuve |
| --- | --- | --- |
| Édition de plages et composition | Police différente entre textarea et Canvas, perte de sélection, coupure d’un caractère composé | Essais visuels et clavier, composition native quand le moteur le permet et oracle de codepoints |
| Autorité mixte | Un ancien onglet renvoie des valeurs brutes ou le texte d’un objet recréé. Une ancienne mutation peut rétablir la même chaîne. | Comparer portée et incarnation. Exercer le client ancien et le volume sur deux images. |
| Collage et exports | Données riches invalides converties en texte sans signal, marques absentes de SVG ou PPTX, lien exposé via une projection filtrée | Validateur commun, relecture des sorties et des métadonnées, tests selon la classification |
| Listes et clavier | Tab piège la sortie ou le parcours attribue un nouveau numéro à une continuation. | Scénarios clavier et lecteur d’écran sur deux listes hybrides, avec niveaux voisins et sorties de l’éditeur |
| Coût de mesure | Mise en page à chaque trame de présence, gros document qui force des mesures répétées | Bornes par objet, cache limité fondé sur contenu et géométrie, tests dans les vues à tuiles et mesure de recette comparable |

## Fond d’un titre ou d’un paragraphe

La commande **Arrière-plan du texte** s’applique à l’objet texte sélectionné. **Sans arrière-plan** retire seulement son fond explicite. Le texte, sa taille, ses formats de plage, ses liens, ses limites et sa rotation restent ceux de l’objet. [Couleur de fond dans Mural](https://support.mural.co/s/article/Update-text-formatting)

Le codec accepte déjà `fill` sur les objets texte. Canvas et SVG ne le dessinent pas sous le texte, mais la conversion d’un post-it en paragraphe laisse la valeur en place et la vignette du Plan peut l’utiliser. Réactiver ce champ modifierait l’apparence de textes déjà présents. Le fond à éditer doit avoir sa propre valeur facultative `textBackground`. Le serveur conserve un hexadécimal opaque de six chiffres. L’absence garde l’apparence historique de chaque surface et le retrait efface la valeur. Les couleurs explicites de l’objet et des plages gardent leur priorité. Pour un texte sans couleur explicite, une encre adaptée au fond utilise le calcul de contraste déjà partagé.

### Compatibilité de stockage avant activation

Le [témoin de retour](../../tests/product/text-background-rollback.test.mjs) ouvre une base synthétique dans le binaire précédent `e22d832`. L’instantané membre et un déplacement ordinaire conservent un fond injecté dans le JSON de l’objet. La projection de cadre nommé de ce même binaire refuse alors le cadre complet, y compris les autres descendants. Le cadre se projette lorsque le texte ne porte que son `fill` historique. Une reprise sûre doit donc aussi garder le format strict des scènes et des versions, au-delà de la seule lecture du tableau.

Conserver le fond dans une métadonnée annexe de tableau, indexée par objet et révision de création, et projeter cette valeur uniquement après sélection des objets visibles. Le rendu peut coudre la valeur au texte dans son propre modèle. Le JSON d’objet stocké, l’archive historique et les requêtes des anciens clients gardent leurs champs précédents. Une édition compare le fond attendu et l’incarnation du texte dans la même transaction que sa révision et son reçu. Le lecteur historique doit recevoir une révision de synchronisation compatible sans donnée de mise en forme inconnue. Vérifier également l’ordre de retour après suppression, restauration et conversion d’un texte, avec la couleur rattachée à l’incarnation qui l’a reçue. Le premier jalon reste sans capacité d’écriture tant que ces parcours n’ont pas leur témoin.

Pour les versions, figer la métadonnée séparément par version et ne l’ajouter qu’aux lecteurs qui comprennent le format. L’export natif, la duplication et la restauration qui conservent le fond emploient une enveloppe négociée. Reprendre la même base sur le binaire précédent et vérifier le rendu des cadres intégrés, la continuité d’édition sur un texte déjà coloré, les vues protégées et la réouverture sur le binaire courant.

Le socle de lecture stocke le fond dans `board_text_backgrounds`. L’instantané WebSocket membre épinglé négocie `textBackgrounds=1` et rattache chaque couleur opaque à un texte de l’instantané et à sa génération confirmée. Un changement de type postérieur retire ce fond de la projection. Le canevas et le composeur appliquent le fond, avec le contraste hérité du texte. Les ateliers masquent cet habillage dans l’interface et le flux membre reste borné aux textes déjà présents dans son instantané autorisé. Le témoin [navigateur](../../tests/browser/canvas-text-background.spec.mjs) initialise une couleur de recette dans SQLite et vérifie le rendu tourné, le rechargement du lecteur et l’absence de remplissage historique. Le [retour de version](../../tests/product/text-background-rollback.test.mjs) ouvre la base avec `e22d832`, applique un déplacement, exerce le projecteur historique de cadres et retrouve le fond sur le serveur courant.

### Premier incrément vérifiable

- Activer le contrôle sur un titre ou un paragraphe membre visible, autonome et déverrouillé, sur une session négociant la capacité de mise à jour. Réutiliser la palette de sélection. Montrer la couleur courante et la valeur sans fond.
- Réutiliser la commande d’écriture membre et son historique. À la confirmation, comparer le fond attendu et l’incarnation du texte et vérifier le verrou, la portée, le rôle et la preuve d’organisation. Une valeur obsolète laisse la dernière couleur confirmée en place. Vérifier la révision confirmée, le retrait de propriété et le rétablissement exact, y compris si un ancien champ `fill` était déjà présent.
- Dessiner le fond dans le repère du texte sur le canevas et dans le SVG. L’aperçu au survol, les exports raster et le PDF imagé reprennent le moteur du canevas. Vérifier un titre tourné, un paragraphe enrichi, le résultat chez un lecteur, le rechargement et la sortie vectorielle. Le premier témoin inclut une ancienne note convertie en paragraphe et un texte importé dont `fill` est déjà renseigné.
- Vérifier le format natif, la duplication et le presse-papiers Canevif sur le même moteur. Un ancien lecteur reste utilisable et une ancienne écriture de géométrie conserve le fond nouvellement stocké. Un ancien importateur qui refuse ce champ doit signaler le refus avant création. Ces garanties demandent un essai du prédécesseur exact sur une copie SQLite synthétique.

### Projections et conversions à qualifier avant diffusion

- Les cadres liés historiques rejettent les clés inconnues. Ajouter une version de projection pour les fonds visibles des textes copiés directement ou inclus dans un cadre. Réutiliser la révision du tableau source pour l’ETag de cette version afin de conserver les déclencheurs et le format des lecteurs historiques. Vérifier la limite d’octets, le changement de couleur, la révocation de l’accès source et le contenu du cadre sous V8. Les exports de copies liées conservent leurs repères neutres.
- Porter le fond dans les projections visiteur, intégrée et privée qui publient déjà le texte. Les listes de champs des projections filtrées suivent les mêmes droits. Vérifier point de reprise, révocation et données mises à disposition par un lien, sans ajouter de droit d’écriture au visiteur.
- Dans PowerPoint modifiable, la projection impose aujourd’hui un remplissage nul pour les zones de texte, alors que le générateur sait écrire un remplissage dans une zone de texte. Relier la valeur et vérifier son rendu et sa reprise à l’import. Examiner les sorties éditables de Visio et le formatage de la vignette du Plan avec un texte déjà doté d’un ancien `fill`. Pour une sortie qui ne peut restituer le fond, signaler la limite avant confirmation ou proposer l’export imagé.
- Lors d’une conversion en post-it ou en forme, définir la reprise du fond dans le remplissage de la cible et la restauration exacte de l’état du paragraphe si l’opération est annulée. La conversion d’une note en paragraphe reste sans fond explicite tant que l’utilisateur ne choisit pas **Arrière-plan du texte**.

## Constitution et preuve

Les contrôles incluent tests de droits, tests de comparaison, reprise après coupure, revue indépendante du diff, trois moteurs, scan des dépendances et polices et vérification de retour sur deux images exactes. La qualification d’activation réelle conserve les exigences Entreprise déjà définies. Les données de cette recette sont synthétiques et un changement de déploiement suit les autorisations du produit.

La revue de conception valide la frontière entre styles déclaratifs, contenu, droits et export. Si un prédécesseur exact ne peut pas appliquer le déclencheur ou les contrôles de retour, cette combinaison devient un échec de qualification à résoudre avant publication. La mesure conserve le seuil de fluidité du projet. La recette à plusieurs postes fournit une preuve distincte.
