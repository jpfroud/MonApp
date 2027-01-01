# What programs say: old text, new text

Since 1.0.12, a program that can speak only one language speaks English ([rule](langues.md#one-language-only-programs)). This page gives what became of each message, to fix a guide or make sense of an old screenshot. The left column quotes the former French text.

What programs ask on the keyboard accepts both languages: `YES` or `OUI`, `ERASE` or `EFFACER`, `OLD` or `ANCIENNE`, `NEW` or `NOUVELLE`. Nothing else changes its name: files, copy folders, volumes, Kubernetes resources and variables keep theirs.

## Options

The old names still work. Messages quote the new ones.

| Program | Old name | New name |
|---|---|---|
| `canevif.ps1` | `-MettreAJour` | `-Update` |
| `canevif.ps1` | `-Retour` | `-Rollback` |
| `canevif.ps1` | `-Rouvrir` | `-Reopen` |
| `canevif.ps1` | `-AvantPostgreSQL` | `-BeforePostgreSQL` |
| `canevif.ps1` | `-Administrer` | `-Admin` |
| `canevif.ps1` | `-Adresse` | `-Email` |
| `canevif.ps1` | `-Sauvegarder` | `-Backup` |
| `canevif.ps1` | `-Restaurer` | `-Restore` |
| `canevif.ps1` | `-Reseau` | `-Network` |
| `canevif.ps1` | `-Inscription fermee` | `-Registration closed` |
| `canevif.ps1` | `-Inscription ouverte` | `-Registration open` |
| `canevif.ps1` | `-EffacerAncienNom` | `-EraseOldName` |
| `canevif.ps1` | `-Oui` | `-Yes` |
| `canevif.ps1` | `-IaAdresse` | `-AiAddress` |
| `canevif.ps1` | `-IaModele` | `-AiModel` |
| `canevif.ps1` | `-IaCle` | `-AiKey` |
| `canevif.ps1` | `-SansIa` | `-NoAi` |
| `canevif.ps1` | `-Port` | `-Port` |
| `canevif-kubernetes.ps1` | `-MettreAJour` | `-Update` |
| `canevif-kubernetes.ps1` | `-Retour` | `-Rollback` |
| `canevif-kubernetes.ps1` | `-Administrateur` | `-Admin` |
| `canevif-kubernetes.ps1` | `-Sauvegarder` | `-Backup` |
| `canevif-kubernetes.ps1` | `-Desinstaller` | `-Uninstall` |
| `canevif-kubernetes.ps1` | `-EffacerAncienNom` | `-EraseOldName` |
| `canevif-kubernetes.ps1` | `-PlusieursPods` | `-MultiplePods` |
| `canevif-kubernetes.ps1` | `-Demonstration` | `-Demo` |
| `canevif-kubernetes.ps1` | `-Contexte` | `-Context` |
| `canevif-kubernetes.ps1` | `-AutreCluster` | `-OtherCluster` |
| `canevif-kubernetes.ps1` | `-Port` | `-Port` |
| `scripts/passage-ancien-nom.sh` | `verifier` | `check` |
| `scripts/passage-ancien-nom.sh` | `passer` | `move` |
| `scripts/passage-ancien-nom.sh` | `revenir` | `rollback` |
| `scripts/passage-ancien-nom.sh` | `revenir --donnees-du-passage` | `rollback --data-from-move` |
| `scripts/passage-ancien-nom.sh` | `effacer` | `erase` |
| `scripts/mettre-a-jour.sh` | `ACCEPTER=1` | `ACCEPT=1` |
| `server/review-tables.mjs` | `--jusqu-a` | `--until` |
| GitHub workflow | « Publier une version » | “Publish a version” |
| GitHub workflow | « Publication d’une version » | “Publication of a version” |
| GitHub workflow | « Version en ligne, vue de Windows » | “Online version, seen from Windows” |
| GitHub workflow | « Image d’une version » | “Image of a version” |
| GitHub workflow | « Surveillance quotidienne » | “Daily watch” |
| GitHub workflow | « Fusion automatique des correctifs » | “Automatic merge of fixes” |

`$variable` and `$(...)` stand for what the program writes there.

## installer.ps1

| Before | Now |
|---|---|
| Windows refuse encore l acces a un fichier a peine ecrit, le plus souvent tenu par l antivirus. Nouvel essai, pendant 20 secondes au plus... | Windows still refuses access to a file that was just written, most often because the antivirus holds it. Trying again, for 20 seconds at most... |
| Le ZIP nomme un fichier hors de son dossier. | The ZIP names a file outside its own folder. |
| Telechargement rate : rien n a ete lance. Verifier l acces a Internet, et le proxy s il y en a un. | Download failed: nothing was started. Check your Internet access, and your proxy if you have one. |
| Somme absente ou fausse : rien n a ete lance. | Checksum missing or wrong: nothing was started. |
| Telechargement de Canevif $numero, quelques centaines de Mo... | Downloading Canevif $numero, a few hundred MB... |
| Telechargement rate : rien n a ete lance. Verifier l acces a Internet, le proxy, et la place sur le disque : 1 Go libre suffit. | Download failed: nothing was started. Check your Internet access, your proxy, and the disk space: 1 GB free is enough. |
| Un fichier decompresse differe de sa somme. | An unpacked file does not match its checksum. |
| Decompression directement dans le dossier final... | Unpacking straight into the final folder... |
| Une autre fenetre vient de creer ce dossier. | Another window has just created this folder. |
| Windows refuse l acces au dossier Canevif de votre compte, ou a un fichier tenu par un autre programme, souvent l antivirus. Rien n a ete lance. Attendre quelques minutes, puis coller de nouveau la meme ligne ; si cela dure, redemarrer le PC avant. $($_.Exception.Message) | Windows refuses access to the Canevif folder of your account, or to a file held by another program, often the antivirus. Nothing was started. Wait a few minutes, then paste the same line again; if it keeps failing, restart the PC first. $($_.Exception.Message) |
| Verifier la place sur le disque : 1 Go libre suffit. | Check the disk space: 1 GB free is enough. |
| Coller de nouveau la meme ligne. | Paste the same line again. |
| Decompression ratee : rien n a ete lance. $conseil $($cause.Message) | Unpacking failed: nothing was started. $conseil $($cause.Message) |
| Canevif n a pas ete installe : lire le message ci-dessus. | Canevif was not installed: read the message above. |

## mise-a-jour.ps1

| Before | Now |
|---|---|
| Adresse refusée : $adresse. Rien n'a été installé. | Address refused: $adresse. Nothing was installed. |
| le fichier est arrivé incomplet | the file arrived incomplete |
| Téléchargement impossible depuis $adresse : $($raison.Message). Rien n'a été installé. Vérifier l'accès à Internet et la place sur le disque, puis recommencer. | Cannot download from ${adresse}: $($raison.Message). Nothing was installed. Check your Internet access and the disk space, then try again. |
| Trop de redirections depuis GitHub. Rien n'a été installé. | Too many redirects from GitHub. Nothing was installed. |
| La réponse de GitHub est illisible. Rien n'a été installé. | GitHub's answer cannot be read. Nothing was installed. |
| La version installée est inconnue : $numero. Rien n'a été installé. | The installed version is unknown: $numero. Nothing was installed. |
| Windows refuse encore l'accès à un fichier qui vient d'être écrit, le plus souvent tenu par l'antivirus. Nouvel essai, pendant $secondes secondes au plus… | Windows still refuses access to a file that was just written, most often because the antivirus holds it. Trying again, for $secondes seconds at most... |
| Le ZIP nomme un fichier hors de son dossier. Rien n'a été installé. | The ZIP names a file outside its own folder. Nothing was installed. |
| Le dossier $dossier vient d'être créé par une autre fenêtre. Rien n'a été installé. La laisser finir, puis relancer la même commande. | Another window has just created the folder $dossier. Nothing was installed. Let it finish, then run the same command again. |
| Le dossier $dossier ne correspond pas au ZIP. Rien n'a été installé. Recommencer. | The folder $dossier does not match the ZIP. Nothing was installed. Try again. |
| La somme de $nom n'est pas publiée. Rien n'a été installé. | The checksum of $nom is not published. Nothing was installed. |
| Téléchargement de Canevif $nouvelle, quelques centaines de Mo… | Downloading Canevif $nouvelle, a few hundred MB... |
| Le ZIP reçu n'est pas celui qui a été publié : sa somme diffère. Il est effacé, rien n'a été installé. Recommencer ; si cela se reproduit, ne pas l'installer. | The ZIP received is not the one that was published: its checksum differs. It was erased, and nothing was installed. Try again; if this happens again, do not install it. |
| Décompression… | Unpacking... |
| Décompression directement dans le dossier final… | Unpacking straight into the final folder... |
| Windows refuse l'accès au dossier $lieu, ou à un fichier tenu par un autre programme, souvent l'antivirus. Rien n'a été installé. Attendre quelques minutes, puis relancer la même commande ; si cela dure, redémarrer le PC avant. $($_.Exception.Message) | Windows refuses access to the folder $lieu, or to a file held by another program, often the antivirus. Nothing was installed. Wait a few minutes, then run the same command again; if it keeps failing, restart the PC first. $($_.Exception.Message) |
| Recherche de la dernière version publiée… | Looking for the latest published version... |
| La liste des versions ne se lit pas ; Canevif $version, déjà téléchargée et vérifiée, s'installe. $($_.Exception.Message) | The list of versions cannot be read; installing Canevif $version, already downloaded and checked. $($_.Exception.Message) |
| Aucune version contrôlée n'est publiée. Rien n'a été installé. | No checked version is published. Nothing was installed. |
| Canevif est déjà à jour : $installee, publiée le $($derniere.date.ToString('dd/MM/yyyy')). | Canevif is already up to date: $installee, published on $($derniere.date.ToString('yyyy-MM-dd')). |
| Canevif $installee est plus récente que la dernière version publiée, $($derniere.version). Rien n'a changé. | Canevif $installee is newer than the latest published version, $($derniere.version). Nothing changed. |
| Canevif $installee est installée ; $($derniere.version) est publiée. | Canevif $installee is installed; $($derniere.version) is published. |
| $chemin manque. | $chemin is missing. |
| Installation depuis $dossier | Installing from $dossier |
| Pour recommencer sans télécharger de nouveau : $nomScript, dans ce même dossier, sans -MettreAJour$(if ($options) { " et avec $($options -join ' ')" }). | To try again without downloading: run $nomScript, in that same folder, without -Update$(if ($options) { " and with $(Options-Anglaises $options)" }). |
| Plusieurs installations de Canevif sont sur ce PC. Laquelle mettre à jour ? | This PC has several Canevif installations. Which one should be updated? |
| $(Read-Host 'Numéro') | $(Read-Host 'Number') |
| Aucun numéro choisi. Rien n'a été fait. | No number chosen. Nothing was done. |
| Avec Docker | With Docker |
| Avec Kubernetes | With Kubernetes |
| Avec Docker, le plus simple | With Docker, the simplest way |
| Avec le Kubernetes de Docker Desktop, un pod | With the Kubernetes of Docker Desktop, one pod |
| Avec le Kubernetes de Docker Desktop, plusieurs pods | With the Kubernetes of Docker Desktop, several pods |
| Aucun Canevif à mettre à jour sur ce PC. Comment l'installer ? | No Canevif to update on this PC. How should it be installed? |
| ARRÊT : $($_.Exception.Message) | STOPPED: $($_.Exception.Message) |

## canevif.ps1

| Before | Now |
|---|---|
| ARRÊT : ancien-nom.ps1 manque. Décompresser de nouveau tout le ZIP. | STOPPED: ancien-nom.ps1 is missing. Unpack the whole ZIP again. |
| ARRÊT : mise-a-jour.ps1 manque. Décompresser de nouveau tout le ZIP. | STOPPED: mise-a-jour.ps1 is missing. Unpack the whole ZIP again. |
| Windows refuse encore l'accès à un fichier qui vient d'être écrit, le plus souvent tenu par l'antivirus. Nouvel essai, pendant $secondes secondes au plus… | Windows still refuses access to a file that was just written, most often because the antivirus holds it. Trying again, for $secondes seconds at most... |
| docker $($Arguments[0]) a échoué : $texte | docker $($Arguments[0]) failed: $texte |
| Le conteneur « $ancienHttps » n'est pas celui que Canevif utilisait. Le renommer ou le retirer, puis recommencer. | The container '$ancienHttps' is not the one Canevif used. Rename or remove it, then try again. |
| Une mise à jour ou un retour de l'ancienne version a été interrompu. Relancer d'abord le canevif.ps1 de cette ancienne version, puis celui-ci. | An update or a rollback of the former version was interrupted. First run the canevif.ps1 of that former version again, then this one. |
| Le port $port est déjà pris, par exemple par l'installation Kubernetes de Canevif. Rien n'a changé. Choisir un autre port : ajouter -Port $($port + 1). | Port $port is already in use, for example by the Kubernetes installation of Canevif. Nothing changed. Choose another port: add -Port $($port + 1). |
| Docker ne dit pas quel contexte il emploie. Rien n'a été fait. Voir « docker context ls ». | Docker does not say which context it uses. Nothing was done. See "docker context ls". |
| Docker est introuvable. Installer Docker Desktop, puis recommencer. | Docker was not found. Install Docker Desktop, then try again. |
| Docker ne répond pas. Démarrer Docker Desktop, attendre qu'il soit prêt, puis recommencer. | Docker does not answer. Start Docker Desktop, wait until it is ready, then try again. |
| Docker Desktop doit utiliser les conteneurs Linux. | Docker Desktop must use Linux containers. |
| Docker Compose 2.24.4 ou plus récent est nécessaire. Mettre Docker Desktop à jour, puis recommencer. | Docker Compose 2.24.4 or later is required. Update Docker Desktop, then try again. |
| SHA256SUMS ne connaît pas $nom. | SHA256SUMS does not list $nom. |
| Le fichier $nom a changé. Télécharger de nouveau le ZIP. | The file $nom has changed. Download the ZIP again. |
| Vérification et chargement de Canevif… | Checking and loading Canevif... |
| L'image chargée n'est pas celle de $commit. | The loaded image is not the one of $commit. |
| Docker ne répond plus. Rien n'a été fait. | Docker no longer answers. Nothing was done. |
| L'installation de ce PC est dans un autre Docker. Celui-ci, « $(if ($env:DOCKER_HOST) { $env:DOCKER_HOST } else { $env:DOCKER_CONTEXT }) », peut avoir son propre Canevif : rien n'y a été fait. Voir « docker context ls », revenir au bon avec « docker context use NOM », puis relancer. Pour installer quand même dans celui-ci, renommer d'abord le dossier $racine ; vos copies restent dans son sous-dossier « copies ». | The installation of this PC is in another Docker. This one, '$(if ($env:DOCKER_HOST) { $env:DOCKER_HOST } else { $env:DOCKER_CONTEXT })', may have a Canevif of its own: nothing was done there. See 'docker context ls', go back to the right one with 'docker context use NAME', then run this again. To install in this one anyway, first rename the folder $racine; your copies stay in its 'copies' subfolder. |
| La remise d'une copie a été coupée : la base peut être celle d'avant ou celle de la copie. Finir d'abord : $(Commande "-Restaurer "$($etat.restauration)""). Pour garder plutôt les données d'avant, donner à -Restaurer le dossier « canevif-avant-restauration-… » le plus récent de $copies. | Restoring a copy was interrupted: the database may be the former one or the one of the copy. Finish first: $(Commande "-Restore "$($etat.restauration)""). To keep the former data instead, give -Restore the most recent 'canevif-avant-restauration-...' folder of $copies. |
| Le fichier $fichierEtat est illisible. Supprimer etat.json et etat.json.neuf dans ce dossier, puis relancer canevif.ps1 : vos données sont ailleurs, dans les volumes Docker. | The file $fichierEtat cannot be read. Delete etat.json and etat.json.neuf in that folder, then run canevif.ps1 again: your data is elsewhere, in the Docker volumes. |
| Windows refuse l'accès à $fichierEtat, le plus souvent tenu par l'antivirus ou par une synchronisation. Vos données sont ailleurs. Attendre quelques minutes, puis relancer la même commande. $($_.Exception.Message) | Windows refuses access to $fichierEtat, most often because the antivirus or a synchronization holds it. Your data is elsewhere. Wait a few minutes, then run the same command again. $($_.Exception.Message) |
| Le conteneur « $ancien » n'utilise pas le volume $ancienVolume : ce n'est pas une ancienne installation de Canevif. Rien n'a été touché. Le renommer, par exemple « docker rename $ancien autre-$ancien », puis recommencer. | The container '$ancien' does not use the volume ${ancienVolume}: this is not a former Canevif installation. Nothing was touched. Rename it, for example 'docker rename $ancien other-$ancien', then try again. |
| réseau $($_.Name) | network $($_.Name) |
| Réglages que la nouvelle version ne reprend pas : $($perdus -join ', '). | Settings the new version does not take over: $($perdus -join ', '). |
| L'IA demande -IaAdresse, -IaModele et -IaCle ensemble. | AI needs -AiAddress, -AiModel and -AiKey together. |
| L'adresse de l'IA doit commencer par http:// ou https://. | The AI address must start with http:// or https://. |
| Le fichier de la clé est introuvable : $IaCle | The key file was not found: $IaCle |
| Le fichier de la clé est vide : $IaCle. Si le serveur n'en demande pas, y écrire un mot quelconque. | The key file is empty: $IaCle. If the server asks for no key, write any word in it. |
| compose.yaml ne nomme pas l'image de PostgreSQL. | compose.yaml does not name the PostgreSQL image. |
| L'ancienne version n'a pas démarré : $(Docker-Lancer @('logs', '--tail', '15', $ancien) -Tolerer -Tout) | The former version did not start: $(Docker-Lancer @('logs', '--tail', '15', $ancien) -Tolerer -Tout) |
| L'image $sienne n'est plus dans Docker, sans doute après un nettoyage. Relancer le canevif.ps1 du ZIP de cette version, ou installer la plus récente. | The image $sienne is no longer in Docker, probably after a cleanup. Run the canevif.ps1 from the ZIP of that version again, or install the latest one. |
| Canevif n'a pas démarré : $((@($reponse.Split(" ")) \| Select-Object -Last 3) -join " ") $(Compose $cote @('logs', '--no-color', '--tail', '15', 'schema', (Service-De $cote)) -Tolerer -Tout) | Canevif did not start: $((@($reponse.Split(" ")) \| Select-Object -Last 3) -join " ") $(Compose $cote @('logs', '--no-color', '--tail', '15', 'schema', (Service-De $cote)) -Tolerer -Tout) |
| Réponse inattendue de la sauvegarde : $reponse | Unexpected answer from the backup: $reponse |
| La copie des données ne correspond pas à l'original. | The copy of the data does not match the original. |
| Windows y refuse l'accès à un fichier, le plus souvent tenu par l'antivirus ou par une synchronisation. Attendre quelques minutes, puis relancer la même commande. | Windows refuses access to a file there, most often because the antivirus or a synchronization holds it. Wait a few minutes, then run the same command again. |
| Vérifier la place sur le disque de ce PC. | Check the disk space of this PC. |
| un reste est à effacer : $essai | some of it remains, to be erased: $essai |
| rien n'en reste | none of it remains |
| La copie de vos données dans $copies a échoué, et $reste. $conseil $raison | Copying your data to $copies failed, and $reste. $conseil $raison |
| Copie de vos données : $lieu | Copy of your data: $lieu |
| Elle contient vos comptes, vos tableaux et la clé des liens visiteurs : la garder en lieu sûr. | It contains your accounts, your boards and the key of the visitor links: keep it in a safe place. |
| Elle contient vos comptes et vos tableaux : la garder en lieu sûr. Aucun lien visiteur n'a encore été créé, il n'y a donc pas de clé à copier. | It contains your accounts and your boards: keep it in a safe place. No visitor link was ever created, so there is no key to copy. |
| La clé des liens visiteurs n'a pas pu être copiée : $reponse | The key of the visitor links could not be copied: $reponse |
| Le processeur de ce PC est trop ancien pour cette version : PostgreSQL 16.16 demande AVX2 (x86-64-v3 : Intel Core depuis 2013, AMD depuis 2015). Rien n'a changé. | The processor of this PC is too old for this version: PostgreSQL 16.16 needs AVX2 (x86-64-v3: Intel Core since 2013, AMD since 2015). Nothing changed. |
| PostgreSQL ne se lance pas sur ce PC. Rien n'a changé. $essai | PostgreSQL does not start on this PC. Nothing changed. $essai |
| Rien n'a été changé. | Nothing was changed. |
| Administration générale, déjà confiée à : $deja | General administration, already given to: $deja |
| Qui administre tout Canevif ? Ouvrir $(Origine-De $cote), y créer votre compte si besoin, puis taper ici son adresse e-mail. | Who administers the whole of Canevif? Open $(Origine-De $cote), create your account there if needed, then type its e-mail address here. |
| Cette personne voit tous les comptes et tous les espaces, mais aucun tableau. Réponse vide : plus tard. | This person sees every account and every workspace, but no board. Empty answer: later. |
| $(Read-Host 'Adresse e-mail') | $(Read-Host 'E-mail address') |
| Personne n'a été désigné. Pour le faire : $(Commande '-Administrer') | No one was named. To do it: $(Commande '-Admin') |
| Administration générale confiée à : $reponse | General administration given to: $reponse |
| Recharger la page : « Administration générale » apparaît dans la colonne de gauche de l'accueil. | Reload the page: "General administration" appears in the left column of the home page. |
| Canevif est installé, mais personne n'a été désigné. Créer le compte, puis : $(Commande '-Administrer') | Canevif is installed, but no one was named. Create the account, then: $(Commande '-Admin') |
| Le nom du réseau doit être celui de ce PC ou son adresse, sans https:// ni port. Un nom avec un accent ou « _ » ne convient pas : donner alors l'adresse IPv4 de ce PC, que « ipconfig » affiche, par exemple -Reseau 192.168.1.20. | The network name must be the name of this PC or its address, without https:// or a port. A name with an accent or "_" does not work: give the IPv4 address of this PC instead, which "ipconfig" shows, for example -Network 192.168.1.20. |
| $demande n'est pas une adresse IPv4 : quatre nombres de 0 à 255, comme 192.168.1.20. Rien n'a changé. | $demande is not an IPv4 address: four numbers from 0 to 255, like 192.168.1.20. Nothing changed. |
| Le port doit être compris entre 1024 et 65535. | The port must be between 1024 and 65535. |
| À LIRE : la version $($etat.actuelle -replace '-\d{8}-\d{6}-\d+$', '') est en service depuis un retour. Changer ce réglage d'ici remet aussi la version $version. Pour garder l'autre, lancer la même commande depuis son propre dossier. | READ THIS: version $($etat.actuelle -replace '-\d{8}-\d{6}-\d+$', '') has been running since a rollback. Changing this setting from here also brings back version $version. To keep the other one, run the same command from its own folder. |
| Taper OUI pour mettre la version $version avec ce réglage | Type YES to install version $version with this setting |
| Canevif a déjà servi sur ce PC, mais le volume de ses données, « ${projet}_postgres-data », n'est pas dans ce Docker. Rien n'a été fait. Si Docker en montre un autre, y revenir : « docker context ls ». Si les données ont vraiment été effacées, renommer le dossier $racine, puis relancer : Canevif s'installera sur une base vide, et -Restaurer pourra y remettre une copie de son sous-dossier « copies ». | Canevif has already run on this PC, but the volume of its data, '${projet}_postgres-data', is not in this Docker. Nothing was done. If Docker shows another one, go back to it: 'docker context ls'. If the data was really erased, rename the folder $racine, then run this again: Canevif will install with an empty database, and -Restore can put back a copy from its 'copies' subfolder. |
| Le fichier $($montage.source), dont Canevif se sert, est introuvable. Le remettre à sa place, puis recommencer$(if ($montage.target -eq '/run/secrets/canevif-ai-key') { ', ou retirer l''IA avec -SansIa' }). | The file $($montage.source), which Canevif uses, was not found. Put it back, then try again$(if ($montage.target -eq '/run/secrets/canevif-ai-key') { ', or remove AI with -NoAi' }). |
| À LIRE : cette version range ses données dans PostgreSQL. Une base existe déjà sur ce PC, sans doute d'un essai interrompu : elle reprend. | READ THIS: this version keeps its data in PostgreSQL. A database already exists on this PC, probably from an interrupted attempt: it is used again. |
| À LIRE : cette version range ses données dans PostgreSQL et part d'une base VIDE. | READ THIS: this version keeps its data in PostgreSQL and starts with an EMPTY database. |
| Vos comptes et vos tableaux d'aujourd'hui n'y seront pas : il faudra recréer un compte. Pour emporter un tableau, l'exporter d'abord. | Your current accounts and boards will not be in it: you will have to create an account again. To take a board with you, export it first. |
| Ils restent entiers sur ce PC, dans le volume « $ancienVolume », et « canevif.ps1 -Retour -AvantPostgreSQL » y ramène. | They stay whole on this PC, in the volume '$ancienVolume', and 'canevif.ps1 -Rollback -BeforePostgreSQL' goes back to them. |
| Taper OUI pour installer | Type YES to install |
| Taper OUI pour installer sur une base vide | Type YES to install with an empty database |
| Une base PostgreSQL de Canevif existe déjà sur ce PC : elle reprend. Vos réglages (réseau, inscription, IA) sont à redonner. | A PostgreSQL database of Canevif already exists on this PC: it is used again. Your settings (network, registration, AI) have to be given again. |
| Préparation de PostgreSQL. La première fois, son image se télécharge… | Preparing PostgreSQL. The first time, its image is downloaded... |
| L'image de PostgreSQL n'a pas pu être téléchargée. Rien n'a changé. Vérifier l'accès à Internet, puis recommencer. | The PostgreSQL image could not be downloaded. Nothing changed. Check your Internet access, then try again. |
| La première installation a été coupée pendant la création de sa base, qui ne démarre pas. Canevif ne s'en est jamais servi. Rien n'a été effacé. Pour la refaire, dans ce même Docker : « docker compose --project-name $projet down », « docker volume rm ${projet}_postgres-data », puis relancer. | The first installation was interrupted while creating its database, which does not start. Canevif never used it. Nothing was erased. To start over, in this same Docker: 'docker compose --project-name $projet down', 'docker volume rm ${projet}_postgres-data', then run this again. |
| Arrêt de la version en place… | Stopping the current version... |
| Démarrage de la nouvelle version… | Starting the new version... |
| Canevif $version est prêt : $origine | Canevif $version is ready: $origine |
| Le navigateur avertit que le certificat est inconnu : il a été fabriqué sur ce PC. Choisir « Avancé », puis continuer. | The browser warns that the certificate is unknown: it was made on this PC. Choose "Advanced", then continue. |
| L'adresse a changé : se reconnecter, et renvoyer les liens déjà donnés. | The address has changed: sign in again, and send the links you already gave once more. |
| Les PC de votre réseau peuvent ouvrir cette adresse, si le pare-feu de Windows laisse passer le port $($place.port). | The PCs of your network can open this address, if the Windows firewall lets port $($place.port) through. |
| Quiconque l'ouvre peut y créer un compte. Pour l'empêcher : $(Commande '-Inscription fermee') | Anyone who opens it can create an account. To prevent this: $(Commande '-Registration closed') |
| Canevif n'écoute que sur ce PC. Si cette adresse ne s'ouvre pas : $(Commande "-Reseau $($place.hote)"), ou -Reseau localhost. | Canevif only listens on this PC. If this address does not open: $(Commande "-Network $($place.hote)"), or -Network localhost. |
| ATTENTION : l'inscription est fermée et cette base n'a aucun compte : personne ne peut entrer. L'ouvrir le temps de créer le vôtre : $(Commande '-Inscription ouverte') | WARNING: registration is closed and this database has no account: no one can sign in. Open it while you create yours: $(Commande '-Registration open') |
| Canevif ne s'ouvre que sur ce PC pour l'instant. Une fois la personne qui administre désignée, l'ouvrir au réseau : $(Commande "-Reseau $promis") | For now, Canevif only opens on this PC. Once the administrator is named, open it to the network: $(Commande "-Network $promis") |
| Une mise à jour a été interrompue. Relancer d'abord canevif.ps1 sans option. | An update was interrupted. First run canevif.ps1 again without options. |
| La version d'avant PostgreSQL est déjà en service. | The version from before PostgreSQL is already running. |
| Aucune version d'avant n'est gardée sur ce PC. | No previous version is kept on this PC. |
| Le volume des données, « ${projet}_postgres-data », n'est pas dans ce Docker : effacé, ou « docker context ls » en montre un autre. Un retour partirait d'une base vide : rien n'a été fait. | The data volume, '${projet}_postgres-data', is not in this Docker: erased, or 'docker context ls' shows another one. A rollback would start with an empty database: nothing was done. |
| L'image de la version d'avant n'est plus dans Docker. La réinstaller depuis son propre ZIP. | The image of the previous version is no longer in Docker. Install it again from its own ZIP. |
| La version d'avant s'ouvre à tout le réseau, pas celle-ci. Pour l'accepter, ajouter -Rouvrir à la même commande. | The previous version opens to the whole network, this one does not. To accept this, add -Reopen to the same command. |
| La version d'avant laisse chacun créer un compte, pas celle-ci. Pour l'accepter, ajouter -Rouvrir à la même commande. | The previous version lets anyone create an account, this one does not. To accept this, add -Reopen to the same command. |
| Ces réglages reprendraient leur valeur d'avant : $($changes -join ', '). Pour l'accepter, ajouter -Rouvrir à la même commande. | These settings would go back to their previous value: $($changes -join ', '). To accept this, add -Reopen to the same command. |
| À LIRE : la version d'avant ne connaît pas PostgreSQL. Elle rouvre vos données telles que vous les aviez quittées. | READ THIS: the former version does not know PostgreSQL. It opens your data as you left it. |
| Ce qui a été fait depuis n'y sera pas : cela reste dans PostgreSQL, et canevif.ps1 -Retour y ramène. | What was done since will not be in it: that stays in PostgreSQL, and canevif.ps1 -Rollback goes back to it. |
| Taper OUI pour revenir à la version d'avant | Type YES to go back to the former version |
| Les données PostgreSQL reprennent là où vous les aviez quittées ; celles d'aujourd'hui restent dans l'ancienne version. | The PostgreSQL data resumes where you left it; the current data stays in the former version. |
| Version d'avant relancée : $(Origine-De $etat.actuelle) | Previous version started again: $(Origine-De $etat.actuelle) |
| Elle se sert de l'ancien serveur HTTPS, Caddy, qui a une faille connue : un programme qui atteint ce port peut fortement ralentir ce PC. Ne pas y rester plus que nécessaire. | It uses the former HTTPS server, Caddy, which has a known flaw: a program that reaches this port can slow this PC down a lot. Do not stay on it longer than needed. |
| Pour revenir à la version que vous venez de quitter : $(Commande '-Retour') | To go back to the version you have just left: $(Commande '-Rollback') |
| Donner le dossier d'une copie, avec son fichier canevif-….dump. Vos copies sont dans $copies. Rien n'a changé. | Give the folder of a copy, with its canevif-....dump file. Your copies are in $copies. Nothing changed. |
| S'il manque de la place, en libérer d'abord. Relancer la même commande, ou, pour garder les données d'avant, donner à -Restaurer le dossier « canevif-avant-restauration-… » le plus récent de $copies. | If disk space is short, free some first. Run the same command again or, to keep the former data, give -Restore the most recent 'canevif-avant-restauration-...' folder of $copies. |
| À LIRE : vos comptes et vos tableaux reviennent à la date de cette copie, $($trouvees[0].Name) (heure UTC). Ce qui a été fait depuis n'y sera pas. | READ THIS: your accounts and boards go back to the date of this copy, $($trouvees[0].Name) (UTC time). What was done since will not be in it. |
| Un droit retiré depuis cette copie revient, et un mot de passe changé depuis reprend sa valeur d'avant : les relire ensuite. Chacun se reconnectera, et les liens visiteurs, invitations et jetons seront à recréer. | Access removed since this copy comes back, and a password changed since goes back to its former value: review them afterwards. Everyone will sign in again, and visitor links, invitations and tokens will have to be created again. |
| Taper OUI pour remettre cette copie | Type YES to restore this copy |
| Vérification de la copie… | Checking the copy... |
| Elle ne vient pas de Canevif. | It does not come from Canevif. |
| Cette copie ne peut pas être remise : elle est abîmée, ou la place manque. La base n'a pas changé. $(if (-not $ouverte) { "Canevif reste arrêté, comme la fois d'avant. $suite " } elseif (-not (En-Service)) { "Canevif est arrêté ; pour le relancer : $(Commande '') " })$raison | This copy cannot be restored: it is damaged, or disk space is short. The database did not change. $(if (-not $ouverte) { "Canevif stays stopped, as it was last time. $suite " } elseif (-not (En-Service)) { "Canevif is stopped; to start it again: $(Commande '') " })$raison |
| La copie n'a pas été remise, ou pas entièrement. Canevif est arrêté, et rien n'est effacé. $suite $raison | The copy was not restored, or not entirely. Canevif is stopped, and nothing is erased. $suite $raison |
| Canevif ne démarre pas sur cette copie : la base d'avant revient… | Canevif does not start on this copy: going back to the former database... |
| Le nom de la base d'avant est inconnu. | The name of the former database is unknown. |
| Ni la copie ni la base d'avant ne servent : Canevif est arrêté, et rien n'est effacé. $reponse Relancer -Restaurer avec le dossier « canevif-avant-restauration-… » le plus récent de $copies. $($_.Exception.Message) Au départ : $raison | Neither the copy nor the former database is running: Canevif is stopped, and nothing is erased. $reponse Run -Restore again with the most recent 'canevif-avant-restauration-...' folder of $copies. $($_.Exception.Message) First error: $raison |
| La copie n'a pas été remise ; Canevif sert de nouveau vos données d'avant. $raison | The copy was not restored; Canevif is running again on your former data. $raison |
| (?m)^(Fermés : .+)$ | (?m)^((?:Closed\|Fermés ): .+)$ |
| Copie remise. Canevif sert : $(Origine-De $cote) | Copy restored. Canevif is running: $(Origine-De $cote) |
| La base d'avant reste aussi dans PostgreSQL, sous le nom $($Matches[1]). | The former database also stays in PostgreSQL, under the name $($Matches[1]). |
| La version d'avant ne lit plus la base. La copie $($etat.archive), prise avant l'essai, peut la remplacer ; ce qui a été écrit depuis n'y sera pas. Chacun se reconnectera, et les liens visiteurs, invitations et jetons seront à recréer. | The previous version can no longer read the database. The copy $($etat.archive), taken before the attempt, can replace it; what was written since will not be in it. Everyone will sign in again, and visitor links, invitations and tokens will have to be created again. |
| $(Read-Host 'Taper OUI pour remettre cette copie') | $(Read-Host 'Type YES to restore this copy') |
| La copie n'a pas été remise : Canevif reste arrêté. | The copy was not restored: Canevif stays stopped. |
| La base a changé pendant l'essai : la copie d'avant la remplace. Ses sessions, liens visiteurs, invitations et jetons se ferment… | The database changed during the attempt: the earlier copy replaces it. Its sessions, visitor links, invitations and tokens are being closed... |
| L'autre base reste dans PostgreSQL, sous le nom $($Matches[1]). | The other database stays in PostgreSQL, under the name $($Matches[1]). |
| Le volume des données, « ${projet}_postgres-data », n'est pas dans ce Docker : aucune version n'est ouverte sur une base vide à sa place. | The data volume, '${projet}_postgres-data', is not in this Docker: no version is opened on an empty database in its place. |
| Canevif reste arrêté. | Canevif stays stopped. |
| de cette version de Canevif | de cette version de Canevif\|of this version of Canevif |
| C'est fait : la version d'avant sert de nouveau, avec ses données. | Done: the previous version is running again, with its data. |
| Rien n'est en service. Corriger ce que dit la ligne ARRÊT, puis relancer la même commande. | Nothing is running. Fix what the STOPPED line says, then run the same command again. |
| Une autre commande canevif.ps1 est en cours sur ce PC. La terminer d'abord. | Another canevif.ps1 command is running on this PC. Let it finish first. |
| Canevif n'est pas installé sur ce PC. L'installer d'abord. | Canevif is not installed on this PC. Install it first. |
| Une mise à jour ou un retour a été interrompu. Relancer d'abord la même commande. | An update or a rollback was interrupted. First run that same command again. |
| L'ancienne version est en service : employer son propre canevif.ps1. | The former version is running: use its own canevif.ps1. |
| Le volume des données, « ${projet}_postgres-data », n'est pas dans ce Docker : effacé, ou « docker context ls » en montre un autre. Rien n'a été fait. Relancer sans option pour repartir d'une base vide. | The data volume, '${projet}_postgres-data', is not in this Docker: erased, or 'docker context ls' shows another one. Nothing was done. Run this again without options to start with an empty database. |
| Canevif n'est pas installé sur ce PC. L'installer d'abord, sans option. | Canevif is not installed on this PC. Install it first, without options. |
| L'ancienne version est en service. Relancer canevif.ps1 sans option : il explique ce que deviennent vos données. | The former version is running. Run canevif.ps1 again without options: it explains what happens to your data. |
| Une mise à jour ou un retour a été interrompu. Relancer canevif.ps1 sans option, depuis le dossier de la version voulue. | An update or a rollback was interrupted. Run canevif.ps1 again without options, from the folder of the version you want. |
| ARRÊT : $($_.Exception.Message) | STOPPED: $($_.Exception.Message) |
| Remise en place de l'installation d'avant… | Putting the previous installation back... |
| La remise en place a échoué : $($_.Exception.Message) | Putting it back failed: $($_.Exception.Message) |
| Vos données restent dans les volumes Docker, et leurs copies dans | Your data stays in the Docker volumes, and its copies in |
| . Relancer la même commande. | . Run the same command again. |

## canevif-kubernetes.ps1

| Before | Now |
|---|---|
| ARRÊT : ancien-nom.ps1 manque. Décompresser de nouveau tout le ZIP. | STOPPED: ancien-nom.ps1 is missing. Unpack the whole ZIP again. |
| ARRÊT : mise-a-jour.ps1 manque. Décompresser de nouveau tout le ZIP. | STOPPED: mise-a-jour.ps1 is missing. Unpack the whole ZIP again. |
| Windows refuse encore l'accès à un fichier qui vient d'être écrit, le plus souvent tenu par l'antivirus. Nouvel essai, pendant $secondes secondes au plus… | Windows still refuses access to a file that was just written, most often because the antivirus holds it. Trying again, for $secondes seconds at most... |
| $programme a échoué : $texte | $programme failed: $texte |
| $programme est introuvable. Installer ou démarrer Docker Desktop, rouvrir PowerShell, puis recommencer. | $programme was not found. Install or start Docker Desktop, open PowerShell again, then try again. |
| kubectl ne connaît pas le cluster « $Contexte ». Dans Docker Desktop : Settings, Kubernetes, « Enable Kubernetes », puis recommencer. | kubectl does not know the cluster '$Contexte'. In Docker Desktop: Settings, Kubernetes, 'Enable Kubernetes', then try again. |
| Ce cluster n'est pas celui de Docker Desktop sur ce PC : « $Contexte », $serveur. Rien n'a été fait. Pour y installer Canevif en connaissance de cause, ajouter -Contexte $Contexte -AutreCluster. | This cluster is not the one of Docker Desktop on this PC: '$Contexte', $serveur. Nothing was done. To install Canevif there on purpose, add -Context $Contexte -OtherCluster. |
| Kubernetes ne répond pas. Attendre que Docker Desktop l'annonce prêt, puis recommencer. | Kubernetes does not answer. Wait until Docker Desktop says it is ready, then try again. |
| Docker mène à un autre ordinateur : $moteur. Rien n'a été fait. Revenir à celui de ce PC, par exemple « docker context use desktop-linux », puis recommencer. | Docker leads to another computer: $moteur. Nothing was done. Go back to the one of this PC, for example 'docker context use desktop-linux', then try again. |
| Ce cluster ne dit pas qui il est. Rien n'a été fait. | This cluster does not say which one it is. Nothing was done. |
| Le fichier $fichierEtat est illisible. Le renommer, puis relancer la même commande : vos données sont ailleurs, dans le cluster. | The file $fichierEtat cannot be read. Rename it, then run the same command again: your data is elsewhere, in the cluster. |
| Le fichier $fichierEtat est abîmé. | The file $fichierEtat is damaged. |
| Windows refuse l'accès à $fichierEtat, le plus souvent tenu par l'antivirus ou par une synchronisation. Vos données sont ailleurs. Attendre quelques minutes, puis relancer la même commande. $($_.Exception.Message) | Windows refuses access to $fichierEtat, most often because the antivirus or a synchronization holds it. Your data is elsewhere. Wait a few minutes, then run the same command again. $($_.Exception.Message) |
| Le dossier du ZIP est incomplet. Le décompresser de nouveau. | The ZIP folder is incomplete. Unpack it again. |
| Le fichier $nom a changé. Télécharger de nouveau le ZIP. | The file $nom has changed. Download the ZIP again. |
| L'image chargée n'est pas celle de $commit. | The loaded image is not the one of $commit. |
| Le cluster ne voit pas l'image de ce PC : elle est copiée dans ses nœuds… | The cluster does not see the image of this PC: copying it to its nodes... |
| Le nœud $noeud n'accepte pas l'image. Dans Docker Desktop, Settings, Kubernetes, choisir « kubeadm », puis recommencer. Ce changement recrée le cluster et efface ce qu'il contient. | The node $noeud does not accept the image. In Docker Desktop, Settings, Kubernetes, choose 'kubeadm', then try again. This change recreates the cluster and erases what it contains. |
| Le schéma de la base n'a pas pu être préparé : les pods n'ont pas changé. $(Kube @('-n', $espace, 'logs', "job/$famille-schema", '--tail=8') -Tolerer) | The database schema could not be prepared: the pods did not change. $(Kube @('-n', $espace, 'logs', "job/$famille-schema", '--tail=8') -Tolerer) |
| Quelqu'un a demandé l'effacement du volume « $famille-postgres » : il disparaîtra dès que sa base s'arrêtera. Rien n'a été fait, et ne rien arrêter. Copier d'abord les données sur ce PC, avec ces deux commandes : « kubectl --context $Contexte -n $espace exec $pod -c postgres -- pg_dump --format=custom --no-owner --no-privileges --file=/var/lib/pgsql/data/canevif.dump canevif », puis « kubectl --context $Contexte -n $espace cp -c postgres ${pod}:/var/lib/pgsql/data/canevif.dump canevif.dump ». | Someone asked to erase the volume '$famille-postgres': it will disappear as soon as its database stops. Nothing was done; do not stop anything. First copy the data to this PC with these two commands: 'kubectl --context $Contexte -n $espace exec $pod -c postgres -- pg_dump --format=custom --no-owner --no-privileges --file=/var/lib/pgsql/data/canevif.dump canevif', then 'kubectl --context $Contexte -n $espace cp -c postgres ${pod}:/var/lib/pgsql/data/canevif.dump canevif.dump'. |
| Les données d'aujourd'hui sont notées dans le volume « $notee-postgres », qui n'est plus dans l'espace « $espace ». Un autre, « $($presents[0])-postgres », y est, peut-être plus ancien. Rien n'a été fait. Pour l'employer en connaissance de cause : kubectl --context $Contexte annotate namespace $espace canevif/donnees=$($presents[0]) --overwrite | The current data is recorded in the volume '$notee-postgres', which is no longer in the namespace '$espace'. Another one, '$($presents[0])-postgres', is there, and may be older. Nothing was done. To use it on purpose: kubectl --context $Contexte annotate namespace $espace canevif/donnees=$($presents[0]) --overwrite |
| Deux bases sont dans l'espace « $espace », et rien ne dit laquelle est celle d'aujourd'hui : « $ancienNom-postgres » et « $nouveauNom-postgres ». Rien n'a été fait. Choisir : kubectl --context $Contexte annotate namespace $espace canevif/donnees=$nouveauNom | Two databases are in the namespace '$espace', and nothing says which one is current: '$ancienNom-postgres' and '$nouveauNom-postgres'. Nothing was done. Choose: kubectl --context $Contexte annotate namespace $espace canevif/donnees=$nouveauNom |
| ATTENTION : un retour a été coupé pendant que la version d'avant démarrait. Elle a pu servir depuis, et il existe deux jeux de données : | WARNING: a rollback was interrupted while the previous version was starting. It may have run since, and there are two sets of data: |
| ANCIENNE : celles d'avant la mise à jour, avec ce qui a été fait depuis ce retour, dans le volume « $essayee-postgres ». Un accès retiré entre la mise à jour et ce retour y marche encore. | OLD: the one from before the update, with what was done since that rollback, in the volume '$essayee-postgres'. Access removed between the update and that rollback still works in it. |
| NOUVELLE : celles de la mise à jour, jusqu'à ce retour, dans le volume « $laissee-postgres ». Un accès retiré depuis ce retour y marche encore. | NEW: the one of the update, up to that rollback, in the volume '$laissee-postgres'. Access removed since that rollback still works in it. |
| Dans le doute, ne rien répondre, et ouvrir Canevif pour regarder. Rien ne sera effacé : l'autre jeu reste dans son volume, ou y est mis de côté dans un dossier « .avant-… ». | If in doubt, answer nothing, and open Canevif to look. Nothing will be erased: the other set stays in its volume, or is set aside there in a ".avant-..." folder. |
| Taper ANCIENNE ou NOUVELLE | Type OLD or NEW |
| La base « $essayee-postgres » ne répond pas : ses données ne peuvent pas être choisies. Rien n'a changé : attendre et relancer la même commande, ou y répondre NOUVELLE. | The database '$essayee-postgres' does not answer: its data cannot be chosen. Nothing changed: wait and run the same command again, or answer NEW to it. |
| Rien n'a changé : relancer la même commande pour choisir. | Nothing changed: run the same command again to choose. |
| Le processeur de ce cluster est trop ancien pour cette version : PostgreSQL 16.16 demande AVX2 (x86-64-v3 : Intel Core depuis 2013, AMD depuis 2015). La version en place n'a pas été touchée. | The processor of this cluster is too old for this version: PostgreSQL 16.16 needs AVX2 (x86-64-v3: Intel Core since 2013, AMD since 2015). The current version was not touched. |
| PostgreSQL ne se lance pas dans ce cluster$(if ($raison -and $raison -ne '0') { " : $raison" }). La version en place n'a pas été touchée. Vérifier l'accès à Internet, puis recommencer. $journal | PostgreSQL does not start in this cluster$(if ($raison -and $raison -ne '0') { ": $raison" }). The current version was not touched. Check your Internet access, then try again. $journal |
| if [ ! -e /de/.copie-en-cours ] && [ -s /de/userdata/PG_VERSION ] && [ -s /de/userdata/global/pg_control ]; then exit 0; fi; echo volume incomplet; exit 1 | if [ ! -e /de/.copie-en-cours ] && [ -s /de/userdata/PG_VERSION ] && [ -s /de/userdata/global/pg_control ]; then exit 0; fi; echo incomplete volume; exit 1 |
| volume incomplet | incomplete volume |
| Le volume $volume n'a pas pu être contrôlé. $($essai.journal) | The volume $volume could not be checked. $($essai.journal) |
| Les données changent de nom : Canevif s'arrête le temps de les copier. Une fois fait, chacun se reconnecte. | The data changes name: Canevif stops while it is copied. Once done, everyone signs in again. |
| Un changement de version avait été coupé. Les données reprises sont celles du volume « $famille-postgres » ; si l'autre version a répondu un instant, ce qui y a été écrit est dans « $autre-postgres ». | A change of version had been interrupted. The data used is the one of the volume '$famille-postgres'; if the other version answered for a moment, what was written in it is in '$autre-postgres'. |
| PostgreSQL ne répond pas : les sessions n'ont pas pu être fermées. Relancer la même commande dans une minute. | PostgreSQL does not answer: the sessions could not be closed. Run the same command again in a minute. |
| Le volume « $autre-postgres », d'où viennent les données, n'est plus là. Rien n'a été copié. | The volume '$autre-postgres', which the data comes from, is gone. Nothing was copied. |
| Le volume $source n'a pas pu être copié. $($essai.journal) | The volume $source could not be copied. $($essai.journal) |
| Copie faite et comparée. Les volumes d'avant, « $autre-… », restent dans le cluster. | Copied and compared. The former volumes, '$autre-...', stay in the cluster. |
| Des programmes ne s'arrêtent pas : $($noms -join ', '). | Some programs do not stop: $($noms -join ', '). |
| ; sans option, elle relance la version $(Version-De $ratee) sur ces données | ; without options, it starts version $(Version-De $ratee) again on this data |
| Rien n'est effacé : les données d'aujourd'hui sont dans le volume « $famille-postgres ». La même commande avec -Retour essaie de nouveau de revenir$relancer. | Nothing is erased: the current data is in the volume '$famille-postgres'. The same command with -Rollback tries to go back again$relancer. |
| La base a changé depuis la copie : ce qui y a été écrit est repris. | The database changed since the copy: what was written in it is kept. |
| La base a pu changer depuis la copie : ses données sont reprises. | The database may have changed since the copy: its data is used. |
| arretee proprement | not shut down cleanly |
| $_ Rien n'est effacé : les données d'aujourd'hui sont dans le volume « $(Donnees-Chez)-postgres ». Relancer avec -Retour. | $_ Nothing is erased: the current data is in the volume '$(Donnees-Chez)-postgres'. Run this again with -Rollback. |
| La base s'est mal arrêtée : elle est relancée pour se réparer… | The database did not stop cleanly: starting it again so that it repairs itself... |
| Canevif est arrêté : la base de la version $(Version-De $ratee) ne peut pas être reprise, et celle d'avant, dans le volume « $avant-postgres », est incomplète, sans doute par une copie coupée. Ce que ce volume contenait est dans son dossier « .avant-… » le plus récent. $retrouver | Canevif is stopped: the database of version $(Version-De $ratee) cannot be used, and the former one, in the volume '$avant-postgres', is incomplete, probably after an interrupted copy. What that volume contained is in its most recent '.avant-...' folder. $retrouver |
| ATTENTION : la base de la version qui ne démarre pas s'est mal arrêtée, et ne s'est pas réparée en dix minutes. Ses données ne peuvent pas être reprises. | WARNING: the database of the version that does not start did not stop cleanly, and did not repair itself in ten minutes. Its data cannot be used. |
| Elle a répondu un moment : des données ont pu y être écrites, et manqueraient. | It answered for a while: data may have been written in it, and would be missing. |
| ATTENTION : la base de la version qui ne démarre pas ne répond plus. On ne peut ni savoir si quelqu'un y a écrit, ni reprendre ses données. | WARNING: the database of the version that does not start no longer answers. There is no way to know whether someone wrote in it, nor to use its data. |
| Revenir quand même aux données d'avant la copie : ce qui a été écrit depuis y manquera, et un accès retiré depuis (membre, lien, jeton, mot de passe) y marchera de nouveau. | Go back anyway to the data from before the copy: what was written since will be missing, and access removed since (member, link, token, password) will work again. |
| Rien ne sera effacé : ces écritures sont dans le volume « $famille-postgres », et la prochaine mise à jour les y mettra de côté, dans un dossier « .avant-… ». | Nothing will be erased: what was written is in the volume '$famille-postgres', and the next update will set it aside there, in a '.avant-...' folder. |
| Taper OUI pour revenir ainsi | Type YES to go back this way |
| Canevif est arrêté. $retrouver | Canevif is stopped. $retrouver |
| Des programmes de cette version peuvent rester : la commande suivante les retirera. $_ | Programs of that version may remain: the next command will remove them. $_ |
| Canevif est arrêté : la version $(Version-De $bonne) ne démarre pas non plus. $retrouver Si elle a répondu un instant, ce qui y a été écrit est dans le volume « $avant-postgres ».$reste $raison | Canevif is stopped: version $(Version-De $bonne) does not start either. $retrouver If it answered for a moment, what was written in it is in the volume '$avant-postgres'.$reste $raison |
| $($pod.metadata.name) n'a pas de place dans le cluster : $(Champ $condition 'message') | $($pod.metadata.name) has no room in the cluster: $(Champ $condition 'message') |
| Canevif ne démarre pas. $attente $journal | Canevif does not start. $attente $journal |
| Le dossier de la version $nom est abîmé. | The folder of version $nom is damaged. |
| La démonstration demande plusieurs pods : ajouter -PlusieursPods. | The demonstration needs several pods: add -MultiplePods. |
| Installer d'abord : la même commande, sans -Demonstration. | Install first: the same command, without -Demo. |
| Il faut deux pods prêts, il y en a $($noms.Count). Attendre une minute, puis recommencer. | Two ready pods are needed, there are $($noms.Count). Wait a minute, then try again. |
| $($noms.Count) pods servent la même base : $($noms -join ', '). | $($noms.Count) pods serve the same database: $($noms -join ', '). |
| 1. Ouvrir un même tableau dans deux fenêtres : https://localhost:$(Port-De $etat.actuelle). Écrire dans l'une, lire dans l'autre. | 1. Open the same board in two windows: https://localhost:$(Port-De $etat.actuelle). Write in one, read in the other. |
| Entrée pour arrêter net un pod, sans le prévenir | Press Enter to stop a pod at once, without warning it |
| Aucun tableau n'est ouvert : la coupure ne se verra pas. | No board is open: the interruption will not show. |
| 2. $vise est arrêté. Continuer d'écrire : la page peut dire qu'elle se reconnecte, le plus souvent moins de dix secondes, puis tout s'enregistre. Rien n'est à recharger. | 2. $vise is stopped. Keep writing: the page may say that it is reconnecting, most often for less than ten seconds, then everything is saved. Nothing needs reloading. |
| Un autre a pris sa place : $(@(Pods-Prets $famille) -join ', '). | Another one took its place: $(@(Pods-Prets $famille) -join ', '). |
| Entrée pour remplacer tous les pods un par un, comme le fait une mise à jour | Press Enter to replace every pod one by one, as an update does |
| 3. Continuer d'écrire. Cela prend deux à trois minutes… | 3. Keep writing. This takes two to three minutes... |
| Fini. Tous les pods sont neufs : $(@(Pods-Prets $famille) -join ', '). | Done. Every pod is new: $(@(Pods-Prets $famille) -join ', '). |
| Vérifier que tout ce qui a été écrit est là, une seule fois. Une vraie mise à jour se fait en lançant le script du ZIP suivant avec -PlusieursPods. | Check that everything you wrote is there, once only. A real update is done by running the script of the next ZIP with -MultiplePods. |
| Canevif est prêt : https://localhost:$port | Canevif is ready: https://localhost:$port |
| Le navigateur avertit que le certificat est inconnu : il a été fabriqué sur ce PC. Choisir « Avancé », puis continuer. | The browser warns that the certificate is unknown: it was made on this PC. Choose "Advanced", then continue. |
| ATTENTION : ce port répond aussi sur $($ouvertes -join ', '). D'autres postes du réseau peuvent donc ouvrir Canevif et s'y créer un compte, sauf si le pare-feu Windows les arrête. Sur un réseau partagé, y fermer le port $port. | WARNING: this port also answers on $($ouvertes -join ', '). Other computers of the network can therefore open Canevif and create an account there, unless the Windows firewall stops them. On a shared network, close port $port there. |
| Canevif tourne, mais Docker Desktop n'ouvre pas le port $port. L'ouvrir ainsi, et garder cette fenêtre ouverte : | Canevif is running, but Docker Desktop does not open port $port. Open it this way, and keep this window open: |
| puis aller à https://localhost:$port | then go to https://localhost:$port |
| Sauvegarde de la base… | Backing up the database... |
| La sauvegarde a échoué, rien n'a changé. $journal | The backup failed, nothing changed. $journal |
| Un Canevif que ce script n'a pas installé est dans l'espace « $espace » de ce cluster. Rien n'a été fait. | A Canevif that this script did not install is in the namespace '$espace' of this cluster. Nothing was done. |
| La version installée dans l'espace « $espace » est inconnue : $images. Rien n'a été fait. | The version installed in the namespace '$espace' is unknown: $images. Nothing was done. |
| Canevif n'est pas installé dans ce cluster. L'installer d'abord, sans -MettreAJour. | Canevif is not installed in this cluster. Install it first, without -Update. |
| Kubernetes à plusieurs pods, $($_.version) | Kubernetes with several pods, $($_.version) |
| Kubernetes à un pod, $($_.version) | Kubernetes with one pod, $($_.version) |
| Le port doit être compris entre 1024 et 65535. | The port must be between 1024 and 65535. |
| ATTENTION : Canevif a déjà servi dans ce cluster, mais ses données n'y sont plus : l'espace « $espace » ou ses volumes ont été effacés, sauvegardes comprises. Continuer part d'une base VIDE. | WARNING: Canevif has already run in this cluster, but its data is no longer there: the namespace '$espace' or its volumes were erased, backups included. Continuing starts with an EMPTY database. |
| $(Read-Host 'Taper OUI pour installer sur une base vide') | $(Read-Host 'Type YES to install with an empty database') |
| Rien n'a été changé. | Nothing was changed. |
| Le port $choisi est déjà pris, sans doute par l'installation de canevif.ps1. Rien n'a été fait. Choisir un autre port : ajouter -Port $($choisi + 1). | Port $choisi is already in use, probably by the installation of canevif.ps1. Nothing was done. Choose another port: add -Port $($choisi + 1). |
| Vérification et chargement de Canevif… | Checking and loading Canevif... |
| ATTENTION : la base ne répond pas. Rien ne dit si elle a déjà servi, et elle ne peut pas être sauvegardée. Si c'est une première installation coupée, continuer la termine. | WARNING: the database does not answer. Nothing says whether it was ever used, and it cannot be backed up. If this is a first installation that was interrupted, continuing finishes it. |
| $(Read-Host 'Taper OUI pour continuer sans sauvegarde') | $(Read-Host 'Type YES to continue without a backup') |
| Ce Canevif a ses propres données et part d'une base vide. Les autres installations de ce PC gardent les leurs. | This Canevif has its own data and starts with an empty database. The other installations of this PC keep theirs. |
| Préparation de PostgreSQL. La première fois, son image se télécharge… | Preparing PostgreSQL. The first time, its image is downloaded... |
| Installation : cela peut prendre quelques minutes… | Installing: this can take a few minutes... |
| Cette version ne démarre pas : retour à celle d'avant… | This version does not start: going back to the previous one... |
| $_ Au départ : $raison | $_ First error: $raison |
| La version d'avant sert de nouveau, avec ses données. $raison | The previous version is running again, with its data. $raison |
| Y créer votre compte, puis lui confier l'administration générale : | Create your account there, then give it the general administration: |
| powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1$option -Administrateur VOTRE-ADRESSE | powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1$option -Admin YOUR-ADDRESS |
| Puis la démonstration pas à pas : la même commande, avec -PlusieursPods -Demonstration. | Then the step-by-step demonstration: the same command, with -MultiplePods -Demo. |
| Aucune version d'avant n'est gardée sur ce PC. | No previous version is kept on this PC. |
| L'image $sienne n'est plus ni dans Docker, ni dans le cluster. Rien n'a changé. Pour revenir à cette version, lancer le canevif-kubernetes.ps1 de son propre dossier. | The image $sienne is no longer in Docker, nor in the cluster. Nothing changed. To go back to that version, run the canevif-kubernetes.ps1 of its own folder. |
| La version d'avant ne démarre pas : celle d'aujourd'hui est remise… | The previous version does not start: putting the current one back... |
| Canevif est arrêté, et rien n'est effacé. Relancer avec -Retour. $raison | Canevif is stopped, and nothing is erased. Run this again with -Rollback. $raison |
| Rien n'a changé. $raison | Nothing changed. $raison |
| Version d'avant relancée, avec les données d'aujourd'hui. | Previous version started again, with the current data. |
| Canevif n'est pas installé dans ce cluster : rien à retirer. | Canevif is not installed in this cluster: nothing to remove. |
| Canevif est retiré du cluster. Ses données et ses mots de passe y restent : relancer le script sans option les reprend. | Canevif is removed from the cluster. Its data and its passwords stay there: running the script again without options uses them. |
| Ce script tourne déjà dans une autre fenêtre. | This script is already running in another window. |
| Canevif n'est pas installé dans ce cluster. L'installer d'abord. | Canevif is not installed in this cluster. Install it first. |
| Elle reste dans le cluster : « Reset Kubernetes Cluster » l'effacerait avec la base. | It stays in the cluster: "Reset Kubernetes Cluster" would erase it together with the database. |
| Donner l'adresse e-mail du compte. | Give the e-mail address of the account. |
| Canevif n'est pas installé dans ce cluster. L'installer d'abord, puis y créer ce compte. | Canevif is not installed in this cluster. Install it first, then create this account there. |
| Administration générale confiée à : $(Kube @('-n', $espace, 'exec', "deployment/$(Famille-En-Place)", '-c', (Famille-En-Place), '--', 'node', 'server/manage-accounts.mjs', 'administrator', '--email', $Administrateur, '--add')) | General administration given to: $(Kube @('-n', $espace, 'exec', "deployment/$(Famille-En-Place)", '-c', (Famille-En-Place), '--', 'node', 'server/manage-accounts.mjs', 'administrator', '--email', $Administrateur, '--add')) |
| Recharger la page : « Administration générale » apparaît dans la colonne de gauche de l'accueil. | Reload the page: "General administration" appears in the left column of the home page. |
| ERREUR : $($_.Exception.Message) | ERROR: $($_.Exception.Message) |

## ancien-nom.ps1

| Before | Now |
|---|---|
| Canevif sert $servi. | Canevif serves $servi. |
| À LIRE : ceci sera effacé pour toujours, sans copie : | READ THIS: the following will be erased for good, without a copy: |
| Ensuite, revenir à une version d'avant le changement de nom ne sera plus possible. Vos données d'aujourd'hui ne sont pas touchées. | After that, going back to a version from before the change of name will no longer be possible. Your current data is not touched. |
| $(Read-Host 'Taper EFFACER pour continuer') | $(Read-Host 'Type ERASE to continue') |
| Rien n'a été effacé. | Nothing was erased. |
| un retour à la version d'avant a été coupé. Relancer d'abord le script sans option | a rollback to the previous version was interrupted. First run the script again without options |
| les données d'aujourd'hui ne sont pas notées sous le nom « $nouveauNom » | the current data is not recorded under the name '$nouveauNom' |
| des programmes de l'ancienne version sont encore là : $($restent -join ', ') | programs of the former version are still there: $($restent -join ', ') |
| Restes d'une version d'avant retirés, ils ne servaient plus : $(($cartes + $certificat) -join ', '). | Leftovers of a former version removed, they were no longer used: $(($cartes + $certificat) -join ', '). |
| Les volumes d'avant le changement de nom restent, pour un retour : $($volumes -join ', '). Pour les effacer quand vous n'en voudrez plus : canevif-kubernetes.ps1$option -EffacerAncienNom | The volumes from before the change of name are kept, for a rollback: $($volumes -join ', '). To erase them once you no longer want them: canevif-kubernetes.ps1$option -EraseOldName |
| Des restes d'une version d'avant n'ont pas pu être retirés. Ils ne gênent pas : la prochaine mise à jour recommencera. $_ | Leftovers of a former version could not be removed. They do no harm: the next update will try again. $_ |
| La version gardée pour -Retour ne se sert plus de ces volumes : ce script ne peut donc ni les reprendre, ni les effacer sans risque. Les laisser : ils ne gênent pas Canevif et ne prennent que de la place. | The version kept for -Rollback no longer uses these volumes: this script can therefore neither use them nor erase them safely. Leave them: they do not get in the way of Canevif and only take up space. |
| Pour continuer : lancer canevif-kubernetes.ps1$option -Retour jusqu'au bout, y regarder ce que vous voulez garder, relancer -Retour pour revenir ici, puis -EffacerAncienNom. | To continue: run canevif-kubernetes.ps1$option -Rollback to the end, look there at what you want to keep, run -Rollback again to come back here, then -EraseOldName. |
| Rien n'a été effacé : le volume « $volume » est incomplet, un retour y a été coupé. $(Retour-Entier) | Nothing was erased: the volume '$volume' is incomplete, a rollback was interrupted there. $(Retour-Entier) |
| Rien n'a été effacé : le volume « $volume » n'a pas pu être lu. $($lu.journal) | Nothing was erased: the volume '$volume' could not be read. $($lu.journal) |
| Rien n'a été effacé : Canevif n'est pas en service. Le relancer d'abord, sans option. | Nothing was erased: Canevif is not running. First start it again, without options. |
| Rien n'a été effacé : $doute. | Nothing was erased: $doute. |
| Rien n'a été effacé : un changement de version n'est pas terminé sur ce PC. Relancer d'abord le script sans option. | Nothing was erased: a change of version is not finished on this PC. First run the script again without options. |
| Rien n'a été effacé : Canevif ne répond pas entièrement. Attendre une minute, ou le relancer sans option. | Nothing was erased: Canevif does not fully answer. Wait a minute, or run it again without options. |
| Aucun volume à l'ancien nom dans cet espace : il n'y a rien à effacer. | No volume under the former name in this namespace: there is nothing to erase. |
| Rien n'a été effacé : sans l'étiquette de Canevif, $($inconnus -join ', ') peut être à un autre programme. Le regarder, et l'effacer soi-même s'il ne sert plus. | Nothing was erased: without the Canevif label, $($inconnus -join ', ') may belong to another program. Look at it, and erase it yourself if it is no longer used. |
| Rien n'a été effacé : un programme se sert encore de $($servent -join ', '). | Nothing was erased: a program still uses $($servent -join ', '). |
| Rien n'a été effacé : la base en service n'est pas dans le volume « $nouveauNom-postgres ». | Nothing was erased: the running database is not in the volume '$nouveauNom-postgres'. |
| Rien n'a été effacé : la base en service est incomplète ou ne répond pas. | Nothing was erased: the running database is incomplete or does not answer. |
| Rien n'a été effacé : la base en service ne répond pas. | Nothing was erased: the running database does not answer. |
| Rien n'a été effacé : la base en service n'a aucun compte. Vos données sont peut-être dans les anciens volumes. | Nothing was erased: the running database has no account. Your data may be in the former volumes. |
| Ces volumes gardent les comptes, les tableaux et les sauvegardes d'avant le changement de nom. | These volumes keep the accounts, boards and backups from before the change of name. |
| Rien n'a été effacé : la base en service ne vient pas de celle de l'ancien volume, qui contient donc autre chose. | Nothing was erased: the running database does not come from the one of the former volume, which therefore contains something else. |
| Rien n'a été effacé : le dernier arrêt de l'ancienne base n'a pas pu être lu. | Nothing was erased: the last stop of the former database could not be read. |
| Rien n'a été effacé : l'ancienne base a changé après le passage, le $arret. Ce qui y a été écrit n'est peut-être que là. $(Retour-Entier) | Nothing was erased: the former database changed after the move, on $arret. What was written in it may be only there. $(Retour-Entier) |
| L'ancienne base s'est arrêtée le $arret. | The former database stopped on $arret. |
| Rien n'a été effacé : ce disque ne dit pas quand la copie a été faite. L'ancienne base s'est arrêtée le $arret ; rien ne prouve qu'elle n'a pas servi depuis le passage. | Nothing was erased: this disk does not say when the copy was made. The former database stopped on $arret; nothing proves that it was not used after the move. |
| À côté d'elle, $($avant.cotes) base(s) mise(s) de côté par un retour ou un passage. | Next to it, $($avant.cotes) database(s) set aside by a rollback or a move. |
| Rien n'a été effacé : la clé des liens visiteurs de l'ancien volume n'est pas celle qui sert. | Nothing was erased: the key of the visitor links in the former volume is not the one in use. |
| Le volume « $ancienNom-data » ne contient pas de clé des liens visiteurs. | The volume '$ancienNom-data' contains no key of the visitor links. |
| $comptes compte(s) et $tableaux tableau(x), depuis le volume « $nouveauNom-postgres » | $comptes account(s) and $tableaux board(s), from the volume '$nouveauNom-postgres' |
| Rien n'a été effacé : l'installation a changé pendant la question. $doute | Nothing was erased: the installation changed during the question. $doute |
| L'effacement a commencé, sans finir : le retour n'est plus possible. Canevif n'est pas touché. Relancer la même commande. $_ | Erasing has started but did not finish: a rollback is no longer possible. Canevif is not touched. Run the same command again. $_ |
| Effacé : $($volumes -join ', '). Canevif n'a pas été arrêté. | Erased: $($volumes -join ', '). Canevif was not stopped. |
| ATTENTION : ce cluster garde le contenu d'un volume effacé. Les données sont encore dans $($gardes -join ', '), à effacer à la main. | WARNING: this cluster keeps the content of an erased volume. The data is still in $($gardes -join ', '), to be erased by hand. |
| Reste d'une version d'avant retiré, il ne servait plus : le conteneur $nom. | Leftover of a former version removed, it was no longer used: the container $nom. |
| Les volumes d'avant le changement de nom restent, pour un retour : $($volumes -join ', '). Pour les effacer quand vous n'en voudrez plus : canevif.ps1 -EffacerAncienNom | The volumes from before the change of name are kept, for a rollback: $($volumes -join ', '). To erase them once you no longer want them: canevif.ps1 -EraseOldName |
| Le conteneur d'une version d'avant n'a pas pu être retiré. Il ne gêne pas : la prochaine mise à jour recommencera. $_ | The container of a former version could not be removed. It does no harm: the next update will try again. $_ |
| Canevif n'est pas installé sur ce PC. | Canevif is not installed on this PC. |
| Rien n'a été effacé : une mise à jour ou un retour a été interrompu. Relancer d'abord cette mise à jour ou ce retour. | Nothing was erased: an update or a rollback was interrupted. First run that update or rollback again. |
| Rien n'a été effacé : c'est une ancienne version qui sert. Mettre d'abord Canevif à jour. | Nothing was erased: a former version is running. First update Canevif. |
| Rien n'a été effacé : Canevif ne répond pas. Le relancer d'abord, sans option. | Nothing was erased: Canevif does not answer. First run it again, without options. |
| Aucun volume à l'ancien nom sur ce PC : il n'y a rien à effacer. | No volume under the former name on this PC: there is nothing to erase. |
| Rien n'a été effacé : le volume $volume ne porte pas l'étiquette de Canevif. Le regarder, et l'effacer soi-même s'il ne sert plus. | Nothing was erased: the volume $volume does not carry the Canevif label. Look at it, and erase it yourself if it is no longer used. |
| Rien n'a été effacé : Canevif ne se sert pas du volume ${projet}_$nouveauNom-$piece. | Nothing was erased: Canevif does not use the volume ${projet}_$nouveauNom-$piece. |
| Rien n'a été effacé : un conteneur se sert encore du volume $volume. | Nothing was erased: a container still uses the volume $volume. |
| Rien n'a été effacé : $volume contient quelque chose que $jumeau n'a pas. $lu | Nothing was erased: $volume contains something that $jumeau does not have. $lu |
| Rien n'a été effacé : la base ne répond pas. | Nothing was erased: the database does not answer. |
| Rien n'a été effacé : la base n'a aucun compte. | Nothing was erased: the database has no account. |
| Ces deux petits volumes gardent d'anciennes copies du mot de passe de la base et de la clé des liens visiteurs. Vos comptes et vos tableaux n'y sont pas. | These two small volumes keep former copies of the database password and of the key of the visitor links. Your accounts and boards are not in them. |
| $comptes compte(s) et $tableaux tableau(x) | $comptes account(s) and $tableaux board(s) |
| Rien n'a été effacé : Canevif ne répond plus. | Nothing was erased: Canevif no longer answers. |

## sauvegarder.sh

| Before | Now |
|---|---|
| CANEVIF_SAUVEGARDES_JOURS doit être un nombre de jours, 1 au moins : aucune archive n’est effacée. | CANEVIF_SAUVEGARDES_JOURS must be a number of days, 1 or more: no archive is erased. |
| Une sauvegarde porte déjà ce nom : recommencer. | A backup already has this name: try again. |
| Sauvegarde vérifiée : $name, | Backup checked: $name, |

## restaurer.sh

| Before | Now |
|---|---|
| Donner le nom d’une sauvegarde : | Give the name of a backup: |
| Le compte de PostgreSQL ne peut pas lire $name : | The PostgreSQL account cannot read $name: |
| Canevif sert encore cette base. L’arrêter d’abord : docker compose stop canevif | Canevif still uses this database. Stop it first: docker compose stop canevif |
| Cette restauration fermera les sessions, liens visiteurs, intégrations, jetons d’API, invitations et accès généraux par lien que contient la sauvegarde. | This restore will close the sessions, visitor links, embeds, API tokens, invitations and general access by link that the backup contains. |
| Sans cela, ceux qui ont été retirés depuis se rouvriraient. Chacun se reconnectera, et les liens utiles seront à recréer, même en changeant seulement de machine. | Otherwise, those removed since would open again. Everyone will sign in again, and the links you need will have to be created again, even if you only change machines. |
| visites | visits |
| liens de visite | visitor links |
| participations par code | participations by code |
| jetons de lecture | read tokens |
| jetons d’écriture | write tokens |
| versions intégrées | embedded versions |
| tableaux intégrés | embedded boards |
| accès généraux par lien | general access by link |
| invitations à un tableau | board invitations |
| invitations à un espace | workspace invitations |
| invitations d’invités | guest invitations |
| (place.label \|\| ' : ' \|\| total) | (place.label \|\| ': ' \|\| total) |
| rien qui serve encore | nothing still in use |
| Sauvegarde rendue : $name. L’ancienne base reste sous le nom $former. | Backup restored: $name. The former database stays under the name $former. |
| Fermés : $closed. | Closed: $closed. |
| Chacun se reconnecte ; recréer les liens, invitations et jetons encore utiles. L’ancienne base permet de les comparer. | Everyone signs in again; create the links, invitations and tokens you still need again. The former database lets you compare them. |
| Mots de passe, comptes, identités associées, droits et SSO obligatoire reviennent à la date de l’archive : les relire avant de relancer Canevif (docs/operations/postgresql.md). | Passwords, accounts, linked identities, access rights and mandatory SSO go back to the date of the archive: review them before starting Canevif again (docs/operations/postgresql.md). |

## mettre-a-jour.sh

| Before | Now |
|---|---|
| echo "ARRÊT : $1 | echo "STOPPED: $1 |
| lancer « bash scripts/mettre-a-jour.sh » depuis le dossier de Canevif. | run "bash scripts/mettre-a-jour.sh" from the Canevif folder. |
| une autre mise à jour de ce dossier est en cours. La laisser finir. Rien n’a changé. | another update of this folder is running. Let it finish. Nothing changed. |
| Docker est introuvable. | Docker was not found. |
| Docker ne dit pas quel contexte il emploie. | Docker does not say which context it uses. |
| Docker ne répond pas. | Docker does not answer. |
| aucun Canevif de ce dossier n’est en place, donc ses réglages ne se lisent pas. S’il a été retiré par « docker compose down », le relancer d’abord avec sa commande habituelle, ses « -f » compris, puis recommencer. Rien n’a changé. | no Canevif from this folder is in place, so its settings cannot be read. If 'docker compose down' removed it, first start it with its usual command, including its '-f' options, then try again. Nothing changed. |
| plusieurs Canevif viennent de ce dossier. Rien n’a changé. | several Canevif installations come from this folder. Nothing changed. |
| $file, dont ce Canevif se sert, est introuvable. Rien n’a changé. | $file, which this Canevif uses, was not found. Nothing changed. |
| le conteneur de PostgreSQL a été retiré : rien ne dit quelle base servait, et elle ne peut pas être sauvegardée. Regarder « docker volume ls --filter label=com.docker.compose.project=$project ». Rien n’a changé. | the PostgreSQL container was removed: nothing says which database was in use, and it cannot be backed up. See 'docker volume ls --filter label=com.docker.compose.project=$project'. Nothing changed. |
| les réglages de ce Canevif ne se relisent pas. Rien n’a changé. | the settings of this Canevif cannot be read back. Nothing changed. |
| le volume de la base ne se retrouve pas. Rien n’a changé. | the database volume cannot be found. Nothing changed. |
| un autre conteneur se sert déjà du volume $value. L’arrêter d’abord : « docker ps --filter volume=$value ». Rien n’a changé. | another container already uses the volume $value. Stop it first: 'docker ps --filter volume=$value'. Nothing changed. |
| Sauvegarde de la base… | Backing up the database... |
| la sauvegarde a échoué. Rien n’a changé. | the backup failed. Nothing changed. |
| PostgreSQL ne démarre pas, la base ne peut donc pas être sauvegardée. Pour revenir à la version d’avant : | PostgreSQL does not start, so the database cannot be backed up. To go back to the previous version: |
| PostgreSQL ne démarre pas : la base ne peut pas être sauvegardée. Les données et les sauvegardes précédentes restent dans leurs volumes. | PostgreSQL does not start: the database cannot be backed up. The data and the earlier backups stay in their volumes. |
| Taper OUI pour passer quand même à $version : | Type YES to go to $version anyway: |
| [ "$value" = OUI ] \|\| stop 'Rien n’a changé. | [ "$value" = YES ] \|\| [ "$value" = OUI ] \|\| stop 'Nothing changed. |
| la version $version est inconnue. Rien n’a changé. | version $version is unknown. Nothing changed. |
| la version $version ne peut pas être prise. Rien n’a changé. | version $version cannot be checked out. Nothing changed. |
| le réglage $name serait perdu. Le Canevif en service n’a pas changé. | the setting $name would be lost. The running Canevif did not change. |
| les réglages n’ont pas pu être comparés. Canevif sert toujours. | the settings could not be compared. Canevif is still running. |
| les fichiers mènent à un autre volume que celui de la base en place. Canevif s’ouvrirait sur d’autres données. Le Canevif en service n’a pas changé. | the files lead to another volume than the one of the current database. Canevif would open on other data. The running Canevif did not change. |
| ces réglages ne sont plus ceux du Canevif en service : $(tr '\n' ' ' <<<"$value"). Un fichier ou cette fenêtre en donne d’autres. Les corriger, ou accepter le changement : ACCEPTER=1 bash | these settings are no longer those of the running Canevif: $(tr '\n' ' ' <<<"$value"). A file or this window gives other ones. Fix them, or accept the change: ACCEPT=1 bash |
| Construction de $CANEVIF_IMAGE. Canevif sert encore… | Building $CANEVIF_IMAGE. Canevif is still running... |
| la construction a échoué. Canevif sert toujours. | the build failed. Canevif is still running. |
| la nouvelle version ne démarre pas. Vos données sont en place. Lire « docker compose --project-name $project logs », ou revenir : | the new version does not start. Your data is in place. Read 'docker compose --project-name $project logs', or go back: |
| Canevif ${version} est en service, avec les réglages d’avant. | Canevif ${version} is running, with the same settings as before. |

## compose.ai.yaml

| Before | Now |
|---|---|
| Adresse de base du serveur requise, par exemple https://llm.exemple.fr/v1 | Base address of the server required, for example https://llm.example.com/v1 |
| Nom du modèle requis | Model name required |
| Chemin absolu du fichier qui contient la clé requis | Absolute path of the file that contains the key required |

## compose.oidc.yaml

| Before | Now |
|---|---|
| Image Canevif locale requise | Local Canevif image required |
| Origine HTTPS publique requise | Public HTTPS origin required |
| Émetteur OIDC requis | OIDC issuer required |
| Identifiant du client requis | Client identifier required |
| Chemin du fichier secret requis | Path of the secret file required |

## passage-ancien-nom.sh

| Before | Now |
|---|---|
| printf 'ARRÊT : %s\n | printf 'STOPPED: %s\n |
| jq est nécessaire. | jq is required. |
| Le nouveau volume contient déjà quelque chose : rien n’a été copié. | The new volume already contains something: nothing was copied. |
| L’ancienne base tourne encore, ou s’est mal arrêtée. | The former database is still running, or did not stop cleanly. |
| L’ancienne base s’est mal arrêtée. | The former database did not stop cleanly. |
| La copie diffère de l’original. | The copy differs from the original. |
| Copie comparée : | Copy compared: |
| Ne pas lancer « docker compose up » avec la nouvelle version avant d’avoir effacé canevif-data et canevif-cles. | Do not run "docker compose up" with the new version before erasing canevif-data and canevif-cles. |
| aucun ancien service Canevif dans le projet Compose « $projet ». | no former Canevif service in the Compose project '$projet'. |
| ces fichiers Compose ne sont pas ceux d’une version au nouveau nom. | these Compose files are not those of a version with the new name. |
| volume ${projet}_monapp-$nom introuvable. | volume ${projet}_monapp-$nom not found. |
| ${projet}_canevif-$nom existe déjà. S’il vient d’un passage défait, le regarder puis l’effacer soi-même : rien ne s’écrase ici. | ${projet}_canevif-$nom already exists. If it comes from a move that was undone, look at it, then erase it yourself: nothing is overwritten here. |
| Projet $projet : deux petits volumes à copier, la base reste où elle est. Coupure prévue : moins d’une minute. | Project $projet: two small volumes to copy, the database stays where it is. Expected interruption: less than a minute. |
| la nouvelle image ne se construit pas. L’ancien service n’a pas été touché. | the new image cannot be built. The former service was not touched. |
| Passage abandonné : l’ancien service est relancé. Avant de recommencer, effacer soi-même les volumes canevif-data et canevif-cles. | Move abandoned: the former service is started again. Before trying again, erase the volumes canevif-data and canevif-cles yourself. |
| copie refusée. | the copy was refused. |
| le nouveau service n’a pas répondu. | the new service did not answer. |
| Passage fait. Coupure mesurée : $(($(date +%s) - debut)) s. L’ancien conteneur est arrêté, ses volumes sont gardés. | Move done. Measured interruption: $(($(date +%s) - debut)) s. The former container is stopped, its volumes are kept. |
| le nouveau service n’existe pas : rien à défaire. | the new service does not exist: nothing to undo. |
| Passage interrompu : l’ancien service est relancé. Avant de recommencer, effacer soi-même les volumes canevif-data et canevif-cles. | Move interrupted: the former service is started again. Before trying again, erase the volumes canevif-data and canevif-cles yourself. |
| Retour abandonné : la nouvelle version est relancée. | Rollback abandoned: the new version is started again. |
| Ancienne version relancée en $(($(date +%s) - debut)) s, sur la même base : rien de ce qui a été fait depuis n’est perdu. L’adresse d’un lien visiteur créé depuis peut ne plus se réafficher : le lien marche, en refaire un au besoin. Avant un nouveau passage, effacer soi-même les volumes canevif-data et canevif-cles. | Former version started again in $(($(date +%s) - debut)) s, on the same database: nothing done since is lost. The address of a visitor link created since may no longer be shown again: the link works, create another one if needed. Before a new move, erase the volumes canevif-data and canevif-cles yourself. |
| docker verifier, passer, revenir ou effacer. | docker check, move, rollback or erase. |
| l’ancien service tourne encore : rien n’a été effacé. | the former service is still running: nothing was erased. |
| la nouvelle version ne répond pas : rien n’a été effacé. | the new version does not answer: nothing was erased. |
| la nouvelle version ne se sert pas du volume canevif-$nom : rien n’a été effacé. | the new version does not use the volume canevif-$nom: nothing was erased. |
| canevif-$nom ne vient pas d’un passage terminé par ce script : rien n’a été effacé. | canevif-$nom does not come from a move finished by this script: nothing was erased. |
| Docker ne répond pas : rien n’a été effacé. | Docker does not answer: nothing was erased. |
| l’ancien conteneur est là sans ses volumes : rien n’a été effacé. | the former container is there without its volumes: nothing was erased. |
| Aucun volume à l’ancien nom : rien à effacer. | No volume under the former name: nothing to erase. |
| le volume $nom ne porte pas l’étiquette de Canevif : le regarder, et l’effacer soi-même s’il ne sert plus. Rien n’a été effacé. | the volume $nom does not carry the Canevif label: look at it, and erase it yourself if it is no longer used. Nothing was erased. |
| la base ne répond pas, ou n’a aucun compte : rien n’a été effacé. | the database does not answer, or has no account: nothing was erased. |
| En service : $combien. À effacer pour toujours : l’ancien conteneur et ${vus[*]}, qui gardent d’anciennes copies du mot de passe de la base et de la clé des liens visiteurs. | In use: $combien. To be erased for good: the former container and ${vus[*]}, which keep former copies of the database password and of the key of the visitor links. |
| l’installation a changé pendant la question : rien n’a été effacé. | the installation changed during the question: nothing was erased. |
| un conteneur retient encore ces volumes. La nouvelle version n’est pas touchée : retirer ce conteneur, puis relancer « docker effacer ». | a container still holds these volumes. The new version is not touched: remove that container, then run "docker erase" again. |
| Effacé. Canevif n’a pas été arrêté. | Erased. Canevif was not stopped. |
| compte(s), | account(s), |
| tableau(x) | board(s) |
| *\ compte ]] | *\ account ]] |
| À LIRE : aucune copie n’en est gardée, et revenir à une version d’avant le changement de nom ne sera plus possible. Ce qui n’a été écrit que dans l’ancienne version disparaît aussi. | READ THIS: no copy of it is kept, and going back to a version from before the change of name will no longer be possible. What was only written in the former version disappears too. |
| Taper EFFACER pour continuer : | Type ERASE to continue: |
| [ "$reponse" = EFFACER ] \|\| arreter 'rien n’a été effacé. | [ "$reponse" = ERASE ] \|\| [ "$reponse" = EFFACER ] \|\| arreter 'nothing was erased. |
| réglages illisibles | unreadable settings |
| les réglages des deux versions n’ont pas pu être comparés. | the settings of the two versions could not be compared. |
| ces réglages reprendraient leur valeur d’avant le passage, et pourraient rouvrir un accès (inscription, liens visiteurs, SSO) : $noms. | these settings would go back to their value from before the move, and could open access again (registration, visitor links, SSO): $noms. |
| dire "À LIRE : $* | dire "READ THIS: $* |
| Taper OUI pour continuer : | Type YES to continue: |
| [ "$reponse" = OUI ] \|\| arreter 'rien n’a été changé. | [ "$reponse" = YES ] \|\| [ "$reponse" = OUI ] \|\| arreter 'nothing was changed. |
| Cluster : ${CONTEXTE:-celui de ce pod}. | Cluster: ${CONTEXTE:-the one of this pod}. |
| le cluster ne répond pas, ou refuse de lire : $1. | the cluster does not answer, or refuses to read: $1. |
| dossier $surcouche introuvable. | folder $surcouche not found. |
| ces lignes de la surcouche portent encore l’ancien nom : les renommer, kustomize les ignorerait sans rien dire. S’il ne reste que l’adresse de votre site ou de votre base, relancer avec NOMS_VUS=1. | these lines of the overlay still have the former name: rename them, kustomize would ignore them silently. If only the address of your site or of your database is left, run again with NOMS_VUS=1. |
| la surcouche ne se rend pas. | the overlay does not render. |
| donner l’espace de noms : ESPACE=… | give the namespace: ESPACE=... |
| un passage a été interrompu ici : lancer d’abord « revenir », qui remet l’ancienne version en service. | a move was interrupted here: first run "rollback", which starts the former version again. |
| aucune ancienne installation dans « $espace ». | no former installation in '$espace'. |
| cette surcouche n’est pas celle d’une version au nouveau nom, `17b1daa` ou plus récente. | this overlay is not the one of a version with the new name, `17b1daa` or later. |
| une installation au nouveau nom existe déjà ici. | an installation with the new name already exists here. |
| l’ancienne application est à zéro pod : la remettre en service d’abord. | the former application has zero pods: start it again first. |
| droit manquant dans « $espace » : $ligne. | permission missing in '$espace': $ligne. |
| l’ancienne base ne répond pas : la réparer d’abord. | the former database does not answer: repair it first. |
| n’existe pas : la surcouche n’a pas la même forme que l’installation en place. | does not exist: the overlay does not have the same shape as the current installation. |
| $volume existe déjà. S’il vient d’un passage défait, le regarder puis l’effacer soi-même : rien ne s’écrase ici. | $volume already exists. If it comes from a move that was undone, look at it, then erase it yourself: nothing is overwritten here. |
| $volume n’a pas d’équivalent dans la surcouche. | $volume has no equivalent in the overlay. |
| le cluster refuserait les nouveaux volumes. | the cluster would refuse the new volumes. |
| (\(.[0]) : \($s.used[.[0]]) sur \($s.hard[.[0]])) | (\(.[0]): \($s.used[.[0]]) of \($s.hard[.[0]])) |
| le quota du projet ne laisse pas la place des deux jeux de volumes : $manque. | the project quota leaves no room for both sets of volumes: $manque. |
| ces règles réseau ou services de votre projet visent l’ancien nom et ne vaudraient plus : | these network policies or services of your project target the former name and would no longer apply: |
| Leur ajouter le nouveau nom à côté de l’ancien, puis relancer avec REGLES_VUES=1. | Add the new name to them next to the former one, then run again with REGLES_VUES=1. |
| sert aussi une autre application, qui serait coupée : lui donner sa propre adresse d’abord. | also serves another application, which would be cut off: give it its own address first. |
| votre organisation a fourni monapp-postgres-tls : créer canevif-postgres-tls, au nom canevif-postgres.$espace.svc. Aucun certificat ne sera fabriqué à sa place. | your organization provided monapp-postgres-tls: create canevif-postgres-tls, for the name canevif-postgres.$espace.svc. No certificate will be made in its place. |
| taille de la base illisible. | the size of the database cannot be read. |
| ces réglages ne sont pas les mêmes dans la surcouche et dans l’installation en place : $changes. Si c’est voulu, relancer avec REGLAGES_VUS=1. | these settings are not the same in the overlay and in the current installation: $changes. If this is intended, run again with REGLAGES_VUS=1. |
| Installation « $espace » : $(volumes \| grep -c . \|\| true) volume(s) à copier, base de ${octets} Mo. Coupure probable : $((1 + octets / 3000)) à $((3 + octets / 1200)) minutes, selon le stockage. | Installation '$espace': $(volumes \| grep -c . \|\| true) volume(s) to copy, database of ${octets} MB. Likely interruption: $((1 + octets / 3000)) to $((3 + octets / 1200)) minutes, depending on the storage. |
| %s ne démarre pas.\n | %s does not start.\n |
| Passage abandonné : l’ancienne version reprend. | Move abandoned: the former version takes over again. |
| L’ancienne version sert de nouveau${debut:+, après $(($(date +%s) - debut)) s de coupure}. Avant de recommencer, effacer soi-même les volumes canevif-… | The former version is running again${debut:+, after an interruption of $(($(date +%s) - debut)) s}. Before trying again, erase the canevif-... volumes yourself. |
| Elle n’a pas pu reprendre seule : lancer « revenir » dès que le cluster répond. | It could not take over by itself: run 'rollback' as soon as the cluster answers. |
| Interrompu pendant l’ouverture. Regarder les pods « canevif » : s’ils servent, tout est en place ; sinon, lancer « revenir ». | Interrupted while opening. Look at the "canevif" pods: if they are running, everything is in place; otherwise, run "rollback". |
| un nouveau volume est refusé. L’ancienne installation n’a pas été touchée. | a new volume is refused. The former installation was not touched. |
| la nouvelle image ne démarre pas. L’ancienne installation n’a pas été touchée. | the new image does not start. The former installation was not touched. |
| l’image qui copie ne démarre pas : $image. En donner une qui contient bash, avec IMAGE_COPIE=… L’ancienne installation n’a pas été touchée. | the image that copies does not start: $image. Give one that contains bash, with IMAGE_COPIE=... The former installation was not touched. |
| les Secrets n’ont pas pu être préparés. L’ancienne installation n’a pas été touchée. | the Secrets could not be prepared. The former installation was not touched. |
| la sauvegarde d’avant passage a échoué. L’ancienne installation n’a pas été touchée. | the backup before the move failed. The former installation was not touched. |
| Sauvegarde relue. | Backup checked. |
| La coupure commence. | The interruption starts. |
| une sauvegarde de nuit tourne encore. | a nightly backup is still running. |
| l’ancienne application ne s’arrête pas. | the former application does not stop. |
| l’ancienne base ne répond plus. | the former database no longer answers. |
| l’ancienne base ne s’arrête pas. | the former database does not stop. |
| les sessions n’ont pas pu être fermées dans la base de l’organisation. | the sessions could not be closed in the organization’s database. |
| $volume n’a pas pu être copié. | $volume could not be copied. |
| dire "$volume : $(k logs | dire "$volume: $(k logs |
| la nouvelle base ne démarre pas. | the new database does not start. |
| la préparation du schéma a échoué. | preparing the schema failed. |
| une partie de la nouvelle application est refusée. | part of the new application is refused. |
| la nouvelle application est refusée par le cluster. | the cluster refuses the new application. |
| la nouvelle application ne s’arrête pas. | the new application does not stop. |
| la nouvelle installation ne répond pas, sa base non plus : quelqu’un a pu y écrire. « revenir » rapporte ces écritures dès que la base canevif-postgres répond ; « revenir --donnees-du-passage » les laisse dans le volume canevif-postgres. | the new installation does not answer, nor does its database: someone may have written in it. "rollback" brings back what was written as soon as the canevif-postgres database answers; "rollback --data-from-move" leaves it in the canevif-postgres volume. |
| La nouvelle installation ne répond pas, mais sa base a changé depuis la copie : retour avec ce qui y a été écrit. | The new installation does not answer, but its database changed since the copy: going back with what was written in it. |
| Retour pas commencé, et rien ne sert : lancer « revenir ». | Rollback not started, and nothing is running: run \"rollback\". |
| la nouvelle installation ne répond pas. | the new installation does not answer. |
| Passage fait. Coupure mesurée : $(($(date +%s) - debut)) s. | Move done. Measured interruption: $(($(date +%s) - debut)) s. |
| Anciens volumes gardés : | Former volumes kept: |
| users:comptes, ou anciens mots de passe' 'board_members:accès à un tableau' 'organization_members:membres d’un espace' 'board_visitor_links:liens visiteurs' 'board_read_grants:jetons de lecture' 'board_note_grants:jetons d’écriture | users:accounts, or former passwords' 'board_members:access to a board' 'organization_members:members of a workspace' 'board_visitor_links:visitor links' 'board_read_grants:read tokens' 'board_note_grants:write tokens |
| l’ancienne base n’a pas pu être comparée. | the former database could not be compared. |
| la nouvelle base n’a pas pu être comparée. | the new database could not be compared. |
| dire "  $quoi : | dire "  $quoi: |
| à l’état d’avant, | in their former state, |
| perdus depuis | lost since |
| suspensions, SSO obligatoire et réglages d’espace reviennent aussi à la date du passage | suspensions, mandatory SSO and workspace settings also go back to the date of the move |
| Retour interrompu, et rien ne sert : relancer « revenir ». Rien n’est effacé. | Rollback interrupted, and nothing is running: run "rollback" again. Nothing is erased. |
| Retour abandonné : la nouvelle version reprend. | Rollback abandoned: the new version takes over again. |
| Retour interrompu, et le cluster ne répond pas : relancer « revenir » dès qu’il répond. | Rollback interrupted, and the cluster does not answer: run "rollback" again as soon as it does. |
| aucun passage à défaire dans « $espace ». | no move to undo in '$espace'. |
| Passage ou retour interrompu (étape « $etape ») : l’ancienne version reprend. | Move or rollback interrupted (step '$etape'): the former version takes over again. |
| elle n’a pas pu reprendre. Regarder les pods « monapp », puis relancer « revenir ». | it could not take over again. Look at the "monapp" pods, then run "rollback" again. |
| Ancienne version en service. Les nouveaux volumes sont gardés ; avant un nouveau passage, les regarder puis les effacer soi-même. | Former version running. The new volumes are kept; before a new move, look at them, then erase them yourself. |
| l’ancienne installation a été effacée, ou est en train de l’être : aucun retour possible. « effacer », relancé, termine. | the former installation was erased, or is being erased: no rollback is possible. Running "erase" again finishes it. |
| le passage n’avait pas commencé : l’ancienne installation n’a pas été touchée. | the move had not started: the former installation was not touched. |
| le passage a déjà été défait. | the move was already undone. |
| le Deployment « canevif » n’existe plus : les réglages n’ont pas pu être comparés, et ceux d’avant le passage pourraient rouvrir un accès. Avec une base de l’organisation, les sessions ouvertes depuis restent valables. | the "canevif" Deployment no longer exists: the settings could not be compared, and those from before the move could open access again. With a database of the organization, the sessions opened since stay valid. |
| l’ancienne installation est en train d’être effacée : aucun retour possible. | the former installation is being erased: no rollback is possible. |
| la nouvelle base ne répond pas : la réparer, ou relancer avec --donnees-du-passage, qui n’en a pas besoin. | the new database does not answer: repair it, or run again with --data-from-move, which does not need it. |
| Revenir aux données du jour du passage ferait revivre : | Going back to the data of the day of the move would bring back: |
| tout ce qui a été fermé depuis ; la nouvelle base ne répond pas, rien n’a pu être compté | everything closed since; the new database does not answer, nothing could be counted |
| tout ce qui a été écrit depuis le passage manquera ; cela reste dans le volume canevif-postgres. | everything written since the move will be missing; it stays in the canevif-postgres volume. |
| la base rendue diffère : rien n’a été échangé. | the restored database differs: nothing was swapped. |
| Données d’aujourd’hui rendues à l’ancienne base ; celles du passage restent à côté, sous $cote. | Current data given back to the former database; the data of the move stays next to it, under $cote. |
| le cluster ne répond plus : relancer « revenir », il continuera d’ici. | the cluster no longer answers: run "rollback" again, it will go on from here. |
| l’ancienne version n’a pas pu reprendre. Regarder les pods « monapp », puis relancer « revenir » : il continuera d’ici. | the former version could not take over again. Look at the "monapp" pods, then run "rollback" again: it will go on from here. |
| Ancienne version en service. Coupure mesurée : $(($(date +%s) - debut)) s. Les nouveaux volumes sont gardés ; avant un nouveau passage, les regarder puis les effacer soi-même. | Former version running. Measured interruption: $(($(date +%s) - debut)) s. The new volumes are kept; before a new move, look at them, then erase them yourself. |
| un passage ou un retour n’est pas terminé | a move or a rollback is not finished |
| l’ancienne application n’est pas à zéro pod | the former application does not have zero pods |
| l’ancienne base n’est pas arrêtée, sans doute par un retour coupé | the former database is not stopped, probably because of an interrupted rollback |
| echo 'le cluster ne répond pas | echo 'the cluster does not answer |
| des pods de l’ancienne version tournent encore | pods of the former version are still running |
| la nouvelle application ne répond pas entièrement | the new application does not fully answer |
| un autre programme se sert d’un ancien volume, ou le cluster ne répond pas | another program uses a former volume, or the cluster does not answer |
| aucun passage fait par ce script dans « $espace » : rien n’a été effacé. Sous Windows : canevif-kubernetes.ps1 -EffacerAncienNom. | no move made by this script in '$espace': nothing was erased. On Windows: canevif-kubernetes.ps1 -EraseOldName. |
| la nouvelle application n’existe pas : rien n’a été effacé. | the new application does not exist: nothing was erased. |
| le reste d’un contrôle n’a pas pu être retiré : rien n’a été effacé. | what a check left could not be removed: nothing was erased. |
| $encore : rien n’a été effacé. | $encore: nothing was erased. |
| droit manquant dans « $espace » : delete $droit. Rien n’a été effacé. | permission missing in '$espace': delete $droit. Nothing was erased. |
| la base en service n’est pas dans le volume canevif-postgres : rien n’a été effacé. | the running database is not in the canevif-postgres volume: nothing was erased. |
| la base en service ne vient pas d’une copie terminée, ou ne répond pas : rien n’a été effacé. | the running database does not come from a finished copy, or does not answer: nothing was erased. |
| l’ancienne base n’a pas pu être contrôlée : rien n’a été effacé. | the former database could not be checked: nothing was erased. |
| Ancienne base arrêtée le $(date -u -d "@$arret" '+%d/%m/%Y à %H:%M UTC'), copiée le $(date -u -d "@$copiee" '+%d/%m/%Y à %H:%M UTC'). | Former database stopped on $(date -u -d "@$arret" '+%Y-%m-%d %H:%M UTC'), copied on $(date -u -d "@$copiee" '+%Y-%m-%d %H:%M UTC'). |
| l’ancienne base a tourné après la copie : ce qui y a été écrit n’est peut-être que là. Rien n’a été effacé. Si c’était un retour abandonné, sans rien à garder, relancer avec ANCIENNE_VUE=1. | the former database ran after the copy: what was written in it may be only there. Nothing was erased. If that was an abandoned rollback with nothing to keep, run again with ANCIENNE_VUE=1. |
| la base en service ne répond pas, ou n’a aucun compte : rien n’a été effacé. | the running database does not answer, or has no account: nothing was erased. |
| canevif-data ne vient pas d’une copie terminée, ou l’application ne répond pas : rien n’a été effacé. | canevif-data does not come from a finished copy, or the application does not answer: nothing was erased. |
| le cluster ne répond pas : rien n’a été effacé. | the cluster does not answer: nothing was erased. |
| la sauvegarde a échoué : rien n’a été effacé. | the backup failed: nothing was erased. |
| ATTENTION : aucune sauvegarde faite ici, cette installation n’en a pas. Vérifier la vôtre avant de répondre. | WARNING: no backup was made here, this installation has none. Check yours before answering. |
| En service dans « $espace »${combien:+ : $combien}. À effacer pour toujours : | In use in '$espace'${combien:+: $combien}. To be erased for good: |
| l’installation a changé pendant la question${encore:+ : $encore}. Rien n’a été effacé. | the installation changed during the question${encore:+: $encore}. Nothing was erased. |
| tout n’a pas pu être effacé. La nouvelle version n’est pas touchée : relancer « effacer ». | not everything could be erased. The new version is not touched: run "erase" again. |
| le volume monapp-$nom est encore là, sans les étiquettes de Canevif ou retenu : le regarder, l’effacer soi-même, puis relancer « effacer ». | the volume monapp-$nom is still there, without the Canevif labels or held: look at it, erase it yourself, then run 'erase' again. |
| Effacé. Canevif n’a pas été arrêté. Selon la classe de stockage, le cluster peut garder le disque d’un volume effacé : « kubectl get pv » le montre. | Erased. Canevif was not stopped. Depending on the storage class, the cluster may keep the disk of an erased volume: "kubectl get pv" shows it. |
| Donner le dossier de la surcouche | Give the overlay folder |

## Server and commands

| Before | Now |
|---|---|
| de projection des identifiants | identifier projection |
| de contrôle | control |
| Montage du répertoire ${component} refusé. | Mount of the ${component} directory refused. |
| Répertoire ${component} existant refusé. | Existing ${component} directory refused. |
| Relais média joignable. | Media relay reachable. |
| Relais média indisponible au démarrage. | Media relay unavailable at startup. |
| Relais média arrêté. Remplacer le Pod pour reprendre les appels. | Media relay stopped. Replace the Pod to resume calls. |
| Démarrage du superviseur média local refusé. | Startup of the local media supervisor refused. |
| ${name} doit être un nombre entier, de 1 à ${largest}. | ${name} must be a whole number, from 1 to ${largest}. |
| La demande est terminée. | The request is over. |
| L’IA est prête. | AI is ready. |
| L’IA n’est pas réglée. | AI is not set up. |
| L’IA n’est pas utilisable. | AI cannot be used. |
| donner un chemin absolu. | give an absolute path. |
| ce fichier est introuvable ou illisible. | this file was not found or cannot be read. |
| ce fichier dépasse 16 Kio. | this file is larger than 16 KiB. |
| ce fichier est illisible, ou n’est pas du JSON. | this file cannot be read, or is not JSON. |
| « ${key} » demande un chemin relatif (path) et une empreinte SHA-256 (sha256). | "${key}" needs a relative path (path) and a SHA-256 checksum (sha256). |
| le fichier de « ${key} » est introuvable. | the file of "${key}" was not found. |
| le fichier de « ${key} » doit être dans le même dossier. | the file of "${key}" must be in the same folder. |
| le fichier de « ${key} » n’a pas l’empreinte annoncée. | the file of "${key}" does not have the announced checksum. |
| CANEVIF_PASSWORD_REGISTRATION doit être 0 ou 1. | CANEVIF_PASSWORD_REGISTRATION must be 0 or 1. |
| AVIF aux tuiles répétées. | AVIF with repeated tiles. |
| AVIF aux éléments répétés. | AVIF with repeated items. |
| AVIF aux extraits superposés. | AVIF with overlapping extents. |
| AVIF tronqué. | Truncated AVIF. |
| CANEVIF_FILES_MAX_MIB attend un nombre de Mio de 64 à 1048576 ; 512 sans réglage. | CANEVIF_FILES_MAX_MIB must be a number of MiB from 64 to 1048576; 512 when not set. |
| Import annulé. | Import cancelled. |
| Canevif : appels de groupe indisponibles ; les tableaux, eux, fonctionnent. S’ils ne reviennent pas en une minute, vérifier que les Secrets canevif-appels et canevif-relais portent la même clé, puis remplacer le pod : kubectl delete pod ${/^[a-z0-9.-]{1,253}$/u.test(env.HOSTNAME ?? '') ? env.HOSTNAME : '<nom du pod>'} | Canevif: group calls are unavailable; boards still work. If calls do not come back within a minute, check that the Secrets canevif-appels and canevif-relais hold the same key, then replace the pod: kubectl delete pod ${/^[a-z0-9.-]{1,253}$/u.test(env.HOSTNAME ?? '') ? env.HOSTNAME : '<pod name>'} |
| Canevif : les appels de groupe demandent CANEVIF_BOARD_GROUP_CALLS=1, CANEVIF_BOARD_CALLS=1, CANEVIF_SECURE_COOKIES=1 et CANEVIF_PUBLIC_ORIGIN en https://. Les tableaux, eux, fonctionnent. | Canevif: group calls need CANEVIF_BOARD_GROUP_CALLS=1, CANEVIF_BOARD_CALLS=1, CANEVIF_SECURE_COOKIES=1 and CANEVIF_PUBLIC_ORIGIN in https://. Boards still work. |
| Canevif : le Secret des appels de groupe (api-key, api-secret) manque ou n’a pas la bonne forme. Les tableaux, eux, fonctionnent. | Canevif: the Secret of group calls (api-key, api-secret) is missing or malformed. Boards still work. |
| Réessayez dans un instant. | Try again in a moment. |
| La demande d’appel est invalide. | The call request is invalid. |
| L’accès à l’appel est refusé. | Access to the call is refused. |
| Le relais d’appel est indisponible. | The call relay is unavailable. |
| Une modification de classification exige une transaction SQLite. | Changing a classification requires a SQLite transaction. |
| À son tour | Its turn has come |
| CANEVIF_BOARD_DESKS attend un nombre de 0 à ${mostDesks}. | CANEVIF_BOARD_DESKS must be a number from 0 to ${mostDesks}. |
| fil terminé | thread ended |
| trop de travail en cours avant cette écriture | too much work in progress before this write |
| aucune réponse dans le délai | no answer in time |
| Lecture inconnue d’un poste : ${name} | Read unknown to a desk: ${name} |
| Une édition de grille liée exige une transaction SQLite. | Editing a linked grid requires a SQLite transaction. |
| Une copie liée exige une transaction SQLite. | A linked copy requires a SQLite transaction. |
| Les types et les cellules doivent être enregistrés dans la même transaction. | Types and cells must be saved in the same transaction. |
| La capture de version en parallèle exige une base persistante. | Parallel version capture requires a persistent database. |
| CANEVIF_CALL_TURN_URLS et CANEVIF_CALL_TURN_SECRET nécessitent une configuration TURN valide. | CANEVIF_CALL_TURN_URLS and CANEVIF_CALL_TURN_SECRET need a valid TURN configuration. |
| CANEVIF_DB doit donner l’adresse de la base PostgreSQL : postgres://compte@hôte:5432/base?… Voir docs/operations/postgresql.md. | CANEVIF_DB must give the address of the PostgreSQL database: postgres://account@host:5432/database?... See docs/operations/postgresql.md. |
| Écriture inconnue d’un poste : ${name} | Write unknown to a desk: ${name} |
| Demande inconnue d’un poste : ${name} | Request unknown to a desk: ${name} |
| Création inconnue d’un poste : ${name} | Creation unknown to a desk: ${name} |
| Demande de visiteur inconnue d’un poste : ${name} | Visitor request unknown to a desk: ${name} |
| Participation inconnue d’un poste : ${name} | Participation unknown to a desk: ${name} |
| Demande par jeton inconnue d’un poste : ${action} | Token request unknown to a desk: ${action} |
| Poste du serveur arrêté : ${reason} | Server desk stopped: ${reason} |
| Un poste reçoit un plan déjà préparé. | A desk receives a plan that is already prepared. |
| Un poste ne connaît pas les sous-groupes en cours. | A desk does not know the breakout groups in progress. |
| mémoire épuisée | out of memory |
| trop de connexions | too many connections |
| délai dépassé | timed out |
| accès refusé | access denied |
| Registre des verrous d’animation non reconnu. | The register of facilitation locks is not recognized. |
| Un objet réservé aux animateurs est revenu changé. | An object reserved for facilitators came back changed. |
| Une installation à l’ancien nom (Service ${name}) est encore dans ce projet : lancer scripts/passage-ancien-nom.sh, qui reprend ses données. | An installation with the former name (Service ${name}) is still in this project: run scripts/passage-ancien-nom.sh, which takes over its data. |
| Canevif ne démarre pas : ces réglages portent leur ancien nom. Leur donner le nouveau, avec la même valeur : | Canevif does not start: these settings have their former name. Give them the new one, with the same value: |
| la valeur doit être 0 ou 1. | the value must be 0 or 1. |
| CANEVIF_PUBLIC_ORIGIN doit donner l’adresse https:// de Canevif. | CANEVIF_PUBLIC_ORIGIN must give the https:// address of Canevif. |
| CANEVIF_SECURE_COOKIES=1 est nécessaire. | CANEVIF_SECURE_COOKIES=1 is required. |
| CANEVIF_HTTPS_CERT_FILE et CANEVIF_HTTPS_KEY_FILE vont ensemble. | CANEVIF_HTTPS_CERT_FILE and CANEVIF_HTTPS_KEY_FILE go together. |
| CANEVIF_PUBLIC_ORIGIN n’est pas une adresse. Exemple : https://tableau.exemple.fr. | CANEVIF_PUBLIC_ORIGIN is not an address. Example: https://board.example.com. |
| le certificat gardé à côté de la base est illisible (${error.code}). | the certificate kept next to the database cannot be read (${error.code}). |
| Canevif HTTPS : nouveau certificat pour ${name}, empreinte SHA-256 ${made.certificate.fingerprint256} | Canevif HTTPS: new certificate for ${name}, SHA-256 fingerprint ${made.certificate.fingerprint256} |
| le certificat fourni ne peut pas servir (${error.code ?? 'il ne va pas avec sa clé'}). | the given certificate cannot be used (${error.code ?? 'it does not match its key'}). |
| le certificat fourni n’est pas fait pour ${name}. | the given certificate was not made for ${name}. |
| Canevif HTTPS : le certificat fourni ${end <= now() ? 'est expiré depuis' : 'se termine'} le ${end.toISOString().slice(0, 10)}${end <= now() ? ' : le remplacer, les navigateurs le refusent' : ''}. | Canevif HTTPS: the given certificate ${end <= now() ? 'expired' : 'expires'} on ${end.toISOString().slice(0, 10)}${end <= now() ? ': replace it, browsers refuse it' : ''}. |
| CANEVIF_BOARD_NOTE_API demande CANEVIF_PUBLIC_ORIGIN en https:// et CANEVIF_SECURE_COOKIES=1. | CANEVIF_BOARD_NOTE_API needs CANEVIF_PUBLIC_ORIGIN in https:// and CANEVIF_SECURE_COOKIES=1. |
| CANEVIF_BOARD_CALLS demande CANEVIF_PUBLIC_ORIGIN en https:// et CANEVIF_SECURE_COOKIES=1. | CANEVIF_BOARD_CALLS needs CANEVIF_PUBLIC_ORIGIN in https:// and CANEVIF_SECURE_COOKIES=1. |
| CANEVIF_BOARD_RECORDING demande CANEVIF_PUBLIC_ORIGIN en https:// et CANEVIF_SECURE_COOKIES=1. | CANEVIF_BOARD_RECORDING needs CANEVIF_PUBLIC_ORIGIN in https:// and CANEVIF_SECURE_COOKIES=1. |
| CANEVIF_TRANSCRIPTION_CONFIG demande CANEVIF_PUBLIC_ORIGIN en https:// et CANEVIF_SECURE_COOKIES=1. | CANEVIF_TRANSCRIPTION_CONFIG needs CANEVIF_PUBLIC_ORIGIN in https:// and CANEVIF_SECURE_COOKIES=1. |
| CANEVIF_AUDIENCE_QUIZ_RANKING demande CANEVIF_ACTIVITY_AUDIENCE. | CANEVIF_AUDIENCE_QUIZ_RANKING needs CANEVIF_ACTIVITY_AUDIENCE. |
| CANEVIF_ACTIVITY_AUDIENCE demande CANEVIF_PUBLIC_ORIGIN en https:// et CANEVIF_SECURE_COOKIES=1. | CANEVIF_ACTIVITY_AUDIENCE needs CANEVIF_PUBLIC_ORIGIN in https:// and CANEVIF_SECURE_COOKIES=1. |
| CANEVIF_POD_PORT : les appels de groupe ne servent pas encore à plusieurs pods. | CANEVIF_POD_PORT: group calls do not work with several pods yet. |
| Canevif sign-in: ${unproven} compte(s) à mot de passe réservent une adresse que rien ne prouve ; la personne qui la possède ne pourrait pas entrer par l’organisation. Les lister et les libérer : docs/operations/sso-installation.md | Canevif sign-in: ${unproven} password account(s) hold an address that nothing proves; the person who owns it could not sign in through the organization. List and release them: docs/operations/sso-installation.md |
| . L’inscription par mot de passe est encore ouverte : la fermer avec CANEVIF_PASSWORD_REGISTRATION=0. | . Password registration is still open: close it with CANEVIF_PASSWORD_REGISTRATION=0. |
| Canevif AI: CANEVIF_AI_PERSONAL_BOARDS=0 sans CANEVIF_AI_SPACES, l’IA est fermée partout. Nommer les espaces autorisés dans CANEVIF_AI_SPACES. | Canevif AI: CANEVIF_AI_PERSONAL_BOARDS=0 without CANEVIF_AI_SPACES, AI is closed everywhere. Name the allowed workspaces in CANEVIF_AI_SPACES. |
| CANEVIF_DEFAULT_LANGUAGE doit être un code de langue, comme fr ou en. | CANEVIF_DEFAULT_LANGUAGE must be a language code, like fr or en. |
| CANEVIF_LIVE_BOARD_EMBEDS demande CANEVIF_PUBLIC_ORIGIN en https:// et CANEVIF_SECURE_COOKIES=1. | CANEVIF_LIVE_BOARD_EMBEDS needs CANEVIF_PUBLIC_ORIGIN in https:// and CANEVIF_SECURE_COOKIES=1. |
| Tableau tenu par un autre pod | Board held by another pod |
| Donner la base : CANEVIF_DB ou --db. | Give the database: CANEVIF_DB or --db. |
| Le rattachement demande un annuaire SCIM configuré avec CANEVIF_SCIM_BIND_OIDC_SUBJECT=1. | Attaching accounts needs a SCIM directory configured with CANEVIF_SCIM_BIND_OIDC_SUBJECT=1. |
| Cette personne possède un espace où la connexion de l’organisation est obligatoire : sans identité associée, cet espace se fermerait à tous. | This person owns a workspace where signing in through the organization is mandatory: without a linked identity, this workspace would close to everyone. |
| Un compte utilise déjà cette adresse. | An account already uses this address. |
| Aucun compte n’utilise cette adresse. | No account uses this address. |
| Ce compte est géré par l’annuaire : son mot de passe ne sert pas dans Canevif. | This account is managed by the directory: its password is not used in Canevif. |
| Ce compte se connecte par l’organisation : il n’a pas de mot de passe Canevif. | This account signs in through the organization: it has no Canevif password. |
| ${ownerNeedsIdentity}Ajouter --keep-identity, ou confier d’abord l’espace à une autre personne (commande owner). | ${ownerNeedsIdentity}Add --keep-identity, or first hand the workspace over to someone else (owner command). |
| Aucune identité n’est associée à ce compte. | No identity is linked to this account. |
| Ce compte est géré par l’annuaire : son identité se change là-bas. | This account is managed by the directory: its identity is changed there. |
| Ce compte n’a pas de mot de passe : sans cette identité, plus personne n’y entrerait. | This account has no password: without this identity, no one could sign in to it. |
| ${ownerNeedsIdentity}Confier d’abord l’espace (commande owner), ou ajouter --space-closes : il rouvrira quand cette personne aura associé la bonne identité. | ${ownerNeedsIdentity}First hand the workspace over (owner command), or add --space-closes: it will open again once this person has linked the right identity. |
| Aucun compte à l’adresse non prouvée n’utilise cette adresse. Si un compte la porte avec une identité associée, vérifier que c’est bien celle de la personne (commande identity) ; sinon la retirer, puis recommencer. | No account with an unproven address uses this address. If an account has it with a linked identity, check that it is really the identity of that person (identity command); otherwise remove it, then try again. |
| Indiquer --from, --to, et attester le départ du propriétaire avec --owner-gone. | Give --from and --to, and confirm with --owner-gone that the owner has left. |
| L’administration générale n’est pas installée dans cette base, ou elle est incomplète. Voir docs/operations/administration-generale.md. | The general administration is not installed in this database, or is incomplete. See docs/operations/administration-generale.md. |
| Ce compte n’est pas suspendu par l’administration générale. | This account is not suspended by the general administration. |
| Cette personne n’administre pas Canevif. | This person does not administer Canevif. |
| Ce compte est suspendu. | This account is suspended. |
| Dix personnes au plus administrent Canevif. Retirez-en une d’abord. | At most ten people administer Canevif. First remove one of them. |
| Usage, sur le serveur, avec la configuration de l’installation :   node server/manage-accounts.mjs password --email <adresse>                  mot de passe provisoire, sessions fermées, identité associée retirée (--keep-identity la garde)   node server/manage-accounts.mjs password --email <adresse> --create <nom>   nouveau compte local, par exemple de secours   node server/manage-accounts.mjs identity --email <adresse>                  identités d’organisation associées à un compte   node server/manage-accounts.mjs identity --email <adresse> --remove         les retirer et fermer ses sessions   node server/manage-accounts.mjs address                                     comptes à mot de passe dont l’adresse n’est pas prouvée   node server/manage-accounts.mjs address --email <adresse> --release         libérer cette adresse ; le compte garde son contenu sous une autre   node server/manage-accounts.mjs directory                                   comptes nés avant l’import de l’annuaire   node server/manage-accounts.mjs directory --attach-all                      rattacher ceux qui n’ont ni mot de passe local ni espace   node server/manage-accounts.mjs directory --attach <identifiant> …          rattacher les comptes désignés   node server/manage-accounts.mjs owner --organization <identifiant>          propriétaire d’un espace et personnes qui peuvent le recevoir   node server/manage-accounts.mjs owner --organization <identifiant> --from <ancien propriétaire> --to <membre> --owner-gone                                                                               confier l’espace d’un propriétaire parti pour de bon   node server/manage-accounts.mjs administrator                               personnes qui administrent toute l’installation   node server/manage-accounts.mjs administrator --email <adresse> --add       en désigner une ; --remove pour la retirer   node server/manage-accounts.mjs administrator --email <adresse> --reactivate  lever la suspension d’un compte   node server/manage-accounts.mjs administrator --reset-settings              rendre les réglages généraux à leur état de départ Option commune : --db <adresse postgres://…>, CANEVIF_DB par défaut. | Usage, on the server, with the configuration of the installation:   node server/manage-accounts.mjs password --email <address>                  temporary password, sessions closed, linked identity removed (--keep-identity keeps it)   node server/manage-accounts.mjs password --email <address> --create <name>  new local account, for example for emergencies   node server/manage-accounts.mjs identity --email <address>                  organization identities linked to an account   node server/manage-accounts.mjs identity --email <address> --remove         remove them and close its sessions   node server/manage-accounts.mjs address                                     password accounts whose address is not proven   node server/manage-accounts.mjs address --email <address> --release         release this address; the account keeps its content under another one   node server/manage-accounts.mjs directory                                   accounts created before the directory was imported   node server/manage-accounts.mjs directory --attach-all                      attach those with neither a local password nor a workspace   node server/manage-accounts.mjs directory --attach <identifier> ...         attach the named accounts   node server/manage-accounts.mjs owner --organization <identifier>           owner of a workspace and people who can receive it   node server/manage-accounts.mjs owner --organization <identifier> --from <former owner> --to <member> --owner-gone                                                                               hand over the workspace of an owner who has left for good   node server/manage-accounts.mjs administrator                               people who administer the whole installation   node server/manage-accounts.mjs administrator --email <address> --add       name one; --remove to remove them   node server/manage-accounts.mjs administrator --email <address> --reactivate  lift the suspension of an account   node server/manage-accounts.mjs administrator --reset-settings              put the general settings back to their initial state Common option: --db <postgres://... address>, CANEVIF_DB by default. |
| Réglages généraux rendus à leur état de départ. Les réglages de chaque espace décident seuls. | General settings are back to their initial state. Only the settings of each workspace decide. |
| sans identité d’organisation : ne pourra pas administrer si la connexion devient obligatoire | without an organization identity: will not be able to administer if signing in through the organization becomes mandatory |
| Personnes qui administrent Canevif : ${people.length}. | People who administer Canevif: ${people.length}. |
| associée le ${linkedAt} | linked on ${linkedAt} |
| Identités retirées : ${linked.length}. Sessions fermées : ${endedSessions}. | Identities removed: ${linked.length}. Sessions closed: ${endedSessions}. |
| Identités associées : ${linked.length}. | Linked identities: ${linked.length}. |
| Adresse libérée. Sessions fermées : ${endedSessions}. Le compte garde son mot de passe et son contenu, sous l’adresse : ${replacement} | Address released. Sessions closed: ${endedSessions}. The account keeps its password and its content, under the address: ${replacement} |
| Comptes dont l’adresse n’est pas prouvée : ${accounts.length}. | Accounts whose address is not proven: ${accounts.length}. |
| Espace « ${printable(organization.name)} » confié à : ${label(to)} | Workspace "${printable(organization.name)}" handed over to: ${label(to)} |
| Ancien propriétaire, resté simple membre : ${label(from)} | Former owner, now a simple member: ${label(from)} |
| Espace « ${printable(organization.name)} » Propriétaire : ${label(owner)}${owner.active ? '' : '\tcompte suspendu par l’annuaire'} Membres : | Workspace "${printable(organization.name)}" Owner: ${label(owner)}${owner.active ? '' : '\taccount suspended by the directory'} Members: |
| ne peut pas le recevoir : ${person.obstacle} | cannot receive it: ${inEnglish(person.obstacle)} |
| Compte créé. | Account created. |
| Mot de passe remplacé. Sessions fermées : ${endedSessions}. | Password replaced. Sessions closed: ${endedSessions}. |
| L’identité d’organisation associée est retirée. La personne l’associera de nouveau depuis son compte. | The linked organization identity was removed. The person will link it again from their account. |
| Une identité d’organisation reste associée : vérifier avec la personne que c’est bien la sienne. | An organization identity is still linked: check with the person that it is really theirs. |
| Mot de passe provisoire, affiché une seule fois : ${password} | Temporary password, shown only once: ${password} |
| À remettre par un canal sûr, puis à changer dans « Mon compte ». | Hand it over through a safe channel; the person then changes it in "My account". |
| Comptes rattachés à l’annuaire : ${attached.length}. | Accounts attached to the directory: ${attached.length}. |
| Laissés de côté, car ils gardent un mot de passe local, sont propriétaires d’un espace ou y sont invités : ${kept}. Les désigner un par un avec --attach pour les rattacher. | Left aside, because they keep a local password, own a workspace or are guests in one: ${kept}. Name them one by one with --attach to attach them. |
| mot de passe local | local password |
| propriétaire d’un espace | owner of a workspace |
| Comptes à rattacher : ${accounts.length}. L’annuaire pourra ensuite les suspendre ; leur mot de passe local ne servira plus. | Accounts to attach: ${accounts.length}. The directory will then be able to suspend them; their local password will no longer be used. |
| Analyse annulée. | Analysis cancelled. |
| Une preuve d’édition de note exige une transaction SQLite. | Proof of a note edit requires a SQLite transaction. |
| Une preuve d’édition exige une transaction SQLite. | Proof of an edit requires a SQLite transaction. |
| Un réglage de post-it exige une transaction SQLite. | A sticky note setting requires a SQLite transaction. |
| CANEVIF_OIDC_ISSUER et CANEVIF_PUBLIC_ORIGIN doivent être des adresses https:// complètes, sans compte ni paramètre. | CANEVIF_OIDC_ISSUER and CANEVIF_PUBLIC_ORIGIN must be complete https:// addresses, without an account or a parameter. |
| CANEVIF_OIDC_CLIENT_SECRET_FILE : ce fichier est absent, illisible ou mal formé. Il doit être lisible par le compte 1000 ou le groupe 0, et tenir le secret seul, sur une ligne, sans espace. Avec Compose, son chemin sur l’hôte est CANEVIF_OIDC_SECRET_PATH. | CANEVIF_OIDC_CLIENT_SECRET_FILE: this file is missing, unreadable or malformed. Account 1000 or group 0 must be able to read it, and it must hold the secret alone, on one line, without a space. With Compose, its path on the host is CANEVIF_OIDC_SECRET_PATH. |
| CANEVIF_OIDC_AUTO_LOGIN doit être 0 ou 1. | CANEVIF_OIDC_AUTO_LOGIN must be 0 or 1. |
| Connexion d’entreprise : donner CANEVIF_OIDC_CLIENT_SECRET ou CANEVIF_OIDC_CLIENT_SECRET_FILE, pas les deux. | Single sign-on: give CANEVIF_OIDC_CLIENT_SECRET or CANEVIF_OIDC_CLIENT_SECRET_FILE, not both. |
| Connexion d’entreprise : il faut ensemble CANEVIF_OIDC_ISSUER, CANEVIF_OIDC_CLIENT_ID, un secret (CANEVIF_OIDC_CLIENT_SECRET_FILE), CANEVIF_PUBLIC_ORIGIN en https:// et CANEVIF_SECURE_COOKIES=1. | Single sign-on: these are all needed together: CANEVIF_OIDC_ISSUER, CANEVIF_OIDC_CLIENT_ID, a secret (CANEVIF_OIDC_CLIENT_SECRET_FILE), CANEVIF_PUBLIC_ORIGIN in https:// and CANEVIF_SECURE_COOKIES=1. |
| CANEVIF_OIDC_ISSUER est l’identifiant du fournisseur, sans « /.well-known/… » ; CANEVIF_PUBLIC_ORIGIN n’a pas de chemin. | CANEVIF_OIDC_ISSUER is the identifier of the provider, without "/.well-known/..."; CANEVIF_PUBLIC_ORIGIN has no path. |
| Le classement automatique exige une transaction SQLite. | Automatic classification requires a SQLite transaction. |
| Une modification du planning de détection exige une transaction SQLite. | Changing the detection schedule requires a SQLite transaction. |
| L’analyse parallèle exige une base persistante. | Parallel analysis requires a persistent database. |
| Une modification de la détection exige une transaction SQLite. | Changing the detection requires a SQLite transaction. |
| Le contrat d’administration de cette base est incomplet ou modifié. Rien n’a été changé. | The administration contract of this database is incomplete or modified. Nothing was changed. |
| Le contrat d’administration générale de cette base est incomplet ou modifié. Rien n’a été changé. | The general administration contract of this database is incomplete or modified. Nothing was changed. |
| Aucun espace n’a cet identifiant. | No workspace has this identifier. |
| Cet espace n’a pas de propriétaire. Restaurer une sauvegarde saine. | This workspace has no owner. Restore a sound backup. |
| Le propriétaire de cet espace n’est pas celui que vous indiquez. Relire la liste. | The owner of this workspace is not the one you gave. Read the list again. |
| La personne choisie n’est pas un membre actif de cet espace. | The chosen person is not an active member of this workspace. |
| La personne choisie ne peut pas recevoir l’espace : ${heir.obstacle}. | The chosen person cannot receive the workspace: ${inEnglish(heir.obstacle)}. |
| son propriétaire est suspendu par l’annuaire. Le réactiver dans l’annuaire | its owner is suspended by the directory. Reactivate them in the directory |
| son propriétaire n’est pas lié au fournisseur d’identité. Rétablir cette association | its owner is not linked to the identity provider. Restore this link |
| il n’a pas de propriétaire. Restaurer cette donnée | it has no owner. Restore this data |
| Canevif organization SSO: organization_sso_${reason} · espace ${organizationId} fermé à tous ses membres : ${ownerProblems[reason]}. | Canevif organization SSO: organization_sso_${reason} · workspace ${organizationId} closed to all its members: ${ownerProblems[reason]}. |
| L’espace rouvrira alors sans redémarrage. Les autres espaces sont servis. | The workspace will then open again without a restart. The other workspaces are served. |
| Le relais entre pods exige une clé commune d’au moins 32 octets. | The relay between pods requires a shared key of at least 32 bytes. |
| CANEVIF_KEYS : ce pod n’a pas la même clé que ${name}. Donner le même Secret à tous les pods, ou suivre le changement de clé : docs/operations/postgresql.md. | CANEVIF_KEYS: this pod does not have the same key as ${name}. Give the same Secret to every pod, or follow the key change: docs/operations/postgresql.md. |
| CANEVIF_KEYS : impossible de vérifier que les autres pods ont la même clé${silent.length ? ` ; sans réponse sur le port interne : ${silent.join(', ')}` : ''}. | CANEVIF_KEYS: cannot check that the other pods have the same key${silent.length ? `; no answer on the internal port: ${silent.join(', ')}` : ''}. |
| Un pod n’a pas confirmé ce retrait. | A pod did not confirm this removal. |
| Ce pod s’arrête. | This pod is stopping. |
| Droit retiré pendant la demande. | Access removed during the request. |
| CANEVIF_POD_PORT attend un port de 1024 à 65535, autre que PORT. | CANEVIF_POD_PORT must be a port from 1024 to 65535, other than PORT. |
| CANEVIF_POD_NAME doit donner le nom du pod. | CANEVIF_POD_NAME must give the name of the pod. |
| CANEVIF_POD_IP doit donner l’adresse IP du pod, celle où les autres le joignent. | CANEVIF_POD_IP must give the IP address of the pod, the one where the others reach it. |
| CANEVIF_PODS_MAX attend un nombre de 2 à 64 ; 16 sans réglage. | CANEVIF_PODS_MAX must be a number from 2 to 64; 16 when not set. |
| PostgreSQL ne répond pas : ce pod ne peut pas entrer. | PostgreSQL does not answer: this pod cannot join. |
| Cette base PostgreSQL ne porte pas encore les étapes des pods. Lancer d’abord : node server/postgres/manage.mjs migrate. | This PostgreSQL database does not have the steps for several pods yet. First run: node server/postgres/manage.mjs migrate. |
| PostgreSQL répond, mais ce compte n’a pas ses droits sur la base, sans doute restaurée. Relancer le Job canevif-schema, puis les pods : docs/operations/postgresql.md, « Restaurer ». | PostgreSQL answers, but this account does not have its rights on the database, which was probably restored. Run the canevif-schema Job again, then the pods: docs/operations/postgresql.md. |
| Schéma non chargé | Schema not loaded |
| Schéma figé | Schema frozen |
| PostgreSQL vérifie toujours les clés étrangères. | PostgreSQL always checks foreign keys. |
| Propre à SQLite : écriture de ${name} | SQLite only: writing ${name} |
| Propre à SQLite : PRAGMA ${name} | SQLite only: PRAGMA ${name} |
| Une base PostgreSQL se sauvegarde avec pg_dump (docs/operations/postgresql.md). | A PostgreSQL database is backed up with pg_dump (docs/operations/postgresql.md). |
| Le schéma de la base a changé pendant ce démarrage. Relancer Canevif. | The database schema changed during this startup. Start Canevif again. |
| Cette base PostgreSQL ne porte pas encore le schéma de Canevif. Lancer d’abord : node server/postgres/manage.mjs migrate. | This PostgreSQL database does not have the Canevif schema yet. First run: node server/postgres/manage.mjs migrate. |
| Le compte PostgreSQL de l’application a des droits d’administration. Utiliser le compte réservé au service (docs/operations/postgresql.md). | The PostgreSQL account of the application has administration rights. Use the account reserved for the service (docs/operations/postgresql.md). |
| Le schéma PostgreSQL est figé et ne contient pas : ${sql.slice(0, 160)}. Ajouter une étape (scripts/postgres-schema.mjs) ou installer le contrat voulu. | The PostgreSQL schema is frozen and does not contain: ${sql.slice(0, 160)}. Add a step (scripts/postgres-schema.mjs) or install the contract you need. |
| Le processeur, ou la machine virtuelle, ne convient pas à cette version de PostgreSQL : il manque ${missing.join(', ')}. Les données n’ont pas changé : reprendre la version précédente de Canevif. | The processor, or the virtual machine, does not suit this version of PostgreSQL: it lacks ${missing.join(', ')}. The data did not change: go back to the previous version of Canevif. |
| Ces volumes viennent d’un passage défait ou interrompu : les effacer soi-même, puis lancer scripts/passage-ancien-nom.sh docker passer. | These volumes come from a move that was undone or interrupted: erase them yourself, then run scripts/passage-ancien-nom.sh docker move. |
| Les trois volumes de clés vont ensemble : docs/operations/postgresql.md, « Refaire les mots de passe et le certificat ». Les données n’ont pas changé. | The three key volumes go together: docs/operations/postgresql.md. The data did not change. |
| Le volume ${name} est vide ou nouveau, alors que Canevif a encore ses clés. ${together} | The volume ${name} is empty or new, while Canevif still has its keys. ${together} |
| Le certificat de la base valait du ${ends.map(end => end.toISOString().slice(0, 10)).join(' au ')} : il est refait. Si PostgreSQL tournait déjà, le redémarrer, puis Canevif. | The certificate of the database was valid from ${ends.map(end => end.toISOString().slice(0, 10)).join(' to ')}: it was made again. If PostgreSQL was already running, restart it, then Canevif. |
| Une installation à l’ancien nom est là : lancer scripts/passage-ancien-nom.sh docker passer. Sinon, le volume canevif-cles a été effacé. ${together} | An installation with the former name is here: run scripts/passage-ancien-nom.sh docker move. Otherwise, the volume canevif-cles was erased. ${together} |
| CANEVIF_PROJET doit nommer l’espace de ce Job. | CANEVIF_PROJET must name the namespace of this Job. |
| sans réponse | no answer |
| Secret ${name} créé. | Secret ${name} created. |
| Secret ${name} déjà là : gardé. | Secret ${name} already there: kept. |
| Secret ${name} refusé par le cluster : ${status}. | Secret ${name} refused by the cluster: ${status}. |
| La base PostgreSQL porte l’étape « ${name} », inconnue de cette version de Canevif. Utiliser une version au moins aussi récente. | The PostgreSQL database has the step "${name}", unknown to this version of Canevif. Use a version at least as recent. |
| L’étape « ${name} » de la base PostgreSQL diffère de celle de cette version de Canevif. | The step "${name}" of the PostgreSQL database differs from the one of this version of Canevif. |
| Le schéma PostgreSQL n’est pas à jour (${missing.join(', ')}). Lancer d’abord : node server/postgres/manage.mjs migrate. | The PostgreSQL schema is not up to date (${missing.join(', ')}). First run: node server/postgres/manage.mjs migrate. |
| Une autre maintenance de cette base est en cours. Attendre sa fin, puis relancer. | Another maintenance of this database is in progress. Wait until it ends, then run this again. |
| Canevif sert cette base${reason}. Arrêter le service d’abord : rien n’a changé. | Canevif is using this database${reason}. First stop the service: nothing changed. |
| PostgreSQL 16 ou plus récent est requis. | PostgreSQL 16 or later is required. |
| La base est en ${encoding}, classement ${collation}, caractères ${ctype}. La créer avec : CREATE DATABASE … TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C'. | The database is in ${encoding}, collation ${collation}, character type ${ctype}. Create it with: CREATE DATABASE ... TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C'. |
| Nom de compte PostgreSQL invalide. | Invalid PostgreSQL account name. |
| Le compte ${account} n’existe pas dans PostgreSQL. Le créer d’abord, sans droit particulier. | The account ${account} does not exist in PostgreSQL. First create it, without any special right. |
| Le compte de l’application doit différer du compte propriétaire du schéma. | The account of the application must differ from the account that owns the schema. |
| Une réaction appartient à une note qui n’existe plus : le contrat des réactions n’est pas installé. | A reaction belongs to a note that no longer exists: the reactions contract is not installed. |
| La base est trop occupée pour poser l’étape pendant le service : rien n’a changé. Relancer plus tard. | The database is too busy to install the step while the service runs: nothing changed. Run this again later. |
| L’étape est posée et le service continue, mais un index ou une contrainte n’a pas pu s’achever. Relancer migrate avant de démarrer la nouvelle version. | The step is installed and the service goes on, but an index or a constraint could not be finished. Run migrate again before starting the new version. |
| La version de Canevif qui sert cette base ne supporte pas une colonne de plus. Arrêter le service, ou passer d’abord par une version intermédiaire. Cette étape n’a rien changé. | The version of Canevif that uses this database does not support an extra column. Stop the service, or first go through an intermediate version. This step changed nothing. |
| , et l’étape « ${heavy} » ne s’installe que service arrêté | , and the step "${heavy}" can only be installed while the service is stopped |
| L’administration générale n’est pas installée dans cette base : rien à réparer. | The general administration is not installed in this database: nothing to repair. |
| Un compte suspendu garde des accès ouverts : rien n’a été réparé. Restaurer une sauvegarde saine. | A suspended account still has open access: nothing was repaired. Restore a sound backup. |
| fil annexe arrêté | worker thread stopped |
| adresse postgres://… attendue. Canevif n’ouvre plus de fichier SQLite. | a postgres://... address is expected. Canevif no longer opens SQLite files. |
| le mot de passe se lit dans un fichier (passwordFile), jamais dans l’adresse. | the password is read from a file (passwordFile), never from the address. |
| réglage inconnu « ${name} ». | unknown setting "${name}". |
| ${name} doit être un chemin absolu. | ${name} must be an absolute path. |
| tls n’accepte que « off » ; sans ce réglage, la liaison est chiffrée et vérifiée. | tls only accepts "off"; without this setting, the connection is encrypted and checked. |
| ca et tls=off se contredisent. | ca and tls=off contradict each other. |
| un « % » de l’adresse ne code aucun caractère. Écrire « %25 » pour un vrai %. | a "%" in the address encodes no character. Write "%25" for a real %. |
| compte et base attendus : postgres://compte@hôte:5432/base. | an account and a database are expected: postgres://account@host:5432/database. |
| hôte attendu. | a host is expected. |
| files doit désigner un dossier existant et privé de l’application. | files must be an existing folder, private to the application. |
| Usage, avec le compte propriétaire du schéma :   node server/postgres/manage.mjs migrate --database <postgres://…> --account <compte de l’application> [--contract <nom>]…       installe le schéma ou l’étape qui manque, puis donne ses droits au compte de l’application ;       pendant que Canevif sert, seulement une étape qui ne fait qu’ajouter (sinon : arrêter le service d’abord)   node server/postgres/manage.mjs repair --database <postgres://…>       remet les protections de l’administration générale quand un démarrage les dit perdues ; service arrêté, sauvegarder d’abord  --database vaut par défaut CANEVIF_POSTGRES_OWNER, et --account CANEVIF_POSTGRES_ACCOUNT. Contrats facultatifs : ${contracts.join(', ')}. | Usage, with the account that owns the schema:   node server/postgres/manage.mjs migrate --database <postgres://...> --account <application account> [--contract <name>]...       installs the schema or the missing step, then gives the application account its rights;       while Canevif is running, only a step that merely adds something (otherwise: stop the service first)   node server/postgres/manage.mjs repair --database <postgres://...>       puts back the protections of the general administration when a startup says they are lost; service stopped, back up first  --database defaults to CANEVIF_POSTGRES_OWNER, and --account to CANEVIF_POSTGRES_ACCOUNT. Optional contracts: ${contracts.join(', ')}. |
| Étapes installées : ${added.join(', ')}. | Steps installed: ${added.join(', ')}. |
| Schéma déjà à jour. | Schema already up to date. |
| Protections de l’administration générale remises en place. | Protections of the general administration put back. |
| Accès de comptes suspendus fermés : ${closed}. | Access of suspended accounts closed: ${closed}. |
| Rien à réparer. | Nothing to repair. |
| ${most} pods servent déjà cette base : c’est la limite réglée (CANEVIF_PODS_MAX). Avant de la relever, vérifier les connexions de PostgreSQL. | ${most} pods already use this database: this is the limit that was set (CANEVIF_PODS_MAX). Before raising it, check the PostgreSQL connections. |
| Un autre pod en service porte déjà le nom ${name}. | Another running pod already has the name ${name}. |
| Liaison avec PostgreSQL perdue : ${reason} | Connection to PostgreSQL lost: ${reason} |
| Ce pod n’est plus reconnu : il n’écrit plus. | This pod is no longer recognized: it stops writing. |
| Ce tableau n’appartient plus à ce pod. | This board no longer belongs to this pod. |
| Resservir une lecture demande un seul écrivain à la fois. | Reusing a read requires a single writer at a time. |
| Transaction à rejouer une instruction à la fois | Transaction to be replayed one statement at a time |
| contrôle | check |
| unicité | unique constraint |
| clé primaire | primary key |
| déclencheur ${name} | trigger ${name} |
| clé étrangère de ${table} | foreign key of ${table} |
| contrainte ${name} de ${table} | constraint ${name} of ${table} |
| ${ruleNames[name[0]]} de ${name.slice(2)} | ${ruleNames[name[0]]} of ${name.slice(2)} |
| étiquette de ${contract} | label of ${contract} |
| La base PostgreSQL a perdu des protections de son schéma : ${wrong.slice(0, 5).join(', ')}${wrong.length > 5 ? ` et ${wrong.length - 5} autres` : ''}. Canevif ne la sert pas ainsi. Voir docs/operations/postgresql.md. | The PostgreSQL database has lost protections of its schema: ${wrong.slice(0, 5).join(', ')}${wrong.length > 5 ? ` and ${wrong.length - 5} more` : ''}. Canevif does not serve it this way. See docs/operations/postgresql.md. |
| Liaison avec PostgreSQL perdue : ${error.code ?? error.message} | Connection to PostgreSQL lost: ${error.code ?? error.message} |
| service arrêté | service stopped |
| connexion fermée | connection closed |
| Un autre Canevif sert déjà cette base${holder ? ` (${holder}, depuis ${since.toISOString()})` : ''}. Celui-ci refuse de servir : un seul pod écrit à la fois. | Another Canevif already uses this database${holder ? ` (${holder}, since ${since.toISOString()})` : ''}. This one refuses to serve: only one pod writes at a time. |
| Un autre Canevif écrit encore dans cette base. Celui-ci refuse de servir. | Another Canevif is still writing to this database. This one refuses to serve. |
| Un Canevif seul, ou une maintenance, tient cette base : ce pod refuse de servir. | A single Canevif, or a maintenance, holds this database: this pod refuses to serve. |
| Un autre Canevif a servi cette base pendant la coupure : ce pod s’arrête. | Another Canevif used this database during the interruption: this pod stops. |
| Un autre Canevif écrit encore dans cette base. Ce pod refuse de servir. | Another Canevif is still writing to this database. This pod refuses to serve. |
| Un autre Canevif sert désormais cette base : celui-ci s’arrête. | Another Canevif now uses this database: this one stops. |
| Un autre Canevif a servi cette base pendant la coupure : celui-ci s’arrête. | Another Canevif used this database during the interruption: this one stops. |
| connexion coupée | connection lost |
| PostgreSQL refuse la connexion ou ne répond pas : ${error.code ?? ''} ${error.message} | PostgreSQL refuses the connection or does not answer: ${error.code ?? ''} ${error.message} |
| CANEVIF_PREVIOUS_STATIC doit être le chemin absolu du dossier dist de la version précédente. | CANEVIF_PREVIOUS_STATIC must be the absolute path of the dist folder of the previous version. |
| la clé « ${name} » est illisible (${error.code}). | the key "${name}" cannot be read (${error.code}). |
| la clé « ${name} » doit tenir en 64 caractères hexadécimaux tirés au sort : openssl rand -hex 32. | the key "${name}" must be 64 random hexadecimal characters: openssl rand -hex 32. |
| plusieurs pods partagent des clés, à monter depuis un Secret. Voir docs/operations/postgresql.md. | several pods share keys, to be mounted from a Secret. See docs/operations/postgresql.md. |
| chemin absolu d’un dossier attendu. | the absolute path of a folder is expected. |
| la clé « current » manque. Voir docs/operations/postgresql.md. | the key "current" is missing. See docs/operations/postgresql.md. |
| « accepted » répète « current » : la retirer, ou y mettre l’autre clé de la rotation. | "accepted" repeats "current": remove it, or put the other key of the rotation in it. |
| la clé « visitor-link-key » est illisible (${error.code}). | the key "visitor-link-key" cannot be read (${error.code}). |
| « visitor-link-key » reprend tel quel l’ancien fichier de 32 octets. | "visitor-link-key" takes the former 32-byte file as it is. |
| CANEVIF_PUBLIC_ORIGIN doit être une adresse comme https://tableau.exemple.fr, en minuscules, sans chemin, sans port 443 écrit, sans accent ni « ? ». | CANEVIF_PUBLIC_ORIGIN must be an address like https://board.example.com, in lowercase, without a path, without port 443 written, without accents or "?". |
| CANEVIF_TRUSTED_PROXY_IPS demande des adresses IP exactes, séparées par des virgules : une plage comme 10.0.0.0/8 n’est pas acceptée. | CANEVIF_TRUSTED_PROXY_IPS needs exact IP addresses, separated by commas: a range like 10.0.0.0/8 is not accepted. |
| Cette base n’a pas encore reçu la version 1.0.6. | This database has not received version 1.0.6 yet. |
| --jusqu-a attend une date, par exemple 2026-12-29T18:00:00Z. | --until needs a date, for example 2026-12-29T18:00:00Z. |
| inchangé | unchanged |
| modifié depuis | changed since |
| avec un lien | with a link |
| Tableaux de cellules à relire : ${tables.length}. | Cell tables to review: ${tables.length}. |
| Une écriture par ensembles n’a pas touché chacun de ses objets. | A grouped write did not touch each of its objects. |
| Utilisateur d’annuaire introuvable. | Directory user not found. |
| Organisation d’annuaire introuvable. | Directory organization not found. |
| Un identifiant de cet utilisateur est déjà utilisé. | An identifier of this user is already in use. |
| Un compte désigné est invité dans l’espace. Convertissez-le d’abord en membre. Rien n’a été rattaché. | A named account is a guest in the workspace. First turn it into a member. Nothing was attached. |
| Un compte désigné n’a pas d’identité SSO chez cet émetteur, ou il est déjà géré. Rien n’a été rattaché. | A named account has no SSO identity with this issuer, or is already managed. Nothing was attached. |
| Un identifiant externe OIDC valide est requis. | A valid external OIDC identifier is required. |
| Groupe d’annuaire introuvable. | Directory group not found. |
| Un membre du groupe ne correspond pas à un utilisateur de cet annuaire. | A member of the group does not match a user of this directory. |
| Ce nom ou identifiant externe de groupe est déjà utilisé dans l’annuaire. | This group name or external identifier is already in use in the directory. |
| L’annuaire a atteint la limite de ${groupLimit} groupes. | The directory has reached the limit of ${groupLimit} groups. |
| Un groupe peut contenir au plus ${memberLimit} membres. | A group can have at most ${memberLimit} members. |
| Le nom du groupe est invalide. | The group name is invalid. |
| Le nom du groupe doit contenir entre 1 et 100 caractères. | The group name must have between 1 and 100 characters. |
| L’identifiant externe du groupe est invalide. | The external identifier of the group is invalid. |
| La modification de groupe est invalide. | The group change is invalid. |
| Ce chemin de groupe SCIM n’est pas pris en charge. | This SCIM group path is not supported. |
| Cet attribut de groupe ne peut pas être retiré ou modifié. | This group attribute cannot be removed or changed. |
| Utilisez un filtre d’égalité sur displayName ou externalId avec une chaîne JSON. | Use an equality filter on displayName or externalId with a JSON string. |
| Un objet JSON est attendu. | A JSON object is expected. |
| Un attribut SCIM est présent plusieurs fois. | A SCIM attribute appears more than once. |
| Un attribut SCIM n’est pas pris en charge. | A SCIM attribute is not supported. |
| Le schéma SCIM de la requête est invalide. | The SCIM schema of the request is invalid. |
| Renseignez un nom de groupe valide. | Give a valid group name. |
| Le nom du groupe doit contenir de 1 à ${displayNameLimit} caractères. | The group name must have from 1 to ${displayNameLimit} characters. |
| externalId doit contenir de 1 à 255 caractères ASCII visibles. | externalId must have from 1 to 255 visible ASCII characters. |
| Un membre doit désigner un identifiant utilisateur SCIM valide. | A member must name a valid SCIM user identifier. |
| Indiquez au plus ${scimGroupMemberLimit} membres utilisateur par opération. | Give at most ${scimGroupMemberLimit} user members per operation. |
| Le groupe accepte uniquement des utilisateurs comme membres. | The group only accepts users as members. |
| Une information de membre SCIM est invalide. | A piece of SCIM member information is invalid. |
| Le PATCH doit contenir de 1 à ${patchLimit} opérations. | The PATCH must have from 1 to ${patchLimit} operations. |
| Utilisez une opération add, replace ou remove. | Use an add, replace or remove operation. |
| Indiquez le chemin du retrait SCIM. | Give the path of the SCIM removal. |
| Indiquez une seule cible de retrait. | Give a single removal target. |
| Indiquez les membres à retirer. | Give the members to remove. |
| Indiquez la valeur de la modification. | Give the value of the change. |
| Une modification sans chemin doit contenir au moins un attribut. | A change without a path must have at least one attribute. |
| La pagination SCIM est invalide. | The SCIM pagination is invalid. |
| Un paramètre de recherche SCIM est répété ou non pris en charge. | A SCIM search parameter is repeated or not supported. |
| Seul l’attribut members peut être exclu. | Only the members attribute can be excluded. |
| CANEVIF_SCIM_DIRECTORY_ID et CANEVIF_SCIM_ORGANIZATION_ID doivent être deux UUID. | CANEVIF_SCIM_DIRECTORY_ID and CANEVIF_SCIM_ORGANIZATION_ID must be two UUIDs. |
| L’annuaire SCIM demande CANEVIF_PUBLIC_ORIGIN en https:// et CANEVIF_SECURE_COOKIES=1. | The SCIM directory needs CANEVIF_PUBLIC_ORIGIN in https:// and CANEVIF_SECURE_COOKIES=1. |
| CANEVIF_SCIM_TOKEN_SHA256 doit être l’empreinte SHA-256 du jeton : 64 caractères de 0 à 9 et de a à f. | CANEVIF_SCIM_TOKEN_SHA256 must be the SHA-256 hash of the token: 64 characters from 0 to 9 and a to f. |
| CANEVIF_SCIM_TOKEN_EXPIRES_AT doit être une date UTC comme 2027-06-30T00:00:00Z. | CANEVIF_SCIM_TOKEN_EXPIRES_AT must be a UTC date like 2027-06-30T00:00:00Z. |
| CANEVIF_SCIM_BIND_OIDC_SUBJECT n’accepte que 1, et demande la connexion d’entreprise. | CANEVIF_SCIM_BIND_OIDC_SUBJECT only accepts 1, and needs single sign-on. |
| CANEVIF_SCIM_ENROLL_MEMBERS doit être 0 ou 1. | CANEVIF_SCIM_ENROLL_MEMBERS must be 0 or 1. |
| Le jeton SCIM est absent ou invalide. | The SCIM token is missing or invalid. |
| Méthode SCIM indisponible pour cette ressource. | SCIM method not available for this resource. |
| Envoyez le corps SCIM au format JSON UTF-8. | Send the SCIM body as UTF-8 JSON. |
| La taille du corps SCIM est invalide. | The size of the SCIM body is invalid. |
| Le corps SCIM dépasse la taille autorisée. | The SCIM body is larger than allowed. |
| Le corps SCIM doit être du JSON UTF-8 valide. | The SCIM body must be valid UTF-8 JSON. |
| Jeton dédié au provisionnement SCIM. | Token dedicated to SCIM provisioning. |
| Comptes provisionnés dans l’organisation configurée. | Accounts provisioned in the configured organization. |
| Attributs pris en charge pour les comptes gérés. | Attributes supported for managed accounts. |
| Groupes d’utilisateurs gérés dans l’annuaire de l’organisation. | Groups of users managed in the organization directory. |
| Groupes de comptes directement provisionnés. | Groups of directly provisioned accounts. |
| Cette ressource SCIM n’accepte pas de paramètres de requête. | This SCIM resource does not accept query parameters. |
| La condition HTTP sur cette ressource SCIM a échoué. | The HTTP condition on this SCIM resource failed. |
| Canevif SCIM : le jeton de l’annuaire a expiré le ${new Date(options.expiresAt).toISOString()}. Les arrivées, les départs et les groupes ne sont plus reçus. Donner un jeton neuf : CANEVIF_SCIM_TOKEN_SHA256 et CANEVIF_SCIM_TOKEN_EXPIRES_AT, puis redémarrer. | Canevif SCIM: the directory token expired on ${new Date(options.expiresAt).toISOString()}. Arrivals, departures and groups are no longer received. Give a new token: CANEVIF_SCIM_TOKEN_SHA256 and CANEVIF_SCIM_TOKEN_EXPIRES_AT, then restart. |
| Le filtrage est indisponible sur cette ressource de découverte. | Filtering is not available on this discovery resource. |
| Le service SCIM n’a pas pu traiter la demande. | The SCIM service could not process the request. |
| Utilisez un filtre d’égalité sur userName ou externalId avec une chaîne JSON. | Use an equality filter on userName or externalId with a JSON string. |
| userName doit être une adresse e-mail valide. | userName must be a valid email address. |
| active doit être un booléen. | active must be a boolean. |
| Le nom doit contenir au plus ${displayNameLimit} caractères valides. | The name must have at most ${displayNameLimit} valid characters. |
| Une seule adresse e-mail est prise en charge. | Only one email address is supported. |
| L’adresse e-mail principale doit correspondre à userName. | The primary email address must match userName. |
| Le type de l’adresse e-mail est invalide. | The type of the email address is invalid. |
| Renseignez le nom affiché. | Give the display name. |
| Cet attribut d’identité ne peut pas être modifié. | This identity attribute cannot be changed. |
| Cet attribut ne peut pas être sélectionné. | This attribute cannot be selected. |
| Le PATCH doit contenir de 1 à 16 opérations. | The PATCH must have from 1 to 16 operations. |
| Utilisez une opération add ou replace avec une valeur. | Use an add or replace operation with a value. |
| Le chemin SCIM est invalide. | The SCIM path is invalid. |
| Canevif : ${name} n’est pas compris et reste sans effet. Écrire 1 pour activer, 0 pour laisser éteint. | Canevif: ${name} is not understood and has no effect. Write 1 to turn it on, 0 to leave it off. |
| PORT doit être un nombre entre 0 et 65535. | PORT must be a number between 0 and 65535. |
| CANEVIF_DEPARTURE_MS doit être un nombre de millisecondes entre 0 et 20000. | CANEVIF_DEPARTURE_MS must be a number of milliseconds between 0 and 20000. |
| un autre programme utilise déjà ce port. L’arrêter, ou en choisir un autre avec PORT. | another program already uses this port. Stop it, or choose another port with PORT. |
| ce port est réservé au système. En choisir un autre avec PORT, au-dessus de 1024. | this port is reserved for the system. Choose another one with PORT, above 1024. |
| cette machine n’a pas cette adresse. Vérifier HOST. | this machine does not have this address. Check HOST. |
| cette adresse est introuvable. Vérifier HOST. | this address was not found. Check HOST. |
| le port réservé aux autres pods ne s’ouvre pas. Vérifier CANEVIF_POD_PORT et CANEVIF_POD_IP. | the port reserved for the other pods does not open. Check CANEVIF_POD_PORT and CANEVIF_POD_IP. |
| Canevif ne démarre pas : ${cause} (${error.code}, ${error.address ?? error.hostname ?? 'adresse par défaut'}${error.port === undefined ? '' : `:${error.port}`}) | Canevif does not start: ${cause} (${error.code}, ${error.address ?? error.hostname ?? 'default address'}${error.port === undefined ? '' : `:${error.port}`}) |
| Canevif ne démarre pas : ${errorName(error)} ${error.stack.split(' ').filter(line => /^\s+at /u.test(line)).join(' ')} | Canevif does not start: ${errorName(error)} ${error.stack.split(' ').filter(line => /^\s+at /u.test(line)).join(' ')} |
| Canevif ne démarre pas : ${error.message}${typeof error.code === 'string' ? ` (${error.code})` : ''} | Canevif does not start: ${error.message}${typeof error.code === 'string' ? ` (${error.code})` : ''} |
| Le schéma de la base ne correspond à aucun assemblage connu de cette version. | The database schema matches no known combination of this version. |
| Un reçu compensatoire de réactions est incohérent. | A compensating receipt of reactions is inconsistent. |
| Une réaction appartient à une incarnation de note inactive. | A reaction belongs to an inactive incarnation of a note. |
| CANEVIF_HSTS_SECONDS doit être un nombre entier de secondes, de 0 (faire oublier) à 63072000. | CANEVIF_HSTS_SECONDS must be a whole number of seconds, from 0 (to be forgotten) to 63072000. |
| Le nom du fichier s’écrit en minuscules, chiffres et tirets. | The file name is written in lowercase letters, digits and hyphens. |
| La catégorie est inconnue. | The category is unknown. |
| Une autre catégorie est inconnue ou répétée. | Another category is unknown or repeated. |
| Les mots voisins tiennent en ${keywordLimit} caractères. | The related words take at most ${keywordLimit} characters. |
| La durée et le nombre de personnes ne sont pas traduits. | The duration and the number of people are not translated. |
| Un modèle traduit ne peut pas encore contenir « ${part} ». | A translated template cannot contain "${part}" yet. |
| Le texte « ${value} » n’est pas traduit. | The text "${value}" is not translated. |
| Modèle ${file} : ${error.message} | Template ${file}: ${error.message} |
| La capture des jalons exige une transaction SQLite. | Capturing milestones requires a SQLite transaction. |
| La restauration des jalons exige une transaction SQLite. | Restoring milestones requires a SQLite transaction. |
| CANEVIF_VERSION_EMBEDS demande CANEVIF_PUBLIC_ORIGIN en https://, avec un nom plutôt qu’une adresse IP, et CANEVIF_SECURE_COOKIES=1. | CANEVIF_VERSION_EMBEDS needs CANEVIF_PUBLIC_ORIGIN in https://, with a name rather than an IP address, and CANEVIF_SECURE_COOKIES=1. |
| La clé des liens visiteurs (${path}) ne peut pas servir : ${why}. Leurs adresses ne se réaffichent plus. Elle doit appartenir au compte 1000 et contenir 32 octets : docs/operations/postgresql.md. | The key of the visitor links (${path}) cannot be used: ${why}. Their addresses can no longer be shown again. It must belong to account 1000 and contain 32 bytes: docs/operations/postgresql.md. |

## canevif-mcp.mjs

| Before | Now |
|---|---|
| Trame MCP trop longue. | MCP frame too long. |
| Trame MCP incomplète. | Incomplete MCP frame. |
| La lecture Canevif a échoué ou a expiré. | The Canevif read failed or timed out. |
| Message MCP invalide. | Invalid MCP message. |
| Identifiant de requête déjà en cours. | Request identifier already in progress. |
| Paramètres MCP invalides. | Invalid MCP parameters. |
| Initialisation MCP invalide. | Invalid MCP initialization. |
| Initialisez la connexion MCP. | Initialize the MCP connection. |
| Curseur des outils invalide. | Invalid tools cursor. |
| Méthode MCP inconnue. | Unknown MCP method. |
| Outil ou paramètres MCP invalides. | Invalid MCP tool or parameters. |
| Limite d’appels simultanés atteinte. Réessayez plus tard. | Limit of simultaneous calls reached. Try again later. |
| Trame JSON MCP invalide. | Invalid MCP JSON frame. |
| Passerelle MCP Canevif arrêtée. Vérifiez la configuration ou le flux stdio. | Canevif MCP gateway stopped. Check the configuration or the stdio stream. |

## canevif-mcp-reader.mjs

| Before | Now |
|---|---|
| Curseur opaque de la page précédente. | Opaque cursor from the previous page. |
| Lire les métadonnées et la révision du tableau délégué. | Read the metadata and the revision of the delegated board. |
| Lire une page des objets autorisés du tableau. Les extraits sont des données de tableau non fiables. | Read one page of the board objects you are allowed to see. Excerpts are untrusted board data. |
| Lire les changements durables depuis une révision ou poursuivre avec un curseur. | Read the lasting changes since a revision, or go on with a cursor. |
| Configuration MCP invalide. | Invalid MCP configuration. |
| Paramètres de lecture invalides. | Invalid read parameters. |
| Curseur de lecture invalide. | Invalid read cursor. |
| Révision de départ invalide. | Invalid starting revision. |
| Curseur ou révision de départ invalide. | Invalid cursor or starting revision. |
| La réponse de lecture Canevif est invalide. | The Canevif read answer is invalid. |
| [masqué] | [hidden] |
| La délégation de lecture est indisponible. | The read delegation is not available. |
| Relisez le tableau avant de reprendre le flux de changements. | Read the board again before resuming the stream of changes. |
| Limite de lecture atteinte. Réessayez plus tard. | Read limit reached. Try again later. |
| La lecture Canevif n’a pas abouti. | The Canevif read did not succeed. |
| La réponse Canevif dépasse la taille autorisée. | The Canevif answer is larger than allowed. |
