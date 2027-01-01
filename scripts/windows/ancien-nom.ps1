# L'ancien nom de Canevif, au seul endroit où les scripts Windows le gardent : ils passent une installation qui le porte encore au nouveau
# nom, et savent y revenir. Le serveur a le même fichier : server/former-name.mjs.
$ancienNom = 'monapp'
$ancienDossier = '/var/lib/monapp'
$ancienneOrigine = 'MONAPP_PUBLIC_ORIGIN'

# Un réglage d'avant sous son nom d'aujourd'hui, sinon $null. Oublié, il rouvrirait par exemple une inscription fermée.
function Nom-Du-Reglage([string]$nom) { if ($nom -cmatch '^(MONAPP|CANEVIF)_(.+)$') { return "CANEVIF_$($Matches[2])" } else { return $null } }

# Joué par bash dans l'image de PostgreSQL : /de, en lecture seule, passe dans /vers. Rien ne s'efface.
# La base remplace celle de /vers, mise de côté dans un dossier .avant-… du même volume. Pour le reste, seul ce qui manque dans /vers s'ajoute.
# Sans accent : Windows PowerShell 5.1 ne les transmettrait pas à kubectl.
$copieDeVolume = @'
set -euo pipefail
entrees() { find "$1" -mindepth 1 -maxdepth 1 ! -name lost+found ! -name '.avant-*' ! -name '.copie*' "${@:2}"; }
releve() { cd "$1"; find . -mindepth 1 \( -name lost+found -o -name '.avant-*' -o -name '.copie*' \) -prune -o \( -type d -printf 'd %m %P\n' -o -type l -printf 'l %l %P\n' -o -type f -printf 'f %m %s %P\n' \) | LC_ALL=C sort
  find . \( -name lost+found -o -name '.avant-*' -o -name '.copie*' \) -prune -o -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum; }
garder=mode,timestamps,links
# Avec Docker, le dossier du volume lui-meme garde son compte ; Kubernetes le regle seul.
if [ "$(id -u)" = 0 ]; then garder=$garder,ownership; chown --reference=/de /vers; chmod --reference=/de /vers; fi
if [ -d /de/userdata ]; then
  [ ! -e /de/userdata/postmaster.pid ] && LC_ALL=C pg_controldata /de/userdata | grep -q '^Database cluster state: *shut down$' || { echo 'The database was not shut down cleanly.' >&2; exit 4; }
  # Avant de rien deplacer : une coupure a cet instant laisse la marque.
  : > /vers/.copie-en-cours
  if [ -n "$(entrees /vers -print -quit)" ]; then
    cote="/vers/.avant-$(date -u +%Y%m%d-%H%M%S)"; mkdir "$cote"
    entrees /vers -exec mv -t "$cote" {} +
  fi
  entrees /de -exec cp -R --no-dereference --preserve=$garder -t /vers {} +
  [ "$(releve /de | sha256sum)" = "$(releve /vers | sha256sum)" ] || { echo 'The copy differs from the original.' >&2; exit 5; }
  sync
  rm /vers/.copie-en-cours
else
  # Chaque piece arrive entiere, sous un autre nom, avant de prendre sa place.
  rm -rf /vers/.copie-piece
  entrees /de -print0 | while IFS= read -r -d '' piece; do
    nom=$(basename "$piece")
    [ ! -e "/vers/$nom" ] || continue
    cp -R --no-dereference --preserve=$garder "$piece" /vers/.copie-piece
    sync
    mv -T /vers/.copie-piece "/vers/$nom"
  done
fi
sync
echo 'Copied.'
'@

# --- Ce que le passage laisse derrière lui --------------------------------------------------------------------------------------------
# Deux listes fermées. Ce qui ne sert plus part seul, une fois Canevif en service. Ce qui contient des données ne part qu'avec -EffacerAncienNom.

