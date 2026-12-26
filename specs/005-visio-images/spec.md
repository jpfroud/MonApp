# Images embarquées dans un dessin Visio

- **Branche** `005-visio-images`
- **Créée le** 3 décembre 2026
- **État** Spécification de l’incrément

Canevif importe déjà les pages de premier plan et les formes, textes et liaisons qu’il sait représenter depuis un fichier local `.vsdx`. Sur la base `2e3aeff`, les éléments visuels reconnus par l’import Visio sont des éléments de type boîte ou ligne. Une image réellement embarquée dans une page reste absente du tableau de destination.

Le parcours de référence documenté par Miro passe également par un fichier `.vsdx` et inclut le transfert des images. Lucid documente l’export dans ce format pour ses offres Individual, Team et Enterprise. La recette de cet incrément utilise deux archives synthétiques du dépôt. La compatibilité avec un export Lucidchart authentique reste à vérifier. [Aide Miro](https://help.miro.com/hc/en-us/articles/11840840023058-Import-Lucidchart-diagrams-to-Miro) · [Aide Lucid](https://help.lucid.co/hc/en-us/articles/16324571257492-Export-or-print-a-Lucid-document)

## Parcours utilisateurs et recette

### P1 — Retrouver l’image et le dessin sur le tableau

Une personne importe un dessin VSDX local contenant des objets éditables et un PNG statique embarqué. Elle voit l’image dans l’aperçu, crée le tableau, puis retrouve une image native dans le cadre correspondant, à la position et aux dimensions d’origine à l’échelle de la page. Les formes, textes, connecteurs et pages déjà reconnus sont conservés.

Critères d’acceptation indépendants

1. À partir du dessin synthétique contenant un seul PNG de 24 × 18 pixels, l’aperçu s’affiche et contient ce bitmap dans la première page de premier plan.
2. À la confirmation, le tableau créé contient les deux cadres dans leur ordre d’origine, les objets reconnus existants et exactement une image native dans le premier cadre. Sa géométrie correspond à celle du dessin à deux unités du tableau près. Son contenu se décode comme une image de 24 × 18 pixels.
3. Après rechargement du tableau, la lecture autorisée retrouve le même objet, sa géométrie et son contenu. La création ne dépend d’aucune récupération d’image sur le réseau.
4. Dans un lot, le fichier valide conserve son aperçu de première page et sa scène. Un VSDX invalide apparaît en erreur sans aperçu et bloque l’envoi du lot. Après son retrait, la création du tableau valide enregistre la même image native.

### Cas limites

- Les contrôles de l’archive s’appliquent en premier, y compris aux relations externes des pages ignorées. Dans une archive qui passe ces contrôles, une image hors des pages éligibles, supprimée ou masquée est omise avant de lire son média.
- Pour une image visible, un placement hors périmètre détectable dans la page entraîne une omission avant lecture du média. Une image déclarée dans un autre format, un PNG animé et un rapport d’image incompatible sont aussi signalés comme omis. Les autres objets sûrs restent importables.
- Une relation requise invalide, une cible manquante, une déclaration PNG contradictoire, un PNG statique pris en charge qui échoue au décodage ou un dépassement de budget bloque la préparation du fichier. En individuel, l’aperçu précédent s’efface. En lot, le fichier en erreur empêche l’envoi et les aperçus valides restent disponibles. L’erreur indique la cause sans afficher le contenu du fichier.

## Exigences

### Exigences fonctionnelles

- **FR-001.** Étendre les parcours existants d’import individuel et par lot pour interpréter le PNG statique incorporé dans un objet bitmap visible de premier niveau `Shape Type="Foreign"`. Le fichier est ciblé par la relation image explicite de la page, avec une cible interne unique et un type de contenu `image/png`. [Protocole MS-VSDX — Image](https://learn.microsoft.com/en-us/openspecs/sharepoint_protocols/ms-vsdx/c7915a6e-1cd8-4633-ad57-261c2da081ae) · [Protocole MS-VSDX — Image Part](https://learn.microsoft.com/en-us/openspecs/sharepoint_protocols/ms-vsdx/949e69ec-fcd6-4ca0-be82-c30421c1f9a0)
- **FR-002.** Conserver le cadre parent, l’empilement relatif et la géométrie à l’échelle de la page. Prendre en charge une boîte entièrement dans sa page, de largeur et hauteur positives, avec les proportions intrinsèques du bitmap à 1 % près, sans rotation, miroir, décalage d’image ou recadrage. Présenter le même objet natif dans l’aperçu de la page et dans le tableau, où il reste sélectionnable et modifiable selon les droits existants.
- **FR-003.** Conserver les protections ZIP et XML de l’import existant. Limiter l’archive à 32 Mio compressés, 64 Mio décompressés et 512 entrées. Conserver les vérifications d’intégrité, le rejet des noms en double, des cibles hors archive, des relations externes, des déclarations XML actives, des macros et des objets actifs. Autoriser la cible interne relative `../media/…` depuis une page quand sa résolution reste dans l’archive. Reconnaître la relation image standard Office par son URI exacte et conserver les relations structurelles de Visio dans leur espace de noms actuel. Charger uniquement le média résolu dans le paquet, sans accès réseau ni accès à un fichier de la machine.
- **FR-004.** Avant décodage, vérifier le PNG statique et les budgets de la chaîne d’import image. Les plafonds initiaux sont 12 Mio par partie image, 8 000 pixels par côté, 20 millions de pixels par bitmap et 60 millions de pixels par dessin en comptant chaque cible décodée une seule fois. La même cible est décodée une fois au plus. Chaque occurrence reste comptée dans les limites d’objets et dans les octets UTF-8 de la scène, y compris si son image est déjà convertie. Limiter l’URL convertie à 750 000 caractères, la scène à 14 Mio en individuel ou 6 Mio par dessin en lot, et la requête de lot à 12 Mio. La préparation ne crée aucun tableau.
- **FR-005.** Continuer de créer les tableaux par le même parcours d’import authentifié et idempotent. Aucun nouveau droit de lecture ni chemin de publication de média n’est nécessaire. Les contrôles et les tests existants de rejet des archives restent applicables.

### Données

- **Dessin source.** Archive VSDX avec les parties de page, leurs relations internes, les types de contenu et une partie image PNG.
- **Image du tableau.** Objet image avec un contenu décodable par le navigateur, une géométrie, un rang d’empilement et le cadre de la page source comme parent.

## Critères de réussite

- **SC-001.** La recette synthétique observe un PNG embarqué, une image native après la création et le même objet après rechargement. Les deux cadres et les sept objets de référence existants sont toujours présents.
- **SC-002.** La recette couvre l’omission des images masquées ou hors périmètre, le rejet des relations et PNG invalides et le contrôle des budgets. Les chemins refusés n’émettent ni requête d’import ni récupération externe. Les protections existantes sur un dessin VSDX sans image sont conservées.
- **SC-003.** Exécuter la recette du parcours et de ses refus sur Chromium, Firefox et WebKit avant de déclarer l’incrément validé.
- **SC-004.** Un lot avec un PNG valide et un fichier PNG invalide reste bloqué jusqu’au retrait du fichier invalide. Après confirmation, un seul import de la scène attendue est enregistré et l’autorisation habituelle permet de retrouver l’image.

## Hypothèses et périmètre

Le premier incrément couvre un PNG statique directement embarqué sur une page. L’animation, l’étirement, le recadrage, les effets complexes, les autres formats d’image, les images groupées ou héritées d’un maître et l’import direct depuis un compte Lucidchart sont hors périmètre. Aucune migration de données n’est attendue puisque les tableaux peuvent déjà contenir des images natives.

## Extension JPEG

- **FR-006.** Appliquer la même règle de visibilité et de placement aux JPEG directement embarqués. La relation image doit être interne et unique. Reconnaître la partie par le type OPC `image/jpeg`, y compris un Override sur une partie sans suffixe JPEG. Les suffixes `.jpg` et `.jpeg` sont équivalents, quelle que soit la casse. Une contradiction entre suffixe PNG/JPEG, déclaration OPC et en-tête bloque la préparation. Le champ `CompressionType` ne participe pas à la décision.
- **FR-007.** Prendre en charge le JPEG baseline SOF0 8 bits en un scan et le JPEG progressif SOF2 Huffman 8 bits. Les deux profils admettent une ou trois composantes et une seule trame aux dimensions fixes. Pour le progressif, les premières données peuvent porter sur une seule composante. Le CMJN, le 12 bits, le codage arithmétique, les profils non DCT et le baseline réparti sur plusieurs scans restent omis. Pour un profil admis, un marqueur ou une table invalide, une progression de scans incohérente, une enveloppe multitrames ou à dimensions variables, une troncature ou un échec de conversion bloquent le dessin. La structure du média admis est vérifiée avant qu’un rapport de boîte incompatible puisse l’écarter.
- **FR-008.** Lire l’orientation EXIF primaire, si elle existe, avant d’évaluer le rapport d’image. Les orientations 5 à 8 intervertissent la largeur et la hauteur. L’image convertie conserve l’orientation visuelle sans seconde rotation ni copie des métadonnées EXIF. Une orientation présente mais invalide ou ambiguë bloque la préparation du fichier. La position et le rang de la forme restent ceux de la page.
- **FR-009.** Appliquer les limites de FR-004 aux JPEG. Le cumul de 60 millions de pixels inclut les PNG et JPEG. Une même cible canonique n’est décodée et comptabilisée qu’une fois et chaque occurrence conserve son propre objet et coût de sérialisation.
- **FR-010.** Dans un même onglet, préparer une seule conversion native de bitmap Visio à la fois, qu’elle provienne de l’import individuel ou du lot. Une sélection en attente annulée quitte la file et ne décode aucune image. Une conversion déjà lancée conserve le créneau jusqu’au règlement du convertisseur. Son signal annule la publication de la scène, et le fichier toujours sélectionné peut ensuite être préparé. La fermeture et la réouverture d’un dialogue respectent la même file.

### Critères d’acceptation JPEG

1. Un dessin synthétique avec un JPEG asymétrique en orientation EXIF 6 présente la bonne orientation et les dimensions après conversion. L’aperçu puis le tableau rechargé contiennent l’image native dans le cadre prévu, avec la bonne position, le bon ordre et les autres objets intacts.
2. Un lot avec un JPEG compatible et un JPEG tronqué conserve l’aperçu du premier et bloque toute création jusqu’au retrait du second. Le JPEG créé est encore présent au rechargement. Une forme masquée dont le média est inutilisable est omise sans lecture du JPEG.
3. Vérifier l’orientation miroir, les incohérences, la cible répétée, les limites JPEG et PNG/JPEG cumulées, l’absence de création ou de lecture externe avant confirmation. Exécuter le parcours sur les trois moteurs avant intégration.

### Critères d’acceptation JPEG progressif

1. Un JPEG couleur progressif à dix scans, en orientation EXIF 2 puis 6, respecte la taille orientée et le placement de l’image dans l’aperçu puis au rechargement. Comparer les zones de couleur avec la tolérance de recette existante de 35 par canal. Un JPEG progressif monochrome est visible avec son rapport attendu.
2. Distinguer une source progressive réelle et admissible, une source à structure de scan tardif incohérente avec une fin d’image présente, et une source tronquée. Même au rapport de boîte incompatible, une structure tardive invalide dans le profil admis bloque la préparation avant tout décodage.
3. Vérifier les plafonds par partie, côté, bitmap, dessin et scène, le budget PNG/JPEG partagé et la répétition de la même cible. Dans un lot valide et invalide mélangé, une ligne invalide bloque la création sans retirer l’aperçu de la ligne correcte.
