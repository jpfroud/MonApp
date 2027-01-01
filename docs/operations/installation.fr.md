# Installer et mettre à jour Canevif

[English](installation.md)

Depuis la 1.0.12, les scripts écrivent en anglais. Leurs réponses et leurs options françaises d’avant (`OUI`, `-MettreAJour`, `-Retour`…) marchent toujours.

Version @NUMERO@, commit `@COMMIT@`.

- [En une commande, sous Windows](#en-une-commande-sous-windows) : installer, ou mettre à jour
- [Vos données suivent-elles ?](#vos-données-suivent-elles-)
- Pas à pas : [Linux avec Docker](#linux-avec-docker), [Windows avec Docker](#windows-avec-docker), [Windows avec Kubernetes](#windows-avec-kubernetes), [OpenShift](#openshift)
- [Revenir à la version d’avant](#revenir-à-la-version-davant)
- [Défauts connus](#défauts-connus) et [limites](#limites)

**Avant un usage réel**, une personne doit relire la sécurité et accepter les [risques qui restent](../../docs/security/threat-model.md) : ce n’est pas encore fait.

## En une commande, sous Windows

Il faut Docker Desktop, démarré. Ouvrir PowerShell, coller cette ligne, puis Entrée :

```text
irm https://github.com/jpfroud/canevif/releases/latest/download/installer.ps1 | iex
```

- **Canevif n’est pas sur ce PC** : elle demande comment l’installer, avec Docker ou avec Kubernetes, à un ou plusieurs pods.
- **Il y est déjà** : elle reconnaît l’installation et la met à jour, avec les mêmes réglages et les mêmes données. S’il y en a plusieurs, elle demande laquelle.

Elle télécharge la dernière version dans le dossier `Canevif` de votre compte Windows, compare la somme du ZIP à celle qui est publiée, et s’arrête si elle diffère. **C’est réussi** quand « is ready » (« est prêt ») s’affiche, suivi de l’adresse. Si une étape échoue, la version d’avant sert de nouveau, et le script dit pourquoi. S’il ne peut pas tout ramener, il le dit et attend votre accord : [que répondre](#si-le-script-kubernetes-pose-une-question).

**« Windows still refuses access to a file » (Windows refuse encore l’accès à un fichier)** : rien à faire. Un autre programme, le plus souvent l’antivirus, examine ce qui vient d’être écrit. Le script attend 20 secondes au plus ; pour les fichiers de la version, il finit ensuite autrement. S’il s’arrête quand même : attendre quelques minutes, puis relancer la même commande. Laisser l’antivirus en marche. **Si `-MettreAJour` s’arrête ainsi depuis la 1.0.9 ou avant** (« Access to the path… is denied », ou « L’accès au chemin… est refusé »), prendre la ligne à coller : elle porte la correction.

**Les fois suivantes**, la même ligne, ou, depuis le dossier `Canevif\canevif-@NUMERO@` :

| Installé avec | Télécharger la dernière version et l’installer |
|---|---|
| Docker | `powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Update` |
| Kubernetes, à un ou plusieurs pods | `powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Update` |

`-Update` ne prend que les versions numérotées, publiées et contrôlées, jamais une plus ancienne. Déjà à jour, il le dit et ne change rien. **Celui d’une version d’avant la 1.0.0 ne voit pas la 1.0.0** : prendre la ligne à coller. Elle télécharge toujours le paquet entier ; `-Update`, seulement s’il y a du nouveau.

**Le processeur** doit être récent : Intel Core depuis 2013, AMD depuis 2015 ([x86-64-v3](postgresql.md#required-processor)). Le script le vérifie avant d’arrêter la version en place.

## Vos données suivent-elles ?

| Vous avez | Ce qui se passe |
|---|---|
| De la 1.0.4 à la 1.0.11 | **Tout est gardé**, et PostgreSQL ne change pas. Personne ne se reconnecte. Mêmes arrêts que ci-dessous |
| La 1.0.0, la 1.0.1, la 1.0.2 ou la 1.0.3 | **Tout est gardé**, et PostgreSQL ne change pas. Court arrêt : 15 à 25 secondes avec Docker, 7 à 30 à un pod. À plusieurs pods, le service continue. **En HTTPS, chacun se reconnecte une fois**, deux au plus à plusieurs pods |
| `17b1daa`, du 26 décembre 2026 | **Tout est gardé.** Court arrêt, le temps de changer PostgreSQL : environ 15 secondes avec Docker, 25 à un pod, 7 à 8 à plusieurs pods |
| `4b48470` ou `aa058e7`, du 25 décembre 2026 | **Tout est gardé.** Les volumes changent aussi de nom : une à deux minutes d’arrêt, davantage si votre base est grosse, et chacun se reconnecte une fois. [Le détail](passage-ancien-nom.md) |
| `52b40a9` ou une version plus ancienne | Canevif **part d’une base vide**. Vos anciennes données restent entières dans l’ancienne installation, que l’on rouvre à tout moment. Pour emporter un tableau : l’exporter avant, l’importer ensuite |

## Mettre à jour à la main

Pour choisir soi-même l’installation à mettre à jour. La ligne à coller a déjà mis cette version sur ce PC : ouvrir PowerShell, puis s’y placer.

```text
Set-Location $HOME\Canevif\canevif-@NUMERO@
```

Lancer ensuite **la même option qu’à l’installation**. Une autre option crée une installation de plus, vide, à côté de la vôtre.

| Votre adresse | Mettre à jour |
|---|---|
| Kubernetes à plusieurs pods, `https://localhost:8445` | `powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -MultiplePods` |
| Kubernetes à un seul pod, souvent `https://localhost:8444` | `powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1` |
| Docker, `https://localhost:8443` | `powershell -ExecutionPolicy Bypass -File .\canevif.ps1` |

- **Ne pas redonner `-Port`** : le script reprend celui de votre installation.
- **Une page restée ouverte** demande de se recharger, puis de se reconnecter. Un membre retrouve le texte qu’il n’avait pas envoyé.
- **Revenir** : la même commande avec `-Rollback`, **depuis ce dossier-ci**. Le script d’une version plus ancienne ne connaît pas celle-ci.
- **Garder ce dossier.** Celui de la version d’avant peut partir une fois la mise à jour réussie, **sauf s’il contient `cle-ia.txt`** : Canevif lit toujours la clé de l’IA à cet endroit, et ne redémarre pas sans elle.
- **Place** : depuis `4b48470` ou `aa058e7`, les anciens volumes restent à côté des nouveaux. Ne rien effacer tant qu’un retour est envisagé. [Les effacer plus tard](passage-ancien-nom.md#erase-what-remains-of-the-old-name), par une commande faite pour cela.

## Avant d’installer

| | Docker sur un PC | Kubernetes sur un PC | OpenShift |
|---|---|---|---|
| Pour | Essayer Canevif. **Commencer par là** | Essayer l’installation Kubernetes | Un service partagé |
| Commande | `canevif.ps1` | `canevif-kubernetes.ps1` | `oc apply -k` |
| Adresse | `https://localhost:8443` | `https://localhost:8444` conseillé ; `8445` avec `-MultiplePods` | La vôtre |
| Données | Volumes `canevif-app_…` | Espace `canevif` du cluster, ou `canevif-pods` avec `-MultiplePods` | Volumes du projet |
| Retour à la version d’avant | `canevif.ps1 -Rollback` | `canevif-kubernetes.ps1 -Rollback`, avec `-MultiplePods` si vous l’aviez mis | [Remettre l’image d’avant](#revenir-à-la-version-davant) |

**Règles pour l’agent qui installe :**

1. Ne supprimer aucun volume, espace ni projet, même s’il paraît vide ou ancien. Ne pas lancer `-EraseOldName` sans l’accord de la personne : c’est à elle de taper le mot demandé.
2. **Demander d’abord comment la version en place a été installée**, et reprendre la même commande avec les mêmes options. `kubectl get namespaces` montre `canevif` ou `canevif-pods` ; `docker volume ls`, les volumes `canevif-app_…`.
3. Si le script demande de taper `YES`, il part d’une base vide. Avant de le taper, dire à la personne que les comptes et les tableaux d’avant ne seront pas dans la nouvelle version, et attendre son accord.
4. Ne mettre ni mot de passe ni clé dans une commande, un message ou un fichier du projet. Les scripts tirent les leurs au sort.
5. Si une commande échoue, lire son message et s’arrêter. Le script a déjà remis l’installation d’avant, ou dit comment la reprendre.
6. L’installation est réussie quand le script affiche « is ready » (« est prêt »), suivi de l’adresse, ou quand `/api/ready` répond sur OpenShift.

## Linux, avec Docker

Il faut Docker Compose 2.24.4 ou plus récent, sur x86-64. Canevif s’ouvre sur <http://127.0.0.1:4173>, depuis cette machine seulement.

| Pour | Commande |
|---|---|
| Installer | `git clone https://github.com/jpfroud/canevif.git canevif && cd canevif && docker compose up --build --detach` |
| Mettre à jour, dans ce dossier, Canevif en marche | `git fetch --tags origin && git checkout "$(git tag --sort=-version:refname \| grep -Em1 '^v[0-9.]+$')" && bash scripts/mettre-a-jour.sh` |
| Revenir, par exemple à la 1.0.11 | `bash scripts/mettre-a-jour.sh v1.0.11` |
| Arrêter, sans perdre les données | `docker compose stop`, puis `docker compose start` pour repartir ; **jamais `down -v`** |

**La mise à jour garde vos réglages** : connexion d’entreprise, HTTPS, IA, inscription fermée. Le script les lit sur le Canevif en marche, sauvegarde la base, construit la nouvelle version, puis remplace l’ancienne. S’il ne retrouve pas un réglage, il s’arrête sans rien changer. **Ne pas employer `docker compose up` seul** si Canevif a été démarré avec des `-f` ou des variables : il ne les reprendrait pas.

Depuis `4b48470` ou `aa058e7`, lancer d’abord [le script de passage](passage-ancien-nom.md#docker). Une sauvegarde reste chaque fois dans le volume `sauvegardes` : régler `CANEVIF_SAUVEGARDES_JOURS=30` efface celles de plus de trente jours, sauf les trois dernières.

**Ouvrir à d’autres postes** demande HTTPS. Canevif fabrique son certificat ; le navigateur avertit qu’il ne le connaît pas. Écrire le nom de la machine en minuscules, ou son adresse IP :

```bash
CANEVIF_HOTE=nom-du-pc CANEVIF_ECOUTE=0.0.0.0 docker compose -f compose.yaml -f compose.https.yaml up --build --detach --wait
```

`CANEVIF_PORT` change le port, 8443 sinon. Chacun peut alors créer un compte. Les autres réglages : [exploitation](runbook.md).

## Windows, avec Docker

Il faut Docker Desktop à jour, démarré, avec les conteneurs Linux, et une fenêtre PowerShell. **Il faut Internet la première fois** : Docker télécharge PostgreSQL, environ 600 Mo. Prévoir 2 Go de mémoire libre. Canevif s’ouvre sur <https://localhost:8443>, depuis ce PC seulement.

**Installer ou mettre à jour : la [ligne à coller](#en-une-commande-sous-windows) suffit.** Les commandes de cette page se lancent ensuite depuis le dossier où elle a mis Canevif :

```powershell
Set-Location $HOME\Canevif\canevif-@NUMERO@
powershell -ExecutionPolicy Bypass -File .\canevif.ps1
```

**Depuis `17b1daa`, `4b48470` ou `aa058e7`, vos données sont gardées** et aucun `YES` n’est attendu ; si personne n’administre encore Canevif, le script peut demander qui le fera. Depuis `52b40a9` ou une version plus ancienne, le script rappelle que la base part vide et attend que vous tapiez `YES` ; toute autre réponse ne change rien. **Si une étape échoue, il remet l’installation d’avant.** Après une coupure du PC, relancer la même commande.

- **Le navigateur avertit que le certificat est inconnu** : il a été fabriqué sur ce PC. Choisir **Avancé**, puis continuer.
- **Qui administre ?** Le script le demande à la fin. Ouvrir Canevif, créer votre compte, puis taper son adresse. Cette personne voit le nom et l’adresse de tous les comptes, mais aucun tableau. Pour le faire plus tard : la même commande, suivie de `-Admin`.
- **Vos réglages passent d’une version à l’autre** : adresse, ouverture au réseau, inscription, IA.
- **Au premier démarrage, Canevif ne s’ouvre que sur ce PC**, même si l’ancienne version était ouverte au réseau. Le script dit comment l’ouvrir, une fois la personne qui administre désignée.
- **Chaque mise à jour garde vos données PostgreSQL.** Une copie sort chaque fois dans `%LOCALAPPDATA%\Canevif\copies` ; le script donne le chemin. Elle contient tout, comptes et clé des liens visiteurs compris : supprimer les copies anciennes.
- **Après un retour**, un réglage changé depuis ce dossier remet aussi cette version : le script le dit et attend `YES`.
- **Garder ce dossier** : il sert à changer un réglage, à refermer le réseau, à sauvegarder et à revenir.

**Ne jamais supprimer les volumes Docker** `canevif-donnees`, vos données d’avant, et `canevif-app_…`, celles d’aujourd’hui. Pour ceux de l’ancien nom, [la commande prévue](passage-ancien-nom.md#erase-what-remains-of-the-old-name) vérifie avant d’effacer.

**Revenir à la version d’avant.** La même commande ramène ensuite à celle-ci. Lire d’abord [ce que le retour change](#revenir-à-la-version-davant).

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Rollback
```

**Copier vos données sur ce PC**, sans arrêter Canevif :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Backup
```

**Remettre une de ces copies.** Donner son dossier, que le script a affiché. Il montre ce qui va changer et attend `YES` ; la base d’aujourd’hui est copiée d’abord.

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Restore "$env:LOCALAPPDATA\Canevif\copies\canevif-sauvegarde-AAAAMMJJ-HHMMSS"
```

### Inviter depuis un autre PC du même réseau

Par défaut, seul ce PC ouvre Canevif. Cette commande l’ouvre au réseau, sous le nom du PC :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Network $env:COMPUTERNAME
```

Un nom avec « _ » ou un accent est refusé : donner l’adresse IPv4 du PC. L’adresse devient `https://nom-du-pc:8443`, y compris sur ce PC ; les liens déjà donnés sont à renvoyer. Si Windows demande une autorisation pour Docker, n’accepter que les **réseaux privés**. Si l’autre PC ne trouve pas ce nom, relancer avec l’adresse du PC, par exemple `-Network 192.168.1.20` ; `ipconfig` la donne.

Désigner d’abord la personne qui administre : une fois Canevif ouvert, quelqu’un d’autre pourrait créer un compte à son adresse, que Canevif ne vérifie pas.

**Ce que cela expose :**

- **Tout le réseau atteint la page de connexion, et chacun peut y créer un compte.** Une fois les comptes utiles créés, fermer l’inscription avec la commande ci-dessous ; `-Registration open` la rouvre. Les visiteurs entrent toujours par leur lien.
- **Chaque personne verra l’avertissement du certificat.** Les échanges sont chiffrés, mais rien ne prouve à l’autre PC qu’il parle au bon. Ne pas le faire sur un réseau public.
- **Quelqu’un du réseau peut ralentir Canevif**, même sans compte. Refermer après l’atelier.
- **Canevif reste ouvert sur chaque réseau où ce PC se branche**, VPN compris, même après un redémarrage ou une mise à jour. Le refermer avant d’emporter un portable.
- N’ouvrir aucun port de la box ou du routeur vers ce PC : cette installation n’est pas faite pour Internet.

La base, elle, n’est jamais ouverte au réseau.

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Registration closed
```

Refermer Canevif aux autres PC :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Network localhost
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
powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -AiAddress $adresse -AiModel $modele -AiKey cle-ia.txt
```

**4. Vérifier.** La réponse finit par « AI is ready. » (l’IA est prête) ou dit ce qui manque. Aucun contenu de tableau n’est envoyé.

```powershell
docker exec canevif-app-canevif-1 node server/ai/check.mjs
```

Si la connexion est refusée alors que le modèle tourne sur ce PC, il n’écoute peut-être que lui-même : avec Ollama, régler la variable Windows `OLLAMA_HOST` à `0.0.0.0`, puis relancer Ollama. **Laisser `cle-ia.txt` à sa place** : Canevif le relit à chaque demande, et ne redémarre pas sans lui. Pour retirer l’IA, ajouter `-NoAi` à la commande d’installation. [Tous les réglages](ia-installation.md).

## Windows, avec Kubernetes

Pour essayer l’installation Kubernetes sur ce PC. Pour essayer Canevif lui-même, la façon précédente est plus simple.

**Une autre base, vide à la première installation.** Déjà installé ? [Mettre à jour](#en-une-commande-sous-windows) garde tout. Rien de l’installation Docker n’est lu ni modifié ; aucun compte ni tableau ne passe de l’une à l’autre.

Dans Docker Desktop : **Settings**, **Kubernetes**, **Enable Kubernetes**, et au moins 4 Go de mémoire. Puis, depuis le dossier `Canevif\canevif-@NUMERO@` :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1
```

Canevif s’ouvre sur <https://localhost:8443>. **Si l’installation Docker tourne déjà, ce port est pris** : le script s’arrête sans rien changer. Ajouter alors `-Port 8444` à cette seule commande ; le script s’en souvient ensuite :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Port 8444
```

Créer votre compte, puis se confier l’administration générale :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Admin moi@exemple.fr
```

- `-Rollback` ramène à la version précédente, avec les données d’aujourd’hui.
- `-Uninstall` retire Canevif et garde ses données ; relancer sans option les reprend.
- **« Reset Kubernetes Cluster », dans Docker Desktop, peut effacer ces données.** Aucune commande du script ne le fait.
- Le script avertit si d’autres PC du réseau peuvent ouvrir Canevif. Dans ce cas, fermer le port dans le pare-feu de Windows.

### Voir Canevif continuer quand un pod tombe

C’est une troisième installation, à part des deux autres, vide la première fois. Déjà installée, elle se met à jour par la même commande, avec ses données. Canevif ne répond pas pendant quelques secondes si PostgreSQL change ; sinon, il ne s’arrête pas. Prévoir 6 Go de mémoire pour Docker Desktop.

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -MultiplePods
```

Canevif s’ouvre sur <https://localhost:8445>. Créer un compte et un tableau, l’ouvrir dans deux fenêtres, puis :

```powershell
powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -MultiplePods -Demo
```

La démonstration arrête net le pod qui tient votre tableau, puis remplace tous les pods, comme une mise à jour. Continuer d’écrire pendant ce temps : la page se reconnecte seule, le plus souvent en moins de dix secondes. À la fin, tout ce qui a été écrit est là, une seule fois. [Pas à pas](../../kubernetes/README.md#several-pods-on-docker-desktop).

[Le reste, et ce qui n’est pas prévu](../../kubernetes/README.md#docker-desktop-on-windows).

## OpenShift

- **Depuis `17b1daa`** : garder le même projet et la même adresse, et suivre les trois étapes ci-dessous.
- **Depuis `4b48470` ou `aa058e7`** : garder le même projet et la même adresse. Ne pas lancer l’étape 3 : [le script de passage](passage-ancien-nom.md#kubernetes-and-openshift) reprend les données et installe cette version.
- **Première installation, ou depuis `52b40a9`** : prendre un projet neuf et une autre adresse. L’installation d’avant n’est alors pas touchée, et le retour consiste à la rouvrir.

Il faut un terminal Bash avec `sha256sum`, `unzip`, `jq`, `skopeo` et `oc`. Garder le même terminal du début à la fin, et copier les blocs un par un. **Passer au suivant seulement si la dernière ligne affiche `Vérifié`.**

### 1. Vérifier et envoyer l’image

Télécharger les cinq fichiers de la version dans un même dossier vide, puis s’y placer.

```bash
verifier() { if [ "$1" = "$2" ]; then echo 'Vérifié'; else echo "ARRÊTER : $3"; fi; }
oc whoami --show-server
verifier "$(oc project -q)" "${PROJET:?Nom du projet OpenShift}" 'un autre projet est ouvert'
```

```bash
sha256sum --strict -c SHA256SUMS.txt && unzip -q canevif-@NUMERO@.zip -d canevif-@NUMERO@ && cd canevif-@NUMERO@ \
  && sha256sum --strict --quiet -c SHA256SUMS && echo 'Vérifié' || echo 'ARRÊTER : un fichier manque ou a changé'
```

```bash
SOURCE="docker-archive:$PWD/canevif-linux-amd64.tar:canevif:@NUMERO@"
CONFIG='@CONFIG@'
PLATEFORME=(--override-os linux --override-arch amd64)
verifier "$(skopeo "${PLATEFORME[@]}" inspect --raw "$SOURCE" | jq -er .config.digest)" "$CONFIG" 'l’image du paquet n’est pas celle attendue'
```

```bash
: "${IMAGE_REPOSITORY:?Chemin du dépôt tel que vu par les pods}"
DEST="docker://${REGISTRY_REPOSITORY:-$IMAGE_REPOSITORY}"
skopeo "${PLATEFORME[@]}" copy --digestfile digest-registre.txt "$SOURCE" "$DEST:@NUMERO@"
DIGEST="$(cat digest-registre.txt)"
verifier "$(skopeo "${PLATEFORME[@]}" inspect --raw "$DEST@$DIGEST" | jq -er .config.digest)" "$CONFIG" 'l’image du registre n’est pas celle du paquet'
```

`REGISTRY_REPOSITORY` sert si votre poste atteint le registre par une autre adresse que les pods. Le cluster doit aussi pouvoir télécharger l’image de PostgreSQL, depuis `quay.io` ou une copie interne ; l’équipe des bases peut sinon [fournir la sienne](postgresql.md#openshift).

### 2. Remplir votre fichier

Copier l’exemple, puis y écrire l’image, l’adresse et le projet. Aucun secret n’y va. **Pour une mise à jour**, reporter aussi vos autres choix du fichier d’alors : stockage, connexion d’entreprise, IA, plusieurs pods.

```bash
cp -r kubernetes/exemple kubernetes/chez-nous
sed -i -e "s#registre.example.test/canevif/canevif#$IMAGE_REPOSITORY#" -e "s#sha256:0\{64\}#$DIGEST#" \
  -e "s#canevif.example.test#${ROUTE_HOST:?}#" -e "s#^namespace: canevif#namespace: $PROJET#" kubernetes/chez-nous/kustomization.yaml
verifier "$(oc kustomize kubernetes/chez-nous | grep -o -F -e "$IMAGE_REPOSITORY@$DIGEST" -e "host: $ROUTE_HOST" | sort -u | wc -l)" 2 'l’image ou l’adresse n’est pas dans le fichier'
```

Ouvrir ensuite le fichier pour choisir la classe de stockage, si celle du cluster ne convient pas, le SSO ([guide](sso-installation.md)) ou une IA ([guide](ia-installation.md)). Les liens visiteurs sont ouverts, en lecture et en modification ; mettre les deux réglages à `0` les refuse partout.

Les mots de passe de la base se tirent au sort dans le cluster, à la première installation. Personne ne les voit.

### 3. Installer

**À plusieurs pods, une mise à jour ne suit pas ce bloc** : le schéma passe avant les pods. Suivre [Mettre à jour à plusieurs pods](plusieurs-pods.md#update).

**Pour une mise à jour, sauvegarder d’abord**, et continuer seulement si « Backup checked » (sauvegarde vérifiée) s’affiche :

```bash
copie=sauvegarde-$(date -u +%Y%m%d-%H%M%S)
oc create job --from=cronjob/canevif-postgres-sauvegarde "$copie" \
  && oc wait --for=condition=complete --timeout=30m "job/$copie" && oc logs "job/$copie"
```

```bash
oc apply -k kubernetes/chez-nous --dry-run=server
oc apply -k kubernetes/chez-nous
oc -n "$PROJET" rollout status deployment/canevif --timeout=10m
curl --fail --silent --show-error "https://$ROUTE_HOST/api/ready"
```

`52b40a9`, installée d’après son guide, garde ses données dans SQLite : elles ne se reprennent pas. Si PostgreSQL y avait été ajouté, elle se met à jour sur place : [la marche à suivre](../../kubernetes/README.md#take-over-an-installation-made-with-the-old-renderings).

**Un seul Canevif sert la base**, sauf si vous choisissez [plusieurs pods](plusieurs-pods.md). Une mise à jour de Canevif ou de PostgreSQL coupe donc le service, jusqu’à une demi-minute : il répond « 503 », puis reprend seul.

Sauvegarder, restaurer, changer un mot de passe, installer l’administration générale : [Canevif sur PostgreSQL](postgresql.md). Une archive se fait chaque nuit **dans le cluster** ; la copier ailleurs est à votre charge.

## Revenir à la version d’avant

**Vers `17b1daa`, vos données d’aujourd’hui sont gardées**, après la même coupure qu’à l’aller. **Vers `4b48470` ou `aa058e7`** aussi, et chacun se reconnecte. Préférer `4b48470` : `aa058e7` affiche en texte brut les tableaux de cellules, graphiques et documents modifiés depuis.

- **Sous Windows** : la commande de votre installation, suivie de `-Rollback`, **depuis ce dossier** : le script d’une version plus ancienne ne connaît pas celle-ci. Le script copie d’abord la base. La relancer ramène à cette version.
- **Sous Windows avec Docker**, si un réglage a changé depuis la mise à jour, le script s’arrête, le nomme et demande d’ajouter `-Reopen`.
- **Sur OpenShift** : vers `17b1daa`, appliquer de nouveau son dossier ; vers une version d’avant, [revenir par le script de passage](passage-ancien-nom.md#roll-back).

**Vers `52b40a9` ou une version plus ancienne, aucune donnée ne passe**, dans aucun sens. L’ancienne version rouvre vos données telles que vous les aviez quittées ; ce que vous avez fait ici reste dans PostgreSQL et attend votre retour.

- **Sous Windows avec Docker** : `canevif.ps1 -Rollback` si vous venez directement de cette version ; sinon, ajouter `-BeforePostgreSQL`. Le script demande de taper `YES`. `-Reopen` vaut ici aussi.
- **Sur OpenShift** : rouvrir l’ancienne adresse. L’ancien projet n’a pas été touché.
- Un lien visiteur ou une invitation ne marche alors que dans la version où il a été créé. Dire à chacun laquelle utiliser.

### Si le script Kubernetes pose une question

Rare : il faut que la base elle-même soit tombée, ou que PowerShell ait été fermé au mauvais moment. **Rien n’est jamais effacé, et ne rien répondre ne perd rien.**

- **« Type YES to go back this way » (taper YES pour revenir ainsi)** : la base de la nouvelle version ne répond plus. Avec `YES`, l’ancienne version rouvre les données d’avant la mise à jour : ce qui a été écrit depuis y manque, et un accès retiré depuis (membre, lien, jeton, mot de passe) y marche de nouveau. Sans `YES`, Canevif reste arrêté. Relancer avec `-Rollback` repose la question, ou reprend tout si la base répond de nouveau.
- **« Type OLD or NEW » (taper OLD ou NEW : l’ancienne version ou la nouvelle)** : un tel retour a été coupé pendant que l’ancienne version démarrait. Deux jeux de données existent, et le script dit ce que contient chacun. Dans le doute, ne pas répondre et ouvrir Canevif pour regarder.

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
- **Hors d’un espace**, elle est permise dès qu’elle est branchée. Pour la refuser, l’exploitation règle `CANEVIF_AI_PERSONAL_BOARDS` à `0` et nomme les espaces autorisés dans `CANEVIF_AI_SPACES` : [réglages de l’IA](ia-installation.md#limits).

## Ouvrir un lien visiteur quand la connexion est obligatoire

Un tableau personnel n’a besoin de rien de plus que **Partager**. Si un espace impose la connexion d’entreprise, l’exploitation, puis le propriétaire de l’espace, puis celui du tableau ont chacun un geste à faire, dans cet ordre : [les trois gestes](administration-avancee.md#open-visitors-under-required-sign-in). Qui tient le lien entre alors sans passer par la connexion d’entreprise, sur ce seul tableau.

## Administration générale

Il y a deux administrations :

- **celle d’un espace**, pour son propriétaire : ouvrir l’espace depuis l’accueil, puis **Administration de l’espace** ;
- **l’administration générale**, pour toute l’installation : espaces, comptes, règle des liens visiteurs, journal. Elle est en bas de la colonne de gauche de l’accueil, pour les personnes désignées seulement. **Elles voient le nom et l’adresse de tous les comptes**, mais aucun tableau.

Sous Windows, les deux scripts l’installent et demandent qui la tient. Sur OpenShift, elle est absente tant que l’exploitation ne l’a pas [installée](postgresql.md#install-an-optional-feature), puis [confiée à quelqu’un](administration-generale.md#activate). Une fois installée, elle ne s’enlève pas.

Essayer : limiter les liens visiteurs à la lecture, suspendre un compte d’essai, le réactiver, lire le journal.

## Défauts connus

Il n’est pas utile de les signaler.

**À l’installation et à la mise à jour**

- **Page restée ouverte pendant un changement de nom**, depuis `4b48470` ou `aa058e7` : elle demande de se recharger, puis de se reconnecter. Ne pas la fermer avant : le texte pas encore envoyé se retrouve après la reconnexion, dans le même navigateur.
- **Après un retour vers ces versions**, un texte pas encore envoyé n’est pas retrouvé par la version d’avant. L’envoyer avant de revenir.
- **Kubernetes, installation laissée arrêtée** : `-Update` répond que Canevif n’est pas installé. Relancer d’abord la commande avec `-Rollback`, ou sans option. Ne pas installer une troisième version à ce moment : `-Rollback` ne saurait plus revenir à la première.
- **Sécurité, mineur** : si la base se remet à répondre juste après une sauvegarde ratée, le retour peut se faire sans sauvegarde neuve. Rien n’est effacé.
- **Effacer les anciens volumes, Windows** : si un retour vers `4b48470` a été coupé avant de passer à la 1.0.0, `-EraseOldName` refuse, pour ne rien perdre. Laisser ces volumes : ils ne gênent pas Canevif.
- **Tableau classifié** : son propriétaire peut changer sa classification, puis le déplacer vers un autre de ses espaces. *En attendant* : pour garder un tableau dans l’espace, régler sa conservation.

**Un contenu se perd**

- **Visiteur qui déplace ou dessine pendant une coupure** : le geste est abandonné, son texte est gardé. *En attendant* : refaire le geste après le retour de « En direct ».
- **Fond d’un texte** : absent des versions de tableau enregistrées avant la 1.0.5. *En attendant* : remettre le fond.
- **« Remplacer l’image » d’une image recadrée** : annuler rend l’ancienne image telle qu’elle était recadrée, sans la partie rognée. *En attendant* : tant que la partie rognée peut servir, ajouter la nouvelle image à côté plutôt que remplacer l’ancienne.
- **Objet supprimé par quelqu’un pendant que vous y écrivez** : votre texte vous est rendu, mais les mots dictés, ou tapés au clavier d’un téléphone juste après la suppression, peuvent manquer. *En attendant* : relire le texte rendu avant de le recopier.
- **Même compte dans deux onglets** : annuler dans l’un la création d’un objet le retire, avec ce que l’autre onglet y a ajouté. Rétablir le ramène.
- **Page rechargée pendant une saisie** : un membre retrouve son texte pendant deux heures, dans le même navigateur. Ce n’est pas le cas d’un visiteur, d’un tableau protégé par l’organisation, ni d’un commentaire pas encore envoyé. *En attendant* : cliquer à côté de l’objet avant de recharger.

- **Réseau très lent, tableau de cellules neuf** : si sa création met plus de huit secondes à arriver, la première case peut se rouvrir avec un message. Le texte est gardé.

**Une commande surprend**

- **110 visiteurs qui écrivent tous en même temps** : le serveur peut s’arrêter jusqu’à 0,4 seconde. Rien ne se perd.
- **Mise à jour à un seul pod** : Canevif répond « 503 » jusqu’à une demi-minute, puis les pages reprennent seules. À plusieurs pods, le service continue.
- **Kubernetes à un seul pod, première mise à jour depuis la 1.0.5 ou avant** : une demande partie à cet instant peut rester sans réponse une à deux minutes, car c’est l’ancienne version qui s’arrête. *En attendant* : recharger la page.
- **Animateur qui ne revient pas** : la présentation reste affichée, sans personne aux commandes, 30 secondes au plus. Pareil si on lui retire son droit pendant sa coupure.
- **Session fermée depuis un autre appareil au moment où elle se renouvelle** : le tableau reste affiché 7 à 10 secondes. Il ne reçoit plus rien et n’accepte plus d’écriture.
- **Page figée au moment d’enregistrer un tableau de cellules, avec le moteur de Safari** : vue une seule fois, dans un essai automatique, pendant une vingtaine de secondes. Jamais reproduite en 120 essais, cause inconnue. *En attendant* : recharger la page si elle ne répond plus ; ce qui n’était pas encore enregistré est à refaire.
- **Stockage du navigateur bloqué dès l’ouverture d’un tableau** : le tableau reste en lecture, et un message le dit après six secondes. *En attendant* : fermer les autres onglets de Canevif, ou redémarrer le navigateur, puis rouvrir le tableau.
- **Réseau annoncé présent mais qui ne passe plus** : la page l’apprend 20 secondes après une modification sans réponse. Si vous n’écrivez rien, elle l’apprend plus tard.
- **Plusieurs objets déplacés ensemble** : chez les autres, une partie peut repasser un instant par son ancienne place, puis se poser au bon endroit. Rien ne se perd.
- **Personne dont la liaison tombe pendant qu’elle déplace un objet** : chez les autres, il revient à sa dernière place enregistrée, puis va à la nouvelle au retour. Rien ne se perd.
- **Verrou changé juste avant une coupure de plus de dix secondes** : l’objet peut rester déverrouillé, avec un message. *En attendant* : vérifier le cadenas au retour.
- **Archive JSON avec un texte à fond de couleur** : une version de Canevif plus ancienne la refuse, sans rien créer. *En attendant* : l’importer dans la 1.0.5 ou une suivante.
- **Archive JSON avec des étapes masquées** : une version de Canevif plus ancienne la refuse, sans rien créer. *En attendant* : l’importer dans la 1.0.6 ou une suivante.
- **Version rouverte** : une zone masquée ajoutée depuis n’y est pas, et ce qu’elle cache aujourd’hui s’y voit. *En attendant* : regarder la copie avant de la partager.
- **5 000 objets ou plus** : l’ouverture peut prendre environ cinq secondes sur un ordinateur sans carte graphique.
- **Nombre de votants** : il se met à jour chez les autres en une à deux secondes. Le début et la fin du vote, eux, arrivent presque aussitôt.
- **PowerPoint modifiable** : une zone est refusée, avec un message, si elle contient une zone, une copie liée, une carte, un document, un objet à demi transparent autre qu’un dessin, une forme autre que rectangle, rectangle arrondi, ellipse, triangle et losange, ou un objet qui dépasse. Un groupe traversé par un autre objet, ou qui contient un tableau de cellules, part sans être groupé. Une liaison courbe, comme celles des cartes mentales, ne suit pas l’objet que l’on déplace. *En attendant* : exporter en PDF, ou en PowerPoint ordinaire.
- **Zone étirée pendant une coupure, puis page rechargée avant le retour** : sa taille est gardée, mais elle ne prend ni ne rend les objets. *En attendant* : l’étirer de nouveau.
- **Archive JSON faite sans connexion** : elle garde les masques connus avant la coupure, pas ceux posés depuis par quelqu’un d’autre.
- **Verrou des animateurs** : une grille verrouillée ne se supprime pas sans être déverrouillée ; un document ou un tableau au texte mis en forme non plus.
- **Même compte sur deux appareils, hors ligne** : si chacun écrit dans le même tableau privé, le dernier envoi l’emporte.
- **Images privées** : au-delà de 8 Mo par personne ou de 32 Mo pour toute la manche, elles sont refusées avec un message.
- **Révéler une manche pleine d’images** : elles arrivent en plusieurs fois, en quelques secondes. Si le serveur s’arrête au milieu, le reste demeure privé et la manche ouverte. *En attendant* : cliquer de nouveau **Terminer**, puis **Révéler**, rien ne se perd ni ne se double.
- **Visiteur et tableau très lourd** : au-delà de 16 Mo de contenu, un tableau ne s’ouvre plus par lien visiteur. Une manche pleine d’images, une fois révélée, suffit à le dépasser.
- **Icône recadrée avec une version d’avant** : elle reste floue. *En attendant* : la recadrer de nouveau et valider sans rien changer. Une copie faite avec l’ancienne version reste une image.
- **Réactions sur une vue très large** : au-delà de 480 post-it à l’écran, les suivants n’ont pas de pastille. *En attendant* : zoomer.
- **Votes vus par un lien en lecture seule** : ils suivent avec 4 secondes de retard, et une page de résultats rouverte se referme quand un autre vote commence.
- **Fin d’un vote** : une personne qui entre dans le vote à la seconde où il se termine peut ne pas être comptée.
- **Voix et images exportées** : les voix ne figurent que dans l’export CSV, pas sur une image ni un PDF du tableau.
- **Outil Commentaire pendant les groupes** : il reste grisé.
- **Post-it déjà étirés en bande** : ils gardent leur forme, et leur texte paraît plus grand qu’avant. Dans un grand post-it, un long texte peut paraître environ 5 % plus petit. Rien n’est modifié dans vos données.
- **Post-it et formes choisis ensemble** : la sélection garde ses proportions. C’est un choix de Canevif.
- **Texte à la taille du post-it sous Windows et sur Mac** : essayé avec les polices de Linux seulement. Signaler tout mot coupé.
- **Grand SVG recadré** : au-delà de 1 400 points, élargir de nouveau le cadre plus tard n’est pas possible. `Ctrl+Z` juste après rend l’image entière.
- **Frappe très rapide** : ce qui est tapé pendant un enregistrement ne s’affiche qu’une fois la réponse arrivée. S’il ne peut aller nulle part, il revient dans **Texte non ajouté**.
- **Planificateur en PowerPoint modifiable** : une colonne retirée du plan part quand même avec son planificateur.
- **Consigne d’une étape** : pas de liste dans une liste. Une consigne déjà écrite dont les lignes commencent par « 1. » s’affiche en liste. Sous Firefox, un style coupé juste avant Entrée peut revenir à la ligne suivante.
- **Long texte d’un visiteur** : au-delà d’environ 850 caractères, moins avec beaucoup d’accents ou d’émojis, les autres ne le voient qu’une fois enregistré, pas pendant la frappe.
- **Couleur d’un visiteur** : celle de l’écran d’entrée peut différer de celle du tableau.
- **Paragraphe neuf** : sur un poste sans la police Inter, il peut paraître aussi gras qu’un titre, et **Gras** n’y change alors rien de visible.
- **Tableau dynamique au téléphone** : avec deux vues, **Agrandir** et le menu du tableau peuvent sortir de l’écran. *En attendant* : zoomer ou déplacer la vue.
- **Mode privé lancé pendant qu’une personne écrit** : son texte passe dans un objet privé. Dans un mode privé sans auteurs, il est posé ailleurs, et la vue le suit : sa place aurait dit qui l’a écrit. C’est voulu. Raccourcir un texte commun ou trier un tableau de cellules est refusé jusqu’à la fin de la manche.
- **Tableau créé depuis une version enregistrée** : il naît hors du salon. Le déplacer ensuite.
- **Planificateur** : une note verrouillée empêche ses voisines de quitter leur colonne. Renommer une étiquette ne renomme pas la colonne.
- **Ligne figée** : quand on a fait défiler un tableau de cellules, les poignées du bord disparaissent jusqu’au retour en haut.
- **Mot de passe oublié** : personne ne peut revenir seul dans son compte. L’exploitation donne un mot de passe provisoire avec une [commande du serveur](sso-installation.md).
- **Objet créé ou feuille importée au-dessus d’un tableau** : il entre dans une cellule, et le tableau grandit autour de lui. C’est voulu, mais une feuille importée peut doubler la taille du tableau. *En attendant* : se placer sur un endroit vide avant d’importer, ou annuler.
- **Image de plus de 20 millions de pixels** : un fichier ajouté à la main est réduit ; dans une archive JSON, elle est refusée. Si le tableau en contenait déjà une, elle garde sa place mais ne s’affiche plus. *En attendant* : la réduire, puis la poser de nouveau.
- **Très grands tableaux** : avec 5 000 objets reliés entre eux, déplacer la vue est moins fluide qu’avant sous Chrome et Edge (29 millièmes de seconde par image, contre 17), et zoomer est plus lent dans Safari. C’est le prix du texte visible de loin.
- **Safari** : déplacer la vue y est peu fluide, d’après les essais avec son moteur.

- **Anglais** : un tableau affiché dans un autre site suit la langue du navigateur, pas votre choix.
- **Visiteur et planificateur** : un visiteur ne déplace pas une zone qui entoure un planificateur.
- **Visiteur et carte rangée dans une grille** : il ne peut pas y ajouter d’idée.
- **IA et grand tableau** : tout n’est pas toujours lu. Le volet dit combien d’objets l’ont été.
- **IA au téléphone** : montrer un objet ferme le volet. **Plus d’outils › Assistant IA** rend la proposition.
- **IA et étape masquée** : une réponse déjà reçue reste lisible si l’animateur masque ensuite l’étape dont elle parle. Ce qu’elle cite ne s’ouvre plus.

## Pas encore là

Ces points sont prévus ou attendent une décision. [Relevé complet](../../docs/interne/ecarts-fonctionnels.md).

- **Visiteur** : pas d’import ni de lecture de fichier autre qu’une image, pas de réaction sur un post-it, pas les commandes avancées de **Plus d’outils**, pas de modèles, pas de panneau qui réunit tous les commentaires.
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
- **Pas essayé avec cette version** : Docker Desktop et son pare-feu, son Kubernetes, un vrai cluster OpenShift, un cluster à plusieurs nœuds, un vrai Safari, un vrai téléphone, un vrai fournisseur d’identité, un vrai modèle d’IA, un appel de groupe avec cette image. Les deux scripts Windows ont été joués pour de vrai dans PowerShell 7 sous Linux. Sur une machine Windows de GitHub, ils ne l’ont été qu’avec un `docker` et un `kubectl` imités.

@CONTROLES@