# Écrits avant toute demande d'accord. $perdu : ce que contiennent les volumes. Rend la main seulement si la personne tape le mot exact.
function Accorder-Effacement([string[]]$noms, [string]$perdu, [string]$servi) {
  Dire ''
  Dire "Canevif serves $servi."
  Dire 'READ THIS: the following will be erased for good, without a copy:'
  foreach ($nom in $noms) { Dire "  $nom" }
  Dire $perdu
  Dire 'After that, going back to a version from before the change of name will no longer be possible. Your current data is not touched.'
  # Le mot d'avant la 1.0.12 vaut toujours : des notes et des habitudes le gardent.
  $reponse = "$(Read-Host 'Type ERASE to continue')"
  if ($reponse -cne 'ERASE' -and $reponse -cne 'EFFACER') { throw 'Nothing was erased.' }
}
# La version d'avant porte l'ancien nom : -Retour ne la propose plus. Avant d'effacer : une coupure ne laisse pas un retour promis à moitié.
function Oublier-Ancienne($etat, [bool]$ancienne) { if ($ancienne) { $etat.avant = ''; Ecrire-Etat $etat } }

# Kubernetes. Les seuls volumes que les versions d'avant 17b1daa ont créés.
$anciensVolumes = @('data', 'postgres', 'postgres-sauvegarde' | ForEach-Object { "$ancienNom-$_" })
$anciensProgrammes = @('', '-schema', '-postgres', '-postgres-sauvegarde' | ForEach-Object { "$ancienNom$_" })
function Note-De-Lespace([string]$nom) {
  $lieu = Kube-Objet @('get', 'namespace', $espace)
  if (-not $lieu -or -not $lieu.metadata.PSObject.Properties['annotations'] -or -not $lieu.metadata.annotations -or -not $lieu.metadata.annotations.PSObject.Properties[$nom]) { return '' }
  return "$($lieu.metadata.annotations.$nom)"
}
# Tout nom cité par un programme de l'espace, même arrêté : réglages, mots de passe, volumes.
function Noms-Cites {
  $programmes = Kube @('-n', $espace, 'get', 'deployment,statefulset,cronjob,job,pod', '-o', 'json')
  return @([regex]::Matches($programmes, '"(?:name|claimName|secretName)":\s*"([^"]+)"') | ForEach-Object { $_.Groups[1].Value })
}
function Noms-Poses([string[]]$arguments) { return @((Kube (@('-n', $espace, 'get') + $arguments + @('-o', 'name'))) -split "`n" | ForEach-Object { $_.Trim() -replace '^[^/]*/', '' } | Where-Object { $_ }) }
# Le certificat de l'ancienne base, s'il a été fabriqué ici. Aucun secret n'est lu : seulement son nom.
function Ancien-Certificat { return @(Noms-Poses @('secret', '-l', 'app.kubernetes.io/name=canevif-cles', '--field-selector', 'type=kubernetes.io/tls') | Where-Object { $_ -eq "$ancienNom-postgres-tls" }) }
# Pourquoi l'ancien nom sert peut-être encore ; vide si Canevif sert seul, depuis ses propres données.
function Doute-Sur-Lespace {
  if (Note-De-Lespace 'canevif/essai') { return 'a rollback to the previous version was interrupted. First run the script again without options' }
  if ((Donnees-Chez) -ne $nouveauNom) { return "the current data is not recorded under the name '$nouveauNom'" }
  $restent = @(Noms-Poses @('deployment,statefulset,cronjob,job,pod', '-l', "app.kubernetes.io/name in ($($anciensProgrammes -join ','))"))
  if ($restent.Count) { return "programs of the former version are still there: $($restent -join ', ')" }
  return ''
}
# Chaque version nomme ses réglages d'après leur contenu, et -Retour repose ceux de la sienne : seuls ceux d'aujourd'hui servent.
function Ranger-Espace([switch]$SansConseil) {
  try {
    if (Doute-Sur-Lespace) { return }
    # Gardés par une copie ou un contrôle manqué, pour qui voulait les lire : ils retiennent les anciens volumes.
    Kube @('-n', $espace, 'delete', 'pod', '-l', 'app.kubernetes.io/name=canevif-copie', '--wait=true') | Out-Null
    $cites = Noms-Cites
    # « canevif-cles-script » : le programme des clés, dans l'image de Canevif depuis la 1.0.0.
    $cartes = @(Noms-Poses @('configmap', '-l', 'app.kubernetes.io/name in (canevif,canevif-reglages)') | Where-Object { ($_ -cmatch "^($nouveauNom|$ancienNom)(-postgres|-postgres-sauvegarde)?-[0-9a-z]{10}`$" -or $_ -ceq 'canevif-cles-script') -and $cites -notcontains $_ })
    if ($cartes.Count) { Kube (@('-n', $espace, 'delete', 'configmap') + $cartes + @('--ignore-not-found')) | Out-Null }
    $certificat = @(Ancien-Certificat | Where-Object { $cites -notcontains $_ })
    if ($certificat.Count) { Kube (@('-n', $espace, 'delete', 'secret') + $certificat + @('--ignore-not-found')) | Out-Null }
    if ($cartes.Count + $certificat.Count) { Dire "Leftovers of a former version removed, they were no longer used: $(($cartes + $certificat) -join ', ')." }
    $volumes = @(Noms-Poses @('persistentvolumeclaim') | Where-Object { $anciensVolumes -contains $_ })
    if ($volumes.Count -and -not $SansConseil) { Dire "The volumes from before the change of name are kept, for a rollback: $($volumes -join ', '). To erase them once you no longer want them: canevif-kubernetes.ps1$option -EraseOldName" }
  } catch { Dire "Leftovers of a former version could not be removed. They do no harm: the next update will try again. $_" }
}
# Lu dans un pod court, l'ancien volume en lecture seule. Sans accent, comme la copie.
$lectureDeVolume = @'
set -euo pipefail
if [ -e /de/.copie-en-cours ]; then echo etat=incomplet; exit 0; fi
if [ -d /de/userdata ]; then
  LC_ALL=C pg_controldata /de/userdata | sed -n 's/^Database system identifier: *\([0-9]*\)$/base=\1/p'
  date -u -r /de/userdata/global/pg_control '+jour=%Y-%m-%d %H:%M UTC'
  stat -c 'arret=%Y' /de/userdata/global/pg_control
  # A part : dans echo, une lecture manquee passerait pour une reponse vide.
  cotes=$(find /de -mindepth 1 -maxdepth 1 -name '.avant-*' | wc -l); echo "cotes=$cotes"
