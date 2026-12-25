# Plan d’implémentation · Contrôles interactifs de prototype

- **Feature** · 011, sur la branche `codex/canevif-prototype-controles`
- **Référence fonctionnelle** · [Spécification](spec.md) et [matrice A01–A08](matrice-recette.md)
- **Données et frontières** · [Modèle de données](data-model.md)

## Synthèse

Ajouter **Case à cocher interactive** à la palette existante et utiliser le lecteur de prototype des membres pour l’essayer. La définition est un objet natif libellé et validé par les mêmes entrées qu’un autre objet du tableau. La valeur cochée est propre à l’ouverture du lecteur. Un éditeur peut créer, déplacer, renommer et retirer la définition. Un lecteur peut jouer sans droit d’écriture. Les cases décoratives, la navigation et la portée des liens partagés gardent leurs comportements.

## Contexte technique

| Sujet | Choix |
|---|---|
| Application | React, TypeScript, Canvas 2D et contrôles natifs dans le lecteur. Node.js 24 et SQLite via les opérations de tableau existantes. |
| Durée de vie des données | Le champ de définition est ajouté au JSON d’objet existant. Les choix sont conservés dans le lecteur vivant. Le schéma SQLite et les enveloppes d’API, de révisions et de lien partagé gardent leur structure. |
| Plateformes | Chromium, Firefox et WebKit. Vérifier le clavier, un écran de 390 px, le toucher et la mise en page en mouvement réduit. Le retour est qualifié avec des images Linux amd64 exactes sur des volumes synthétiques. |
| Coût d’une action | Une activation modifie un contrôle sans relancer le rendu du cadre ni contacter le serveur. Conserver la borne actuelle de 100 interactions par écran, la file de rendu et les limites de poids et de dimensions du bitmap. |
| Base relue | Les fichiers prototype et les entrées d’objet concernés sont identiques entre `5778027e9e630d0374a08c1bd4031b639593fbf5` et le prédécesseur retenu `1c845729987dc7f1139d2fec65cd8fe683225909`. |

## Vérification de la constitution

Les exigences et les cas A01–A08 rendent la tranche vérifiable. Les droits, l’annulation atomique, les exports et la synchronisation s’appuient sur les chemins établis. La frontière de données est limitée à un marqueur déclaratif. Les actions de lecture restent locales et les essais utilisent des données synthétiques. Les revues indépendantes, les contrôles CI applicables et le reçu de retour d’image sont requis pour clore l’implémentation. Les validations de promotion suivent la [constitution](../../.specify/memory/constitution.md). La conception ne crée ni dépendance ni service supplémentaire.

## Recherche et arbitrages

