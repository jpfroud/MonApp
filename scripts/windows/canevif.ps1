<#
Canevif @NUMERO@ sur un PC Windows, avec Docker Desktop. Depuis le dossier du ZIP :

  powershell -ExecutionPolicy Bypass -File .\canevif.ps1                  installer, ou mettre à jour depuis ce dossier
  powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -MettreAJour     télécharger la dernière version publiée, et l'installer
  powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Retour          revenir à l'installation d'avant, et inversement
  powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Administrer     désigner une personne qui administre tout Canevif
  powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Sauvegarder     copier les données sur ce PC
  powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Restaurer DOSSIER   remettre une de ces copies, après accord
  powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Reseau NOM-DU-PC   ouvrir aussi aux autres PC du réseau, sous ce nom ou cette adresse ;
                                                                          -Reseau localhost referme
  powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -Inscription fermee   ne plus laisser créer de compte ; ouverte rouvre
  powershell -ExecutionPolicy Bypass -File .\canevif.ps1 -EffacerAncienNom   effacer les volumes laissés par l'ancien nom de l'application, après accord :
                                                                          plus de retour aux versions qui le portaient

Les données sont dans PostgreSQL, dans les volumes Docker « canevif-app_… ». Une installation d'avant PostgreSQL garde les siennes dans
« canevif-donnees » : elles ne sont ni reprises, ni modifiées. Aucune commande d'ici ne supprime un volume
dont Canevif se sert.
Le reste, IA, réseau, certificat : GUIDE.md.
#>
[CmdletBinding(DefaultParameterSetName = 'Installer')]
param(
  [Parameter(ParameterSetName = 'Retour', Mandatory = $true)][switch]$Retour,
  # Accepte qu'un retour rouvre Canevif au réseau ou l'inscription.
  [Parameter(ParameterSetName = 'Retour')][switch]$Rouvrir,
  # Revient à l'installation d'avant PostgreSQL, même après plusieurs mises à jour.
  [Parameter(ParameterSetName = 'Retour')][switch]$AvantPostgreSQL,
  # Mêmes réglages, mêmes données : rien d'autre à donner.
  [Parameter(ParameterSetName = 'MettreAJour', Mandatory = $true)][switch]$MettreAJour,
  [Parameter(ParameterSetName = 'Administrer', Mandatory = $true)][switch]$Administrer,
  [Parameter(ParameterSetName = 'Sauvegarder', Mandatory = $true)][switch]$Sauvegarder,
  # Le dossier d'une copie, tel que le script l'a nommé en la faisant.
  [Parameter(ParameterSetName = 'Restaurer', Mandatory = $true)][string]$Restaurer,
  [Parameter(ParameterSetName = 'EffacerAncienNom', Mandatory = $true)][switch]$EffacerAncienNom,
  # Accepte sans question de partir d'une base vide, ou de quitter les données d'aujourd'hui pour celles d'avant PostgreSQL.
  [Parameter(ParameterSetName = 'Installer')][Parameter(ParameterSetName = 'Retour')][Parameter(ParameterSetName = 'Restaurer')][switch]$Oui,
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
if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'ancien-nom.ps1'))) { Write-Host 'ARRÊT : ancien-nom.ps1 manque. Décompresser de nouveau tout le ZIP.'; exit 1 }
. (Join-Path $PSScriptRoot 'ancien-nom.ps1')
if ($MettreAJour) {
  if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'mise-a-jour.ps1'))) { Write-Host 'ARRÊT : mise-a-jour.ps1 manque. Décompresser de nouveau tout le ZIP.'; exit 1 }
  . (Join-Path $PSScriptRoot 'mise-a-jour.ps1')
}
# Les textes de Docker et de Canevif arrivent en UTF-8.
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }

$version = '@NUMERO@'
$image = 'canevif:@NUMERO@'
$commit = '@COMMIT@'
# Pas « canevif-postgres » : ce projet était un essai à part, avec ses propres données.
$projet = 'canevif-app'
# Le service de Canevif dans Compose, et le début du nom de ses volumes. Avant le changement de nom : $ancienNom.
$nouveauNom = 'canevif'
# Installation d'avant PostgreSQL : elle reste sur ce PC, arrêtée, sous ses noms d'origine.
$ancien = 'canevif'
$ancienHttps = 'canevif-https'
$ancienVolume = 'canevif-donnees'
$ancienReseau = 'canevif-reseau'
# Les fichiers dont Docker a besoin à chaque démarrage : effacer le dossier du ZIP ne doit pas empêcher Canevif de repartir.
$racine = Join-Path ([Environment]::GetFolderPath('LocalApplicationData', 'Create')) 'Canevif'
$fichierEtat = Join-Path $racine 'etat.json'
$copies = Join-Path $racine 'copies'
$fichiers = @('compose.yaml', 'compose.https.yaml', 'kubernetes/base/postgres/canevif.conf', 'kubernetes/base/postgres/canevif.hba',
  'kubernetes/base/postgres/comptes.sh', 'kubernetes/base/postgres/sauvegarder.sh', 'kubernetes/base/postgres/restaurer.sh')
# Ceux-ci viennent du script ou de Compose ; les autres réglages de la personne passent d'une version à l'autre.
$reglagesDuScript = @('CANEVIF_HTTPS', 'CANEVIF_SECURE_COOKIES', 'CANEVIF_PUBLIC_ORIGIN', 'CANEVIF_TRUSTED_PROXY_IPS', 'CANEVIF_DB', 'CANEVIF_ROLLING', 'CANEVIF_BOARD_DESKS')

# Une adresse de proxy peut porter un mot de passe (http://nom:secret@proxy), que docker recopie dans ses erreurs : rien ne s'affiche avant @.
function Sans-Secret([string]$texte) { return ($texte -replace '(?i)([a-z][a-z0-9+.-]*:/+)[^\s"'']*@(?!sha256:)', '$1***@' -replace '(^|[\s"''=])[^\s"''/@:=]+:(?!/)[^\s"''@]+@(?!sha256:)', '$1***@') }
function Dire([string]$texte) { Write-Host (Sans-Secret $texte) }
# Un antivirus ou l'indexation tient souvent un fichier à peine écrit : Windows refuse alors de déplacer son dossier, ou de le remplacer.
function Acces-Refuse($erreur) {
  $cause = $erreur.Exception
  while ($cause.InnerException) { $cause = $cause.InnerException }
  # Accès refusé, fichier tenu, fichier verrouillé, puis les trois refus propres au remplacement d'un fichier.
  return @(-2147024891, -2147024864, -2147024863, -2147023721, -2147023720, -2147023719) -contains $cause.HResult
}
# Reprend un geste ainsi refusé, pendant un temps borné. Toute autre erreur sort aussitôt.
function Insister([scriptblock]$geste, [int]$secondes = 20) {
  $montre = [Diagnostics.Stopwatch]::StartNew()
  for ($essais = 1; ; $essais++) {
    try { return (& $geste) }
    catch { if (-not (Acces-Refuse $_) -or $montre.Elapsed.TotalSeconds -ge $secondes) { throw } }
    if ($essais -eq 1) { Dire "Windows refuse encore l'accès à un fichier qui vient d'être écrit, le plus souvent tenu par l'antivirus. Nouvel essai, pendant $secondes secondes au plus…" }
    Start-Sleep -Milliseconds 500
  }
}
# La commande entière, à recopier telle quelle : le nom du script seul ne se lance pas dans PowerShell.
function Commande([string]$options) { return "powershell -ExecutionPolicy Bypass -File `"$PSCommandPath`" $options" }

# Lance docker et rend sa réponse. Ses avertissements, écrits à part, ne s'y mêlent qu'en cas d'échec ou avec -Tout.
# Un échec arrête le script, sauf avec -Tolerer. Aucun guillemet double dans un argument : Windows PowerShell 5.1 et PowerShell 7 ne les
# transmettent pas de la même façon.
function Docker-Lancer([string[]]$Arguments, [switch]$Tolerer, [switch]$Tout) {
  $avant = $ErrorActionPreference
  # Sans cela, Windows PowerShell 5.1 prend la moindre ligne d'erreur de docker pour un échec.
  $ErrorActionPreference = 'Continue'
  # Rien n'entre dans docker : « compose run » et « compose exec » avaleraient ce que la personne tape pour la question suivante.
  try { $lignes = @($null | & docker @Arguments 2>&1) } finally { $ErrorActionPreference = $avant }
  if ($LASTEXITCODE -eq 0 -and -not $Tout) { $lignes = @($lignes | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] }) }
  $texte = (@($lignes | ForEach-Object { "$_" }) -join "`n").Trim()
  if ($LASTEXITCODE -ne 0 -and -not $Tolerer) { throw "docker $($Arguments[0]) a échoué : $texte" }
  return $texte
}
function Conteneur-Existe([string]$nom) { return [bool](Docker-Lancer @('ps', '-aq', '--filter', "name=^/?$nom`$")) }
function Volume-Existe([string]$nom) { return [bool](Docker-Lancer @('volume', 'ls', '-q', '--filter', "name=^$nom`$")) }
function Conteneur-Tourne([string]$nom) { return [bool](Docker-Lancer @('ps', '-q', '--filter', "name=^/?$nom`$")) }
# Le nom ne suffit pas : ce conteneur doit être un Caddy qui mène à Canevif.
function Verifier-Ancien-Https {
  if (-not (Conteneur-Existe $ancienHttps)) { return }
  $fiche = Docker-Lancer @('inspect', $ancienHttps) | ConvertFrom-Json
  $fiche = @($fiche)[0]
  if ($fiche.Config.Image -notmatch '^(docker\.io/)?(library/)?caddy[:@]' -or @($fiche.Config.Cmd) -notcontains 'canevif:4173') { throw "Le conteneur « $ancienHttps » n'est pas celui que Canevif utilisait. Le renommer ou le retirer, puis recommencer." }
}
function Refuser-Ancien-Interrompu {
  foreach ($nom in @('canevif-remplace', 'canevif-https-remplace', 'canevif-echange', 'canevif-https-echange')) {
    if (Conteneur-Existe $nom) { throw 'Une mise à jour ou un retour de l''ancienne version a été interrompu. Relancer d''abord le canevif.ps1 de cette ancienne version, puis celui-ci.' }
  }
}
# Une version effacée de Docker, par un nettoyage par exemple, ne se lance plus.
function Image-La([string]$nom) { Docker-Lancer @('image', 'inspect', '--format', '{{.Id}}', $nom) -Tolerer | Out-Null; return $LASTEXITCODE -eq 0 }
# Un autre programme tient-il ce port ? Le Canevif de ce script ne compte pas : il s'arrête avant que le nouveau démarre.
function Refuser-Port-Pris([int]$port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try { $pris = $client.ConnectAsync('127.0.0.1', $port).Wait(2000) -and $client.Connected } catch { $pris = $false } finally { $client.Dispose() }
  if (-not $pris) { return }
  $tient = (Docker-Lancer @('ps', '--filter', "publish=$port", '--format', '{{.Names}}')).Split("`n")
  if (@($tient | Where-Object { $_ -match "^$projet-" -or @($ancien, $ancienHttps) -contains $_ }).Count) { return }
  throw "Le port $port est déjà pris, par exemple par l'installation Kubernetes de Canevif. Rien n'a changé. Choisir un autre port : ajouter -Port $($port + 1)."
}
# Le volume de la base date-t-il de l'installation coupée que l'état nomme, dans ce même Docker ? Au moindre doute, non : il ne s'efface pas.
function Base-Vierge([string]$note) {
  $docker, $debut = $note.Split([char[]]'|', 2)
  if (-not $docker -or -not $debut -or (Docker-Lancer @('info', '--format', '{{.ID}}') -Tolerer) -cne $docker) { return $false }
  foreach ($nom in @($nouveauNom, $ancienNom)) { if (Conteneur-Existe "$projet-$nom-1") { return $false } }
  $ne = [DateTimeOffset]::MinValue
  $lu = Docker-Lancer @('volume', 'inspect', '--format', '{{.CreatedAt}}', "${projet}_postgres-data") -Tolerer
  return [DateTimeOffset]::TryParse($lu, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None, [ref]$ne) -and $ne -ge [DateTimeOffset]::Parse($debut, [Globalization.CultureInfo]::InvariantCulture)
}
# Un Canevif répond-il ? Celui qui redémarre sans fin ne compte pas.
function En-Service {
  if (Conteneur-Tourne $ancien) { return $true }
  return [bool](Docker-Lancer @('ps', '-q', '--filter', "name=^/?$projet-$nouveauNom-1`$", '--filter', "name=^/?$projet-$ancienNom-1`$", '--filter', 'status=running', '--filter', 'health=healthy'))
}
function Arreter-Ancien { foreach ($nom in @($ancienHttps, $ancien)) { if (Conteneur-Tourne $nom) { Docker-Lancer @('stop', '-t', '40', $nom) | Out-Null } } }