fi
if [ -e /de/visitor-link-key ] && [ ! -s /de/visitor-link-key ]; then echo cle=vide
elif [ -e /de/visitor-link-key ]; then cle=$(sha256sum < /de/visitor-link-key | cut -c1-64); echo "cle=$cle"; fi
echo etat=lu
'@
# Un retour complet remplace l'ancienne base par celle d'aujourd'hui, et met de côté ce qu'elle contenait : l'effacement le compte ensuite.
function Retour-Entier {
  $gardee = (Lire-Etat).avant
  $ancienne = $false
  if ($gardee) { try { $ancienne = (Famille-De $gardee) -eq $ancienNom } catch { } }
  # -Retour mène à une version au nouveau nom : il ne reprendrait jamais l'ancien volume, et le même refus reviendrait.
  if (-not $ancienne) { return "The version kept for -Rollback no longer uses these volumes: this script can therefore neither use them nor erase them safely. Leave them: they do not get in the way of Canevif and only take up space." }
  return "To continue: run canevif-kubernetes.ps1$option -Rollback to the end, look there at what you want to keep, run -Rollback again to come back here, then -EraseOldName."
}
function Lire-Ancien-Volume([string]$volume, $pod, [string]$outil) {
  $lu = Jouer-Sur-Volumes "controle-$volume" $pod $outil $lectureDeVolume $volume ''
  Kube @('-n', $espace, 'delete', 'pod', "controle-$volume", '--ignore-not-found', '--wait=true') | Out-Null
  $dit = @{ base = ''; jour = ''; arret = ''; cotes = '0'; cle = ''; etat = '' }
  foreach ($ligne in "$($lu.journal)" -split "`n") { if ($ligne.Trim() -match '^(base|jour|arret|cotes|cle|etat)=(.+)$') { $dit[$Matches[1]] = $Matches[2] } }
  if ($lu.phase -eq 'Succeeded' -and $dit.etat -eq 'incomplet') { throw "Nothing was erased: the volume '$volume' is incomplete, a rollback was interrupted there. $(Retour-Entier)" }
  if ($lu.phase -ne 'Succeeded' -or $dit.etat -ne 'lu') { throw "Nothing was erased: the volume '$volume' could not be read. $($lu.journal)" }
  return $dit
}
function Effacer-Espace {
  if (-not (En-Place)) { throw 'Nothing was erased: Canevif is not running. First start it again, without options.' }
  $doute = Doute-Sur-Lespace
  if ($doute) { throw "Nothing was erased: $doute." }
  $etat = Lire-Etat
  if ($etat.actuelle -and (Famille-De $etat.actuelle) -ne $nouveauNom) { throw 'Nothing was erased: a change of version is not finished on this PC. First run the script again without options.' }
  if (-not (Sert $nouveauNom)) { throw 'Nothing was erased: Canevif does not fully answer. Wait a minute, or run it again without options.' }
  Ranger-Espace -SansConseil
  $volumes = @(Noms-Poses @('persistentvolumeclaim') | Where-Object { $anciensVolumes -contains $_ })
  if (-not $volumes.Count) { Dire 'No volume under the former name in this namespace: there is nothing to erase.'; return }
  $connus = @(Noms-Poses @('persistentvolumeclaim', '-l', "app.kubernetes.io/name in ($ancienNom,$ancienNom-postgres,$ancienNom-postgres-sauvegarde)"))
  $inconnus = @($volumes | Where-Object { $connus -notcontains $_ })
  if ($inconnus.Count) { throw "Nothing was erased: without the Canevif label, $($inconnus -join ', ') may belong to another program. Look at it, and erase it yourself if it is no longer used." }
  $cites = Noms-Cites
  $servent = @($volumes | Where-Object { $cites -contains $_ })
  if ($servent.Count) { throw "Nothing was erased: a program still uses $($servent -join ', ')." }
  # La base en service : son volume, son contenu, et sa parenté avec l'ancienne. Une base neuve ou à moitié copiée n'a pas tout.
  $base = Kube-Objet @('-n', $espace, 'get', 'statefulset', "$nouveauNom-postgres")
  $monte = @($base.spec.template.spec.volumes | Where-Object { $_.PSObject.Properties['persistentVolumeClaim'] } | ForEach-Object { $_.persistentVolumeClaim.claimName })
  if ($monte.Count -ne 1 -or $monte[0] -ne "$nouveauNom-postgres") { throw "Nothing was erased: the running database is not in the volume '$nouveauNom-postgres'." }
  $dans = @('-n', $espace, 'exec', "$nouveauNom-postgres-0", '-c', 'postgres', '--')
  # Avec elle, l'instant où ses fichiers sont nés dans ce volume : celui de la copie. Vide ou 0 si le disque ne le dit pas.
  $identite = Kube ($dans + @('bash', '-c', '[ ! -e /var/lib/pgsql/data/.copie-en-cours ] && stat -c copie=%W /var/lib/pgsql/data/userdata/PG_VERSION && LC_ALL=C pg_controldata /var/lib/pgsql/data/userdata | grep ^Database.system.identifier')) -Tolerer
  if ($LASTEXITCODE -ne 0 -or $identite -notmatch '(\d{10,})\s*$') { throw 'Nothing was erased: the running database is incomplete or does not answer.' }
  $lue, $identite = $identite, $Matches[1]
  $copie = if ($lue -match 'copie=(\d+)') { [long]$Matches[1] } else { 0 }
  $combien = Kube ($dans + @('psql', '--no-psqlrc', '-q', '-At', '-v', 'ON_ERROR_STOP=1', 'canevif', '-c', 'SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM boards)')) -Tolerer
  if ($LASTEXITCODE -ne 0 -or $combien -notmatch '^(\d+)\|(\d+)$') { throw 'Nothing was erased: the running database does not answer.' }
  $comptes, $tableaux = $Matches[1], $Matches[2]
  if ($comptes -eq '0') { throw 'Nothing was erased: the running database has no account. Your data may be in the former volumes.' }
  $outil = $base.spec.template.spec.containers[0].image
  $perdu = 'These volumes keep the accounts, boards and backups from before the change of name.'
  if ($volumes -contains "$ancienNom-postgres") {
    $avant = Lire-Ancien-Volume "$ancienNom-postgres" $base.spec.template.spec $outil
    if ($avant.base -ne $identite) { throw 'Nothing was erased: the running database does not come from the one of the former volume, which therefore contains something else.' }
    $arret = $avant.jour
    if ($avant.arret -notmatch '^\d+$') { throw "Nothing was erased: the last stop of the former database could not be read." }
    # Une copie garde l'identité de la base : seule cette date montre que l'ancienne a servi de son côté après le passage.
    if ($copie -and [long]$avant.arret -gt $copie) { throw "Nothing was erased: the former database changed after the move, on $arret. What was written in it may be only there. $(Retour-Entier)" }
    $perdu += " The former database stopped on $arret."
    if (-not $copie) { throw "Nothing was erased: this disk does not say when the copy was made. The former database stopped on $arret; nothing proves that it was not used after the move." }
    if ($avant.cotes -ne '0') { $perdu += " Next to it, $($avant.cotes) database(s) set aside by a rollback or a move." }
  }
  # Sans cette clé, les liens visiteurs déjà donnés ne se réaffichent plus. À plusieurs pods, elle est dans un Secret.
  if ($volumes -contains "$ancienNom-data") {
    $service = Kube-Objet @('-n', $espace, 'get', 'deployment', $nouveauNom)
    $avant = Lire-Ancien-Volume "$ancienNom-data" $service.spec.template.spec $outil
    if ($avant.cle) {
      $cle = Kube @('-n', $espace, 'exec', "deployment/$nouveauNom", '-c', $nouveauNom, '--', 'node', '-p', "require('crypto').createHash('sha256').update(require('fs').readFileSync('/var/lib/canevif/visitor-link-key')).digest('hex')") -Tolerer
      if ($LASTEXITCODE -ne 0 -or $cle -ne $avant.cle) { throw 'Nothing was erased: the key of the visitor links in the former volume is not the one in use.' }
    } else { $perdu += " The volume '$ancienNom-data' contains no key of the visitor links." }
  }
  # Lus avant la question : ensuite, rien ne doit plus manquer entre l'oubli du retour et l'effacement.
  $disques = @((Kube @('get', 'persistentvolume', '-o', 'json') | ConvertFrom-Json).items | Where-Object { $_ -and $_.spec.PSObject.Properties['claimRef'] -and $_.spec.claimRef.namespace -eq $espace -and $volumes -contains $_.spec.claimRef.name })
  # Un dossier de version effacé à la main ne sert plus à revenir.
  $oubli = $false
  if ($etat.avant) { try { $oubli = (Famille-De $etat.avant) -eq $ancienNom } catch { $oubli = $true } }
  Sauvegarder
  Accorder-Effacement @($volumes | ForEach-Object { "volume $_" }) $perdu "$comptes account(s) and $tableaux board(s), from the volume '$nouveauNom-postgres'"
  # La question a pu attendre longtemps.
  $doute = Doute-Sur-Lespace
  $cites = Noms-Cites
  if ($doute -or @($volumes | Where-Object { $cites -contains $_ }).Count -or -not (Sert $nouveauNom)) { throw "Nothing was erased: the installation changed during the question. $doute" }
  Oublier-Ancienne $etat $oubli
  try { Kube (@('-n', $espace, 'delete', 'persistentvolumeclaim') + $volumes + @('--ignore-not-found', '--wait=true', '--timeout=120s')) | Out-Null }
  catch { throw "Erasing has started but did not finish: a rollback is no longer possible. Canevif is not touched. Run the same command again. $_" }
  $gardes = @($disques | Where-Object { $_.spec.persistentVolumeReclaimPolicy -ne 'Delete' } | ForEach-Object { $_.metadata.name })
  Dire "Erased: $($volumes -join ', '). Canevif was not stopped."
  if ($gardes.Count) { Dire "WARNING: this cluster keeps the content of an erased volume. The data is still in $($gardes -join ', '), to be erased by hand." }
}

