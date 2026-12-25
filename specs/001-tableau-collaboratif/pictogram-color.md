# Changer la couleur d’un pictogramme

> Depuis le [lot 21](../018-experience-mural/lots/21-icones.md), ces critères valent aussi pour les icônes de la bibliothèque. Le serveur redessine celles-là pour comparer leurs pixels ; il compare les masques des 81 premières seulement.

Complément du [tableau collaboratif](spec.md) et du [contrat de recadrage](contracts/image-crop.md). Le catalogue de l’éditeur reconnaît les pictogrammes locaux et fournit les variantes de couleur. Le service traite ces variantes comme des images intégrées. Il ne garantit pas la provenance des pixels du catalogue.

## Critères d’acceptation

- **PC1** Quand un membre autorisé choisit une nouvelle couleur pour une image autonome et visible du catalogue, seul `url` change. L’identité, les dimensions, le texte alternatif, le lien et le calque restent intacts. Choisir la couleur courante ne crée aucune révision.
- **PC2** Le service réserve la commande à la session membre en édition, avec la bonne portée et le droit de répliquer le contenu. Les restrictions d’images en atelier, les verrous, les copies liées, la réflexion privée, les sous-groupes et la présentation partagée empêchent le geste. Une image groupée ou rattachée à un cadre reste exclue.
- **PC3** Si l’incarnation de l’objet, sa position, ses dimensions ou son image ont changé, la demande échoue sans toucher au tableau. Le contrôle couvre la recréation de l’objet et le remplacement à octets identiques. Une annexe de recadrage conservée bloque systématiquement l’écriture, même si les pixels visibles sont ceux du catalogue.
- **PC4** Annuler et rétablir attendent la confirmation et appliquent les mêmes contrôles. Deux changements de couleur successifs restent annulables séparément. Après un déplacement local, annuler le déplacement puis la couleur restitue le pictogramme initial, sauf si un remplacement est intervenu, même à octets identiques. Un refus ne crée aucune entrée. Le rejeu d’une commande confirmée rend la révision initiale.
- **PC5** La commande exige la capacité négociée `pictogramColors=1`. Une version antérieure du service refuse la garde. Les clients actuels et antérieurs reçoivent uniquement la mise à jour ordinaire de l’URL visible.

## Plan technique et revue GStack plan-eng-review

`Sélection → op update gardée → transaction SQLite → update public → historique de session`

- Le client envoie `patch.url` et `expectedFrameLayout` avec `x`, `y`, `parentId: null` et `pictogramColor` contenant `observedRevision`, les dimensions `w` et `h` et l’URL observée. La garde exclusive est inconnue des anciens décodeurs. Les lots et la file de brouillons hors connexion restent exclus.
- Les deux URL doivent être des PNG intégrés de 192 × 192 pixels et tenir dans 64 000 caractères chacune. Le serveur compare les deux masques à ceux du catalogue et reconstitue les PNG complets avec leurs palettes. Seule la couleur d’un même motif peut changer. Il vérifie la génération, la révision d’édition persistante de l’image, la boîte et l’absence d’annexe avant toute écriture. Les opérations du tableau sans effet sur cette image peuvent progresser indépendamment.
- Le journal conserve l’empreinte de la garde. L’événement public l’omet. L’historique avance sa révision de référence après chaque changement local de couleur confirmé et après une modification de géométrie confirmée pour la même image dans la même portée. Cette dernière doit correspondre à une opération locale en attente dans un flux continu. Une écriture d’URL extérieure à cette série ou une nouvelle ouverture interrompt la série. L’historique antérieur garde sa référence pour détecter les conflits.
- La commande utilise les droits et la transaction existants. Aucune migration, dépendance, ressource distante ou interprétation de SVG. Les scénarios de refus et de reprise ciblent les menaces TM-001, TM-004, TM-009 et TM-010 du [modèle de menaces](../../docs/security/threat-model.md).

## Tâches et vérifications

- [x] PC1–PC3, PC5 · Valider et appliquer la commande membre sous garde. Tester la projection publique, les droits, le rejeu, la compatibilité et les conflits avec SQLite et plusieurs connexions.
- [x] PC1, PC4, PC5 · Raccorder la commande et l’historique aux confirmations. Vérifier le typage et le build.
- [x] PC1–PC5 · Vérifier en intégration navigateur la sélection, la couleur, les annulations successives et le refus après une édition concurrente. La revue indépendante et la CI complète restent distinctes des essais ciblés.

Sous Node.js 24 avec les dépendances verrouillées du dépôt, lancer `node --test tests/product/pictogram-color.test.mjs`, `node node_modules/typescript/bin/tsc --noEmit` et `node node_modules/vite/bin/vite.js build`. Pour le témoin de compatibilité, définir `CANEVIF_PICTOGRAM_PREVIOUS_SERVER` avec le chemin absolu de `server/index.mjs` de la version antérieure.

Le 14 décembre 2026, les [onze essais de commande et d’historique](../../tests/product/pictogram-color.test.mjs) et les dix régressions sur le recadrage et les dimensions passent sous Node.js 24.22.3 avec le serveur antérieur `3a7d6f0`. Le test de la double annulation reproduisait le refus avant correction. Il vérifie maintenant le retour à l’image initiale et le refus après un remplacement distant à octets identiques pendant le déplacement. La comparaison couvre aussi la session expirée, un PNG invalide, une image masquée ou groupée et le maintien du texte alternatif modifié en parallèle. TypeScript et Vite réussissent. Vite signale l’externalisation de `node:crypto` pour le navigateur et des fichiers de plus de 500 ko après minification.

Les [parcours en navigateur](../../tests/browser/pictogram-picker.spec.mjs) couvrent les trois moteurs, le téléphone, les annulations successives, la perte de droits, l’image remplacée et le choix d’un autre éditeur pendant un appui. Les [contrôles du catalogue](../../tests/browser/pictograms-catalog.spec.mjs) vérifient également les pixels et l’export. La revue a conduit à retirer les contrôles périmés et à isoler les commandes de suppression et de presse-papiers dans les palettes.