# Le Docker choisi au départ, pour tout le script : une autre fenêtre peut en changer pendant une question.
$contexteAvant = $env:DOCKER_CONTEXT
function Fixer-Docker {
  if ($env:DOCKER_HOST) { return }
  $vu = Docker-Lancer @('context', 'show') -Tolerer
  if ($LASTEXITCODE -ne 0 -or $vu -notmatch '^[A-Za-z0-9][A-Za-z0-9_.+-]*$') { throw 'Docker ne dit pas quel contexte il emploie. Rien n''a été fait. Voir « docker context ls ».' }
  $env:DOCKER_CONTEXT = $vu
}
function Verifier-Docker {
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker est introuvable. Installer Docker Desktop, puis recommencer.' }
  $systeme = Docker-Lancer @('version', '--format', '{{.Server.Os}}') -Tolerer
  if ($LASTEXITCODE -ne 0) { throw 'Docker ne répond pas. Démarrer Docker Desktop, attendre qu''il soit prêt, puis recommencer.' }
  if ($systeme -ne 'linux') { throw 'Docker Desktop doit utiliser les conteneurs Linux.' }
  $compose = Docker-Lancer @('compose', 'version', '--short') -Tolerer
  if ($LASTEXITCODE -ne 0 -or $compose -notmatch '^v?(\d+\.\d+\.\d+)' -or [version]$Matches[1] -lt [version]'2.24.4') { throw 'Docker Compose 2.24.4 ou plus récent est nécessaire. Mettre Docker Desktop à jour, puis recommencer.' }
}

