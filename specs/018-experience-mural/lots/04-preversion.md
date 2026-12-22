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

### Écarts

- Pas essayé : un vrai cluster OpenShift, un vrai Safari, un vrai téléphone, 120 personnes à la fois sur ce commit.
- Plusieurs objets déplacés avec les flèches : une annulation par objet, comme dans `856a63a`.
- Le guide a été écrit après `f71e6d64` : il est dans le paquet, pas dans les fichiers de ce commit.

### Décisions prises en autonomie

| Choix | Autre option | Raison | Revenir en arrière |
|---|---|---|---|
| Pas de branche `codex/canevif-essai-f71e6d6` | La créer, comme pour les préversions précédentes | Cette session n’a le droit de pousser que sur `codex/canevif-suite-v3`, qui contient déjà le commit | Créer la branche sur ce commit, à tout moment |
| Remettre les fichiers au propriétaire dans l’application | Attendre la mise en ligne | GitHub refuse la publication ici, et le guide part des fichiers | Sans objet |
| Ajouter au guide quatre défauts trouvés dans ce lot, après les dix de l’audit | N’écrire que les dix | Un `Ctrl+Z` ignoré ou une vue bloquée se remarque pendant l’essai | Retirer ces lignes de « Défauts connus » |

### Reste à faire

- Mettre la préversion en ligne : étiquette `recette-canevif-f71e6d6` sur `f71e6d64`, les quatre fichiers, case « pre-release ».
- Pousser les corrections Firefox et WebKit déjà prêtes, puis obtenir une passe verte sur les trois moteurs.
