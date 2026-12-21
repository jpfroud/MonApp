# Étiquettes d’une sélection de post-it

La [documentation Miro des post-it](https://help.miro.com/hc/en-us/articles/360017572054-Sticky-notes) décrit l’ajout d’étiquettes sur une sélection multiple. Le geste Canevif doit être accessible sans ouvrir les propriétés de chaque note.

## Critères d’acceptation

- ET1. La barre d’une sélection homogène de deux à 200 post-it et son menu contextuel ouvrent les étiquettes. La liste indique combien de notes portent chaque étiquette. Ajouter une étiquette l’applique aux notes qui ne la portent pas, retirer une étiquette la retire de chacune, avec huit étiquettes maximum par note et dédoublonnage insensible à la casse. Une étiquette existante sur le tableau peut être réutilisée. Si une note est pleine et ne porte pas la nouvelle étiquette, aucune note n’est modifiée.
- ET2. Un seul annuler ou rétablir restaure les étiquettes des notes de la sélection, y compris leurs listes initialement différentes. Les changements sont visibles chez un autre membre et persistent au rechargement. Une sélection mixte, verrouillée, incomplète, liée, invisible, hors limites ou en contexte d’atelier protégé n’est pas éligible. La perte du droit, de la connexion ou de la sélection ferme le dialogue. Un rejet conserve la saisie et indique le conflit.
- ET3. Les commandes groupées sont négociées par `stickyTagBatches` dans le snapshot. Le serveur historique conserve les commandes individuelles. Aucune commande nouvelle n’est fractionnée en opérations individuelles après une bascule. L’accès et les témoins sont contrôlés dans la transaction avant toute modification. Le rejeu exact retrouve les reçus du lot. Aucun nouveau schéma ni format d’objet.

## Plan technique

Réutiliser la commande atomique de mise en forme des post-it, en ajoutant un seul mode de témoin `expectedFrameLayout.stickyTags: { observedRevision }` et le comparatif `expectedTags` existant sur chaque opération. Le lot exige une seule propriété `tags`, des identifiants distincts, même révision observée et restriction des cibles identique aux autres formats collectifs. Les tableaux d’étiquettes d’origine sont hachés dans le journal par le mécanisme existant. L’empreinte de lot empêche la réutilisation partielle d’un reçu. Les clients historiques reçoivent uniquement des mises à jour d’étiquettes ordinaires. L’annulation inverse les valeurs et le comparatif sans détacher le témoin d’incarnation.

Le message groupé d’étiquettes dispose de la limite existante de 512 Kio pour les grandes actions, afin de contenir 200 listes de valeurs Unicode avant et après modification. Les limites des autres actions groupées restent inchangées.

Le dialogue suit la sélection et utilise le rendu actuel confirmé de chaque note. Les commandes sont en attente de confirmation avant de mettre à jour le contrôle de saisie. Dans un serveur sans capacité, le contrôle groupé est indisponible et le menu individuel continue de fonctionner. Les contrôles existants de session, classification, atelier et groupes s’appliquent aux deux sens d’une commande groupée.

Les anciennes étiquettes dépourvues de lettre ou de chiffre sont conservées lors de l’ajout ou du retrait d’une autre étiquette. Leur retrait groupé est indisponible, car l’ancienne validation interdit de les recréer à l’annulation. Le contrôle indique que leur retrait individuel reste possible.

## Tâches et vérifications

- [x] ET1 et ET2 · dialogue, barre, menu, clavier, sélection, limites et historique.
- [x] ET3 · validation du lot, atomicité, droits, conflit et repli entre versions.
- [x] Produit · refus, rejeu, absence de mutation partielle et lecture depuis un autre serveur compatible.
- [x] Navigateur · trois moteurs, ajout/retrait, réutilisation, sélection différente, annulation et refus distant.

La revue indépendante a vérifié la limite d’octets du lot, les droits et la transaction, puis construit les témoins `fe4fa00` et `b101c3d`. Les six scénarios produit spécifiques passent, dont 200 post-it aux étiquettes Unicode longues, les deux témoins historiques exacts et le rejeu après coexistence. Les 18 scénarios navigateur avec les régressions individuelles passent sur Chromium, Firefox et WebKit, y compris un petit écran, la révocation d’un droit et la disparition d’une note. Le déplacement de l’annonce de capacité vers le seul snapshot WebSocket a ensuite été validé par les 12 scénarios groupés et 24 contrôles produit, dont les six spécifiques. La qualification de l’image intermédiaire intégrée reste à effectuer.