# Sans Get-FileHash : Windows PowerShell 5.1 ne le trouve pas quand il est lancé depuis PowerShell 7.
function Empreinte([string]$chemin) {
  $calcul = [System.Security.Cryptography.SHA256]::Create()
  $flux = [IO.File]::OpenRead($chemin)
  try { return [BitConverter]::ToString($calcul.ComputeHash($flux)).Replace('-', '').ToLowerInvariant() } finally { $flux.Dispose(); $calcul.Dispose() }
}
function Verifier-Fichier([string]$nom, [string]$lieu = $PSScriptRoot) {
  $ligne = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'SHA256SUMS') | Where-Object { $_ -match "^[0-9a-f]{64}  $([regex]::Escape($nom))`$" }
  if (-not $ligne) { throw "SHA256SUMS ne connaît pas $nom." }
  if ((Empreinte (Join-Path $lieu $nom)) -ne "$ligne".Split(' ')[0]) { throw "Le fichier $nom a changé. Télécharger de nouveau le ZIP." }
}
function Preparer-Image {
  Dire 'Vérification et chargement de Canevif…'
  foreach ($nom in @('canevif-linux-amd64.tar') + $fichiers) { Verifier-Fichier $nom }
  Docker-Lancer @('load', '-i', (Join-Path $PSScriptRoot 'canevif-linux-amd64.tar')) | Out-Null
  if (-not (Docker-Lancer @('image', 'inspect', '--format', '{{json .Config.Labels}}', $image)).Contains("`"org.opencontainers.image.revision`":`"$commit`"")) { throw "L'image chargée n'est pas celle de $commit." }
}

# Le contenu est sur le disque avant de porter son nom : une coupure de courant ne laisse pas un fichier vide.
function Ecrire-Fichier([string]$chemin, [string]$texte) {
  $octets = (New-Object System.Text.UTF8Encoding $false).GetBytes($texte)
  $flux = New-Object System.IO.FileStream $chemin, ([IO.FileMode]::Create)
  try { $flux.Write($octets, 0, $octets.Length); $flux.Flush($true) } finally { $flux.Dispose() }
}

# L'état : « actuelle » et « avant » nomment un dossier d'installation, ou « ancien » pour celle d'avant PostgreSQL. « encours » : une mise à jour
# ou un retour commencé, à reprendre s'il a été coupé ; « vierge » : le Docker et l'heure d'une base commencée ici et jamais servie ; « restauration » : la copie qu'un -Restaurer coupé remettait ; « ecritures » : le compteur de la base quand « archive » a été prise ; « moteur » : le Docker où est cette installation ; « archive » : la copie prise avant lui, gardée jusqu'à sa fin. Écrit d'un seul geste.
# Dossier de la dernière installation, d'après Docker : son étiquette le nomme même si le fichier d'état est perdu.
# Celle de PostgreSQL, qui lit ses fichiers dans ce dossier : Compose garde le conteneur de Canevif, étiquette comprise, si rien ne change pour lui.
function Dossier-Connu {
  if (-not (Conteneur-Existe "$projet-postgres-1")) { return '' }
  $etiquettes = Docker-Lancer @('inspect', '--format', '{{json .Config.Labels}}', "$projet-postgres-1") | ConvertFrom-Json
  $lieu = $etiquettes.PSObject.Properties['com.docker.compose.project.working_dir']
  if (-not $lieu -or "$($lieu.Value)" -notmatch '([^\\/]+)[\\/]?$') { return '' }
  $nom = $Matches[1]
  if (Test-Path -LiteralPath (Join-Path (Join-Path $racine $nom) 'reglages.json') -PathType Leaf) { return $nom }
  return ''
}
# Le Docker du moment est-il celui de l'installation que l'état décrit ? Un autre peut avoir son propre Canevif, sous les mêmes noms.
function Verifier-Moteur($etat, [bool]$lu) {
  $ici = Docker-Lancer @('info', '--format', '{{.ID}}') -Tolerer
  if ($LASTEXITCODE -ne 0) { throw 'Docker ne répond plus. Rien n''a été fait.' }
  $autre = $etat.moteur -and $ici -and $etat.moteur -cne $ici
  # Une version d'avant ne l'a pas noté : la base en place dit de quel dossier elle vient.
  if (-not $etat.moteur -and $lu -and $etat.actuelle -and $etat.actuelle -ne 'ancien' -and (Conteneur-Existe "$projet-postgres-1")) {
    $etiquettes = Docker-Lancer @('inspect', '--format', '{{json .Config.Labels}}', "$projet-postgres-1") | ConvertFrom-Json
    $lieu = $etiquettes.PSObject.Properties['com.docker.compose.project.working_dir']
    $nom = if ($lieu) { @("$($lieu.Value)" -split '[\\/]' | Where-Object { $_ })[-1] } else { '' }
    $autre = @($etat.actuelle, $etat.avant, $etat.encours) -notcontains $nom
  }
  if ($autre) { throw "L'installation de ce PC est dans un autre Docker. Celui-ci, « $(if ($env:DOCKER_HOST) { $env:DOCKER_HOST } else { $env:DOCKER_CONTEXT }) », peut avoir son propre Canevif : rien n'y a été fait. Voir « docker context ls », revenir au bon avec « docker context use NOM », puis relancer. Pour installer quand même dans celui-ci, renommer d'abord le dossier $racine ; vos copies restent dans son sous-dossier « copies »." }
  if ($ici) { $etat.moteur = $ici }
}
function Lire-Etat {
  $etat = @{ actuelle = ''; avant = ''; encours = ''; archive = ''; vierge = ''; restauration = ''; ecritures = ''; moteur = '' }
  $vu = $false
  foreach ($chemin in @($fichierEtat, "$fichierEtat.neuf")) {
    if (-not (Test-Path -LiteralPath $chemin)) { continue }
    $vu = $true
    try {
      $lu = [IO.File]::ReadAllText($chemin) | ConvertFrom-Json
      foreach ($cle in @('actuelle', 'avant', 'encours', 'archive')) { $etat[$cle] = "$($lu.$cle)" }
      foreach ($cle in @('vierge', 'restauration', 'ecritures', 'moteur')) { if ($lu.PSObject.Properties[$cle]) { $etat[$cle] = "$($lu.$cle)" } }
    } catch { continue }
    # Avant de rien remettre en service.
    Verifier-Moteur $etat $true
    # L'ancien conteneur a pu être supprimé à la main : les données PostgreSQL, elles, sont toujours là.
    if ($etat.actuelle -eq 'ancien' -and -not (Conteneur-Existe $ancien)) { $etat.actuelle = $(if ($etat.avant -ne 'ancien') { $etat.avant } else { '' }); $etat.avant = '' }
    # Une copie déjà notée vient d'un essai interrompu : on a pu écrire depuis, elle ne remplace rien sans accord.
    $script:repris = [bool]$etat.archive
    # Coupée, l'opération a pu laisser Canevif arrêté : même si celle-ci s'arrête aussitôt, la version d'avant repart.
    if ($etat.encours -and -not (En-Service)) { $script:defaire = $etat.Clone() }
    if ($etat.restauration -and -not $Restaurer) {
      $script:defaire = $null
      throw "La remise d'une copie a été coupée : la base peut être celle d'avant ou celle de la copie. Finir d'abord : $(Commande "-Restaurer `"$($etat.restauration)`""). Pour garder plutôt les données d'avant, donner à -Restaurer le dossier « canevif-avant-restauration-… » le plus récent de $copies."
    }
    return $etat
  }
  if ($vu) { throw "Le fichier $fichierEtat est illisible. Supprimer etat.json et etat.json.neuf dans ce dossier, puis relancer canevif.ps1 : vos données sont ailleurs, dans les volumes Docker." }
  $connu = Dossier-Connu
  $aussi = Conteneur-Existe $ancien
  if ($connu -and $aussi -and (Conteneur-Tourne $ancien)) { $etat.actuelle = 'ancien'; $etat.avant = $connu }
  elseif ($connu) { $etat.actuelle = $connu; if ($aussi) { $etat.avant = 'ancien' } }
  elseif ($aussi) { $etat.actuelle = 'ancien' }
  Verifier-Moteur $etat $false
  return $etat
}
function Ecrire-Etat($etat) {
  $neuf = "$fichierEtat.neuf"
  try {
    Insister { Ecrire-Fichier $neuf ($etat | ConvertTo-Json) }
    # À part : après un remplacement raté, ce fichier peut être le seul exemplaire.
    Insister { if (Test-Path -LiteralPath $fichierEtat) { [IO.File]::Replace($neuf, $fichierEtat, [NullString]::Value) } else { [IO.File]::Move($neuf, $fichierEtat) } }
  } catch {
    if (-not (Acces-Refuse $_)) { throw }
    throw "Windows refuse l'accès à $fichierEtat, le plus souvent tenu par l'antivirus ou par une synchronisation. Vos données sont ailleurs. Attendre quelques minutes, puis relancer la même commande. $($_.Exception.Message)"
  }
}
# Note une opération commencée, et ce qu'il faudra remettre si elle échoue.
function Commencer($etat) { Ecrire-Etat $etat; $script:defaire = $etat.Clone() }

function Lire-Reglages([string]$dossier) { return [IO.File]::ReadAllText((Join-Path (Join-Path $racine $dossier) 'reglages.json')) | ConvertFrom-Json }
# Le nom du service dans cette installation. Celle qu'on quitte garde ses fichiers, donc le sien.
function Service-De([string]$dossier) { if ((Lire-Reglages $dossier).services.PSObject.Properties[$ancienNom]) { return $ancienNom } else { return $nouveauNom } }
function Compose([string]$dossier, [string[]]$Arguments, [switch]$Tolerer, [switch]$Tout) {
  $lieu = Join-Path $racine $dossier
  $acces = (Lire-Reglages $dossier).'x-canevif'
  $env:CANEVIF_IMAGE = $acces.image; $env:CANEVIF_HOTE = $acces.hote; $env:CANEVIF_PORT = "$($acces.port)"; $env:CANEVIF_ECOUTE = $acces.ecoute
  return Docker-Lancer (@('compose', '--project-name', $projet, '--project-directory', $lieu, '-f', (Join-Path $lieu 'compose.yaml'), '-f', (Join-Path $lieu 'compose.https.yaml'),
      '-f', (Join-Path $lieu 'reglages.json')) + $Arguments) -Tolerer:$Tolerer -Tout:$Tout
}
$demarrer = @('up', '--detach', '--no-build', '--wait', '--wait-timeout', '240')

# Réglages de la personne, dans l'installation en place : ils passent à la nouvelle version, l'IA aussi sauf si elle est changée ou retirée.
function Reglages-En-Place([string]$source) {
  $place = @{ environnement = @{}; montages = @(); hotes = @(); hote = 'localhost'; port = 8443; ecoute = '127.0.0.1' }
  if (-not $source) { return $place }
  if ($source -ne 'ancien') {
    $lus = Lire-Reglages $source
    $place.hote = $lus.'x-canevif'.hote; $place.port = [int]$lus.'x-canevif'.port; $place.ecoute = $lus.'x-canevif'.ecoute
    $service = $lus.services.(Service-De $source)
    foreach ($reglage in $service.environment.PSObject.Properties) { $place.environnement[(Nom-Du-Reglage $reglage.Name)] = "$($reglage.Value)".Replace('$$', '$') }
    $place.montages = @($service.volumes | Where-Object { $_ } | ForEach-Object { @{ type = 'bind'; source = $_.source.Replace('$$', '$'); target = $_.target; read_only = [bool]$_.read_only } })
    $place.hotes = @($service.extra_hosts | Where-Object { $_ } | ForEach-Object { "$_" })
    return $place
  }
  $fiche = @(Docker-Lancer @('inspect', $ancien) | ConvertFrom-Json)[0]
  $donnees = @($fiche.Mounts | Where-Object { $_.Destination -eq $ancienDossier })
  if ($donnees.Count -ne 1 -or $donnees[0].Type -ne 'volume' -or $donnees[0].Name -ne $ancienVolume) { throw "Le conteneur « $ancien » n'utilise pas le volume $ancienVolume : ce n'est pas une ancienne installation de Canevif. Rien n'a été touché. Le renommer, par exemple « docker rename $ancien autre-$ancien », puis recommencer." }
  $origine = Docker-Lancer @('image', 'inspect', '--format', '{{json .Config.Env}}', $fiche.Image) -Tolerer
  $deLImage = @()
  # En deux temps : Windows PowerShell 5.1 rend sinon un tableau dans un tableau.
  if ($LASTEXITCODE -eq 0) { $deLImage = $origine | ConvertFrom-Json; $deLImage = @($deLImage) }
  foreach ($reglage in @($fiche.Config.Env)) {
    $nom, $valeur = $reglage.Split([char[]]'=', 2)
    if ($nom -eq $ancienneOrigine -and $valeur -match '^https://([^:/]+):(\d+)$') { $place.hote = $Matches[1]; $place.port = [int]$Matches[2] }
    $nom = Nom-Du-Reglage $nom
    if ($nom -and $deLImage -notcontains $reglage -and $reglagesDuScript -notcontains $nom) { $place.environnement[$nom] = $valeur }
  }
  $perdus = @($fiche.Config.Env | Where-Object { -not (Nom-Du-Reglage $_.Split('=')[0]) -and $deLImage -notcontains $_ } | ForEach-Object { $_.Split('=')[0] })
  $perdus += @($fiche.NetworkSettings.Networks.PSObject.Properties | Where-Object { @('bridge', $ancienReseau) -notcontains $_.Name } | ForEach-Object { "réseau $($_.Name)" })
  if ($fiche.HostConfig.PSObject.Properties['Mounts'] -and $fiche.HostConfig.Mounts) { $perdus += @($fiche.HostConfig.Mounts | ForEach-Object { "montage $($_.Target)" }) }
  if ($fiche.HostConfig.Binds) { foreach ($montage in @($fiche.HostConfig.Binds)) {
    if ($montage -notmatch '^(.+):(/[^:]*?)(:[a-zA-Z,]+)?$' -or $Matches[2] -eq $ancienDossier) { continue }
    # Un nom sans barre est un volume Docker, pas un fichier de ce PC.
    if ($Matches[1].IndexOfAny([char[]]'\/') -lt 0) { $perdus += "volume $($Matches[1])" } else { $place.montages += @{ type = 'bind'; source = $Matches[1]; target = $Matches[2]; read_only = "$($Matches[3])" -match 'ro' } }
  } }
  if ($fiche.HostConfig.ExtraHosts) { $place.hotes = @($fiche.HostConfig.ExtraHosts) }
  if (Ouvert-Au-Reseau 'ancien') { $place.ecoute = '0.0.0.0' }
  if ($deLImage.Count -and $perdus.Count) { Dire "Réglages que la nouvelle version ne reprend pas : $($perdus -join ', ')." }
  return $place
}
function Poser-Ia($place) {
  $donnee = [bool]($IaAdresse -or $IaModele -or $IaCle)
  if (-not $donnee -and -not $SansIa) { return }
  if ($donnee -and (-not ($IaAdresse -and $IaModele -and $IaCle) -or $SansIa)) { throw 'L''IA demande -IaAdresse, -IaModele et -IaCle ensemble.' }
  $secret = '/run/secrets/canevif-ai-key'
  foreach ($nom in @($place.environnement.Keys)) { if ($nom -like 'CANEVIF_AI_*') { $place.environnement.Remove($nom) } }
  $place.montages = @($place.montages | Where-Object { $_.target -ne $secret })
  $place.hotes = @($place.hotes | Where-Object { $_ -notmatch '^host\.docker\.internal[:=]' })
  if ($SansIa) { return }
  $lue = $null
  if (-not [uri]::TryCreate($IaAdresse, [UriKind]::Absolute, [ref]$lue) -or @('http', 'https') -notcontains $lue.Scheme) { throw 'L''adresse de l''IA doit commencer par http:// ou https://.' }
  if (-not (Test-Path -LiteralPath $IaCle -PathType Leaf)) { throw "Le fichier de la clé est introuvable : $IaCle" }
  if (-not "$([IO.File]::ReadAllText((Resolve-Path -LiteralPath $IaCle).ProviderPath))".Trim()) { throw "Le fichier de la clé est vide : $IaCle. Si le serveur n'en demande pas, y écrire un mot quelconque." }
  $place.montages += @{ type = 'bind'; source = (Resolve-Path -LiteralPath $IaCle).ProviderPath; target = $secret; read_only = $true }
  $place.environnement.CANEVIF_AI_KEY_FILE = $secret; $place.environnement.CANEVIF_AI_BASE_URL = $IaAdresse; $place.environnement.CANEVIF_AI_MODEL = $IaModele
  if ($lue.Scheme -eq 'http') { $place.environnement.CANEVIF_AI_PLAIN_HTTP_HOSTS = $lue.Host }
  # Ce PC, vu d'un conteneur.
  if ($lue.Host -eq 'host.docker.internal') { $place.hotes += 'host.docker.internal:host-gateway' }
}

# Un dossier neuf par exécution : l'installation en place garde le sien, réglages compris, tant que la nouvelle ne sert pas.
function Preparer-Dossier($place) {
  $dossier = "$version-$(Get-Date -Format yyyyMMdd-HHmmss)-$PID"
  $lieu = Join-Path $racine $dossier
  foreach ($nom in $fichiers) {
    $cible = Join-Path $lieu $nom
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $cible) | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $nom) -Destination $cible
    Verifier-Fichier $nom $lieu
  }
  # Compose prend « $ » pour une variable.
  $environnement = @{}
  foreach ($nom in $place.environnement.Keys) { $environnement[$nom] = $place.environnement[$nom].Replace('$', '$$') }
  $montages = @($place.montages | ForEach-Object { @{ type = 'bind'; source = $_.source.Replace('$', '$$'); target = $_.target; read_only = $_.read_only } })
  $reglages = @{ 'x-canevif' = @{ image = $image; hote = $place.hote; port = $place.port; ecoute = $place.ecoute }
    services = @{ $nouveauNom = @{ image = $image; environment = $environnement; volumes = $montages; extra_hosts = @($place.hotes) } } }
  # Du JSON, que Compose lit comme du YAML.
  Ecrire-Fichier (Join-Path $lieu 'reglages.json') ($reglages | ConvertTo-Json -Depth 8)
  return $dossier
}
function Ranger($etat) {
  Get-ChildItem -LiteralPath $racine -Directory | Where-Object { $_.Name -match '-\d{8}-\d{6}-\d+$' -and @($etat.actuelle, $etat.avant, $etat.encours) -notcontains $_.Name } |
    ForEach-Object { try { Remove-Item -LiteralPath $_.FullName -Recurse -Force } catch { } }
}