# Docker. La base n'a jamais changé de volume : seuls un conteneur arrêté et deux petits volumes portent l'ancien nom.
function Volumes-Anciens { return @('data', 'cles' | ForEach-Object { "${projet}_$ancienNom-$_" } | Where-Object { Volume-Existe $_ }) }
# Arrêté, il ne sert plus : ses données sont dans des volumes, et -Retour en refait un.
function Ranger-Conteneur([switch]$SansConseil) {
  try {
    $nom = "$projet-$ancienNom-1"
    if (Docker-Lancer @('ps', '-aq', '--filter', "name=^/?$nom`$", '--filter', "label=com.docker.compose.project=$projet", '--filter', 'status=exited', '--filter', 'status=created')) {
      Docker-Lancer @('rm', $nom) | Out-Null
      Dire "Leftover of a former version removed, it was no longer used: the container $nom."
    }
    $volumes = @(Volumes-Anciens)
    if ($volumes.Count -and -not $SansConseil) { Dire "The volumes from before the change of name are kept, for a rollback: $($volumes -join ', '). To erase them once you no longer want them: canevif.ps1 -EraseOldName" }
  } catch { Dire "The container of a former version could not be removed. It does no harm: the next update will try again. $_" }
}
# Tout ce que contient l'ancien volume est-il dans celui qui sert ? Les clés, elles, doivent être les mêmes.
$comparaisonDeVolumes = @'
set -euo pipefail
for marque in .retour .copie-en-cours .copie-piece; do [ ! -e "/vers/$marque" ] || { echo "mark $marque" >&2; exit 1; }; done
find /de -mindepth 1 -maxdepth 1 ! -name lost+found ! -name '.copie*' -print0 | while IFS= read -r -d '' piece; do
  nom=$(basename "$piece")
  [ -e "/vers/$nom" ] || { echo "missing: $nom" >&2; exit 1; }
  case $nom in visitor-link-key | service-password | ca.crt)
    # Vide ou illisible des deux cotes, une cle n'est pas la meme : elle manque.
    [ -s "$piece" ] && [ -s "/vers/$nom" ] || { echo "empty: $nom" >&2; exit 1; }
    une=$(sha256sum < "$piece") && autre=$(sha256sum < "/vers/$nom") && [ "$une" = "$autre" ] || { echo "different: $nom" >&2; exit 1; } ;; esac
