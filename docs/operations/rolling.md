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

La migration de l’historique visiteur V13 est explicite et distincte de celle du verrou V3. Le paquet de transition doit déjà reconnaître le schéma souhaité et être déployé avant toute migration. Exécuter les transitions une par une, contrôler `/api/ready` sur chaque processus et conserver chaque sauvegarde distincte. Un retour à `2c14539` est possible tant que la base conserve un schéma qu'il reconnaît (y compris les verrous V3 qu'il sait retirer). Après V13, le repli roulant doit provenir d'un paquet attesté pour V13; `2c14539` refuse ce nouveau schéma. La procédure de sauvegarde et le précontrôle géré identifient le registre de compatibilité approprié au contenu du volume.

```sh
node scripts/migrate-visitor-history-v13.mjs --db "$MONAPP_DB" --backup /var/lib/monapp/monapp-avant-historique-visiteur-v13.sqlite --legacy-drained --rollback-ready
```

### Style des liaisons de carte mentale

Le style optionnel des liaisons est stocké dans le JSON du nœud enfant, sans DDL. Les nouveaux binaires savent lire et préserver ce champ. Laisser `MONAPP_MIND_MAP_BRANCH_STYLES` désactivé pendant la bascule depuis une version qui ne reconnaît pas le champ. Après disponibilité de tous les nouveaux réplicas et retrait des anciens, déployer la même image avec `MONAPP_MIND_MAP_BRANCH_STYLES=1` pour proposer l’édition. Un ancien navigateur reçoit la projection compatible et peut continuer les opérations historiques du nœud. Après activation, conserver une image de repli qui reconnaît ce champ et la même configuration d’écriture. La procédure de retour vers une version antérieure à ce bridge est distincte et ne doit pas servir sur un volume comportant les nouveaux styles.

### Bridge des compteurs de réactions (sans activation)

Le bridge reconnaît le schéma historique et les quatre variantes avec palette, avec ou sans verrous V3 et historique visiteur V13. Pour chacune de ces quatre variantes il accepte aussi l'ajout exact de la table privée de compteurs et de ses quatre déclencheurs. Chaque migration doit avoir été observée et reconnue séparément. Le démarrage n'installe pas ce contrat. Les commandes personnelles de réaction et le vidage de contenu v1 continuent de fonctionner.

Le précontrôle du retour géré sur un volume comportant les compteurs exige un manifeste attesté avec la propriété `stickyReactionCounters: "sqlite-sticky-reaction-counters-v1"` dans le profil enregistré. Il exige l'attestation d'une base arrêtée et une définition exacte du sous-schéma des compteurs, de la palette et des générations des notes. Le retour roulant utilise un paquet compatible avec cette définition. Une divergence entraîne l'indisponibilité et le refus des écritures.

La commande d'activation opérateur sera livrée et qualifiée avec la transition de compensation réversible. Avant toute future migration, il faudra retirer les processus incompatibles, qualifier le paquet de retour et vérifier la restauration monofichier. Voir [le contrat et son découpage](../../specs/001-tableau-collaboratif/sticky-clear.md#premier-bridge-physique--compteur-privé).