# L'image de la version qui sort du retour, environ 670 Mo, et elle seule. Pas si l'installation Kubernetes de ce PC la nomme.
function Oublier-Image($etat, [string]$oubliee) {
  if ($oubliee -cnotmatch '^canevif:((recette-)?[0-9a-f]{7}|\d+\.\d+\.\d+)$') { return }
  foreach ($cote in @($etat.actuelle, $etat.avant | Where-Object { $_ -and $_ -ne 'ancien' })) { if ((Lire-Reglages $cote).'x-canevif'.image -eq $oubliee) { return } }
  $clusters = Join-Path (Split-Path -Parent $racine) 'Canevif-Kubernetes'
  if (Test-Path -LiteralPath $clusters) {
    $numero = $oubliee -creplace '^canevif:(recette-)?', ''
    foreach ($fichier in @(Get-ChildItem -LiteralPath $clusters -Recurse -Filter 'etat.json*')) { if ([IO.File]::ReadAllText($fichier.FullName).Contains($numero)) { return } }
  }
  # Sans forcer : Docker garde une image dont un conteneur, même arrêté, se sert.
  Docker-Lancer @('image', 'rm', $oubliee) -Tolerer | Out-Null
}

function Origine-De([string]$cote) {
  if ($cote -ne 'ancien') { $acces = (Lire-Reglages $cote).'x-canevif'; return "https://$($acces.hote):$($acces.port)" }
  $ligne = (Docker-Lancer @('inspect', '--format', '{{range .Config.Env}}{{println .}}{{end}}', $ancien)).Split("`n") | Where-Object { $_ -like "$ancienneOrigine=*" }
  if ($ligne) { return "$ligne".Substring("$ancienneOrigine=".Length).Trim() }
  return 'http://localhost:4173'
}
function Ouvert-Au-Reseau([string]$cote) {
  if ($cote -ne 'ancien') { return (Lire-Reglages $cote).'x-canevif'.ecoute -ne '127.0.0.1' }
  foreach ($nom in @($ancien, $ancienHttps)) {
    if (-not (Conteneur-Existe $nom)) { continue }
    $adresses = [regex]::Matches((Docker-Lancer @('inspect', '--format', '{{json .HostConfig.PortBindings}}', $nom)), '"HostIp":"([^"]*)"')
    foreach ($trouvee in $adresses) { if (@('127.0.0.1', '::1') -notcontains $trouvee.Groups[1].Value) { return $true } }
  }
  return $false
}
function Inscription-Fermee([string]$cote) {
  if ($cote -eq 'ancien') { return (Conteneur-Existe $ancien) -and (Docker-Lancer @('inspect', '--format', '{{json .Config.Env}}', $ancien)) -cmatch '"[A-Z]+_PASSWORD_REGISTRATION=0"' }
  $choix = @((Lire-Reglages $cote).services.(Service-De $cote).environment.PSObject.Properties | Where-Object { (Nom-Du-Reglage $_.Name) -eq 'CANEVIF_PASSWORD_REGISTRATION' })
  return [bool]($choix.Count -and $choix[0].Value -eq '0')
}

# Canevif seul, sous ses deux noms : les fichiers d'une version ne connaissent pas le service de l'autre.
function Arreter-Canevif([string]$cote) {
  Compose $cote @('stop', (Service-De $cote)) | Out-Null
  foreach ($nom in @($nouveauNom, $ancienNom)) { if (Conteneur-Tourne "$projet-$nom-1") { Docker-Lancer @('stop', '-t', '40', "$projet-$nom-1") | Out-Null } }
}
function Outil-De([string]$cote) {
  if ([IO.File]::ReadAllText((Join-Path (Join-Path $racine $cote) 'compose.yaml')) -notmatch 'image: (\S+@sha256:[0-9a-f]{64})') { throw 'compose.yaml ne nomme pas l''image de PostgreSQL.' }
  return $Matches[1]
}
# Entre l'ancien nom et le nouveau, la base reste où elle est ; deux petits volumes changent de nom. Canevif est arrêté. Sans danger à rejouer.
function Suivre-Donnees([string]$de, [string]$cote) {
  $vers = Service-De $cote
  if ($de -eq $vers) { return }
  $lieu = Join-Path $racine $cote
  $outil = Outil-De $cote
  $script = Join-Path $lieu 'copie-de-volume.sh'
  Ecrire-Fichier $script $copieDeVolume.Replace("`r", '')
  foreach ($piece in @('data', 'cles')) {
    if (-not (Volume-Existe "${projet}_$de-$piece")) { continue }
    $cible = "${projet}_$vers-$piece"
    if (-not (Volume-Existe $cible)) { Docker-Lancer @('volume', 'create', '--label', "com.docker.compose.project=$projet", '--label', "com.docker.compose.volume=$vers-$piece", $cible) | Out-Null }
    Docker-Lancer @('run', '--rm', '--network', 'none', '--user', '0:0', '--cap-drop', 'ALL', '--cap-add', 'CHOWN', '--cap-add', 'DAC_OVERRIDE', '--cap-add', 'FOWNER', '--cap-add', 'FSETID',
      '--security-opt', 'no-new-privileges', '--volume', "${projet}_$de-${piece}:/de:ro", '--volume', "${cible}:/vers", '--volume', "${script}:/copie.sh:ro", '--entrypoint', 'bash', $outil, '/copie.sh') | Out-Null
  }
}
# Entre les deux noms, tout le monde se reconnecte : le navigateur garde l'ancien témoin, qui rouvrirait après un retour une session quittée depuis.
function Fermer-Sessions([string]$cote) { Compose $cote @('exec', '-T', 'postgres', 'psql', '--no-psqlrc', '-q', '-v', 'ON_ERROR_STOP=1', 'canevif', '-c', 'DELETE FROM sessions') | Out-Null }

# Démarre PostgreSQL et amène la base à la forme de cette version, qui refuse une forme plus récente.
function Preparer-Base([string]$cote) {
  # Le schéma ne change pas sous un Canevif en marche, que Docker a pu relancer avec le PC.
  Arreter-Canevif $cote
  # Une première fois sans Canevif : personne n'entre avant que la base soit prête. Personne n'est désigné par cette étape.
  Compose $cote ($demarrer + @('postgres')) | Out-Null
  Compose $cote @('run', '--rm', '--no-deps', '-T', 'schema', 'node', 'server/postgres/manage.mjs', 'migrate', '--contract', 'application-administration') | Out-Null
}
# Met une installation en service, l'autre étant arrêtée. Sans danger à rejouer.
function Servir([string]$cote) {
  if ($cote -eq 'ancien') {
    Docker-Lancer @('start', $ancien) | Out-Null
    for ($essai = 0; ; $essai++) {
      Docker-Lancer @('exec', $ancien, 'node', 'scripts/container-healthcheck.mjs') -Tolerer | Out-Null
      if ($LASTEXITCODE -eq 0) { break }
      if ($essai -ge 90 -or -not (Conteneur-Tourne $ancien)) { throw "L'ancienne version n'a pas démarré : $(Docker-Lancer @('logs', '--tail', '15', $ancien) -Tolerer -Tout)" }
      Start-Sleep -Seconds 1
    }
    if (Conteneur-Existe $ancienHttps) { Docker-Lancer @('start', $ancienHttps) | Out-Null }
    return
  }
  $sienne = (Lire-Reglages $cote).'x-canevif'.image
  if (-not (Image-La $sienne)) { throw "L'image $sienne n'est plus dans Docker, sans doute après un nettoyage. Relancer le canevif.ps1 du ZIP de cette version, ou installer la plus récente." }
  Preparer-Base $cote
  $reponse = Compose $cote $demarrer -Tolerer
  if ($LASTEXITCODE -ne 0) { throw "Canevif n'a pas démarré : $((@($reponse.Split("`n")) | Select-Object -Last 3) -join "`n")`n$(Compose $cote @('logs', '--no-color', '--tail', '15', 'schema', (Service-De $cote)) -Tolerer -Tout)" }
}
function Quitter([string]$cote) {
  if ($cote -eq 'ancien') { Arreter-Ancien } elseif ($cote) { Compose $cote @('stop') | Out-Null }
}

