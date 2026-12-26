# Validation ciblée — Export Mermaid de carte mentale

Exécuter depuis le worktree isolé après la revue de plan et lorsque le banc de charge libère le poste. Utiliser Node 24, les dépendances verrouillées du dépôt, un port local libre et de nouveaux chemins de rapport à chaque passage. Aucun parcours n’exige de données réelles.

## Tests produit

Après l’ajout de la régression, exécuter `node --test tests/product/board-mindmap-mermaid-export.test.mjs tests/product/board-mermaid-export.test.mjs`. Le premier passage doit isoler le manque du parcours carte mentale. Après raccord, vérifier les octets, puis faire relire le résultat par le parseur et le répartiteur Mermaid de Canevif. Comparer les étiquettes, les catégories de forme, les indices de parenté et l’ordre des frères. Inclure un frère déplacé verticalement, une égalité de positions, l’ordre aléatoire de sélection, un sous-arbre, une feuille, des limites adjacentes, un cycle, un parent absent, une sélection mixte et une branche incomplète.

## Recette navigateur

Après `pnpm build`, activer `CANEVIF_ALL_BROWSERS=1` et choisir un `CANEVIF_TEST_PORT` libre. Lancer `pnpm exec playwright test tests/browser/board-mermaid-export.spec.mjs tests/browser/replication-exports.spec.mjs` en série, sur Chromium, Firefox et WebKit. Conserver un rapport distinct pour chaque tentative.

1. Un lecteur autorisé télécharge la carte complète puis la branche complète. Vérifier le fichier, la révision source et l’absence du libellé de la racine externe et des identifiants persistants dans le fichier de branche.
2. Confirmer l’aperçu en bibliothèque et dans un tableau de destination. Dans le tableau, contrôler l’arbre et prendre une capture du canevas en vue fixe, avec la racine et les branches visibles. Comparer l’image à une preuve d’au moins deux branches placées, en plus de la comparaison des parents. Effectuer un annuler/rétablir et vérifier les relations du tableau après chaque action.
3. Vérifier l’erreur lisible et l’absence de téléchargement pour un nœud et un connecteur mêlés, une racine dont une branche est repliée, une sélection de deux racines et un libellé explicitement exclu. Réessayer avec une sélection corrigée en utilisant également la palette au clavier.
4. Durant une session de lecture, appliquer la restriction de réplication depuis le propriétaire et vérifier que la commande disparaît ou reste indisponible après diffusion des droits. Vérifier que le propriétaire peut toujours télécharger. Passer le témoin Flowchart existant avec le même format, ses libellés et les liens attendus.
