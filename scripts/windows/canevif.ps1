<#
Canevif @COURT@ sur un PC Windows, avec Docker Desktop. Depuis le dossier du ZIP :

  powershell -ExecutionPolicy Bypass -File .\canevif.ps1                  installer, ou mettre à jour
  powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Retour          revenir à l'installation d'avant, et inversement
  powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Administrer     désigner une personne qui administre tout Canevif
  powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Reseau NOM-DU-PC   ouvrir aussi aux autres PC du réseau, sous ce nom ou cette adresse ;
                                                                          -Reseau localhost referme
  powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Inscription fermee   ne plus laisser créer de compte ; ouverte rouvre
  powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -PreparerHttps   sur un PC relié à Internet : garder le serveur HTTPS dans un fichier

Les données restent dans le volume Docker « canevif-donnees ». Aucune commande d'ici ne supprime un volume.
Le reste, IA, réseau, certificat, PC sans Internet : GUIDE-ESSAI-BASCULE.md.
#>
[CmdletBinding(DefaultParameterSetName = 'Installer')]
param(
  [Parameter(ParameterSetName = 'Retour', Mandatory = $true)][switch]$Retour,
  # Accepte qu'un retour rouvre Canevif au réseau ou l'inscription.
  [Parameter(ParameterSetName = 'Retour')][switch]$Rouvrir,
  [Parameter(ParameterSetName = 'Administrer', Mandatory = $true)][switch]$Administrer,
  [Parameter(ParameterSetName = 'PreparerHttps', Mandatory = $true)][switch]$PreparerHttps,
  [Parameter(ParameterSetName = 'Installer')][string]$Reseau = '',
  # Adresse du compte qui administrera tout Canevif. Sans elle, le script la demande ; une réponse vide remet à plus tard.
  [Parameter(ParameterSetName = 'Installer')][Parameter(ParameterSetName = 'Administrer')][string]$Adresse,
  [Parameter(ParameterSetName = 'Installer')][int]$Port = 8443,
  # « fermee » : plus personne ne crée de compte ; ceux qui existent entrent toujours. Le choix est gardé d'une version à l'autre.
  [Parameter(ParameterSetName = 'Installer')][ValidateSet('ouverte', 'fermee')][string]$Inscription = 'ouverte',
  # IA compatible OpenAI : adresse, nom du modèle, fichier qui contient la clé. Une mise à jour garde l'IA en place ; -SansIa la retire.
  [Parameter(ParameterSetName = 'Installer')][string]$IaAdresse = '',
  [Parameter(ParameterSetName = 'Installer')][string]$IaModele = '',
  [Parameter(ParameterSetName = 'Installer')][string]$IaCle = '',
  [Parameter(ParameterSetName = 'Installer')][switch]$SansIa
)

Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'
# Les textes de Docker et de Canevif arrivent en UTF-8.
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }

$image = 'canevif:recette-@COURT@'
$commit = '@COMMIT@'
$application = 'canevif'
$https = 'canevif-https'
$reseauDocker = 'canevif-reseau'
$volume = 'canevif-donnees'
$volumeHttps = 'canevif-https-donnees'
$base = '/var/lib/monapp/monapp.sqlite'
# Présente dans le volume seulement pendant une mise à jour : sa présence au démarrage dit qu'une mise à jour a été coupée.
$copieInterne = '/var/lib/monapp/mise-a-jour-en-cours.sqlite'
# Copie que la migration de l'administration exige ; elle ne survit ni à une réussite, ni à une remise en place.
$avantMigration = '/var/lib/monapp/mise-a-jour-administration.sqlite'
$archiveImage = Join-Path $PSScriptRoot 'canevif-linux-amd64.tar'
$archiveHttps = Join-Path $PSScriptRoot 'canevif-https-linux-amd64.tar'
# Caddy 2.11.9, image officielle. L'empreinte sert au téléchargement ; les couches identifient aussi une image venue d'un fichier.
$imageHttps = 'caddy@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0'
$nomHttps = 'canevif-https:2.11.9'
$couchesHttps = @(
  'sha256:75f1d9657d880da5f75298e8f40e9928bb6e260c50d26f97af196845307e3064',
  'sha256:538b20aafc64550968e8f6c8219c50aed66e5af56082b44de65e11f3e6a79ce1',
  'sha256:5f471d241d8de1309a6b818322285801ae6dc9860c1f8979b34121ca861832b4',
  'sha256:9967a2865cff91c5c642d08363efa666854a7f6d7d3b27b589cc1a1484dcfa49',
  'sha256:5f70bf18a086007016e948b04aed3b82103a36bea41755b6cddfaf10ace3c6ef') -join ' '
