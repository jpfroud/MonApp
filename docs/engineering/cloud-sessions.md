# Sessions et sous-sessions

Demande du propriétaire (22 décembre 2026) : économiser le quota. Une session longue relit tout son contexte à chaque étape. Le travail se fait donc en sous-sessions courtes, une par lot, archivées une fois le lot livré, sous une session parente qui garde peu de contexte.

## Session parente

Elle coordonne et ne développe pas. Un message du propriétaire passe avant tout le reste : corriger la fiche du lot concerné, ou en écrire une nouvelle.

1. Lire le haut de `docs/interne/plan-en-cours.md` et le tableau des lots de `specs/018-experience-mural/tasks.md`. Ne pas ouvrir `src/App.tsx`, `src/Canvas.tsx` ni `server/store.mjs`.
2. Tenir une **session d’intégration** ouverte, titre `Canevif · intégration · …`. Elle s’abonne à la [PR nº 5](https://github.com/jpfroud/canevif/pull/5) (`subscribe_pr_activity`, une seule session à la fois en reçoit les événements), suit la CI, envoie chaque échec au lot concerné et garde la branche saine. La session parente ne s’y abonne pas.
3. Ouvrir une sous-session par lot prêt avec `create_session` : `source_url` de ce dépôt, `source_revision` et `outcome_branch` à `codex/canevif-suite-v3`, titre `Canevif · lot NN · …`, `effort` toujours indiqué (voir « Choisir l’effort »), sans `model`. Sept sous-sessions actives au plus (voir « Parallélisme »).
4. La consigne tient en quelques lignes : le fichier du lot, cette page, l’identifiant de la session parente (`get_session` sans argument) et ce qui a changé depuis. Tout le reste est dans le dépôt.
5. Terminer son tour. La sous-session rend compte par `send_message`. Une fin normale peut rester muette : prévoir un rappel `send_later` toutes les heures, puis lire `get_session` et le dernier résultat (`list_events`, `kinds: ["result"]`).
6. Au retour : vérifier le commit poussé, le résultat inscrit dans le fichier du lot et une capture ou un test au choix. Si le lot est bon, archiver la sous-session (`archive_session`), le propriétaire l’a demandé ; sinon, lui renvoyer une correction précise.
7. Mettre à jour `docs/interne/plan-en-cours.md` et l’état du lot, dire au propriétaire en deux ou trois phrases ce qu’il peut voir de nouveau, puis lancer le lot suivant s’il reste une place.
8. Quand son propre contexte dépasse environ 150 000 jetons : écrire l’état, se désabonner de la PR, ouvrir une nouvelle session parente avec la même consigne, et s’arrêter.

## Autonomie

Consigne du propriétaire, 22 décembre 2026 : « arrête de t’arrêter et de me poser des questions. Je veux que tu continues en autonomie. S’il y a des choix à faire, tu prends le choix recommandé et tu traces ça plus tard. Mais il faut absolument continuer jusqu’à terminer l’application maintenant. Que ce soit un vrai clone de Mural. »

- Aucune question au propriétaire. Prendre l’option qu’on recommanderait et la noter dans la fiche du lot, sous « Décisions prises en autonomie » : choix, autres options, raison, comment revenir en arrière. La session parente les reporte dans `docs/interne/decisions.md`.
- Un lot livré n’arrête pas le travail : lancer le suivant, dans la limite de « Parallélisme ». Le seul arrêt prévu est la recette du propriétaire, après le lot 12.
- L’autonomie ne lève pas les « Limites permanentes » ci-dessous. Ce qui en dépend se note et n’arrête pas le reste.

## Parallélisme

Consigne du propriétaire, 22 décembre 2026 au soir : sept sessions en parallèle au plus, pour que des lots se terminent avant la fin du quota au lieu de rester tous ouverts.

- Compter toutes les sous-sessions actives, intégration comprise. Ne pas interrompre celles qui travaillent. Quand l’une se termine, n’en ouvrir une autre que s’il en reste moins de sept, et seulement si elle peut finir avant la pause du quota.
- Laisser chaque session aller au bout de son lot, sans heure limite : choix du propriétaire, 22 décembre 2026. Elle pousse chaque tranche dès qu’elle est finie et n’ajoute rien au-delà de sa fiche.

- Une zone par lot, écrite dans la consigne. Hors de sa zone, une session ne fait que le minimum et le dit.
- `src/App.tsx`, `src/Canvas.tsx` et `server/store.mjs` servent à tous : code nouveau dans ses propres fichiers, simple branchement ici, aucun déplacement ni reformatage.
- Un seul lot à la fois fait évoluer le schéma de la base.
- Un push par tranche complète et vérifiée, après fusion de la branche. Garder les deux intentions en cas de conflit.
- **Gel** : seulement le temps de choisir le commit d’une préversion. Seuls les lots désignés poussent alors, les autres enregistrent en local jusqu’au message « Dégel ». La préversion se prépare ensuite sur ce commit, fixé par son étiquette `recette-canevif-<sha7>`, et la branche commune reste ouverte.
- `docs/interne/plan-en-cours.md`, `docs/interne/decisions.md` et le tableau des lots de `tasks.md` ne sont écrits que par la session parente.
- Surveiller `rate_limit_info` (`get_session`) : si une session passe en dépassement payant (`isUsingOverage`), ralentir et ne pas engager de dépense.

## Préversion à essayer

Une préversion sert à la recette du propriétaire : la publier souvent, avec ses limites écrites, plutôt qu’attendre un état parfait.

- Exigé sur le commit publié : Chromium et tous les jobs hors navigateur verts, aucune alerte haute ou critique de l’image hors exception acceptée, retour à la version d’avant vérifié ([exploitation](../operations/runbook.md#revenir-à-la-version-précédente)), guide relu.
- Les échecs Firefox et WebKit qui restent n’empêchent pas de publier. Le guide donne leur nombre, ceux dont la cause n’est pas établie et les défauts connus.
- Les trois moteurs verts redeviennent obligatoires à la clôture (lot 12).

## Pause du quota

Consigne du propriétaire, 23 décembre 2026 : continuer jusqu’à 98 % du quota de la semaine (95 % auparavant), puis mettre le travail en pause proprement, sans rien perdre. Le quota a été réinitialisé ce jour-là vers 2 h 35 UTC ; la prochaine remise à zéro est le dimanche 27 décembre à 22 h UTC.

1. La session parente lit le pourcentage (`list_events` sur elle-même, `kinds: ["rate_limit_event"]`, champ `unifiedWindows.seven_day.utilization`) et envoie « PAUSE » à 97 %, avec `priority: "now"`. La première pause a pris treize minutes pour neuf sessions, pour moins d’un point de quota. Une session en plein tour ne lit `next` qu’à la fin de ce tour, parfois des heures plus tard ; `now` l’interrompt aussitôt (constaté le 23 décembre 2026). Commencer par les sessions qui ont le plus de travail non poussé. Ce message est le seul signal : l’avertissement automatique affiché au-dessus de 75 % n’arrête rien.
2. Chaque sous-session, en dix minutes au plus : arrête tests, tâches de fond, sous-agents et rappels ; pousse ce qui compile et passe ses tests ; range le reste, fichiers nouveaux compris, dans `docs/interne/pause/lot-NN.patch`, vérifié par `git apply --check` ; écrit une section « Reprise » dans sa fiche ; envoie une ligne avec le commit et termine.
3. La session parente vérifie sur GitHub que tout est arrivé et que plus rien ne tourne, puis prévient le propriétaire.
4. À « REPRISE » : repartir de la branche à jour, appliquer le correctif, le supprimer dans le même commit, continuer. Sept sessions au plus, les plus proches de la fin d’abord.

## Consigne commune des lots

Toute sous-session de lot la suit. La consigne d’ouverture n’ajoute que le lot, ses priorités et les sessions voisines ; en cas de conflit, elle prévaut.

**Du propriétaire.** « Arrête de t’arrêter et de me poser des questions. Je veux que tu continues en autonomie. S’il y a des choix à faire, tu prends le choix recommandé et tu traces ça plus tard. » Les choix vont dans « Décisions prises en autonomie » de la fiche. Mêmes fonctions, emplacements et gestes que Mural, d’après son aide publique ; visuels originaux.

**Interdits.** Fusionner la PR, déployer, toucher à des données réelles, activer une option éteinte par défaut, dépenser, se connecter à Mural. Le dépôt est public : aucun secret, aucune adresse personnelle. Ce que la fiche réserve au propriétaire se note sans se construire.

**Mots de passe d’essai.** Toujours tirés au sort (`randomUUID()`, `openssl rand -hex 16`), jamais écrits en dur, même inventés : la détection de secrets lit tout l’historique, et une alerte poussée y reste. Après chaque commit et avant chaque push, lancer `scripts/agent/secrets.sh` (quelques secondes, même outil que la CI). Une alerte se corrige avant le push ; ne rien ajouter à `.gitleaksignore` sans l’accord écrit du propriétaire.

**Travailler avec les autres.** Code nouveau dans ses propres fichiers, simple branchement dans `src/App.tsx`, `src/Canvas.tsx` et `server/store.mjs`. Un push par tranche verte, après fusion de la branche, sans rebase ni force-push, en gardant les deux intentions et les fins de ligne. Pas de push pour de la documentation seule. Changer le schéma SQLite demande l’accord de la session parente, par message. Ne pas toucher à `current.md`, `decisions.md` ni au tableau des lots ; ne pas s’abonner à la PR. À « PAUSE » : enregistrer, pousser, s’arrêter.

**Contrôles et fin.** Lire seulement les fichiers utiles. Un essai par comportement, sous les trois moteurs pour les fichiers touchés ; aucun essai affaibli ; suites entières laissées à la CI. Écrans regardés à 1440 et 390 px. Une relecture à la fin par `enterprise-reviewer`, ou `enterprise-security-reviewer` si les droits, le contenu privé, les visiteurs ou un envoi réseau sont touchés : corriger le bloquant et l’important, noter le reste. Compléter la fiche et la tâche, envoyer huit lignes au plus à `@parent`, s’arrêter. Si le lot n’est pas fini vers 150 000 jetons : section « Reprise » dans la fiche, push, compte rendu.

## Choisir l’effort

Règle du propriétaire (22 décembre 2026) : la session parente décide de l’effort de chaque lot. Elle ne laisse jamais le réglage par défaut faute d’avoir choisi. Elle inscrit son choix dans la colonne « Effort » de `tasks.md` avant d’ouvrir la sous-session, et le dit au propriétaire.

**Consigne en vigueur, propriétaire, 23 décembre 2026 : économiser le quota pour finir avec celui de la semaine. `medium` pour toutes les nouvelles sous-sessions, jamais `max`.** Elle prévaut sur la liste ci-dessous.

Pour consommer moins :

- sept sous-sessions actives au plus, et un relais vers 150 000 jetons (mesuré le 23 décembre : environ un point de quota par heure à cinq sessions en `medium`) ;
- essais ciblés en local ; la CI joue les suites entières ;
- une relecture par lot, corrections bloquantes et importantes seulement, le reste dans la fiche ; relecture de sécurité dès que les droits, le contenu privé ou les visiteurs sont touchés ;
- pas de session d’intégration permanente : la session parente lit la CI et ouvre une session courte en cas d’échec.

- `max` : une erreur coûte cher et se voit mal. Confidentialité, droits d’accès, sécurité, clôture. Fixé avec le propriétaire pour les lots 07, 12 et 14.
- `high` : cause à établir, règles côté serveur, publication d’une préversion.
- `medium` : travail bien décrit, surtout de présentation, facile à vérifier à l’écran.
- `low` : retouche mécanique, sans décision à prendre.

L’effort d’une session se fixe à sa création. Si un lot se révèle plus délicat ou plus simple que prévu, corriger la colonne et le dire, puis appliquer le nouveau choix à la sous-session suivante.

## Sous-session

1. `scripts/agent/prepare.sh`, puis lire **le fichier du lot**, la [carte du code](../../specs/018-experience-mural/carte-du-code.md) et les seules sections citées de la [référence Mural](../../specs/018-experience-mural/reference-mural.md). Relire les pages publiques indiquées si un détail manque.
2. Développer par petites tranches, regarder chaque écran, écrire les tests des comportements modifiés.
3. Avant de livrer : `pnpm check`, `pnpm build`, `scripts/agent/product-suite.sh`, les parcours navigateur touchés sous les trois moteurs (voir ci-dessous), puis une relecture du diff par l’agent `enterprise-reviewer` si le lot est significatif.
4. Remplir « Résultat » et « Décisions prises en autonomie » dans le fichier du lot : ce qui est fait, les contrôles réellement passés, les écarts qui restent. Cocher ses tâches dans `tasks.md`.
5. Intégrer `origin/codex/canevif-suite-v3`, pousser sur cette branche. La [PR nº 5](https://github.com/jpfroud/canevif/pull/5) existe déjà : ne pas en ouvrir d’autre.
6. Envoyer à la session parente un message de quinze lignes au plus : commit, fait, contrôles, écarts, décisions prises.
7. Au-delà d’environ 200 000 jetons de contexte, livrer ce qui est prêt, écrire ce qui reste dans le fichier du lot et rendre la main. Une nouvelle sous-session finira.

## Trois moteurs, comme en CI

La CI joue chaque parcours sous Chromium, Firefox et WebKit, et `CI Success` les exige tous. Avant de pousser, jouer ainsi les parcours touchés, avec les noms de `tests/browser` sans extension :

```bash
BROWSERS=all scripts/agent/browser-suite.sh voting board-options:71
```

- `nom:ligne` joue un seul scénario : la ligne est exactement celle de son `test(`, telle que la CI l’affiche. Une autre ligne ne joue rien, et la commande le signale par un échec.
- Sans `BROWSERS`, Chromium seul, pour travailler vite. `BROWSERS="firefox webkit"` joue les deux autres.
- Firefox et WebKit s’installent au premier appel, en moins d’une minute, aux versions de la CI (`scripts/agent/engines.sh`).
- Le texte est rendu comme en CI (`scripts/agent/fonts.conf`). Le conteneur possède la police Inter et n’ajuste pas les lettres à la grille : sans ce réglage, des écarts d’un ou deux pixels n’apparaissent qu’en CI.
- Le Chromium préinstallé n’a pas exactement la version de celui de la CI (révision 1243 au lieu de 1259, depuis Playwright 1.66.0 ; vu encore avec la 1.66.1). Firefox et WebKit ont la même. En cas de doute sous Chromium, la CI fait foi.
- `newCDPSession` n’existe que sous Chromium. L’autorisation `clipboard-write` aussi, et Firefox refuse également `clipboard-read` : un parcours qui s’en sert échoue sous ces moteurs.

**Une seule passe de CI à la fois sur la PR.** Un push pendant une passe attend qu’elle finisse, et un push plus récent prend sa place : un commit intermédiaire peut donc rester sans passe. GitHub ne garantit pas l’ordre de deux push très rapprochés : avant de conclure, vérifier que la passe porte bien sur le dernier commit. Ne pas relancer une ancienne passe : elle peut prendre la place de celle qui attend. Une passe lancée à la main (`workflow_dispatch`), comme celles d’une préversion candidate, n’entre pas dans cette file et n’attend personne. `node scripts/agent/ci-report.mjs [passe] [--causes]` résume une passe, dit si le dernier push en attend une autre, et la compare aux cinq précédentes : échecs nouveaux, répétés, disparus.

## Ce qui coûte

- Chercher un nom puis lire 100 lignes, plutôt qu’un fichier entier. Garder les sorties de commande courtes : totaux et échecs seulement.
- Regrouper les commandes indépendantes dans un même appel et lancer les longues en parallèle.
- Confier une recherche large à un sous-agent en lecture seule, qui ne rend que sa conclusion.
- Ne pas relire ce que la carte du code dit déjà ; la corriger si elle se trompe.

## Limites permanentes

- Aucune donnée réelle, aucun secret, aucune adresse personnelle dans le dépôt, qui est public.
- Pas de fusion de la PR, pas de déploiement, pas de migration de données réelles, pas d’activation des options désactivées par défaut (V2 des réactions, V13 des visiteurs, verrou `sqlite-v3`). Le propriétaire décide.
- Pousser sur `codex/canevif-suite-v3` et publier des préversions sur ce dépôt sont autorisés. Le dépôt privé de passation reste en lecture seule et son historique ne vient jamais ici.
- Aucun test ignoré ou affaibli pour obtenir du vert ; dire ce qui n’a pas été rejoué.
