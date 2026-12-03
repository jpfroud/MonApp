# Recette Chromium sur plusieurs postes

Le contrôleur héberge le build, le serveur de recette et la base SQLite temporaire. Les sondes ouvrent ce même tableau dans des pages Chromium qui utilisent chacune un compte distinct. Un scénario peut compléter les pages navigateur par des sessions WebSocket sur le contrôleur. Préparez Node.js, les dépendances verrouillées et le binaire Chromium Playwright sur chaque poste de recette autorisé.

## Boucle locale de chaque poste

Sur le poste de la sonde, lancez Chromium sur un port local. Ajoutez `--headed` si la recette utilise le navigateur avec affichage. `--chromium-gpu` sur la sonde sélectionne le navigateur Chromium complet avec `--enable-gpu`. Le rapport relève l’accélération que Chromium utilise pendant la recette.

```text
node scripts/browser-probe.mjs --port 4451 --output .local/probe-a.json
```

Sur le contrôleur, ouvrez une redirection locale pour piloter Chromium et une redirection inverse pour permettre au navigateur de rejoindre le tableau. Dans cet exemple, `4179` est le port du tableau commun à toutes les sondes et `4461` est propre à cette sonde sur le contrôleur.

```text
ssh -N -T -o ExitOnForwardFailure=yes -L 127.0.0.1:4461:127.0.0.1:4451 -R 127.0.0.1:4179:127.0.0.1:4179 poste-a-autorise
```

Vérifiez que les deux redirections écoutent uniquement sur `127.0.0.1`. Le serveur SSH du poste doit respecter l’adresse de liaison demandée par `-R`. Une configuration `GatewayPorts yes` peut imposer une écoute sur toutes les interfaces.

Dans `.local/recette-sondes.json`, utilisez l’adresse WebSocket écrite par la sonde en remplaçant seulement son port par celui de `-L`. Le chemin contient un jeton de pilotage de Chromium. Gardez ce fichier au même niveau de confidentialité que le fichier de la sonde. Ajoutez les autres sondes à la liste et veillez à utiliser un port local différent pour chacune.

```json
{
  "fixturePort": 4179,
  "probes": [
    {
      "name": "poste-a",
      "endpoint": "ws://127.0.0.1:4461/0123456789abcdef0123456789abcdef",
      "pages": 1
    }
  ]
}
```

## Lancer la charge et lire la preuve

Le fichier de sondes peut affecter jusqu’à 120 pages à des instances Chromium, avec 24 pages au maximum par instance. Pour un passage à 120 éditeurs navigateur, affectez 120 pages au total et répartissez-les selon la capacité mesurée des postes. Vérifiez le plan avant de démarrer. Cette commande affiche les noms des sondes, les nombres de pages et de clients protocole, et le résumé du placement déclaré. Elle ne démarre pas le banc et ne révèle pas les adresses de pilotage.

```text
node scripts/browser-load.mjs --remote-probes .local/recette-sondes.json --physical-manifest .local/placement-sondes.json --clients 120 --browsers 120 --plan-only
```

Pour le passage intégral avec saisie et rendu depuis chaque navigateur, utilisez le même fichier de sondes et la durée de référence. Vérifiez que `browserCount` et `activeBrowserEditors` valent 120, que `nodeWebSocketClients` vaut 0, que les pages atteignent leur révision cible, et que les seuils passent sur chacune. Un passage équipé de plusieurs sondes sur le même poste peut éprouver le fonctionnement du banc. La qualification physique exige les preuves des postes effectivement utilisés.

```text
node scripts/browser-load.mjs --remote-probes .local/recette-sondes.json --physical-manifest .local/placement-sondes.json --ui-edits --clients 120 --browsers 120 --objects 5000 --seconds 1200 --diagnostics --output .local/recette-sondes-resultat.json
```

Le fichier de sondes fixe le nombre de pages et leur répartition. Le rapport conserve l’empreinte du build, la convergence de l’interface, les mesures de chaque navigateur et les informations Chromium par sonde. Pour le seuil d’envoi à rendu distant, il ajoute une marge calculée à partir des mesures d’horloge avant et après le test. Les fenêtres de charge utilisent les horloges monotones des pages et un départ commun.

Avec `--diagnostics`, `measurements.startup` et `browsers[].startup` détaillent l’ouverture. Les mesures du navigateur couvrent le document, les ressources d’entrée, la connexion WebSocket, le décodage du premier instantané par le témoin et le premier appel de dessin qui suit. Celles du contrôleur couvrent la navigation Playwright jusqu’au canevas visible, la connexion détectée et la disponibilité du champ de position quand les éditions sont pilotées dans l’interface. Les deux ensembles utilisent des horloges distinctes. Les phases absentes valent `null` par page et les agrégats indiquent le nombre d’échantillons. Le premier appel de dessin mesure un point du code du canevas. La vérification de l’interface et les seuils de recette restent distincts de cette mesure.

