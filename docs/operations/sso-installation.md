# Canevif avec le SSO de votre organisation

Cette installation utilise un fournisseur **OpenID Connect** par instance. Commencer dans un projet de préproduction avec une base dédiée et deux comptes de test. L’activation de la connexion fédérée laisse le mot de passe local disponible. Pour imposer une preuve SSO récente sur les ressources d’une organisation précise, préparer ensuite sa politique sur une copie de la base.

Le raccordement concerne un client web confidentiel OIDC. Si votre organisation propose uniquement SAML, il faut lui demander une application OIDC ou un fournisseur intermédiaire compatible. Aucun rôle Canevif n’est déduit automatiquement de l’adresse électronique, du domaine ou des groupes.

## 1. Enregistrer le client chez le fournisseur

| Champ | Valeur à fournir |
|---|---|
| Origine publique de Canevif | URL HTTPS sans chemin, par exemple `https://tableau.example.test` |
| URL de retour exacte | `https://tableau.example.test/api/auth/oidc/callback` en remplaçant le nom d’hôte et le port éventuel |
| Profil du client | Application web confidentielle, code d’autorisation, PKCE S256, authentification `client_secret_basic` |
| Identité | Jeton d’identité RS256, sujet stable, prise en charge de `max_age=0` et de la valeur `auth_time` |
| Émetteur | Valeur HTTPS exacte du champ `issuer` du document de découverte, chemin d’organisation ou de realm compris |

Les points d’autorisation, d’échange du code et de clés doivent être sur la même origine HTTPS que l’émetteur. Vérifier la découverte et les autorités de certification depuis le conteneur. Si le fournisseur utilise une autorité interne, installer sa chaîne publique approuvée dans la confiance du client Node avant le démarrage. Ne pas désactiver la validation TLS. Réserver la même URL canonique au navigateur, à la Route ou au proxy et au serveur. Préserver le `Host`, accepter WSS et exclure les paramètres de retour OIDC des journaux, y compris au niveau du proxy. Une seule réplique dessert le flux temporaire de cinq minutes.

Le secret du client reste dans le coffre de l’organisation. Le faire livrer par le dispositif de secrets du site. Le fichier monté contient une seule valeur UTF-8 de 1 à 4 096 octets, sans BOM, espace de bord ou caractères de contrôle, avec un éventuel LF ou CRLF final. Ne jamais le joindre à un ticket, le mettre dans Git, le donner à l’agent ou le passer en argument. L’ancien réglage `MONAPP_OIDC_CLIENT_SECRET` et le nouveau `MONAPP_OIDC_CLIENT_SECRET_FILE` sont exclusifs.

## 2. Déployer sur OpenShift

Partir du modèle et du répertoire `openshift` de la **même préversion** que l’image Linux amd64. Utiliser Node 24 pour le rendu. Le guide de la préversion décrit le transfert vers le registre et la récupération du digest. Le projet cible doit posséder un Secret Opaque, par exemple `canevif-oidc`, avec la clé **client-secret**. Son nom doit être distinct des Secrets d’appels. L’équipe d’exploitation le provisionne indépendamment des manifestes.

Depuis le répertoire contenant `openshift/` et `server/`, fournir dans le shell les variables non sensibles suivantes. `IMAGE_REPOSITORY` désigne le dépôt sans tag, `IMAGE_SHA256` le digest du registre sans son préfixe, `ROUTE_HOST` le nom DNS sans schéma, `STORAGE_CLASS` la classe du PVC, `OIDC_ISSUER` et `OIDC_CLIENT_ID` les valeurs enregistrées. Les exemples utilisent Bash. Contrôler le projet actif avant l’admission.

```bash
set -euo pipefail
oc project -q
oc process --local -o json -f openshift/monapp-template.json \
  -p "IMAGE_REPOSITORY=$IMAGE_REPOSITORY" -p "IMAGE_SHA256=$IMAGE_SHA256" \
  -p "ROUTE_HOST=$ROUTE_HOST" -p "STORAGE_CLASS=$STORAGE_CLASS" \
  > base.json
node openshift/render-oidc.mjs --issuer "$OIDC_ISSUER" \
  --client-id "$OIDC_CLIENT_ID" --secret-name canevif-oidc \
  < base.json > canevif-oidc.json
oc apply --dry-run=server -f canevif-oidc.json
```

Sur une installation existante, reprendre exactement la capacité du PVC, les IP du proxy et les paramètres des liens invités déjà retenus lors du rendu de `base.json`. Le modèle utilise les valeurs par défaut pour les paramètres facultatifs omis. Si les appels de groupe sont activés, appliquer leur rendu avant le rendu OIDC. Le rendu OIDC contrôle la structure du modèle livré. Appliquer les personnalisations d’exploitation approuvées après cette étape et relire le manifeste final.

Le rendu ajoute un seul montage en lecture seule sur le conteneur `monapp`. La clé obligatoire se trouve dans `/run/secrets/canevif-oidc/client-secret`. Le serveur lit le fichier au démarrage. Vérifier que l’UID attribué peut le lire via son groupe et que le PVC est accessible. L’admission à blanc ne garantit ni la présence du Secret ni la validité des identifiants. Après validation du projet, de la sauvegarde et du manifeste par l’exploitation, appliquer le fichier **canevif-oidc.json**. Conserver une seule réplique.

```bash
oc apply -f canevif-oidc.json
oc rollout status deployment/monapp
curl --fail --silent --show-error "https://$ROUTE_HOST/api/health"
```

## 3. Déployer avec Docker Compose

