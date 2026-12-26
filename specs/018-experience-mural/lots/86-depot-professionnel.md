# Lot 86 · Un dépôt professionnel et la version 1.0.0

**But.** Tâche T101. Demande du propriétaire, 26 décembre 2026 : « je pense qu'on peut partir sur une vraie version et mettre le repo à jour en niveau README comme si le produit était fini. Je ne veux plus de trucs de recettes ou des mots qui sont restés sur un repo de travail. Je veux quelque chose de professionnel qui montre en un clic, en un coup d'œil, ce que fait le projet, les commandes pour le tester rapidement, etc., etc. »

**État.** Étape 1 livrée. Étape 2 après les lots 84 et 85.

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

## Étape 2 · Reprise

**Fait :** documents internes déplacés dans `docs/interne/`, `templates/` retiré, processeur et PostgreSQL 16.16 dits dans les README et les nouveautés.

### La mise à jour depuis la onzième, lue dans son code (`17b1daab`)

`scripts/windows/mise-a-jour.ps1` de la onzième ne prend une publication que si :

- son étiquette est exactement `recette-canevif-<sha7>` ;
- sa page contient `<!-- canevif:controlee -->` et elle n’est pas un brouillon ;
- `SHA256-TELECHARGEMENTS.txt` et `canevif-essai-<sha7>.zip` sont sous cette étiquette ;
- `compare/<sha7 installé>...<sha7>` répond `ahead`.

Une publication `v1.0.0` seule serait donc invisible : la onzième répondrait « déjà à jour ». Les images s’appellent `canevif:recette-<sha7>` et l’état commence par `<sha7>-`, dans les deux scripts, retour compris.

### Conception retenue

1. **Deux publications, un seul bouton.** La vraie : `v1.0.0`, `canevif-1.0.0.zip`, marquée dernière version. Un relais, marqué préversion : `recette-canevif-<sha7>`, avec le même ZIP sous le nom `canevif-essai-<sha7>.zip`, une page de deux lignes qui renvoie à la vraie, et la marque. Le relais est mis en ligne après la vraie : s’il échoue, la 1.0.0 reste installable par la commande à coller.
2. **L’identifiant interne reste `<sha7>`** : image, état, dossiers et `-Retour` ne changent pas. Les scripts affichent « 1.0.0 », par un nouveau repère `@NUMERO@`.
3. **`-MettreAJour` de la 1.0.0** cherche les étiquettes `vX.Y.Z` et lit le commit dans la page, jamais dans l’étiquette : GitHub pose celle du bouton sur la branche par défaut, `compare` serait faux. Le numéro sert à l’ordre, `compare` entre commits confirme.
4. **Processeur contrôlé avant l’arrêt** : une fois l’image neuve chargée, et avant d’arrêter quoi que ce soit, lire `/proc/cpuinfo` depuis elle avec Node, sur le nœud de la base pour Kubernetes. Drapeaux : [liste](../../../docs/operations/postgresql.md#processeur-nécessaire).

### À faire

- `package.json` en 1.0.0, étiquette OCI de version, `accords` lus par `scripts/agent/bouton/preparer.mjs` (EXC-06 pour `v1.0.x` ; le relais porte la même image et doit relever du même accord, pas d’EXC-02), bouton « Publier une version », surveillance du lot 85 à relire avec le relais.
- Deux publications dans `publier.mjs`, et leurs essais dans `tests/product/preversion-button.test.mjs` et `tests/windows/fausse-publication.mjs`.
- Page et guide de la 1.0.0 : nouveautés, installer, mettre à jour, revenir, sommes, SBOM, durée d’arrêt (lot 87).
- README : la commande à coller pour Windows, avec Docker, Kubernetes et plusieurs pods. Elle télécharge et vérifie seule. Aujourd’hui `mise-a-jour.ps1` lancé seul refuse un PC sans Canevif : il doit y proposer l’installation.
- Retirer « recette » et « préversion » de l’exploitation, de `kubernetes/README.md`, des scripts et des flux ; « lot NN » des commentaires du code. `server/postgres/schema/` est gelé et ne change pas.
- **Essai obligatoire** avec le vrai ZIP de `17b1daa` : commande à coller, puis `-MettreAJour`, puis `-Retour`, avec Docker, à un pod et à plusieurs. Données comparées.
- Passe complète verte, gel, empreinte de l’image dans EXC-06, message à la session parente. Ne rien publier, ne pas changer `PREVERSION_COMMIT` sans elle.

**Point à trancher par la session parente :** `PREVERSION_COMMIT` désigne la version que le bouton propose ; la consigne d’ouverture interdit d’y toucher, le gel de la 1.0.0 le demande.