| Constat de la revue technique | Décision |
|---|---|
| La case de maquette existante associe un carré et un texte. Deux tests vérifient son insertion groupée, son annulation et sa portée d’atelier. Un lien de prototype vers le cadre courant possède déjà son comportement propre. [Palette](../../src/wireframe-components.ts#L37) · [Recette de maquette](../../tests/browser/wireframe-components.spec.mjs#L118) | Ajouter une entrée de palette explicite pour l’interaction. Créer un seul rectangle libellé pour cette entrée, sans dépendance de groupe obligatoire. La forme décorative et le lien préexistant gardent leur contrat. |
| Le registre de champs valide la forme et le texte séparément. `boardObjectInput` valide les invariants d’un objet complet, tandis qu’une opération `update` construit un patch partiel. Les archives de versions peuvent rejoindre le constructeur de tableau en passant par des objets déjà sérialisés. [Validation](../../server/validation.mjs#L82) · [Archive](../../server/store.mjs#L1206) | Valider le marqueur à la création, interdire son ajout par patch et valider l’objet fusionné lors d’une modification pertinente. Réutiliser la vérification sémantique du contrôle dans l’entrée d’archive avant la création du tableau. |
| Une mise à jour des objets produit aujourd’hui un nouveau travail de rendu, avec parfois la même clé de navigation. Un rendu plus ancien peut alors passer le contrôle de cette clé. Les messages `op` et `ops` appliquent déjà chaque création et suppression dans l’ordre des révisions. [File de rendu](../../src/PrototypePlayer.tsx#L30) · [Synchronisation](../../src/App.tsx#L3411) | Séparer l’identité du travail de rendu de celle de la visite. Garder la synchronisation du tableau comme source des incarnations observées, y compris si un lot recrée le même identifiant avant le prochain rendu React. |
| Les images prédécesseurs utilisent un validateur fermé aux champs inconnus. Le chemin de restauration complète d’une version passe par une copie et le chemin de récupération d’un objet effacé repasse par `boardObjectInput`. [Restauration](../../server/versions.mjs#L344) · [Suppression récupérée](../../server/store.mjs#L3492) | Traiter les anciens fichiers, l’entrée d’un fichier enrichi et le redémarrage sur le même volume comme trois preuves distinctes. Qualifier les opérations réellement prises en charge sur le prédécesseur exécuté. |

## Organisation du changement

| Couche | Fichiers et limites |
|---|---|
| Définition, autorisation et persistance | [Types objets](../../src/model.ts), [validation partagée](../../server/validation.mjs), [déclaration TypeScript](../../server/validation.d.mts), [liens de prototype](../../server/prototype-targets.mjs) et [transactions](../../server/store.mjs). |
| Création et cycle de vie | [Palette](../../src/wireframe-components.ts) et [point d’entrée d’édition](../../src/App.tsx#L4788). Réutiliser l’insertion atomique avec la portée d’atelier et l’annulation existantes. |
| Lecture | [Projection de géométrie](../../src/prototype-layout.ts), [lecteur](../../src/PrototypePlayer.tsx) et [styles](../../src/prototype-player.css). Deux types d’interaction fermés, avec les mêmes bornes, le même ordre de couche et la même attribution aux cadres. |
| Preuves | [Layout](../../tests/product/prototype-layout.test.mjs), [droits et versions](../../tests/product/prototype-runtime.test.mjs), [lecteur navigateur](../../tests/browser/prototype.spec.mjs) et [recette palette](../../tests/browser/wireframe-components.spec.mjs). |

### 1 · Définition, autorisation et archives

1. Créer la case depuis l’entrée de palette interactive. Le rectangle porte son libellé visible dans le champ texte déjà éditable. Le marqueur est propre à la définition de l’objet et reste fixe pendant sa vie. Placer et supprimer la définition par les opérations ordinaires et conserver les restrictions de cadre d’atelier.
2. Valider le marqueur conjointement au type, à la forme, au libellé et à l’absence de destination de prototype. Réutiliser le même prédicat pur côté navigateur et côté serveur sans importer le module qui dépend déjà de la validation. Le code de lecture ne donne aucun comportement aux valeurs non reconnues.
3. En mise à jour, refuser les tentatives de changer le marqueur. Valider l’objet final quand une modification atteint le libellé, la forme ou une autre propriété de l’invariant. Une case verrouillée ne peut pas être renommée, y compris par un patch de texte sans comparaison. L’édition d’objet reste soumise au rôle, au verrouillage, aux copies synchronisées et aux gardes de cadre existants. La liaison de prototype existante conserve sa comparaison d’écran. [Écriture actuelle](../../server/store.mjs#L867)
4. Contrôler tous les objets d’un import ou d’une archive restaurée avant de créer le tableau de destination. Les chemins de copie et de presse-papiers conservent le marqueur à travers leur normalisation. Dans les lots d’opérations, conserver le tri qui installe les cadres avant leurs enfants et l’annulation atomique. La copie d’archive valide ensemble les relations et respecte l’ordre nominal des objets. La case n’ajoute aucune référence à ordonner. Le retour d’un objet supprimé repasse par sa définition complète. Le retour d’une version ouvre une copie indépendante. [Copie locale](../../src/clipboard.ts#L77) · [Restauration de version](../../server/versions.mjs#L344)

### 2 · Géométrie, interaction et accessibilité

1. Projeter les destinations et cases vers une liste discriminée. Conserver le filtre de visibilité, la géométrie, l’attribution des cadres imbriqués et l’ordre des couches. Une case utilise le même rectangle relatif au rendu que les liens existants.
2. Poser un véritable contrôle de case à cocher sur la scène. Un événement de changement actualise le choix local une fois. Le style indique les deux états et le focus visible et reste utilisable au toucher et en mouvement réduit. Le nom accessible provient du libellé visible. Le lecteur garde ses raccourcis de navigation et reste utilisable avec la fermeture native du dialogue. Donner accès aux cases trop petites pour un toucher fiable dans la liste d’interactions de l’écran, en liant toute représentation à la même valeur.
3. Garder les choix hors des objets, des paramètres de dessin et du cache de bitmap. Le raster éclaire la même géométrie que les interactions. La fermeture, l’accès perdu et une nouvelle ouverture libèrent l’état. Le partage copie uniquement le cadre demandé. [Entrée du lecteur](../../src/App.tsx#L7047) · [Accès perdu](../../src/App.tsx#L6470)

### 3 · Ordre des révisions et rendu

1. Attacher le bitmap et ses zones à la même scène de rendu. Conserver l’image pendant une mise à jour du même cadre et des mêmes bornes, puis vérifier chaque zone par rapport à la projection courante, y compris son incarnation et l’ordre des zones qui la recouvrent. Une autre visite, une autre incarnation de cadre ou de nouvelles bornes invalident le travail précédent. Le rendu avance à échéance fixe et réutilise le cadrage d’export pour écarter les éditions hors cadre dont aucun objet dépend. Révoquer les URL remplacées par le nettoyage existant.
2. Conserver dans la session de lecture les états des cases dont l’incarnation reste valide. Publier ensemble la scène et l’incarnation après la livraison confirmée qui crée ou retire un cadre ou une case. Une suppression suivie de la recréation dans le même lot invalide l’ancien état, même si une seule scène finale est dessinée ou que le prochain dessin est retardé. Une capture de remplacement sans continuité démontrée repart d’un nouvel état conservateur. Un déplacement ou renommage confirmé sans retrait conserve le choix. [Application des opérations](../../src/App.tsx#L3249)
3. Donner à **Recommencer** le même effet sur le premier écran lorsqu’au moins une case reste cochée. La commande efface les choix et la pile de navigation. Un clic sur la case ne produit ni révision ni événement de navigation et conserve le focus du contrôle.

## Validation et exécution prévues

| Preuve | Témoin à ajouter ou à étendre |
|---|---|
| A01, A02 · Création et lecture | Test de projection de rectangles, opacité, cadre imbriqué, recouvrement, ordre et limite partagée. Recette navigateur création par palette et édition du libellé, souris, Tab puis Espace sans déplacement du tableau, toucher en format 390 px, focus et indicateur visible. Contrôle du lien de navigation et de la case décorative. |
| A03, A04 · Isolation et reset | Deux lecteurs en même temps avec des valeurs opposées. Capturer révision, objets et historique à deux bornes et observer zéro commande d’édition lors du jeu. Prouver l’aller-retour, le partage depuis le deuxième écran, la remise à zéro sur le premier écran et la nouvelle ouverture. |
| A05, A06 · Droits et courses | Refuser un ajout ou renommage par un lecteur et un renommage sans comparaison sur une case verrouillée. Révoquer le lecteur déjà ouvert. Dans un test de rendu contrôlé, laisser finir l’ancien travail après la demande de la nouvelle scène et vérifier l’absence de son contrôle. Supprimer puis restaurer le même identifiant, en réception ordonnée et en lot, entre deux scènes. |
| A07 · Sélection, import et versions | Valider le marqueur, le type, la forme, le libellé et l’exclusion du lien. Un libellé qui ressemble à une balise reste du texte. Refuser un lot ou une archive invalides sans révision ni nouveau tableau partiel. Prouver le collage, la duplication, le cycle JSON, la récupération après suppression et la restauration de version. Les copies conservent les repères valides et démarrent décochées. Comparer les contrôles exportés à définition identique. |
| A08 · Reprise | Exécuter les deux voies de compatibilité décrites ci-dessous en isolant les artefacts, les volumes et les preuves. |

Après écriture des tests, exécuter les contrôles ci-dessous avec Node 24. Activer `CANEVIF_ALL_BROWSERS=1` dans le processus Playwright pour inclure Firefox et WebKit. Rejouer les tests des versions et des cadres concernés par la surface effectivement modifiée. Les recettes A02 et A06 doivent observer un changement que l’ancienne implémentation ne sait pas satisfaire. Construire ensuite l’image du candidat et figer les reçus de la matrice.

```text
node --test tests/product/prototype-layout.test.mjs tests/product/prototype-runtime.test.mjs tests/product/wireframe-components.test.mjs
pnpm build
pnpm exec playwright test tests/browser/prototype.spec.mjs tests/browser/prototype-stability.spec.mjs tests/browser/wireframe-components.spec.mjs
```

### Qualification du prédécesseur

Le point de retour à éprouver pour cette tranche est `1c845729987dc7f1139d2fec65cd8fe683225909`, Linux amd64, manifeste `sha256:53f363159b2511c1928af3dadded610a61cd362750a808dbbe2e319352a74e34`. `99a9878` est une préversion publiée antérieurement et `d19628a` un candidat historique. Aucun des deux ne reçoit une qualification de retour par héritage.

- **Entrée de format.** Conserver les fichiers et leurs empreintes. Soumettre au prédécesseur un JSON ancien et un JSON enrichi, puis vérifier le collage natif. La lecture de son validateur établit qu’un champ inconnu est refusé. L’état réel de l’interface et le caractère atomique du refus restent à observer sur l’image. Pour l’instant, considérer le format enrichi comme non pris en charge par le prédécesseur.
- **Retour de service.** Préparer avec le candidat une sauvegarde synthétique contenant une case, un lien ordinaire et une version. Après restauration sur un volume distinct, ouvrir le même tableau sur le prédécesseur et exercer lecture, édition autorisée d’un objet ordinaire, redémarrage et validation de l’état. Revenir au candidat sur cette même copie et comparer droits, révisions et définition. Éprouver séparément le comportement d’une copie de version et de la récupération d’un contrôle effacé. Consigner ce qui passe et les opérations refusées. Tant que ce scénario n’a pas passé sur les deux manifestes exacts, le retour sur ces données reste à qualifier.

## Conclusion de la revue technique

La tranche réutilise la palette, le contrat d’objet, le cadrage et la voie de récupération. Les deux points d’attention pour la revue indépendante sont l’objet complet après les mises à jour partielles et la concurrence entre rendu et révisions. Les tests de performance se bornent aux propriétés observables de cette interaction et aux plafonds existants. Les autres contrôles et les variantes restent ouverts dans l’inventaire. Aucun nouveau contrôle de promotion n’est déclaré acquis par le plan.

[Décisions et alternatives](research.md) · [Contrat du contrôle](contracts/prototype-controls.md) · [Exécution de la recette](quickstart.md) · [Tâches](tasks.md)
