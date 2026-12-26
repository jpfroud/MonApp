# Lot 86 · Un dépôt professionnel et la version 1.0.0

**But.** Tâche T101. Demande du propriétaire, 26 décembre 2026 : « je pense qu'on peut partir sur une vraie version et mettre le repo à jour en niveau README comme si le produit était fini. Je ne veux plus de trucs de recettes ou des mots qui sont restés sur un repo de travail. Je veux quelque chose de professionnel qui montre en un clic, en un coup d'œil, ce que fait le projet, les commandes pour le tester rapidement, etc., etc. »

**État.** Étape 1 livrée. Étape 2 : version 1.0.0 gelée sur `fac3cc08`, prête au bouton du propriétaire.

## Étape 1 · Résultat

- README court en français et en anglais, avec six captures réelles : `node scripts/agent/captures.mjs` les refait. Noms et contenus inventés. L’application n’a pas de thème sombre : captures claires seulement, sans animation.
- Guide d’utilisation dans les deux langues, écrit depuis l’aide de l’application par `node scripts/user-guide.mjs`. Un essai échoue s’il n’est plus à jour. Il remplace la longue liste de l’ancien README, dont plusieurs noms de commandes n’existaient plus.
- CONTRIBUTING, SECURITY, CODE_OF_CONDUCT, CHANGELOG, `docs/README.md` par public, modèles de tickets.
- The Unlicense, choisie par le propriétaire (D-007). `THIRD-PARTY-NOTICES.txt` est refait par la construction de l’image avec ses dépendances exactes. La licence de Node.js est ajoutée à l’image.
- Un essai suit chaque lien relatif et chaque ancre des documents (`tests/starter/test_links.py`), hors spécifications et journal daté.

### Commandes citées dans le README

| Commande | Jouée ? |
|---|---|
| `docker compose up --build` | En deux temps, le bac à sable imposant un proxy : image construite depuis le même `Dockerfile`, puis `compose.yaml` démarré avec elle par `scripts/check-compose-postgres.sh` |
| `canevif.ps1`, `canevif-kubernetes.ps1` | Pas dans ce lot. La CI les joue sous un vrai Windows, avec Docker et Kubernetes imités |
| `kubectl apply -k` | Pas dans ce lot. La CI valide chaque surcouche et joue un cluster jetable |
| `pnpm install`, `pnpm dev` | Oui : la page et `/api/health` répondent |

## Licences tierces

Aucune n’empêche The Unlicense pour le code de Canevif. Chacune garde ses conditions sur sa part.

| Composant | Licence | Ce qu’elle demande |
|---|---|---|
| 82 paquets livrés : MIT, ISC, BSD-3-Clause, 0BSD, Zlib, Apache-2.0 | Permissives | Joindre les textes et mentions |
| `dompurify` | MPL-2.0 **ou** Apache-2.0 | Apache-2.0 retenue |
| Lucide, Tabler Icons | ISC et MIT | Joindre les textes |
| Twemoji | CC BY 4.0 | **Créditer** et signaler les changements : fait dans l’aide et les mentions. Qui réutilise les émojis doit le faire aussi |
| Polices Noto | OFL 1.1 | Ne pas les vendre seules ; garder la licence avec elles |
| Liberation et Foxit, dans pdf.js | OFL 1.1 et BSD | Joindre les textes |
| Node.js, paquets Debian de l’image | MIT et autres, dont la GPL avec exception pour `libstdc++` | Textes présents dans l’image. Qui redistribue l’image reprend ces obligations |
| PostgreSQL, LiveKit | PostgreSQL License, Apache-2.0 | Images séparées, non incluses dans celle de Canevif |
| Spec Kit, GStack, type Route d’OpenShift | MIT, MIT, Apache-2.0 | Dans le dépôt seulement ; textes ajoutés |
| Outils de développement (`axe-core`, `lightningcss`) | MPL-2.0 | Non livrés |

## Inventaire des restes d’un dépôt de travail