$environnementHttps = 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin CADDY_VERSION=v2.11.9 XDG_CONFIG_HOME=/config XDG_DATA_HOME=/data'
$protections = @('--read-only', '--tmpfs', '/tmp', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges')
$reglagesDuScript = @('MONAPP_SECURE_COOKIES', 'MONAPP_PUBLIC_ORIGIN', 'MONAPP_VISITOR_LINKS', 'MONAPP_VISITOR_CONTRIBUTION')

function Dire([string]$texte) { Write-Host $texte }

# Lance docker et rend ce qu'il écrit. Un échec arrête le script, sauf avec -Tolerer.
function Docker-Lancer([string[]]$Arguments, [switch]$Tolerer) {
  $avant = $ErrorActionPreference
  # Sans cela, Windows PowerShell 5.1 prend la moindre ligne d'erreur de docker pour un échec.
  $ErrorActionPreference = 'Continue'
  try { $lignes = & docker @Arguments 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $avant }
  $texte = ($lignes -join "`n").Trim()
  if ($LASTEXITCODE -ne 0 -and -not $Tolerer) { throw "docker $($Arguments[0]) a échoué : $texte" }
  return $texte
}
function Conteneur-Existe([string]$nom) { return [bool](Docker-Lancer @('ps', '-aq', '--filter', "name=^/?$nom`$")) }
function Conteneur-Tourne([string]$nom) { return [bool](Docker-Lancer @('ps', '-q', '--filter', "name=^/?$nom`$")) }
function Retirer([string]$nom) { if (Conteneur-Existe $nom) { Docker-Lancer @('rm', '--force', $nom) | Out-Null } }
function Arreter([string]$nom) { if (Conteneur-Tourne $nom) { Docker-Lancer @('stop', '-t', '40', $nom) | Out-Null } }
function Renommer([string]$nom, [string]$nouveau) { if (Conteneur-Existe $nom) { Docker-Lancer @('rename', $nom, $nouveau) | Out-Null } }
# Aucun guillemet double dans un argument : Windows PowerShell 5.1 et PowerShell 7 ne les transmettent pas de la même façon.
function Couches([string]$reference) {
  $lues = Docker-Lancer @('image', 'inspect', '--format', '{{json .RootFS.Layers}}', $reference) -Tolerer
  if ($LASTEXITCODE -ne 0) { return '' }
  return $lues -replace '[\[\]"]', '' -replace ',', ' '
}

# Lance un programme Node de l'image sur le volume, sans réseau.
function Sur-Les-Donnees([string[]]$commande) {
  return Docker-Lancer (@('run', '--rm', '--pull', 'never', '--network', 'none', '-v', "${volume}:/var/lib/monapp") + $protections + @($image) + $commande)
}
function Fichier-Existe([string]$chemin) {
  return (Sur-Les-Donnees @('node', '-p', "require('node:fs').existsSync('$chemin')")) -eq 'true'
}

function Verifier-Docker {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker est introuvable. Installer Docker Desktop, puis recommencer.' }
  $systeme = Docker-Lancer @('version', '--format', '{{.Server.Os}}') -Tolerer
  if ($LASTEXITCODE -ne 0) { throw 'Docker ne répond pas. Démarrer Docker Desktop, attendre qu''il soit prêt, puis recommencer.' }
  if ($systeme -ne 'linux') { throw 'Docker Desktop doit utiliser les conteneurs Linux.' }
}

function Verifier-Fichier([string]$nom) {
  $chemin = Join-Path $PSScriptRoot $nom
  $ligne = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'SHA256SUMS') | Where-Object { $_ -match "^[0-9a-f]{64}  $([regex]::Escape($nom))`$" }
  if (-not $ligne) { throw "SHA256SUMS ne connaît pas $nom." }
  if ((Get-FileHash -LiteralPath $chemin -Algorithm SHA256).Hash -ne "$ligne".Split(' ')[0]) { throw "Le fichier $nom a changé. Télécharger de nouveau le ZIP." }
}

