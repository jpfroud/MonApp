# Créer une zone autour de la sélection

Extension du [regroupement dans un cadre](spec.md) et du [parcours de prise en main](https://github.com/jpfroud/MonApp/blob/544bd85a2301d912e1625ef48988d746d773a5f0/docs/project/parite-usage-mural.md). Un éditeur sélectionne des post-it, des paragraphes, des formes, des images ou des cadres libres. Au clic droit, il crée une zone parente sans déplacer ses objets. Le geste s’inspire des [zones de Mural](https://www.mural.co/blog/product-release-notes).

## Comportement attendu

- **ZP1** Au clic droit ou avec Maj + F10, proposer **Créer une zone autour de la sélection** pour au moins deux racines autonomes visibles et compatibles. Une branche déjà retenue par son cadre ne compte qu’une fois. L’action apparaît aussi dans les propriétés. Conserver les commandes de tri propres aux post-it.
- **ZP2** Demander le titre et montrer le nombre d’objets de premier niveau et les dimensions de la nouvelle zone avant de confirmer. Signaler que les cadres inclus ne seront plus des pages indépendantes du plan. Laisser annuler sans écrire.
- **ZP3** Créer un cadre libre autour des racines sans changer leurs coordonnées ni les rattachements internes. Le serveur confirme le lot en entier ou le refuse. Les autres personnes voient le même résultat. Annuler détache les racines et retire le nouveau cadre. Rétablir crée un nouveau cadre autour des mêmes racines.
- **ZP4** Conserver les limites d’imbrication et de taille (12 niveaux et 200 objets, nouveau cadre inclus). Exclure les grilles pilotées, les rotations actives, les racines groupées ou verrouillées et les opérations incompatibles avec une protection. Les cadres imbriqués ne doivent pas contourner les règles existantes. Les collages, tris et imports conservent leurs contrats.
- **ZP5** Refuser les écritures hors session ou en lecture seule, les sélections ou aperçus périmés et les conflits de branche. Un refus ne laisse aucun objet supplémentaire. Une réponse perdue permet de retrouver la confirmation initiale. Un serveur antérieur n’affiche pas cette commande.

## Plan après revue technique

Réutiliser le dialogue et les reçus du regroupement manuel. Le client et le serveur conviennent de la capacité `parentAreas` dans la connexion temps réel. Seul l’aperçu ou l’application manuelle peut indiquer `parentArea: true`, avec les champs habituels `noteIds`, `title`, `draftScope` et `requestId`. Les identifiants désignent les racines, indépendamment de leur type. L’historique s’appuie sur le reçu d’origine. Conserver les protections de la transaction et l’intégrité des anciens reçus, et protéger la structure de chaque branche dans le jeton et le reçu. Aucun transfert de données vers un autre service.

## Tâches et vérifications

- [x] ZP1 et ZP2 · Sélection effective, menu, clavier, intitulé et aperçu.
- [x] ZP3 à ZP5 · Calcul borné et contrôles du service, transaction, rejeu, historique, essais aux limites et refus.
- [x] ZP1 à ZP5 · Vérification croisée en navigateur et revue du diff intégré.

## Retours de revue

Le retrait d’un enfant avant l’aperçu produisait une zone partielle. L’aperçu compare les membres et leur géométrie à la sélection d’origine, y compris si une demande est en transit. La confirmation reste rejouable en cas de réponse perdue. Le service vérifie aussi le déroulement d’un atelier en sous-groupes ou d’une présentation avant tout nouvel enregistrement. L’annulation protège la décision d’un autre éditeur qui a exclu la zone du plan. Les propriétés conservent l’accès au regroupement spécialisé des notes et à la zone libre.

Les [tests navigateur](../../tests/browser/parent-area.spec.mjs) couvrent les deux entrées, la conservation de la hiérarchie, le lecteur dans un autre navigateur, le retrait avant aperçu et le déplacement pendant l’aperçu. Les [tests du service](../../tests/product/note-clusters.test.mjs) portent aussi sur les protections et l’historique. Les zones en grille restent gérées séparément.
