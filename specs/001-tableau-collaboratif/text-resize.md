# Poignées des paragraphes et titres

Ce complément du [tableau collaboratif](spec.md) reprend le [redimensionnement des textes de Mural](https://support.mural.co/s/article/add-text-to-your-canvas). Un membre en édition veut élargir une ligne sans modifier sa police ou agrandir un titre d’un seul geste.

## Critères d’acceptation

- **PT1** Pour un texte autonome sélectionné seul, le membre voit quatre coins et deux prises latérales. Survol et glissement indiquent la direction, même après rotation. Un côté règle la largeur en maintenant le côté opposé, la hauteur et la police. Le texte revient à la ligne dans son nouveau cadre.
- **PT2** Le déplacement d’un coin agrandit ou réduit dans la même proportion la boîte et la taille effective du texte. Le coin opposé reste fixe. L’aperçu affiche le résultat qui sera enregistré. Le contenu, les enrichissements, l’angle et les autres attributs restent inchangés.
- **PT3** Échap, l’annulation du pointeur et un simple clic laissent le texte intact. Un geste validé produit une seule opération. Annuler puis rétablir restaure exactement les positions, les dimensions et la taille, même lorsqu’elle était implicite.
- **PT4** Un lecteur ou une sélection verrouillée ne peut pas commencer le geste. Une modification concurrente de la géométrie ou de la police, un verrouillage ou un remplacement invalident l’écriture périmée, y compris à l’annulation. Le parcours des invités et les autres types d’objets ne changent pas.
- **PT5** Après un geste, les poignées du texte restent indisponibles jusqu’à la confirmation de son écriture. Si le membre tente un nouveau geste avant cet accusé, le curseur et un message indiquent l’attente. Les poignées réapparaissent sur les dimensions confirmées. Si le membre saisit une taille dans Propriétés pendant cette attente, un refus restaure la valeur affichée et signale que la confirmation est en cours.
- **PT6** Pour un paragraphe sans taille explicite, élargir le texte puis régler sa taille dans Propriétés produit deux étapes. La première annulation rétablit l’absence de taille explicite. La seconde retrouve la largeur initiale. Un réglage distant explicite à 23 unités reste distinct de l’état implicite.
- **PT7** Un paragraphe enrichi de 240 × 67 unités contenant « A » et « B » sur deux lignes conserve ses deux lignes à l’écran quand un coin réduit sa taille de moitié au zoom de 100 %. La marge suit la taille du texte pendant le geste, après rechargement, en édition et dans les exports du canevas. Un titre enrichi existant de 240 × 86 unités à la taille 30 en gras conserve aussi ses deux lignes à l’ouverture et à 50 %. La marge ne dépasse jamais les deux unités d’origine.

## Clarifications

La sélection autonome suit les exclusions de la rotation des textes, y compris les groupes, les cadres et les copies liées. En l’absence de taille explicite, le paragraphe se lit à 23 unités. Le titre standard commence à 30. Un redimensionnement par un coin respecte les bornes usuelles de la police de 8 à 128, sans arrondir la position. La boîte ne se retourne pas si le pointeur franchit l’ancrage. La limite du canevas sert à la navigation. Les coordonnées restent dans les bornes des objets. Les formats importés hors plage peuvent revenir vers la plage sans saut au début du geste. L’outil de création, le réglage collectif et la commande de rotation conservent leurs propres parcours.

## Plan et revue technique

- Reprendre le contour de sélection et les curseurs existants. Les côtés se distinguent par leur position au milieu des bords. À faible zoom, privilégier la prise visible la plus proche. La projection dans le repère du texte fixe le bord ou le coin opposé. Une même fonction calcule l’aperçu et le résultat à partir de la boîte de départ. Le coût reste constant par événement.
- Une simple comparaison au relâchement laisse passer deux écritures en vol. Ajouter une comparaison facultative `expectedFrameLayout.textResize` au contrat d’écriture unitaire membre. Elle décrit la révision observée, la largeur, la hauteur, la police explicite ou absente et la rotation observée. Le serveur compare également la position, la génération et le verrou avant d’écrire. Il ne reçoit ni contenu ni plages de mise en forme dans cette opération. Il accepte la remise à la taille implicite d’un texte uniquement par cette opération vérifiée, y compris au retour d’un réglage manuel qui a remplacé la taille implicite. Aucun changement de stockage ni de droit.
- L’historique attend la confirmation et garde les valeurs observées pour l’aller et le retour. Le serveur annonce sa prise en charge. Un client connecté à un ancien serveur garde les gestes existants. Les nouvelles écritures ne vont pas dans la file persistante des anciens clients.
- Vérifier le calcul et le refus des conflits sur le serveur local, puis les prises, l’aperçu, le clavier et la persistance dans les navigateurs. La revue indépendante et la qualification générale suivent séparément.

## Vérification des exigences

- [x] CHK001 Les gestes de largeur et de taille définissent chacun les attributs fixes et l’ancrage, y compris avec rotation.
- [x] CHK002 La taille implicite, les bornes, le clic sans mouvement et le retour arrière ont un résultat vérifiable.
- [x] CHK003 L’écriture périmée, les objets non autonomes et le serveur antérieur sont distingués du parcours nominal.

## Tâches

- [x] T001 [PT1, PT2] Calculer l’ancrage, les limites et la projection dans `src/text-resize.ts`. Tester les directions et les rotations dans `tests/product/text-resize.test.mjs`.
- [x] T002 [PT3, PT4] Ajouter la comparaison à `server/validation.mjs`, `server/store.mjs`, `server/live.mjs` et `src/model.ts`. Vérifier les conflits et le retour à la taille implicite sur une base éphémère.
- [x] T003 [PT1–PT4] Brancher l’aperçu et les prises dans `src/Canvas.tsx`, l’historique dans `src/App.tsx` et vérifier le parcours dans `tests/browser/text-resize.spec.mjs`.

## Vérifications locales du 14 décembre 2026

Sur `04977b3`, les trois tests produit de `text-resize.test.mjs` passent. La géométrie couvre les six prises et cinq angles. Le test WebSocket contrôle les refus, le rejeu, la taille implicite et la remise à jour d’un client sans prise en charge. Les deux tests courants de `shape-rotation.test.mjs` passent aussi. Les deux essais facultatifs avec d’anciens binaires n’ont pas été exécutés faute de références configurées.

Les trois scénarios de `text-resize.spec.mjs` passent dans Chromium, Firefox et WebKit, soit neuf passages. Ils vérifient la taille réellement dessinée, le clic, l’annulation du pointeur, Échap, l’historique, les enrichissements, la rotation et le retrait des droits. En présence de deux éditeurs, le premier essai a montré que l’aperçu pouvait conserver l’ancienne taille pendant un geste. La vérification utilise désormais la scène reçue avant la mise à jour de l’index de dessin. Les trois navigateurs confirment l’interruption immédiate et la conservation de la version distante après une annulation obsolète.

TypeScript et Vite ont réussi. Vite signale des fichiers de plus de 500 ko après minification et l’externalisation de `node:crypto` depuis le module des cellules enrichies. Revue indépendante, CI complète et validations humaines restent distinctes de ces essais ciblés.

La revue a signalé un second geste possible pendant la confirmation de la largeur. L’essai PT5 reproduit un curseur de redimensionnement à tort sous Chromium. La sélection attend désormais la confirmation de la cible sans réactiver les anciens coins. L’essai retient la réponse WebSocket, vérifie le refus explicite et l’absence de seconde écriture, puis confirme le geste lorsque la réponse arrive. Il passe dans les trois navigateurs.

L’essai PT6 reproduisait une largeur de 300 au lieu de 240 après deux annulations sous Chromium. Le réglage manuel qui remplace une taille implicite utilise maintenant la comparaison de la taille et de la géométrie, avec une seule propriété modifiée. Les trois navigateurs rétablissent successivement les deux états. Le test serveur confirme qu’un autre membre qui choisit explicitement 23 rend bien l’ancienne opération obsolète.

L’essai PT7 reproduisait la disparition de « B » sous Chromium. La marge intérieure suit proportionnellement la police jusqu’à deux unités. Les titres sont enregistrés comme textes en gras. La taille de référence retenue est donc de 30 pour le texte en gras et de 23 sinon. Le calcul est partagé par le canevas, la saisie et le SVG. Le test de rendu SVG vérifie que les libellés de formes gardent leurs propres marges. La résolution des imports du test Node a été complétée pour charger le module des croquis.

Après les premiers retours de revue, les six scénarios de poignées passent sous Chromium, Firefox et WebKit, soit 18 passages. Les 19 tests produit de `text-resize.test.mjs` et de `board-svg.test.mjs` passent. La vérification TypeScript et la compilation Vite réussissent avec les avertissements Vite déjà indiqués.

La dernière revue a permis de reproduire sous Chromium deux régressions. Pendant une confirmation de largeur, une saisie refusée de 30 restait affichée à la place de 23. Le champ rétablit désormais la valeur précédente et indique pourquoi le changement a été refusé. Un titre enrichi de 240 × 86 perdait aussi sa seconde ligne dès son ouverture. Les essais PT5 à PT7 passent dans les trois navigateurs, soit 12 passages, y compris les deux lignes du titre à taille initiale et réduite. Les 20 tests produit ciblés du texte et du SVG, le typage et la compilation réussissent.

## Accès direct et volet des propriétés — 21 décembre 2026

- [x] Pour un texte autonome ou une forme native sélectionnée et modifiable, la barre de sélection propose directement la taille du libellé et les deux boutons d’ajustement. Les bornes et l’historique existants s’appliquent, y compris la taille implicite d’un paragraphe.
- [x] Pendant la confirmation d’une prise de redimensionnement de texte, les boutons et le champ direct sont indisponibles jusqu’au reçu. Le volet des propriétés conserve son contrôle de concurrence.
- [x] Le volet d’un paragraphe présente la couleur du texte et le verrou. Les autres paramètres restent accessibles dans les sections Apparence, Disposition et Liens et actions, fermées initialement.
- [x] Les essais `label-quick-size`, `paragraph-color`, `shape-quick-style` et `text-resize` passent sur Chromium, Firefox et WebKit (39 passages), dont la barre à 390 pixels et l’impossibilité d’émettre une autre modification de taille pendant le reçu. TypeScript et Vite réussissent.
