# Recette · Case à cocher interactive dans un prototype

## Préparer le candidat

Travailler sur une base et des comptes synthétiques. Installer les dépendances épinglées du tableau et utiliser Node 24. Fixer un port local distinct avec `CANEVIF_TEST_PORT` lorsque plusieurs recettes tournent sur le même poste. Les commandes ci-dessous sont celles à lancer avec le candidat implémenté.

```text
node --test tests/product/prototype-layout.test.mjs tests/product/prototype-runtime.test.mjs tests/product/wireframe-components.test.mjs
pnpm build
pnpm exec playwright test tests/browser/prototype.spec.mjs tests/browser/prototype-stability.spec.mjs tests/browser/wireframe-components.spec.mjs
```

Activer `CANEVIF_ALL_BROWSERS=1` dans le processus Playwright. Vérifier la présence de Chromium, Firefox et WebKit dans la liste des projets. Conserver les résultats du [parcours A01–A08](matrice-recette.md) avec le commit du build.

## Rejouer le parcours initial

1. Créer deux cadres à partir du tableau. Ajouter une case interactive avec un libellé distinct, conserver une case décorative et lier un bouton au deuxième cadre.
2. Ouvrir le prototype avec un compte lecteur. Activer la case au clavier avec Espace, puis au clic et au toucher dans la configuration à 390 px. Observer l’indicateur, le focus continu et l’écran courant. Utiliser le bouton pour atteindre le second cadre.
3. Vérifier que la scène enregistrée, la révision et l’historique du tableau n’ont pas changé pendant les interactions. Refuser toute tentative de renommage en lecture seule. La recette peut être exécutée dès que le lot initial US1 est vert.

## Vérifier concurrence, récupération et portabilité

- Sur une case cochée, retenir la fin du prochain rendu JPEG dans la fixture navigateur, recevoir une suppression puis une recréation, libérer la réponse retenue et vérifier qu’aucune cible obsolète ne réapparaît. Couvrir un message de lot et deux opérations observées séparément. La restauration du même identifiant repart décochée.
- Retenir le premier JPEG pendant les éditions hors champ puis le libérer pendant le flux. Vérifier la première apparition et la conservation du même raster, du focus et du choix sous trafic. Dans un autre essai, changer de cadre avant la réponse retenue. L’ancien bitmap ne doit pas s’afficher dans le cadre suivant. Après focus clavier d’une case basse, cliquer dans le recouvrement et vérifier l’action du lien placé au-dessus.
- Retenir le prochain rafraîchissement du canevas après un déplacement confirmé par un autre éditeur. Un clic sur l’ancienne position ne doit pas cocher la case. Retenir ensuite le chargement puis le décodage du nouveau bitmap et vérifier que ses zones restent inactives. Retenir une copie du lien, changer de cadre et vérifier que la nouvelle copie attend la fin de la précédente.
- Faire jouer deux lecteurs. Vérifier des états différents après aller-retour, la remise à zéro sur place, le partage depuis le deuxième cadre et la révocation de lecture.
- Créer puis effacer et récupérer une case. Sur la définition récupérée, tenter un patch de libellé vide ou une liaison contradictoire. Vérifier le refus, la révision et la définition intacts. Refaire une modification de libellé valide. Répéter sur une copie de version.
- Vérifier le presse-papiers, la duplication et la réimportation JSON avec le candidat. Comparer les contrôles et les exports avant et après lecture et conserver les résultats observés.

## Consigner le retour sur image exacte

Utiliser l’image prédécesseur du [plan](plan.md#qualification-du-prédécesseur) et le manifeste calculé du candidat. Pour A08, tenir un reçu par voie · import et collage enrichis, puis reprise sur un volume synthétique partagé par les deux exécutions successives. Noter la source, le manifeste, la base de départ et les étapes observées. Vérifier la définition et une modification ordinaire à la fin de la reprise du candidat. Restaurer sur des volumes distincts pour les essais indépendants.

Si un manifeste, le candidat ou le banc manque, consigner quelle voie reste non qualifiée. Une relecture du validateur ou un démarrage avec une base vierge ne valide aucune voie de retour sur les données du candidat.