| Où | Décision |
|---|---|
| `START-HERE.md`, `FIRST-PROMPT.md`, `docs/references.md`, `docs/engineering/reuse.md`, `docs/quality/bootstrap-report.md`, `parite-usage-mural.md`, `usage-compare.md`, deux modèles de `templates/` | Retirés, accord de la session parente. Les liens mènent au commit `544bd85a` |
| `ecarts-mural.md`, `feature-parity.md` | Déplacés dans `docs/interne/` |
| Parcours d’essai du propriétaire | Remplacé par un renvoi ; ce qui attend une décision est dans `docs/interne/en-attente.md` |
| Application : textes affichés | Rien à changer. « Pilotage » y désigne la conduite d’une présentation, « recette » la cuisine et un livrable |
| Commentaires du code : « lot 44, étape D » (30 fichiers) | Étape 2. `server/postgres/schema/` est gelé et ne change pas |
| `templates/ci-gate.yml`, `docs/plans`, `docs/project`, `docs/interne/journal-des-essais.md`, `browser-probes.md` | Étape 2 : cités par des fichiers des lots 84 et 85 |
| « recette » et « préversion » dans l’exploitation, `kubernetes/README.md`, scripts, flux de publication, guide et page | Étape 2 |
| `specs/` | Reste : méthode de travail et preuves |

## Décisions prises en autonomie

| Choix | Autres options | Raison, retour en arrière |
|---|---|---|
| Guide d’utilisation tiré de l’aide | Réécrire l’ancienne liste | Les noms des commandes y sont déjà vérifiés par un essai |
| Contrôle de structure : fichiers retirés remplacés par les nouveaux | Le supprimer | Il exige maintenant licence, sécurité, contribution et guides |
| Mentions tierces non comparées en CI | Échouer si elles vieillissent | Bloquerait chaque mise à jour automatique ; l’image refait les siennes |

## Relecture

`enterprise-reviewer`, 26 décembre 2026, en visiteur : deux points bloquants (exemple Kubernetes qui vise OpenShift, pods jetables présentés comme joués par la CI) et cinq importants, corrigés dans les README. Une relecture humaine reste à faire.

L’exception EXC-02 ne couvrait que les préversions d’essai ; EXC-06 porte l’accord écrit du propriétaire pour les versions 1.0.x ([contrôles](../../../docs/security/controls.md)).

## Essai fragile corrigé

`new-release.spec.mjs`, échec unique de la passe `51922451274`, sous WebKit. Défaut de l’essai, pas du produit : il avançait l’horloge 3 ms après l’envoi de la réponse, avant que la page l’ait lue et ait posé son minuteur suivant. Reproduit à coup sûr en retardant la réponse de 300 ms. L’essai attend maintenant que ce minuteur existe ; mêmes exigences, aucune pause. Cinq scénarios, six fois sous WebKit, une fois sous Chromium et Firefox : tous verts.

## Étape 2 · La version 1.0.0

**Ce qui change**

- **Une seule ligne à coller**, pour installer ou mettre à jour : `irm …/releases/latest/download/installer.ps1 | iex`. Le script télécharge le ZIP, compare sa somme, puis lance `mise-a-jour.ps1`, qui reconnaît Docker, Kubernetes à un ou plusieurs pods, ou propose d’installer.
- **Le numéro remplace le commit** partout : `v1.0.0`, `canevif-1.0.0.zip`, image `canevif:1.0.0`, dossiers et état. `-Retour` sait encore nommer `recette-<sha7>`, pour revenir à `17b1daa`.
- **`-MettreAJour`** suit les numéros, des versions publiées et contrôlées seulement. Il ne demande plus à GitHub l’ordre des commits.
- **Processeur** : la nouvelle image de PostgreSQL est lancée une fois avant tout arrêt. Avec Kubernetes, sur le nœud de la base. Elle seule sait si le processeur convient ; aucune liste de drapeaux à tenir.
- **Bouton « Publier une version »** : une seule version proposée, celle de `scripts/agent/bouton/version.json`. L’accord vient de la liste `accords`, d’après l’étiquette.
- Guide, page, README, exploitation et scripts sans « recette », « préversion » ni « lot NN ».

**Le bouton avant et après la fusion.** L’ancien fichier de la branche par défaut appelle `publication-preversion.yml` de `codex/canevif-suite-v3` : ce fichier garde son nom, et accepte l’ancien choix. Joué avec un faux GitHub, pas pour de vrai. **Fusionner d’abord** : sinon l’étiquette `v1.0.0` et ses archives « Source code » montrent l’ancien code de cette branche, et `git clone`, dans le README, aussi. Après la fusion, si les flux n’ont pas changé, l’étiquette se pose sur le commit exact ; un refus de GitHub la ramène sur la branche par défaut, et la page le dit.

### Décisions prises en autonomie

