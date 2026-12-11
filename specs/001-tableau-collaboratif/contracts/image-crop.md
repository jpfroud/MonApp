# Recadrage réversible d’une image du tableau

## Parcours à développer

Un éditeur sélectionne une image matricielle statique. **Recadrer**, dans la barre de sélection ou le menu contextuel, montre l’image entière et le rectangle actuellement visible. Les bords, les angles et l’intérieur du rectangle servent à le redimensionner ou à le déplacer. **Maj** conserve le ratio du rectangle pendant le redimensionnement. Les quatre coordonnées restent accessibles au clavier, **Entrée** confirme et **Échap** quitte sans modifier le tableau. La confirmation garde l’identifiant, le texte alternatif, le lien et le calque de l’objet.

Le recadrage porte sur l’image normalisée conservée par Canevif lors de l’import. Rouvrir **Recadrer** permet d’agrandir la fenêtre jusqu’à cette image ou d’utiliser **Restaurer l’image entière**. L’action confirmée rejoint l’historique de la session en une seule entrée. Une annulation ou un rétablissement vérifie la version courante de l’image, du cadrage et de sa géométrie.

Le premier parcours couvre une image WebP ou PNG statique du tableau membre. Les cadrages en cercle et en lot, les médias animés et le placement de l’image sous un cadre de découpe fixe constituent des parcours distincts. [Recadrage dans Mural](https://support.mural.co/s/article/crop-an-image) · [Recadrage dans Miro](https://help.miro.com/hc/en-us/articles/16631693545490-Images-and-Icons#crop-images)

## Contrat et portabilité

- Publier le bitmap recadré et la boîte résultante dans les attributs historiques de l’objet. Les lecteurs, les versions précédentes et les exports visuels lisent la même portion. Le bitmap incorporé au SVG contient uniquement les pixels de cette portion.
- Conserver l’original normalisé et le rectangle de coupe dans une annexe privée de l’incarnation de l’objet. Limiter l’ouverture de l’original à une session membre autorisée à recadrer cet objet. Les liens visiteurs, les intégrations et les exports visuels ne reçoivent pas cette annexe. Un recadrage ordinaire laisse les versions et sauvegardes autorisées en place.
- Calculer le bitmap à partir de la source confirmée, hors de la transaction d’écriture. Borner la taille codée, le nombre de pixels, les formats, le nombre de trames et le nombre de traitements simultanés. Garder la transparence et préférer un encodage sans perte dans la limite de taille du tableau. La réédition travaille sur la même source originale.
- Confirmer le mandat, le verrouillage, l’accès à l’objet et les bornes, puis relire l’incarnation, la révision de référence, la version de l’annexe et la géométrie à l’écriture. Une écriture d’image réussie invalide l’ancienne annexe, même si une version précédente republie les mêmes octets. L’invalidation reste effective après la purge du journal. Un refus ou un rejeu conserve l’état confirmé. Une perte de droit, un remplacement ou un déplacement incompatible pendant le décodage bloque toute écriture. L’objet, l’annexe et le reçu idempotent changent ensemble.
- L’annulation et le rétablissement vérifient l’état exact attendu et donnent une nouvelle version au résultat. Le retour à une ancienne version de l’application conserve l’original si l’incarnation et sa référence sont encore valides. Une sauvegarde de la base complète conserve l’annexe valide. Les exports portables, les duplications et les instantanés dépourvus de référence privée reprennent la partie visible comme source de la nouvelle incarnation.

## Critères d’acceptation

1. Une image synthétique à quadrants colorés et transparents est recadrée à la souris puis rééditée au clavier. Un lecteur voit la même composition. Le SVG contient un bitmap dont les dimensions et les pixels correspondent à la zone retenue. Un PNG du tableau et un PDF cadré reflètent le même résultat.
2. Annuler, rétablir, recharger puis restaurer l’image entière. Le texte alternatif, le lien, le calque et l’identité restent en place. Une version antérieure lit et exporte l’image effective, puis la version courante retrouve un original encore applicable sur retour.
3. Le serveur refuse le même geste après révocation, verrouillage, remplacement concurrent ou changement de génération, et rejette une boîte hors image ou un fichier hors budget. Une réémission d’une demande confirmée retourne le reçu initial avec le même compte autorisé. Une version précédente rejette une écriture invalide sans toucher à l’original, puis réussit une écriture des mêmes octets qui l’invalide durablement, y compris après purge du journal.
4. Le traitement passe avec PNG et WebP sur Windows et dans l’image Linux amd64 exécutée avec un UID arbitraire, sans écriture sur la racine du conteneur. Le codec et ses bibliothèques natives figurent dans les preuves du paquet avant activation.
