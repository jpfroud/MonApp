# Canevif avec le SSO de votre organisation

Canevif utilise un fournisseur **OpenID Connect** par instance. Commencer en préproduction avec une base dédiée, un compte local de test et des identités de test chez le fournisseur. Enregistrer le client puis suivre la procédure de votre plateforme.

## Choisir le mode de connexion

| Mode | Docker Compose | OpenShift | À l’ouverture de Canevif sans session |
|---|---|---|---|
| Manuel, par défaut | `CANEVIF_OIDC_AUTO_LOGIN=0` ou variable absente | Variable absente des réglages | Choix entre le mot de passe et le bouton SSO. La connexion SSO exige une association préalable. |
| Automatique | `CANEVIF_OIDC_AUTO_LOGIN=1` | `CANEVIF_OIDC_AUTO_LOGIN=1` dans les réglages | Redirection vers le fournisseur. Sa session existante peut suffire pour revenir à **Mes tableaux**. Un premier accès peut créer un compte. |

**Avant d’activer le mode automatique**, limiter chez le fournisseur les personnes autorisées à utiliser ce client. Le bouton SSO du mode automatique utilise les mêmes règles de création de compte que la redirection. Prévoir un essai du mot de passe local sur `https://tableau.example.test/?login=local` en remplaçant l’hôte par le vôtre.

Si vos utilisateurs possèdent déjà des comptes locaux et que les adresses diffèrent ou manquent chez le fournisseur, effectuer d’abord les associations en mode manuel depuis la bibliothèque pour éviter de créer des comptes distincts.

Les deux modes conservent les mots de passe locaux et les droits en place. Une politique de **SSO obligatoire** pour les ressources d’une organisation est un réglage indépendant, décrit à la fin de ce guide.

Le raccordement concerne un client web confidentiel OIDC. Si votre organisation propose uniquement SAML, il faut lui demander une application OIDC ou un fournisseur intermédiaire compatible. Aucun rôle Canevif n’est déduit automatiquement de l’adresse électronique, du domaine ou des groupes.

## 1. Enregistrer le client chez le fournisseur

| Champ | Valeur à fournir |
|---|---|
| Origine publique de Canevif | URL HTTPS sans chemin, par exemple `https://tableau.example.test` |
| URL de retour exacte | `https://tableau.example.test/api/auth/oidc/callback` en remplaçant le nom d’hôte et le port éventuel |
| Profil du client | Application web confidentielle, code d’autorisation, PKCE S256, authentification `client_secret_basic` |
| Portées | `openid email profile` pour la connexion en mode automatique. `openid` pour le mode manuel, la liaison depuis la bibliothèque et la vérification renforcée. |
| Identité | Jeton d’identité RS256, sujet stable (`sub`). Pour renseigner une adresse réelle à la création, fournir `email` et le booléen `email_verified=true` dans ce jeton. Si l’adresse manque et que le fournisseur annonce un point `UserInfo` de même origine HTTPS, Canevif peut y lire ces champs après contrôle du même `sub`. |
| Réauthentification | Prendre en charge `max_age=0` et `auth_time` pour l’association depuis la bibliothèque, une collision sans adresse vérifiée et la vérification renforcée. La connexion automatique laisse le fournisseur décider des étapes à présenter. |
| Émetteur | Valeur HTTPS exacte du champ `issuer` du document de découverte, chemin d’organisation ou de realm compris |