done
'@
function Effacer-Docker {
  $etat = Lire-Etat
  if (-not $etat.actuelle) { throw 'Canevif is not installed on this PC.' }
  if ($etat.encours) { throw 'Nothing was erased: an update or a rollback was interrupted. First run that update or rollback again.' }
  if ($etat.actuelle -eq 'ancien' -or (Service-De $etat.actuelle) -ne $nouveauNom) { throw 'Nothing was erased: a former version is running. First update Canevif.' }
  $cote = $etat.actuelle
  $sert = "$projet-$nouveauNom-1"
  if (-not (Docker-Lancer @('ps', '-q', '--filter', "name=^/?$sert`$", '--filter', 'status=running', '--filter', 'health=healthy'))) { throw 'Nothing was erased: Canevif does not answer. First run it again, without options.' }
  Ranger-Conteneur -SansConseil
  $volumes = @(Volumes-Anciens)
  if (-not $volumes.Count) { Dire 'No volume under the former name on this PC: there is nothing to erase.'; return }
  foreach ($volume in $volumes) { if (-not (Docker-Lancer @('volume', 'ls', '-q', '--filter', "name=^$volume`$", '--filter', "label=com.docker.compose.project=$projet"))) { throw "Nothing was erased: the volume $volume does not carry the Canevif label. Look at it, and erase it yourself if it is no longer used." } }
  $montes = Docker-Lancer @('inspect', '--format', '{{range .Mounts}}{{println .Name}}{{end}}', $sert)
  $montes = @($montes -split "`n" | ForEach-Object { $_.Trim() })
  foreach ($piece in @('data', 'cles')) { if ($montes -notcontains "${projet}_$nouveauNom-$piece") { throw "Nothing was erased: Canevif does not use the volume ${projet}_$nouveauNom-$piece." } }
  foreach ($volume in $volumes) { if (Docker-Lancer @('ps', '-aq', '--filter', "volume=$volume")) { throw "Nothing was erased: a container still uses the volume $volume." } }
  $script = Join-Path (Join-Path $racine $cote) 'comparaison-de-volumes.sh'
  Ecrire-Fichier $script $comparaisonDeVolumes.Replace("`r", '')
  foreach ($volume in $volumes) {
    $jumeau = $volume.Replace("${projet}_$ancienNom-", "${projet}_$nouveauNom-")
    $lu = Docker-Lancer @('run', '--rm', '--network', 'none', '--user', '0:0', '--cap-drop', 'ALL', '--cap-add', 'DAC_OVERRIDE', '--security-opt', 'no-new-privileges',
      '--volume', "${volume}:/de:ro", '--volume', "${jumeau}:/vers:ro", '--volume', "${script}:/comparer.sh:ro", '--entrypoint', 'bash', (Outil-De $cote), '/comparer.sh') -Tolerer
    if ($LASTEXITCODE -ne 0) { throw "Nothing was erased: $volume contains something that $jumeau does not have. $lu" }
  }
  $combien = Compose $cote @('exec', '-T', 'postgres', 'psql', '--no-psqlrc', '-q', '-At', '-v', 'ON_ERROR_STOP=1', 'canevif', '-c', 'SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM boards)') -Tolerer
  if ($LASTEXITCODE -ne 0 -or $combien -notmatch '^(\d+)\|(\d+)$') { throw 'Nothing was erased: the database does not answer.' }
  $comptes, $tableaux = $Matches[1], $Matches[2]
  if ($comptes -eq '0') { throw 'Nothing was erased: the database has no account.' }
  $oubli = $false
  if ($etat.avant -and $etat.avant -ne 'ancien') { try { $oubli = (Service-De $etat.avant) -eq $ancienNom } catch { $oubli = $true } }
  Effacer-Archives $cote @(Copier-Donnees $cote 'avant-effacement')
  Accorder-Effacement @($volumes | ForEach-Object { "volume $_" }) 'These two small volumes keep former copies of the database password and of the key of the visitor links. Your accounts and boards are not in them.' "$comptes account(s) and $tableaux board(s)"
  # La question a pu attendre longtemps.
  if (-not (Docker-Lancer @('ps', '-q', '--filter', "name=^/?$sert`$", '--filter', 'status=running', '--filter', 'health=healthy'))) { throw 'Nothing was erased: Canevif no longer answers.' }
  Oublier-Ancienne $etat $oubli
  # Sans --force : Docker refuse un volume dont un conteneur se sert.
  try { Docker-Lancer (@('volume', 'rm') + $volumes) | Out-Null }
  catch { throw "Erasing has started but did not finish: a rollback is no longer possible. Canevif is not touched. Run the same command again. $_" }
  Ranger $etat
  Dire "Erased: $($volumes -join ', '). Canevif was not stopped."
}
