# Déposer un post-it pendant une visite

Un invité autorisé à contribuer doit pouvoir choisir une couleur avant de déposer un post-it et commencer à écrire immédiatement. Le geste s’appuie sur la [palette des membres](../001-tableau-collaboratif/sticky-palette.md) et sur la [création de note décrite par Mural](https://support.mural.co/s/article/add-a-sticky-note).

## Critères et plan

- PV1. Dans une visite en écriture, **Post-it** ou la touche **N** sur le tableau ouvre la palette. Les huit couleurs de la sélection sont disponibles. La forme rectangulaire et la forme carrée utilisent les dimensions et la couleur déjà acceptées par la commande visiteur. Le [format rond](#format-rond-pour-les-contributeurs) dépend de la capacité négociée.
- PV2. Le glisser dépose la note sous le pointeur. Le clic, le toucher ou Entrée sur une couleur la placent au centre. Un clic sur le fond garde le comportement de création au point visé. La saisie s’ouvre pour une seule note. La taille initiale reprend le dernier redimensionnement confirmé pendant cette visite, sans transfert entre visites.
- PV3. Sur petit écran, la palette se place sous les commandes du haut. Elle ne masque pas les outils de navigation. Échap ferme la palette et rend le focus au canevas. Une interruption, un deuxième contact ou un relâchement sur les commandes annulent le glisser.
- PV4. La lecture seule et la suspension de l’écriture retirent la palette. L’identité de la connexion délimite le tracé et le dépôt, y compris si la connexion change avant le relâchement.
- PV5. Entre 360 et 412 pixels, les outils de contribution tiennent sur une ligne avec un sélecteur de forme natif illustré. Les actions d’un post-it, y compris le retrait, occupent une ligne à partir de 320 pixels.
- PV6. La création au-dessus d’une grille déverrouillée produit une note libre, sans insertion dans la grille. Une grille verrouillée refuse le dépôt avec un message et sans écriture.
- PV7. Un redimensionnement confirmé après l’ouverture de la palette met à jour les prochaines créations. Une forme choisie manuellement et un glisser déjà commencé restent sous le contrôle de l’invité.
- PV8. En cas de dépôt refusé, le message se ferme sans retirer la palette. À 360 et 390 pixels de large, la palette et le message sont visibles séparément.

## Réalisation

Réutiliser le composant de choix de couleur, la projection de la caméra et la taille confirmée de la visite. Conserver la validation existante dans la file de contribution et dans le serveur. Aucun nouveau droit, stockage ou type de message. Vérifier la révision, le contenu vu par le membre et la révocation avec un serveur HTTPS local et une base éphémère. Vérifier aussi que la palette des membres conserve les trois formats et les règles de grille.

- [x] PV1 et PV2 · Brancher les outils, l’aperçu et le composeur.
- [x] PV3 et PV4 · Exercer les contrôles clavier et tactile, la lecture et la révocation pendant un dépôt.
- [x] PV5 et PV6 · [Vérifier sur les trois moteurs](../../tests/browser/visitor-sticky-palette.spec.mjs) les barres, le format après confirmation de taille et les deux états de grille.

## Format rond pour les contributeurs

Complément à [US2](spec.md#us2--travailler-avec-un-membre-depuis-un-navigateur-vierge) et au [plan 015](plan.md). Le format fait partie du post-it natif. Aucun droit, historique, stockage local, service ni migration supplémentaire.

- PV9. Quand le serveur et le navigateur de la visite en écriture acceptent les ronds, la palette propose **Rond**. Déposer une couleur, activer une pastille au clavier ou cliquer sur le fond crée un seul post-it, rond de 160 × 160 par défaut. Un tracé garde deux côtés égaux. Le texte, la couleur et le format se retrouvent chez le membre, après annulation puis rétablissement et après relecture.
- PV10. Après un redimensionnement confirmé, la palette, le clic et le double-clic reprennent les dimensions et la forme de la note pendant cette visite, y compris si sa largeur et sa hauteur diffèrent. Une création ponctuelle ou un redimensionnement refusé ne remplace pas ce réglage. Une autre session repart du rectangle de 188 × 160.
- PV11. En l’absence de capacité, les deux formats historiques restent disponibles. Un rond en cours de dépôt est abandonné si la capacité ou la connexion disparaît. Ni la lecture seule, ni une portée remplacée, ni un lien retiré n’autorisent une création. Une grille verrouillée refuse le dépôt. La forme d’un objet existant ne peut pas être changée par la visite.

### Contrat et plan de vérification

Le contrat initial de création refuse `shape`. Le navigateur demande `X-MonApp-Visitor-Round-Notes: 1` lors de la lecture du tableau et de l’écriture de note. La projection de contribution répond par `roundNotes: true` et inclut cette option dans sa version. Le serveur accepte uniquement `shape: "ellipse"` sur une création `sticky` négociée. Une ancienne version peut donc encore lire les notes et employer le même historique. La forme participe à l’empreinte du reçu. Le serveur conserve ses contrôles de session, d’incarnation, de révision et de verrou.

Flux de création et de reprise

```text
Palette → canevas → file de la connexion → validation de la note → transaction
                        ↑                                            ↓
              dimensions confirmées ← reçu                projection du tableau
```

La projection initiale et les changements de géométrie réutilisent les objets existants. La capacité ne nécessite aucune requête supplémentaire par note. Un ancien serveur ignore l’en-tête et la palette omet le rond. Une perte de capacité pendant le geste ne doit jamais transformer silencieusement le rond en rectangle.

- [x] PV9 et PV11 · [Tests du contrat HTTP](../../tests/product/visitor-live.test.mjs) sur base éphémère, négociation, champs refusés, rejeu, historique, verrou, portée et révocation.
- [x] PV9 et PV10 · Brancher le dépôt et la reprise de forme après confirmation, sans transfert entre visites ni modification de la préférence des membres.
- [x] PV9 à PV11 · [Parcours HTTPS](../../tests/browser/visitor-sticky-palette.spec.mjs) sur trois moteurs, avec relecture membre, format et dimensions, repli et abandon du geste.

Vérification ciblée du 14 décembre 2026. Quatre tests produit et douze passages Playwright sur Chromium, Firefox et WebKit ont réussi pour ce complément, dont trois pour le [tracé membre](../../tests/browser/sticky-palette.spec.mjs). Le repli est exercé en retirant l’en-tête de la lecture pendant un dépôt. Après intégration, les [69 passages](../../.local/ronds-integration-ui.log) sur trois moteurs incluent le reçu différé, le retrait du format rond avec le focus clavier sur une commande, la réapparition du format et la reprise de la forme au double-clic. Les [six tests du service](../../.local/ronds-integration-produit.log) couvrent aussi les refus et la restauration.