# Archive vérifiée de la base, sortie sur ce PC. Rend son nom ; elle reste aussi dans le volume des sauvegardes jusqu'à Effacer-Archive.
function Copier-Donnees([string]$cote, [string]$quand) {
  Compose $cote ($demarrer + @('postgres')) | Out-Null
  $reponse = Compose $cote @('exec', '-T', 'postgres', 'bash', '/outils/sauvegarder.sh')
  if ($reponse -notmatch '(canevif-\d{8}-\d{6}\.dump)') { throw "Réponse inattendue de la sauvegarde : $reponse" }
  $archive = $Matches[1]
  $empreinte = (Compose $cote @('exec', '-T', 'postgres', 'sha256sum', "/sauvegardes/$archive")).Split(' ')[0]
  # Jamais dans le dossier courant : il est souvent synchronisé, par OneDrive par exemple.
  $lieu = Join-Path $copies "canevif-$quand-$(Get-Date -Format yyyyMMdd-HHmmss)"
  # Sous un nom provisoire jusqu'à la fin : une copie tronquée par un disque plein ne passe pas pour une bonne.
  $essai = "$lieu.incomplete"
  try {
    New-Item -ItemType Directory -Force -Path $essai | Out-Null
    Compose $cote @('cp', "postgres:/sauvegardes/$archive", (Join-Path $essai $archive)) | Out-Null
    if ((Insister { Empreinte (Join-Path $essai $archive) }) -ne $empreinte) { throw 'La copie des données ne correspond pas à l''original.' }
    # Sans cette clé, les liens visiteurs déjà donnés ne se retrouvent pas après une restauration. Elle n'existe qu'après le premier lien.
    $cle = Sortir-Cle $cote $essai
    Insister { [IO.Directory]::Move($essai, $lieu) }
  } catch {
    $raison = $_.Exception.Message
    $conseil = if (Acces-Refuse $_) { "Windows y refuse l'accès à un fichier, le plus souvent tenu par l'antivirus ou par une synchronisation. Attendre quelques minutes, puis relancer la même commande." } else { 'Vérifier la place sur le disque de ce PC.' }
    try { Insister { if (Test-Path -LiteralPath $essai) { Remove-Item -LiteralPath $essai -Recurse -Force -ErrorAction Stop } } 5 } catch { }
    Effacer-Archives $cote @($archive)
    $reste = if (Test-Path -LiteralPath $essai) { "un reste est à effacer : $essai" } else { "rien n'en reste" }
    throw "La copie de vos données dans $copies a échoué, et $reste. $conseil $raison"
  }
  Dire "Copie de vos données : $lieu"
  if ($cle) { Dire 'Elle contient vos comptes, vos tableaux et la clé des liens visiteurs : la garder en lieu sûr.' }
  else { Dire 'Elle contient vos comptes et vos tableaux : la garder en lieu sûr. Aucun lien visiteur n''a encore été créé, il n''y a donc pas de clé à copier.' }
  return $archive
}
# Un conteneur jamais lancé, le temps d'un geste : la clé se lit et se remet même si celui de Canevif a été supprimé.
function Avec-Volume([string]$cote, [scriptblock]$geste) {
  $service = Service-De $cote
  $nom = "canevif-cle-$PID"
  Docker-Lancer @('create', '--name', $nom, '--network', 'none', '--volume', "${projet}_$service-data:/cle", (Outil-De $cote), 'true') | Out-Null
  try { & $geste $nom } finally { Docker-Lancer @('rm', $nom) -Tolerer | Out-Null }
}
# Fenêtre fermée pendant une copie de la clé : ce conteneur reste, jamais lancé. Le verrou tenu, aucun autre lancement ne s'en sert.
function Ranger-Restes {
  $restes = Docker-Lancer @('ps', '-aq', '--filter', 'name=^/?canevif-cle-[0-9]+$', '--filter', 'status=created') -Tolerer
  if ($LASTEXITCODE -eq 0 -and $restes) { Docker-Lancer (@('rm') + ($restes -split "`n")) -Tolerer | Out-Null }
}
# Vrai si la clé a été copiée, faux si elle n'existe pas. Un échec n'est pas une absence.
function Sortir-Cle([string]$cote, [string]$lieu) {
  if (-not (Volume-Existe "${projet}_$(Service-De $cote)-data")) { return $false }
  return Avec-Volume $cote {
    param($nom)
    $reponse = Docker-Lancer @('cp', "${nom}:/cle/visitor-link-key", (Join-Path $lieu 'visitor-link-key')) -Tolerer
    if ($LASTEXITCODE -eq 0) { return $true }
    if ($reponse -match 'Could not find|No such file|not found') { return $false }
    throw "La clé des liens visiteurs n'a pas pu être copiée : $reponse"
  }
}
function Effacer-Archives([string]$cote, [string[]]$noms) { foreach ($nom in $noms) { if ($nom) { Compose $cote @('exec', '-T', 'postgres', 'rm', '-f', "/sauvegardes/$nom") -Tolerer | Out-Null } } }

# La nouvelle image de PostgreSQL demande un processeur x86-64-v3 : elle seule sait s'il convient. À jouer avant tout arrêt.
function Verifier-Processeur([string]$cote) {
  $essai = Docker-Lancer @('run', '--rm', '--network', 'none', '--entrypoint', 'true', (Outil-De $cote)) -Tolerer -Tout
  if ($LASTEXITCODE -eq 0) { return }
  if ($essai -match 'x86-64-v3') { throw 'Le processeur de ce PC est trop ancien pour cette version : PostgreSQL 16.16 demande AVX2 (x86-64-v3 : Intel Core depuis 2013, AMD depuis 2015). Rien n''a changé.' }
  throw "PostgreSQL ne se lance pas sur ce PC. Rien n'a changé. $essai"
}

# Chaque écriture de Canevif avance ce compteur, que la copie emporte. Vide : la base ne le dit pas.
function Compter-Ecritures([string]$cote) {
  $lu = Compose $cote @('exec', '-T', 'postgres', 'psql', '--no-psqlrc', '-q', '-At', '-v', 'ON_ERROR_STOP=1', 'canevif', '-c', 'SELECT sum(writes) FROM cv_meta') -Tolerer
  if ($LASTEXITCODE -eq 0 -and $lu -match '^\d+$') { return $lu } else { return '' }
}
# La première copie d'une opération est celle d'avant tout changement : reprise après une coupure, l'opération la garde.
function Garder-Archive($etat, [string]$nom, [string]$ecritures) {
  $script:archives += $nom
  if (-not $etat.archive) { $etat.archive = $nom; $etat.ecritures = $ecritures }
  Commencer $etat
}

function Demander-Accord([string]$question) {
  if ($Oui) { return }
  if ("$(Read-Host $question)".Trim() -ne 'OUI') { throw 'Rien n''a été changé.' }
}

# Personne n'est désigné sans une adresse donnée ici par la personne qui exploite ce PC.
function Designer([string]$cote, [string]$adresse) {
  if (-not $adresse) {
    $deja = Compose $cote @('exec', '-T', (Service-De $cote), 'node', 'server/manage-accounts.mjs', 'administrator')
    if ($deja -match '@' -and -not $Administrer) { Dire "Administration générale, déjà confiée à : $deja"; return }
    Dire ''
    Dire "Qui administre tout Canevif ? Ouvrir $(Origine-De $cote), y créer votre compte si besoin, puis taper ici son adresse e-mail."
    Dire 'Cette personne voit tous les comptes et tous les espaces, mais aucun tableau. Réponse vide : plus tard.'
  }
  while ($true) {
    $demandee = $adresse
    if (-not $demandee) { $demandee = "$(Read-Host 'Adresse e-mail')".Trim() }
    if (-not $demandee) { Dire "Personne n'a été désigné. Pour le faire : $(Commande '-Administrer')"; return }
    $reponse = Compose $cote @('exec', '-T', (Service-De $cote), 'node', 'server/manage-accounts.mjs', 'administrator', '--email', $demandee, '--add') -Tolerer
    if ($LASTEXITCODE -eq 0) { Dire "Administration générale confiée à : $reponse"; Dire 'Recharger la page : « Administration générale » apparaît dans la colonne de gauche de l''accueil.'; return }
    Dire $reponse
    if ($adresse) { Dire "Canevif est installé, mais personne n'a été désigné. Créer le compte, puis : $(Commande '-Administrer')"; $script:codeDeSortie = 2; return }
  }
}

