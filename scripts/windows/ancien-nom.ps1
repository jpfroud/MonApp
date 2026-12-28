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
  [ ! -e /de/userdata/postmaster.pid ] && LC_ALL=C pg_controldata /de/userdata | grep -q '^Database cluster state: *shut down$' || { echo 'La base ne s est pas arretee proprement.' >&2; exit 4; }
  # Avant de rien deplacer : une coupure a cet instant laisse la marque.
  : > /vers/.copie-en-cours
  if [ -n "$(entrees /vers -print -quit)" ]; then
    cote="/vers/.avant-$(date -u +%Y%m%d-%H%M%S)"; mkdir "$cote"
    entrees /vers -exec mv -t "$cote" {} +
  fi
  entrees /de -exec cp -R --no-dereference --preserve=$garder -t /vers {} +
  [ "$(releve /de | sha256sum)" = "$(releve /vers | sha256sum)" ] || { echo 'La copie differe de l original.' >&2; exit 5; }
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
echo 'Copie faite.'
'@

# --- Ce que le passage laisse derrière lui --------------------------------------------------------------------------------------------
# Deux listes fermées. Ce qui ne sert plus part seul, une fois Canevif en service. Ce qui contient des données ne part qu'avec -EffacerAncienNom.

# Écrits avant toute demande d'accord. $perdu : ce que contiennent les volumes. Rend la main seulement si la personne tape le mot exact.
function Accorder-Effacement([string[]]$noms, [string]$perdu, [string]$servi) {
  Dire ''
  Dire "Canevif sert $servi."
  Dire 'À LIRE : ceci sera effacé pour toujours, sans copie :'
  foreach ($nom in $noms) { Dire "  $nom" }
  Dire $perdu
  Dire 'Ensuite, revenir à une version d''avant le changement de nom ne sera plus possible. Vos données d''aujourd''hui ne sont pas touchées.'
  if ("$(Read-Host 'Taper EFFACER pour continuer')" -cne 'EFFACER') { throw 'Rien n''a été effacé.' }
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
  if (Note-De-Lespace 'canevif/essai') { return 'un retour à la version d''avant a été coupé. Relancer d''abord le script sans option' }
  if ((Donnees-Chez) -ne $nouveauNom) { return "les données d'aujourd'hui ne sont pas notées sous le nom « $nouveauNom »" }
  $restent = @(Noms-Poses @('deployment,statefulset,cronjob,job,pod', '-l', "app.kubernetes.io/name in ($($anciensProgrammes -join ','))"))
  if ($restent.Count) { return "des programmes de l'ancienne version sont encore là : $($restent -join ', ')" }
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
    if ($cartes.Count + $certificat.Count) { Dire "Restes d'une version d'avant retirés, ils ne servaient plus : $(($cartes + $certificat) -join ', ')." }
    $volumes = @(Noms-Poses @('persistentvolumeclaim') | Where-Object { $anciensVolumes -contains $_ })
    if ($volumes.Count -and -not $SansConseil) { Dire "Les volumes d'avant le changement de nom restent, pour un retour : $($volumes -join ', '). Pour les effacer quand vous n'en voudrez plus : canevif-kubernetes.ps1$option -EffacerAncienNom" }
  } catch { Dire "Des restes d'une version d'avant n'ont pas pu être retirés. Ils ne gênent pas : la prochaine mise à jour recommencera. $_" }
}
# Lu dans un pod court, l'ancien volume en lecture seule. Sans accent, comme la copie.
$lectureDeVolume = @'
set -euo pipefail
if [ -e /de/.copie-en-cours ]; then echo etat=incomplet; exit 0; fi
if [ -d /de/userdata ]; then
  LC_ALL=C pg_controldata /de/userdata | sed -n 's/^Database system identifier: *\([0-9]*\)$/base=\1/p'
  date -u -r /de/userdata/global/pg_control '+jour=%d/%m/%Y a %H:%M UTC'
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
  if (-not $ancienne) { return "La version gardée pour -Retour ne se sert plus de ces volumes : ce script ne peut donc ni les reprendre, ni les effacer sans risque. Les laisser : ils ne gênent pas Canevif et ne prennent que de la place." }
  return "Pour continuer : lancer canevif-kubernetes.ps1$option -Retour jusqu'au bout, y regarder ce que vous voulez garder, relancer -Retour pour revenir ici, puis -EffacerAncienNom."
}
function Lire-Ancien-Volume([string]$volume, $pod, [string]$outil) {
  $lu = Jouer-Sur-Volumes "controle-$volume" $pod $outil $lectureDeVolume $volume ''
  Kube @('-n', $espace, 'delete', 'pod', "controle-$volume", '--ignore-not-found', '--wait=true') | Out-Null
  $dit = @{ base = ''; jour = ''; arret = ''; cotes = '0'; cle = ''; etat = '' }
  foreach ($ligne in "$($lu.journal)" -split "`n") { if ($ligne.Trim() -match '^(base|jour|arret|cotes|cle|etat)=(.+)$') { $dit[$Matches[1]] = $Matches[2] } }
  if ($lu.phase -eq 'Succeeded' -and $dit.etat -eq 'incomplet') { throw "Rien n'a été effacé : le volume « $volume » est incomplet, un retour y a été coupé. $(Retour-Entier)" }
  if ($lu.phase -ne 'Succeeded' -or $dit.etat -ne 'lu') { throw "Rien n'a été effacé : le volume « $volume » n'a pas pu être lu. $($lu.journal)" }
  return $dit
}
function Effacer-Espace {
  if (-not (En-Place)) { throw 'Rien n''a été effacé : Canevif n''est pas en service. Le relancer d''abord, sans option.' }
  $doute = Doute-Sur-Lespace
  if ($doute) { throw "Rien n'a été effacé : $doute." }
  $etat = Lire-Etat
  if ($etat.actuelle -and (Famille-De $etat.actuelle) -ne $nouveauNom) { throw 'Rien n''a été effacé : un changement de version n''est pas terminé sur ce PC. Relancer d''abord le script sans option.' }
  if (-not (Sert $nouveauNom)) { throw 'Rien n''a été effacé : Canevif ne répond pas entièrement. Attendre une minute, ou le relancer sans option.' }
  Ranger-Espace -SansConseil
  $volumes = @(Noms-Poses @('persistentvolumeclaim') | Where-Object { $anciensVolumes -contains $_ })
  if (-not $volumes.Count) { Dire 'Aucun volume à l''ancien nom dans cet espace : il n''y a rien à effacer.'; return }
  $connus = @(Noms-Poses @('persistentvolumeclaim', '-l', "app.kubernetes.io/name in ($ancienNom,$ancienNom-postgres,$ancienNom-postgres-sauvegarde)"))
  $inconnus = @($volumes | Where-Object { $connus -notcontains $_ })
  if ($inconnus.Count) { throw "Rien n'a été effacé : sans l'étiquette de Canevif, $($inconnus -join ', ') peut être à un autre programme. Le regarder, et l'effacer soi-même s'il ne sert plus." }
  $cites = Noms-Cites
  $servent = @($volumes | Where-Object { $cites -contains $_ })
  if ($servent.Count) { throw "Rien n'a été effacé : un programme se sert encore de $($servent -join ', ')." }
  # La base en service : son volume, son contenu, et sa parenté avec l'ancienne. Une base neuve ou à moitié copiée n'a pas tout.
  $base = Kube-Objet @('-n', $espace, 'get', 'statefulset', "$nouveauNom-postgres")
  $monte = @($base.spec.template.spec.volumes | Where-Object { $_.PSObject.Properties['persistentVolumeClaim'] } | ForEach-Object { $_.persistentVolumeClaim.claimName })
  if ($monte.Count -ne 1 -or $monte[0] -ne "$nouveauNom-postgres") { throw "Rien n'a été effacé : la base en service n'est pas dans le volume « $nouveauNom-postgres »." }
  $dans = @('-n', $espace, 'exec', "$nouveauNom-postgres-0", '-c', 'postgres', '--')
  # Avec elle, l'instant où ses fichiers sont nés dans ce volume : celui de la copie. Vide ou 0 si le disque ne le dit pas.
  $identite = Kube ($dans + @('bash', '-c', '[ ! -e /var/lib/pgsql/data/.copie-en-cours ] && stat -c copie=%W /var/lib/pgsql/data/userdata/PG_VERSION && LC_ALL=C pg_controldata /var/lib/pgsql/data/userdata | grep ^Database.system.identifier')) -Tolerer
  if ($LASTEXITCODE -ne 0 -or $identite -notmatch '(\d{10,})\s*$') { throw 'Rien n''a été effacé : la base en service est incomplète ou ne répond pas.' }
  $lue, $identite = $identite, $Matches[1]
  $copie = if ($lue -match 'copie=(\d+)') { [long]$Matches[1] } else { 0 }
  $combien = Kube ($dans + @('psql', '--no-psqlrc', '-q', '-At', '-v', 'ON_ERROR_STOP=1', 'canevif', '-c', 'SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM boards)')) -Tolerer
  if ($LASTEXITCODE -ne 0 -or $combien -notmatch '^(\d+)\|(\d+)$') { throw 'Rien n''a été effacé : la base en service ne répond pas.' }
  $comptes, $tableaux = $Matches[1], $Matches[2]
  if ($comptes -eq '0') { throw 'Rien n''a été effacé : la base en service n''a aucun compte. Vos données sont peut-être dans les anciens volumes.' }
  $outil = $base.spec.template.spec.containers[0].image
  $perdu = 'Ces volumes gardent les comptes, les tableaux et les sauvegardes d''avant le changement de nom.'
  if ($volumes -contains "$ancienNom-postgres") {
    $avant = Lire-Ancien-Volume "$ancienNom-postgres" $base.spec.template.spec $outil
    if ($avant.base -ne $identite) { throw 'Rien n''a été effacé : la base en service ne vient pas de celle de l''ancien volume, qui contient donc autre chose.' }
    $arret = $avant.jour -replace ' a ', ' à '
    if ($avant.arret -notmatch '^\d+$') { throw "Rien n'a été effacé : le dernier arrêt de l'ancienne base n'a pas pu être lu." }
    # Une copie garde l'identité de la base : seule cette date montre que l'ancienne a servi de son côté après le passage.
    if ($copie -and [long]$avant.arret -gt $copie) { throw "Rien n'a été effacé : l'ancienne base a changé après le passage, le $arret. Ce qui y a été écrit n'est peut-être que là. $(Retour-Entier)" }
    $perdu += " L'ancienne base s'est arrêtée le $arret."
    if (-not $copie) { throw "Rien n'a été effacé : ce disque ne dit pas quand la copie a été faite. L'ancienne base s'est arrêtée le $arret ; rien ne prouve qu'elle n'a pas servi depuis le passage." }
    if ($avant.cotes -ne '0') { $perdu += " À côté d'elle, $($avant.cotes) base(s) mise(s) de côté par un retour ou un passage." }
  }
  # Sans cette clé, les liens visiteurs déjà donnés ne se réaffichent plus. À plusieurs pods, elle est dans un Secret.
  if ($volumes -contains "$ancienNom-data") {
    $service = Kube-Objet @('-n', $espace, 'get', 'deployment', $nouveauNom)
    $avant = Lire-Ancien-Volume "$ancienNom-data" $service.spec.template.spec $outil
    if ($avant.cle) {
      $cle = Kube @('-n', $espace, 'exec', "deployment/$nouveauNom", '-c', $nouveauNom, '--', 'node', '-p', "require('crypto').createHash('sha256').update(require('fs').readFileSync('/var/lib/canevif/visitor-link-key')).digest('hex')") -Tolerer
      if ($LASTEXITCODE -ne 0 -or $cle -ne $avant.cle) { throw 'Rien n''a été effacé : la clé des liens visiteurs de l''ancien volume n''est pas celle qui sert.' }
    } else { $perdu += " Le volume « $ancienNom-data » ne contient pas de clé des liens visiteurs." }
  }
  # Lus avant la question : ensuite, rien ne doit plus manquer entre l'oubli du retour et l'effacement.
  $disques = @((Kube @('get', 'persistentvolume', '-o', 'json') | ConvertFrom-Json).items | Where-Object { $_ -and $_.spec.PSObject.Properties['claimRef'] -and $_.spec.claimRef.namespace -eq $espace -and $volumes -contains $_.spec.claimRef.name })
  # Un dossier de version effacé à la main ne sert plus à revenir.
  $oubli = $false
  if ($etat.avant) { try { $oubli = (Famille-De $etat.avant) -eq $ancienNom } catch { $oubli = $true } }
  Sauvegarder
  Accorder-Effacement @($volumes | ForEach-Object { "volume $_" }) $perdu "$comptes compte(s) et $tableaux tableau(x), depuis le volume « $nouveauNom-postgres »"
  # La question a pu attendre longtemps.
  $doute = Doute-Sur-Lespace
  $cites = Noms-Cites
  if ($doute -or @($volumes | Where-Object { $cites -contains $_ }).Count -or -not (Sert $nouveauNom)) { throw "Rien n'a été effacé : l'installation a changé pendant la question. $doute" }
  Oublier-Ancienne $etat $oubli
  try { Kube (@('-n', $espace, 'delete', 'persistentvolumeclaim') + $volumes + @('--ignore-not-found', '--wait=true', '--timeout=120s')) | Out-Null }
  catch { throw "L'effacement a commencé, sans finir : le retour n'est plus possible. Canevif n'est pas touché. Relancer la même commande. $_" }
  $gardes = @($disques | Where-Object { $_.spec.persistentVolumeReclaimPolicy -ne 'Delete' } | ForEach-Object { $_.metadata.name })
  Dire "Effacé : $($volumes -join ', '). Canevif n'a pas été arrêté."
  if ($gardes.Count) { Dire "ATTENTION : ce cluster garde le contenu d'un volume effacé. Les données sont encore dans $($gardes -join ', '), à effacer à la main." }
}

