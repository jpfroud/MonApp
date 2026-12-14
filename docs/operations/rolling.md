# Mises à jour de Canevif sur un nœud Linux

**État expérimental.** Réserver ce mode aux essais sur copie. Le serveur classique reste le mode par défaut. La bascule porte sur une mise à jour planifiée. Une coupure du disque, la perte du nœud ou une panne du successeur après prise de contrôle requièrent une intervention. Le service peut rester joignable pendant une reconnexion des WebSockets.

## Avant la première mise à jour

- Les deux versions doivent exécuter le protocole de bascule 1. La préversion `recette-canevif-0acebfd` l’ignore. Prévoir une première fenêtre de maintenance, sauvegarder et restaurer sur une copie de contrôle, laisser finir les imports et les ateliers, attendre la synchronisation des onglets et arrêter proprement l’ancienne version. Ne jamais mettre cette version et la nouvelle en distribution simultanée.
- Sur une installation neuve ou si une migration est nécessaire, démarrer une seule fois la nouvelle image sans `MONAPP_ROLLING`, vérifier les données et l’arrêter. Les mises à jour suivantes peuvent utiliser le mode roulant. Pour conserver les ressources d’une ancienne interface lors de l’amorçage, publier son répertoire `dist` dans le cache avec le module de la nouvelle image avant de rouvrir le trafic. À défaut, recharger les onglets après cette première maintenance.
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

Conserver `Recreate` pour l’amorçage et le mode classique. Le rendu actuel reste inchangé. Pour les essais suivants, conserver un seul réplica cible, activer `MONAPP_ROLLING=1` et la sonde de disponibilité avant de passer à `RollingUpdate`. Garantir le même nœud et le même UID par la configuration du cluster. Vérifier qu’un second pod peut monter simultanément le volume. [ReadWriteOnce](https://kubernetes.io/docs/concepts/storage/persistent-volumes/) permet plusieurs pods sur un nœud selon le pilote. `ReadWriteOncePod` ne convient pas. Ne pas dégrader les règles de sécurité pour contourner un refus.

Appliquer ces valeurs au Deployment rendu et conserver les autres champs, notamment l’en-tête Host des sondes, les secrets externes et la sonde de vie `/api/health`.

```yaml
spec:
  replicas: 1
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  template:
    spec:
      terminationGracePeriodSeconds: 45
      containers:
        - name: monapp
          env:
            - name: MONAPP_ROLLING
              value: "1"
          readinessProbe:
            httpGet:
              path: /api/ready
              port: http
            timeoutSeconds: 5
            failureThreshold: 5
```

## Contrat de compatibilité

Pour le moment, admettre seulement des binaires compatibles avec le **même schéma physique** et le même protocole des données. Tester le nouveau lecteur sur les données précédentes, puis le lecteur précédent sur les écritures nouvelles. Le démarrage roulant construit son schéma attendu en mémoire et refuse une divergence, un index de recherche obsolète ou un changement de version de schéma. Les changements de structure même additifs demandent actuellement une fenêtre séparée. Ne jamais modifier les tables pendant le recouvrement. Vérifier les règles de retour arrière métier avant d’activer de nouveaux types de données.

Les sessions persistantes restent en base. Les demandes OIDC en cours sont transmises une fois par socket privée sous enveloppe chiffrée, avec vérification de la configuration du fournisseur. Une modification du secret ou du fournisseur doit être planifiée séparément. La présence, les appels et certaines animations d’atelier en mémoire ne sont pas transférés. La validation navigateur, les droits en concurrence, les opérations spécialisées et le déploiement partagé restent à qualifier.