| Choix | Autres options | Raison, retour en arrière |
|---|---|---|
| `irm … \| iex` | La longue ligne d’avant, qui vérifiait la somme elle-même | Lisible, toujours la dernière version. La somme est vérifiée par le script ; script et somme viennent du même endroit, comme avant |
| Le numéro comme identifiant interne | Garder `<sha7>` | « recette » disparaît de Docker Desktop |
| Plus de choix « Dernier état du développement » | Le garder | Une version numérotée est contrôlée ou n’existe pas |
| Une image qui n’est plus gardée par GitHub arrête le bouton | La reconstruire, comme avant | Elle n’aurait pas été contrôlée |
| Restent : « recette » dans les données d’essai des tests, « lot NN » dans deux fichiers SQL de `server/postgres/`, `cloud-sessions.md` et les ADR | Tout remplacer | Risque sans effet pour un visiteur |

### Relectures

Sécurité et regard de visiteur, par des agents en lecture seule, 26 décembre 2026. Trouvé et corrigé : l’empreinte de l’image était lue dans un nom de fichier, pas calculée ; une passe rouge aurait suffi ; les failles de Node et les modules `gconv` n’étaient pas contrôlés au clic ; après une première installation ratée, la ligne à coller refusait d’installer. Pas de seconde relecture. **Une relecture humaine reste à faire.**

Mineurs laissés : `installer.ps1` suit toute redirection HTTPS ; à la première installation sur plusieurs nœuds, le contrôle du processeur ne porte que sur l’un d’eux ; aucune approbation GitHub en plus du compte du propriétaire.

**Effacement de l’ancien nom**, relu par un agent neuf après les corrections du lot 84 : rien de bloquant. Le chemin `4b48470` → `17b1daa` → 1.0.0 → effacement → retour à `17b1daa` est correct à la lecture. Deux points importants, des refus sans issue dite et sans perte de données, trouvés après le gel :

- Windows : après un retour vers `4b48470` coupé, puis la 1.0.0, le script conseille un `-Retour` qui ne lève pas le refus (`Retour-Entier`, `ancien-nom.ps1`).
- Linux : un contrôle raté laisse le Job `controle-ancien`, pris ensuite pour un autre programme (`passage-ancien-nom.sh`).

**Premier gel, `0b99ef12`, défait.** Le lot 87 a établi qu’un échec de `live-fluidity` venait du produit : le curseur d’une personne immobile plus d’une seconde pouvait paraître un instant entre deux places. Corrigé dans `src/live-playback/track.ts`. L’image étant à refaire, les deux refus ci-dessus sont corrigés aussi : sous Windows, le script dit de laisser ces volumes ; sous Linux, le reste d’un contrôle raté est retiré. Cinq points mineurs restent pour la 1.0.1 (T104) : étiquette des volumes non exigée, clés comparées à vide avec Docker, passage coupé à `demarrage`, clé des visiteurs refaite par l’ancienne version, copie sans date sur certains disques.

**Second gel, `88680056`.** Il contient aussi EXC-07 et les corrections de deux essais, `pod-relay` et `window-scrollbars`, dont le lot 87 a établi la cause : l’essai, pas le produit.

**Troisième gel, `f6d2ffe7`.** Seul changement : la liste d’EXC-07 passe dans un fichier de données. Le contrôle des accès à la base y prenait le nom du paquet `sqlite` pour du code, et la passe du second gel était rouge pour cela.

**Quatrième gel, `2521c7e5`.** La passe du troisième, `51944163515`, était verte partout sauf un parcours, sous les trois moteurs : l’essai des ascenseurs n’attendait qu’un téléchargement, alors que l’export en PowerPoint modifiable refuse, avec un message, un tableau qui contient des flèches. Essai corrigé, produit inchangé. Le script Linux retire aussi `canevif-cles-script`.

Tous les essais réels sont verts sur son image, `sha256:ad94262dba2bae296b3c7d3692abdd47cbef9143d4411c2f7adcb96cde8d5b62` : Docker, Kubernetes à un et à plusieurs pods, dixième → onzième → 1.0.0 → effacement → retour, script Linux compris.

### Page figée une fois sous WebKit

Passe `51951025403`, seul échec : `table-kanban.spec.mjs:361`, sous WebKit. **Non reproduit, cause non établie.**

