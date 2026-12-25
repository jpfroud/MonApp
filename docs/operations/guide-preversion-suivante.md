# Essayer Canevif sur PostgreSQL

Préversion `recette-canevif-@COURT@`, commit `@COMMIT@`. Elle vient après [52b40a9](https://github.com/jpfroud/MonApp/releases/tag/recette-canevif-52b40a9).

**À lire avant d’installer : cette version part d’une base vide.**

- Elle range ses données dans PostgreSQL. Les comptes et les tableaux d’une version d’avant **n’y seront pas** : il faut recréer les comptes.
- Vos anciennes données restent entières, là où elles sont. L’ancienne version les rouvre à tout moment.
- Pour emporter un tableau, l’exporter depuis l’ancienne version avant d’installer, puis l’importer.

**Elle n’est pas prête pour la production.** L’essayer avec des données d’essai, dans Chrome, Edge ou Firefox.

- [Sur un PC Windows, avec Docker](#essayer-sur-un-pc-windows-avec-docker)
- [Sur un PC Windows, avec Kubernetes](#essayer-sur-un-pc-windows-avec-kubernetes)
- [Sur OpenShift](#installer-sur-openshift)
- [Revenir à la version d’avant](#revenir-à-la-version-davant)
- [Ce qui n’est pas encore là](#limites)

## Essayer sur un PC Windows, avec Docker

Il faut Docker Desktop à jour, démarré, avec les conteneurs Linux, et une fenêtre PowerShell. **Il faut Internet la première fois** : Docker télécharge PostgreSQL, environ 600 Mo. Prévoir 2 Go de mémoire libre. Canevif s’ouvre sur <https://localhost:8443>, depuis ce PC seulement.

**Installer ou mettre à jour : les mêmes lignes.** Se placer dans le dossier du ZIP téléchargé.

```powershell
Expand-Archive canevif-essai-@COURT@.zip -DestinationPath canevif-@COURT@
Set-Location canevif-@COURT@
powershell -ExecutionPolicy Bypass -File .\canevif.ps1
```

Si une ancienne version est installée, le script rappelle que la base part vide et attend que vous tapiez `OUI`. Toute autre réponse ne change rien. **Si une étape échoue, il remet l’installation d’avant.** Après une coupure du PC, relancer la même commande.

- **Le navigateur avertit que le certificat est inconnu** : il a été fabriqué sur ce PC. Choisir **Avancé**, puis continuer.
- **Qui administre ?** Le script le demande à la fin. Ouvrir Canevif, créer votre compte, puis taper son adresse. Cette personne voit le nom et l’adresse de tous les comptes, mais aucun tableau. Pour le faire plus tard : la même commande, suivie de `-Administrer`.
- **Vos réglages passent d’une version à l’autre** : adresse, ouverture au réseau, inscription, IA.
- **Au premier démarrage, Canevif ne s’ouvre que sur ce PC**, même si l’ancienne version était ouverte au réseau. Le script dit comment l’ouvrir, une fois la personne qui administre désignée.
- **Les mises à jour suivantes gardent vos données PostgreSQL.** Une copie sort chaque fois dans `%LOCALAPPDATA%\Canevif\copies` ; le script donne le chemin. Elle contient tout, comptes et clé des liens visiteurs compris : supprimer les copies anciennes.
- **Garder le dossier du ZIP** : il sert à changer un réglage, à refermer le réseau, à sauvegarder et à revenir.

**Ne jamais supprimer les volumes Docker** `canevif-donnees`, vos données d’avant, et `canevif-app_…`, celles d’aujourd’hui.

**Revenir à la version d’avant.** La même commande ramène ensuite à celle-ci. Lire d’abord [ce que le retour change](#revenir-à-la-version-davant).

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Retour
```

**Copier vos données sur ce PC**, sans arrêter Canevif :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Sauvegarder
```

### Inviter depuis un autre PC du même réseau

Par défaut, seul ce PC ouvre Canevif. Cette commande l’ouvre au réseau, sous le nom du PC :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Reseau $env:COMPUTERNAME
```

L’adresse devient `https://nom-du-pc:8443`, y compris sur ce PC ; les liens déjà donnés sont à renvoyer. Si Windows demande une autorisation pour Docker, n’accepter que les **réseaux privés**. Si l’autre PC ne trouve pas ce nom, relancer avec l’adresse du PC, par exemple `-Reseau 192.168.1.20` ; `ipconfig` la donne.

Désigner d’abord la personne qui administre : une fois Canevif ouvert, quelqu’un d’autre pourrait créer un compte à son adresse, que Canevif ne vérifie pas.

**Ce que cela expose :**

- **Tout le réseau atteint la page de connexion, et chacun peut y créer un compte.** Une fois les comptes utiles créés, fermer l’inscription avec la commande ci-dessous ; `-Inscription ouverte` la rouvre. Les visiteurs entrent toujours par leur lien.
- **Chaque personne verra l’avertissement du certificat.** Les échanges sont chiffrés, mais rien ne prouve à l’autre PC qu’il parle au bon. Ne pas le faire sur un réseau public.
- **Quelqu’un du réseau peut ralentir Canevif**, même sans compte. Refermer après l’atelier.
- **Canevif reste ouvert sur chaque réseau où ce PC se branche**, VPN compris, même après un redémarrage ou une mise à jour. Le refermer avant d’emporter un portable.
- N’ouvrir aucun port de la box ou du routeur vers ce PC : cette installation n’est pas faite pour Internet.

La base, elle, n’est jamais ouverte au réseau.

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Inscription fermee
```

Refermer Canevif aux autres PC :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Reseau localhost
```

### Avec une IA compatible OpenAI

Le modèle peut tourner sur ce PC, par exemple avec Ollama, ou ailleurs sur le réseau. Sa clé va dans un fichier, jamais dans la commande. Si votre serveur n’en demande pas, écrire un mot quelconque.

**1. Écrire la clé.** Elle s’affiche pendant la frappe.

```powershell
Read-Host 'Cle du serveur IA' | Set-Content -NoNewline -Encoding ascii cle-ia.txt
```

**2. Donner l’adresse et le modèle.** Remplacer `votre-modele` par le nom que le serveur connaît. Pour une IA **sur ce PC**, Docker l’appelle `host.docker.internal` ; 11434 est le port d’Ollama :

```powershell
$adresse = 'http://host.docker.internal:11434/v1'
$modele = 'votre-modele'
```

Pour une IA **ailleurs**, mettre son adresse, par exemple `https://llm.exemple.fr/v1`. Sans HTTPS, seule une adresse du réseau interne est acceptée. L’adresse finit presque toujours par `/v1`.

**3. Redémarrer Canevif avec l’IA.** Les données restent en place.

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -IaAdresse $adresse -IaModele $modele -IaCle cle-ia.txt
```

**4. Vérifier.** La réponse finit par « L’IA est prête. » ou dit ce qui manque. Aucun contenu de tableau n’est envoyé.

```powershell
docker exec canevif-app-monapp-1 node server/ai/check.mjs
```

Si la connexion est refusée alors que le modèle tourne sur ce PC, il n’écoute peut-être que lui-même : avec Ollama, régler la variable Windows `OLLAMA_HOST` à `0.0.0.0`, puis relancer Ollama. **Laisser `cle-ia.txt` à sa place** : Canevif le relit à chaque demande, et ne redémarre pas sans lui. Pour retirer l’IA, ajouter `-SansIa` à la commande d’installation. [Tous les réglages](ia-installation.md).

## Essayer sur un PC Windows, avec Kubernetes

Pour essayer l’installation Kubernetes sur ce PC. Pour essayer Canevif lui-même, la façon précédente est plus simple.

**Une autre base, vide elle aussi.** Rien de l’installation Docker n’est lu ni modifié ; aucun compte ni tableau ne passe de l’une à l’autre.

Dans Docker Desktop : **Settings**, **Kubernetes**, **Enable Kubernetes**, et au moins 4 Go de mémoire. Puis, depuis le dossier du ZIP ouvert plus haut :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1
```

Canevif s’ouvre sur <https://localhost:8443>. **Si ce port est déjà pris**, par l’autre installation par exemple, le script s’arrête sans rien changer : ajouter `-Port 8444`.

Créer votre compte, puis se confier l’administration générale :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Administrateur moi@exemple.fr
```

- `-Retour` ramène à la version précédente, avec les données d’aujourd’hui.
- `-Desinstaller` retire Canevif et garde ses données ; relancer sans option les reprend.
- **« Reset Kubernetes Cluster », dans Docker Desktop, peut effacer ces données.** Aucune commande du script ne le fait.
- Le script avertit si d’autres PC du réseau peuvent ouvrir Canevif. Dans ce cas, fermer le port dans le pare-feu de Windows.

**Voir Canevif continuer quand un pod tombe** : ajouter `-PlusieursPods`, puis `-PlusieursPods -Demonstration`. C’est une installation à part, vide, sur <https://localhost:8445>. [Pas à pas](../../kubernetes/README.md#plusieurs-pods-sur-docker-desktop).

[Le reste, et ce qui n’est pas prévu](../../kubernetes/README.md#docker-desktop-sous-windows).

## Installer sur OpenShift

**Prendre un projet OpenShift neuf et une autre adresse.** L’installation d’avant n’est alors pas touchée, et le retour consiste à la rouvrir.

Il faut un terminal Bash avec `sha256sum`, `unzip`, `jq`, `skopeo` et `oc`. Garder le même terminal du début à la fin, et copier les blocs un par un. **Passer au suivant seulement si la dernière ligne affiche `Vérifié`.**

### 1. Vérifier et envoyer l’image

Télécharger les quatre fichiers de la préversion dans un même dossier vide, puis s’y placer.

```bash
verifier() { if [ "$1" = "$2" ]; then echo 'Vérifié'; else echo "ARRÊTER : $3"; fi; }
oc whoami --show-server
verifier "$(oc project -q)" "${PROJET_ESSAI:?Nom du projet OpenShift neuf}" 'un autre projet est ouvert'
```

```bash
sha256sum --strict -c SHA256-TELECHARGEMENTS.txt && unzip -q canevif-essai-@COURT@.zip -d canevif-@COURT@ && cd canevif-@COURT@ \
  && sha256sum --strict --quiet -c SHA256SUMS && echo 'Vérifié' || echo 'ARRÊTER : un fichier manque ou a changé'
```

```bash
SOURCE="docker-archive:$PWD/canevif-linux-amd64.tar:canevif:recette-@COURT@"
CONFIG='@CONFIG@'
PLATEFORME=(--override-os linux --override-arch amd64)
verifier "$(skopeo "${PLATEFORME[@]}" inspect --raw "$SOURCE" | jq -er .config.digest)" "$CONFIG" 'l’image du paquet n’est pas celle attendue'
```

```bash
: "${IMAGE_REPOSITORY:?Chemin du dépôt tel que vu par les pods}"
DEST="docker://${REGISTRY_REPOSITORY:-$IMAGE_REPOSITORY}"
skopeo "${PLATEFORME[@]}" copy --digestfile digest-registre.txt "$SOURCE" "$DEST:recette-@COURT@"
DIGEST="$(cat digest-registre.txt)"
verifier "$(skopeo "${PLATEFORME[@]}" inspect --raw "$DEST@$DIGEST" | jq -er .config.digest)" "$CONFIG" 'l’image du registre n’est pas celle du paquet'
```

`REGISTRY_REPOSITORY` sert si votre poste atteint le registre par une autre adresse que les pods. Le cluster doit aussi pouvoir télécharger l’image de PostgreSQL, depuis `quay.io` ou une copie interne ; l’équipe des bases peut sinon [fournir la sienne](postgresql.md#openshift).

### 2. Remplir votre fichier

Copier l’exemple, puis y écrire l’image, l’adresse et le projet. Aucun secret n’y va.

```bash
cp -r kubernetes/exemple kubernetes/chez-nous
sed -i -e "s#registre.example.test/canevif/canevif#$IMAGE_REPOSITORY#" -e "s#sha256:0\{64\}#$DIGEST#" \
  -e "s#canevif.example.test#${ROUTE_HOST:?}#" -e "s#^namespace: canevif#namespace: $PROJET_ESSAI#" kubernetes/chez-nous/kustomization.yaml
verifier "$(oc kustomize kubernetes/chez-nous | grep -o -F -e "$IMAGE_REPOSITORY@$DIGEST" -e "host: $ROUTE_HOST" | sort -u | wc -l)" 2 'l’image ou l’adresse n’est pas dans le fichier'
```

Ouvrir ensuite le fichier pour choisir la classe de stockage, si celle du cluster ne convient pas, le SSO ([guide](sso-installation.md)) ou une IA ([guide](ia-installation.md)). Les liens visiteurs sont ouverts, en lecture et en modification ; mettre les deux réglages à `0` les refuse partout.

Les mots de passe de la base se tirent au sort dans le cluster, à la première installation. Personne ne les voit.

### 3. Installer

```bash
oc apply -k kubernetes/chez-nous --dry-run=server
oc apply -k kubernetes/chez-nous
oc -n "$PROJET_ESSAI" rollout status deployment/monapp --timeout=10m
curl --fail --silent --show-error "https://$ROUTE_HOST/api/ready"
```

Une huitième préversion installée d’après son guide garde ses données dans SQLite : elles ne se reprennent pas. Si PostgreSQL y avait été ajouté, elle se met à jour sur place : [la marche à suivre](../../kubernetes/README.md#reprendre-une-installation-faite-avec-les-anciens-rendus).

**Un seul Canevif sert la base.** Une mise à jour de Canevif ou de PostgreSQL coupe donc le service quelques instants : il répond « 503 », puis reprend seul.

Sauvegarder, restaurer, changer un mot de passe, installer l’administration générale : [Canevif sur PostgreSQL](postgresql.md). Une archive se fait chaque nuit **dans le cluster** ; la copier ailleurs est à votre charge.

## Revenir à la version d’avant

**Aucune donnée ne passe d’une base à l’autre, dans aucun sens.** L’ancienne version rouvre vos données telles que vous les aviez quittées. Ce que vous avez fait ici reste dans PostgreSQL et attend votre retour.

- **Sous Windows** : `canevif.ps1 -Retour`, depuis ce dossier. Après une autre mise à jour, `-Retour` ramène à la version précédente ; ajouter `-AvantPostgreSQL` pour rouvrir l’ancienne installation. Le script demande de taper `OUI`. Si l’ancienne version était plus ouverte au réseau, il s’arrête et demande d’ajouter `-Rouvrir`.
- **Sur OpenShift** : rouvrir l’ancienne adresse. L’ancien projet n’a pas été touché.

Un lien visiteur ou une invitation ne marche que dans la version où il a été créé. Dire à chacun laquelle utiliser.

Entre deux versions sur PostgreSQL, `-Retour` garde au contraire vos données d’aujourd’hui. Si la version récente a changé la forme de la base au point que l’ancienne ne sait plus la lire, le script le dit et laisse la version récente en service.

## Limites

- **La reprise des anciens tableaux n’existe pas**, sauf en les exportant puis en les important un par un.
- **Un seul pod Canevif, sauf si vous en choisissez plusieurs** : [quand et comment](plusieurs-pods.md). Éprouvé sur un Kubernetes jetable, jamais sur OpenShift ; les appels de groupe demandent un seul pod. PostgreSQL reste seul, sans secours automatique.
- **Restent désactivés jusqu’à votre décision** : l’entrée d’une personne extérieure à l’espace par l’accès général, l’historique visiteur V13, le verrou d’animation V3, le nouveau compteur des réactions et le style des liaisons de carte mentale.
- **Pas essayé** : Windows, Docker Desktop et son pare-feu, le Kubernetes de Docker Desktop, un vrai cluster OpenShift, un vrai Safari.

@CONTROLES@