function Installer {
  $demande = $Reseau.Trim().ToLowerInvariant()
  if ($demande -and $demande -notmatch '^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$') { throw 'Le nom du réseau doit être celui de ce PC ou son adresse, sans https:// ni port. Un nom avec un accent ou « _ » ne convient pas : donner alors l''adresse IPv4 de ce PC, que « ipconfig » affiche, par exemple -Reseau 192.168.1.20.' }
  if ($demande -match '^[0-9.]+$' -and $demande -notmatch '^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(?!$)|$)){4}$') { throw "$demande n'est pas une adresse IPv4 : quatre nombres de 0 à 255, comme 192.168.1.20. Rien n'a changé." }
  if ($Port -lt 1024 -or $Port -gt 65535) { throw 'Le port doit être compris entre 1024 et 65535.' }
  Refuser-Ancien-Interrompu
  Verifier-Ancien-Https
  New-Item -ItemType Directory -Force -Path $racine | Out-Null
  $etat = Lire-Etat
  # Après un retour à l'ancienne version, les données PostgreSQL quittées ce jour-là reprennent.
  $source = @($etat.actuelle, $etat.avant | Where-Object { $_ -and $_ -ne 'ancien' }) + @($etat.actuelle)
  $source = "$($source[0])"
  $place = Reglages-En-Place $source
  # La base existe, mais ne vient pas d'une installation connue d'ici : la copier avant d'y toucher.
  $dejaLa = Volume-Existe "${projet}_postgres-data"
  $premiere = -not $source -or $source -eq 'ancien'
  # Un réglage seul, donné après un retour depuis le dossier de la version quittée : ce script ne sait poser que la sienne.
  $reglage = $demande -or $script:portDonne -or $script:inscriptionDonnee -or $IaAdresse -or $SansIa
  if ($reglage -and $etat.actuelle -and $etat.actuelle -ne 'ancien' -and "$($etat.avant)".StartsWith("$version-") -and -not $etat.actuelle.StartsWith("$version-")) {
    Dire "À LIRE : la version $($etat.actuelle -replace '-\d{8}-\d{6}-\d+$', '') est en service depuis un retour. Changer ce réglage d'ici remet aussi la version $version. Pour garder l'autre, lancer la même commande depuis son propre dossier."
    Demander-Accord "Taper OUI pour mettre la version $version avec ce réglage"
  }
  # L'installation est connue, sa base ne l'est plus : volumes effacés, ou autre Docker. Ne rien présenter comme « vos données ».
  if (-not $premiere -and -not $dejaLa) {
    throw "Canevif a déjà servi sur ce PC, mais le volume de ses données, « ${projet}_postgres-data », n'est pas dans ce Docker. Rien n'a été fait. Si Docker en montre un autre, y revenir : « docker context ls ». Si les données ont vraiment été effacées, renommer le dossier $racine, puis relancer : Canevif s'installera sur une base vide, et -Restaurer pourra y remettre une copie de son sous-dossier « copies »."
  }
  $origineAvant = if ($source) { Origine-De $source } else { '' }
  Poser-Ia $place
  foreach ($montage in $place.montages) {
    if (Test-Path -LiteralPath $montage.source) { continue }
    throw "Le fichier $($montage.source), dont Canevif se sert, est introuvable. Le remettre à sa place, puis recommencer$(if ($montage.target -eq '/run/secrets/canevif-ai-key') { ', ou retirer l''IA avec -SansIa' })."
  }
  if ($demande) { $place.hote = $demande }
  if ($script:portDonne) { $place.port = $Port }
  # Sans -Reseau, une mise à jour n'ouvre pas ce qui était fermé.
  $local = @('localhost', '127.0.0.1') -contains $place.hote
  if ($local) { $place.ecoute = '127.0.0.1' } elseif ($demande) { $place.ecoute = '0.0.0.0' }
  # Reprendre PostgreSQL après un retour ne rouvre pas ce que la version en place ferme.
  $fermer = $false
  if ($etat.actuelle -and $source -ne $etat.actuelle) {
    if (-not $demande -and -not (Ouvert-Au-Reseau $etat.actuelle)) { $place.ecoute = '127.0.0.1' }
    $fermer = Inscription-Fermee $etat.actuelle
  }
  if ($fermer) { $place.environnement.CANEVIF_PASSWORD_REGISTRATION = '0' }
  # Une base neuve s'ouvre à ce PC seulement : sur le réseau, quelqu'un pourrait y créer le compte de la personne qui administre avant elle.
  $promis = ''
  if ($premiere) {
    if (-not $local) { $promis = $place.hote; $place.hote = 'localhost'; $local = $true }
    $place.ecoute = '127.0.0.1'
  }
  if ($script:inscriptionDonnee) { $place.environnement.CANEVIF_PASSWORD_REGISTRATION = $(if ($Inscription -eq 'fermee') { '0' } else { '1' }) }
  Refuser-Port-Pris $place.port
  Preparer-Image

  if ($source -eq 'ancien') {
    Dire ''
    if ($dejaLa) { Dire 'À LIRE : cette version range ses données dans PostgreSQL. Une base existe déjà sur ce PC, sans doute d''un essai interrompu : elle reprend.' }
    else { Dire 'À LIRE : cette version range ses données dans PostgreSQL et part d''une base VIDE.' }
    Dire 'Vos comptes et vos tableaux d''aujourd''hui n''y seront pas : il faudra recréer un compte. Pour emporter un tableau, l''exporter d''abord.'
    Dire "Ils restent entiers sur ce PC, dans le volume « $ancienVolume », et « canevif.ps1 -Retour -AvantPostgreSQL » y ramène."
    Demander-Accord $(if ($dejaLa) { 'Taper OUI pour installer' } else { 'Taper OUI pour installer sur une base vide' })
  } elseif ($dejaLa -and -not $source) { Dire 'Une base PostgreSQL de Canevif existe déjà sur ce PC : elle reprend. Vos réglages (réseau, inscription, IA) sont à redonner.' }
  $neuf = Preparer-Dossier $place
  # Le téléchargement de PostgreSQL, la première fois, se fait pendant que la version en place sert encore.
  Dire 'Préparation de PostgreSQL. La première fois, son image se télécharge…'
  Compose $neuf @('pull', '--quiet', '--policy', 'missing', 'postgres') -Tolerer -Tout | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Ranger $etat
    throw 'L''image de PostgreSQL n''a pas pu être téléchargée. Rien n''a changé. Vérifier l''accès à Internet, puis recommencer.'
  }
  try { Verifier-Processeur $neuf } catch { Ranger $etat; throw }

  # Une première installation coupée pendant que PostgreSQL créait sa base peut la laisser inutilisable. Ce script n'efface jamais une base :
  # il dit quoi faire, et seulement si elle est sûrement celle-là.
  if ($etat.vierge -and $dejaLa -and -not $etat.actuelle -and (Base-Vierge $etat.vierge)) {
    Compose $neuf ($demarrer + @('postgres')) -Tolerer | Out-Null
    if ($LASTEXITCODE -ne 0) {
      $script:defaire = $null
      Compose $neuf @('stop') -Tolerer | Out-Null
      Ranger $etat
      throw "La première installation a été coupée pendant la création de sa base, qui ne démarre pas. Canevif ne s'en est jamais servi. Rien n'a été effacé. Pour la refaire, dans ce même Docker : « docker compose --project-name $projet down », « docker volume rm ${projet}_postgres-data », puis relancer."
    }
  }
  $etat.vierge = $(if ($dejaLa) { $etat.vierge } else { "$(Docker-Lancer @('info', '--format', '{{.ID}}') -Tolerer)|$([DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ'))" })
  $etat.encours = $neuf
  Commencer $etat
  if ($etat.actuelle) { Dire 'Arrêt de la version en place…'; Quitter $etat.actuelle } else { Arreter-Ancien }
  if ($dejaLa -or -not $premiere) {
    $deCote = if ($premiere) { $neuf } else { $source }
    Arreter-Canevif $deCote
    # Sans installation connue, seuls les volumes disent à quel nom elle s'arrêtait.
    $quitte = if (-not $premiere) { Service-De $source } elseif (Volume-Existe "${projet}_$nouveauNom-cles") { $nouveauNom } else { $ancienNom }
    Suivre-Donnees $quitte $neuf
    # L'image d'avant a pu être effacée de Docker : la nouvelle sait aussi faire cette copie.
    if (-not (Image-La (Lire-Reglages $deCote).'x-canevif'.image)) { $deCote = $neuf }
    Garder-Archive $etat (Copier-Donnees $deCote 'avant-mise-a-jour') (Compter-Ecritures $deCote)
    if ($quitte -ne $nouveauNom) { Fermer-Sessions $deCote }
    Compose $deCote @('stop') | Out-Null
  }
  Dire 'Démarrage de la nouvelle version…'
  # La base est entière : noté avant que quiconque puisse y écrire, plus rien ne l'effacera.
  if ($etat.vierge) { Preparer-Base $neuf; $etat.vierge = ''; Commencer $etat }
  Servir $neuf
  # Elle sert, et quelqu'un a pu y écrire : plus rien ne se défait. Si l'état ne s'écrit pas, la même commande termine.
  $script:defaire = $null

  $oubliee = if ($etat.avant -and $etat.avant -ne 'ancien') { (Lire-Reglages $etat.avant).'x-canevif'.image } else { '' }
  # Même version relancée : garder la vraie version d'avant pour le retour.
  if ($etat.actuelle -and ($etat.actuelle -eq 'ancien' -or -not $etat.actuelle.StartsWith("$version-"))) { $etat.avant = $etat.actuelle }
  $script:archives += $etat.archive
  $etat.actuelle = $neuf; $etat.encours = ''; $etat.archive = ''; $etat.vierge = ''; $etat.ecritures = ''
  Ecrire-Etat $etat
  Effacer-Archives $neuf $script:archives
  Ranger $etat
  Oublier-Image $etat $oubliee
  Ranger-Conteneur

  $origine = Origine-De $neuf
  Dire ''
  Dire "Canevif $version est prêt : $origine"
  Dire 'Le navigateur avertit que le certificat est inconnu : il a été fabriqué sur ce PC. Choisir « Avancé », puis continuer.'
  if ($source -and $origineAvant -ne $origine) { Dire 'L''adresse a changé : se reconnecter, et renvoyer les liens déjà donnés.' }
  if ($place.ecoute -ne '127.0.0.1') { Dire "Les PC de votre réseau peuvent ouvrir cette adresse, si le pare-feu de Windows laisse passer le port $($place.port)."; if (-not (Inscription-Fermee $neuf)) { Dire "Quiconque l'ouvre peut y créer un compte. Pour l'empêcher : $(Commande '-Inscription fermee')" } }
  elseif (-not $local) { Dire "Canevif n'écoute que sur ce PC. Si cette adresse ne s'ouvre pas : $(Commande "-Reseau $($place.hote)"), ou -Reseau localhost." }
  if ($premiere -and -not $dejaLa -and (Inscription-Fermee $neuf)) { Dire "ATTENTION : l'inscription est fermée et cette base n'a aucun compte : personne ne peut entrer. L'ouvrir le temps de créer le vôtre : $(Commande '-Inscription ouverte')" }
  Designer $neuf $Adresse
  if ($promis) { Dire ''; Dire "Canevif ne s'ouvre que sur ce PC pour l'instant. Une fois la personne qui administre désignée, l'ouvrir au réseau : $(Commande "-Reseau $promis")" }
}

