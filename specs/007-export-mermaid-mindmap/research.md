# Recherche — Export Mermaid de carte mentale

## R1 · Sélection explicite et complète

**Décision proposée.** L’utilisateur sélectionne tous les nœuds d’un arbre ou d’un sous-arbre. Refuser toute sélection mixte ou incomplète. Le seul parent externe admissible est celui du nœud supérieur d’une branche complète, et ce parent doit correspondre à un nœud natif actuel du même tableau. Le parent externe ne figure pas dans le fichier.

**Motif.** Le menu et la palette disent déjà « la sélection ». Dans `App.tsx`, `getSelection` suit les identifiants sélectionnés et `nativeDiagramSelection` valide leur présence et leur caractère natif. La scène de `projectObjects` inclut les descendants repliés. L’utiliser pour vérifier la topologie sans copier les nœuds absents de la sélection.

**Autres approches examinées.** L’expansion automatique à partir d’une racine peut ajouter du contenu que l’utilisateur ne voit pas. Accepter un arbre élagué peut effacer silencieusement des branches. Reporter les seuls morceaux disjoints dans plusieurs fichiers changerait le contrat de la commande.

## R2 · Ordre et définition de la fidélité

**Décision proposée.** L’ordre de haut en bas dans chaque fratrie est transcrit dans le fichier. En cas d’égalité de coordonnée verticale, conserver l’ordre courant de la scène. L’import place déjà les enfants dans l’ordre des lignes. Il recalcule les positions et affecte de nouveaux identifiants.

**Motif.** `mindMapParentId` stocke la relation et `createMindMapBranch` organise déjà les frères par coordonnée verticale. Aucun champ d’ordre n’est enregistré. La base fournit les objets par révision de création puis identifiant. La sélection au clavier ou au pointeur peut parcourir les mêmes nœuds dans un ordre différent.

## R3 · Profil Mermaid commun et portable

**Décision proposée.** Émettre un seul `mindmap`, des identifiants locaux simples et des étiquettes Unicode en texte simple, entre guillemets, avec les formes rectangle, rectangle arrondi et cercle. Adopter les limites existantes de Canevif, documenter précisément les exclusions et conserver l’import courant.

**Motif.** La syntaxe publique fixe l’indentation et les trois délimiteurs. Le lexer versionné de Mermaid accepte une étiquette entre guillemets comme une seule description, ce qui garde les parenthèses et crochets internes ordinaires. Un guillemet ASCII ferme la description sans règle d’échappement par barre oblique inverse. Le prétraitement retire les directives et l’étape d’entités transforme des suites comme `#34;`, que le parseur mindmap Canevif lit aujourd’hui littéralement. Le moteur Mermaid recalcule aussi la géométrie des silhouettes. Le profil commun et les cas refusés sont définis dans le contrat. [Syntaxe Mermaid](https://mermaid.js.org/syntax/mindmap.html) · [Lexer Mermaid 12.4.1](https://raw.githubusercontent.com/mermaid-js/mermaid/mermaid%4012.4.1/packages/mermaid/src/diagrams/mindmap/parser/mindmap.jison#L43-L58) · [Prétraitement](https://raw.githubusercontent.com/mermaid-js/mermaid/mermaid%4012.4.1/packages/mermaid/src/preprocess.ts#L29-L40) · [Entités](https://raw.githubusercontent.com/mermaid-js/mermaid/mermaid%4012.4.1/packages/mermaid/src/utils.ts#L845-L875)

**Autres approches examinées.** Les échappements propres à l’import Canevif et l’encodage du Flowchart ne donnent pas la même lecture dans les deux moteurs. Étendre l’import pour décoder des entités changerait le sens de sources déjà valides. La prise en charge future des libellés exclus doit préserver ces fichiers existants. La conclusion est issue des sources primaires, avec vérification d’exécution Canevif encore à venir.

**Revue du rendu.** Mermaid 12.4.1 transmet aussi les descriptions citées comme Markdown. Les chemins SVG et HTML interprètent l’emphase, et les icônes abrégées suivent un remplacement distinct. Des motifs compatibles avec la grammaire lexicale peuvent donc modifier le texte affiché. Le profil portable exclut ces motifs, avec un oracle rouge puis vert et des cas positifs Unicode. [Modèle de carte mentale](https://raw.githubusercontent.com/mermaid-js/mermaid/mermaid%4012.4.1/packages/mermaid/src/diagrams/mindmap/mindmapDb.ts#L252-L258) · [Conversion Markdown](https://raw.githubusercontent.com/mermaid-js/mermaid/mermaid%4012.4.1/packages/mermaid/src/rendering-util/handle-markdown-text.ts#L42-L66) · [Icônes et rendu](https://raw.githubusercontent.com/mermaid-js/mermaid/mermaid%4012.4.1/packages/mermaid/src/rendering-util/createText.ts#L249-L270)

## R4 · Compatibilité et réutilisation des barrières

**Décision proposée.** Conserver la voie synchrone et le rendu Blob existants. Les fonctions de sélection, de contexte et de réplication restent les sources de vérité. Les styles, liens, métadonnées et identifiants persistants ne figurent pas dans le format.

**Motif.** `nativeDiagramSelection` exclut les copies liées et les objets non résolus. `canExportDiagramSelection` et les gardes impératives interdisent les modes privés ou de présentation, les sessions non prêtes et les opérations hors droit. `requireExportAccess` et `downloadBoardContent` partagent l’époque de réplication, y compris si un événement serveur arrive avant le prochain rendu. Les lecteurs gardent la permission existante en l’absence de restriction.
