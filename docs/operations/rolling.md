# Mises à jour de Canevif sur un nœud Linux

**Préversion pour essai.** Utiliser une base synthétique ou une copie de recette. Le serveur classique reste le mode par défaut. La bascule porte sur une mise à jour planifiée. Une coupure du disque, la perte du nœud ou une panne du successeur après prise de contrôle requièrent une intervention. Le service peut rester joignable pendant une reconnexion des WebSockets.

## Avant la première mise à jour

- Les deux versions doivent exécuter le protocole de bascule 2. La préversion `recette-canevif-0acebfd` l’ignore. Prévoir une première fenêtre de maintenance, sauvegarder et restaurer sur une copie de contrôle, laisser finir les imports et les ateliers, attendre la synchronisation des onglets et arrêter proprement l’ancienne version. Ne jamais mettre cette version et la nouvelle en distribution simultanée.
- Démarrer la nouvelle image une fois en mode classique si le volume est neuf ou si une migration validée doit être exécutée. Vérifier les données et arrêter ce processus avant l’amorçage roulant. Une base existante déjà compatible peut passer directement à l’amorçage roulant dans la fenêtre prévue. Pour conserver les ressources d’une ancienne interface lors de l’amorçage, publier son répertoire `dist` dans le cache avec le module de la nouvelle image avant de rouvrir le trafic. À défaut, recharger les onglets après cette première maintenance.
- Utiliser une base existante avec journal WAL, un volume privé local sur le même nœud Linux, le même UID, les mêmes groupes, la même origine HTTPS, les mêmes cookies et configuration OIDC, les mêmes fonctionnalités et le même chemin absolu de base. Le volume doit autoriser verrous SQLite, mémoire partagée, liens physiques et sockets Unix. Le chemin de la socket doit faire moins de 104 octets. Exclure les montages réseau et les appels avec relais de groupe. [Contraintes SQLite WAL](https://sqlite.org/wal.html).
- Le répertoire privé `.monapp.sqlite.rolling` à côté de `monapp.sqlite` contient les fichiers Vite publiés et la coordination locale. Ne pas l’exposer comme racine HTTP. Les scripts et styles hachés sont conservés sans purge automatique. Surveiller la capacité et conserver les ressources tant qu’un onglet peut les référencer. Ne jamais restaurer les sockets ou le registre de coordination depuis une sauvegarde.

Exemple pour importer les ressources de la préversion précédente, avec son ancien `dist` monté en lecture seule sous `/ancien-dist` dans la nouvelle image, depuis `/opt/monapp` et sous le même UID que le service.

```sh
node --input-type=module -e "import {publishRollingAssets} from './server/rolling-assets.mjs'; await publishRollingAssets('/ancien-dist', process.env.MONAPP_DB)"
```

## Docker derrière un proxy existant

1. Garder la même URL publique. Après amorçage, lancer le premier serveur avec `MONAPP_ROLLING=1`. Conserver cette option pour toutes les versions suivantes. Vérifier `GET /api/ready` sur son port interne et la réponse HTTP 200 avec `{"ok":true}`.
2. Démarrer la nouvelle image immuable dans un second conteneur sur un port distinct, sur le même volume et avec les mêmes paramètres. Le démarrage déclenche la prise de contrôle. Ne lancer qu’un candidat à la fois. Ne pas effectuer ce test sur un volume de production.
3. Le serveur sortant met en attente les **nouvelles connexions** pendant le drainage des requêtes déjà acceptées. Un en-tête partiel terminé pendant le drainage peut recevoir 503. Le client doit alors réessayer les lectures. Ne jamais rejouer à l’aveugle une écriture HTTP. L’ancien serveur relaie les nouvelles connexions après le transfert. Le protocole WebSocket utilise le code 1012 et le client recharge l’état, puis rejoue ses opérations ordinaires avec leur identifiant original.
4. Vérifier la disponibilité sur le **nouveau port**, l’utilisateur de test, deux onglets du même tableau et un lien invité. Changer la destination du proxy, attendre que le trafic ait quitté le premier serveur puis lui envoyer SIGTERM avec au moins 45 secondes de grâce. Une recréation directe du conteneur unique par Compose ne fait pas cette bascule.
5. Pour revenir en arrière, redémarrer l’image précédente compatible en tant que nouveau candidat, vérifier puis inverser le routage. Ne pas réactiver un ancien processus qui relaie déjà les connexions. Si la version antérieure ne connaît pas le protocole, prévoir un arrêt coordonné.

## OpenShift

Conserver `Recreate` pour l’amorçage et le mode classique. Le rendu optionnel fixe un nœud Linux et configure l’admission. Après validation de l’amorçage, conserver un seul réplica cible et passer à `RollingUpdate`. Vérifier que le second pod peut monter le même volume avec le même UID, le même groupe et un contexte SELinux compatible. Le rendu utilise `fsGroupChangePolicy: OnRootMismatch`, une sonde de vie TCP et `/api/ready` pour la disponibilité HTTP. Vérifier que le pilote respecte les permissions privées du dossier de coordination lors d’un second montage. [ReadWriteOnce](https://kubernetes.io/docs/concepts/storage/persistent-volumes/) permet plusieurs pods sur un nœud selon le pilote. `ReadWriteOncePod` ne convient pas. Ne pas dégrader les règles de sécurité pour contourner un refus.

Utiliser le JSON obtenu par `oc process --local` et, si nécessaire, le rendu OIDC. Conserver le même projet, le même nœud et la même Route. Choisir le nom Kubernetes du nœud depuis `oc get nodes`.

```sh
node openshift/render-rolling.mjs --phase bootstrap --node "$NODE" \
  < monapp-resources.json > monapp-rolling.json
oc -n "$PROJET_ESSAI" apply --dry-run=server -f monapp-rolling.json
oc -n "$PROJET_ESSAI" apply -f monapp-rolling.json
oc -n "$PROJET_ESSAI" rollout status deployment/monapp --timeout=5m
```

Pour la seconde étape, reconstruire le manifeste d’entrée avec le digest de l’image compatible, puis remplacer `--phase bootstrap` par `--phase update`. Sur le projet d’essai, une fois la stratégie `RollingUpdate` en place, `oc rollout restart deployment/monapp` permet aussi d’exercer le transfert avec le même digest. Attendre la fin du déploiement et du retrait de l’ancien pod avant de lancer une autre mise à jour. Observer la Route pendant la bascule et continuer d’écrire depuis les navigateurs. Vérifier les reçus, la session SSO ou locale, la visite sans compte, la reconnexion automatique et les ressources d’un onglet conservé ouvert.

## Contrat de compatibilité

Pour le moment, admettre seulement des binaires compatibles avec le **même schéma physique** et le même protocole des données. Tester le nouveau lecteur sur les données précédentes, puis le lecteur précédent sur les écritures nouvelles. Le démarrage roulant construit son schéma attendu en mémoire et refuse une divergence, un index de recherche obsolète ou un changement de version de schéma. Les changements de structure même additifs demandent une fenêtre séparée, avec les transitions bornées de la table de palette et, dans une future version, du déclencheur de verrou V3 décrites ci-dessous. Ne jamais modifier les tables pendant un recouvrement avec un processus incompatible. Vérifier les règles de retour arrière métier avant d’activer de nouveaux types de données.

Les sessions persistantes restent en base. Les demandes OIDC en cours sont transmises une fois par socket privée sous enveloppe chiffrée, avec vérification de la configuration du fournisseur. Une modification du secret ou du fournisseur doit être planifiée séparément. La présence, les appels et certaines animations d’atelier en mémoire ne sont pas transférés. Vérifier sur le cluster la reconnexion des navigateurs, les parcours utilisés par le site et la disponibilité de la Route pendant le remplacement des pods.

### Activation de la palette personnelle

Le paquet de transition reconnaît les deux schémas exacts prévus pour la palette personnelle. Le second contient uniquement une table de palette supplémentaire. Le passage roulant et le retour vers `55ff74e` restent possibles sur la base historique, tant que la table supplémentaire n'est pas créée.

Pour activer la palette de compte sur une installation roulante, déployer et qualifier le paquet de transition, puis la version contenant le service. Vérifier la fin du déploiement et le retrait effectif de tous les anciens processus incompatibles avec la table de palette. Jusqu'à cette activation, les contrôles de couleur habituels restent disponibles et la palette personnelle n'enregistre rien. Dans le conteneur de la nouvelle version, avec le même montage et le même compte de service, exécuter la commande suivante en adaptant le chemin de sauvegarde à un fichier inexistant sur le volume. Elle vérifie la base et la sauvegarde avant de créer la table. Aucun redémarrage de l'instance roulante n'est requis.

```sh
node scripts/migrate-account-color-palette.mjs --db "$MONAPP_DB" --backup /var/lib/monapp/monapp-avant-palette.sqlite --legacy-drained
```

Si la commande est relancée après succès, elle vérifie la base et confirme que l'activation est déjà effectuée. La confirmation `--legacy-drained` suppose une vérification préalable du retrait de `55ff74e` et de toute version antérieure. Après activation, le paquet de transition devient la version de repli roulante. Il conserve les palettes dans la sauvegarde monofichier et le volume. Ne jamais retirer la table pour revenir à une version incompatible.

En mode classique, le démarrage de la version qui contient le service installe automatiquement la table. Sauvegarder le volume et arrêter l'ancienne instance avant ce démarrage. [Contrat de transition](../../specs/001-tableau-collaboratif/palette-personnelle-transition.md)

### Paquet de transition du verrou d’animation V3

Le candidat de transition `2c14539` reconnaît les empreintes exactes du schéma historique, de la palette activée et de la palette avec le déclencheur du verrou d’animation V3. Il continue à servir les verrous V2 et permet au propriétaire de retirer les protections de rectangle déjà présentes dans une base V3. Les commandes de pose de protections V3 et la migration du volume restent réservées à la version d’activation ultérieure. Une mise à jour roulante vers le paquet de transition conserve le schéma physique installé.

La qualification et le déploiement complet de ce paquet sont les prérequis du futur changement de déclencheur. Après cette activation future, ce paquet constituera le repli roulant qui respecte les protections V3 et permet leur retrait autorisé. Le retour vers un lecteur antérieur au paquet de transition ne sera plus compatible avec la base V3. Voir le [contrat des verrous V3](../../specs/001-tableau-collaboratif/facilitator-lock-v3-transition.md).


### Activation des verrous d’animation V3 (version future)

Cette procédure est utilisable seulement lorsque l’image immuable de transition capable de retirer les protections V3 a été publiée, déployée et qualifiée en repli sur le site. Vérifier la disponibilité de tous les processus roulants compatibles, la palette déjà activée sur chacun et le retrait effectif des processus incompatibles. Le responsable doit avoir éprouvé la restauration d'une sauvegarde, vérifié l'espace de stockage disponible et conserver le registre d'approbation de l'image de repli `facilitatorLock: sqlite-v3`. Les sessions et les tableaux continuent d'utiliser le volume partagé.

Avec le même montage et le même compte de service dans le conteneur de la future version, exécuter la commande de maintenance explicite. Le chemin de sauvegarde désigne un nouveau fichier.

```sh
node scripts/migrate-facilitator-lock-v3.mjs --db "$MONAPP_DB" --backup /var/lib/monapp/monapp-avant-verrous-v3.sqlite --legacy-drained --rollback-ready
```

Les deux confirmations attestent ces contrôles opérateur. La commande vérifie l'exactitude du schéma, les revendications et l'intégrité, publie une sauvegarde SQLite monofichier et remplace le seul déclencheur d'admission sous transaction immédiate. Elle accepte une relance après succès en vérifiant la base V3. Si la sauvegarde existe après un échec avant activation, conserver ce fichier et choisir un nouveau chemin pour une tentative ultérieure. Le démarrage de l'application n'exécute pas cette migration.

Le service roulant compatible observe la transition exacte et continue d’écrire. Une instance classique doit être arrêtée pour la commande explicite puis redémarrée afin de reconnaître V3. Le retour applicatif utilise l'image de transition V3, qui conserve les protections et permet au propriétaire de les lever. Un retour à V2 nécessite une opération hors ligne dédiée. Voir [le contrat de transition](../../specs/001-tableau-collaboratif/facilitator-lock-v3-transition.md).

### Déploiement roulant de la suite de `2c14539`

La première bascule vers la suite conserve le schéma SQLite déjà installé. Elle rend utilisables les changements de canevas, recherche et propriétés indépendants des migrations. Les réplicas doivent partager le même fichier SQLite en WAL, les mêmes secrets de session/SSO et la même origine publique. Vérifier la Route et la disponibilité de tous les nouveaux réplicas avant de retirer les anciens.

Exécuter les transitions SQLite explicites une par une, contrôler `/api/ready` sur chaque processus et conserver chaque sauvegarde distincte.

### Style des liaisons de carte mentale

Le style optionnel des liaisons est stocké dans le JSON du nœud enfant, sans DDL. Les nouveaux binaires savent lire et préserver ce champ. Laisser `MONAPP_MIND_MAP_BRANCH_STYLES` désactivé pendant la bascule depuis une version qui ne reconnaît pas le champ. Après disponibilité de tous les nouveaux réplicas et retrait des anciens, déployer la même image avec `MONAPP_MIND_MAP_BRANCH_STYLES=1` pour proposer l’édition. Un ancien navigateur reçoit la projection compatible et peut continuer les opérations historiques du nœud. Après activation, conserver une image de repli qui reconnaît ce champ et la même configuration d’écriture. La procédure de retour vers une version antérieure à ce bridge est distincte et ne doit pas servir sur un volume comportant les nouveaux styles.

### Libellé et étiquette des liaisons

`labelPosition` (ligne) et `mindMapBranchLabel` (nœud enfant) sont stockés dans le JSON de l’objet, sans DDL. Une page ne les propose que si le serveur annonce `shapeLinkChoices`. Une version antérieure ouvre la base et conserve ces champs, mais refuse de créer un objet qui les porte : pendant la bascule ou après un retour, copier, importer ou rétablir après suppression un tel objet échoue. Elle réindexe aussi un nœud sans son étiquette : au retour de la version récente, la recherche ne retrouve cette étiquette qu’après la prochaine écriture du nœud.

### Grands tableaux

Un tableau compte jusqu’à 100 lignes, 26 colonnes et 64 000 caractères, contre 24, 10 et 8 192 auparavant. Aucun DDL, aucune option : le texte reste dans le JSON de l’objet, et le serveur annonce `largeTables`. Tout tableau qui dépasse les anciennes bornes s’enregistre avec plus de 8 192 caractères, complété au besoin par des espaces, parce qu’une image antérieure (`63cd2828`) refuse d’écrire au-delà.

Après un retour à cette image : le service démarre, le tableau s’ouvre et rien n’est effacé. Le grand tableau y montre son contenu brut dans une seule cellule. On peut le déplacer, le dupliquer avec le tableau entier et enregistrer une version. Écrire dedans, le mettre en couleur ou le copier est refusé. **Le supprimer ne s’y annule pas**, et la corbeille de cette image le refuse : le reprendre depuis « Versions », qui ouvre une copie, ou depuis la corbeille d’une version récente dans les 30 minutes. Un visiteur qui y colore une cellule en retire les couleurs et les tailles, pas le texte. Au retour de la version récente, tout se relit.

Pendant la bascule, une page ouverte avant la mise à jour montre le même texte brut et ne peut ni l’écrire ni le mettre en couleur : elle demande de recharger. Essai : `node --test tests/product/large-tables.test.mjs`, qui relance les deux préversions publiées depuis l’historique Git.

### Liaisons vers une cellule

Une liaison peut viser une cellule. Cela tient dans deux points de plus, `points[4]` et `points[5]` (colonne et ligne à partir de 1, zéro pour l’objet entier) : ni DDL, ni option. Les images `63cd2828` et `e45dd7c` ouvrent le tableau, relient la liaison au bord du tableau entier et gardent ces deux points quand on déplace, écrit ou colore. Elles les perdent si on y déplace un bout de la liaison. Elles ne les corrigent pas quand on y ajoute, déplace ou retire une ligne : au retour de la version récente, la liaison vise alors la cellule qui a pris cette place. Rien n’est effacé et le démarrage n’est jamais bloqué. Essai : `node --test tests/product/connector-cells.test.mjs`.

### Verrou d’animation de tous les types

Le verrou « Seuls les animateurs peuvent déverrouiller » s’étend aux images, tableaux, zones, formes, traits, cartes et documents hors zone et hors groupe. Ni DDL, ni option, et le contrat `sqlite-v3` reste éteint : chaque verrou occupe une ligne masquée de `board_objects`, nommée `:hold:` suivi de l’identifiant de l’objet.

**Une image antérieure (`63cd2828`, `7fd81eda`) ignore ce niveau.** Elle montre un verrou ordinaire, que tout éditeur peut lever. Les post-it, textes et ellipses gardent leur protection habituelle. Pendant une bascule progressive, la même limite vaut pour les personnes servies par l’ancienne image. Le contrôle préalable au retour l’annonce sous le code `object_holds_ignored`, avec les tableaux concernés ; il ne refuse pas le retour. Prévenir alors les animateurs : ce qui ne doit pas bouger se protège alors en retirant le droit de modifier.

Au retour de la version récente, un objet resté verrouillé retrouve son niveau. Un objet levé entre-temps reste libre ; s’il a été levé puis verrouillé de nouveau **là-bas**, il redevient réservé aux animateurs. Le démarrage n’est jamais bloqué et aucun objet n’est effacé. Essai : `node --test tests/product/object-holds.test.mjs`, qui relance les deux images depuis l’historique Git.

### Images et tableaux du mode privé

Une image ou un tableau posé pendant une manche occupe une ligne masquée de `board_objects`, nommée `~private:` suivi de la manche, de la personne et de la note. Ni DDL, ni option.

**Terminer les manches avant un retour arrière.** Les images `63cd2828` et `7fd81eda` ignorent ces lignes : elles montrent à l’auteur un post-it vide à la place et publient ce post-it vide si la manche s’y termine. Elles ne montrent jamais le contenu. Il est alors perdu, et la version récente en efface le reste à son prochain démarrage. Le contrôle préalable au retour annonce ces tableaux sous le code `private_contents_ignored`, sans refuser le retour. Essai : `node --test tests/product/private-contents.test.mjs`, qui relance les deux images depuis l’historique Git.

### Dernier éditeur de tous les types

La preuve de l’auteur d’un trait, d’une zone, d’une image ou d’un tableau se range dans les tables existantes, sans DDL ni option. Les images `7d206f30` et `7fd81eda` l’ignorent. Si elles modifient l’objet, la version récente affiche ensuite « Attribution indisponible ».

Le premier démarrage ordinaire marque les objets nés d’une manche anonyme, en une transaction. Une bascule progressive ne le fait pas : la version récente relit alors le journal, et ne nomme personne non plus. Essai : `node --test tests/product/last-editor-transition.test.mjs`, qui relance les deux images depuis l’historique Git.

### Étapes masquées du plan de présentation

Le masquage d'une étape est un champ `hidden` ajouté à l'entrée du plan, dans le JSON existant, sans DDL ni option. L'image `856a63a` lit ces entrées et ignore le champ. Elle ne le conserve pas : la première modification du plan faite par un ancien réplica (ajout, déplacement, retrait) enlève tous les caches de ce tableau, et ses clients voient le contenu. Pendant une bascule progressive ou un retour arrière, ne pas compter sur une étape masquée et remettre les caches après coup. Le contenu des objets n'est jamais modifié. Un cache est un rideau d'animation, pas un droit d'accès : les membres et les visiteurs qui contribuent reçoivent le contenu. Un lien visiteur en lecture, une publication en direct et les vignettes de l'accueil en sont privés par le serveur ; un ancien réplica l'y remet. Masquer et révéler ajoutent les types `board.outline_step.hidden` et `board.outline_step.revealed` à l'audit : une ancienne console les affiche sous ce nom technique.

Une étape peut maintenant être une forme, une image, une carte ou une grille ; son type est dans le champ `kind` existant. L'image `856a63a` ne montre pas ces étapes, mais garde leur place quand elle réécrit le plan. Elle ne connaît pas non plus l'annulation des invitations : après un retour arrière, la commande échoue et une invitation non utilisée reste valable jusqu'à la fin de ses 24 heures.

### Bridge des compteurs de réactions (sans activation)

Le bridge reconnaît le schéma historique et les quatre variantes avec palette, avec ou sans verrous V3 et historique visiteur V13. Pour chacune de ces quatre variantes il accepte aussi l'ajout exact de la table privée de compteurs et de ses quatre déclencheurs. Chaque migration doit avoir été observée et reconnue séparément. Le démarrage n'installe pas ce contrat. Les commandes personnelles de réaction et le vidage de contenu v1 continuent de fonctionner.

Le précontrôle du retour géré sur un volume comportant les compteurs exige un manifeste attesté avec la propriété `stickyReactionCounters: "sqlite-sticky-reaction-counters-v1"` dans le profil enregistré. Il exige l'attestation d'une base arrêtée et une définition exacte du sous-schéma des compteurs, de la palette et des générations des notes. Le retour roulant utilise un paquet compatible avec cette définition. Une divergence entraîne l'indisponibilité et le refus des écritures.

La commande d'activation opérateur sera livrée et qualifiée avec la transition de compensation réversible. Avant toute future migration, il faudra retirer les processus incompatibles, qualifier le paquet de retour et vérifier la restauration monofichier. Voir [le contrat et son découpage](../../specs/001-tableau-collaboratif/sticky-clear.md#premier-bridge-physique--compteur-privé).

### Transition V13 consolidée de l’apparence des post-it visiteurs

Le paquet consolidé reconnaît les schémas historiques et V13 exacts et sait compenser, rétablir et restituer les reçus des quatre réglages visiteurs (étiquettes, couleur et épaisseur du contour, silhouette). Le réglage `MONAPP_VISITOR_HISTORY_V13_STYLES=1` ouvre leurs nouvelles poses. En son absence ou avec `0`, les quatre commandes de pose sont indisponibles, y compris via API, tandis que les historiques et reçus confirmés restent utilisables. Il n'y a pas de changement de table lors du passage de 0 à 1 ou du retour à 0.

Depuis `2c14539` ou un paquet de transition physique V13, utiliser le même paquet immuable consolidé pour les deux phases.

1. Déployer l’image consolidée avec `MONAPP_VISITOR_HISTORY_V13_STYLES=0`, en conservant la configuration visiteur, les sessions, l’origine HTTPS, le mode roulant et la politique SSO existants. Employer la recette d’amorçage ou de mise à jour décrite plus haut selon le mode actuel. Vérifier les sondes et la reprise de session. Attendre la fin du déploiement et le retrait des processus incompatibles avec les quatre champs. Le passage par les versions intermédiaires de pose n’est pas requis.
2. Sur une copie synthétique ou une sauvegarde de recette, vérifier le schéma effectivement présent. La palette doit être activée avant V13. Si le verrou d’animation V3 est déjà activé, il reste actif. V13 ne demande pas son activation. Qualifier la sauvegarde, la reprise des quatre champs et le retour sur l’image consolidée configurée à 0. Enregistrer l’empreinte approuvée de l’artefact avec `visitorHistory: sqlite-visitor-tags-border-shape-v13` dans le registre opérateur, avec les contrats SSO et verrou correspondant au site. Le précontrôle géré doit accepter la copie arrêtée et son empreinte avant de considérer le paquet de retour comme qualifié.
3. Quand le responsable a confirmé le retrait des anciens processus et la qualification de l’image de retour, exécuter la migration explicite avec le montage de base et le compte de service habituels. Le chemin de sauvegarde désigne un nouveau fichier. Si V13 est déjà actif, la commande vérifie l’état et ne répète pas la migration.

```sh
node scripts/migrate-visitor-history-v13.mjs --db "$MONAPP_DB" --backup /var/lib/monapp/monapp-avant-visiteur-v13.sqlite --legacy-drained --rollback-ready
```

L’instance roulante consolidée reconnaît exactement la transition V13. En mode classique, arrêter l’instance pendant cette migration physique et la redémarrer à 0. Vérifier que les sondes restent disponibles ou retrouvent leur état normal, et que les invités peuvent toujours utiliser les fonctions de contribution déjà en service. Les quatre nouveaux réglages restent cachés tant que l’option est à 0.

4. Une fois la qualification acceptée, activer les nouvelles poses en régénérant le manifeste OpenShift de cette même image avec `-p MONAPP_VISITOR_HISTORY_V13_STYLES=1`. Dans le mode roulant déjà établi, une modification de cette variable utilise le même protocole de bascule et la même base. Avec Docker, fournir cette variable au conteneur de l’image consolidée (ou dans la configuration Compose du site). La contribution visiteurs doit déjà être activée. Une instance configurée à 1 sur un schéma antérieur continue de servir les fonctions historiques, les nouvelles poses restant indisponibles.
5. Pour suspendre les nouveaux réglages, appliquer le même manifeste avec `MONAPP_VISITOR_HISTORY_V13_STYLES=0`, en conservant les liens visiteurs et la contribution. Les tentatives de nouvelles poses envoyées à une instance à 0 sont refusées avant la mutation; les requêtes déjà confirmées obtiennent leur reçu et peuvent être annulées et rétablies pendant la bascule. Aucun retrait de la table V13 n’est nécessaire. Ce retour est possible sans modification de schéma. Les images antérieures qui ne connaissent pas l’historique complet ne constituent plus des versions de repli après V13.

La migration de recette et la qualification OpenShift du site restent des contrôles opérateur. Les attestations ne doivent être émises qu’après ces vérifications. Voir le [contrat consolidé](../../specs/015-contribution-visiteur/history-v13-transition.md#paquet-consolidé-et-commutateur-de-pose).

### Bridge de compensation des réactions (sans activation)

Le second bridge élargit la reconnaissance du schéma physique sans exécuter de migration de démarrage. Il accepte les variantes du compteur existantes et, si le compteur est installé, les trois nouvelles tables de compensation privée et leurs objets de garde. Les douze ordres valides du compteur, de la compensation, de V3 et de V13 convergent sur la même définition. Vérifier la disponibilité de tous les processus entre chaque migration future. Un processus antérieur à ce bridge doit être retiré avant l'installation de la compensation. En mode classique arrêter tous les processus avant chaque migration. Le second bridge refuse définitivement les écritures d'une instance classique historique qui observe l'apparition de l'un des deux contrats physiques de réactions. Le prédécesseur exact `581f125` démarré avant le compteur peut encore écrire malgré sa sonde négative; le test de drainage doit donc confirmer l'arrêt effectif des processus, pas seulement la disponibilité de leurs sondes.

Pour vérifier un retour géré sur un volume comportant ces tables, utiliser le précontrôle du bridge compatible avec ce contrat et un manifeste approuvé portant conjointement `stickyReactionCounters: "sqlite-sticky-reaction-counters-v1"` et `stickyReactionCompensation: "sqlite-sticky-reaction-compensation-v1"`. Il vérifie la définition du sous-schéma, les références, les cohortes conservées et l'attestation de base arrêtée. L'ancien outil de précontrôle ne connaît pas la propriété de compensation et n'est pas suffisant pour qualifier ce retour. Le serveur vérifie séparément l'empreinte physique complète au démarrage et lors des transitions roulantes.

Le protocole de vidage V1 est conservé. Aucun service de compensation, aucune activation et aucun outil d'exploitation de migration vers cette structure ne sont encore livrés. La sauvegarde monofichier inclut les compensations et doit être protégée et restaurée avec un binaire compatible. Voir [le contrat physique et les limites proposées pour le futur service](../../specs/001-tableau-collaboratif/sticky-clear.md#second-bridge-physique--compensation-privée).

### Administration avancée d’un espace (sans activation)

Le contrat `sqlite-workspace-administration-v1` suit la même règle : le mode roulant reconnaît la base avec ou sans lui, en combinaison avec les contrats ci-dessus, et le démarrage ne l’installe jamais. Une image antérieure refuse en mode roulant une base qui le porte. La même commande y ajoute `sqlite-organization-visitor-options-v1`, soumis à la même règle : une image qui ne connaît que le premier refuse alors le mode roulant. Commande, conditions et retour : [Administration avancée](administration-avancee.md). Elle y ajoute enfin `sqlite-space-openings-v1`, sous la même règle : une image qui ne connaît que les deux premiers contrats refuse le mode roulant une fois ces tables installées. Déployer d’abord partout une image qui le connaît. Avec `--application`, elle y ajoute `sqlite-application-administration-v1`, à la même condition : voir [administration générale](administration-generale.md).
