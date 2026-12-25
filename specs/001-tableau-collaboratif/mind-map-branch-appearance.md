# Apparence d’une liaison de carte mentale

La [documentation Mural](https://support.mural.co/s/article/About-mind-maps) permet de sélectionner une liaison et de régler la couleur, le motif, l’épaisseur et les extrémités. L’étiquette et la sélection simultanée de plusieurs liaisons feront l’objet d’un parcours ultérieur.

## Contrat et transition

La liaison entrante d’un nœud reste une projection de la relation `mindMapParentId`. Le style explicite, facultatif, est porté par le nœud enfant sous `mindMapBranchStyle`. Le défaut conserve le trait antérieur. Les styles du nœud et de sa liaison sont indépendants. Aucun objet supplémentaire, aucune modification de l’identifiant du parent ni de la géométrie des branches ne sont nécessaires.

Un champ supplémentaire du JSON historique reste incompatible avec la validation stricte de création des anciens serveurs. La mise à jour doit donc se faire en deux temps. Un paquet de transition reconnaît le champ, le conserve lors des opérations existantes et sait lire les styles. Tant que les anciens serveurs coexistent, aucune écriture de ce champ n’est autorisée. Une fois le paquet de transition publié, déployé et les anciens serveurs retirés, la capacité peut être activée explicitement avec `CANEVIF_MIND_MAP_BRANCH_STYLES=1` sur les serveurs compatibles. Cette variable est désactivée par défaut. Les paramètres de déploiement ne l’activent pas automatiquement. Le retour après activation reste dans la génération du paquet de transition, avec la même valeur de configuration. Aucune migration physique n’est nécessaire.

Le client WebSocket négocie `mindMapBranchStyles` avec son compte épinglé. Sans cette capacité, la projection retire le champ en conservant les révisions. Un ancien navigateur peut déplacer et dupliquer les nœuds, mais crée des liaisons au style implicite lorsqu'il duplique une carte. Les styles déjà enregistrés restent sur les nœuds d'origine. Le client compatible conserve le style d'une liaison copiée avec son parent. Lorsque le parent est absent, l'enfant devient racine et son style de liaison est retiré.

## Critères

- [x] L1 : les branches anciennes et nouvelles restent affichées et géométriquement identiques avec l’apparence par défaut. Un style explicite règle l’encre, l’épaisseur, le motif et les deux extrémités sans toucher les propriétés des nœuds. Le SVG et le rendu du canevas lisent la même projection.
- [x] L2 : le clic ou le toucher d’une liaison ouvre les commandes de liaison et marque celle-ci sur le canevas. Depuis un nœud enfant, les commandes de liaison restent accessibles au clavier, au pointeur et au toucher. La sélection directe de liaison n'active pas les commandes de suppression, déplacement ou redimensionnement du nœud. Le verrouillage et les droits des deux extrémités sont vérifiés.
- [x] L3 : le changement porte les valeurs observées, la relation exacte et la révision témoin. Le serveur compare les deux incarnations, les droits et le style dans la transaction. Un conflit ou un retrait de droit conserve le style confirmé. L’annulation et le rétablissement retrouvent exactement la présence ou l’absence de style.
- [x] L4 : une version de transition sans activation n’écrit pas de nouveau style par commande, import ou copie. Le serveur compatible après activation conserve les styles lors des opérations ordinaires et les restitue aux clients capables. Un lecteur ne peut pas les modifier. Les versions antérieures à la transition ne sont pas redéployées sur des données activées.

## Recette locale

- TypeScript et Vite réussis. Produit : 17 contrôles réussis, dont quatre contrôles dédiés et la coexistence sur base synthétique avec le serveur exact `8dcc2f9fcd376241c7d2d802c12deb2e12a474a5`. Quatre témoins conditionnels des styles historiques de nœuds n'ont pas été exécutés faute de leurs anciens binaires distincts dans ce banc. Le test dédié vérifie l'activation après arrêt de l'ancien serveur, le redémarrage du serveur compatible, le refus de l'import ancien et la conservation des styles.
- Neuf parcours navigateur sur Chromium, Firefox et WebKit (Windows), couvrant le clic de liaison, les quatre réglages, l'annulation, le rétablissement, le reset, la lecture et le SVG, la protection contre Delete, la palette tactile de 390 px et le déplacement/duplication depuis le client exact du serveur précédent.
- L'activation réelle reste différée jusqu'à la publication et au déploiement du paquet de transition. Les étiquettes, la sélection simultanée de liaisons et une revue distincte de leurs projections liées restent au programme.