Les mesures `navigationToSessionFetch`, `navigationToCanvasFetch` et `navigationToMetadataFetch` indiquent le début de chaque requête depuis la navigation. Comparer les débuts et les durées sur la même page pour lire le recouvrement entre la vérification de session, le chargement du canevas et les métadonnées. `sessionFetch` mesure le transfert de la réponse de session. Le rapport contient les nombres et omet les adresses.

La sonde relève aussi le premier canevas visible dans la page et la disponibilité du champ attendu après le premier instantané. L’observation du DOM s’arrête au démarrage de la charge et laisse les marques absentes à `null`. Le contrôleur mesure séparément la création et la configuration du contexte ainsi que la création de la page. Pour des sondes distantes, `startup.correlation` rapproche les événements de la page et les attentes Playwright du contrôleur avec le décalage d’horloge relevé avant la charge. Une durée négative indique que le contrôleur a lancé son attente avant l’événement observé dans la page. L’incertitude accompagne ces écarts. La calibration s’effectue après l’ouverture et donne une estimation pour cette phase. Le seuil d’ouverture reste calculé sur la mesure de bout en bout du contrôleur.

`scenario.gestures` décrit les créneaux de gestes de 10 ms alignés sur le départ commun, puis suivis avec l’horloge monotone de chaque page. Un réveil tardif permet d’émettre au plus le créneau courant. Les champs `activity.gestureSlots` et `browsers[*].gestureSlots` indiquent les créneaux prévus, émis et sautés sur l’ensemble de la fenêtre. Chaque page indique aussi les indices du premier et du dernier créneau émis à partir de zéro, les créneaux sautés en fin de fenêtre et le nombre de gestes émis dans chaque phase de panoramique ou de zoom. Les indices valent `null` en l’absence de geste. Appliquez les seuils de rendu et d’intégrité habituels.

Le rapport relève le moteur actif, le compositeur et les périphériques par sonde au départ dans `browserTopology.instances` et à la fin dans `rendererAfterLoad`, dans le même ordre. Comparez les deux relevés pour repérer un basculement pendant la mesure.

Pour relier le rapport à la répartition déclarée, ajoutez `--physical-manifest .local/placement-sondes.json` à la commande. Utilisez un alias de poste non secret, identique pour toutes les sondes du même poste, et une entrée pour chaque nom de sonde du fichier de connexion. Conservez le manifeste avec les éléments de vérification de la configuration graphique, du mode d’affichage et de la liaison de recette.

```json
{
  "version": 1,
  "placements": [{ "probe": "poste-a", "host": "hote-01" }]
}
```

`browserTopology.physicalPlacementManifest` contient le SHA-256 exact du fichier et le nombre de postes déclarés, ou vaut `null` si le manifeste manque. Même avec un manifeste, `physicalPlacementVerified` reste `false` et `hostCount` reste `null` tant que ce rapport est lu seul. La recette de déploiement doit vérifier les affectations et la réalité du nombre de postes. Arrêtez les sondes et les redirections SSH à la fin de la recette.

## Comparer les modes de rendu sur un poste Windows

