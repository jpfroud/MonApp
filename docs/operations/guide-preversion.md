# Essayer Canevif sur PostgreSQL

Onzième préversion, `recette-canevif-@COURT@`, commit `@COMMIT@`. Elle vient après `4b48470`, la dixième.

**Vos données suivent-elles ?**

| Vous avez | Ce qui se passe |
|---|---|
| **`4b48470`, la dixième, ou `aa058e7`, la neuvième** | **Tout est gardé** |
| `52b40a9` ou une version plus ancienne | Celle-ci **part d’une base vide**. Vos anciennes données restent entières dans l’ancienne installation, que l’on rouvre à tout moment. Pour emporter un tableau : l’exporter avant, l’importer ensuite |
| Rien | Une installation neuve, avec [Docker](#essayer-sur-un-pc-windows-avec-docker) ou [Kubernetes](#essayer-sur-un-pc-windows-avec-kubernetes) |

## Mettre à jour en une commande

**Sous Windows : une seule commande.** Ouvrir PowerShell, coller cette ligne, puis Entrée. Rien à télécharger à la main :

```text
& { $ErrorActionPreference = 'Stop'; $v = '@COURT@'; $n = "canevif-essai-$v.zip"; $u = "https://github.com/jpfroud/MonApp/releases/download/recette-canevif-$v"; $c = Join-Path $HOME "Canevif/canevif-$v"; if (Test-Path $c) { $c += Get-Date -Format '-yyyyMMdd-HHmmss' }; $z = [IO.Path]::GetTempFileName(); try { $s = curl.exe -fsSL --proto '=https' "$u/SHA256-TELECHARGEMENTS.txt"; curl.exe -fL --proto '=https' -o $z "$u/$n"; if ($LASTEXITCODE) { throw 'Telechargement rate : rien n a ete lance.' }; $h = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($z))) -replace '-'; if (@($s) -notcontains "$h  $n") { throw 'Somme absente ou fausse : rien n a ete lance.' }; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($z, $c) } finally { Remove-Item $z }; powershell -ExecutionPolicy Bypass -File (Join-Path $c 'mise-a-jour.ps1') }
```

Elle télécharge cette version dans le dossier `Canevif` de votre compte Windows, compare sa somme à celle qui est publiée, et s’arrête si elle diffère. Elle reconnaît ensuite votre installation et la met à jour avec la même option qu’à l’origine. Si ce PC en a plusieurs, elle demande laquelle.

**Les fois suivantes, encore plus court**, depuis le dossier de cette version, `Canevif\canevif-@COURT@`, ou de toute version suivante :

| Installé avec | Télécharger la dernière préversion et l’installer |
|---|---|
| Kubernetes, à un ou plusieurs pods | `powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -MettreAJour` |
| Docker | `powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -MettreAJour` |

Déjà à jour, le script le dit et ne change rien. Une version publiée « non contrôlée » n’est jamais prise ainsi.

**Avec le ZIP, à la main.** Utile si PowerShell n’atteint pas Internet : [Mettre à jour à la main](#mettre-à-jour-à-la-main). **Sur OpenShift** : [Passer aux nouveaux noms](passage-ancien-nom.md#kubernetes-et-openshift), dans le même projet et avec la même adresse.

**Ce qui se passe, cette fois seulement.** Les pods, volumes et services portaient encore l’ancien nom de l’application. Ils prennent le nom `canevif`.

- **Une coupure d’une à deux minutes**, davantage si votre base est grosse : elle est copiée, et la copie comparée. Prévenir les personnes connectées. Les mises à jour suivantes à plusieurs pods se font sans coupure.
- **Chacun se reconnecte une fois**, avec le même mot de passe.
- **Tout le reste est gardé** : comptes, tableaux, versions, liens visiteurs, jetons de connecteur, réglages. Les anciens volumes restent, intacts : ils servent à revenir.
- **C’est réussi** quand le script affiche « Canevif est prêt », suivi de l’adresse. Si une étape échoue, la version d’avant sert de nouveau, avec ce qui a été écrit entre-temps, et le script dit pourquoi. S’il ne peut pas tout ramener, il le dit et attend votre accord : [que répondre](#si-le-script-kubernetes-pose-une-question).
- **Revenir** : la commande de votre installation, suivie de `-Retour`, dans le dossier de cette version. Vos données d’aujourd’hui sont gardées ; chacun se reconnecte encore. [Laquelle ?](#mettre-à-jour-à-la-main)

**Elle n’est pas prête pour la production.** L’essayer avec des données d’essai, dans Chrome, Edge ou Firefox.

- [Ce qui est nouveau](#ce-qui-est-nouveau), et [ce que doit savoir la personne ou l’agent qui installe](#avant-dinstaller)
- [Mettre à jour à la main](#mettre-à-jour-à-la-main), avec le ZIP
- Installer : [Windows avec Docker](#essayer-sur-un-pc-windows-avec-docker), [Windows avec Kubernetes](#essayer-sur-un-pc-windows-avec-kubernetes), [OpenShift](#installer-sur-openshift)
- [Revenir à la version d’avant](#revenir-à-la-version-davant)
- [Quoi essayer, dans l’ordre](#quoi-essayer-dans-lordre), et les [défauts connus](#défauts-connus)
- [Ce qui n’est pas encore là, et ce qui n’a pas été essayé](#limites)

## Ce qui est nouveau

Depuis `4b48470`.

- **L’ancien nom a disparu.** Pods, volumes, services et réglages s’appellent `canevif` partout. C’était votre retour.
- **Voir la mise en forme pendant que l’autre écrit** : son gras, ses couleurs et ses listes paraissent avant qu’il ait fini.
- **`Ctrl+D` plusieurs fois sur le même objet** : chaque copie se pose un pas plus loin, aucune n’en cache une autre.
- **PDF exporté** : son texte se cherche et se copie. Ce qui est caché derrière un autre objet n’y est pas écrit.
- **Visiteur qui peut modifier** : il étire plusieurs objets ensemble, en tirant un coin.
- **Visiteur** : `Ctrl+F` cherche dans ce qu’il voit du tableau.
- **Notifications** : un groupe « 30 derniers jours ».
- **Téléphone** : des boutons plus hauts, plus faciles à toucher.

**Vous venez de `aa058e7` ?** S’y ajoute ce qu’apportait la dixième : le vote refait, le texte d’un post-it qui suit sa taille, l’étirement de plusieurs formes, `Ctrl+V` sous la souris, une seule barre de défilement par fenêtre. [Sa page](https://github.com/jpfroud/MonApp/releases/tag/recette-canevif-4b48470) les décrit.

**Pour l’exploitation** : la base ne change pas de forme. Un réglage resté à l’ancien nom empêche le démarrage, et le message donne son nouveau nom.

## Mettre à jour à la main

Télécharger le ZIP, ouvrir PowerShell dans son dossier, puis :

```text
Expand-Archive canevif-essai-@COURT@.zip -DestinationPath canevif-@COURT@
Set-Location canevif-@COURT@
```

Lancer ensuite **la même option qu’à l’installation**. Une autre option crée une installation de plus, vide, à côté de la vôtre.

| Votre adresse | Mettre à jour |
|---|---|
| Kubernetes à plusieurs pods, `https://localhost:8445` | `powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -PlusieursPods` |
| Kubernetes à un seul pod, souvent `https://localhost:8444` | `powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1` |
| Docker, `https://localhost:8443` | `powershell -ExecutionPolicy Bypass -File .\canevif.ps1` |

- **Ne pas redonner `-Port`** : le script reprend celui de votre installation.
- **Une page restée ouverte** demande de se recharger, puis de se reconnecter. Un membre retrouve le texte qu’il n’avait pas envoyé.
- **Revenir** : la même commande avec `-Retour`, **depuis ce dossier-ci**. L’ancien script ne connaît pas les nouveaux noms.
- **Garder ce dossier.** Celui de la version d’avant peut partir une fois la mise à jour réussie, **sauf s’il contient `cle-ia.txt`** : Canevif lit toujours la clé de l’IA à cet endroit, et ne redémarre pas sans elle.
- **Place** : les anciens volumes restent à côté des nouveaux. Ne rien effacer tant qu’un retour est envisagé. [Les effacer plus tard](passage-ancien-nom.md#effacer-ce-qui-reste-de-lancien-nom), par une commande faite pour cela.

## Avant d’installer

| | Docker sur un PC | Kubernetes sur un PC | OpenShift |
|---|---|---|---|
| Pour | Essayer Canevif. **Commencer par là** | Essayer l’installation Kubernetes | Une recette à plusieurs |
| Commande | `canevif.ps1` | `canevif-kubernetes.ps1` | `oc apply -k` |
| Adresse | `https://localhost:8443` | `https://localhost:8444` conseillé ; `8445` avec `-PlusieursPods` | La vôtre |
| Données | Volumes `canevif-app_…` | Espace `canevif` du cluster, ou `canevif-pods` avec `-PlusieursPods` | Volumes du projet |
| Retour à la version d’avant | `canevif.ps1 -Retour` | `canevif-kubernetes.ps1 -Retour`, avec `-PlusieursPods` si vous l’aviez mis | [Remettre l’image d’avant](#revenir-à-la-version-davant) |

**Règles pour l’agent qui installe :**

1. Ne supprimer aucun volume, espace ni projet, même s’il paraît vide ou ancien. Ne pas lancer `-EffacerAncienNom` sans l’accord de la personne : c’est à elle de taper le mot demandé.
2. **Demander d’abord comment la version en place a été installée**, et reprendre la même commande avec les mêmes options. `kubectl get namespaces` montre `canevif` ou `canevif-pods` ; `docker volume ls`, les volumes `canevif-app_…`.
3. Si le script demande de taper `OUI`, il part d’une base vide. Avant de le taper, dire à la personne que les comptes et les tableaux d’avant ne seront pas dans la nouvelle version, et attendre son accord.
4. Ne mettre ni mot de passe ni clé dans une commande, un message ou un fichier du projet. Les scripts tirent les leurs au sort.
5. Si une commande échoue, lire son message et s’arrêter. Le script a déjà remis l’installation d’avant, ou dit comment la reprendre.
6. L’installation est réussie quand le script affiche « est prêt », suivi de l’adresse, ou quand `/api/ready` répond sur OpenShift.

## Essayer sur un PC Windows, avec Docker

Il faut Docker Desktop à jour, démarré, avec les conteneurs Linux, et une fenêtre PowerShell. **Il faut Internet la première fois** : Docker télécharge PostgreSQL, environ 600 Mo. Prévoir 2 Go de mémoire libre. Canevif s’ouvre sur <https://localhost:8443>, depuis ce PC seulement.

**Installer ou mettre à jour : les mêmes lignes.** Se placer dans le dossier du ZIP téléchargé.

```powershell
Expand-Archive canevif-essai-@COURT@.zip -DestinationPath canevif-@COURT@
Set-Location canevif-@COURT@
powershell -ExecutionPolicy Bypass -File .\canevif.ps1
```

**Depuis `4b48470` ou `aa058e7`, vos données sont gardées** et aucun `OUI` n’est attendu ; si personne n’administre encore Canevif, le script peut demander qui le fera. Depuis `52b40a9` ou une version plus ancienne, le script rappelle que la base part vide et attend que vous tapiez `OUI` ; toute autre réponse ne change rien. **Si une étape échoue, il remet l’installation d’avant.** Après une coupure du PC, relancer la même commande.

- **Le navigateur avertit que le certificat est inconnu** : il a été fabriqué sur ce PC. Choisir **Avancé**, puis continuer.
- **Qui administre ?** Le script le demande à la fin. Ouvrir Canevif, créer votre compte, puis taper son adresse. Cette personne voit le nom et l’adresse de tous les comptes, mais aucun tableau. Pour le faire plus tard : la même commande, suivie de `-Administrer`.
- **Vos réglages passent d’une version à l’autre** : adresse, ouverture au réseau, inscription, IA.
- **Au premier démarrage, Canevif ne s’ouvre que sur ce PC**, même si l’ancienne version était ouverte au réseau. Le script dit comment l’ouvrir, une fois la personne qui administre désignée.
- **Chaque mise à jour garde vos données PostgreSQL.** Une copie sort chaque fois dans `%LOCALAPPDATA%\Canevif\copies` ; le script donne le chemin. Elle contient tout, comptes et clé des liens visiteurs compris : supprimer les copies anciennes.
- **Garder le dossier du ZIP** : il sert à changer un réglage, à refermer le réseau, à sauvegarder et à revenir.

**Ne jamais supprimer les volumes Docker** `canevif-donnees`, vos données d’avant, et `canevif-app_…`, celles d’aujourd’hui. Pour ceux de l’ancien nom, [la commande prévue](passage-ancien-nom.md#effacer-ce-qui-reste-de-lancien-nom) vérifie avant d’effacer.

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
docker exec canevif-app-canevif-1 node server/ai/check.mjs
```

Si la connexion est refusée alors que le modèle tourne sur ce PC, il n’écoute peut-être que lui-même : avec Ollama, régler la variable Windows `OLLAMA_HOST` à `0.0.0.0`, puis relancer Ollama. **Laisser `cle-ia.txt` à sa place** : Canevif le relit à chaque demande, et ne redémarre pas sans lui. Pour retirer l’IA, ajouter `-SansIa` à la commande d’installation. [Tous les réglages](ia-installation.md).

## Essayer sur un PC Windows, avec Kubernetes

Pour essayer l’installation Kubernetes sur ce PC. Pour essayer Canevif lui-même, la façon précédente est plus simple.

**Une autre base, vide à la première installation.** Déjà installé avec `4b48470` ou `aa058e7` ? [Mettre à jour](#mettre-à-jour-en-une-commande) garde tout. Rien de l’installation Docker n’est lu ni modifié ; aucun compte ni tableau ne passe de l’une à l’autre.

Dans Docker Desktop : **Settings**, **Kubernetes**, **Enable Kubernetes**, et au moins 4 Go de mémoire. Puis, depuis le dossier du ZIP ouvert plus haut :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1
```

Canevif s’ouvre sur <https://localhost:8443>. **Si l’installation Docker tourne déjà, ce port est pris** : le script s’arrête sans rien changer. Ajouter alors `-Port 8444` à cette seule commande ; le script s’en souvient ensuite :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Port 8444
```

Créer votre compte, puis se confier l’administration générale :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Administrateur moi@exemple.fr
```

- `-Retour` ramène à la version précédente, avec les données d’aujourd’hui.
- `-Desinstaller` retire Canevif et garde ses données ; relancer sans option les reprend.
- **« Reset Kubernetes Cluster », dans Docker Desktop, peut effacer ces données.** Aucune commande du script ne le fait.
- Le script avertit si d’autres PC du réseau peuvent ouvrir Canevif. Dans ce cas, fermer le port dans le pare-feu de Windows.

### Voir Canevif continuer quand un pod tombe

C’est une troisième installation, à part des deux autres, vide la première fois. Installée avec `4b48470` ou `aa058e7`, elle se met à jour par la même commande, avec ses données ; une coupure cette fois, aucune aux suivantes. Prévoir 6 Go de mémoire pour Docker Desktop.

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -PlusieursPods
```

Canevif s’ouvre sur <https://localhost:8445>. Créer un compte et un tableau, l’ouvrir dans deux fenêtres, puis :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -PlusieursPods -Demonstration
```

La démonstration arrête net le pod qui tient votre tableau, puis remplace tous les pods, comme une mise à jour. Continuer d’écrire pendant ce temps : la page se reconnecte seule, le plus souvent en moins de dix secondes. À la fin, tout ce qui a été écrit est là, une seule fois. [Pas à pas](../../kubernetes/README.md#plusieurs-pods-sur-docker-desktop).

[Le reste, et ce qui n’est pas prévu](../../kubernetes/README.md#docker-desktop-sous-windows).

## Installer sur OpenShift

- **Depuis `4b48470` ou `aa058e7`** : garder le même projet et la même adresse. Ne pas lancer l’étape 3 : [le script de passage](passage-ancien-nom.md#kubernetes-et-openshift) reprend les données et installe cette version.
- **Première installation, ou depuis `52b40a9`** : prendre un projet neuf et une autre adresse. L’installation d’avant n’est alors pas touchée, et le retour consiste à la rouvrir.

Il faut un terminal Bash avec `sha256sum`, `unzip`, `jq`, `skopeo` et `oc`. Garder le même terminal du début à la fin, et copier les blocs un par un. **Passer au suivant seulement si la dernière ligne affiche `Vérifié`.**

### 1. Vérifier et envoyer l’image

Télécharger les quatre fichiers de la préversion dans un même dossier vide, puis s’y placer.

```bash
verifier() { if [ "$1" = "$2" ]; then echo 'Vérifié'; else echo "ARRÊTER : $3"; fi; }
oc whoami --show-server
verifier "$(oc project -q)" "${PROJET_ESSAI:?Nom du projet OpenShift}" 'un autre projet est ouvert'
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

Copier l’exemple, puis y écrire l’image, l’adresse et le projet. Aucun secret n’y va. **Depuis `4b48470` ou `aa058e7`**, reporter aussi vos autres choix du fichier d’alors : stockage, connexion d’entreprise, IA, plusieurs pods.

```bash
cp -r kubernetes/exemple kubernetes/chez-nous
sed -i -e "s#registre.example.test/canevif/canevif#$IMAGE_REPOSITORY#" -e "s#sha256:0\{64\}#$DIGEST#" \
  -e "s#canevif.example.test#${ROUTE_HOST:?}#" -e "s#^namespace: canevif#namespace: $PROJET_ESSAI#" kubernetes/chez-nous/kustomization.yaml
verifier "$(oc kustomize kubernetes/chez-nous | grep -o -F -e "$IMAGE_REPOSITORY@$DIGEST" -e "host: $ROUTE_HOST" | sort -u | wc -l)" 2 'l’image ou l’adresse n’est pas dans le fichier'
```

Ouvrir ensuite le fichier pour choisir la classe de stockage, si celle du cluster ne convient pas, le SSO ([guide](sso-installation.md)) ou une IA ([guide](ia-installation.md)). Les liens visiteurs sont ouverts, en lecture et en modification ; mettre les deux réglages à `0` les refuse partout.

Les mots de passe de la base se tirent au sort dans le cluster, à la première installation. Personne ne les voit.

### 3. Installer

**À plusieurs pods, une mise à jour ne suit pas ce bloc** : le schéma passe avant les pods. Suivre [Mettre à jour à plusieurs pods](plusieurs-pods.md#mettre-à-jour).

```bash
oc apply -k kubernetes/chez-nous --dry-run=server
oc apply -k kubernetes/chez-nous
oc -n "$PROJET_ESSAI" rollout status deployment/canevif --timeout=10m
curl --fail --silent --show-error "https://$ROUTE_HOST/api/ready"
```

Une huitième préversion installée d’après son guide garde ses données dans SQLite : elles ne se reprennent pas. Si PostgreSQL y avait été ajouté, elle se met à jour sur place : [la marche à suivre](../../kubernetes/README.md#reprendre-une-installation-faite-avec-les-anciens-rendus).

**Un seul Canevif sert la base**, sauf si vous choisissez [plusieurs pods](plusieurs-pods.md). Une mise à jour de Canevif ou de PostgreSQL coupe donc le service, jusqu’à une demi-minute : il répond « 503 », puis reprend seul.

Sauvegarder, restaurer, changer un mot de passe, installer l’administration générale : [Canevif sur PostgreSQL](postgresql.md). Une archive se fait chaque nuit **dans le cluster** ; la copier ailleurs est à votre charge.

## Revenir à la version d’avant

**Vers `4b48470` ou `aa058e7`, vos données d’aujourd’hui sont gardées**, après la même coupure qu’à l’aller, et chacun se reconnecte. Préférer `4b48470` : `aa058e7` affiche en texte brut les tableaux de cellules, graphiques et documents modifiés depuis.

- **Sous Windows** : la commande de votre installation, suivie de `-Retour`, **depuis ce dossier** : le script de l’ancienne version ne connaît pas les nouveaux noms. Le script copie d’abord la base. La relancer ramène à cette version.
- **Sous Windows avec Docker**, si un réglage a changé depuis la mise à jour, le script s’arrête, le nomme et demande d’ajouter `-Rouvrir`.
- **Sur OpenShift** : [revenir par le script de passage](passage-ancien-nom.md#revenir).

**Vers `52b40a9` ou une version plus ancienne, aucune donnée ne passe**, dans aucun sens. L’ancienne version rouvre vos données telles que vous les aviez quittées ; ce que vous avez fait ici reste dans PostgreSQL et attend votre retour.

- **Sous Windows avec Docker** : `canevif.ps1 -Retour` si vous venez directement de cette version ; sinon, ajouter `-AvantPostgreSQL`. Le script demande de taper `OUI`. `-Rouvrir` vaut ici aussi.
- **Sur OpenShift** : rouvrir l’ancienne adresse. L’ancien projet n’a pas été touché.
- Un lien visiteur ou une invitation ne marche alors que dans la version où il a été créé. Dire à chacun laquelle utiliser.

### Si le script Kubernetes pose une question

Rare : il faut que la base elle-même soit tombée, ou que PowerShell ait été fermé au mauvais moment. **Rien n’est jamais effacé, et ne rien répondre ne perd rien.**

- **« Taper OUI pour revenir ainsi »** : la base de la nouvelle version ne répond plus. Avec `OUI`, l’ancienne version rouvre les données d’avant la mise à jour : ce qui a été écrit depuis y manque, et un accès retiré depuis (membre, lien, jeton, mot de passe) y marche de nouveau. Sans `OUI`, Canevif reste arrêté. Relancer avec `-Retour` repose la question, ou reprend tout si la base répond de nouveau.
- **« Taper ANCIENNE ou NOUVELLE »** : un tel retour a été coupé pendant que l’ancienne version démarrait. Deux jeux de données existent, et le script dit ce que contient chacun. Dans le doute, ne pas répondre et ouvrir Canevif pour regarder.

## Quoi essayer, dans l’ordre

Prévoir deux personnes, ou deux navigateurs avec deux comptes, et une fenêtre privée pour le visiteur. Les premières étapes servent aux suivantes. **Vous avez déjà essayé `4b48470` ?** Aller droit aux étapes 55 à 62, ce qui est nouveau. Depuis `aa058e7`, commencer à l’étape 46.

1. **Accueil et salons.** Créer un tableau sans lui donner de nom, puis le renommer. Créer un salon, y déplacer le tableau, le dupliquer : la copie reste dans le salon. Chercher un tableau par un mot de son nom.
2. **Déplacer et lire de loin.** Sans rien de choisi, poser trois post-it (`N`) et en glisser un près des autres : des repères paraissent. Glisser avec `Alt` pour en faire une copie. Aller jusqu’au bord de l’écran : la vue suit. Dézoomer jusqu’au bout, 5 % : le texte reste écrit, puis chaque ligne devient un trait. Aucun post-it ne doit paraître vide. Donner à un post-it un papier bleu nuit : son texte passe en blanc.
3. **Coller et déposer.** Glisser plusieurs images ensemble, puis un PDF et un fichier Word, depuis votre ordinateur. Double-cliquer sur le PDF pour le lire, puis essayer **Extraire les pages** et `Ctrl+Z`. Copier une liste mise en forme depuis Word ou une page web, puis `Ctrl+V`.
4. **Lien en carte.** Coller une adresse web : elle devient une carte, avec un bouton **Ouvrir**.
5. **Tableaux de cellules.** En créer un, tirer une ligne pour changer une largeur, ajouter une colonne avec **+**, mettre une cellule en gras avec un fond, y coller une plage venue d’un tableur. Au clic droit dans une cellule, figer la première ligne, puis masquer une ligne et la rendre. Poser ensuite un **Tableau dynamique**, choisir **Suivre des tâches**, donner un état à deux lignes, ajouter la vue **Colonnes** et glisser une carte. Tirer une liaison d’un post-it vers une cellule.
6. **Zones et grilles.** Choisir des post-it, clic droit, **Ajouter à › Zone**. La passer en grille, y poser un texte, supprimer un post-it, annuler. Supprimer la zone : choisir de garder ou non son contenu. Dans **Tableaux et zones**, poser un **Planificateur** et glisser un post-it d’une colonne à l’autre : son étiquette suit.
7. **Visiteur.** Sur un tableau personnel, hors d’un salon, lancer un vote (**Animer › Vote**). Dans **Partager**, choisir **Peut modifier** pour **Toute autre personne avec le lien**. Ouvrir le lien dans la fenêtre privée, choisir un nom et un animal, écrire, voter, réagir avec le bouton du bas. Terminer le vote : les résultats s’ouvrent chez les deux. Sans fermer la fenêtre du visiteur, passer le lien à **Peut voir** : ses outils disparaissent, l’adresse reste la même.
8. **Partage.** La fenêtre **Partager** est plus courte : inviter, qui a accès, accès par le lien, **Copier le lien**. Inviter un collègue par son nom. Canevif n’envoie pas de courriel : il faut lui transmettre le lien. Sur le tableau du salon, essayer **Accès par le lien** : **Restreint**, puis **Membres de** votre espace de travail. Un lien pour visiteur y demande d’abord un réglage de l’administration de l’espace et la connexion d’entreprise.
9. **À deux.** Déplacer un post-it lentement : l’autre personne le voit avancer. Écrire chacun dans un post-it : le texte de l’autre paraît pendant qu’il tape. Écrire en même temps dans le même : les deux textes sont réunis, et un message le dit. Cliquer sur l’avatar de l’autre pour suivre sa vue.
10. **Commenter.** Sans rien de choisi, outil **Commentaire** (`C`) : en poser un sur un objet, un autre dans le vide, puis répondre.
11. **Plan et présentation.** Ouvrir le plan, choisir un objet, **Ajouter la sélection**, puis recommencer avec un autre objet. Masquer une étape, la révéler, puis **Présenter**. Appuyer sur **Faire suivre** : l’autre personne rejoint. Essayer **Passer la main**.
12. **Mode privé.** Le lancer pendant que l’autre personne écrit : la suite de son texte ne doit pas paraître chez vous. Poser un texte, une forme, une image et un tableau ; double-cliquer dans une case pour y écrire. Recharger la page : tout est encore là. L’autre personne ne voit que des contours. Révéler à la fin. Restent visibles de tous : étiquettes, commentaires, titre du tableau, consignes du plan et jalons.
13. **Vote.** **Animer › Vote › Lancer un vote**, essayer **Une partie du tableau**, voter, terminer, lire les résultats, fermer la page : les voix restent sur les objets. Avec un ou deux votants, le résultat peut révéler le choix de chacun ; un message le dit.
14. **Exporter et retrouver.** `Ctrl+E` ouvre toutes les formes d’export. Dans **Options du tableau › Historique des versions**, enregistrer une version, supprimer un objet, puis le récupérer depuis cette version.
15. **Dessiner et tourner.** Dessiner (`D`), effacer une partie d’un trait à la gomme, terminer. Tourner le croquis, puis une forme, en tirant juste à l’extérieur d’un coin.
16. **Carte mentale.** Écrire l’idée centrale, `Tab` pour une sous-idée, `Entrée` pour une idée voisine. Glisser une branche sur une autre idée. La supprimer, puis annuler.
17. **Actions, aide et clavier.** Ouvrir la fenêtre des actions (l’éclair, en haut à gauche) et écrire « ajouter 10 post-it ». Ouvrir l’aide, puis la liste des raccourcis. Parcourir les objets avec `Alt+→`.
18. **Téléphone.** Refaire les étapes 2, 7 et 13 sur un vrai téléphone : aucun n’a servi pendant nos essais. Laisser le doigt appuyé sur un objet, puis choisir **Choisir plusieurs**. Ajouter une photo.
19. **Relier en écrivant.** Écrire dans un post-it et, sans en sortir, tirer un des points qui l’entourent vers un autre objet. Le texte reste, la liaison se pose.
20. **Administration générale**, installée d’office sous Windows : [les étapes](#administration-générale).
21. **Verrou réservé aux animateurs.** Au clic droit sur une image, **Verrouiller › Seuls les animateurs peuvent déverrouiller**. L’autre personne ne peut plus la libérer. Chez vous, essayer **Déplacer sans déverrouiller**, puis **Supprimer malgré le verrou** et `Ctrl+Z` : elle revient verrouillée.
22. **Façonner un trait.** Relier deux formes par un trait coudé, le choisir et tirer un segment. **Tracé automatique** lui rend son premier dessin. Poser une forme sur le chemin d’un trait non façonné : il la contourne.
23. **Écrire vite.** Créer des post-it à la suite avec `Tab`, en écrivant sans attendre, accents compris : rien ne doit manquer.
24. **Invitation.** Ouvrir un lien d’invitation dans un navigateur sans session, se connecter : l’écran **Votre invitation** revient, et rien n’est accepté avant **Rejoindre**.
25. **Coupure.** Couper le réseau quelques secondes : la page le dit aussitôt, puis repart seule.
26. **Zone et carte mentale.** Dessiner une zone (`F`) autour de la carte de l’étape 16, puis déplacer la zone : la carte suit. Ajouter une idée avec `Tab` : elle suit aussi. Glisser ensuite la carte dans la grille de l’étape 6, puis déplacer la grille : tout suit.
27. **Dernier éditeur.** Choisir une forme, une carte et une image, puis **Afficher le dernier éditeur** dans la barre ou au clic droit. Les masquer de la même façon.
28. **IA, si elle est branchée.** Choisir cinq post-it, **IA › Regrouper par thème**, changer un titre, poser, puis `Ctrl+Z`. En haut de la barre de gauche, ouvrir **Assistant IA** : essayer **Idées en post-it**, **Compte rendu** et **Question**.
29. **À deux langues.** Vous en français, l’autre personne en anglais, sur le même tableau : écrire, voter, ouvrir les menus. Chacun lit Canevif dans sa langue, et les textes du tableau ne changent pas. Refaire l’étape 7 avec un visiteur en anglais.
30. **Reprendre où l’on était.** Zoomer dans un coin du tableau, revenir à l’accueil, rouvrir le tableau : même endroit, même zoom. Recharger la page : pareil. Avec l’autre compte, le tableau s’ouvre à sa propre place.
31. **Dupliquer.** Choisir un post-it, puis `Ctrl+D` trois fois : une rangée régulière, rien par-dessus. Recommencer avec plusieurs objets choisis, puis avec une zone et son contenu. `Ctrl+Z` retire une copie à la fois.
32. **Créer la suite.** Choisir un post-it et passer sur un de ses points : un aperçu pâle paraît. Cliquer : un post-it vide se pose à côté, relié, prêt à écrire. Tirer un point dans le vide : choisir **Même objet**, un autre post-it, une forme, ou **Garder libre**.
33. **Sans animer.** Après un vote terminé, cliquer **Masquer les votes** chez l’autre personne et chez un visiteur, puis ouvrir **Vote** : **Afficher les votes**, puis **Afficher la page de résultats**. Chez un visiteur qui peut modifier, **Présenter** : votre écran ne bouge pas. Avec `C`, il commente un post-it.
34. **Fluidité.** À deux, bouger la souris, déplacer un post-it, utiliser le pointeur laser, suivre la vue de l’autre : le mouvement est régulier.
35. **Modèles.** À l’accueil, ouvrir les **Modèles**. Choisir un but, puis une façon de travailler, chercher « rétro » ou « risques », créer un tableau et y modifier un texte.
36. **Recadrer une icône.** Poser une icône, la recadrer, zoomer à 400 % : elle reste nette. Changer sa couleur : le cadrage reste. La recadrer de nouveau, puis **Image entière** : elle revient complète.
37. **Réactions de loin.** Survoler un post-it, **Ajouter une réaction**, puis dézoomer : la pastille suit l’échelle et reste jusqu’à 30 %. La survoler donne les noms.
38. **Verrou discret.** Verrouiller deux objets : au repos, aucun cadenas. En choisir un : le cadenas paraît, et sa barre le déverrouille. Tracer un cadre autour des deux seuls : il les prend. Tracer un cadre qui touche aussi un objet libre : il laisse les verrouillés. Avec `Ctrl+Maj`, il prend tout.
39. **`Maj`+clic sur un tableau.** Choisir un post-it, puis `Maj`+clic sur le bord d’un tableau de cellules : les deux sont choisis. Recommencer : le tableau est retiré.
40. **Suite au clavier.** Choisir un post-it, puis `Alt`+`Maj`+`→` : un post-it vide paraît à droite, relié et choisi. Écrire, `Échap`, puis `Alt`+`Maj`+`↓`. `Ctrl+Z` retire la dernière suite. Recommencer chez un visiteur qui peut modifier.
41. **Écrire sans attendre.** Créer un tableau de cellules et y taper aussitôt, avec `Tab` entre les cases : chaque mot reste dans la sienne. Créer un post-it, `Ctrl+Z`, puis taper aussitôt : la frappe n’est pas perdue.
42. **Atelier coupé.** À deux PC, **Présenter**, puis **Faire suivre**. Couper le réseau de la personne qui présente pendant dix secondes : l’autre garde la présentation, et la première reprend la main à son retour.
43. **Identité renouvelée**, si la connexion d’entreprise est branchée. Pendant une présentation, prouver de nouveau son identité dans un autre onglet : la présentation continue.
44. **Un pod qui tombe**, avec Kubernetes : [la démonstration](#voir-canevif-continuer-quand-un-pod-tombe).
45. **Revenir, puis reprendre**, si vous venez de `4b48470` ou de `aa058e7`. Jouer `-Retour`, puis de nouveau `-Retour` : vos tableaux sont là chaque fois, y compris ceux écrits entre les deux.
46. **Un vote complet.** **Animer › Vote › Lancer un vote**, régler, **Lancer le vote**. L’invitation s’ouvre chez tous. Voter, **Terminer**, fermer la page des résultats : les voix restent. Recharger la page : elles sont encore là. Lancer un second vote, puis passer de l’un à l’autre dans la bande du haut.
47. **Voter pendant que l’autre écrit.** Terminer un vote pendant que l’autre personne tape : son texte continue, et **Voir les résultats** l’attend dans la bande.
48. **Coller sous la souris.** Copier trois post-it, placer la souris ailleurs, `Ctrl+V` : ils se posent là. Copier trois lignes d’un document : **Options de collage** propose d’abord des post-it.
49. **Mode privé au clavier.** Le lancer, écrire un post-it, `Tab`, écrire le suivant : rien ne se perd.
50. **Fenêtres.** Ouvrir **Modèles**, puis les réglages du tableau : une seule barre de défilement, titre et recherche toujours visibles.
51. **Groupes.** Démarrer des groupes : l’autre personne voit l’annonce et choisit le sien.
52. **Agrandir un post-it.** Écrire deux lignes, puis tirer un coin : la lettre grandit avec lui, les lignes ne bougent pas. Le rendre très petit, puis `Ctrl+Z`.
53. **Étirer un schéma.** Relier trois formes, les choisir ensemble et tirer le milieu d’un côté : les écarts suivent, les flèches restent attachées. Recommencer avec `Maj`, puis avec un post-it dans la sélection.
54. **Changer de format.** Choisir plusieurs post-it, **Changer de type**, puis rectangulaire et rond.
55. **Le nouveau nom.** Dans une fenêtre PowerShell, `kubectl get pods -n canevif-pods` (ou `-n canevif` à un seul pod) : tous les noms commencent par `canevif`. Vos tableaux, un ancien lien visiteur et votre mot de passe marchent comme avant.
56. **Écrire à deux, avec la forme.** L’un met un mot en gras et en couleur pendant qu’il écrit : l’autre le voit ainsi, sans attendre la fin.
57. **Dupliquer le même original.** Choisir un post-it, `Ctrl+D`, le choisir de nouveau, `Ctrl+D` : les deux copies se voient.
58. **PDF.** `Ctrl+E`, exporter en PDF, l’ouvrir et y chercher un mot du tableau avec `Ctrl+F`, puis le copier.
59. **Visiteur : étirer.** Avec un lien qui permet de modifier, choisir trois objets et tirer un coin de la sélection.
60. **Visiteur : chercher.** `Ctrl+F`, puis un mot du tableau. Un objet que l’animateur a masqué ne doit pas paraître.
61. **Notifications.** Ouvrir la cloche : les plus anciennes sont rangées par période.
62. **Téléphone.** Toucher les boutons des barres du haut et du bas : aucun appui à côté.

Pour chaque point qui ne va pas, noter l’étape, ce qui était attendu et ce qui s’est passé. Une capture suffit souvent.

## L’IA, si elle est branchée

Canevif parle à un serveur compatible OpenAI que vous choisissez. Sans réglage, l’interface n’en montre aucune trace. [La brancher](ia-installation.md), ou [sur un PC](#avec-une-ia-compatible-openai).

| Où | Quoi | Ce qui part |
|---|---|---|
| Objets choisis, bouton **IA** de leur barre | Résumer, regrouper par thème ou par ton, proposer un titre, corriger l’orthographe, réécrire, raccourcir, traduire | Le texte de ces objets |
| Un nœud de carte mentale choisi, **IA › Prolonger la branche** | Des sous-idées | Ce nœud, ceux qui mènent à lui et ses sous-nœuds |
| **Assistant IA**, en haut de la barre de gauche ; au téléphone, dans **Plus d’outils** | Post-it, carte mentale, schéma, organigramme ou tableau | Votre demande seule |
| **Assistant IA › Compte rendu** ou **Question** | Un compte rendu à relire, ou une réponse avec renvoi aux objets | Le texte de tout le tableau que vous voyez, et les totaux des trois derniers votes terminés |

- **Ne part jamais** : un contenu de mode privé, une étape qui vous est masquée, une carte liée venue d’un autre tableau, l’auteur d’un objet, un commentaire, une image. Un nom écrit dans un texte part avec lui.
- **L’IA se trompe parfois.** Relire avant de poser. Tout se retire avec `Ctrl+Z`.
- **Pendant un mode privé**, elle est refusée.
- **Dans un espace**, son propriétaire peut la couper, ou l’interdire pour certaines classifications, dans **Administration de l’espace › Données et classification**.
- **Hors d’un espace**, elle est permise dès qu’elle est branchée. Pour la refuser, l’exploitation règle `CANEVIF_AI_PERSONAL_BOARDS` à `0`.

## Ouvrir un lien visiteur quand la connexion est obligatoire

Un tableau personnel n’a besoin de rien de plus que **Partager**. Si un espace impose la connexion d’entreprise, l’exploitation, puis le propriétaire de l’espace, puis celui du tableau ont chacun un geste à faire, dans cet ordre : [les trois gestes](administration-avancee.md#ouvrir-les-visiteurs-sous-connexion-obligatoire). Qui tient le lien entre alors sans passer par la connexion d’entreprise, sur ce seul tableau.

## Administration générale

Il y a deux administrations :

- **celle d’un espace**, pour son propriétaire : ouvrir l’espace depuis l’accueil, puis **Administration de l’espace** ;
- **l’administration générale**, pour toute l’installation : espaces, comptes, règle des liens visiteurs, journal. Elle est en bas de la colonne de gauche de l’accueil, pour les personnes désignées seulement. **Elles voient le nom et l’adresse de tous les comptes**, mais aucun tableau.

Sous Windows, les deux scripts l’installent et demandent qui la tient. Sur OpenShift, elle est absente tant que l’exploitation ne l’a pas [installée](postgresql.md#installer-une-fonction-facultative), puis [confiée à quelqu’un](administration-generale.md#activer). Une fois installée, elle ne s’enlève pas.

Essayer : limiter les liens visiteurs à la lecture, suspendre un compte d’essai, le réactiver, lire le journal.

## Défauts connus

Il n’est pas utile de les signaler. Ceux qui portent *nouveau* viennent de cette version ; les autres étaient dans la dixième.

**Au changement de nom** *(nouveau)*

- **Coupure à plusieurs pods** : une à deux minutes, cette fois seulement.
- **Page restée ouverte** : elle demande de se recharger, puis de se reconnecter. Ne pas la fermer avant : le texte pas encore envoyé se retrouve après la reconnexion, dans le même navigateur.
- **Après un retour**, un texte pas encore envoyé n’est pas retrouvé par la version d’avant. L’envoyer avant de revenir.
- **Visiteur** : si une réponse lente le fait sortir, rouvrir son lien suffit.
- **Kubernetes, installation laissée arrêtée** : `-MettreAJour` répond que Canevif n’est pas installé. Relancer d’abord la commande avec `-Retour`, ou sans option. Ne pas installer une troisième version à ce moment : `-Retour` ne saurait plus revenir à la première.
- **PDF de toutes les zones** : il montre aussi, texte compris, une étape encore masquée aux autres. Seul qui peut déjà la lire peut l’exporter.

**Un contenu se perd**

- **Page rechargée pendant une saisie** : un membre retrouve son texte pendant deux heures, dans le même navigateur. Ce n’est pas le cas d’un visiteur, d’un tableau protégé par l’organisation, ni d’un commentaire pas encore envoyé. *En attendant* : cliquer à côté de l’objet avant de recharger.

- **Réseau très lent, tableau de cellules neuf** : si sa création met plus de huit secondes à arriver, la première case peut se rouvrir avec un message. Le texte est gardé.

**Une commande surprend**

- **Mise à jour à un seul pod** : Canevif répond « 503 » jusqu’à une demi-minute, puis les pages reprennent seules. À plusieurs pods, le service continue.
- **Animateur qui ne revient pas** : la présentation reste affichée, sans personne aux commandes, 30 secondes au plus. Pareil si on lui retire son droit pendant sa coupure.
- **Session fermée depuis un autre appareil** : le tableau reste affiché 7 à 10 secondes. Il ne reçoit plus rien et n’accepte plus d’écriture.
- **Réseau annoncé présent mais qui ne passe plus** : la page l’apprend 20 secondes après une modification sans réponse. Si vous n’écrivez rien, elle l’apprend plus tard.
- **Suite reliée au clavier, chez un visiteur** : un lecteur d’écran n’entend pas « Objet relié créé ».
- **Nombre de votants** : il se met à jour chez les autres en une à deux secondes. Le début et la fin du vote, eux, arrivent presque aussitôt.
- **Verrou des animateurs** : une grille verrouillée ne se supprime pas sans être déverrouillée ; un document ou un tableau au texte mis en forme non plus.
- **Même compte sur deux appareils, hors ligne** : si chacun écrit dans le même tableau privé, le dernier envoi l’emporte.
- **Images privées** : au-delà de 8 Mo par personne ou de 32 Mo pour toute la manche, elles sont refusées avec un message.
- **Révéler une manche pleine d’images** : elles arrivent en plusieurs fois, en quelques secondes. Si le serveur s’arrête au milieu, le reste demeure privé et la manche ouverte. *En attendant* : cliquer de nouveau **Tout révéler**, rien ne se perd ni ne se double.
- **Visiteur et tableau très lourd** : au-delà de 16 Mo de contenu, un tableau ne s’ouvre plus par lien visiteur. Une manche pleine d’images, une fois révélée, suffit à le dépasser.
- **Icône recadrée avec une version d’avant** : elle reste floue. *En attendant* : la recadrer de nouveau et valider sans rien changer. Une copie faite avec l’ancienne version reste une image.
- **Réactions sur une vue très large** : au-delà de 480 post-it à l’écran, les suivants n’ont pas de pastille. *En attendant* : zoomer.
- **Votes vus par un lien en lecture seule** : ils suivent avec 4 secondes de retard, et une page de résultats rouverte se referme quand un autre vote commence.
- **Fin d’un vote** : une personne qui entre dans le vote à la seconde où il se termine peut ne pas être comptée.
- **Voix et images exportées** : les voix ne figurent que dans l’export CSV, pas sur une image ni un PDF du tableau. L’aide de Mural ne dit pas s’il les y montre.
- **Outil Commentaire pendant les groupes** : il reste grisé.
- **Post-it déjà étirés en bande** : ils gardent leur forme, et leur texte paraît plus grand qu’avant. Dans un grand post-it, un long texte peut paraître environ 5 % plus petit. Rien n’est modifié dans vos données.
- **Post-it et formes choisis ensemble** : la sélection garde ses proportions. C’est notre supposition ; l’aide de Mural n’en dit rien.
- **Texte à la taille du post-it sous Windows et sur Mac** : essayé avec les polices de Linux seulement. Signaler tout mot coupé.
- **Grand SVG recadré** : au-delà de 1 400 points, élargir de nouveau le cadre plus tard n’est pas possible. `Ctrl+Z` juste après rend l’image entière.
- **Frappe très rapide** : ce qui est tapé pendant un enregistrement ne s’affiche qu’une fois la réponse arrivée. S’il ne peut aller nulle part, il revient dans **Texte non ajouté**.
- **Planificateur en PowerPoint modifiable** : le contour tireté ou pointillé d’une colonne devient plein. Une colonne retirée du plan part quand même avec son planificateur.
- **Consigne d’une étape** : pas de liste dans une liste. Une consigne déjà écrite dont les lignes commencent par « 1. » s’affiche en liste. Sous Firefox, un style coupé juste avant Entrée peut revenir à la ligne suivante.
- **Long texte d’un visiteur** : au-delà d’environ 1 000 caractères, moins avec beaucoup d’accents ou d’émojis, les autres ne le voient qu’une fois enregistré, pas pendant la frappe.
- **Couleur d’un visiteur** : celle de l’écran d’entrée peut différer de celle du tableau.
- **Molette sur un tableau de cellules** : elle ne fait rien quand le pointeur est juste sur la ligne qui sépare deux rangées. *En attendant* : déplacer un peu le pointeur.
- **Paragraphe neuf** : sur un poste sans la police Inter, il peut paraître aussi gras qu’un titre, et **Gras** n’y change alors rien de visible.
- **Tableau dynamique au téléphone** : avec deux vues, **Agrandir** et le menu du tableau peuvent sortir de l’écran. *En attendant* : zoomer ou déplacer la vue.
- **Mode privé lancé pendant qu’une personne écrit** : son texte passe dans un objet privé. Dans un mode privé sans auteurs, il est posé ailleurs, et la vue le suit : sa place aurait dit qui l’a écrit. C’est voulu. Raccourcir un texte commun ou trier un tableau de cellules est refusé jusqu’à la fin de la manche.
- **Tableau créé depuis une version enregistrée** : il naît hors du salon. Le déplacer ensuite.
- **Planificateur** : une note verrouillée empêche ses voisines de quitter leur colonne. Renommer une étiquette ne renomme pas la colonne.
- **Ligne figée** : quand on a fait défiler un tableau de cellules, les poignées du bord disparaissent jusqu’au retour en haut.
- **Mot de passe oublié** : personne ne peut revenir seul dans son compte. L’exploitation donne un mot de passe provisoire avec une [commande du serveur](https://github.com/jpfroud/MonApp/blob/@COMMIT@/docs/operations/sso-installation.md).
- **Objet créé ou feuille importée au-dessus d’un tableau** : il entre dans une cellule, et le tableau grandit autour de lui. C’est voulu, mais une feuille importée peut doubler la taille du tableau. *En attendant* : se placer sur un endroit vide avant d’importer, ou annuler.
- **Image de plus de 20 millions de pixels** : elle est refusée. Si le tableau en contenait déjà une, elle garde sa place mais ne s’affiche plus. *En attendant* : la réduire, puis la poser de nouveau.
- **Très grands tableaux** : avec 5 000 objets reliés entre eux, déplacer la vue est moins fluide qu’avant sous Chrome et Edge (29 millièmes de seconde par image, contre 17), et zoomer est plus lent dans Safari. C’est le prix du texte visible de loin.
- **Safari** : déplacer la vue y est peu fluide, d’après les essais avec son moteur.

- **Anglais, restes de français** : la petite image d’un tableau à l’accueil garde « Étape masquée ». Un tableau affiché dans un autre site suit la langue du navigateur, pas votre choix.
- **Visiteur et planificateur** : un visiteur ne déplace pas une zone qui entoure un planificateur.
- **Visiteur et carte rangée dans une grille** : il ne peut pas y ajouter d’idée.
- **IA et grand tableau** : tout n’est pas toujours lu. Le volet dit combien d’objets l’ont été.
- **IA au téléphone** : montrer un objet ferme le volet. **Plus d’outils › Assistant IA** rend la proposition. Une correction faite après cette réouverture se perd si l’on ferme par la croix.
- **IA et étape masquée** : une réponse déjà reçue reste lisible si l’animateur masque ensuite l’étape dont elle parle. Ce qu’elle cite ne s’ouvre plus.

## Pas encore comme Mural

Ces points sont prévus ou attendent une décision. Il n’est pas utile de les signaler. [Relevé complet](https://github.com/jpfroud/MonApp/blob/@COMMIT@/docs/project/ecarts-mural.md).

- **Visiteur** : pas d’import ni de lecture de fichier autre qu’une image, pas de réaction sur un post-it, pas de **Plus d’outils**, pas de modèles, pas de panneau qui réunit tous les commentaires.
- **SVG importé** : il devient une image, nette jusqu’à 400 % à sa taille de pose.
- **Liens en carte** : ni image ni titre lus sur le site, pas de vidéo jouée sur place.
- **Frappe dans une case de tableau** : le texte d’un collègue y paraît sans sa mise en forme ; elle arrive quand il a fini.
- **Mode privé** : dans un tableau privé, on écrit le texte des cases ; leurs couleurs et leurs liens se règlent après la révélation.
- **Documents** : pas d’aperçu pour Word, Excel et PowerPoint.
- **Invitations** : aucun courriel n’est envoyé.
- **Versions** : vingt au plus sous un nom. Canevif en garde aussi tout seul, 90 par tableau et 90 jours au plus : un contenu supprimé peut donc y rester.
- **PDF** : le texte se cherche et se copie, sauf celui qu’un autre objet recouvre ou qui dépasse de son cadre, et les alphabets autres que latin, grec et cyrillique : ceux-là restent dans l’image. **Un texte de la couleur du fond**, invisible sur le tableau, se copie quand même : le vérifier avant d’envoyer un PDF.

## Taille d’une installation

Sur PostgreSQL, un pod reste à l’aise jusqu’à 750 personnes connectées environ, et sature entre 1 000 et 1 500. À 120 personnes qui écrivent sur un même tableau, une modification est confirmée en 0,1 à 0,2 seconde, dix-neuf fois sur vingt. C’étaient des clients d’essai, sur une seule machine et sans réseau : commencer par un groupe pilote. [Détail des mesures](capacite.md).

Un espace de travail accepte 200 membres, 200 tableaux actifs et 20 salons ; l’annuaire, 2 000 groupes de 2 000 membres.

## Limites

- **La reprise des tableaux de `52b40a9` ou d’avant n’existe pas**, sauf en les exportant puis en les important un par un.
- **Un seul pod Canevif, sauf si vous en choisissez plusieurs** : [quand et comment](plusieurs-pods.md). Éprouvé sur un Kubernetes jetable, jamais sur OpenShift ; les appels de groupe demandent un seul pod. PostgreSQL reste seul, sans secours automatique.
- **Restent désactivés jusqu’à votre décision** : l’entrée d’une personne extérieure à l’espace par l’accès général, l’historique visiteur V13, le verrou d’animation V3, le nouveau compteur des réactions et le style des liaisons de carte mentale.
- **Appels de groupe** : ils demandent un relais à installer à part, et un seul pod.
- **Administration à plusieurs** (administrateurs, invités, membres désactivés) : installée avec l’administration générale sous Windows ; ailleurs, [sur décision](administration-avancee.md).
- **Relu par personne d’humain** : la sécurité de cette version a été relue par des agents, et l’anglais par personne dont c’est la langue.
- **Pas essayé** : un vrai Windows, Docker Desktop et son pare-feu, le Kubernetes de Docker Desktop, un vrai cluster OpenShift, un cluster à plusieurs nœuds, un vrai Safari, un vrai téléphone, un vrai fournisseur d’identité, un vrai modèle d’IA, un appel de groupe avec cette image. Les deux scripts Windows ont été joués pour de vrai dans PowerShell 7 sous Linux. Sur une machine Windows de GitHub, ils ne l’ont été qu’avec un `docker` et un `kubectl` imités.

@CONTROLES@
