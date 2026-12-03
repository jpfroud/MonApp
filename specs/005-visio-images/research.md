# Choix techniques

## Type et emplacement de l’image

Une `Shape` de type `Foreign` avec un `ForeignData` bitmap et une relation de page image Office peut porter un PNG. Le type exact de la relation, la déclaration MIME et l’en-tête du bitmap établissent le ciblage. La déclaration d’une partie peut identifier directement le PNG. Le champ `CompressionType` est ignoré selon la spécification. [Forme image](https://learn.microsoft.com/en-us/openspecs/sharepoint_protocols/ms-vsdx/c7915a6e-1cd8-4633-ad57-261c2da081ae) · [ForeignData](https://learn.microsoft.com/en-us/openspecs/sharepoint_protocols/ms-vsdx/c5a5df0c-02e6-4e72-9042-d5766f614cf5) · [Partie image](https://learn.microsoft.com/en-us/openspecs/sharepoint_protocols/ms-vsdx/949e69ec-fcd6-4ca0-be82-c30421c1f9a0)

Appliquer les règles existantes pour les pages d’arrière-plan ou de réviseur, les formes supprimées, les calques et les sections géométriques explicitement masquées. Écarter un calque dont l’appartenance ne peut pas être déterminée. Lire la géométrie locale dans les unités internes de Visio. Pour les deux axes, reprendre le placement actuel par point d’ancrage et origine visuelle de la page, avec l’axe vertical inversé. Exiger une largeur et une hauteur positives, une boîte dans la page et des cellules d’image compatibles avec cette boîte. Les décalages d’image absents peuvent prendre la valeur zéro et les dimensions d’image absentes la dimension de la boîte. Une valeur explicitement présente mais illisible reste indéterminée. Le Canvas et le SVG préservent les proportions du bitmap, le seuil initial tolère donc au plus 1 % d’écart relatif entre le rapport de la boîte et celui du bitmap.

## Réutilisation du lecteur et du modèle natif

Réutiliser la résolution des relations internes et leurs protections. Garder le type brut en plus du type déjà reconnu afin que la branche d’image compare l’URI Office complète. Les relations structurelles de Visio continuent d’utiliser leur classification actuelle. Compter une cible par sa clé canonique de partie, quelle que soit la relation qui l’atteint.

Vérifier la signature, le bloc IHDR et le cadrage borné des blocs PNG avant le décodeur natif. La présence du bloc d’animation `acTL` signale un média hors périmètre. Chromium a accepté un PNG de recette aux données de pixels incomplètes avec `Image.decode()`. Valider donc le flux zlib de pixels avec `DecompressionStream` et sa longueur totale attendue, avec le calcul des lignes entrelacées si nécessaire. Lire le flux par blocs et compter la sortie sans la mémoriser. Convertir ensuite avec le convertisseur du tableau et revérifier l’annulation avant et après le décodage. L’objet conserve uniquement la représentation convertie dans les limites du tableau.

## Bornes initiales réversibles

- **Média.** 12 Mio par partie avant conversion et 750 000 caractères par URL générée, selon la chaîne native. Garder 8 000 pixels par côté, y compris en hauteur, et 20 millions de pixels par bitmap, comme dans l’import PowerPoint. Les plafonds propres à PowerPoint restent en place.
- **Travail de décodage.** 60 millions de pixels par dessin, soit trois images au plafond individuel. Compter chaque partie distincte qui sera décodée et réserver ses pixels avant le décodage. Le choix du cumul peut être revu à partir de mesures de recette sans changer le format de stockage.
- **Taille écrite.** 14 Mio d’objets en UTF-8 en individuel, ce qui conserve une marge sur les 16 Mio du corps HTTP. En lot, appliquer 6 Mio par dessin avant son rendu et conserver 12 Mio pour la requête complète. Compter les objets et le contenu de chaque URL répétée à chaque occurrence car le JSON ne déduplique pas les valeurs.
- **Proportions.** L’écart relatif de 1 % entre les deux rapports tolère les faibles écarts de représentation. Il peut être ajusté indépendamment du modèle d’image natif après observation d’exports admissibles.

## Profil progressif retenu

ITU-T T.81 distingue le SOF2 progressif Huffman, ses précisions et le profil progressif arithmétique. Le format retenu est l’intersection du JPEG SOF2 8 bits et des composantes prises en charge par le validateur partagé. La lecture structurelle impose l’ordre des bandes et raffinements sans décoder les coefficients. Le décodeur navigateur reste chargé de la validité des pixels. Les sorties de moteurs différents sont comparées par dimensions et zones dominantes. [ITU-T T.81, tableau B.1 et annexe G](https://www.w3.org/Graphics/JPEG/itu-t81.pdf#page=123)