# Échange l'installation en place et celle d'avant. Entre deux versions sur PostgreSQL, les données restent celles d'aujourd'hui.
function Revenir {
  $etat = Lire-Etat
  # Un retour coupé net se termine ; une mise à jour coupée se reprend par le script sans option.
  if ($etat.encours -and @($etat.avant, 'ancien') -notcontains $etat.encours) { throw 'Une mise à jour a été interrompue. Relancer d''abord canevif.ps1 sans option.' }
  Refuser-Ancien-Interrompu
  $cible = if ($AvantPostgreSQL -or $etat.encours -eq 'ancien') { 'ancien' } else { $etat.avant }
  if ($etat.actuelle -eq 'ancien' -and $cible -eq 'ancien') { throw 'La version d''avant PostgreSQL est déjà en service.' }
  if (-not $etat.actuelle -or -not $cible -or ($cible -eq 'ancien' -and -not (Conteneur-Existe $ancien))) { throw 'Aucune version d''avant n''est gardée sur ce PC.' }
  if (-not (Volume-Existe "${projet}_postgres-data")) { throw "Le volume des données, « ${projet}_postgres-data », n'est pas dans ce Docker : effacé, ou « docker context ls » en montre un autre. Un retour partirait d'une base vide : rien n'a été fait." }
  if ($cible -eq 'ancien') { Verifier-Ancien-Https }
  else {
    if (-not (Image-La (Lire-Reglages $cible).'x-canevif'.image)) { throw 'L''image de la version d''avant n''est plus dans Docker. La réinstaller depuis son propre ZIP.' }
  }
  if (-not $Rouvrir) {
    if ((Ouvert-Au-Reseau $cible) -and -not (Ouvert-Au-Reseau $etat.actuelle)) { throw 'La version d''avant s''ouvre à tout le réseau, pas celle-ci. Pour l''accepter, ajouter -Rouvrir à la même commande.' }
    if ((Inscription-Fermee $etat.actuelle) -and -not (Inscription-Fermee $cible)) { throw 'La version d''avant laisse chacun créer un compte, pas celle-ci. Pour l''accepter, ajouter -Rouvrir à la même commande.' }
    if ($etat.actuelle -ne 'ancien' -and $cible -ne 'ancien') {
      # L'IA retirée, les liens visiteurs fermés : rien ne reprend sa valeur d'avant sans être nommé. Une adresse changée n'ouvre rien.
      $ici = (Reglages-En-Place $etat.actuelle).environnement; $avant = (Reglages-En-Place $cible).environnement
      $changes = @(@($ici.Keys) + @($avant.Keys) | Sort-Object -Unique | Where-Object { $_ -and $_ -ne 'CANEVIF_PUBLIC_ORIGIN' -and "$($ici[$_])" -cne "$($avant[$_])" })
      if ($changes.Count) { throw "Ces réglages reprendraient leur valeur d'avant : $($changes -join ', '). Pour l'accepter, ajouter -Rouvrir à la même commande." }
    }
  }
  if ($cible -eq 'ancien') {
    Dire 'À LIRE : la version d''avant ne connaît pas PostgreSQL. Elle rouvre vos données telles que vous les aviez quittées.'
    Dire 'Ce qui a été fait depuis n''y sera pas : cela reste dans PostgreSQL, et canevif.ps1 -Retour y ramène.'
    Demander-Accord 'Taper OUI pour revenir à la version d''avant'
  } elseif ($etat.actuelle -eq 'ancien') { Dire 'Les données PostgreSQL reprennent là où vous les aviez quittées ; celles d''aujourd''hui restent dans l''ancienne version.' }
  $quittee = $etat.actuelle
  $etat.encours = $cible
  Commencer $etat
  Quitter $quittee
  if ($quittee -ne 'ancien' -and $cible -ne 'ancien') { 
    Garder-Archive $etat (Copier-Donnees $quittee 'avant-retour') (Compter-Ecritures $quittee)
    if ((Service-De $quittee) -ne (Service-De $cible)) { Suivre-Donnees (Service-De $quittee) $cible; Fermer-Sessions $quittee }
    Compose $quittee @('stop') | Out-Null
  }
  Servir $cible
  $script:defaire = $null
  $script:archives += $etat.archive
  $etat.actuelle = $cible; $etat.avant = $quittee; $etat.encours = ''; $etat.archive = ''
  Ecrire-Etat $etat
  if ($etat.actuelle -ne 'ancien') { Effacer-Archives $etat.actuelle $script:archives }
  Dire "Version d'avant relancée : $(Origine-De $etat.actuelle)"
  if ($etat.actuelle -eq 'ancien' -and (Conteneur-Existe $ancienHttps)) { Dire 'Elle se sert de l''ancien serveur HTTPS, Caddy, qui a une faille connue : un programme qui atteint ce port peut fortement ralentir ce PC. Ne pas y rester plus que nécessaire.' }
  if ($cible -ne 'ancien' -and (Service-De $cible) -eq $nouveauNom) { Ranger-Conteneur }
  Dire "Pour revenir à la version que vous venez de quitter : $(Commande '-Retour')"
}

# Laquelle est en place, quel que soit son nom d'hier : PostgreSQL garde ce numéro quand une base change de nom. Vide : il ne le dit pas.
# Un disque plein peut le faire repartir : lui laisser une minute.
function Base-En-Place([string]$cote) {
  $fin = (Get-Date).AddSeconds(60)
  while ($true) {
    $lu = Lire-Numero $cote
    if ($lu -or (Get-Date) -gt $fin) { return $lu }
    Start-Sleep -Seconds 2
  }
}
function Lire-Numero([string]$cote) {
  $lu = Compose $cote @('exec', '-T', 'postgres', 'psql', '--no-psqlrc', '-q', '-At', '-v', 'ON_ERROR_STOP=1', 'postgres', '-c', "SELECT oid FROM pg_database WHERE datname = 'canevif'") -Tolerer
  if ($LASTEXITCODE -eq 0 -and $lu -match '^\d+$') { return $lu } else { return '' }
}
# Remet une copie faite par ce script. La base d'aujourd'hui est copiée d'abord, et reste aussi dans PostgreSQL sous un autre nom.
function Restaurer-Copie($etat) {
  $lieu = "$(Resolve-Path -LiteralPath $Restaurer -ErrorAction SilentlyContinue | ForEach-Object { $_.ProviderPath })"
  $trouvees = @(if ($lieu -and (Test-Path -LiteralPath $lieu -PathType Container)) { Get-ChildItem -LiteralPath $lieu -File | Where-Object { $_.Name -match '^canevif-\d{8}-\d{6}\.dump$' } })
  if ($trouvees.Count -ne 1 -or $lieu -like '*.incomplete') { throw "Donner le dossier d'une copie, avec son fichier canevif-….dump. Vos copies sont dans $copies. Rien n'a changé." }
  $cote = $etat.actuelle
  $ouverte = -not $etat.restauration
  $suite = "S'il manque de la place, en libérer d'abord. Relancer la même commande, ou, pour garder les données d'avant, donner à -Restaurer le dossier « canevif-avant-restauration-… » le plus récent de $copies."
  # Un nom à elle : une archive du même nom, déjà dans le volume, n'est ni remplacée ni effacée.
  $archive = "restauration-$([Guid]::NewGuid().ToString('N')).dump"
  Dire "À LIRE : vos comptes et vos tableaux reviennent à la date de cette copie, $($trouvees[0].Name) (heure UTC). Ce qui a été fait depuis n'y sera pas."
  Dire 'Un droit retiré depuis cette copie revient, et un mot de passe changé depuis reprend sa valeur d''avant : les relire ensuite. Chacun se reconnectera, et les liens visiteurs, invitations et jetons seront à recréer.'
  Demander-Accord 'Taper OUI pour remettre cette copie'
  # D'ici à la fin, rien ne se remet tout seul : une coupure se finit par la même commande, que l'état nomme.
  $script:defaire = $null
  # Relue en entier pendant que Canevif sert encore : une copie tronquée, ou d'une autre application, ne l'arrête pas.
  Dire 'Vérification de la copie…'
  try {
    Compose $cote ($demarrer + @('postgres')) | Out-Null
    Compose $cote @('cp', $trouvees[0].FullName, "postgres:/sauvegardes/$archive") | Out-Null
    # Recopiée, elle appartient au compte de ce PC ou à root ; elle passe à celui de PostgreSQL.
    Compose $cote @('exec', '-T', '--privileged', '--user', '0', 'postgres', 'chown', '26:0', "/sauvegardes/$archive") | Out-Null
    Compose $cote @('exec', '-T', 'postgres', 'pg_restore', '--file=/dev/null', "/sauvegardes/$archive") | Out-Null
    if ((Compose $cote @('exec', '-T', 'postgres', 'pg_restore', '--list', "/sauvegardes/$archive")) -notmatch '(?m) TABLE public cv_schema ') { throw 'Elle ne vient pas de Canevif.' }
  } catch {
    $raison = $_.Exception.Message
    Effacer-Archives $cote @($archive)
    throw "Cette copie ne peut pas être remise : elle est abîmée, ou la place manque. La base n'a pas changé. $(if (-not $ouverte) { "Canevif reste arrêté, comme la fois d'avant. $suite " } elseif (-not (En-Service)) { "Canevif est arrêté ; pour le relancer : $(Commande '') " })$raison"
  }
  # Jusqu'à ce que l'état la nomme, la base d'aujourd'hui est en place : Ctrl+C pendant la copie la remet en service.
  if ($ouverte) { $script:defaire = $etat.Clone() }
  $deLaVeille = ''
  $avant = ''
  $change = $false
  try {
    Arreter-Canevif $cote
    # Reprise après une coupure, la base peut déjà être celle de la copie : elle se copie quand même, sous son propre nom.
    $deLaVeille = Copier-Donnees $cote $(if ($ouverte) { 'avant-restauration' } else { 'reprise-restauration' })
    $avant = Base-En-Place $cote
    $script:defaire = $null
    $etat.restauration = $lieu
    Ecrire-Etat $etat
    $reponse = Compose $cote @('exec', '-T', 'postgres', 'bash', '/outils/restaurer.sh', $archive)
    $change = $true
    Servir $cote
  } catch {
    $raison = $_.Exception.Message
    $script:defaire = $null
    # Échec avant l'échange, disque plein par exemple : la même base est toujours en place, elle sert de nouveau.
    $intacte = -not $change -and $ouverte -and $avant -and (Base-En-Place $cote) -ceq $avant
    # Sinon, rien ne dit laquelle est en place : ne rien annoncer ni servir.
    if ($etat.restauration -and -not $intacte -and (-not $change -or -not $ouverte)) { throw "La copie n'a pas été remise, ou pas entièrement. Canevif est arrêté, et rien n'est effacé. $suite $raison" }
    # Ce que la restauration ratée a commencé garderait la place ; aucune donnée n'est que là.
    if ($intacte) { Compose $cote @('exec', '-T', 'postgres', 'psql', '--no-psqlrc', '-q', 'postgres', '-c', 'DROP DATABASE IF EXISTS canevif_neuve') -Tolerer | Out-Null }
    if ($change) {
      # Une copie faite par une version plus récente, par exemple : la base d'avant revient.
      Dire 'Canevif ne démarre pas sur cette copie : la base d''avant revient…'
      try {
        Arreter-Canevif $cote
        # Par un échange de noms : rendue par restaurer.sh, elle perdrait ses liens et ses jetons d'aujourd'hui.
        if ($reponse -notmatch '(canevif_avant_\d+_\d+)') { throw 'Le nom de la base d''avant est inconnu.' }
        Compose $cote @('exec', '-T', 'postgres', 'psql', '--no-psqlrc', '-q', '-v', 'ON_ERROR_STOP=1', '--single-transaction', 'postgres',
          '-c', "ALTER DATABASE canevif RENAME TO canevif_refusee_$((Get-Date).ToUniversalTime().ToString('yyyyMMdd_HHmmss'))", '-c', "ALTER DATABASE $($Matches[1]) RENAME TO canevif") | Out-Null
      } catch { throw "Ni la copie ni la base d'avant ne servent : Canevif est arrêté, et rien n'est effacé. $reponse Relancer -Restaurer avec le dossier « canevif-avant-restauration-… » le plus récent de $copies. $($_.Exception.Message) Au départ : $raison" }
    }
    Servir $cote
    if ($etat.restauration) { $etat.restauration = ''; Ecrire-Etat $etat }
    Effacer-Archives $cote @($archive, $deLaVeille)
    throw "La copie n'a pas été remise ; Canevif sert de nouveau vos données d'avant. $raison"
  }
  $etat.restauration = ''
  Ecrire-Etat $etat
  Effacer-Archives $cote @($archive, $deLaVeille)
  $cle = Join-Path $lieu 'visitor-link-key'
  if (Test-Path -LiteralPath $cle -PathType Leaf) { Remettre-Cle $cote $cle }
  if ($reponse -match '(?m)^(Fermés : .+)$') { Dire $Matches[1].Trim() }
  Dire "Copie remise. Canevif sert : $(Origine-De $cote)"
  if ($reponse -match '(canevif_avant_\d+_\d+)') { Dire "La base d'avant reste aussi dans PostgreSQL, sous le nom $($Matches[1])." }
}
# Au compte de Canevif et lisible de lui seul ; sinon il l'ignorerait. Relue à son démarrage.
function Remettre-Cle([string]$cote, [string]$cle) {
  $volume = "${projet}_$(Service-De $cote)-data"
  Avec-Volume $cote { param($nom) Docker-Lancer @('cp', $cle, "${nom}:/cle/visitor-link-key") | Out-Null }
  Docker-Lancer @('run', '--rm', '--network', 'none', '--user', '0:0', '--cap-drop', 'ALL', '--cap-add', 'CHOWN', '--cap-add', 'FOWNER', '--cap-add', 'DAC_OVERRIDE', '--security-opt', 'no-new-privileges',
    '--volume', "${volume}:/cle", '--entrypoint', 'bash', (Outil-De $cote), '-c', 'chown 1000:0 /cle/visitor-link-key && chmod 600 /cle/visitor-link-key') | Out-Null
  Compose $cote @('restart', (Service-De $cote)) | Out-Null
  Compose $cote $demarrer | Out-Null # Attend qu'il réponde.
}

