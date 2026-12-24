# Prolonger une liaison sur le fond

Complément du [tableau collaboratif](spec.md) et du [maintien de C](connector-hold.md).
La [leçon officielle de Mural](https://learn.mural.co/lessons/connect-concepts-with-lines-and-arrows) place l’objet du même type et de même apparence en tête des suggestions.

## Critères et clarifications

- **LF1** Un membre en édition connecté glisse avec **C** ou **Connecteur** depuis un post-it, un rectangle ou une ellipse autonomes jusqu’au fond. La liaison reste en aperçu. Le premier choix reprend le type, les dimensions, le fond, le contour et la typographie globale du départ. Les autres choix permettent d’obtenir un post-it ou une forme simple. L’objet arrive vide, centré sur le point visé, sans texte, lien, étiquette, réaction ni croquis de la source.
- **LF2** Choisir **Garder libre** crée la liaison ordinaire. **Échap**, la perte du contexte ou un clic extérieur abandonnent l’aperçu sans écriture. Les choix sont accessibles par tabulation. Sur objet existant, depuis une source non éligible ou avec un ancien serveur, le geste antérieur reste disponible. Depuis le lot 70, un simple clic sur un point crée la suite sans palette, et les visiteurs ont le même parcours : voir la [fiche du lot](../018-experience-mural/lots/70-retours-septieme.md).
- **LF3** Un choix d’objet crée sa liaison attachée et sa cible dans une même action. Une seule annulation retire les deux objets. Le rétablissement reconstruit les deux avec de nouveaux identifiants. Le rejeu du même reçu ne crée aucun doublon.
- **LF4** Une modification concurrente du départ pendant le geste ou le choix rend la palette inopérante. Un changement sur un objet distinct ne bloque pas la création. Une lecture seule, une restriction des formes, une restriction de réplication, un tour privé ou une source liée ou verrouillée excluent la palette. Le service refuse toute paire périmée ou altérée, même si sa première opération crée une note autorisée.

## Plan et revue GStack

L’ajout de la cible après la création d’une liaison libre imposerait de modifier une liaison déjà visible et de gérer un échec intermédiaire. Le lot existant `op-batch-connected-shape` garantit une transaction et un seul historique. Le serveur annonce `connectorDropActions`. Sa garde contient l’identifiant du départ, la révision observée au début du geste et soit la direction existante, soit `drop` avec le point et la cible. Le service vérifie l’incarnation, les modifications et les droits, puis recalcule les deux objets. La vérification reprend celle de la duplication au glisser. Elle refuse les gestes ou rétablissements vieux de plus de 2 048 révisions. Un serveur antérieur ou un navigateur sans prise en charge des fenêtres contextuelles natives conserve le lâcher libre. Aucun changement de schéma ni de permission.

`Appui → aperçu local → choix → validation du lot → publication des deux objets`

La palette reste près du lâcher dans la zone visible. Les boutons nommés conservent le focus du canevas au pointeur pour continuer avec C. L’absence de choix ne crée rien.

## Tâches et couverture

- [x] T001 [LF1, LF3, LF4] Définir la garde et la géométrie dans `server/connected-shape.mjs`, vérifier les lots dans `server/store.mjs` et tester les refus et le rejeu dans `tests/product/atomic-lifecycle.test.mjs`.
- [x] T002 [LF1–LF4] Préparer le geste dans `src/App.tsx`, placer les choix dans `src/Canvas.tsx` et `src/ConnectorDropPalette.tsx` puis vérifier les limites du canevas et le rétablissement.
- [x] T003 [LF1–LF4] Vérifier les gestes, le clavier, les droits et la concurrence dans `tests/browser/connector-drop.spec.mjs` sur trois moteurs. Contrôler le typage et la construction.

## Convergence et recette ciblée du 14 décembre 2026

Les [tests du service](../../tests/product/atomic-lifecycle.test.mjs) couvrent le rejet sans note orpheline, le rejeu, la modification du départ même rétablie, le tour privé et les restrictions d’atelier. Les [essais du canevas](../../tests/browser/connector-drop.spec.mjs) vérifient la palette, le maintien de C, le clavier, les droits et la création sur téléphone. Sur canevas borné, une cible qui dépasserait du tableau est refusée.

La recette a reproduit puis corrigé deux écarts. Le clic qui ferme la palette pouvait créer une liaison libre derrière elle. Sur téléphone, Chromium pouvait omettre le clic juste après le glisser. Le relâchement sur le bouton d’origine permet désormais de valider le choix.

Quatre tests du service, le typage et la construction ont réussi. Les 42 passages d’intégration sur Chromium, Firefox et WebKit incluent les connecteurs existants et la reconnexion. Neuf passages supplémentaires couvrent les limites du canevas et revérifient le repli sur source verrouillée ou ancien serveur. Le glisser tactile natif a été exercé sur Chromium. Les deux autres moteurs ont utilisé un glisser souris puis un appui tactile. Le build conserve les avertissements de Vite sur la taille des fichiers et l’externalisation de `node:crypto` pour les cellules de tableau. La CI complète et les validations humaines restent à faire.

## Corrections de la revue indépendante

- [x] T004 [LF1, LF4] Après un déplacement déjà affiché avant sa confirmation, vérifier l’équivalence de la version visible et du départ confirmé au début du geste. Conserver cette référence confirmée pour rejeter les changements qui suivent.
- [x] T005 [LF2] Lorsqu’un bouton de la palette a le focus, empêcher la suppression ou la duplication de l’objet resté sélectionné et isoler les événements copier, couper et coller. Retour arrière laisse le tableau ouvert sur WebKit.

Les deux défauts ont été reproduits dans Chromium. Après correction, les six passages sur les trois moteurs, le typage et la construction ont réussi.

- [x] T006 [LF3, LF4] Quand une paire est rétablie, ne réaffecter que les liaisons qui partaient de son ancienne cible. Leur nouveau départ et la révision du lot confirmé protègent la suite de la chaîne. Deux cycles d’annulation et de rétablissement retrouvent A → B → C.
- [x] T007 [LF3, LF4] Si le canevas a rétréci, conserver le rétablissement pour un nouvel essai après agrandissement. Le service vérifie aussi la cible dans les limites courantes de la transaction et mémorise le refus du lot. Si la réduction arrive après le clic, le code `connector_drop_out_of_bounds` conserve la commande dans l’historique. Une nouvelle tentative garde le départ et sa révision, avec un nouvel identifiant de lot.

Le deuxième rétablissement bloqué et le débordement après réduction du canevas ont été reproduits dans Chromium. Le service acceptait aussi un lot devenu hors limites. Après correction, cinq tests du service, neuf passages sur les trois moteurs, le typage et la construction ont réussi.

Une seconde revue a révélé que le refus du service retirait le rétablissement de l’historique. Sur Chromium, le bouton restait désactivé après agrandissement du canevas lorsque le lot avait été retardé avant son enregistrement. Le test retient désormais le message WebSocket, réduit le canevas par l’API, libère le message puis vérifie la réussite d’un nouvel essai. Après correction, les cinq tests du service, les neuf passages ciblés sur Chromium, Firefox et WebKit, le typage et la construction ont réussi.
