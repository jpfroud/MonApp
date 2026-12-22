# Lot 04 · Première préversion de la nouvelle expérience

**But.** Donner au propriétaire une préversion à essayer sur son OpenShift. Après les lots 01, 02 et 03.

- Commencer par la fin du [lot 03, point 7](03-objets.md) : regarder à l’écran et corriger ce que sa section « Reste à faire » énumère, puis cocher T26. Vérifier aussi la légende d’image dans l’export PowerPoint modifiable.
- Fusionner `origin/codex/monapp-apercu` dans la branche en gardant le contenu de la v3 ; conflits attendus dans `README.md` et `openshift/apercu-local.md` seulement. Conserver le lien « Essayer sur OpenShift Local ». La CI hébergée se déclenchera alors sur la PR. Refusés le 21 décembre avant de démarrer, ses jobs sont de nouveau acceptés depuis le 22 : le [lancement 50739586087](https://github.com/jpfroud/MonApp/actions/runs/50739586087) rejoue `856a63a`, lire son résultat.
- Rejouer la suite produit et les parcours sur Chromium, Firefox et WebKit, image construite, scans et transitions de bascule selon `docs/operations/rolling.md`. Le banc de qualification est dans le dépôt privé de passation, `docs/handoff/qualification/` : le lire, ne pas recopier son historique.
- Publier sur ce dépôt : étiquette `recette-canevif-<sha7>`, branche source `codex/canevif-essai-<sha7>`, image ZIP, guide de bascule, SBOM, SHA-256. Modèle : `recette-canevif-856a63a`.
- Le guide dit ce qui change à l’écran, les limites de bascule de la [carte du code](../carte-du-code.md#limites-pendant-une-bascule) et ce qui n’est pas encore aligné sur Mural. Aucune option désactivée par défaut n’est activée.

## Résultat

**Préversion `f71e6d6` prête et contrôlée le 22 décembre 2026, pas encore en ligne.** GitHub refuse la création d’une page de publication depuis cette session (403, « not permitted for this session type »). Ni page ni étiquette n’existent. Les quatre fichiers (image, guide, SBOM, empreintes) sont remis au propriétaire dans la session du lot : ils suffisent pour l’installer.

- Tableau vide en mode privé, fin du lot 03 (T26) et fusion de `codex/monapp-apercu` : faits.
- `runtime-package` échouait parce que l’inventaire de livraison annonçait le script de migration V13, absent des fichiers livrés. Il est livré.
- T24 reste ouverte : la documentation finale et la préversion de clôture sont au lot 12.

### Contrôles de `f71e6d64`

Image `sha256:6b92472c29d3029966e94cf67479d835955aa8e4bc4f709a7e7dc07d3615a23a`, construite depuis les fichiers exacts du commit.

| Contrôle | Résultat |
|---|---|
| CI, [passe 51160758194](https://github.com/jpfroud/MonApp/actions/runs/51160758194) | Hors navigateur : tout est vert, dont 1 950 tests produit réussis et 58 non joués. Chromium : 1 274 réussis, 0 échec, 4 ignorés. Firefox : 8 échecs sur 1 278. WebKit : 19 échecs sur 1 278. `CI Success` est donc rouge. |
| Scan Trivy de l’image | 0 critique, 1 haute (EXC-01), 21 moyennes, 10 basses, 0 secret. Aucune langue système, aucun `LANG` ni `LC_*`. |
| Démarrage sans privilège, en lecture seule | Réussi. 51 tests rejoués dans l’image, 2 ignorés. |
| Bascule, deux images sur un même volume | Réussie depuis `856a63a`, `2c14539`, `6133d67`, `b101c3d`, `68d187e`, `55ff74e` et `f547f00`. |
| Retour à `856a63a` | Conforme au guide avec un vote terminé, un vote ouvert et un mode privé. |
| Sauvegarde | Réussie avec les deux images. |
| Solutions d’attente du guide | Essayées sur l’image livrée : post-it d’une grille, champ de réponse, nom d’une version, pages de PDF, vue de chronologie. |
| Commandes du guide livré | 10 étapes vérifiées, 0 arrêt, contre un vrai conteneur `856a63a`. `oc` et `skopeo` imités. |

**Causes des échecs Firefox et WebKit.** Deux sont des défauts de Canevif, sous WebKit : un menu ouvert juste après l’enregistrement d’un lien se referme (`object-destination:145`), et deux réglages de chronologie donnés d’affilée empêchent d’enregistrer la vue (`table-saved-views:168`). Les autres viennent des parcours (presse-papiers et appui long propres à Chromium, police de la machine, lecture trop tôt, réponses servies par le service worker) ou de la machine d’essai, sans carte graphique ni carte son.

### Corrigé après `f71e6d64`

- **Chronologie d’un tableau de cellules** : deux réglages donnés d’affilée n’empêchent plus d’enregistrer la vue. Test ajouté.
- **Raccourci donné juste après une action** : il part du dernier état confirmé, même pas encore affiché, au lieu d’être refusé. Si un autre membre vient de changer quelque chose, rien n’est rattrapé : la commande est refusée comme avant, avec son message. Deux tests ajoutés. Mécanisme touché, dans `src/App.tsx` : l’écoute `catchUp`, posée sur la page avant celles de React, publie la scène en attente avant que la touche agisse, sauf pendant une frappe dans un champ, où seule Entrée rattrape. `peerDirty` retient qu’un changement venu d’ailleurs n’est pas encore affiché ; il retombe quand la scène affichée est la dernière reçue.
- **Fermeture d’une fenêtre** : le focus revient au tableau dans le même geste, sans refermer un menu ouvert entre-temps. Même méthode que l’intégration, étendue à trois autres fenêtres.
- **Barre d’objet** : une commande choisie pendant une annulation attend la réponse au lieu d’être refusée.
- **Parcours Firefox et WebKit** : corrigés sans retirer de vérification. Presse-papiers par le clavier réel, appui long par un pointeur simulé, attente de l’état affiché.

### Contrôles du code corrigé

| Contrôle | Résultat |
|---|---|
| Types et construction | Réussis à chaque fusion, sur le commit poussé compris. |
| Suite produit, `a1b49039` | 2 123 tests, 2 064 réussis, 0 échec, 59 ignorés par la suite. |
| Parcours Chromium, `a1b49039`, 20 fichiers, puis `4ccbac82`, 13 fichiers | 214 réussis, 0 échec ; puis 146 réussis, 0 échec, 1 ignoré. |
| Parcours Chromium, `cc86b34c`, 28 fichiers | 247 réussis, 2 échecs : `touch-editor-qualification:82` et `:214`. Ils attendent la palette quand on touche « Post-it » au téléphone ; depuis le lot 20 (`629dbc74`), ce geste écrit la note. Mêmes échecs sur `3dc1210b`, sans les corrections de ce lot. Parcours adapté depuis par le lot 20. |
| Parcours Firefox et WebKit, `6f4ec885`, 24 fichiers | 222 réussis, 1 échec et 4 ignorés pour chacun. Les deux échecs lisaient un état trop tôt : corrigés, puis repassés quatre fois sur quatre. |
| Parcours Firefox et WebKit, commit poussé `2c45aeeb`, 17 fichiers | Firefox : 149 réussis, 1 échec, 2 ignorés. WebKit : 148 réussis, 2 échecs, 2 ignorés. L’échec commun, `touch-editor-qualification:214`, venait du lot 20, qui a depuis adapté ce parcours (`ce8f03c7`) : vert dans les trois moteurs sur `ea77a74a`. L’autre est la mesure de fluidité `area-content:404` : 131 ms avec quatre suites à la fois sur cette machine, 33 à 42 ms seule, six fois sur six, pour un seuil de 100 ms. |
| `Ctrl+Z` après une saisie qui change la hauteur | Une seule annulation rend le texte et sa hauteur. Essayé sous Chromium, sans test ajouté. |
| Minuteur sur un poste sans sortie son | Sous Firefox, le message de fin s’affiche et tout reste utilisable. « Écouter le son » reste muet, sans explication. |

### Écarts

- Pas essayé : un vrai cluster OpenShift, un vrai Safari, un vrai téléphone, 120 personnes à la fois sur ce commit.
- Plusieurs objets déplacés avec les flèches : une annulation par objet, comme dans `856a63a`.
- Le guide a été écrit après `f71e6d64` : il est dans le paquet, pas dans les fichiers de ce commit.
- Une phrase du guide est plus récente que le paquet remis : ne pas copier `monapp.sqlite` seul à la main. Le chemin du guide n’est pas concerné, car il sauvegarde avec `scripts/backup.mjs`. L’intégration l’a mesuré après un arrêt forcé : 338 tableaux sur 338 avec la sauvegarde, 337 avec le fichier seul.
- Un cas du raccourci n’a pas de test, car il demande une touche entre un refus du serveur et l’image suivante : la modification refusée cachait celle d’un autre membre. Trouvé à la relecture, corrigé par prudence.

### Décisions prises en autonomie

| Choix | Autre option | Raison | Revenir en arrière |
|---|---|---|---|
| Pas de branche `codex/canevif-essai-f71e6d6` | La créer, comme pour les préversions précédentes | Cette session n’a le droit de pousser que sur `codex/canevif-suite-v3`, qui contient déjà le commit | Créer la branche sur ce commit, à tout moment |
| Remettre les fichiers au propriétaire dans l’application | Attendre la mise en ligne | GitHub refuse la publication ici, et le guide part des fichiers | Sans objet |
| Ajouter au guide quatre défauts trouvés dans ce lot, après les dix de l’audit | N’écrire que les dix | Un `Ctrl+Z` ignoré ou une vue bloquée se remarque pendant l’essai | Retirer ces lignes de « Défauts connus » |
| Un seul rattrapage de l’affichage au clavier (`catchUp`, `src/App.tsx`) | Corriger chaque commande | Toutes les commandes au clavier avaient le même défaut ; le lot 24 reprend le sujet entier | Retirer l’effet `catchUp` |
| Mesure de fluidité de 600 objets à l’échelle 1 | Garder l’écran double de WebKit | Sans carte graphique, une page vide de cette taille dépasse déjà le seuil. Le seuil reste à 100 ms | Retirer `deviceScaleFactor: 1` dans `area-content` |
| Son du minuteur simulé sous Firefox | Ne pas jouer ce parcours | Firefox n’ouvre jamais le son sur une machine sans carte son | Retirer la simulation dans `workshop-live-timer` |

### Reste à faire

- **Mettre la préversion en ligne** : par le propriétaire, avec le lien prérempli de la session du lot. Étiquette `recette-canevif-f71e6d6` sur `f71e6d64`, quatre fichiers, case « pre-release ».
- **« Vider le contenu » refusé après un déplacement** (trouvé à la relecture, reproduit le 22 décembre) : déplacer un post-it, puis `Ctrl+Retour arrière` ; le message dit que la sélection a changé. Un déplacement seul ne publie pas de nouvelle scène : `scene.observedRevision` reste en retard, et le serveur refuse. À corriger sans perdre la protection contre le changement d’un autre membre, que `peerDirty` permet de reconnaître. Les autres commandes qui envoient `scene.observedRevision`, une trentaine d’endroits dans `src/App.tsx`, sont à vérifier en même temps.
- **Focus rendu à l’image suivante**, encore à deux endroits : sélecteur de réactions et `FrameParentControl`. Un menu ouvert entre-temps peut se refermer.
- Passe verte sur les trois moteurs : reprise par l’intégration. Tous les échecs Firefox et WebKit de la passe 51160758194 sont corrigés. Les autres fichiers n’ont pas été rejoués ici sous Firefox et WebKit après les fusions.

**Refaire une préversion** : `scripts/agent/preversion.sh <commit> <dossier neuf> <contrôles.md>` construit l’image, le SBOM, le guide et les empreintes. Il ne publie rien ; son en-tête dit quoi préparer.