function Preparer-Image {
  Dire 'Vérification et chargement de Canevif…'
  Verifier-Fichier 'canevif-linux-amd64.tar'
  Verifier-Fichier 'scripts/windows/Caddyfile'
  Docker-Lancer @('load', '-i', $archiveImage) | Out-Null
  if (-not (Docker-Lancer @('image', 'inspect', '--format', '{{json .Config.Labels}}', $image)).Contains("`"org.opencontainers.image.revision`":`"$commit`"")) { throw "L'image chargée n'est pas celle de $commit." }
}

# Les couches disent ce que l'image contient, ces réglages ce qu'elle lance.
function Https-Attendu {
  if ((Couches $nomHttps) -ne $couchesHttps) { return $false }
  $reglages = (Docker-Lancer @('image', 'inspect', '--format', '{{json .Config}}', $nomHttps)) | ConvertFrom-Json
  foreach ($nom in @('Entrypoint', 'User', 'Healthcheck', 'OnBuild')) { if ($reglages.PSObject.Properties[$nom] -and $reglages.$nom) { return $false } }
  return (@($reglages.Env) -join ' ') -eq $environnementHttps
}

# Une image déjà là, un fichier posé à côté du script, ou Docker Hub : dans les trois cas, les mêmes couches.
function Preparer-Serveur-Https {
  if (Https-Attendu) { return }
  if (-not $PreparerHttps -and (Test-Path -LiteralPath $archiveHttps)) {
    Dire 'Chargement du serveur HTTPS depuis le fichier…'
    Docker-Lancer @('load', '-i', $archiveHttps) | Out-Null
  } else {
    Dire 'Téléchargement du serveur HTTPS, environ 25 Mo…'
    Docker-Lancer @('pull', '--platform', 'linux/amd64', $imageHttps) -Tolerer | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Docker Hub ne répond pas. Sur un PC relié à Internet, lancer ce script avec -PreparerHttps, puis copier canevif-https-linux-amd64.tar à côté de lui." }
    Docker-Lancer @('tag', $imageHttps, $nomHttps) | Out-Null
  }
  if (-not (Https-Attendu)) { throw "Le serveur HTTPS n'est pas celui qui est attendu : rien n'a été installé." }
}

function Reglages-Ia {
  if (-not ($IaAdresse -or $IaModele -or $IaCle)) { return @() }
  if (-not ($IaAdresse -and $IaModele -and $IaCle) -or $SansIa) { throw 'L''IA demande -IaAdresse, -IaModele et -IaCle ensemble.' }
  $lue = $null
  if (-not [uri]::TryCreate($IaAdresse, [UriKind]::Absolute, [ref]$lue) -or @('http', 'https') -notcontains $lue.Scheme) { throw 'L''adresse de l''IA doit commencer par http:// ou https://.' }
  if ("$IaAdresse$IaModele" -match '["\r\n]') { throw 'L''adresse ou le modèle de l''IA contient un guillemet.' }
  if (-not (Test-Path -LiteralPath $IaCle -PathType Leaf)) { throw "Le fichier de la clé est introuvable : $IaCle" }
  $cle = (Resolve-Path -LiteralPath $IaCle).ProviderPath
  $ia = @('-v', "${cle}:/run/secrets/canevif-ai-key:ro", '-e', 'MONAPP_AI_KEY_FILE=/run/secrets/canevif-ai-key', '-e', "MONAPP_AI_BASE_URL=$IaAdresse", '-e', "MONAPP_AI_MODEL=$IaModele")
  if ($lue.Scheme -eq 'http') { $ia += @('-e', "MONAPP_AI_PLAIN_HTTP_HOSTS=$($lue.Host)") }
  # Ce PC, vu d'un conteneur.
  if ($lue.Host -eq 'host.docker.internal') { $ia += @('--add-host', 'host.docker.internal:host-gateway') }
  return $ia
}

# Réglages que la personne a ajoutés elle-même : ils passent à la nouvelle version, l'IA aussi sauf si elle est changée ou retirée.
function Reglages-Gardes([string]$nom) {
  $autreIa = [bool]($SansIa -or $IaAdresse)
  $gardes = @()
  if (-not (Conteneur-Existe $nom)) { return $gardes }
  $fiche = (Docker-Lancer @('inspect', $nom) | ConvertFrom-Json)
  $fiche = @($fiche)[0]
  $donnees = @($fiche.Mounts | Where-Object { $_.Destination -eq '/var/lib/monapp' })
  if ($donnees.Count -ne 1 -or $donnees[0].Type -ne 'volume' -or $donnees[0].Name -ne $volume) {
    throw "Le conteneur « $nom » n'utilise pas le volume $volume. Rien n'a été touché."
  }
  $origine = Docker-Lancer @('image', 'inspect', '--format', '{{json .Config.Env}}', $fiche.Image) -Tolerer
  $deLImage = @()
  if ($LASTEXITCODE -eq 0) { $deLImage = @($origine | ConvertFrom-Json) }
  foreach ($reglage in @($fiche.Config.Env)) {
    if ($reglage -notmatch '^MONAPP_' -or $deLImage -contains $reglage -or ($reglagesDuScript -contains $reglage.Split('=')[0] -and $reglage -notmatch '^MONAPP_VISITOR_(LINKS|CONTRIBUTION)=0$') -or ($autreIa -and $reglage -match '^MONAPP_AI_') -or ($script:inscriptionDonnee -and $reglage -like 'MONAPP_PASSWORD_REGISTRATION=*')) { continue }
    if ($reglage -match '["\r\n]') { throw "Le réglage $($reglage.Split('=')[0]) contient un guillemet : le script ne sait pas le reprendre. Rien n'a été touché." }
    $gardes += @('-e', $reglage)
  }
  if ($fiche.HostConfig.Binds) { foreach ($montage in @($fiche.HostConfig.Binds)) { if ($montage -notmatch '(^|:)/var/lib/monapp(:|$)' -and -not ($autreIa -and $montage -match ':/run/secrets/canevif-ai-key(:|$)')) { $gardes += @('-v', $montage) } } }
  if ($fiche.HostConfig.ExtraHosts) { foreach ($hote in @($fiche.HostConfig.ExtraHosts)) { if (-not ($autreIa -and $hote -like 'host.docker.internal:*')) { $gardes += @('--add-host', $hote) } } }
  return $gardes
}

function Origine-De([string]$nom) {
  if (-not (Conteneur-Existe $nom)) { return '' }
  $ligne = (Docker-Lancer @('inspect', '--format', '{{range .Config.Env}}{{println .}}{{end}}', $nom)).Split("`n") | Where-Object { $_ -like 'MONAPP_PUBLIC_ORIGIN=*' }
  if ($ligne) { return "$ligne".Substring('MONAPP_PUBLIC_ORIGIN='.Length).Trim() }
  return ''
}

function Attendre-Canevif([string]$nom) {
  for ($essai = 0; $essai -lt 90; $essai++) {
    Docker-Lancer @('exec', $nom, 'node', 'scripts/container-healthcheck.mjs') -Tolerer | Out-Null
    if ($LASTEXITCODE -eq 0) { return }
    if (-not (Conteneur-Tourne $nom)) { break }
    Start-Sleep -Seconds 1
  }
  throw "Canevif n'a pas démarré : $(Docker-Lancer @('logs', '--tail', '15', $nom) -Tolerer)"
}

function Attendre-Https([string]$hote, [int]$port) {
  $code = "require('node:https').get({host:'$https',port:$port,path:'/api/ready',rejectUnauthorized:false,servername:require('node:net').isIP('$hote')?'':'$hote',headers:{host:'${hote}:$port'}},r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
  for ($essai = 0; $essai -lt 30; $essai++) {
    Docker-Lancer @('exec', $application, 'node', '-e', $code) -Tolerer | Out-Null
    if ($LASTEXITCODE -eq 0) { return }
    Start-Sleep -Seconds 1
  }
  throw "Le serveur HTTPS n'a pas répondu : $(Docker-Lancer @('logs', '--tail', '15', $https) -Tolerer)"
}

# Copie vérifiée des données, dans le volume puis sur ce PC. Canevif est arrêté.
function Sauvegarder([switch]$Ecartee) {
  $nom = 'avant'
  $copieInterne = $script:copieInterne
  # La copie de la mise à jour coupée est encore là, et c'est elle qui sera remise.
  if ($Ecartee) { $nom = 'interrompu'; $copieInterne = $avantMigration; Sur-Les-Donnees @('node', '-e', "require('node:fs').rmSync('$copieInterne',{force:true})") | Out-Null }
  $fichier = Join-Path (Get-Location).ProviderPath "canevif-$nom-@COURT@-$(Get-Date -Format yyyyMMdd-HHmmss).sqlite"
  Sur-Les-Donnees @('node', 'scripts/backup.mjs', '--db', $base, '--out', $copieInterne) | Out-Null
  $empreinte = Sur-Les-Donnees @('node', '-p', "require('node:crypto').createHash('sha256').update(require('node:fs').readFileSync('$copieInterne')).digest('hex')")
  Retirer 'canevif-copie'
  Docker-Lancer @('create', '--pull', 'never', '--name', 'canevif-copie', '--network', 'none', '-v', "${volume}:/var/lib/monapp:ro", $image) | Out-Null
  try { Docker-Lancer @('cp', "canevif-copie:$copieInterne", $fichier) | Out-Null } finally { Retirer 'canevif-copie' }
  if ((Get-FileHash -LiteralPath $fichier -Algorithm SHA256).Hash -ne $empreinte) { throw 'La copie des données ne correspond pas à l''original.' }
  Dire "Copie de vos données : $fichier"
  Dire 'Elle contient vos comptes et vos tableaux : la garder en lieu sûr.'
}

function Effacer-Copies {
  Sur-Les-Donnees @('node', '-e', "const f=require('node:fs');for(const c of ['$copieInterne','$avantMigration'])f.rmSync(c,{force:true})") | Out-Null
}

# Remet l'installation d'avant, d'après ce qui est présent : sert aussi après une coupure de courant.
function Remettre {
  # « canevif-remplace » est l'ancienne installation, mise de côté : sans elle, le conteneur « canevif » est encore l'ancien.
  if ((Conteneur-Existe 'canevif-remplace') -or -not $script:ancienne) { Retirer $https; Retirer $application }
  else { Arreter $application }
  Retirer 'canevif-copie'
  # Hors de ces deux cas, la base est la bonne, et une copie interne n'est qu'un reste d'un autre jour.
  if ((Conteneur-Existe 'canevif-remplace') -or $script:copieFaite) {
    # La copie prend la place de la base en un seul geste ; les journaux de la base écartée partent avec elle.
    Sur-Les-Donnees @('node', '-e', "const f=require('node:fs');if(f.existsSync('$copieInterne')){for(const s of ['-wal','-shm'])f.rmSync('$base'+s,{force:true});f.chmodSync('$copieInterne',f.statSync('$base').mode&0o777);f.renameSync('$copieInterne','$base')}") | Out-Null
  }
  if (Docker-Lancer @('volume', 'ls', '-q', '--filter', "name=^$volume`$")) { Effacer-Copies }
  Renommer 'canevif-remplace' $application
  Renommer 'canevif-https-remplace' $https
  if (Conteneur-Existe $application) { Docker-Lancer @('start', $application) | Out-Null; Attendre-Canevif $application }
  if (Conteneur-Existe $https) { Docker-Lancer @('start', $https) | Out-Null }
}

function Creer-Application([string]$origine, [string[]]$gardes) {
  Docker-Lancer (@('run', '-d', '--pull', 'never', '--name', $application, '--restart', 'unless-stopped', '--network', $reseauDocker, '-v', "${volume}:/var/lib/monapp") + $protections + @(
      '-e', 'MONAPP_SECURE_COOKIES=1', '-e', "MONAPP_PUBLIC_ORIGIN=$origine", '-e', 'MONAPP_VISITOR_LINKS=1', '-e', 'MONAPP_VISITOR_CONTRIBUTION=1') + $gardes + @($image)) | Out-Null
}

function Creer-Https([string]$hote, [string]$origine, [string]$ecoute, [int]$port) {
  Docker-Lancer (@('create', '--pull', 'never', '--name', $https, '--restart', 'unless-stopped', '--network', $reseauDocker, '-p', "${ecoute}:${port}:${port}", '-v', "${volumeHttps}:/data", '--tmpfs', '/config', '--entrypoint', 'caddy', '--no-healthcheck') + $protections + @(
      '-e', "CANEVIF_HOTE=$hote", '-e', "CANEVIF_ORIGINE=$origine", $nomHttps, 'run', '--config', '/data/Caddyfile', '--adapter', 'caddyfile')) | Out-Null
  Docker-Lancer @('cp', (Join-Path $PSScriptRoot 'scripts/windows/Caddyfile'), "${https}:/data/Caddyfile") | Out-Null
  Docker-Lancer @('start', $https) | Out-Null
}

# Personne n'est désigné sans une adresse donnée ici par la personne qui exploite ce PC.
function Designer([string]$adresse, [string]$origine) {
  if (-not $adresse) {
    $deja = Docker-Lancer @('exec', $application, 'node', 'server/manage-accounts.mjs', 'administrator')
    if ($deja -match '@' -and -not $Administrer) { Dire "Administration générale, déjà confiée à : $deja"; return }
    Dire ''
    Dire "Qui administre tout Canevif ? Ouvrir $origine, y créer votre compte si besoin, puis taper ici son adresse e-mail."
    Dire 'Cette personne voit tous les comptes et tous les espaces, mais aucun tableau. Réponse vide : plus tard.'
  }
  while ($true) {
    $demandee = $adresse
    if (-not $demandee) { $demandee = "$(Read-Host 'Adresse e-mail')".Trim() }
    if (-not $demandee) { Dire 'Personne n''a été désigné. Pour le faire : canevif.ps1 -Administrer'; return }
    $reponse = Docker-Lancer @('exec', $application, 'node', 'server/manage-accounts.mjs', 'administrator', '--email', $demandee, '--add') -Tolerer
    if ($LASTEXITCODE -eq 0) { Dire "Administration générale confiée à : $reponse"; Dire 'Recharger la page : « Administration générale » apparaît dans la colonne de gauche de l''accueil.'; return }
    Dire $reponse
    if ($adresse) { Dire 'Canevif est installé, mais personne n''a été désigné. Créer le compte, puis : canevif.ps1 -Administrer'; $script:codeDeSortie = 2; return }
  }
}

# Réussi. La copie interne part d'abord : une coupure ici ne remettra pas d'anciennes données.
function Terminer {
  Effacer-Copies
  $script:aDefaire = $false
  if (-not (Conteneur-Existe 'canevif-remplace')) { return }
  if ((Docker-Lancer @('inspect', '--format', '{{.Config.Image}}', 'canevif-remplace')) -eq $image -and (Conteneur-Existe 'canevif-avant')) {
    # Même version relancée : garder la vraie version d'avant pour le retour.
    Retirer 'canevif-https-remplace'; Retirer 'canevif-remplace'
  } else {
    # Tant que « canevif-avant » est là, les deux sont périmés ; ensuite, « canevif-https-avant » est peut-être déjà le bon.
    if (Conteneur-Existe 'canevif-avant') { Retirer 'canevif-https-avant'; Retirer 'canevif-avant' }
    Renommer 'canevif-https-remplace' 'canevif-https-avant'; Renommer 'canevif-remplace' 'canevif-avant'
  }
}

# Une mise à jour coupée après le démarrage du serveur HTTPS a pu servir des jours : ce qui a été fait depuis ne doit pas se perdre.
function Terminer-Interrompue {
  if (-not ((Conteneur-Existe 'canevif-remplace') -and (Conteneur-Existe $application) -and (Conteneur-Existe $https))) { return $false }
  if ((Docker-Lancer @('inspect', '--format', '{{.State.StartedAt}}', $https)).StartsWith('0001')) { return $false }
  if ((Origine-De $application) -notmatch '^https://([^:/]+):(\d+)$') { return $false }
  $hoteServi = $Matches[1]; $portServi = [int]$Matches[2]
  Dire 'La mise à jour précédente a été interrompue tout à la fin : elle se termine…'
  try { Relancer; Attendre-Https $hoteServi $portServi }
  catch {
    # Elle a démarré un jour mais ne répond plus : garder ses données sur ce PC avant de remettre celles d'avant.
    Arreter $https; Arreter $application
    Sauvegarder -Ecartee
    return $false
  }
  Terminer
  return $true
}

function Installer {
  $demande = $Reseau.Trim().ToLowerInvariant()
  if ($demande -and $demande -notmatch '^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$') { throw 'Le nom du réseau doit être celui de ce PC ou son adresse, sans https:// ni port.' }
  if ($Port -lt 1024 -or $Port -gt 65535) { throw 'Le port doit être compris entre 1024 et 65535.' }
  $ia = @(Reglages-Ia)
  # Dans cet ordre : un fichier HTTPS trafiqué pourrait aussi porter une fausse image de Canevif, que la vraie recouvre alors.
  Preparer-Serveur-Https
  Preparer-Image
  # Une mise à jour coupée net, par exemple par l'arrêt du PC, se défait avant d'en commencer une autre.
  if ((Conteneur-Existe 'canevif-remplace') -or (Conteneur-Existe 'canevif-https-remplace')) {
    # Seul le serveur HTTPS était écarté : le conteneur « canevif » est encore l'ancien.
    $script:ancienne = $true
    if (-not (Terminer-Interrompue)) {
      Dire 'La mise à jour précédente a été interrompue : remise en place de l''installation d''avant…'
      Remettre
    }
  }
  if (Echange-Fait) { Finir-Echange } else { Defaire-Echange }
  $script:ancienne = Conteneur-Existe $application
  # Sans option, une mise à jour garde l'adresse de l'installation en place.
  $origineAvant = Origine-De $application
  $hote = 'localhost'
  $portChoisi = $Port
  if ($origineAvant -match '^https://([^:/]+):(\d+)$') {
    $hote = $Matches[1]
    if (-not $script:portDonne) { $portChoisi = [int]$Matches[2] }
  }
  if ($demande) { $hote = $demande }
  $origine = "https://${hote}:$portChoisi"
  $ouvert = $hote -ne 'localhost' -and $hote -ne '127.0.0.1'
  $ecoute = if ($ouvert) { '0.0.0.0' } else { '127.0.0.1' }
  $gardes = @(Reglages-Gardes $application) + $ia
  if ($script:inscriptionDonnee) { $gardes += @('-e', "MONAPP_PASSWORD_REGISTRATION=$(if ($Inscription -eq 'fermee') { 0 } else { 1 })") }
  Docker-Lancer @('volume', 'create', $volume) | Out-Null
  Docker-Lancer @('volume', 'create', $volumeHttps) | Out-Null
  if (-not (Docker-Lancer @('network', 'ls', '-q', '--filter', "name=^$reseauDocker`$"))) { Docker-Lancer @('network', 'create', $reseauDocker) | Out-Null }

  # Reste d'une exécution coupée : sans « canevif-remplace », la base est la bonne.
  Effacer-Copies

  $script:aDefaire = $true
  if ($script:ancienne) { Dire 'Arrêt de la version en place…'; Arreter $https; Arreter $application }
  if (Fichier-Existe $base) {
    Sauvegarder
    $script:copieFaite = $true
  }
  # Canevif en dernier : « canevif-remplace » présent veut dire que tout est écarté.
  Renommer $https 'canevif-https-remplace'
  Renommer $application 'canevif-remplace'

  Dire 'Démarrage de la nouvelle version…'
  Creer-Application $origine $gardes
  Attendre-Canevif $application
  Arreter $application
  # L'administration générale s'installe sur une base au repos ; personne n'est désigné par cette étape.
  Sur-Les-Donnees @('node', 'scripts/migrate-workspace-administration.mjs', '--db', $base, '--backup', $avantMigration, '--legacy-drained', '--rollback-ready', '--application') | Out-Null
  Docker-Lancer @('start', $application) | Out-Null
  Attendre-Canevif $application
  Creer-Https $hote $origine $ecoute $portChoisi
  Attendre-Https $hote $portChoisi

  Terminer
  Dire ''
  Dire "Canevif @COURT@ est prêt : $origine"
  Dire 'Le navigateur avertit que le certificat est inconnu : il a été fabriqué sur ce PC. Choisir « Avancé », puis continuer.'
  if ($origineAvant -ne $origine -and $script:ancienne) { Dire 'L''adresse a changé : se reconnecter, et renvoyer les liens déjà donnés.' }
  if ($ouvert) { Dire "Les PC de votre réseau peuvent ouvrir cette adresse, si le pare-feu de Windows laisse passer le port $portChoisi."; if ($gardes -notcontains 'MONAPP_PASSWORD_REGISTRATION=0') { Dire 'Quiconque l''ouvre peut y créer un compte. Pour l''empêcher : canevif.ps1 -Inscription fermee' } }
  Designer $Adresse $origine
}

# Un retour échange deux installations par leurs noms. « canevif-echange » est celle que l'on quitte, jusqu'à ce que l'autre serve :
# elle dit où le retour s'est arrêté, même après une coupure de courant.
function Echanger {
  Renommer $https "$https-echange"; Renommer $application "$application-echange"
  Renommer "$https-avant" $https; Renommer "$application-avant" $application
}
function Finir-Echange { Renommer "$https-echange" "$https-avant"; Renommer "$application-echange" "$application-avant" }
function Echange-Fait { return (Conteneur-Existe "$application-echange") -and (Conteneur-Existe $application) }
function Defaire-Echange {
  if (Conteneur-Existe "$application-echange") { Renommer $application "$application-avant"; Renommer $https "$https-avant" }
  Renommer "$https-echange" $https; Renommer "$application-echange" $application
}
function Relancer {
  Docker-Lancer @('start', $application) | Out-Null
  Attendre-Canevif $application
  if (Conteneur-Existe $https) { Docker-Lancer @('start', $https) | Out-Null }
}

function Ouvert-Au-Reseau([string]$suffixe) {
  foreach ($nom in @($application, $https)) {
    if (-not (Conteneur-Existe "$nom$suffixe")) { continue }
    $adresses = [regex]::Matches((Docker-Lancer @('inspect', '--format', '{{json .HostConfig.PortBindings}}', "$nom$suffixe")), '"HostIp":"([^"]*)"')
    foreach ($trouvee in $adresses) { if (@('127.0.0.1', '::1') -notcontains $trouvee.Groups[1].Value) { return $true } }
  }
  return $false
}
function Inscription-Fermee([string]$suffixe) {
  return (Docker-Lancer @('inspect', '--format', '{{json .Config.Env}}', "$application$suffixe")).Contains('"MONAPP_PASSWORD_REGISTRATION=0"')
}

# Remet la version d'avant en place et garde l'autre. Les données restent celles d'aujourd'hui, après une copie.
function Revenir {
  if (Conteneur-Existe 'canevif-remplace') { throw 'Une mise à jour a été interrompue. Relancer d''abord canevif.ps1 sans option.' }
  # Un retour coupé net après l'échange n'a plus qu'à démarrer.
  $echange = Echange-Fait
  if (-not $echange) { Defaire-Echange }
  if (-not $echange -and -not (Conteneur-Existe 'canevif-avant')) { throw 'Aucune version d''avant n''est gardée sur ce PC.' }
  if (-not $echange -and -not $Rouvrir -and (Ouvert-Au-Reseau '-avant')) {
    if (-not (Ouvert-Au-Reseau '')) { throw 'La version d''avant s''ouvre à tout le réseau, pas celle-ci. Pour l''accepter : canevif.ps1 -Retour -Rouvrir' }
    if ((Inscription-Fermee '') -and -not (Inscription-Fermee '-avant')) { throw 'La version d''avant laisse chacun créer un compte, pas celle-ci. Pour l''accepter : canevif.ps1 -Retour -Rouvrir' }
  }
  Preparer-Image
  $fini = $false
  # Sans « canevif-remplace », la base est la bonne : une copie interne n'est qu'un reste.
  $effacerCopie = @('node', '-e', "require('node:fs').rmSync('$copieInterne',{force:true})")
  try {
    if (-not $echange) {
      Arreter $https; Arreter $application
      Sur-Les-Donnees $effacerCopie | Out-Null
      Sauvegarder
      Sur-Les-Donnees $effacerCopie | Out-Null
      Echanger
    }
    Relancer
    $fini = $true
    Finir-Echange
  } finally {
    # Passe aussi ici après Ctrl+C.
    if (-not $fini) {
      Dire 'Le retour n''a pas abouti : la version en place est relancée.'
      Arreter $https; Arreter $application
      Defaire-Echange
      Retirer 'canevif-copie'
      Sur-Les-Donnees $effacerCopie | Out-Null
      Relancer
    }
  }
  $origine = Origine-De $application
  if (-not $origine) { $origine = 'http://localhost:4173' }
  Dire "Version d'avant relancée, avec vos données : $origine"
  Dire 'La même commande ramène à la version que vous venez de quitter.'
}

$script:codeDeSortie = 0
$script:portDonne = $PSBoundParameters.ContainsKey('Port')
$script:inscriptionDonnee = $PSBoundParameters.ContainsKey('Inscription')
$script:aDefaire = $false
$script:ancienne = $false
$script:copieFaite = $false
try {
  Verifier-Docker
  if ($PreparerHttps) {
    Preparer-Serveur-Https
    Docker-Lancer @('save', '-o', $archiveHttps, $nomHttps) | Out-Null
    Dire "Fichier prêt : $archiveHttps. Le copier à côté de canevif.ps1 sur l'autre PC."
  } elseif ($Administrer) {
    if (-not (Conteneur-Tourne $application)) { throw 'Canevif ne tourne pas. L''installer d''abord.' }
    Designer $Adresse (Origine-De $application)
  } elseif ($Retour) { Revenir } else { Installer }
} catch {
  $script:codeDeSortie = 1
  Dire ''
  Dire "ARRÊT : $($_.Exception.Message)"
} finally {
  # Passe aussi ici après Ctrl+C.
  if ($script:aDefaire) {
    $script:codeDeSortie = 1
    Dire 'Remise en place de l''installation d''avant…'
    try { Remettre; Dire 'C''est fait : rien n''a changé.' }
    catch { Dire "La remise en place a échoué : $($_.Exception.Message)"; Dire 'Vos données restent dans le volume canevif-donnees, et la copie est dans ce dossier. Relancer canevif.ps1.' }
  }
}
exit $script:codeDeSortie