Charger l’image de la préversion et vérifier son identifiant avec le reçu. Utiliser une version récente de Compose qui gère [la suppression de la construction héritée avec `!reset`](https://docs.docker.com/reference/compose-file/merge/). L’instance écoute sur `127.0.0.1:4173`. Prévoir un proxy HTTPS sur cet hôte. Conserver le nom du projet Compose existant si une instance doit retrouver son volume. Pour un essai isolé, choisir un nom dédié.

Définir `CANEVIF_IMAGE` avec le tag local chargé, `MONAPP_PUBLIC_ORIGIN`, `MONAPP_OIDC_ISSUER`, `MONAPP_OIDC_CLIENT_ID` et `CANEVIF_OIDC_SECRET_PATH`. Cette dernière variable est le **chemin absolu** du fichier fourni par le coffre sur l’hôte. Vérifier aussi sa cible réelle hors dépôt et hors contexte de construction. Elle doit être lisible par l’UID 1000 ou son groupe 0 et protégée des autres utilisateurs. Le [secret Compose](https://docs.docker.com/compose/how-tos/use-secrets/) est monté dans `/run/secrets/canevif-oidc`. Depuis le dossier des deux fichiers Compose, lancer les commandes suivantes.

```bash
docker compose -f compose.yaml -f compose.oidc.yaml config --quiet
docker compose -f compose.yaml -f compose.oidc.yaml up -d --no-build --pull never
docker compose -f compose.yaml -f compose.oidc.yaml ps
curl --fail --silent --show-error "$MONAPP_PUBLIC_ORIGIN/api/health"
```

Le préchargement du volume peut créer un fichier de base vide sur un volume neuf. Le serveur refuse une configuration OIDC incomplète avant d’ouvrir SQLite. Au démarrage, une erreur sur le fichier invite à en vérifier le chemin, le montage, le format et les droits, sans afficher son contenu.

## 4. Vérifier la connexion et les droits

1. Sur l’origine HTTPS, ouvrir un compte Canevif de test existant et utiliser **Associer une identité d’organisation** depuis la bibliothèque. Confirmer le mot de passe Canevif, choisir **Associer mon identité** et terminer la réauthentification chez le fournisseur.
2. Fermer la session. Dans un autre profil de navigateur, choisir **Se connecter avec mon organisation**. Vérifier l’identité retrouvée et les tableaux autorisés. Avec une identité non associée, vérifier le refus de connexion. En cas d’échec, vérifier l’émetteur exact, le retour déclaré, la stabilité du sujet et les paramètres de réauthentification.
3. Vérifier qu’un lecteur reste lecteur, qu’un membre non invité ne voit pas un tableau privé, que les mises à jour WSS arrivent en direct et qu’un lien visiteur respecte les droits du tableau. Les paramètres des liens sans compte restent distincts de ceux du SSO.
4. Si le fournisseur ou le secret est indisponible, la seule réponse de `/api/health` ne prouve pas une connexion réussie. Refaire le parcours utilisateur après chaque rotation. Recréer le conteneur Compose ou redémarrer le Deployment après le remplacement du secret. Conserver l’ancienne version dans le coffre jusqu’à la confirmation du nouveau parcours.

## 5. Rendre le SSO obligatoire pour une organisation

Ne pas activer ce mode sur une base neuve. Vérifier d’abord la liaison du propriétaire, la récupération d’une preuve récente et le [précontrôle de la politique](runbook.md#démarrage-avec-une-politique-sso-obligatoire-déjà-préparée). La préparation se fait hors ligne sur une copie indépendante, après arrêt des écrivains et sauvegarde vérifiée. Le script est livré dans l’image et dans les sources. [Préparer le registre](runbook.md#préparer-le-registre-sur-une-nouvelle-copie-hors-ligne)

```bash
node scripts/prepare-organization-sso.mjs --source "$SOURCE" --out "$CANDIDAT" \
  --organization "$ORGANIZATION_ID" --owner "$OWNER_ID" \
  --max-auth-age-seconds 300 --expected-version 0
```

Cet exemple part d’une politique absente et exige une preuve de moins de cinq minutes. Le processus de préparation doit recevoir la configuration serveur HTTPS et OIDC, notamment `MONAPP_SECURE_COOKIES=1` et `MONAPP_OIDC_CLIENT_SECRET_FILE` avec le chemin du fichier monté dans cet environnement. Vérifier la copie candidate isolément avant toute bascule. L’origine publique, l’émetteur et l’ID client doivent correspondre au profil enregistré. Sur OpenShift, ajouter `--require-organization-sso` à la commande de rendu OIDC. Sur Compose, définir `MONAPP_ORGANIZATION_SSO_RUNTIME=1`. Une connexion locale seule doit alors être refusée pour les ressources protégées de cette organisation. Tester le renouvellement et l’expiration de la preuve sur HTTP et WSS.

Pour revenir en arrière, arrêter les écritures et rétablir un paquet qualifié pour ce registre avec son profil OIDC. Une base à politique active refuse le démarrage si l’option est retirée. Ne jamais effacer les lignes du registre. Si une restauration de sauvegarde antérieure à la politique est nécessaire, l’exploitation doit d’abord traiter les écritures intervenues depuis la sauvegarde et approuver la reprise.

## Références

Le profil s’appuie sur [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html#AuthRequest), [la découverte du fournisseur](https://openid.net/specs/openid-connect-discovery-1_0.html#ProviderConfigurationValidation) et les [Secrets Kubernetes obligatoires](https://kubernetes.io/docs/concepts/configuration/secret/#optional-secrets). Les vérifications locales ne qualifient ni le fournisseur d’identité interne ni le cluster cible.
