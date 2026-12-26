# Copier le texte d’une sélection

Complément de [T010](tasks.md) pour le [tableau collaboratif](spec.md). Un membre réutilise les idées du canevas dans un compte rendu ou une colonne de tableur, sans exporter un fichier ni recopier les notes à la main. Le [geste décrit par Mural](https://support.mural.co/s/article/paste-from-and-to-spreadsheets-and-documents) passe par le menu contextuel. Dans Canevif, **Copier** et Ctrl/⌘+C conservent le transfert des objets.

## Critères d’acceptation

- **CT1** Au clic droit ou avec Maj+F10, **Copier le texte** suit **Copier** dans le menu d’un post-it, d’un paragraphe, d’un titre, d’une forme native (rectangle, ellipse et silhouettes) ou de leur sélection. L’action fonctionne aussi depuis le menu de la barre de sélection. Une sélection mixte avec un autre type, masquée en partie ou sans aucun texte ne propose pas l’action.
- **CT2** Le presse-papiers contient seulement les libellés, sur une ligne chacun, y compris les blancs d’une sélection non vide. Le tri suit le haut des objets puis leur bord gauche, avec l’ordre de sélection en cas d’égalité. Les séparateurs de lignes et de cellules internes deviennent des espaces. Aucune mise en forme, adresse associée, étiquette, attribution ou donnée liée ne figure dans la copie.
- **CT3** Une apostrophe précède les débuts de formule reconnus par le filtre CSV du produit et les guillemets initiaux susceptibles de fusionner des lignes au collage. Elle peut rester visible dans un document. Voir les [précautions OWASP sur les formules de tableur](https://owasp.org/www-community/attacks/CSV_Injection). Le comportement à l’import puis à la réouverture dépend de l’application destinataire.
- **CT4** Le membre connecté doit pouvoir exporter et répliquer la sélection entière, y compris en lecture seule. La classification, le retrait d’accès, les copies liées, la réflexion privée, la présentation et les sous-groupes restent protégés. Aucun accès supplémentaire dans les vues des visiteurs ou intégrées. Un changement d’objet pendant l’ouverture du menu, une écriture en attente ou un retrait de droit empêche la remise de la sélection initiale.
- **CT5** Le succès ramène le focus et confirme la copie. Si le navigateur refuse l’écriture, un message explique le refus sans révéler le contenu. Aucun cas ne modifie les objets, la révision, la sélection ou la pile d’annulation.

## Plan et contrôle de cohérence

Le menu membre identifie la sélection visible et confirmée. Au geste, le client revalide les objets et les droits courants, applique les limites du presse-papiers existant (200 objets et 8 × 1 024² unités UTF-16), trie une copie de la liste puis écrit directement le texte. Aucun aller-retour ni lecture du presse-papiers. Après remise au navigateur, une révocation ne peut plus rappeler les données. Le tableau, son protocole et ses permissions restent inchangés.

- [x] T001 · CT2–CT3 · Tester et produire le texte littéral dans `src/clipboard.ts` avec `tests/product/board-plain-text.test.mjs`.
- [x] T002 · CT1, CT4–CT5 · Raccorder le menu et ses gardes dans `src/App.tsx`.
- [x] T003 · CT1–CT5 · Vérifier les gestes, les protections et la coexistence des deux copies dans `tests/browser/board-plain-text.spec.mjs`, puis contrôler le typage et le build ciblé.

## Vérification ciblée du 14 décembre 2026

Sous Node.js 24.22.3, le typage et le build Vite ont réussi. Les 21 tests produit des fichiers `board-plain-text`, `frame-clipboard`, `board-rich-text-clipboard`, `board-text-csv` et `table-csv` sont passés. Les cinq parcours Playwright dédiés sont passés dans Chromium, Firefox et WebKit. Cinq régressions Chromium de `canvas-context-menu.spec.mjs` couvrent aussi le retrait du droit d’édition, la navigation par initiale, le CSV, le focus et le collage natif.

Le collage réel dans un champ d’un autre onglet a été vérifié sur Chromium. Les autres contrôles de la nouvelle commande interceptent l’écriture avec des données synthétiques. Le rendu dans Word et dans les différents tableurs reste à vérifier en recette. Ces essais ciblés ne couvrent pas la CI complète ni la revue indépendante.

Si plusieurs objets produisent un texte dont la première ligne vaut exactement `Canevif/1`, la copie ajoute aussi une apostrophe au début. Le collage ne peut alors pas interpréter les lignes suivantes comme des objets natifs. La copie d’une note unique et les autres lignes restent inchangées.

Les formes natives suivent le même ordre de lecture, avec le libellé seul. Les données de forme, les liens, les marques et la rotation ne constituent pas du texte copié. Une sélection mixte de formes, textes et post-it autorisés peut être copiée en une seule action. Une forme vide conserve sa ligne quand un autre objet contient du texte. Les autres familles restent régies par leur commande de copie existante.