# Docker. La base n'a jamais changé de volume : seuls un conteneur arrêté et deux petits volumes portent l'ancien nom.
function Volumes-Anciens { return @('data', 'cles' | ForEach-Object { "${projet}_$ancienNom-$_" } | Where-Object { Volume-Existe $_ }) }
# Arrêté, il ne sert plus : ses données sont dans des volumes, et -Retour en refait un.
function Ranger-Conteneur([switch]$SansConseil) {
  try {
    $nom = "$projet-$ancienNom-1"
    if (Docker-Lancer @('ps', '-aq', '--filter', "name=^/?$nom`$", '--filter', "label=com.docker.compose.project=$projet", '--filter', 'status=exited', '--filter', 'status=created')) {
      Docker-Lancer @('rm', $nom) | Out-Null
      Dire "Reste d'une version d'avant retiré, il ne servait plus : le conteneur $nom."
    }
    $volumes = @(Volumes-Anciens)
    if ($volumes.Count -and -not $SansConseil) { Dire "Les volumes d'avant le changement de nom restent, pour un retour : $($volumes -join ', '). Pour les effacer quand vous n'en voudrez plus : canevif.ps1 -EffacerAncienNom" }
  } catch { Dire "Le conteneur d'une version d'avant n'a pas pu être retiré. Il ne gêne pas : la prochaine mise à jour recommencera. $_" }
}
# Tout ce que contient l'ancien volume est-il dans celui qui sert ? Les clés, elles, doivent être les mêmes.
$comparaisonDeVolumes = @'
set -euo pipefail
for marque in .retour .copie-en-cours .copie-piece; do [ ! -e "/vers/$marque" ] || { echo "marque $marque" >&2; exit 1; }; done
find /de -mindepth 1 -maxdepth 1 ! -name lost+found ! -name '.copie*' -print0 | while IFS= read -r -d '' piece; do
  nom=$(basename "$piece")
  [ -e "/vers/$nom" ] || { echo "manque : $nom" >&2; exit 1; }
  case $nom in visitor-link-key | service-password | ca.crt)
    # Vide ou illisible des deux cotes, une cle n'est pas la meme : elle manque.
    [ -s "$piece" ] && [ -s "/vers/$nom" ] || { echo "vide : $nom" >&2; exit 1; }
    une=$(sha256sum < "$piece") && autre=$(sha256sum < "/vers/$nom") && [ "$une" = "$autre" ] || { echo "different : $nom" >&2; exit 1; } ;; esac
