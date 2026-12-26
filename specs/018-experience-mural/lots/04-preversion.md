# Lot 04 · Première préversion de la nouvelle expérience

**But.** Donner au propriétaire une préversion à essayer sur son OpenShift. Après les lots 01, 02 et 03.

- Commencer par la fin du [lot 03, point 7](03-objets.md) : regarder à l’écran et corriger ce que sa section « Reste à faire » énumère, puis cocher T26. Vérifier aussi la légende d’image dans l’export PowerPoint modifiable.
- Fusionner `origin/codex/monapp-apercu` dans la branche en gardant le contenu de la v3 ; conflits attendus dans `README.md` et `openshift/apercu-local.md` seulement. Conserver le lien « Essayer sur OpenShift Local ». La CI hébergée se déclenchera alors sur la PR. Refusés le 21 décembre avant de démarrer, ses jobs sont de nouveau acceptés depuis le 22 : le [lancement 50739586087](https://github.com/jpfroud/MonApp/actions/runs/50739586087) rejoue `856a63a`, lire son résultat.
- Rejouer la suite produit et les parcours sur Chromium, Firefox et WebKit, image construite, scans et transitions de bascule selon `docs/operations/rolling.md`. Le banc de qualification est dans le dépôt privé de passation, `docs/handoff/qualification/` : le lire, ne pas recopier son historique.
- Publier sur ce dépôt : étiquette `recette-canevif-<sha7>`, branche source `codex/canevif-essai-<sha7>`, image ZIP, guide de bascule, SBOM, SHA-256. Modèle : `recette-canevif-856a63a`.
- Le guide dit ce qui change à l’écran, les limites de bascule de la [carte du code](../carte-du-code.md#limites-pendant-une-bascule) et ce qui n’est pas encore aligné sur Mural. Aucune option désactivée par défaut n’est activée.

## Onzième préversion corrigée : `17b1daab`, 26 décembre 2026

**Contrôlée, pas encore en ligne.** Le bouton la propose ; le propriétaire décide. Elle prend la place de `d26589d4`, jamais publiée : une mise à jour Kubernetes qui échouait après que le nouveau pod avait servi y perdait en silence ce qui avait été écrit ([lot 83](83-passage-sans-perte.md)). **Elle remplace `4b484701` sur place, données gardées**, avec la même coupure, cette fois seulement.

**Où est l’image.** [Passe 51877690556](https://github.com/jpfroud/MonApp/actions/runs/51877690556), artefact 17884771020, gardé **jusqu’au 26 mars 2027**. Empreinte : `sha256:ad940f301df8d7580ddd05a7b80c92b49f7998e04ab6509c2fb446363ad28892`, la même dans le journal de la passe et dans le fichier.

**Contenu depuis `d26589d4`** : aucun changement dans `src` ni `server`, vérifié par `git diff`. Seuls changent les scripts de passage Kubernetes (Windows et Linux), le guide et des essais. Aucune option éteinte n’a été allumée.

**Trois gels.**

| Gel | Pourquoi il est écarté |
|---|---|
| `d94ee0d4` | Relecture de sécurité : **perte silencieuse**. Base muette, `-Retour`, `OUI`, et l’ancienne version ne démarre pas : le script disait « Rien n’a changé », mais les données d’avant étaient devenues la référence. Reproduit avec le cluster imité, puis en cluster réel ; corrigé dans `e9623f0f` |
| `3ddc08ea` | Passe `51875912807` rouge : `kubernetes-windows (pwsh)`, « base neuve perdue ». Seul l’essai est en cause, voir plus bas |
| **`17b1daab`** | Gardé. Image comparée fichier par fichier à celle de `3ddc08ea` : mêmes 19 352 fichiers et mêmes droits, sauf quatre relevés de construction. Dans le ZIP, les scripts ne diffèrent que par le numéro de version |

### CI de la onzième corrigée

| Rouge | Cause | Suite |
|---|---|---|
| `canvas-sticky-sketch-inline:8`, Chromium, passe `51872452537` | Essai : il visait la note avant que la vue soit revenue | `3ddc08ea` : il attend cette vue |
| `kubernetes-windows`, même passe, coupé à 30 minutes | Les deux PowerShell se suivaient dans un seul travail | Un travail par PowerShell, 30 minutes chacun, tous deux exigés |
| `kubernetes-windows (pwsh)`, « base neuve perdue », passe `51875912807` | *Cause probable* : l’essai lit en boucle l’état du faux cluster, et Windows refuse alors de le remplacer. Le journal ne montrait pas la réponse du script. En provoquant ce refus ici, même symptôme | `17b1daab` : le faux cluster insiste cinq secondes ; l’essai montre désormais la réponse |

### Contrôles de `17b1daab`

- *Passe complète* [`51877660858`](https://github.com/jpfroud/MonApp/actions/runs/51877660858), **entièrement verte** : 2 909 parcours réussis sous Chromium, 2 871 sous Firefox, 2 873 sous WebKit, aucun échec ; 3 823 essais du serveur réussis, cinq écarts attendus, 58 non joués ; les scripts Windows réussis en PowerShell 5.1 et 7, en 12 minutes chacun.
- *Image officielle* : `image.sh` réussi, 0 critique, 1 haute (CVE-2026-146838, sans correctif chez Debian, page relue le 26 décembre), 21 moyennes, 10 basses, 0 secret, aucune langue installée.
- *Dixième → onzième, Kubernetes, plusieurs pods*, depuis le vrai ZIP publié, par la commande du guide : mise à jour, retour, nouvelle mise à jour : 96,6, 74,6 et 83,2 s sans réponse au plus, avec d’autres essais sur la même machine ; `-MettreAJour` vers la version suivante : 0 refus, 0,2 s au plus. Comptes, tableaux, jetons et liens visiteurs gardés à chaque étape.
- *Un refus compté à tort, trois fois sur trois*, à cette dernière étape : il tombait à 0,1 s, avant que la mise à jour commence. Le banc, figé pendant qu’il fabrique la fausse version, réemployait une connexion que le pod remplacé avait fermée. Il laisse maintenant passer deux secondes avant de mesurer ; la règle reste zéro refus. Quatre autres mises à jour et douze remplacements de pods, suivis à part : aucun refus.
- *Un pod* : 67,3, 40,9 et 38,9 s ; `-MettreAJour` vers la version suivante : 15,1 s.
- *Docker* : `versions`, `neuf`, `suite` et `guide-windows` : réussis, sur cette image.
- *Mise à jour qui échoue*, `passage-rate.mjs`, sur cette image et un vrai cluster `kind` : tous réussis, avec les vraies attentes des scripts.
  - `servi` : 40 tableaux confirmés pendant l’échec à un pod, 361 à plusieurs ; aucun ne manque dans l’ancienne version, ni après une mise à jour saine et un retour. Un jeton retiré pendant l’échec reste refusé.
  - `sauvegarde`, `muette`, `sale`, à un pod : aucun changement sans sauvegarde ; accord demandé si la base ne répond plus ; base coupée net réparée sans question.
  - `linux`, à un pod : 84 tableaux confirmés pendant l’échec, aucun ne manque ; base muette, puis réparée : tout revient.
  - *Contre-épreuve* : `muette` rejoué avec l’image de `d94ee0d4`. Le défaut s’y voit en vrai : « Rien n’a changé », puis la mise à jour suivante recopie les anciennes données à la place des nouvelles, mises de côté sans que le message le dise.
- *`https-postgres.sh`, `guide.sh`, ZIP seul* (empreintes, quatre modules, cinq installations Kustomize) : réussis.

**Essais non rejoués, faute de changement dans `src` et `server`** depuis `d26589d4`, où ils avaient réussi : `epreuves.sh` à 120 personnes, `deux-langues`, `postgres.mjs`, `visiteur-modele`, `visiteur-sso`. La page et les contrôles le disent.

### Relecture de sécurité du correctif

Par un agent en lecture seule, cinq passages, jusqu’à « plus de point bloquant ou important ». Le dernier ajout du lot 83 (sauvegarde ratée, arrêt sale) en faisait partie. Trouvé puis corrigé : le défaut de `d94ee0d4` ci-dessus, un nettoyage raté après l’échec, un retour coupé pendant que l’ancienne version démarre, une base coupée net, un volume copié à moitié. Restent, mineurs :

- `-MettreAJour` dit « pas installé » quand Canevif a été laissé arrêté ; installer alors une troisième version empêche `-Retour` de ramener la première. Écrit dans le guide ;
- si la base répond de nouveau juste après une sauvegarde ratée, le retour peut se faire sans sauvegarde neuve.

Une relecture humaine reste à faire.

### Décisions prises en autonomie

| Décision | Alternative | Raison | Pour revenir |
|---|---|---|---|
| Un troisième gel pour un défaut d’essai seulement | Publier `3ddc08ea` avec un rouge expliqué | La passe du commit publié doit être verte en entier | – |
| ANCIENNE ou NOUVELLE demandé après un retour coupé | Choisir à la place de la personne | Les deux versions ont pu être écrites : tout choix automatique perdrait quelque chose en silence | Retirer `Trancher-Essai` |
| Base coupée net : relancée jusqu’à dix minutes avant de demander | Demander tout de suite | Dans la plupart des cas PostgreSQL se répare seul, et rien ne manque | Réduire l’attente dans `Resservir` |
| Passe `51875912807` annulée une fois rouge | La laisser finir | Elle ne pouvait plus devenir verte et retardait la suivante | – |

### Limites

- Jamais essayés : un vrai Windows avec Docker Desktop, un vrai OpenShift, plusieurs nœuds.
- `pannes`, `coupures` et `remises`, sur un vrai Docker, n’ont pas été rejoués ; `canevif.ps1` n’a pas changé depuis `d26589d4`.

## Onzième préversion : `d26589d4`, 25 décembre 2026

**Jamais publiée : `17b1daab` prend sa place**, plus haut. Ce qui suit reste comme trace de ses contrôles. **Elle remplaçait `4b484701` sur place, données gardées.** Cette fois seulement, une coupure d’une à deux minutes : les noms des pods, volumes et services changent, et chacun se reconnecte.

**Où est l’image.** [Passe 51856417171](https://github.com/jpfroud/MonApp/actions/runs/51856417171), artefact 17875564126, gardé **jusqu’au 25 mars 2027**. Empreinte : `sha256:3ef303c5c2dd3a0d0c6a835e73b62de3720912e386bafa51515c6b6695c487b7`, la même dans le journal de la passe et dans le fichier.

**Contenu depuis `4b484701`** : lots 80 (l’ancien nom disparaît, passage des installations), 77 (mise à jour en une commande et `-MettreAJour`, mise en forme en direct, PDF cherchable, visiteurs, `Ctrl+D` répété), et des essais rendus stables. Le schéma ne change pas. Aucune option éteinte n’a été allumée.

**Deux gels.** `d207e376` avait un rouge : `docker-windows`, qui allait au bout sous Windows pour la première fois. `d26589d4` le corrige.

### CI

| Rouge | Cause | Suite |
|---|---|---|
| `kubernetes-windows`, passe `51850534484`, coupé à 20 minutes | Un essai attendait en vain que Canevif réponde, à chaque lancement | `d652ed9e` : il répond ; les deux scripts Windows dans deux travaux, tous deux exigés |
| `former-storage:47`, WebKit, même passe | Essai : WebKit rouvre sa liaison en direct pendant une coupure simulée, et le texte s’enregistrait | `d207e376` : une liaison ouverte pendant la coupure n’aboutit pas |
| `docker-windows`, 6 essais sur 11, passe `51855757911` | `canevif.ps1` cherchait les deux noms par un filtre à barre verticale ; cmd.exe, qui relaie le docker imité, la coupait. Le vrai `docker.exe` ne passe pas par cmd.exe | `d26589d4` : deux filtres. Le docker imité refuse ces caractères sous Linux aussi |

### Contrôles de `d26589d4`

- *Passe complète* [`51856371375`](https://github.com/jpfroud/MonApp/actions/runs/51856371375), **entièrement verte** : 2 909 parcours réussis sous Chromium, 2 871 sous Firefox, 2 873 sous WebKit, aucun échec ; 3 819 essais du serveur réussis, cinq écarts attendus, 58 non joués ; les deux scripts Windows réussis en PowerShell 5.1 et 7.
- *Image officielle* : `image.sh` réussi, 0 critique, 1 haute (CVE-2026-146838, sans correctif), 21 moyennes, 10 basses, 0 secret, aucune langue installée.
- *Dixième → onzième, Kubernetes, plusieurs pods*, depuis le vrai ZIP, par la commande du guide : mise à jour, retour, nouvelle mise à jour : 100,5, 80,4 et 81,0 s sans réponse au plus, avec d’autres essais sur la même machine (88 à 94 s à l’aller sur les paquets provisoires) ; démonstration et `-MettreAJour` vers la version suivante : **0 refus**, 0,4 s au plus ; désinstallation puis reprise, mêmes données. Comptes, tableaux, jetons et liens visiteurs gardés à chaque étape.
- *Un pod* : mêmes étapes : 55,2, 40,3 et 37,8 s ; `-MettreAJour` vers la version suivante : 7,0 s.
- *Docker* : `script-windows versions`, mêmes étapes, jetons et liens compris. `neuf`, `suite` et `guide-windows` : réussis.
- *`-MettreAJour`* : l’adresse de GitHub est remplacée par un serveur local dans `mise-a-jour.ps1`, seul fichier du ZIP modifié ; la « version suivante » est la même image sous un autre numéro. Le vrai GitHub n’a pas pu être essayé avant la publication.
- *120 personnes*, `epreuves.sh`, fausse version suivante : 37 236 écritures confirmées, 0 perdue, 0 doublée ; 0 refus pendant la mise à jour et le retour ; 21,1 s d’attente au plus (pod isolé). Deux lancements écartés : l’un coupé par la limite de temps de la session, l’autre arrêté parce que le serveur de mesures du cluster jetable ne répondait pas. La dixième ne peut pas y servir de version d’avant : ses objets portent l’ancien nom.
- *Séance à deux langues* : les trois moteurs, aux deux largeurs. `postgres.mjs`, `https-postgres.sh`, `visiteur-modele`, `visiteur-sso`, `guide.sh` : réussis.
- *ZIP seul* : empreintes justes, les quatre modules se lisent, les cinq installations Kustomize se rendent.

### Relecture de sécurité

Par un agent, dans le code changé depuis `4b484701`, sauf une partie des modèles et de l’interface : **rien de bloquant ni d’important**. Deux points mineurs, à reprendre après la préversion :

- `src/pdf-text.ts` écarte les textes transparents, pas ceux de la couleur du fond : invisibles, ils se copient depuis le PDF. Écrit dans le guide. *Jugé depuis, [lot 83](83-passage-sans-perte.md) : comportement normal.*
- `canevif-kubernetes.ps1`, `Resservir` : si un nouveau pod a été prêt un instant puis est tombé, le script revient aux anciens volumes sans dire que des écritures ont pu rester dans les nouveaux. Lu dans le code, pas reproduit. *Reproduit depuis, avec `d26589d4`, et corrigé sur la branche : [lot 83](83-passage-sans-perte.md). La onzième garde ce défaut.*

### Décisions prises en autonomie

| Décision | Alternative | Raison | Pour revenir |
|---|---|---|---|
| Un filtre du script corrigé après le premier gel | Corriger l’essai seul | Le travail Windows doit être vert sur le commit publié, et deux filtres simples ne dépendent plus du programme qui les relaie | Reprendre le filtre d’avant |
| Les deux points mineurs restent | Un troisième gel | Rares, sans fuite vers une autre personne ; le premier est écrit dans le guide | Les corriger avant de publier |

### Limites

- Jamais essayés : un vrai Windows avec Docker Desktop, un vrai OpenShift. Sous Windows, les scripts sont joués en CI avec Docker et Kubernetes imités.
- `pannes`, `coupures` et `remises`, sur un vrai Docker, n’ont pas été rejoués. Les essais Windows imités couvrent une coupure et une reprise.

## Dixième préversion : `4b484701`, 25 décembre 2026

**En ligne depuis le 25 décembre 2026, 21 h 22 UTC.** **Elle remplace `aa058e7f` sur place, données gardées** : même base, mêmes étapes de schéma, mêmes scripts d’installation.

**Où est l’image.** [Passe 51836815813](https://github.com/jpfroud/MonApp/actions/runs/51836815813), artefact 17867867807, gardé **jusqu’au 25 mars 2027**. Empreinte : `sha256:591c7b32990ada369c14909c88190f2941cf139babe140a6ef4f9ae081a52f0b`, la même dans le journal de la passe et dans le fichier.

**Contenu depuis `aa058e7f`** : lots 77 (vote refait, fenêtres à une seule barre de défilement, laser plus fluide), 79 (recette à la main), 81 (texte à l’échelle des post-it, étirement libre de plusieurs formes), et trois ajouts du lot 80 pour le retour depuis la onzième. Aucune option éteinte n’a été allumée.

**Cinq gels.** `f280b332` avait deux rouges, les mêmes sous les trois moteurs. `6fc893c6` les corrige, sans toucher au produit : image comparée fichier par fichier, mêmes droits, quatre relevés de construction seulement diffèrent. `f9a05019` rétablit une question avant de terminer un vote à moins de trois votants : seuls l’interface du vote et son aide changent, donc `dist` dans l’image. `8847ed90` ne corrige qu’un essai. Son image a les mêmes fichiers et les mêmes droits que celle de `f9a05019`, aux quatre relevés de construction près. `4b484701` corrige un vrai défaut trouvé par sa passe : une flèche perdue juste après un déverrouillage. Dans l’image, seuls l’interface (`dist`) et les relevés de construction changent, avec les mêmes droits. Joués sur la dernière image et son ZIP : `image.sh`, `guide.sh`, `guide-windows`, `script-windows versions`, `script-kubernetes` à un et plusieurs pods, `neuf`, `suite`, `postgres`, `https-postgres.sh`, `visiteur-modele`, `visiteur-sso`, `deux-langues` sous trois moteurs. Sur `f280b332` seulement : `epreuves.sh`.

### CI depuis `f280b332`

| Rouge | Cause | Suite |
|---|---|---|
| `shape-rotation:24`, trois moteurs | Essai périmé : il tirait un post-it par le côté ; depuis le lot 81, un post-it garde ses proportions et n’a de poignées qu’aux coins | `6fc893c6` : tiré par un coin, proportions et coin opposé vérifiés |
| `tag-colors:227`, trois moteurs | Essai périmé : depuis le lot 81, les étiquettes suivent l’échelle du post-it, et « Client » se lit sans survol | `6fc893c6` : survols placés sur les étiquettes à leur nouvelle taille |
| `first-steps:461`, trois moteurs, sur `f9a05019` | Essai manqué au troisième gel : seule à voter, il terminait en un clic | `8847ed90` : il répond à la question |
| `slow-gestures:68`, WebKit, sur `8847ed90` | **Vrai défaut**, plus ancien que ce lot. Entre la réponse du serveur, ou le message du direct, et leur affichage, la page oubliait le verrou qui venait de changer : la flèche faisait défiler la vue. La relecture a trouvé le même oubli pour un éditeur qui déverrouille un seul objet, pendant toute la confirmation | `4b484701` : la flèche attend son tour. Trois essais, rouges avant et verts après sous les trois moteurs ; un quatrième vérifie que le déverrouillage par une autre personne ne retient pas la flèche |
| Partie WebKit 6, sur `8847ed90` | Coupée à 60 minutes, tous ses essais verts, 13 secondes trop tard : les essais ajoutés par le lot 77 l’avaient allongée | `4b484701` : parties rééquilibrées d’après les durées mesurées, 40 minutes chacune ; mêmes essais, même limite |

**Vu en local, hors de la passe** : `locked-objects:65`, une fois sous WebKit. L’essai lisait le canevas une seule fois, avant l’image qui suit la barre ; l’écran final était juste. Il attend maintenant ce dessin, dans un commit qui suit le gel.

### Contrôles de `4b484701`

- *Passe complète* [`51836627732`](https://github.com/jpfroud/MonApp/actions/runs/51836627732), **entièrement verte du premier coup** : 2 895 parcours réussis sous Chromium, 2 857 sous Firefox, 2 859 sous WebKit, aucun échec ; 3 803 essais du serveur réussis, cinq écarts attendus, 58 non joués.
- *Image officielle* : `image.sh` réussi, 0 critique, 1 haute (CVE-2026-146838, sans correctif), 21 moyennes, 10 basses, 0 secret, aucune langue installée.
- *Neuvième → dixième, Kubernetes, plusieurs pods*, depuis le vrai ZIP : mise à jour (562 lectures, 117 tableaux créés), retour (461 et 97), nouvelle mise à jour (447 et 94), démonstration (537 et 112) : **0 refus**, 0,4 s sans réponse au plus ; désinstallation puis reprise, mêmes données.
- *Neuvième → dixième, Kubernetes, un pod* : mise à jour, retour, nouvelle mise à jour : 8,7, 7,0 et 8,0 s sans réponse au plus ; désinstallation puis reprise, mêmes données.
- *Neuvième → dixième, Docker* : `script-windows versions`, avec retour et reprise. `neuf`, `suite` (depuis la vraie huitième) et `guide-windows` : réussis.
- *120 personnes*, `epreuves.sh` avec `SUIVANTE=canevif:recette-aa058e7`, sur `f280b332` : 25 353 écritures confirmées, 0 perdue, 0 doublée ; 0 refus pendant le passage à la neuvième et le retour à la dixième ; 22,6 s d’attente au plus (pod isolé).
- *Séance à deux langues* : Chromium aux deux largeurs, Firefox et WebKit ; captures du vote regardées. `postgres.mjs`, `https-postgres.sh`, `visiteur-modele`, `visiteur-sso`, `guide.sh` : réussis.
- *Séance Firefox, une coupure sans cause trouvée* : une lecture faite par le banc a reçu `ECONNRESET`, pendant que deux autres essais tournaient. 18 séances rejouées, dont 15 sous charge : toutes réussies, sans arrêt anormal du serveur. L’hypothèse d’une connexion restée inactive n’a pas pu être reproduite. Le relais HTTPS du banc écrit maintenant l’erreur qu’il reçoit : relire « relais coupé » si cela revient.
- *Fin de vote* : 40 parcours sur 40 en local sur chacun des trois moteurs.
- *ZIP seul* : empreintes justes, les quatre modules se lisent, les six installations Kustomize se rendent. Les Compose du ZIP sont joués par les essais Docker.

### Relecture de sécurité

Par un agent, dans le code serveur, visiteurs, votes et Compose changé depuis `aa058e7f` : **rien de bloquant ni d’important**. Trois défauts mineurs :

- « Terminer » clôturait sans prévenir à un ou deux votants : corrigé par `f9a05019`, essais à zéro, un, deux et trois votants.
- TM-047 et l’ADR-0003 (point 4) décrivent l’ancien compte des votants ; le serveur compte maintenant tout bulletin déposé, objets supprimés compris. TM-061 ne dit pas qu’un lien en lecture apprend qu’un vote est ouvert. Il en reste un cas : trois personnes votent, un éditeur supprime les objets choisis par deux d’entre elles, et « Terminer » clôt sans prévenir. À reprendre après la préversion.
- `board-call-relay-supervisor.mjs` ne refuse pas les nouveaux noms de réglages (lot 80) : sans effet dans cette préversion, sauf retour depuis la onzième avec le relais d’appels.

À mesurer aussi : chaque lien en lecture relit les votes toutes les 4 s ; par calcul, environ 400 pages derrière une même adresse épuiseraient le quota.
 **La relecture humaine reste à faire.**

### Décisions prises en autonomie

| Choix | Raison | Retour arrière |
|---|---|---|
| Nouveau gel pour deux essais, sans toucher au produit | Une passe rouge ne sert pas de gel ; le comportement est celui que demande le lot 81 | Revenir à `f280b332`, dont l’image est gardée |
| À un ou deux votants, « Terminer » prévient de nouveau avant de clore ; à partir de trois, un seul clic | Décidé par la session de pilotage : le lot 77 l’avait retiré quand tous ont fini, alors que l’accord écrit du propriétaire (ADR-0003, point 6) le demande toujours | Retirer `fewVoters` de `ask`, dans `VotingBar.tsx`, avec l’accord du propriétaire |
| Cinquième gel pour la flèche perdue | La trace montre une vraie perte pour la personne, pas une attente mal réglée | Revenir à `8847ed90`, dont l’image est gardée |
| Parties des navigateurs rééquilibrées, limite de 60 minutes gardée | La plus longue la dépassait | Remettre les anciens poids dans `product.yml` |
| `epreuves.sh` accepte `SUIVANTE` | Éprouver à 120 personnes le passage entre deux vraies versions, pas une copie | Ne pas donner `SUIVANTE` |
| `pannes`, `coupures` et `remises` non rejoués | Scripts Windows et déploiements inchangés depuis `aa058e7f`, où ils étaient réussis | Les lancer sur le paquet, comme à l’étape 4 |

### Limites

- **Non rejoués** : un vrai Windows, Docker Desktop, OpenShift entre ces deux versions, plusieurs nœuds, un vrai Safari, un vrai téléphone, un vrai modèle d’IA, un vrai fournisseur d’identité, un appel de groupe.
- **Ajout automatique d’un pod sous la charge** : non rejoué. Réussi à la neuvième en 59 s, fichiers inchangés ; ici, le serveur de mesures du cluster d’essai ne répondait pas, cause non trouvée. Le reste d’`epreuves.sh` a été joué.
- **Image de PostgreSQL** : ses failles restent inconnues, comme pour la neuvième.

## Neuvième préversion : `aa058e7f`, 25 décembre 2026

**Contrôlée, pas encore en ligne.** Le bouton la propose ; le propriétaire décide. Première sur PostgreSQL : elle part d’une base vide, selon son accord A-023, et laisse la huitième et ses données en place.

**Où est l’image.** [Passe 51772373066](https://github.com/jpfroud/MonApp/actions/runs/51772373066), artefact 17843566182, gardé **jusqu’au 25 mars 2027**. Empreinte : `sha256:8d53f70805b9f604ee458f659ee00535b8dd9461d099b8a275ee6d10911effa2`, la même dans le journal de la passe et dans le fichier.

**Contenu depuis `52b40a9d`** : lots 77 et 78 ; du lot 44, le retrait de SQLite (B2) et plusieurs pods au choix (D1 à D8). Aucune option éteinte n’a été allumée.

**Deux gels.** Le premier, `7fcf24da`, avait deux rouges sous WebKit, dus aux essais. `aa058e7f` n’en diffère que par un essai de navigateur. Les deux images ont été comparées fichier par fichier : 19 354 fichiers, mêmes droits ; quatre diffèrent, des relevés de construction, par leur date. Les ZIP ne diffèrent que par le commit et les empreintes. Les essais longs faits sur `7fcf24da` valent donc pour `aa058e7f`, et l’essentiel a été rejoué sur l’image et le ZIP exacts.

### CI depuis `608c4818`

Tout rouge a été lu.

| Rouge | Cause | Suite |
|---|---|---|
| `new-release:85`, WebKit | *Vrai défaut* : un fichier manquant avant le premier affichage était oublié | `dc770944` |
| `kubernetes-windows` | *Vrai défaut* : `Get-FileHash` manque dans certaines sessions PowerShell 5.1 | `e172f24e`, `5b8507a3` |
| `live-fluidity`, Chromium | L’essai prenait un demi-tour de la main pour un à-coup | `7511915b` |
| `languages-help:40` | Une seconde zone « status » dans la page | `b80b47f8` |
| `pod-relay`, `visitor-stage:197` | Essais : trop de messages par seconde ; vue immobile quand les images tardent | `b550da44`, `f4e5f0c8` |
| `visitor-live-projection` | Course de l’essai | `408a928f` |
| `pace`, deux essais | L’essai attendait 4 s ; sur deux cœurs partagés la réponse en prend 3,4 à 3,6, et jusqu’à 5,5 sur un. Mêmes durées sur `e75ddd7a` : pas de ralentissement | `7f7d3de4` |
| `external-board-paste:313`, trois moteurs | L’essai collait avant que la page ait lu le message : `live-silence.ts` écoute désormais avant elle | `78f21544` |
| `live-fluidity:151`, WebKit, trois fois sur neuf | Machine lente : 34, 34 et 35 images, l’essai en veut plus de 40. Le nombre suit la vitesse de la machine : quand le curseur simple en montre 121 à 136, le laser en montre 55 à 57 ; à 88 à 101, 34 à 45. Mouvement régulier, aucun arrêt | Seuil gardé, voir les décisions |
| `visitor-without-facilitation:156`, WebKit | WebKit garde Échap pour quitter le plein écran, et avalait les deux appuis trop rapprochés de l’essai : 13 fois sur 14. Un appui de plus quitte toujours. Cause retrouvée aussi par la session du lot 77 | `aa058e7f` |
| `new-area-table-typing:262`, WebKit, sur `d440308b` | L’essai pressait `n` dès que le serveur avait annulé la note, avant que la page ferme l’éditeur. Canevif a gardé la lettre dans « Texte non ajouté », comme prévu | L’essai attend la fermeture, après le gel |
| `pods-live`, une fois | **Cause non prouvée** : le rapport ne la montrait pas. Sans doute la course à la création des comptes PostgreSQL, corrigée par `b80b47f8`. Plus revu depuis | `04550ca6` rend le rapport lisible |

### Contrôles de `aa058e7f`

- *Passe complète* [`51772311495`](https://github.com/jpfroud/MonApp/actions/runs/51772311495), **entièrement verte du premier coup** : 2 856 parcours réussis sous Chromium, 2 819 sous Firefox, 2 821 sous WebKit, aucun échec ; 3 773 essais du serveur réussis, cinq écarts attendus ([liste](../../../tests/postgres/ecarts.mjs)), 58 non joués.
- *Image officielle* : `image.sh` réussi, 0 critique, 1 haute (CVE-2026-146838, sans correctif), 21 moyennes, 10 basses, 0 secret, aucune langue installée.
- *Windows et Docker*, PowerShell 7 sous Linux : `guide-windows.mjs` (les dix blocs du guide) et `script-windows.mjs` : `neuf` 19 contrôles, `suite` (depuis la vraie huitième, retour, reprise) 28, `versions` (étapes 0002 à 0005) 3, `pannes` 36 (32 pannes), `coupures` 36 (32 coupures), `remises` 13.
- *Windows et Kubernetes*, même PowerShell, cluster kind : `script-kubernetes.mjs`, nouveau. **La mise à jour entre deux versions PostgreSQL y est jouée pour la première fois.** À un pod, étapes 0002 à 0005 ajoutées ; de 15 à 25 s sans réponse selon la charge de la machine, puis 7 à 9 s aux retours. À deux pods, étape 0005 ajoutée, retour, démonstration : **aucun refus** sur 1 867 lectures et 392 tableaux créés, 0,3 s sans réponse au plus. Désinstallation puis reprise : mêmes données.
- *Plusieurs pods* : `epreuves.sh` à 120 personnes, seule sur la machine : troisième pod ajouté par l’autoscaler en 59 s ; puis ajout, retrait, pod tué, figé, isolé, base coupée, mise à jour et retour : 29 255 écritures confirmées, 0 perdue, 0 doublée, 0 refus pendant la mise à jour et le retour, 21,8 s d’attente au plus (pod isolé), 8 droits retirés pendant ces pannes, aucune rentrée. Un premier passage, à côté d’autres essais, avait montré une écriture en attente 75 s : 4,8 s au plus au calme. Corrigés dans l’essai : l’ajout d’un pod quand l’autoscaler est déjà à son plafond, et un cluster dont le serveur de mesures ne répond pas est refusé dès la préparation. `sous-groupes.mjs`, nouveau, quatre fois sur quatre : des sous-groupes repris après 4 min 50 restent connus de l’autre pod, qui refuse l’archive (correction de D6).
- *Séance à deux langues* sur l’image, avec vote, mode privé, zone et visiteur : Chromium aux deux largeurs, Firefox et WebKit. `postgres.mjs`, `https-postgres.sh`, `visiteur-modele`, `visiteur-sso`, `guide.sh` : réussis. Captures regardées.
- *Rejoués sur l’image et le ZIP exacts de `aa058e7f`* : `image.sh`, `guide.sh`, `https-postgres.sh`, `postgres`, `visiteur-modele`, `visiteur-sso`, `deux-langues` sous trois moteurs, `guide-windows`, `script-windows neuf`, `script-kubernetes` à un et deux pods, `epreuves.sh`, `sous-groupes`. *Sur `7fcf24da` seulement* : `suite`, `versions`, `pannes`, `coupures`, `remises`, et la largeur inverse des deux langues.
- *ZIP seul* : empreintes justes, les quatre modules se chargent, les six installations Kustomize et les quatre Compose se rendent.
- *Non rejoués* : un vrai Windows, Docker Desktop, OpenShift, plusieurs nœuds, un vrai Safari, un vrai téléphone, un vrai modèle d’IA, un vrai fournisseur d’identité, un appel de groupe avec cette image. `new-release` et l’identité renouvelée n’ont été joués que par la passe, pas sur l’image. La mise à jour sur place d’une huitième installée avec son option PostgreSQL ne l’a été que par la fiche 78.

### Relecture de sécurité

Chaque étape du lot 44 et le lot 78 ont eu la leur, par des agents, dans le code. Au gel, une de plus sur l’attente de 6,5 s du lot 77 : rien de bloquant ni d’important, deux mineurs notés dans sa [fiche](77-saisie-et-retours.md#limites). La correction de D6 a été relue ici aussi. **La relecture humaine reste à faire**, comme l’accord du propriétaire sur les risques à plusieurs pods.

### Décisions prises en autonomie

| Choix | Raison | Retour arrière |
|---|---|---|
| Image construite pendant la passe, pas après | Gagner l’attente de la CI ; elle ne vaut que si la passe finit verte | Construire après |
| Nouveau gel pour un essai, sans toucher au produit | Une passe rouge ne sert pas de gel, et relancer la même jusqu’au vert n’aurait rien corrigé | Revenir à `7fcf24da`, dont l’image est gardée |
| Seuil du laser laissé à 40, décidé par la session de pilotage | Pas d’essai assoupli pendant un gel ; elle fait chercher si le produit peut mieux faire | Sur une machine lente seulement, demander au laser 30 % des images du curseur simple |
| Passe lancée à la main sur le commit gelé | Celle de la PR attendait une passe plus ancienne, et un push l’aurait annulée | Attendre celle de la PR |
| Guide raccourci : les nouveautés d’avant la huitième n’y sont plus | Personne ne passe d’une version plus ancienne à celle-ci en gardant ses données | Le guide de la huitième reste en ligne avec elle |
| Port 8444 conseillé pour Kubernetes sur un PC | 8443 est pris si l’installation Docker tourne | Enlever `-Port 8444` |
| Dans `banc.mjs`, sous WebKit, une lecture coupée par un changement de page n’est plus une erreur | WebKit la nomme « access control checks », même à la même adresse ; tracé : 3 ms avant la navigation | Retirer `cut` |

### Limites

- **Image de PostgreSQL, désormais obligatoire** : Trivy n’a pas de relevé pour CentOS Stream 9. Son résultat vide ne prouve rien ; ses failles restent à évaluer autrement avant la production.
- Des liens relatifs des documents du ZIP visent des documents qu’il n’emporte pas. Le guide, lui, mène au dépôt.
- `script-kubernetes.mjs` part de versions intermédiaires, jamais publiées : aucune préversion sur PostgreSQL ne l’a été avant celle-ci.

## Huitième préversion : `52b40a9d`, 25 décembre 2026

**Contrôlée, pas encore en ligne.** Le bouton la propose ; le propriétaire décide. Elle remplace `c2e490e9` et reste sur SQLite.

**Où est l’image.** [Passe 51691852207](https://github.com/jpfroud/MonApp/actions/runs/51691852207), artefact 17810962208, gardé **jusqu’au 25 mars 2027**. Empreinte : `sha256:a4f79a531ec74766f4142651261778f46eefca8c214228fda47d2f9c2e059905`, la même dans le journal de la passe et dans le fichier.

**Contenu depuis `c2e490e9`** : lots 70 à 76, et du lot 44 la passation sans refus et PostgreSQL en option. Entre les deux, `openshift/canevif-template.json`, `Dockerfile` et `compose.yaml` ne changent pas, ni le schéma SQLite.

### Trois gels

| Commit | Pourquoi il a été remplacé |
|---|---|
| `b1354600` | Relecture : le serveur perdait l’heure du laser d’un membre. Corrigé par `82735b17`, avec un essai |
| `82735b17` | Lecture de la CI : une *vue suivie dépassée* s’appliquait après la plus récente, et la page restait en arrière jusqu’au mouvement suivant. Venu du lot 73, absent de `c2e490e9` ; reproduit 6 fois sur 263 avec WebKit. Corrigé par `52b40a9d`, avec deux essais. Sa passe, `51683398500`, était pourtant verte |

### CI remise au vert

| Rouge | Cause | Correction |
|---|---|---|
| `board-mermaid-export:152`, trois moteurs | Voulu par le lot 72 : la recherche et l’insertion déplacent la vue, et le rechargement la rend. L’essai attendait la vue de départ | L’essai repart d’une première visite ; délai inchangé |
| `linux-container`, étape PostgreSQL | *Vrai défaut* : sans ses privilèges, `root` ne peut pas changer les droits d’un fichier du compte hôte. La commande du guide échouait aussi sous Linux | L’archive change de propriétaire, dans l’essai, le script OpenShift et le guide PostgreSQL |
| `visitor-presence:131` et `:151`, WebKit | *Vrai défaut* : la vue suivie dépassée, plus haut | `52b40a9d` |
| `people-follow:360`, WebKit | Le clic visait « Les libérer » à x = 676 ; la barre s’est élargie au retour d’une personne, et le bouton commence alors vers 706 | L’essai attend la liste à jour |
| `board-files:230`, WebKit | `Ctrl+A` 70 ms après `Ctrl+D`, avant l’affichage de la copie | L’essai attend la fin de la copie |
| `facilitator-v3-placement:50`, WebKit | La requête attendue est partie, mais l’essai la comptait avant d’en être averti | L’essai attend le compte |
| `organization-guests:23`, WebKit | Contraste relevé pendant un fondu de 120 ms | L’essai attend la fin des animations |

### Contrôles de `52b40a9d`

- *Passe complète* [`51691819358`](https://github.com/jpfroud/MonApp/actions/runs/51691819358), **entièrement verte du premier coup** : Chromium 2 823 réussis, 0 échec, 3 non joués ; Firefox 2 787, 0 et 39 ; WebKit 2 789, 0 et 37. Serveur : 3 668, 0 et 68.
- *Image officielle* : `image.sh` réussi, 0 critique, 1 haute (CVE-2026-146838, sans correctif), 21 moyennes, 10 basses, 0 secret, aucune langue installée.
- *Retours* : 106 essais sur sept versions, 95 conformes, aucune erreur de page. Les onze autres sont attendus. Sept supposent une version qui ignore des contenus qu’elle connaît : `retour-lots`, `retour-consignes` et `retour-verrous … terminee` vers `c2e490e9` et `7d206f30`, `retour-lots` vers `7fd81eda`. Quatre cherchent un modèle publié sous une version qui n’en a pas : `retour-recadrage` vers `63cd2828` et les trois plus anciennes.
- *Bascules* : 24 remplacements avec quatre versions, dans les deux sens, 13 892 demandes, **aucun refus**, coupure de la liaison en direct de 289 ms au plus.
- *Windows*, PowerShell 7 sous Linux : `script-windows.mjs … neuf`, `… retours` (80 sur 80) et `guide-windows.mjs` réussis.
- *Deux langues*, *PostgreSQL*, *visiteurs*, *guide* : `deux-langues.mjs` aux deux largeurs, `check-compose-postgres.sh`, `postgres.mjs`, `visiteur-modele`, `visiteur-sso`, `guide.sh` pour sept départs. Tous réussis.
- *Non rejoués* : `deux-images.mjs` (dépôt privé), les 120 personnes, un vrai modèle d’IA, un vrai Windows, un vrai cluster.

### Relecture de sécurité, `c2e490e9` à `b1354600`

Par deux agents, dans le code seulement : **aucun défaut bloquant ni important**. `82735b17` et `52b40a9d` sont venus après. Pas relus : dépendances, textes des 28 modèles, marquages PostgreSQL. La relecture humaine reste à faire.

| Défaut mineur | À reprendre par |
|---|---|
| Après une déconnexion, un autre onglet du même compte peut réécrire la dernière vue : identifiants de tableaux, position, zoom. Aucun contenu | Lot 72 |
| La vue d’un visiteur peut partir jusqu’à 125 ms après le début d’un vote ; le serveur la refuse ou arrête le suivi. Antérieur | Lot 73 |

### Décisions prises pour `52b40a9d`

| Choix | Raison | Retour arrière |
|---|---|---|
| Refaire le gel pour un défaut rare, malgré une passe verte | Suivre une vue est au cœur d’un atelier, et la septième n’a pas ce défaut | Reprendre `82735b17`, dont l’image est gardée |
| `c0af0de1` retirée des versions de départ | Jamais publiée ; ses nouveautés sont rangées avec celles de `c2e490e9` | La remettre dans les listes |

## Septième préversion : `c2e490e9`, 24 décembre 2026

**En ligne depuis le 24 décembre 2026**, publiée par le propriétaire avec [son bouton](../../../docs/operations/bouton-preversion.md). Elle remplace `7d206f30`, la dernière en ligne, et `c0af0de1`, jamais publiée.

**Où est l’image.** [Passe 51602200317](https://github.com/jpfroud/MonApp/actions/runs/51602200317), artefact 17773868089, gardé **jusqu’au 24 mars 2027**. Empreinte : `sha256:095ae3281c505c93a9526c40c2a54aee0da988dbefc4b5d949aeffa4c8ae3b57`, la même dans le journal de la passe et dans le fichier.

**Contenu depuis `c0af0de1`** : lot 67 (grilles, visiteurs), lot 69 (anglais ouvert), lot 44 étape B1 (PostgreSQL en option), clavier de Safari. Pas l’étape C1 du lot 44.

### Contrôles de `c2e490e9`

- *Passe complète* `51601129923` : Chromium 2 702 réussis, 0 échec, 3 non joués ; Firefox 2 664, 0 et 41 ; WebKit 2 669, 0 et 36. Serveur : 3 592, 0 et 67. `CI Success` est rouge, sans essai en échec :
  - `security` : les deux alertes de l’exception EXC-04, plus bas ;
  - `unit-integration` : coupé à 15 minutes, essais finis ; l’essai de charge, sauté, a réussi ici sur le même code ;
  - `e2e (firefox, 6)` : coupé à 30 minutes, à trois essais de la fin, tous dans `zone-title-edit`. La passe `51607342166`, sur le même code de produit, les a joués : réussis, comme l’essai de charge.
- *T22 reste ouvert* : la passe du commit figé est rouge.
- *Image officielle* : `image.sh` réussi, 0 critique, 1 haute (CVE-2026-146838, sans correctif), 21 moyennes, 10 basses, 0 secret, aucune langue installée.
- *Retours* : 103 essais sur sept versions, 99 conformes. Les quatre autres sont attendus : `retour-consignes` et `retour-verrous … terminee`, au départ de `7d206f30` et de `c0af0de1`, supposent une version qui ignore ces contenus. Après `21e63d8a`, une grille dont on a supprimé un post-it reste bloquée jusqu’à la suppression d’un autre : déjà dans le guide, et l’essai le vérifie maintenant.
- *Bascules* : 74 remplacements, 21 996 demandes, **un refus**, coupure de la liaison en direct de 406 ms au plus.
- *Cause du refus, établie*, et sans doute celle de la sixième : `drain()` (`server/rolling.mjs`) ferme les connexions au repos de l’ancien serveur. Une demande que le relais envoie au même instant sur l’une d’elles reçoit `ECONNRESET`, donc 502. Pour le lot 44 : répondre `Connection: close` pendant un court délai avant de fermer.
- *Fausse alerte de l’essai* : un rédacteur semblait arrêté après deux bascules vers `7fd81eda`. Le serveur confirme une modification déjà enregistrée par `ack`, que `bascule-mesuree.mjs` ne lisait pas. Corrigé ; 24 mesures sur 24 ensuite.
- *Deux langues*, *PostgreSQL*, *guide* : `deux-langues.mjs` aux deux largeurs ; `check-compose-postgres.sh` 6 sur 6 ; `postgres.mjs` ; `guide.sh` pour sept départs ; `guide-windows.mjs` avec trois blocs PostgreSQL. Tous réussis.
- *Visiteurs* : `visiteur-modele` et `visiteur-sso` réussis.
- *Non rejoués* : `deux-images.mjs` (dépôt privé, hors de portée de la session), les 120 personnes, les cinq personnes sur trois moteurs, un vrai modèle d’IA.

### Relecture de sécurité, `c0af0de1` à `c2e490e9`

Par un agent : **aucun défaut bloquant ni important**. Une partie des changements, surtout des traductions, n’a été que survolée. La relecture humaine reste à faire. Les huit mineurs sont laissés :

| Défaut mineur | À reprendre par |
|---|---|
| Reprise vers PostgreSQL sans délai côté client | Lot 44 |
| Une maintenance faite pendant une coupure de la base n’est pas vue à la reconnexion | Lot 44 |
| Le contrôle de forme du schéma, au démarrage, est incomplet | Lot 44 |
| Un compte de service qui hérite de `REPLICATION` est accepté | Lot 44 |
| Reprise SQLite interrompue au moment du `COMMIT` : l’issue n’est pas dite | Lot 44 |
| Après 32 s d’attente, le message peut accuser à tort un autre Canevif | Lot 44 |
| Le jeton d’un visiteur reste dans l’état de l’onglet si le rechargement échoue | Lot 69 |
| La suite PostgreSQL peut être évitée par une proposition venue d’une copie du dépôt | Lot 44 |

### Exception acceptée : détection de secrets

Le propriétaire a accepté le 24 décembre 2026 d’écarter deux fausses alertes, et elles seules, jusqu’au 24 mars 2027 : ligne EXC-04 du [registre](../../../docs/security/controls.md). La passe du commit figé reste rouge, car elle date d’avant.

### Décisions prises pour `c2e490e9`

| Choix | Raison | Retour arrière |
|---|---|---|
| `PREVERSION_SUIVANTE` dans `preversion.yml` | Construire la suivante sans toucher à celle que le bouton propose | Retirer la variable |
| Refus rare à la bascule laissé tel quel | Une demande sur 21 996 ; changer `server/` aurait demandé un autre commit et tous les essais | Corriger dans le lot 44, refaire une préversion |
| PostgreSQL présenté comme un essai à part, sur une base vide | Plus lent, retour impossible, aucun cluster essayé | Étoffer le guide après l’étape C |
| Limites de temps de la CI relevées : essais du serveur de 15 à 25 minutes, Chromium et Firefox de 30 à 45 | Deux travaux ont été coupés sans aucun échec, l’un avant l’essai de charge, l’autre à trois essais de la fin | Remettre 15 et 30 |

## Sixième préversion : `c0af0de1`, 24 décembre 2026

**Jamais publiée** : remplacée par `c2e490e9` derrière le bouton. Elle était prête pour succéder à `7d206f30`.

**Où est l’image.** [Passe 51562857361](https://github.com/jpfroud/MonApp/actions/runs/51562857361), artefact 17759192397, gardé **jusqu’au 24 mars 2027**. Empreinte : `sha256:84c181924f4e34e8a1792f87adf0c7b323ab674b2eb98773d53e3071741273f7`, la même dans le journal de la passe et dans le fichier.

**Contenu depuis `7d206f30`** : lot 66 (fin), lot 67, lot 68, lot 44 étape A, clic droit des tableaux. Ni le choix de la langue (lot 69), ni PostgreSQL. `c0af0de1` ajoute à `10941c7f`, premier choix, deux corrections : au téléphone, la proposition de l’IA sur une sélection se retrouve après avoir montré un objet ; un vote effacé arrête le compte rendu en cours de lecture.

### Contrôles de `c0af0de1`

- *Passe complète* `51562798083`, lancée à la main sur ce commit : Chromium 2 578 réussis, 1 échec, 3 non joués ; Firefox 2 544, 0 et 38 ; WebKit 2 545, 1 et 36. Serveur : 3 511, 0 et 67. Détection de secrets verte. `CI Success` est rouge pour les deux échecs :
  - `board-recording:197`, Chromium : l’essai dessinait la vidéo avant sa première image. Reproduit 2 fois sur 48 sous charge, l’image juste arrivant 7 à 16 ms après ; 120 sur 120 une fois corrigé. Essai seul ;
  - `library-import-menu:50`, WebKit, déjà rouge sur `2da6d90d` : *défaut léger du produit, antérieur à cette version*. `focus()` reste sans effet quand une fenêtre se ferme à peine ouverte. Reproduit 4 fois sur 60 sous charge, 130 sur 130 une fois corrigé dans `Dialog` (`src/ui.tsx`). *Corrigé après le gel*, donc encore présent dans `c0af0de1`.
- *T22 reste ouvert* : la passe du commit figé est rouge.
- *Image officielle* : `image.sh` réussi, 0 critique, 1 haute (EXC-02), 21 moyennes, 10 basses, 0 secret, aucune langue installée.
- *Bascules mesurées* : dix-sept, 4 856 demandes, un refus (502 depuis `7fd81eda`). Non reproduit en treize autres passages. Piste non prouvée : le relais d’essai garde ses connexions et a pu en réemployer une que l’ancien serveur fermait. Aucun texte perdu.
- *Retours* : 79 essais sur 81. Les premiers portaient sur l’image construite ici depuis le même commit ; ceux vers `7d206f30`, `7fd81eda` et `63cd2828` ont été rejoués sur l’image officielle, avec le même résultat. Deux contrôles notent « NON » au départ de `7d206f30`, et c’est attendu : `retour-consignes` et `retour-verrous … terminee` supposent une version qui ignore les consignes mises en forme et les images privées, or `7d206f30` les connaît et les garde.
- *Nouveaux essais*, dans `scripts/agent/preversion-essais` : `retour-cartes-ia` (depuis `7d206f30`, `7fd81eda`, `63cd2828` et `e45dd7c3`), `visiteur-modele` (réglages par défaut du modèle OpenShift, puis coupés) et `guide-windows` (blocs PowerShell du guide, IA imitée comprise). Tous réussis.
- *Cinq personnes, trois moteurs*, depuis `7d206f30` : 31 contrôles sur 31, dont 40 gestes simultanés, l’envoi groupé de 60 objets et le retour en arrière.
- *IA* dans l’image, contre le faux modèle : vérification, création, compte rendu, question, journal sans contenu.
- *Commandes du guide* : six départs sur six, avec `oc` et `skopeo` imités.
- *Non rejoués sur ce commit* : `retour-general` (administration générale), les 120 personnes, un vrai modèle d’IA.

### Relecture de sécurité, `7d206f30` à `c0af0de1`

Par un agent : **aucun défaut bloquant ni important dans le code**. Deux textes de la modélisation des menaces disaient encore les liens visiteurs fermés par défaut : corrigés (TM-060, TM-061). La relecture humaine reste à faire.

| Défaut mineur | Suite |
|---|---|
| Un vote effacé pendant un compte rendu en plusieurs parties partait encore vers le modèle | Corrigé (`ai-whole-board.test`) |
| Une sélection refusée par l’IA lit jusqu’à 199 objets entiers sans compter dans la limite horaire | Laissé : freiné à 120 demandes par minute |
| Les essais d’options d’un serveur d’IA ne comptent pas et recommencent si tous échouent | Laissé |
| Au téléphone, une correction faite après avoir rouvert une proposition se perd par la croix | Laissé, dit dans le guide |
| Une réponse déjà reçue reste lisible si l’étape dont elle parle est masquée ensuite | Laissé, dit dans le guide |
| « Nommer la zone » peut remplacer un nom changé depuis la demande | Laissé : `Ctrl+Z` le rend |

## Cinquième préversion : `7d206f30`, 24 décembre 2026

**Mise en ligne par le propriétaire le 24 décembre à 7 h 47 UTC.** Elle remplaçait `7fd81eda`.

**Où est l’image.** [Passe 51501490196](https://github.com/jpfroud/MonApp/actions/runs/51501490196), artefact 17734022668, gardé **jusqu’au 24 mars 2027**. Empreinte : `sha256:cfabf24fff62b414426a684d312b197f3774683c5d33d16a1c7c82c8ff9bb677`, la même dans le journal de la passe et dans le fichier.

### Contrôles de `7d206f30`

- *Passe complète* `51501400060`, lancée à la main sur ce commit : Chromium 2 537 réussis, 0 échec, 3 non joués ; Firefox 2 502, 0 et 38 ; WebKit 2 503, 1 et 36. Serveur : 3 385, 1 et 67. Rouges, sans défaut du produit :
  - `sticky-quick-actions:819`, WebKit, déjà rouge sur `92925bed` : le centre du tableau de deux lignes tombe sur leur séparation ; si la poignée de redimensionnement y paraît avant le clic, Playwright attend sans fin. La première lecture, « WebKit trop lent », était fausse : l’essai découpé en quatre l’a montré (30 s, ou blocage, 3 fois sur 12 sous charge). Il vise maintenant une ligne. *Défaut mineur trouvé, corrigé après le gel*, donc encore présent dans `7d206f30` : un clic droit sur un trait, un bord ou un bouton « + » du tableau, ou sur l’en-tête et la barre d’un tableau dynamique, ouvrait le menu du navigateur au lieu de celui de Canevif (`table-cell-menu`, `dynamic-table`) ;
  - `private-heavy-reveal:138` : le droit retiré arrivait parfois après la fin. Corrigé dans `bb1e5caa`, essai seul ; 18 passages sur 18, six à la fois ;
  - détection de secrets : `846f5af3` seulement. Aucune exception. `CI Success` est rouge pour ces trois raisons.
- *Image* : `image.sh` réussi, 0 critique, 1 haute (EXC-02), 21 moyennes, 10 basses, 0 secret, aucune langue installée.
- *Retours* : 70 essais sur 70. `retour-lots` et `retour-general` ne visent pas `7fd81eda`, qui connaît déjà ces fonctions.
- *Bascules* `deux-images.mjs`, 5 versions sur 5, schéma inchangé. *Mesurée* dans les deux sens, `7fd81eda` et `63cd2828` : 0 refus, coupures de moins de 0,3 s, arrêt propre.
- *Commandes du guide* : 10 sur 10, au départ des cinq versions, avec `oc` et `skopeo` imités.
- *T22 reste ouvert* : la passe du commit figé est rouge.

### Relecture de sécurité, `7fd81eda` à `ebb6c20d`

Droits, mode privé, visiteurs, invitations et verrous, corrections finales des lots 58 à 65 comprises (`2bcd9d3e`, `089a9669`, `b4e07792`, `1542a753`, `d8dde43b`, `66c0f84e`, `5ed1e3b7`). Relecture par des agents : **aucun défaut bloquant ni important**. La relecture humaine reste à faire.

| Défaut mineur | Suite |
|---|---|
| Une panne du relais pendant le renouvellement de la session déconnectait la personne | Corrigé : la page réessaie, de plus en plus espacée, et reste en lecture ; seul un refus du serveur la ferme (`together-accidents`) |
| Changer la description d’un salon pouvait annuler le renommage fait par une autre personne | Corrigé (`room-notes.test`) |
| Une invitation annulée était dite « déjà utilisée » | Corrigé : « utilisée, annulée ou expirée » |
| Un visiteur en lecture peut recevoir l’identifiant, sans contenu, d’un objet créé puis supprimé sous une étape masquée (`server/visitor-links.mjs`, `projection.removed`) | Laissé : aucun contenu ne sort |

Ces corrections ont été relues à leur tour. Deux défauts importants y ont été trouvés et corrigés : un direct en panne vidait encore la page malgré une session valide ; après « Passer », la saisie d’un tableau dynamique ne suivait plus sa colonne quand quelqu’un en insérait une avant (`new-area-table-typing`).

**Lot 66, `ebb6c20d` à `7c6fb054`**, relu ensuite. Un défaut important, corrigé : une consigne d’étape vidée était refusée par le serveur et restait visible de tous (`presentation-outline-instructions.test`, `instruction-formatting`). Deux mineurs corrigés : une adresse à moitié en gras menait à un autre site ; la limite de 200 passages mis en forme n’était pas expliquée. Laissé, **à trancher par le propriétaire** : le PowerPoint modifiable contient aussi les étapes masquées, zones et planificateurs, pour un membre qui a le droit d’exporter. Ce membre reçoit déjà ce contenu avec le tableau ; le PDF par zones, lui, les retire.

**Lot 63, `aba100b4` à `c90b1c3f`**, révélation par parts, relue le 24 décembre. Aucune fuite, perte ni double publication trouvée. Un défaut important, corrigé : demandées ensemble, plusieurs révélations se suivaient sans laisser passer le reste ; elles prennent maintenant leur tour, par tableau (14 demandes ensemble : pire attente du serveur de 295 à 80 ms, et de 762 à 97 ms pour « Tout révéler »). Deux mineurs corrigés : une demande refusée échappait à la limite de débit ; une révélation commencée pouvait s’arrêter sur cette limite. Laissés, mineurs :

- une note écrite pendant une révélation lourde sans auteurs peut paraître hors de l’ordre des places ; cela dit quand elle a été écrite, pas par qui ;
- les lignes `:private:` d’un commit intermédiaire ne sont pas reprises : aucune préversion publiée ne les a écrites ;
- un visiteur d’un tableau trop lourd est prévenu à chaque part, au lieu d’une fois.

**Pas vérifié** : dictée ou composition tenue pendant toute une manche privée ; manche avec un visiteur en lecture, et avec deux serveurs ; exports faits dans le navigateur pendant une manche ; onglet dupliqué pendant une connexion SSO ; la file des relectures des visiteurs est commune à toute l’instance.

### Rouges de la passe `51477997448` (`5ad53724`)

Passe finie sur les trois moteurs. Chaque rouge du tableau a été reproduit ici.

| Rouge | Cause | Suite |
|---|---|---|
| `new-area-table-typing:231` | **Défaut du produit.** Après « Suivre des tâches », la frappe allait dans « Échéance » : la cellule choisie suivait l’ancienne colonne | Corrigé (`TableCellLayer.tsx`) |
| `content-library:360` | L’essai ignorait le choix du niveau de verrou. Accordé, il a montré un **défaut du produit** sous Firefox : « Annuler » restait annoncé indisponible après un verrou posé par le menu | Les deux corrigés (`use-lock-level.ts`) |
| `menu-lock-press:8`, `sticky-quick-actions:902` | Le propriétaire choisit maintenant le niveau du verrou pour tous les types | Essais accordés. Le premier passe par un éditeur, comme sa spécification |
| `external-board-paste:271` | Une plage de tableur devient un tableau privé pendant une manche | Essai accordé ; il vérifie aussi que des lignes de texte restent refusées |
| `table-view:60` | La barre du tableau, plus large, couvrait la cellule cliquée | L’essai clique dans la colonne voisine |
| `canvas-position-publication:34` | Le texte des formes, affiché en entier, couvrait le pixel lu | L’essai lit sous le texte |
| `facilitator-v3-release:29`, WebKit seul, une fois | Essai en retard sur le verrou étendu | Trouvé à la passe suivante, ci-dessous |
| Détection de secrets | Fausse alerte connue, commit `846f5af3` | Aucune exception ajoutée |

À surveiller aussi : `menu-lock-press:8`, essai accordé, a échoué une fois sur cinq ici sous WebKit, machine chargée ; le menu ne s’était pas ouvert.

**Passe `51489548129` (`c90b1c3f`, lots 63 et 66).** Aucun défaut du produit :

- `pictogram-picker:46`, trois moteurs : il ouvrait une catégorie dépliable, retirée par le lot 66. Essai accordé.
- `people-follow:452`, Chromium, une fois : un redimensionnement tardif fermait le menu, ce qui est voulu. Même échec reproduit en envoyant ce redimensionnement après la touche ; l’essai l’attend maintenant.
- `facilitator-v3-release:29`, WebKit, déjà vu sur `5ad53724` : l’essai voulait que le bouton « Verrouiller pour l’animation » manque après un retrait. Le verrou étendu le propose, à raison ; l’essai ne passait que s’il regardait pendant la vérification du verrou. Il vérifie maintenant la nouvelle protection, et que l’ancien contrat ne reçoit rien.
- Détection de secrets : fausse alerte connue (`846f5af3`) et elle seule, contrôle rejoué ici avec le même outil.

### Retours essayés avant le gel, tous rejoués sur l’image figée

Avec l’image de `ebb6c20d` et les vraies images d’avant, `retour-verrous.mjs` : `7fd81eda` et `856a63a`, manche terminée puis ouverte ; `63cd2828`, `e45dd7c` et `21e63d8`, manche terminée. Base relue à l’identique, aucun contenu privé montré, aucune erreur de page.

- **Consignes d’étape mises en forme** (lot 66), image d’essai `4761e5c4`, `retour-consignes.mjs`, vers les cinq versions : le texte et les listes se lisent. La mise en forme revient si le plan n’a pas été touché ; ajouter une seule étape là-bas l’efface de toutes les consignes. Le texte reste.
- **Manche pleine laissée ouverte** (lot 63, lignes `~private:`), image d’essai `c90b1c3f`, `retour-manche-pleine.mjs`, vers `7fd81eda` et `63cd2828`, 28 images de 0,5 Mo et deux auteurs. Sous l’ancienne version, aucun contenu dans la liaison, la lecture, l’historique, la copie, une version ni l’export. Au retour, le post-it écrit là-bas est relu et les images intactes reviennent. Écrire dans le post-it vide qui remplace une image la perd : inscrit au guide.
- **Révélation coupée au milieu**, même essai : arrêt brutal, puis arrêt propre (réponse 503). À chaque fois, les images parues le restent, les autres demeurent privées et lisibles par leur seul auteur, la manche reste ouverte. Redemandée, elle finit sans perte ni doublon.
- Chiffres en carré du lot 66 sous une version d’avant : repris de la fiche du lot, non rejoué ici.
- Sous une version d’avant, un membre peut lever le verrou d’animation d’un rectangle ou d’un tableau, pas celui d’un post-it. `managed-release-preflight` l’annonce avant le retour.
- Sous `e45dd7c`, `21e63d8` et `856a63a`, les post-it publiés après une manche portent des caractères invisibles dans leur texte : le type, la taille et l’empreinte du contenu.

### Décisions prises

| Choix | Autre option | Raison | Revenir en arrière |
|---|---|---|---|
| Une panne ne déconnecte plus | Garder la déconnexion après un délai | La page réessaie ; le serveur reste seul juge de la session | Remettre la condition dans `resumeRenewedSession` |
| Garder les réactions sur un post-it au verrou d’animation | Les bloquer | Le verrou protège le contenu et la place ; à confirmer par le propriétaire | Refuser la réaction côté serveur |
| Laisser un membre récupérer un objet verrouillé que l’animation a supprimé | Le réserver à l’animation | Il revient verrouillé ; à confirmer par le propriétaire | Refuser la récupération côté serveur |

## Quatrième préversion : `7fd81eda`, 23 décembre 2026

**Lecture de la passe `51322142261` (`f4b14aca`).** Deux rouges sur trois moteurs, deux essais en retard sur un choix du produit, aucun défaut :

- `sticky-quick-actions:77` attendait la teinte d’avant `2e63a6ad`, qui garde le texte lisible sur une note que la zone va prendre ;
- `canvas-sticky-appearance-selection:116` refusait la poignée d’une sélection mêlée, que `d8330074` a voulue. L’essai la tire maintenant : la note libre bouge, la verrouillée reste, la page le dit.

`area-in-place:104` et `board-dock-add` passent sur trois moteurs, déjà accordés par le lot 49. Restent les deux arrêts de Firefox, suivis ailleurs, et la fausse alerte de secret.

**Lecture de la passe `51339017534` (`4a2350e7`), WebKit pas fini.** Rouges nouveaux, rejoués :

- *Défaut du produit, corrigé.* `canvas-sticky-toolbar-placement:114` : la ligne « Surligner » poussait « Plus de couleurs » hors de vue au téléphone. Le bouton suit maintenant les encres, à 360 et à 390 px.
- *Essais en retard.* `board-synced-copies:95` ne reprenait pas l’en-tête du surlignage. `card-drop-position:111` ignorait le geste vu en direct : il le vérifie, puis vérifie que le serveur n’a rien reçu. `touch-tools:41` choisissait le tableau dynamique, ajouté avant « Tableau » dans le panneau. `canvas-comment-pins:165` mesurait le dessin avant la fin du mouvement. `actions-demand:205` ne validait pas l’explication du mode privé, comme `b3d83e26`.
- *Expliqué depuis.* `canvas-text-highlight:71`, rouge deux fois sur Chromium, à chaque essai avec 60 ms de retard : l’essai interrogeait le serveur, puis rouvrait le texte avant que la page ait reçu le « Rétablir ». La page refuse alors l’envoi avec un message et garde le brouillon. L’essai attend maintenant de voir le surlignage revenu.

**Séance d’usage à deux personnes**, 23 décembre 2026, Chromium, code `ac1b78ed`.

- *Corrigé.* La phrase de « Tableau dynamique » décrivait un autre tableau. Le plan et le journal le nommaient par ses en-têtes : ils disent son nom, s’il en a un à lui. La relecture a trouvé que la vignette d’une étape placée dans une zone masquée en montrait le contenu : elle montre le rideau.
- *Au lot 53.* Un post-it glissé sur la vue Colonnes passe derrière (corrigé depuis, voir plus bas). Au téléphone, avec deux vues, sa barre sort à droite, et la question de départ dépasse de quelques points. `Entrée` dans une cellule ajoute une ligne de texte au lieu de valider. L’en-tête est plus haut que ses icônes.
- *Au lot 51.* Un « Paragraphe » neuf paraît aussi gras qu’un « Titre » quand la police manque (graisse 550, `src/canvas-object-style.ts`).
- *Au lot 50.* Le menu des espaces dit « Personnel » alors que « Tous les espaces » est coché, et « Créer une organisation ».
- *Mineurs.* Le journal dit « Grille » pour un tableau. L’historique ne montre ni nom ni types d’un tableau dynamique. La couleur d’un visiteur change entre l’accueil, le tableau et un changement de droit.
- *Demandés par le pilotage, corrigés.* Un tableau dynamique neuf mesurait 720 de large au téléphone : il se pose à la largeur de l’écran. Un modèle qui dépasse la vue se montre entier dès qu’il est posé (`src/templates/template-view.ts`) ; la vue ne bouge pas s’il tient, ni si la personne regarde déjà ailleurs.
- *Regardés aussi*, après fusion des modèles : les trois modèles posés à 1440, « Partager » et ses réglages avancés, « Personnes » et la page d’une personne, à 1440 et 390 px. Un détail, au lot 50 : au téléphone, la case à cocher touche l’avatar.
- *Pas essayé à la main.* Neige, exports, formes d’infrastructure, icônes de près, vote, mode privé, tableau de 100 lignes, Firefox et WebKit, et ce que la branche a reçu après `ac1b78ed`.

**Retour vers `63cd2828`, essayé avec les vraies images** (`e68ebcc5`, avant le gel), `scripts/agent/preversion-essais/retour-lots.mjs` : grand tableau, tableau dynamique, liaison vers une cellule, surlignage, modèle publié, lien visiteur de trente jours, contrats facultatifs installés. Tout se relit à l’identique, dans les deux sens. L’ancienne image démarre malgré les contrats en mode classique et refuse le mode roulant (`rolling_schema_incompatible`), comme le guide le dit. Rejoués aussi, sans écart : `retour-recents`, `retour-contenus`, `retour-nouveautes` et les quatre cas de `retour-atelier`. À refaire sur l’image gelée.

**Un objet lâché sur un tableau passe devant lui.** Vu sur l’image : des post-it, puis un tableau ajouté, puis un post-it rangé dedans ; il disparaissait derrière, pour tout le monde. Il monte d’un niveau, pendant le geste et au lâcher ; une seule annulation rend tout. Sur la vue Colonnes, il se voit et prend le choix de la colonne visée. `landingOnTables` dans `src/table-contents.ts`. Écarté : créer les tableaux au fond, qui les cacherait derrière une image ou une forme de fond. La relecture a fait corriger : une annulation demandée avant la réponse du serveur, qui ne rendait qu’une partie du geste (l’ajustement de la case compris, défaut plus ancien) ; ce qu’une zone ou un tableau emporte, qui aurait changé de niveau ; une liaison restée derrière ; la colonne visée d’un tableau tourné. Une seconde relecture : un autre geste glissé avant la réponse du serveur mêlait les annulations ; l’étape automatique est maintenant rangée derrière le geste qu’elle complète. Limites : sans objet à relever, une annulation demandée avant l’ajustement de la case ne le défait pas, comme avant ; dans un tableau dynamique, un clavier tactile n’a plus de retour à la ligne ; pendant le geste, les autres personnes le voient encore passer derrière ; sur la partie d’une vue Colonnes qui dépasse le bas du tableau, un post-it n’est pas pris.

**Petits défauts du relevé d’usage, corrigés.** Entrée valide une cellule de tableau dynamique et descend, Maj + Entrée va à la ligne ; un tableau de cellules ordinaire garde Entrée pour aller à la ligne. Le journal dit « Tableau ». Sans espace, le menu des espaces coche « Personnel », comme son bouton. À 390 px, la case à cocher de « Personnes » ne touche plus l’avatar. Laissé : la couleur d’un visiteur change encore entre l’accueil et le tableau.

**Lecture de la passe `51352667830` (`e68ebcc5`).** Chromium entier, un rouge : `canvas-text-highlight:71`, expliqué plus haut. Firefox : trois arrêts du navigateur pendant l’analyse d’accessibilité, `administrators:31` s’ajoute aux deux suivis ailleurs. WebKit : `moving-gif:51`, essai trop pressé, qui lisait la couleur avant que l’image fixe soit peinte ; il l’attend, puis vérifie que rien ne bouge.

**Décisions prises en autonomie.**

- Les brouillons de `docs/operations/*-preversion-suivante.md` ont pris la place des fichiers sans suffixe, que lit le bouton : `63cd2828` est en ligne depuis le 23 décembre, 15 h 12 UTC.
- Une fois commencé au téléphone, un tableau dynamique garde des colonnes d’au moins 160 : à la largeur de l’écran, quatre colonnes cachaient leurs titres sous leurs commandes. On le parcourt donc de côté.
- Le nom « Tableau », donné à la naissance, ne sert pas de titre : plusieurs étapes du plan se ressembleraient.

### Dernières corrections avant le gel, 23 décembre

- **Relecture de sécurité des lots 56 et 57** : aucun défaut bloquant, trois à corriger, corrigés. Une invitation collée dans une cellule (menu, Ctrl+V, plage) devient « Tableau Canevif », et « Ajouter un lien » la refuse. La première modification d'une cellule est gardée au rechargement, comme les suivantes. Une commande demandée sur un texte refusé attend sa correction au lieu de toucher le texte de l'autre personne.
- **Frappe perdue après Gras ou Ctrl+B** : reproduite sans retard réseau, environ une fois sur dix. La cellule repart maintenant du texte qu'elle vient d'envoyer.
- **Lien visiteur retiré pendant l'ouverture** : la page restait affichée jusqu'à 10 secondes ; elle se ferme aussitôt.
- **Fin d'un suivi** : la dernière vue reçue pouvait annuler le premier déplacement de la personne libérée.
- **Passe 51361692274** : les autres rouges venaient d'essais qui cherchaient encore « Grille » ou l'ancien menu des espaces, et des pannes connues de Firefox. `new-area-table-typing:202` (Firefox, une fois) ne s'est pas reproduit en douze passages chargés.
- **Points de liaison** : ils disparaissaient pendant la saisie. Ils restent ; en tirer un valide le texte, puis relie, et une annulation ne retire que la liaison. Le réglage est rallumé pour tous (clé `v2`) et seul son interrupteur le change.
- **Réparation de l'administration générale** (lot 58), relue : elle ferme aussi les accès publics d'un compte suspendu pendant que la protection manquait, et le journal la note. Si tous les objets du contrat ont disparu, la base se lit comme jamais équipée : il faut déjà pouvoir écrire dans le fichier.

### Contrôles de `7fd81eda`

- *Image* `sha256:3042a007…`, passe `51390101627`, artefact 17686093175, gardé 90 jours. Rejoués sur elle : `image.sh`, 32 retours et le lien au droit changé vers `63cd2828`, `e45dd7c`, `21e63d8` et `856a63a`, quatre bascules, `retour-general`, `visiteur-sso`, `bascule-mesuree` dans les deux sens, et les 20 essais du mode privé.
- *Suite produit* : 3 270 réussis, 0 échec, 67 non joués.
- *Passe complète* `51389815759` : Chromium 2 437 réussis et 4 échecs, Firefox 2 398 et 9, WebKit 2 405 et 4. Neuf parcours, aucun défaut du produit :
  - en retard sur le produit, accordés après le gel : `mermaid-mindmap-import:39` et `board-mermaid-export:151` (couleur par branche), `table-copies:236` et `presentation-plan:190` (commandes rangées dans « Tableau » au clic droit sur une cellule) ;
  - plantage de Firefox après axe : `organization-guest-files:24`, `organization-space-colors:51`, `administrators:31`, `application-administration:61`. Sans axe, ces quatre fichiers passent cinq fois de suite ;
  - `version-rich-cells:17`, Firefox : l'essai demandait l'adresse d'une copie pendant que la page l'ouvrait. Il attend maintenant cette ouverture. L'aide `showVersion` attend aussi la frise avant de compter ses repères.
- *Détection de secrets* : rouge sur `846f5af3` seulement, contrôle rejoué ici avec le même outil. Aucune exception.
- *T22 reste ouvert* : la passe du commit figé est rouge, et le plantage de Firefox n'a pas de cause trouvée.
- *Essais joués dans l'image* : elle fixe `CANEVIF_SECURE_COOKIES=1`, ce qui interdit d'ajouter une personne sans invitation. Passer `CANEVIF_SECURE_COOKIES=0` pour jouer un essai qui le fait.
- *Copie préparée pour la connexion obligatoire* : le conteneur la refuse tant qu'elle n'est pas en `0660`, comme le dit le [runbook](../../../docs/operations/runbook.md).

### Décisions prises pour `7fd81eda`

- `CANEVIF_VISITOR_LINKS` et `CANEVIF_VISITOR_CONTRIBUTION` gardent leur valeur de départ dans les modèles. Le passage à 1 a été demandé par le pilotage juste avant le gel, puis refusé par le contrôle automatique de cette session : le propriétaire décidera. Le guide passe déjà ces deux paramètres à 1.
- La mesure d'interruption garde un client d'essai : elle dit ce que fait le serveur, pas le délai de reconnexion de la page.
- Laissé, mineur : la molette ne fait rien quand le pointeur est juste sur la ligne entre deux rangées d'un tableau de cellules.

## Troisième préversion : `63cd2828`, 23 décembre 2026

- *Pourquoi ce commit.* Il corrige des défauts de sécurité que portent aussi `e45dd7c`, `21e63d8` et `856a63a` ; le guide le dit et conseille la mise à jour.
- *Image* `sha256:0db464b4…`, passe `51311676884`. Rejoués sur elle : `image.sh`, 21 retours vers les trois versions, dix bascules, `guide.sh` pour les trois.
- *Passe complète* `51311650504`. Sa détection de secrets est rouge sur la fausse alerte connue (`846f5af3`), sans exception : accord du propriétaire attendu.
- *Laissé à la suivante.* Pendant une manche privée, le texte d’une grille liée, de sous-titres ou d’une zone préparée que l’on révèle se voit encore (`667b3391` le corrige).

## Préversion suivante : marche à suivre

Modèle à suivre : la onzième corrigée, `17b1daab`, plus haut.

1. **Choisir le commit.** Le dernier de la branche, une fois que plus aucune session ne pousse. Sa passe `product.yml` doit être entièrement verte : `node scripts/agent/ci-report.mjs <passe> --causes`. Chaque échec est expliqué ; un défaut du produit fait changer de commit. Lancée à la main (`workflow_dispatch`), la passe ne prend pas la file de la PR, et un push ne l’annule pas.
2. **Construire l’image.** Écrire l’identifiant complet du commit dans `PREVERSION_SUIVANTE` (`.github/workflows/preversion.yml`) et pousser : ce que le bouton propose ne change pas. On peut le faire pendant la passe ; l’image ne vaut que si elle finit verte. L’artefact est gardé 90 jours. Le télécharger, puis lancer `scripts/agent/preversion.sh` avec `PREVERSION_IMAGE`. L’empreinte doit être la même dans le journal de la passe et dans le fichier.
3. **Contrôler la faille.** Lire d’abord la [page de Debian](https://security-tracker.debian.org/tracker/CVE-2026-146838) : un correctif met fin à l’accord, il faut alors reconstruire. Sinon, l’accord [EXC-02](../../../docs/security/controls.md) couvre les préversions de recette jusqu’au 21 janvier 2027, si CVE-2026-146838 est la seule faille haute et si aucune langue n’est installée. Ajouter le commit et l’empreinte à sa ligne. **Toute autre faille haute ou critique : s’arrêter et demander au propriétaire.**
4. **Jouer les essais** sur l’image et le ZIP de l’étape 2. Lancer Docker à la main (`dockerd`), puis, depuis la racine du dépôt :

   ```bash
   eval "$(scripts/agent/tls-certs.sh)"                       # dans chaque terminal
   e=scripts/agent/preversion-essais; image=canevif:recette-<sha7>
   TRIVY_IMAGE=… TRIVY_CACHE=… $e/image.sh <dossier>
   $e/guide.sh <dossier>
   $e/https-postgres.sh $image
   node $e/deux-langues.mjs $image <captures> 1440 390        # puis 390 1440
   node $e/postgres.mjs $image <dossier>/paquet <captures>
   node $e/visiteur-modele.mjs $image kubernetes/exemple <captures>
   node $e/visiteur-sso.mjs $image <captures>
   node $e/guide-windows.mjs <dossier> canevif:recette-52b40a9
   node $e/script-windows.mjs <dossier> neuf                  # puis suite, pannes, coupures, remises, avec <dossier de 52b40a9d>
   node $e/script-windows.mjs <dossier> versions <dossier d’une version PostgreSQL plus ancienne>
   KUBECONFIG=… node $e/script-kubernetes.mjs <dossier> <dossier d’une version PostgreSQL plus ancienne>        # puis avec « pods »
   KUBECONFIG=… node $e/passage-rate.mjs <dossier> <dossier d’avant le changement de nom> servi   # puis servi pods, sauvegarde, muette, sale, linux
   KUBECONFIG=… node $e/reste-ancien-nom.mjs <dossier> <dossier de 4b484701> un <dossier de 17b1daab>   # puis pods ; puis les deux avec SCRIPT=linux, sans le dernier dossier
   node $e/script-windows.mjs <dossier> ancien-nom <dossier de 4b484701>
   IMAGE=$image NODE_IMAGE=kindest/node:v1.34.3 tests/kubernetes/epreuves.sh prepare   # puis joue, puis efface
   ```

   - Chaque commande sort avec 0. Un seul essai Windows à la fois : ils partagent le port 8443, et comptent les conteneurs `canevif`.
   - `script-kubernetes.mjs` demande un cluster kind dont le contexte s’appelle `docker-desktop`, avec l’image de PostgreSQL déjà copiée. `epreuves.sh` fabrique le sien, et demande la commande `ip` (paquet `iproute2`).
   - `passage-rate.mjs` provoque l’échec d’une mise à jour et compte les écritures confirmées. Compter 10 à 40 minutes par essai : les attentes des scripts sont les vraies. Un seul `sale`, `muette` ou `linux` à la fois par cluster : ils touchent toutes les bases du nœud. Il ne sert qu’entre deux noms.
   - Pour kind, prendre `kindest/node:v1.34.3`.
   - `SUIVANTE=canevif:recette-<sha7 d’avant>`, donné à `prepare` et à `joue`, fait passer `epreuves.sh` d’une vraie version à l’autre : « mise-a-jour » revient à l’ancienne, « retour » ramène à la nouvelle.
   - Vers une version sur SQLite, seul le retour à l’ancienne installation s’éprouve : aucune donnée ne passe d’une base à l’autre. Les essais de bascule et `deux-images.mjs` ne servent plus.
5. **Vérifier le ZIP seul.** Sur ses seuls fichiers : chaque module `.mjs` se charge, chaque Compose et chaque surcouche se rendent.
6. **Écrire le guide suivant** à partir de `guide-preversion.md` : version remplacée, nouveautés lues dans le code, étapes à essayer, défauts connus, retour. Si l’installation change, le garder dans `guide-preversion-suivante.md` jusqu’à l’étape 7. `guide-windows.mjs` attend dix blocs PowerShell hors Kubernetes. La commande à coller doit être la même dans le guide et sur la page, où le numéro court s’écrit en clair : `tests/windows/canevif.mjs` le vérifie.
7. **Pousser ensemble** le guide, `controles-preversion.md`, `page-preversion.md`, la ligne EXC-02 et `PREVERSION_COMMIT`, égal à `PREVERSION_SUIVANTE`. Vérifier d’abord avec `preparer.mjs` en local, sans rien publier. Le propriétaire appuie ensuite sur [son bouton](../../../docs/operations/bouton-preversion.md). Aucune session n’appuie, et GitHub refuse aux sessions de créer une page (403) : ne pas chercher à le contourner.

**Où trouver les images.** `856a63a` : fichier ZIP de sa [préversion](https://github.com/jpfroud/MonApp/releases/tag/recette-canevif-856a63a). `21e63d8` : artefact 17610215995, `e45dd7c` : artefact 17633703753, tous deux jusqu’au 23 mars 2027. `63cd2828` : artefact de la passe `51311676884`, même durée. `7fd81eda` : artefact 17686093175, même durée. `7d206f30` : artefact 17734022668, `c0af0de1` : artefact 17759192397, `c2e490e9` : artefact 17773868089, tous trois jusqu’au 24 mars 2027. `52b40a9d` : artefact 17810962208, `aa058e7f` : artefact 17843566182, `8847ed90` : artefact 17864995084, `4b484701` : artefact 17867867807, `d26589d4` : artefact 17875564126, tous cinq jusqu’au 25 mars 2027. `17b1daab` : artefact 17884771020, jusqu’au 26 mars 2027. `f71e6d6` : à reconstruire avec `preversion.sh`. Trivy : `aquasec/trivy@sha256:790fd66d1697395d8693d1acaa1ea702406a20f109b6fc7bac8db623eca6c06c`, base des failles à télécharger avec `image --download-db-only`.

**Corrigé après `21e63d8`** : la lecture d’un prototype, qui attendait une seconde par écran (`a515309d`). Pour les autres défauts du guide, voir les fiches des lots livrés depuis.

## Préversion `e45dd7c`

**Remise au propriétaire le 23 décembre 2026**, dans la session du lot, qui ne l’a ni installée, ni mise en ligne. Elle remplace `21e63d8`.

**Où est l’image.** [Passe 51266714900](https://github.com/jpfroud/MonApp/actions/runs/51266714900), artefact 17633703753, gardé **jusqu’au 23 mars 2027**. Empreinte : `sha256:2f5a3275ee59df03559eb1911dd12d6280f8c5fa08d02932dcf2e908b3e37cdd`, la même dans le journal de la passe et dans le fichier. Pour refaire les quatre fichiers ou le lien de publication, reprendre les commandes de `21e63d8`, plus bas, avec cet artefact et le commit `e45dd7c3e8224572fea8ce839939f68b66d2d37d`.

**Premier candidat écarté : `a13a9689`.** Sa passe n’avait que deux échecs, mais un texte en cours de frappe au lancement du mode privé y restait lisible par les autres. Reproduit sur son image, corrigé dans `e45dd7c`.

### Contrôles de `e45dd7c3`

| Contrôle | Résultat |
|---|---|
| Passe hébergée 51266299275 | Hors navigateur : tout vert, 2 730 tests réussis, 0 échec, 63 non joués. Chromium 2 017 réussis, 33 échecs, 3 non joués ; Firefox 1 988, 32 et 33 ; WebKit 1 988, 33 et 32. `CI Success` rouge, causes ci-dessous |
| Scan de l’image, base des failles du 23 décembre 2026 | 0 critique, 1 haute (CVE-2026-146838, [EXC-02](../../../docs/security/controls.md)), 21 moyennes, 10 basses, 0 secret. Aucune langue installée |
| Conteneur sans privilège, lecture seule | Réussi ; 52 tests réussis dans l’image, 2 non joués |
| Bascule et retour, deux images sur un même volume | 9 versions sur 9 : `21e63d8`, `f71e6d6`, `856a63a`, `2c14539`, `6133d67`, `b101c3d`, `68d187e`, `55ff74e`, `f547f00` |
| Retour à `21e63d8` et à `856a63a`, vraies images | Quatre états d’atelier, nouveautés de `21e63d8`, contenus arrivés depuis : base relue à l’identique dans les deux sens, aucune erreur de page |
| Essais de retour du dépôt, `board-tags` et `facilitation-rollback` | 14 sur 14 contre `856a63a`. Ils ne s’appliquent pas à `21e63d8` : ils supposent une version qui ignore ces fonctions |
| Commandes du guide | 10 contrôles sur 10, au départ de `21e63d8` puis de `856a63a`, avec `oc` et `skopeo` imités |
| Défauts connus rejoués sur l’image | Corrigés : mode privé pendant une saisie, deux personnes dans le même post-it, réponse à un commentaire et nom de version au clavier. Restent : texte perdu au rechargement, pages de PDF que `Ctrl+Z` ne retire pas |

**Causes des échecs.** 29 par moteur comparent la vue envoyée à `{ x, y, zoom }`, alors que le lot 27 y ajoute `width` et `height`. `comment-mode:319` attend l’ancien message au téléphone, `zone-palette:194` l’ancienne taille d’une zone à 390 px : deux changements voulus du lot 27. Ces 31 essais s’arrêtaient là. Corrigés dans une copie de `e45dd7c3`, ils passent sous les trois moteurs, étapes suivantes comprises ; `sticky-frame-drop:348` échoue encore parfois sous Firefox, car il lit `sent` avant que Playwright ait signalé l’envoi. Avec une attente à cet endroit : 4 sur 4. Les corrections sont poussées avec cette fiche. Restent `content-library:820` et `facilitator-lock:231` (Chromium), expliqués plus bas, et `moving-gif:51` sous WebKit, qui arrête l’image une fraction de seconde après l’avoir lue ; rejoué, 4 sur 4.

**Trouvé au retour, écrit dans le guide.** Sous les deux anciennes versions, une étape masquée du plan est livrée à un visiteur en lecture seule. Servir l’ancienne avec `CANEVIF_VISITOR_LINKS=0` l’évite : essayé. Une grille mêlée ne se déplace pas, sous `21e63d8` non plus ; y supprimer un post-it peut la laisser bloquée au retour de la nouvelle version, jusqu’à la suppression d’un autre post-it.

**À corriger, pour le lot 24.** `facilitator-lock:231` échoue à chaque fois depuis la file de commandes : si un collègue verrouille la même sélection entre l’appui et le relâchement du bouton, le clic la déverrouille sans message. La commande part de l’état au relâchement ; elle devait garder l’intention vue à l’appui. `content-library:820` échoue souvent : l’essai choisit tout avant que l’objet reçu du serveur soit affiché.

**Pas essayé** : vrai cluster OpenShift, vrais `oc` et `skopeo`, vrai Safari, vrai téléphone, 120 personnes à la fois, milliers de comptes. L’effet d’un changement de fond sur un tableau mis en forme, sous `21e63d8`, a été vérifié avec son code, pas à l’écran.

### Décisions prises pour `e45dd7c`

| Choix | Autre option | Raison | Revenir en arrière |
|---|---|---|---|
| Prendre la tête de la branche au démarrage de sa passe | Garder `a13a9689`, déjà contrôlé | Il laissait lire un texte privé | Remettre `a13a9689` dans `PREVERSION_COMMIT` ; à éviter |
| Conseiller de couper tous les liens visiteurs pendant un retour | Retirer les liens tableau par tableau | Un seul réglage, à la main de qui installe | Modifier le guide |
| Le banc d’essai sert le tableau en HTTPS quand il le faut | Ne pas essayer les visiteurs | Un lien visiteur exige une adresse HTTPS | Retirer `secure` de `banc.mjs` |

## Préversion `21e63d8`

**Remise au propriétaire le 23 décembre 2026**, dans la session du lot, après son accord sur la faille CVE-2026-146838 ([EXC-02](../../../docs/security/controls.md)). La session ne l’a ni installée, ni mise en ligne. Cette préversion remplace `f71e6d6`. Le premier candidat, `9c5e23df`, a été écarté : deux post-it choisis avec Maj dans l’ordre inverse de leur création refusaient de glisser ensemble, et « Vider le contenu » était refusé juste après un déplacement. Les deux sont corrigés dans `21e63d8a`, essayés sur l’image.

**Où est l’image.** [Passe 51204641477](https://github.com/jpfroud/MonApp/actions/runs/51204641477), artefact 17610215995, `canevif-image-a-valider-21e63d8ad7b00ed14f2b970b1d739d987cff4315`, gardé **jusqu’au 23 mars 2027**. Empreinte de l’image : `sha256:86a6613a99ad341fb975279f2c14191e7ff9cd10c02447e878c20c2153721e94`, la même dans le journal de la passe et dans le fichier. Le dépôt est public : toute personne connectée à GitHub peut télécharger cet artefact. Il ne contient ni secret ni donnée.

**Refaire les quatre fichiers à remettre**, avec cette image et sans la reconstruire :

```bash
gh api repos/jpfroud/MonApp/actions/artifacts/17610215995/zip > image.zip && unzip image.zip -d image
PREVERSION_IMAGE=image/canevif-linux-amd64.tar PREVERSION_GUIDE=docs/operations/guide-preversion.md TRIVY_IMAGE=… TRIVY_CACHE=… \
  scripts/agent/preversion.sh 21e63d8ad7b00ed14f2b970b1d739d987cff4315 <dossier neuf> docs/operations/controles-preversion.md
```

Lien de publication prérempli, pour le propriétaire, avec le texte de [page-preversion.md](../../../docs/operations/page-preversion.md) :

```bash
node -e 'const [c, p] = process.argv.slice(1), q = encodeURIComponent, s = c.slice(0, 7); console.log(`https://github.com/jpfroud/MonApp/releases/new?tag=recette-canevif-${s}&target=${c}&title=${q("Canevif — recette " + s)}&prerelease=1&body=${q(require("fs").readFileSync(p, "utf8"))}`)' \
  21e63d8ad7b00ed14f2b970b1d739d987cff4315 docs/operations/page-preversion.md
```

### Contrôles de `21e63d8a`

| Contrôle | Résultat |
|---|---|
| Passe hébergée 51203347184 | Hors navigateur : tout vert, 2 254 tests réussis, 0 échec, 61 non joués. Chromium 1 546 réussis, 1 échec, 4 non joués ; Firefox et WebKit 1 523 réussis, 0 échec, 28 non joués chacun. `CI Success` rouge pour `first-steps:175` sous Chromium, qui vient du test : le guide de démarrage ignore un clic pendant 500 ms, et une machine lente clique après. Avec une attente ajoutée, 0 et 200 ms réussissent, 800 ms échoue au même endroit |
| Scan de l’image | 0 critique, 1 haute (CVE-2026-146838, sans correctif), 21 moyennes, 10 basses, 0 secret. Aucune langue installée |
| Conteneur sans privilège, lecture seule | Réussi ; 52 tests réussis dans l’image, 2 non joués |
| Bascule et retour, deux images sur un même volume | 8 versions sur 8 : `f71e6d6`, `856a63a`, `2c14539`, `6133d67`, `b101c3d`, `68d187e`, `55ff74e`, `f547f00` |
| Sauvegarde | Réussie avec `856a63a`, `f71e6d6` et `21e63d8` ; 540 éléments de schéma dans les trois |
| Retour à `856a63a` et à `f71e6d6`, vraies images | Vote ouvert, mode privé, les deux terminés, puis données nouvelles : base relue à l’identique dans les deux sens, aucune erreur de page |
| Essais de retour du dépôt, `board-tags` et `facilitation-rollback` | 14 sur 14 contre chacune des deux versions |
| Commandes du guide | 10 contrôles sur 10, au départ de `856a63a` puis de `f71e6d6`, avec `oc` et `skopeo` imités |

**Le lot 14 ne change pas le schéma SQLite** : il range ses réglages dans une ligne close de `board_activities`.

**Ce qu’un retour fait perdre.** Rien par lui-même. Dans trois cas, l’ancienne version ne rend pas un contenu, essayés sur les vraies images :

- supprimer un post-it de plus de 8 étiquettes : « Récupérer » répond 400. Dans la nouvelle version, il revient encore pendant 30 minutes ;
- vouloir récupérer un post-it supprimé d’une grille avant le retour : 409. Même délai dans la nouvelle version ;
- avec `856a63a`, terminer un vote ou un mode privé resté ouvert : bulletins sans résultat, notes sans mise en forme.

Une version enregistrée avant le retour se rouvre en entier sous l’ancienne, étiquettes comprises. Le reste est masqué puis revient : animateurs, outils masqués, son commun, couleurs d’étiquettes, bibliothèque.

**Défauts connus revus sur l’image.** Ceux du [guide](../../../docs/operations/guide-preversion.md#défauts-connus) ont tous été reproduits sur `21e63d8`, le 23 décembre. `Ctrl+Z` n’est plus ignoré : essayé juste après un glisser, une suppression, une saisie et une flèche, puis trois fois de suite, avec 0, 400 et 1 000 ms de délai dans chaque sens. Sur huit suites de deux commandes rapides, à 250 et 1 000 ms, une seule est refusée : glisser juste après avoir groupé, avec le message « Attendez la fin de la synchronisation… » (lot 24). Un prototype de deux écrans met 1 003 à 1 005 ms à changer d’écran sous Chromium, 12 mesures sur 12 ; corrigé après cette version par `a515309d`.

**Pas essayé** : vrai cluster OpenShift, vrais `oc` et `skopeo`, vrai Safari, vrai téléphone, 120 personnes à la fois.

### Décisions prises pour `21e63d8`

| Choix | Autre option | Raison | Revenir en arrière |
|---|---|---|---|
| L’image est construite et gardée 90 jours par `.github/workflows/preversion.yml`, au changement de ce fichier | La construire ici seulement | Elle ne doit pas disparaître avec le conteneur de la session, et celle qui est contrôlée est celle qui est remise | Supprimer le fichier ; les artefacts expirent seuls |
| Proposer un commit plus récent que `9c5e23df` | L’écrire en défaut connu | Le défaut se voit dès le premier rangement de post-it, et la correction existait. La session de pilotage a tranché | Remettre `9c5e23df` dans `PREVERSION_COMMIT` |
| Les contrôles du paquet sont dans `docs/operations/controles-preversion.md` | Les garder hors du dépôt | Le guide complet se refait depuis le dépôt seul | Supprimer le fichier |
| Les essais de retour sont rangés dans `scripts/agent/preversion-essais/` | Les laisser dans la session, comme prévu | Ils auraient disparu avec elle, et les récrire coûterait plus cher. Rejoués depuis le dépôt sur l’image remise : mêmes réponses | Supprimer le dossier |

## Préversion `f71e6d6`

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
- Une phrase du guide est plus récente que le paquet remis : ne pas copier `canevif.sqlite` seul à la main. Le chemin du guide n’est pas concerné, car il sauvegarde avec `scripts/backup.mjs`. L’intégration l’a mesuré après un arrêt forcé : 338 tableaux sur 338 avec la sauvegarde, 337 avec le fichier seul.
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

- **Mise en ligne de `21e63d8`** : facultative, par le propriétaire. Étiquette `recette-canevif-21e63d8` sur `21e63d8a`, quatre fichiers, case « pre-release ».
- **Focus rendu à l’image suivante**, encore à deux endroits : sélecteur de réactions et `FrameParentControl`. Un menu ouvert entre-temps peut se refermer.
- Passe verte sur les trois moteurs : reprise par l’intégration. Tous les échecs Firefox et WebKit de la passe 51160758194 sont corrigés. Les autres fichiers n’ont pas été rejoués ici sous Firefox et WebKit après les fusions.

**Refaire une préversion** : [marche à suivre](#préversion-suivante--marche-à-suivre).
