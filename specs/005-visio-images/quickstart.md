# Recette de l’import des images Visio

Avec Node.js 24 et les navigateurs Playwright du projet installés, lancer ces commandes PowerShell depuis la racine du worktree.

```powershell
pnpm run check
pnpm run build
node --test tests/product/visio-image-budgets.test.mjs
$env:CANEVIF_ALL_BROWSERS = '1'
pnpm exec playwright test tests/browser/visio-import.spec.mjs tests/browser/board-batch-import.spec.mjs tests/browser/powerpoint-import.spec.mjs --project=chromium --project=firefox --project=webkit --workers=1 --retries=0
```

- **Import individuel.** Vérifier que le PNG synthétique de 24 × 18 pixels figure dans l’aperçu SVG et dans le tableau rechargé avec le cadre, la position, les dimensions et le rang attendus. Vérifier également l’aperçu d’un PNG entrelacé Adam7 avec deux blocs IDAT et déclaré directement dans une partie OPC. Les objets de référence et les formes éditables restent présents.
- **Omissions.** Une image masquée dont le média est inutilisable est ignorée sans empêcher l’import du dessin. Une image visible au rapport incompatible et un PNG animé sont signalés comme omis.
- **Refus.** Utiliser les cas de relation externe existants et des variantes pour une relation image sous le mauvais espace de noms, une cible absente, un contenu contradictoire et un PNG statique invalide. Vérifier la disparition de l’aperçu précédent, la désactivation de la création, l’absence d’envoi et l’absence de récupération externe. Vérifier les bornes par côté et cumulées, notamment à cible unique répétée et scènes au-dessus de leur plafond, avec des limites réduites dans des tests isolés quand possible.
- **Import par lot.** Étendre le parcours PDF et Visio existant avec le bitmap valide et un fichier Visio invalide simultanément. Vérifier l’aperçu première page du fichier valide et l’absence d’aperçu pour la ligne invalide. Avant retrait de cette ligne, vérifier la désactivation de l’envoi et l’absence de requête de création. Après retrait, vérifier la création, la reprise avec le reçu existant et l’image sauvegardée dans le tableau Visio.
- **JPEG.** Vérifier les quatre zones de couleur et les dimensions après conversion des cas miroir et rotation EXIF. Vérifier la réouverture du tableau, les JPEG progressifs à une et trois composantes, l’omission des placements et profils incompatibles, ainsi que les erreurs de structure, de troncature et de type. Le lot contenant le JPEG tronqué doit rester bloqué jusqu’au retrait de cette ligne. Le test Node couvre les plafonds PNG et JPEG cumulés, la cible répétée et la validation avant décodage.

Conserver les rapports par moteur. La recette repose sur des fichiers synthétiques du dépôt.

- **Progressif.** Vérifier les sorties couleur orientées, le rendu monochrome et l’aperçu du lot avec un JPEG progressif légitime et un JPEG dont le dernier scan est incohérent. Conserver séparément le contrôle structurel avec un marqueur de fin présent, la troncature et le budget. Suivre la [mesure de mémoire native](plan.md#incrément-progressif) en plage isolée avant intégration.

- **Conversions concurrentes.** Garder la première promesse de conversion en suspens, fermer l’individuel et ouvrir le lot pour un second dessin. Vérifier la préparation en attente, puis un seul aperçu après libération et aucune écriture. Le témoin Node contrôle aussi l’annulation du candidat en file et le transfert après échec. La recette de mesure rejoue le remplacement sur le même build, avec le pic de mémoire privée attribuable et les intervalles des deux promesses.
