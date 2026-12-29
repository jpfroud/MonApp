# Lot 130 · T159 — Téléphone, clavier et lecteur d’écran : la fin

**But.** Terminer la liste laissée par le [lot 117](117-acces.md), d’après les rapports complets des enquêtes H et K. Version 1.0.6. Tout a été repris sur `173ab63d`.

## Corrigés

Chaque essai est rouge sur `173ab63d` et vert après, sauf mention.

| Points | Ce qui change | Essai |
|---|---|---|
| H29 | Ajouter, supprimer, déplacer, grouper, annuler, rétablir et tout sélectionner se disent. La connexion ne se dit que quand elle tombe, puis revient | `spoken-board`, `spoken-steps` |
| H83, H106, K40 | Un connecteur dit ce qu’il relie, un tableau dynamique son titre ; `Alt+D` finit par le dernier éditeur, jamais en mode privé | `spoken-board` |
| H46, H47 | Un visiteur parcourt les objets avec `Alt` et les flèches, et les entend. Ses raccourcis d’ordre sans crochets sont annoncés | `spoken-board` (H46) |
| H4, H5, H6, H8, H30 | Raccourcis avec Option sur Mac, claviers AZERTY et suisse, AltGr annoncé par Firefox | `spoken-board` pour Mac, touches émulées |
| H7 | `Ctrl+Alt+0` d’un clavier AZERTY : le pavé numérique marche, et c’est annoncé | sans essai |
| H71, H72 | « Précédent » prévient pendant toute saisie ; « Mes tableaux » part au premier clic, une fois le texte enregistré | `leaving-while-saving` |
| H11, H18, H19, H58, H62, H79 | Paume pendant un croquis, glisser depuis un objet verrouillé ou une branche, guide, modèles, tuiles qui défilent | `finger-rest` |
| H20, H21, H120 | Tourner l’appareil pendant une saisie garde l’éditeur, le plan ouvert et la vue d’avant | `turned-while-writing` |
| K33 | Dès 744 px de large et 600 px de haut, l’écran d’un ordinateur | `narrow-and-dark` |
| H31, H75 | Contour de sélection, crayon, ligne et connecteur clairs sur un fond foncé | `narrow-and-dark` |
| H22, H32, H76, H86, H117 | Dessiner, versions, document posé, « Réagir » et éditeur de document sur un écran étroit | `narrow-and-dark` |
| H33, H84 | Pourcentages et angles à l’anglaise en anglais | `narrow-and-dark` |
| H39, H77 | Import de Mural à 320 px, résultats de vote entre 761 et 900 px | `mural-import`, `voting` |
| H43, H51, H54, H64, H65, H87 | Titre de « Tableau introuvable », bord du champ de commentaire, phrase à zéro objet, clavier rendu, mot japonais validé (émulé) | `narrow-and-dark` |
| H85 | Accords au singulier et au pluriel | sans essai : textes seuls |
| X tenu sous Firefox | La souris immobile était crue partie : le champ de texte s’ouvrait un instant sous elle | `unasked-close`, remis avec X, 30 fois sur 30 |

## Non traités

- **H107**, le canevas sans rôle : l’enquête demande un vrai lecteur d’écran avant tout changement. Rien n’a été modifié.
- **H85**, « autres ont reçu » : la phrase n’existe plus.
- **H86** : la barre de présentation sur deux rangées à 320 px reste ainsi. La cible « Attribuer » du Kanban est portée à 24 px, sans essai.
- **H75** : la liaison neuve d’une carte mentale garde sa couleur sur un fond foncé.
- Les annonces de H29 ne couvrent pas les gestes d’un visiteur.

## Décisions prises en autonomie

| Choix | Autre option | Raison | Revenir en arrière |
|---|---|---|---|
| Écran d’ordinateur dès 744 px de large, si l’écran a au moins 600 px de haut | 744 px sans condition | Un téléphone couché garde sa barre du bas | `use-compact-board.ts` et les règles `743px` des feuilles de style |
| Sur cette tablette, un doigt parti du vide trace un cadre, comme sur une tablette couchée | Y garder le glissement de la vue | Une seule règle par disposition | `touchPans` dans `src/App.tsx` |
| L’accueil et l’administration gardent leur seuil de 839 px | Le même partout | Ces pages demandent plus de largeur | `useCompactHome` |
| Le bouton de zoom garde « 100% » en français | « 100 % » | Il est étroit, et une centaine de lignes d’essais lisent ce texte | `NavigationBar.tsx` |
| Une fois le stylet utilisé, le doigt ne trace plus dans ce croquis | Accepter les deux | La paume passait pour un trait. « Terminer » reste au doigt | `draft.pen` dans `src/Canvas.tsx` |
| Seul « Mes tableaux » attend l’enregistrement, 1,5 s au plus, et pour de simples changements | Tout départ | Un refus doit toujours pouvoir se dire | `onlySaving` dans `src/App.tsx` |

Écart avec la consigne : aucun numéro de la fiche 117 n’a été écarté ; H107 seul est laissé tel quel.

## Relectures

- Première, par `enterprise-reviewer` : un bloquant, cinq importants, huit mineurs. Le bloquant venait du lot : un texte refusé pendant le départ différé était perdu. Corrigé, avec deux essais rouges avant et verts après. Les importants sont corrigés. Mineur laissé : la dépendance de carte garde son encre sur un fond foncé.
- Seconde, sur ces corrections : aucun bloquant, deux importants et quatre mineurs, traités. Sans essai propre : une écriture freinée par le serveur (`rate_limited`) pendant le départ.

## À essayer sur un vrai appareil