Exécutez les deux bras l’un après l’autre, avec le même build figé et le poste libéré des autres charges. Le second utilise le canal Chromium complet et demande l’autodétection du GPU. L’option `--enable-gpu` permet à Chromium de choisir le pilote en mode sans interface. [Modes Chromium Playwright](https://playwright.dev/docs/browsers#chromium-new-headless-mode) · [GPU et Chromium Headless](https://chromium.googlesource.com/chromium/src.git/+/main/docs/gpu/using-gpu-hardware-in-headless-chrome.md)

```text
node scripts/browser-load.mjs --dist "chemin/vers/dist-fige" --ui-edits --clients 120 --browsers 12 --objects 5000 --seconds 30 --diagnostics --output .local/recette-rendu-shell.json
node scripts/browser-load.mjs --dist "chemin/vers/dist-fige" --ui-edits --clients 120 --browsers 12 --objects 5000 --seconds 30 --diagnostics --chromium-gpu --output .local/recette-rendu-gpu.json
```

Le champ `scenario.chromiumLaunch` décrit le mode demandé. Comparez le moteur de rendu actif, les identifiants de périphériques et les statuts du compositeur, de la rastérisation, de Canvas 2D et de WebGL. Pour le second bras, `rendererAfterLoad` permet de rechercher un changement pendant la charge. La liste des adaptateurs Windows décrit le matériel présent. La preuve de son utilisation repose sur le moteur de rendu actif et les fonctionnalités accélérées vues par Chromium. Un moteur SwiftShader, WARP ou Microsoft Basic Render Driver indique un chemin logiciel. [DevTools Protocol SystemInfo](https://chromedevtools.github.io/devtools-protocol/tot/SystemInfo/) · [Statuts GPU dans Chromium](https://chromium.googlesource.com/chromium/src/+/main/content/browser/gpu/compositor_util.cc)

Les deux bras comparent les configurations complètes du navigateur, dont le passage de Headless Shell au Chromium complet. Pour isoler l’effet du seul GPU, utilisez le même binaire Chromium complet dans les deux bras, avec les mêmes réglages et un seul changement entre `--enable-gpu` et `--disable-gpu`. Le nombre de pages et le seuil restent identiques. La recette sur des postes physiques distincts conserve ses propres preuves.

Pour une comparaison isolée, exécutez les quatre passages A–B–B–A sur le poste libéré, avec le même build et serveur figés, 120 éditeurs, 12 pages, 5 000 objets et le même placement. Réservez les traces du compositeur à un passage distinct. Vérifiez le GPU au début et à la fin, puis comparez les créneaux effectivement émis par page et par phase, la couverture de fin et les plages de caméra dans `diagnostics.view`. Si les volumes de gestes délivrés diffèrent, conservez les mesures comme diagnostics de chaque condition et écartez la paire de la comparaison à charge égale. Les rapports anciens dépourvus de ces compteurs laissent ces volumes indéterminés. Lisez la convergence et la réception WebSocket séparément de la cadence rAF et des redessins du canevas. La qualification à l’écran et sur plusieurs postes physiques exige ses propres mesures.

## Comparer le travail du canevas à caméra fixe

Utilisez le même banc, le même serveur figé et les mêmes options dans les deux bras. Le chemin `--dist` sélectionne les fichiers statiques de chaque candidat. Contrôlez leurs empreintes dans `build` et l’égalité de `scenario.benchmarkScriptSha256`. Pour un second passage par bras, inversez l’ordre et donnez un nom propre à chaque rapport.

```text
node scripts/browser-load.mjs --dist "chemin/vers/dist-reference" --ui-edits --clients 120 --browsers 12 --objects 5000 --seconds 30 --diagnostics --stationary-camera --output .local/recette-camera-fixe-reference.json
node scripts/browser-load.mjs --dist "chemin/vers/dist-candidat" --ui-edits --clients 120 --browsers 12 --objects 5000 --seconds 30 --diagnostics --stationary-camera --output .local/recette-camera-fixe-candidat.json
```

Le diagnostic maintient la vue initiale et conserve les cadences d’édition et de présence. Vérifiez les créneaux de gestes prévus et émis à zéro ainsi que les plages `diagnostics.view` constantes sur chaque page. Les intervalles du canevas restent mesurés. `scenario.thresholdsNotApplicable` désigne les deux contrôles réservés au scénario avec gestes, `canvasIntervals` et `inputToDraw`. Les seuils d’intégrité et de convergence, de rendu distant et d’ouverture du tableau s’appliquent à la caméra fixe. Pour qualifier les panoramiques, le zoom ou la présentation sur plusieurs postes physiques, exécutez les recettes correspondantes.

Les compteurs suivants figurent dans `measurements.diagnostics` pour toutes les pages, puis dans `browsers[*].diagnostics` pour chaque page.

- `mainCanvasClears` compte les effacements complets, partiels, vides et les transformations hors mesure. `meanFraction` et `p95Fraction` décrivent la fraction du canevas principal couverte par chaque requête `clearRect`, après transformation dans les pixels du canevas et intersection avec sa surface. La mesure géométrique s’arrête à cette intersection et reste indépendante du chemin de découpe et de la rastérisation.
- `mainCanvasDrawImagesPerScene` compte les appels `drawImage` sur le canevas principal par callback rAF comportant un effacement de scène. Les scènes à zéro appel participent à la moyenne et au p95. Les mesures globales réunissent tous les échantillons de chaque page.

Les crochets des diagnostics ajoutent du travail JavaScript à chaque effacement et appel d’image observé. Comparez des bras instrumentés par le même script. Utilisez le scénario habituel pour les seuils de cadence avec interaction.

Pour isoler un geste sur le même gel, exécutez en série la caméra fixe, un passage `--gesture-mode pan` et un passage `--gesture-mode zoom`. Les deux derniers alternent les directions toutes les 1,5 seconde et gardent les mêmes cadences d’édition et de présence. Vérifiez les gestes réellement émis et les étendues de caméra par page. Résumer séparément ces mesures et celles du scénario qui alterne panoramique et zoom. Les horodatages rAF, les appels du canevas et la présentation effective sur écran mesurent des étapes différentes.

## Dessin des tuiles dans la fenêtre visible

Le test compare deux distributions dont seule la sélection des tuiles à dessiner varie. Les captures logicielles d’abord comparées à build identique, puis en A/B, sont strictement égales sur les deux fonds, y compris pendant les déplacements, le zoom, le redimensionnement et une mise à jour distante. Les deux séries suppriment respectivement 173 et 185 appels sur 630. Les premiers contrôles GPU A/A et A/B varient tous deux d’au plus quinze pixels sur quatre poses, avec un écart maximal d’une unité par canal. [Contrôle logiciel](../../.local/preuve-pixels-cull-4f1c0dbe-reprise-software-aa.json) · [Comparaison logicielle](../../.local/preuve-pixels-cull-4f1c0dbe-reprise-software-ab.json) · [Contrôle GPU](../../.local/preuve-pixels-cull-4f1c0dbe-aa.json) · [Comparaison GPU](../../.local/preuve-pixels-cull-4f1c0dbe-ab.json)

Le banc ABBA utilise douze pages Chromium accélérées, 108 éditeurs WebSocket, 5 000 objets et trente secondes de zoom sur un seul poste Windows. Le nombre moyen de dessins de tuiles par scène passe de 47,9–48,8 à 38,5–39,1. Le p95 entre dessins est de 106,1 ms sur les deux références et de 90,1–105,9 ms avec la variante. Le p95 du geste au premier dessin est de 76,1 ms sur la référence et de 72,3–75,2 ms avec la variante. Le p95 distant est de 100–102 ms. L’acquittement, la convergence et l’intégrité des brouillons passent dans les quatre essais. La mesure de fluidité sur plusieurs postes reste ouverte. [Référence 1](../../.local/recette-charge-cull-A1-12-108.json) · [Variante 1](../../.local/recette-charge-cull-B1-12-108.json) · [Variante 2](../../.local/recette-charge-cull-B2-12-108.json) · [Référence 2](../../.local/recette-charge-cull-A2-12-108.json)

À caméra fixe, la variante donne 54,1 ms entre dessins et n’efface que les zones modifiées. Avec trois instances Chromium sur le même poste, le p95 entre dessins atteint 37,5 ms, celui des gestes 35,6 ms et celui des éditions distantes 557 ms. Ces deux mesures décrivent le poste de diagnostic. [Caméra fixe](../../.local/recette-charge-cull-fixe-12-108.json) · [Trois instances](../../.local/recette-charge-cull-3-processus-12-108.json)

## Transfert des tuiles en ImageBitmap

La variante réutilise une surface de rastérisation pour transférer chaque tuile dans une ImageBitmap. Les 28 captures logicielles sont identiques octet pour octet. Les deux bras font 457 et 445 appels de dessin sur les deux fonds et la variante transfère bien les tuiles en ImageBitmap. Le contrôle de répétabilité a d’abord comparé la référence à elle-même. [Contrôle logiciel](../../.local/preuve-pixels-imagebitmap-software-aa.json) · [Comparaison logicielle](../../.local/preuve-pixels-imagebitmap-software-ab-reprise.json)

Le banc ABBA dure trente secondes par passage sur un seul poste Windows. Douze pages Chromium accélérées et 108 éditeurs WebSocket travaillent sur 5 000 objets. Les pages émettent entre 23 029 et 23 129 gestes sur les 36 000 créneaux. Les seuils d’acquittement, de rendu distant, d’ouverture et d’intégrité passent sur les quatre essais. Le p95 de cadence et celui du geste dépassent la cible sur chaque bras.

| Mesure au p95 | Référence A1 | ImageBitmap B1 | ImageBitmap B2 | Référence A2 |
| --- | ---: | ---: | ---: | ---: |
| Entre dessins | 106,0 ms | 124,6 ms | 124,5 ms | 105,4 ms |
| Geste au premier dessin | 74,7 ms | 93,1 ms | 93,6 ms | 74,6 ms |
| Édition distante au dessin | 100 ms | 117 ms | 118 ms | 102 ms |

Le build conserve les tuiles intégrées au gel `26b54b94`. Les deux passages en ImageBitmap dépassent la référence sur les trois mesures malgré le volume de gestes comparable. [Référence 1](../../.local/recette-charge-imagebitmap-A1-12-108.json) · [Variante 1](../../.local/recette-charge-imagebitmap-B1-12-108-reprise.json) · [Variante 2](../../.local/recette-charge-imagebitmap-B2-12-108-reprise.json) · [Référence 2](../../.local/recette-charge-imagebitmap-A2-12-108.json)