- **Relevé de la trace.** La page de la seconde personne vient d’enregistrer C2, remplit B4 et clique sur « Enregistrer les cellules ». Le clic n’est rendu qu’après 20,2 s. Ses demandes de fond, toutes les 3 s, s’arrêtent au même instant et ne reprennent pas avant la fin, 28 s plus tard. L’autre page continue normalement. L’enregistrement de B4 n’arrive jamais au serveur ; le texte en cours de la première personne est intact. Aucune erreur dans la console, aucun arrêt signalé par Playwright.
- **Répétitions.** 120 sur 120 réussies sous WebKit, quatre à la fois, traces comprises, sur une machine chargée. Aucun autre échec de cet essai trouvé parmi les passes récentes.
- **Lecture du code**, par un agent : aucune boucle ni aucun calcul long atteignable sur ce chemin. `App.tsx` et `Canvas.tsx` n’ont été lus que par extraits. Piste non écartée : une chaîne de rendus par microtâches (`src/use-command-queue.ts`), sans chemin trouvé. Un arrêt du processus WebKit lui-même est possible, sans preuve non plus.

Avec l’accord du pilotage, le travail échoué est relancé une seule fois. S’il échoue de nouveau, la 1.0.0 n’est pas publiée.

**Relancé le 26 décembre 2026 : vert**, 443 parcours réussis. La passe `51951025403` est verte entière, à sa seconde tentative.

### Préparation du bouton, jouée contre le vrai GitHub

Sans rien publier, sur une fusion simulée de la PR nº 5 : image gardée par GitHub reprise, empreinte recalculée et retrouvée au registre, passe citée verte, failles relevées de nouveau, cinq fichiers et leurs sommes. L’étiquette `v1.0.0` est prévue sur `2521c7e5` lui-même. L’ancien bouton et le nouveau préparent la même version. **Pas joué :** la mise en ligne, que GitHub réserve au propriétaire ; s’il refuse l’étiquette sur ce commit, elle va sur la branche par défaut et la page le dit.

**Quatrième gel défait.** La passe de l’envoi final, `51965268790`, a échoué sur `point-links.spec.mjs:231`, sous Chromium. Défaut du produit : une forme tirée d’un point avec sa flèche est créée en un seul lot, et `waitForStickyCreation` refuse aussitôt d’attendre un lot. Texte tapé puis quitté avant la réponse du serveur : la page affichait « Le texte n’est pas encore enregistré », brouillon gardé, avec **Réessayer**. Rien n’était perdu. Corrigé dans `src/App.tsx` : l’attente commune suffit. L’essai ajouté retient la réponse du serveur ; il échoue sans le correctif et passe avec, sous les trois moteurs.

**Cinquième gel, `fac3cc08`**, passe `51973055826`.

Seul échec de cette passe : `live-fluidity.spec.mjs:131`, sous Firefox. Relevé des images : l’objet lâché à 311 reparaît à −80, sa place de départ, pendant deux images (34 ms), puis se pose à 320. **Cause établie, défaut du produit** : l’aperçu se retire 80 ms après la fin du geste, sans attendre l’enregistrement, qui a tardé. Rare, bref et sans perte. Règle du pilotage après ce gel : défaut connu du guide, tâche T107 pour la 1.0.1, une seule relance du travail échoué, et la page de version le dit.

**Relancé une seule fois le 26 décembre 2026 : vert.** La passe `51973055826` est verte entière, 34 travaux sur 34, à sa seconde tentative.

Tous les essais réels sont verts sur son image, `sha256:b424f4a7f4161fca82e820417e9766e8fcae1232a1f97d1febbedd352e968e50` : Docker, un pod, plusieurs pods, dixième → onzième → 1.0.0 → effacement → retour, script Linux, neuf, guide et versions. La préparation du bouton, rejouée sur une fusion simulée de la PR nº 5, passe avec l’ancien et le nouveau choix.

### Saisie et création rejouées sous charge

134 parcours de saisie et de création, joués ici sur une machine volontairement chargée. Chromium : 858 réussis, aucun échec. WebKit : 843 réussis, trois échecs, qui passent tous dans la CI.

- **`typing-previews.spec.mjs:228` : cause établie, défaut du produit.** Reproduit à coup sûr en retardant d’une seconde les envois de la page, sous WebKit et Chromium. Le texte validé dans une cellule pendant le mode privé arrive après sa fin : le serveur l’accepte, et l’autre personne le voit. Rien n’est montré tant que le mode privé dure, et rien ne se perd. Défaut connu du guide, tâche T108.
- **`connector-cells.spec.mjs:51` : cause non établie.** Deux échecs ici : le bout d’une liaison tout juste créée ne suit pas le geste et reste à sa place. Ensuite 43 répétitions réussies, dont 32 sous charge, et 3 autres avec une réponse retardée jusqu’à deux secondes. Aucune perte : la liaison est intacte et le geste se refait. Suite dans T108.
- **`area-content.spec.mjs:435` : seuil de fluidité.** 107 et 155 ms pour 100 permises, sur la machine chargée.