# Remplace la base par la copie notée dans l'état ; l'autre reste dans PostgreSQL, sous un nom affiché.
function Remettre-Copie([string]$cote, $etat) {
  Arreter-Canevif $cote
  Compose $cote ($demarrer + @('postgres')) | Out-Null
  # Un essai a pu servir un instant : sans preuve que personne n'a écrit, la personne choisit.
  if ($script:repris -or -not $etat.ecritures -or (Compter-Ecritures $cote) -ne $etat.ecritures) {
    Dire "La version d'avant ne lit plus la base. La copie $($etat.archive), prise avant l'essai, peut la remplacer ; ce qui a été écrit depuis n'y sera pas. Chacun se reconnectera, et les liens visiteurs, invitations et jetons seront à recréer."
    if ("$(Read-Host 'Taper OUI pour remettre cette copie')".Trim() -ne 'OUI') { throw 'La copie n''a pas été remise : Canevif reste arrêté.' }
  }
  Dire 'La base a changé pendant l''essai : la copie d''avant la remplace. Ses sessions, liens visiteurs, invitations et jetons se ferment…'
  $reponse = Compose $cote @('exec', '-T', 'postgres', 'bash', '/outils/restaurer.sh', $etat.archive)
  if ($reponse -match '(?m)^(Fermés : .+)$') { Dire $Matches[1].Trim() }
  if ($reponse -match '(canevif_avant_\d+_\d+)') { Dire "L'autre base reste dans PostgreSQL, sous le nom $($Matches[1])." }
}

# Rend le service à l'installation en place, et à la base la forme que sa version sait lire.
function Remettre($etat) {
  $neuf = $etat.encours
  if ($neuf -and $neuf -ne $etat.actuelle) { try { Quitter $neuf } catch { Dire $_.Exception.Message } }
  # Celle dont la version doit pouvoir relire la base : en service, ou en réserve derrière l'ancienne version.
  $base = "$(@($etat.actuelle, $etat.avant | Where-Object { $_ -and $_ -ne 'ancien' })[0])"
  if ($etat.actuelle -eq 'ancien') { Servir 'ancien' }
  if ($base -and -not (Volume-Existe "${projet}_postgres-data")) {
    Dire "Le volume des données, « ${projet}_postgres-data », n'est pas dans ce Docker : aucune version n'est ouverte sur une base vide à sa place."
    if ($etat.actuelle -ne 'ancien') { Dire 'Canevif reste arrêté.'; return }
    $base = ''
  }
  if ($base -and ($base -eq $etat.actuelle -or $etat.archive)) {
    $agir = { if ($base -eq $etat.actuelle) { Servir $base } else { Preparer-Base $base } }
    try { & $agir }
    catch {
      # Une copie ne remplace la base que si la nouvelle version en a changé la forme : toute autre panne laisse les données où elles sont.
      if (-not $etat.archive -or $_.Exception.Message -notmatch 'de cette version de Canevif') { throw }
      Remettre-Copie $base $etat
      & $agir
    }
  }
  $finies = $script:archives + $etat.archive
  $etat.encours = ''; $etat.archive = ''
  # L'état d'abord : il ne doit jamais nommer une copie effacée.
  Ecrire-Etat $etat
  if ($base) {
    Effacer-Archives $base $finies
    if ($base -ne $etat.actuelle) { Compose $base @('stop') -Tolerer | Out-Null }
  }
  Ranger $etat
  if ($etat.actuelle) { Dire 'C''est fait : la version d''avant sert de nouveau, avec ses données.' }
  else { Dire 'Rien n''est en service. Corriger ce que dit la ligne ARRÊT, puis relancer la même commande.' }
}

$script:codeDeSortie = 0
# Le dossier de la version à installer, une fois téléchargée et vérifiée.
$suivante = ''
$absent = $false
$script:portDonne = $PSBoundParameters.ContainsKey('Port')
$script:inscriptionDonnee = $PSBoundParameters.ContainsKey('Inscription')
# L'état à remettre tant que l'opération n'a pas abouti.
$script:defaire = $null
$script:archives = @()
# Vrai si la copie notée dans l'état vient d'une opération interrompue.
$script:repris = $false
$verrou = New-Object System.Threading.Mutex $false, 'Local\Canevif'
$tenu = $false
try {
  try { $tenu = $verrou.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $tenu = $true }
  if (-not $tenu) { throw 'Une autre commande canevif.ps1 est en cours sur ce PC. La terminer d''abord.' }
  Fixer-Docker
  Verifier-Docker
  Ranger-Restes
  if ($Administrer -or $Sauvegarder -or $Restaurer) {
    $etat = Lire-Etat
    if (-not $etat.actuelle) { throw 'Canevif n''est pas installé sur ce PC. L''installer d''abord.' }
    if ($etat.encours) { throw 'Une mise à jour ou un retour a été interrompu. Relancer d''abord la même commande.' }
    if ($etat.actuelle -eq 'ancien') { throw 'L''ancienne version est en service : employer son propre canevif.ps1.' }
    if (-not (Volume-Existe "${projet}_postgres-data")) { throw "Le volume des données, « ${projet}_postgres-data », n'est pas dans ce Docker : effacé, ou « docker context ls » en montre un autre. Rien n'a été fait. Relancer sans option pour repartir d'une base vide." }
    if ($Administrer) { Designer $etat.actuelle $Adresse } elseif ($Restaurer) { Restaurer-Copie $etat } else { Effacer-Archives $etat.actuelle @(Copier-Donnees $etat.actuelle 'sauvegarde') }
  } elseif ($MettreAJour) {
    $etat = Lire-Etat
    if (-not $etat.actuelle -and -not $etat.encours) { $absent = $true; throw 'Canevif n''est pas installé sur ce PC. L''installer d''abord, sans option.' }
    if ($etat.actuelle -eq 'ancien') { throw 'L''ancienne version est en service. Relancer canevif.ps1 sans option : il explique ce que deviennent vos données.' }
    $installee = "$(@($etat.actuelle, $etat.encours | Where-Object { $_ })[0])" -replace '-.*$', ''
    $suivante = Preparer-MiseAJour $installee (-not $etat.encours -and (En-Service))
    # Une opération coupée se termine par l'installation qui suit, au lieu d'être défaite ici.
    if ($suivante) { $script:defaire = $null }
    elseif ($etat.encours) { throw 'Une mise à jour ou un retour a été interrompu. Relancer canevif.ps1 sans option, depuis le dossier de la version voulue.' }
  } elseif ($Retour) { Revenir } elseif ($EffacerAncienNom) { Effacer-Docker } else { Installer }
} catch {
  # 3 : rien à mettre à jour. mise-a-jour.ps1, lancé seul, propose alors d'installer.
  $script:codeDeSortie = $(if ($absent) { 3 } else { 1 })
  Dire ''
  Dire "ARRÊT : $($_.Exception.Message)"
} finally {
  # Passe aussi ici après Ctrl+C.
  if ($script:defaire) {
    $script:codeDeSortie = 1
    Dire 'Remise en place de l''installation d''avant…'
    try { Remettre $script:defaire }
    catch { Dire "La remise en place a échoué : $($_.Exception.Message)"; Dire ('Vos données restent dans les volumes Docker, et leurs copies dans ' + $copies + '. Relancer la même commande.') }
  }
  $env:DOCKER_CONTEXT = $contexteAvant
  if ($tenu) { $verrou.ReleaseMutex() }
}
if ($suivante -and -not $script:codeDeSortie) {
  try { Installer-MiseAJour $suivante 'canevif.ps1' @(); $script:codeDeSortie = $LASTEXITCODE }
  catch { Dire "ARRÊT : $($_.Exception.Message)"; $script:codeDeSortie = 1 }
}
exit $script:codeDeSortie
