# Messages des programmes : ancien texte, nouveau texte

Depuis la 1.0.12, un programme qui ne peut parler qu’une langue parle anglais ([règle](langues.md#one-language-only-programs)). Cette page dit ce qu’est devenu chaque message, pour corriger un guide ou retrouver une ancienne capture.

Ce que les programmes demandent au clavier accepte les deux langues : `YES` ou `OUI`, `ERASE` ou `EFFACER`, `OLD` ou `ANCIENNE`, `NEW` ou `NOUVELLE`. Rien d’autre ne change de nom : fichiers, dossiers de copie, volumes, ressources Kubernetes et variables gardent le leur.

## Options

Les anciens noms marchent toujours. Les messages citent les nouveaux.

| Script | Ancien nom | Nouveau nom |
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

`$variable` et `$(…)` remplacent ce que le script écrit à cet endroit.

## installer.ps1

| Ancien | Nouveau |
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

| Ancien | Nouveau |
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

| Ancien | Nouveau |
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

| Ancien | Nouveau |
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

| Ancien | Nouveau |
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