Les points d’autorisation, d’échange du code et de clés doivent être sur la même origine HTTPS que l’émetteur. Vérifier la découverte et les autorités de certification depuis le conteneur. Si le fournisseur utilise une autorité interne, la donner à Canevif comme [plus bas](#autorité-interne). Ne pas désactiver la validation TLS. Réserver la même URL canonique au navigateur, à la Route ou au proxy et au serveur. Préserver le `Host`, accepter WSS et exclure les paramètres de retour OIDC des journaux, y compris au niveau du proxy. Une seule réplique dessert le flux temporaire de cinq minutes.

Le secret du client reste dans le coffre de l’organisation. Le faire livrer par le dispositif de secrets du site. Le fichier monté contient une seule valeur UTF-8 de 1 à 4 096 octets, sans BOM, espace de bord ou caractères de contrôle, avec un éventuel LF ou CRLF final. Ne jamais le joindre à un ticket, le mettre dans Git, le donner à l’agent ou le passer en argument. L’ancien réglage `CANEVIF_OIDC_CLIENT_SECRET` et le nouveau `CANEVIF_OIDC_CLIENT_SECRET_FILE` sont exclusifs.

### Autorité interne

Sans elle, la connexion échoue avec `UNABLE_TO_VERIFY_LEAF_SIGNATURE`. Avec Compose, écrire `compose.autorite.yaml` et l’ajouter à chaque commande, `-f` compris :

```yaml
services:
  canevif:
    environment: { NODE_EXTRA_CA_CERTS: /run/config/autorite.crt }
    volumes: ["/chemin/absolu/autorite.crt:/run/config/autorite.crt:ro"]
```

Sur un cluster : une ConfigMap avec ce certificat, montée dans le conteneur `canevif`, et la même variable.

## 2. Déployer sur OpenShift ou Kubernetes

Partir du dossier `kubernetes` de la **même version** que l’image. L’équipe d’exploitation crée dans le projet le Secret Opaque `canevif-oidc`, avec la clé **client-secret**, à part des manifestes. Puis, dans [votre copie de `kubernetes/exemple/`](../../kubernetes/README.md#openshift) :

```yaml
components:
  - ../components/sso
  - ../components/adresse
configMapGenerator:
  - name: canevif
    behavior: merge
    literals:
      - CANEVIF_PUBLIC_ORIGIN=https://canevif.exemple.fr
      - CANEVIF_OIDC_ISSUER=https://identite.exemple.fr/realms/canevif
      - CANEVIF_OIDC_CLIENT_ID=canevif
      # - CANEVIF_OIDC_AUTO_LOGIN=1          # mode automatique
      # - CANEVIF_PASSWORD_REGISTRATION=0    # plus de compte par mot de passe
```

```bash
oc apply -k kubernetes/chez-nous --dry-run=server
oc apply -k kubernetes/chez-nous
oc -n canevif rollout status deployment/canevif
curl --fail --silent --show-error "https://$ROUTE_HOST/api/health"
curl --fail --silent --show-error "https://$ROUTE_HOST/api/auth/oidc/config"
```

La clé se monte en lecture seule dans `/run/secrets/canevif-oidc/client-secret`, pour le seul conteneur `canevif`, qui la lit au démarrage. Après son remplacement, redémarrer Canevif. L’essai à blanc ne garantit ni la présence du Secret ni la validité des identifiants. Sur une installation existante, garder la taille et la classe des volumes, les adresses des routeurs et les réglages des liens visiteurs.

## 3. Déployer avec Docker Compose

Charger l’image de la version et vérifier son identifiant avec le reçu. Utiliser une version récente de Compose qui gère [la suppression de la construction héritée avec `!reset`](https://docs.docker.com/reference/compose-file/merge/). L’instance écoute sur `127.0.0.1:4173`. Prévoir un proxy HTTPS sur cet hôte. Conserver le nom du projet Compose existant si une instance doit retrouver son volume. Pour un essai isolé, choisir un nom dédié.

Dans Bash, exporter `CANEVIF_IMAGE` avec le tag local chargé, `CANEVIF_PUBLIC_ORIGIN`, `CANEVIF_OIDC_ISSUER`, `CANEVIF_OIDC_CLIENT_ID` et `CANEVIF_OIDC_SECRET_PATH`. Cette dernière variable est le **chemin absolu** du fichier fourni par le coffre sur l’hôte. Vérifier aussi sa cible réelle hors dépôt et hors contexte de construction. Elle doit être lisible par l’UID 1000 ou son groupe 0 et protégée des autres utilisateurs. Le [secret Compose](https://docs.docker.com/compose/how-tos/use-secrets/) est monté dans `/run/secrets/canevif-oidc`.

Dans le même shell, choisir le mode **avant** de lancer Compose. Vérifier également les valeurs fournies par le fichier `.env`, s’il existe.

- **Automatique** — exécuter `export CANEVIF_OIDC_AUTO_LOGIN=1`.
- **Manuel** — exécuter `export CANEVIF_OIDC_AUTO_LOGIN=0`.

Depuis le dossier des deux fichiers Compose, lancer les commandes suivantes.

```bash
docker compose -f compose.yaml -f compose.oidc.yaml config --quiet
docker compose -f compose.yaml -f compose.oidc.yaml up -d --wait --no-build --pull never
docker compose -f compose.yaml -f compose.oidc.yaml ps
curl --fail --silent --show-error "$CANEVIF_PUBLIC_ORIGIN/api/health"
curl --fail --silent --show-error "$CANEVIF_PUBLIC_ORIGIN/api/auth/oidc/config"
```

Le préchargement du volume peut créer un fichier de base vide sur un volume neuf. La commande `config --quiet` contrôle le rendu Compose. Le serveur valide `CANEVIF_OIDC_AUTO_LOGIN` avant d’ouvrir SQLite. Il refuse toute valeur explicite autre que `0` ou `1`, y compris une chaîne vide. Une configuration OIDC incomplète ou le mode automatique sans OIDC bloque également le démarrage. Au démarrage, une erreur sur le fichier invite à en vérifier le chemin, le montage, le format et les droits, sans afficher son contenu.

## 4. Vérifier la connexion et les droits

Après le démarrage, `/api/health` contrôle le service. Sur `/api/auth/oidc/config`, vérifier que `enabled` vaut `true` et que `autoLogin` apparaît avec la valeur `true` uniquement en mode automatique. Ces contrôles ne contactent pas le fournisseur. Poursuivre les essais dans des profils de navigateur distincts.

### Essai du mode automatique

1. **Nouvelle identité.** Avec une session ouverte chez le fournisseur mais aucune session Canevif, ouvrir la racine du site. Vérifier l’arrivée sur **Mes tableaux**. Le nouveau compte n’a aucun mot de passe Canevif. Aucune invitation, appartenance ou attribution de rôle ne découle de la connexion. Sans adresse vérifiée exploitable et en l’absence de conflit, le compte reçoit un identifiant aléatoire en `@oidc.invalid`. Cette adresse ne reçoit aucun message.
2. **Identité connue.** Revenir avec le même émetteur et le même sujet (`iss`, `sub`). Vérifier que les tableaux et les droits sont identiques, même si le nom ou l’adresse a changé chez le fournisseur. Un compte suspendu reste inaccessible.
3. **Adresse déjà utilisée.** Essayer une identité encore inconnue dont l’adresse correspond au compte local. Canevif demande de confirmer l’association avec l’adresse et le mot de passe de ce compte, sur l’origine Canevif, dans le navigateur qui vient de réussir le SSO. Vérifier à l’écran le nom, l’adresse et l’émetteur complet avant de saisir le mot de passe Canevif. Si l’adresse est présente mais que le fournisseur ne la certifie pas, une nouvelle authentification du même sujet chez lui est exigée avant cette étape. Vérifier le refus d’un autre compte et la possibilité d’annuler. Le délai total est de cinq minutes. Après trois échecs, recommencer la connexion. Recommencer puis confirmer. Les tableaux et les droits existants restent attachés au même compte, accessible par SSO et par mot de passe. Une adresse identique seule ne permet jamais une fusion.
4. **Retour et annulation.** Vérifier qu’une session Canevif active reste ouverte. Essayer une invitation et un lien visiteur. Le visiteur doit ouvrir le tableau directement sans compte. Ouvrir une invitation de membre sans session, choisir **Se connecter avec mon organisation** et vérifier le retour à l’invitation : nom, rôle et compte utilisé. Rien n’est accepté avant **Rejoindre**, même après un rechargement. Le lien et son jeton ne passent jamais par le fournisseur : ni dans l’adresse de retour, ni dans `state`, ni dans un en-tête `Referer`. Ils restent dans l’onglet, six minutes au plus, et s’effacent au retour. Passé ce délai, ou si le navigateur refuse le stockage de session, rouvrir le lien initial : il n’a pas servi. Une invitation ouverte ne déclenche pas la redirection automatique. Une invitation est un lien au porteur : Canevif n’en connaît pas l’adresse destinataire et montre donc le compte utilisé avant l’accord. Annuler la connexion, revenir en arrière ou se déconnecter volontairement. L’écran de connexion doit rester accessible sans nouvelle redirection automatique.

### Essai du mode manuel

1. Sur l’origine HTTPS, ouvrir un compte Canevif de test existant et utiliser **Associer une identité d’organisation** depuis la bibliothèque. Confirmer le mot de passe Canevif, choisir **Associer mon identité** et terminer la réauthentification chez le fournisseur.
2. Fermer la session. Dans un autre profil de navigateur, choisir **Se connecter avec mon organisation**. Vérifier l’identité retrouvée et les tableaux autorisés. Avec une identité non associée, vérifier le refus de connexion. En cas d’échec, vérifier l’émetteur exact, le retour déclaré, la stabilité du sujet et les paramètres de réauthentification.

Dans les deux modes, vérifier qu’un lecteur reste lecteur, qu’un utilisateur sans accès ne voit pas un tableau privé, que les mises à jour WSS arrivent en direct et qu’un lien visiteur respecte les droits du tableau.

### Fermer l’inscription par mot de passe

Par défaut, une personne peut encore créer un compte avec une adresse et un mot de passe, à côté du SSO : l’adresse n’est pas vérifiée, et ce compte échappe à l’annuaire. **Avec le SSO, fermer cette inscription.**

1. Créer d’abord un compte local de secours et garder son mot de passe dans le coffre. Il entre par `/?login=local`, même si le fournisseur est en panne.
2. Sur OpenShift, ajouter `CANEVIF_PASSWORD_REGISTRATION=0` aux réglages. Sur Compose, exécuter `export CANEVIF_PASSWORD_REGISTRATION=0`. Toute valeur autre que `0` ou `1` bloque le démarrage.
3. Vérifier que `/api/auth/oidc/config` contient `"registration":false`, que la page de connexion ne propose plus **Créer un compte** ni le tableau d’exemple, et que le compte de secours entre.

Les comptes existants gardent leur mot de passe et leurs tableaux. Une invitation ne crée pas de compte : la personne invitée se connecte d’abord par le SSO. Une version antérieure de Canevif ignore ce réglage et rouvre l’inscription. Pour revenir en arrière, retirer l’option ou remettre `1`.

Pour créer un compte de secours alors que l’inscription est déjà fermée, ou remplacer un mot de passe perdu, lancer sur le serveur :

```bash
# Sur un cluster : oc exec -it deployment/canevif -- node …
docker compose exec canevif node server/manage-accounts.mjs password --email secours@example.test --create "Compte de secours"
docker compose exec canevif node server/manage-accounts.mjs password --email personne@example.test
```

La seconde commande retire aussi l’identité d’organisation associée, que la personne associera de nouveau (`--keep-identity` la garde), et ferme toutes les sessions du compte ; un tableau déjà ouvert se ferme en 25 secondes au plus. Les jetons de lecture créés par la personne restent valables jusqu’à leur échéance. Le mot de passe s’affiche une seule fois : le remettre par un canal sûr, sans l’écrire dans un ticket ni un journal de commandes. Un compte SSO ou géré par l’annuaire est refusé.

### Adresse déjà réservée par un autre compte

Tant que l’inscription par mot de passe est ouverte, l’adresse saisie n’est pas vérifiée. Un compte peut donc porter l’adresse d’une autre personne, et celle-ci, à sa première connexion par l’organisation, se voit demander un mot de passe qu’elle n’a pas. Au démarrage, avec la connexion automatique, le journal donne le nombre de comptes dans ce cas, sans adresse.

```bash
node server/manage-accounts.mjs address                                          # les lister, avec leurs tableaux et leurs espaces
node server/manage-accounts.mjs address --email personne@example.test --release  # libérer une adresse
```

**Vérifier d’abord avec la personne** qu’elle n’a jamais créé ce compte. L’ancien compte garde son mot de passe, ses tableaux et ses accès, sous une adresse de remplacement affichée par la commande ; ses sessions se ferment. Des tableaux ou des espaces ont pu être partagés avec lui en croyant inviter la personne : les retirer dans **Partager** ou dans l’administration de l’espace. Le compte de secours apparaît aussi dans la liste : le garder. Un compte géré par l’annuaire est refusé. Un compte auquel une identité est associée ne figure pas dans la liste, et cette identité peut porter une autre adresse : en cas de doute, la voir avec `identity`, la retirer si ce n’est pas la bonne, puis libérer l’adresse.

### Identité associée à un compte

La personne voit l’identité d’organisation associée dans **Mon compte**, où une association récente se signale. Elle la retire avec son mot de passe, ce qui ferme ses autres sessions. Dans un espace où cette connexion est obligatoire, il faut en plus une vérification de moins de cinq minutes. Si l’identité n’est pas la sienne, ou si la personne possède cet espace, le retrait revient à l’exploitation :

```bash
node server/manage-accounts.mjs identity --email personne@example.test           # voir
node server/manage-accounts.mjs identity --email personne@example.test --remove  # retirer et fermer les sessions
```

Sans identité associée, le propriétaire d’un espace à connexion obligatoire le ferme à tous : la commande refuse, sauf après avoir confié l’espace ou avec `--space-closes`.

## 5. Récupérer l’accès et revenir au mode manuel

- **Fournisseur indisponible ou tentative interrompue.** Ouvrir `/?login=local` sur le site Canevif pour utiliser un mot de passe existant. Ce chemin ne donne aucun mot de passe à un compte créé par SSO et ne contourne aucune politique obligatoire. Pour un compte exclusivement SSO, rétablir l’accès chez le fournisseur avec le même émetteur et le même sujet, puis utiliser **Se connecter avec mon organisation**.
- **Association impossible.** La tentative entière expire après cinq minutes ou lors d’un redémarrage. Vérifier l’identité sélectionnée, fermer toute autre session Canevif de ce navigateur et recommencer depuis le bouton SSO. En cas de compte géré, suspendu ou déjà associé à un autre sujet, faire vérifier la situation par l’administrateur. Ne jamais modifier les associations directement en base.
- **Erreur de connexion ou rotation du secret.** Vérifier le profil OIDC, le retour HTTPS exact, l’heure et la confiance TLS. Après un remplacement du secret, recréer le conteneur avec `up -d --wait --force-recreate --no-build --pull never` en conservant les deux options `-f`, ou redémarrer le Deployment OpenShift. Refaire le parcours utilisateur avant de retirer l’ancienne version du coffre. Exclure des diagnostics les URL de retour complètes, cookies, mots de passe, codes et jetons.

**Pour arrêter la connexion automatique**, garder le même profil OIDC, la base et la politique d’organisation éventuelle. Sur Compose, définir `export CANEVIF_OIDC_AUTO_LOGIN=0` puis reprendre la procédure `config` et `up` ci-dessus. Sur OpenShift, mettre `CANEVIF_OIDC_AUTO_LOGIN=0` dans `configMapGenerator`, puis appliquer la surcouche. Vérifier l’absence du champ `autoLogin` et tester le bouton SSO avec un compte déjà lié. Cette opération conserve les comptes et les associations sans migration. Retirer entièrement OIDC empêcherait les comptes exclusivement SSO de se reconnecter.

## 6. Rendre le SSO obligatoire pour une organisation

Vérifier d’abord la liaison du propriétaire, la récupération d’une preuve récente et le [démarrage avec une politique](runbook.md#démarrage-avec-une-politique-sso-obligatoire-déjà-préparée). L’exemple ci-dessous part d’une politique absente et exige une preuve de moins de cinq minutes. L’origine publique, l’émetteur et l’identifiant client doivent correspondre au profil du service.

La décision s’écrit dans la base, Canevif arrêté : **sauvegarder d’abord** ([guide](postgresql.md#sauvegarder-et-restaurer)), puis jouer à blanc. Avec Compose, `docker compose` portant les mêmes `-f` qu’au démarrage :

```bash
docker compose stop canevif
docker compose run --rm --no-deps schema node server/postgres/manage.mjs migrate --contract organization-sso
docker compose run --rm --no-deps canevif node scripts/prepare-organization-sso.mjs \
  --organization "$ORGANIZATION_ID" --owner "$OWNER_ID" --max-auth-age-seconds 300 --expected-version 0
```

La dernière commande lit `CANEVIF_DB` et le profil OIDC du service, joue tous les contrôles du démarrage, puis annule tout : elle répond `"prepared":false` avec `"startupPolicyChecksPassed":true`. La relancer avec `--apply` pour enregistrer, définir `CANEVIF_ORGANIZATION_SSO_RUNTIME=1`, puis démarrer. Un refus donne sa raison dans `reason` et n’écrit rien, sauf `policy_outcome_unknown` : la liaison est tombée pendant l’enregistrement, et la politique est peut-être écrite. Relancer alors la même commande à blanc : `policy_already_enforced` dit qu’elle l’est ; un service encore en marche se voit après 32 secondes (`postgres_in_use`). Sur OpenShift, jouer les mêmes commandes service arrêté, `migrate` avec le compte propriétaire et la préparation avec le compte du service, puis ajouter `CANEVIF_ORGANIZATION_SSO_RUNTIME=1` au rendu OIDC.

Une connexion locale seule doit alors être refusée pour les ressources protégées de cette organisation. Tester le renouvellement et l’expiration de la preuve sur HTTP et WSS.

Pour revenir en arrière, arrêter les écritures et rétablir un paquet qualifié pour ce registre avec son profil OIDC. Une base à politique active refuse le démarrage si l’option est retirée. Ne jamais effacer les lignes du registre. Si une restauration de sauvegarde antérieure à la politique est nécessaire, l’exploitation doit d’abord traiter les écritures intervenues depuis la sauvegarde et approuver la reprise.

## Références

Le profil s’appuie sur [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html#AuthRequest), [la découverte du fournisseur](https://openid.net/specs/openid-connect-discovery-1_0.html#ProviderConfigurationValidation) et les [Secrets Kubernetes obligatoires](https://kubernetes.io/docs/concepts/configuration/secret/#optional-secrets). Les vérifications locales ne qualifient ni le fournisseur d’identité interne ni le cluster cible.