done
'@
function Effacer-Docker {
  $etat = Lire-Etat
  if (-not $etat.actuelle) { throw 'Canevif n''est pas installé sur ce PC.' }
  if ($etat.encours) { throw 'Rien n''a été effacé : une mise à jour ou un retour a été interrompu. Relancer d''abord cette mise à jour ou ce retour.' }
  if ($etat.actuelle -eq 'ancien' -or (Service-De $etat.actuelle) -ne $nouveauNom) { throw 'Rien n''a été effacé : c''est une ancienne version qui sert. Mettre d''abord Canevif à jour.' }
  $cote = $etat.actuelle
  $sert = "$projet-$nouveauNom-1"
  if (-not (Docker-Lancer @('ps', '-q', '--filter', "name=^/?$sert`$", '--filter', 'status=running', '--filter', 'health=healthy'))) { throw 'Rien n''a été effacé : Canevif ne répond pas. Le relancer d''abord, sans option.' }
  Ranger-Conteneur -SansConseil
  $volumes = @(Volumes-Anciens)
  if (-not $volumes.Count) { Dire 'Aucun volume à l''ancien nom sur ce PC : il n''y a rien à effacer.'; return }
  foreach ($volume in $volumes) { if (-not (Docker-Lancer @('volume', 'ls', '-q', '--filter', "name=^$volume`$", '--filter', "label=com.docker.compose.project=$projet"))) { throw "Rien n'a été effacé : le volume $volume ne porte pas l'étiquette de Canevif. Le regarder, et l'effacer soi-même s'il ne sert plus." } }
  $montes = Docker-Lancer @('inspect', '--format', '{{range .Mounts}}{{println .Name}}{{end}}', $sert)
  $montes = @($montes -split "`n" | ForEach-Object { $_.Trim() })
  foreach ($piece in @('data', 'cles')) { if ($montes -notcontains "${projet}_$nouveauNom-$piece") { throw "Rien n'a été effacé : Canevif ne se sert pas du volume ${projet}_$nouveauNom-$piece." } }
  foreach ($volume in $volumes) { if (Docker-Lancer @('ps', '-aq', '--filter', "volume=$volume")) { throw "Rien n'a été effacé : un conteneur se sert encore du volume $volume." } }
  $script = Join-Path (Join-Path $racine $cote) 'comparaison-de-volumes.sh'
  Ecrire-Fichier $script $comparaisonDeVolumes.Replace("`r", '')
  foreach ($volume in $volumes) {
    $jumeau = $volume.Replace("${projet}_$ancienNom-", "${projet}_$nouveauNom-")
    $lu = Docker-Lancer @('run', '--rm', '--network', 'none', '--user', '0:0', '--cap-drop', 'ALL', '--cap-add', 'DAC_OVERRIDE', '--security-opt', 'no-new-privileges',
      '--volume', "${volume}:/de:ro", '--volume', "${jumeau}:/vers:ro", '--volume', "${script}:/comparer.sh:ro", '--entrypoint', 'bash', (Outil-De $cote), '/comparer.sh') -Tolerer
    if ($LASTEXITCODE -ne 0) { throw "Rien n'a été effacé : $volume contient quelque chose que $jumeau n'a pas. $lu" }
  }
  $combien = Compose $cote @('exec', '-T', 'postgres', 'psql', '--no-psqlrc', '-q', '-At', '-v', 'ON_ERROR_STOP=1', 'canevif', '-c', 'SELECT (SELECT count(*) FROM users), (SELECT count(*) FROM boards)') -Tolerer
  if ($LASTEXITCODE -ne 0 -or $combien -notmatch '^(\d+)\|(\d+)$') { throw 'Rien n''a été effacé : la base ne répond pas.' }
  $comptes, $tableaux = $Matches[1], $Matches[2]
  if ($comptes -eq '0') { throw 'Rien n''a été effacé : la base n''a aucun compte.' }
  $oubli = $false
  if ($etat.avant -and $etat.avant -ne 'ancien') { try { $oubli = (Service-De $etat.avant) -eq $ancienNom } catch { $oubli = $true } }
  Effacer-Archives $cote @(Copier-Donnees $cote 'avant-effacement')
  Accorder-Effacement @($volumes | ForEach-Object { "volume $_" }) 'Ces deux petits volumes gardent d''anciennes copies du mot de passe de la base et de la clé des liens visiteurs. Vos comptes et vos tableaux n''y sont pas.' "$comptes compte(s) et $tableaux tableau(x)"
  # La question a pu attendre longtemps.
  if (-not (Docker-Lancer @('ps', '-q', '--filter', "name=^/?$sert`$", '--filter', 'status=running', '--filter', 'health=healthy'))) { throw 'Rien n''a été effacé : Canevif ne répond plus.' }
  Oublier-Ancienne $etat $oubli
  # Sans --force : Docker refuse un volume dont un conteneur se sert.
  try { Docker-Lancer (@('volume', 'rm') + $volumes) | Out-Null }
  catch { throw "L'effacement a commencé, sans finir : le retour n'est plus possible. Canevif n'est pas touché. Relancer la même commande. $_" }
  Ranger $etat
  Dire "Effacé : $($volumes -join ', '). Canevif n'a pas été arrêté."
}
