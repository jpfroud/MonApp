# Tailles rapides du post-it en contribution sans compte

## Référence et périmètre

Mural documente le redimensionnement et le retour à la taille par défaut dans la barre du post-it. Canevif reprend les quatre tailles déjà disponibles aux membres et les commandes rapides de taille du texte pour les contributions sans compte. [Customize sticky notes](https://support.mural.co/s/article/Customize-sticky-notes)

## Critères d’acceptation

- **T1** – Dans **Taille du post-it**, ouverte depuis la sélection ou **Dimensions du post-it** au clic droit ou par Maj+F10, afficher **Petit**, **Moyen**, **Grand** et **Taille par défaut** en complément de la saisie manuelle. Réutiliser les dimensions de référence des membres dans la forme courante (rectangle, carré ou rond). Conserver le point d'ancrage et les autres attributs de la note. Les créations suivantes reprennent une taille confirmée pendant la même visite.
- **T2** – **Format du texte** propose **A−**, **A+** et **Auto**. Le pas est de 2 unités et la plage de réglage est de 8 à 128, comme dans la barre membre. À partir du mode automatique, le pas utilise la taille réellement calculée du libellé, y compris les styles enrichis. **Auto** retire la taille explicite et retrouve l'ajustement à la surface disponible. Le contenu, les plages de formatage et les autres styles gardent leurs propres valeurs.
- **T3** – Les réglages s'ouvrent au clavier et au toucher, restent bornés dans le panneau, respectent les focus existants et se ferment avec Échap. Les ouvertures, fermetures et choix de valeurs déjà actives n'écrivent pas dans le tableau.
- **T4** – Seuls les post-it autonomes publiés qu'un visiteur est autorisé à redimensionner ou à formater proposent le réglage correspondant. La géométrie et la forme observées à l'ouverture servent de garde locale pour les dimensions. Une lecture concurrente devenue visible exige de fermer puis rouvrir le réglage. Les demandes déjà envoyées sont protégées par la comparaison des valeurs et de l'incarnation. Chaque étape confirmée utilise l'historique visiteur et peut être annulée ou rétablie. Une autre modification concurrente du même champ est préservée.

## Compatibilité et données

Aucune modification de schéma SQLite, d'API, d'historique ou de capacité. Les dimensions réutilisent `noteResize` avec le quadruplet attendu et le quadruplet désiré. Les réglages de texte utilisent `noteTextStyle` avec le champ `fontSize` et sa valeur explicite précédente, éventuellement `null`. Les anciens serveurs reconnaissent les commandes déjà existantes. Si une capacité manque, l'entrée correspondante reste masquée. Les droits, les gardes de génération et de portée, et la confirmation de la taille utilisée à la création restent dans `useVisitorNotes`.

Restent à cadrer les étiquettes, la bordure et le changement de silhouette d'un post-it existant. Dans `server/visitor-note-history.mjs`, les douze générations d'historique sont déjà utilisées. `affectedField` refuse une opération d'un champ inconnu, y compris au moment d’annuler une opération persistée. Une nouvelle famille d'écritures demande une génération d'historique supplémentaire et la transition du schéma strict, avec une capacité négociée. Publier d'abord un exécutable de transition qui sait reconnaître la nouvelle génération, puis activer l'écriture après retrait des versions antérieures. Le retour doit conserver la lecture et la récupération des actions confirmées.

## Qualification

Les scénarios HTTPS de `visitor-sticky-palette.spec.mjs` couvrent le choix rond, la taille rectangulaire au toucher, l'historique et le modèle de création confirmé, la taille du texte automatique et explicite, la géométrie concurrente du membre et un serveur sans les capacités correspondantes. Les parcours existants de menu, participation et typographie couvrent les restrictions et le maintien des contrôles manuels. Les trois moteurs Chromium, Firefox et WebKit sont requis. Les contrôles utilisent exclusivement des données synthétiques.

Recette du 21 décembre 2026. Le typage TypeScript et le build Vite passent. Les 27 passages sur les trois moteurs avec le front final et le serveur exact `a031eac` confirment les nouveaux parcours, les couleurs, la lecture seule, la remise à la taille confirmée et les barres compactes. Les 12 passages supplémentaires sur le serveur courant confirment les parcours de menu, la typographie, le redimensionnement manuel, les verrous et la révocation. Les quatre tests produit ciblés couvrent la durabilité, les droits et les conflits de géométrie ou de typographie. [Recette serveur précédent](../../.local/visitor-presets/browser-previous.log) · [Régressions](../../.local/visitor-presets/regressions.log) · [Tests produit](../../.local/visitor-presets/product.log)