- **iPhone ou Android** : écrire dans un post-it du bas, tourner l’appareil, puis toucher le vide. L’éditeur reste visible, puis la vue d’avant revient.
- **iPad tenu droit** : l’écran est celui d’un ordinateur, titre et boutons sans chevauchement.
- **iPad et stylet** : dessiner dans un post-it, la main posée sur l’écran.
- **Mac, Safari et Firefox** : `Ctrl+Option+N`, `M` et `X`, `Option+M`, `Option+=`. Les touches n’ont été qu’imitées.
- **Safari en japonais ou en chinois** : valider un mot par Entrée dans la fenêtre Actions.
- **VoiceOver ou NVDA** : ajouter, grouper, supprimer, annuler, puis `Alt+D` sur un post-it et sur un connecteur. Dire aussi si le canevas garde les flèches et les lettres (H107).

## Contrôles

- **Preuve rouge** : sur 173ab63d, les 32 essais des cinq fichiers navigateur neufs échouent, comme `voting` à 768 px et `mural-import` à 320 px. Ils passent avec le lot.
- **Suite Chromium entière** (631 fichiers, avant la fusion de la 1.0.5) : 3 509 passés, 15 échecs. Huit venaient d’essais que la 1.0.5 a accordés ou n’ont pas été revus après la fusion, deux du glissement au doigt, déjà corrigé, cinq du lot. La suite entière n’a pas été relancée ensuite.
- **Ces cinq échecs** : à 320, 390 et 430 px, des boutons du dessin étaient plus étroits qu’un doigt ; corrigé, ils font 44 px. Deux essais suivent le comportement voulu : la touche du pavé numérique dans l’aide, et le plan qui reste ouvert quand l’appareil tourne ; ce dernier vérifie toujours que le titre revient si sa zone disparaît.
- **Seize fichiers touchés par le lot**, après la fusion de 1fe58579 : 213 passés sous Chromium, 212 sous Firefox et 212 sous WebKit, un sauté sous chacun de ces deux derniers, aucun échec.
- **Suite produit entière**, après la fusion : 4 258 essais, 4 194 passés, 58 sautés, 6 échecs. Cinq sont les écarts attendus du pont. Le sixième, `tests/postgres/service/pods.test.mjs` (vingt pods), mesure une cadence du serveur, que le lot ne touche pas ; le fichier passe trois fois sur trois ensuite, cause non établie.
- `former-name` avait échoué deux fois avant la fusion, puis passé ; il passe dans cette dernière suite.
- `pnpm check`, `pnpm build` et `texts.mjs check` : bons.

## Ajout : le clavier rendu une fois le panneau redessiné

- **Cause** : après une réponse du serveur, le clavier était rendu à l’image suivante, une seule fois. Sur une machine chargée, cette image passe avant que le panneau soit redessiné : le bouton n’existe pas encore.
- **Correction** : `src/keyboard/use-focus-once-drawn.ts` rend le clavier avec le nouvel affichage lui-même. Un bouton absent ou éteint est attendu jusqu’au prochain geste. Une personne partie ailleurs pendant la réponse y reste.
- **Où** : enregistrer ou retirer une couleur personnelle (`ColorPanel.tsx`). Même motif trouvé et corrigé : lien de relecture créé, puis retiré ; participation sans compte quittée ; protection levée dans « Déverrouiller des objets ».
- **Retiré** : la même correction dans `BoardRichTextToolbar.tsx`. Ce passage attend une réponse que ses deux appelants ne donnent jamais : il ne s’exécute pas.
- **Laissé** : les autres retours « à l’image suivante » partent d’un clic ou d’une touche, que React affiche aussitôt, ou visent un élément déjà là.
- **Relecture** par `enterprise-reviewer` : aucun bloquant, deux importants, corrigés. Sur un serveur lent, `keep-focus.ts` confiait le clavier au tableau, et le bouton « + » ne le reprenait plus après « Retirer ». Et la réponse prenait le clavier à une personne partie ailleurs. Les corrections nées de cette relecture n’ont pas été relues à leur tour.
- **Essais** : `focus-once-drawn` et `facilitator-v3-release` retardent l’affichage de 150 ms. Sans la correction, ils échouent sous Chromium et Firefox ; sous WebKit, le lien de relecture et la protection levée passaient déjà. Les deux essais nés de la relecture échouent sans elle sous les trois moteurs.

## Hors du lot : une frappe coupée plus de 700 ms

- L’essai `unasked-close` « un invité écrit un commentaire quand le post-it disparaît » échoue parfois sous WebKit, sur une machine très chargée : 8 fois sur 50 avec le lot, 7 fois sur 50 sur la 1.0.5 (1fe58579).
- Cause, lue dans le journal des touches : la première touche après la suppression arrive plus de 700 ms après la précédente. `src/typing/unasked-close.ts` y voit une pause voulue, et la lettre redevient un raccourci. Une personne sur un appareil très lent peut le vivre aussi. Le délai n’est pas changé ici.

## Fusion avec les lots jusqu’au 128 (8ffd122c)

- Cinq fichiers en conflit. Sur téléphone, le clavier qui s’ouvre suit la règle du lot voisin, et l’appareil tourné celle-ci (`src/typing/use-close-up.ts`, `src/Canvas.tsx`). Le bandeau de vote laisse la place de la barre de gauche dès 744 px.
- 81 fichiers d’essais, ceux du lot et ceux des lots arrivés : 772 passés sous Chromium, 770 sous Firefox et 769 sous WebKit, deux sautés sous chacun des deux derniers. Un échec, sous WebKit : `visitor-workshop` E18, « Visite terminée » absent, passé dix fois sur dix ensuite, cause non établie.
- La suite produit entière et la suite Chromium entière n’étaient pas finies sur cette fusion au moment de l’envoi : la CI les joue.
