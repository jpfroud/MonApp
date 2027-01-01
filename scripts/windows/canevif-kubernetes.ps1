<#
Canevif @NUMERO@ on the Kubernetes of Docker Desktop. A second way to try it, next to canevif.ps1: its data is separate,
and nothing of the installation made by canevif.ps1 is read or touched. From the ZIP folder:

  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1                install, or update from this folder
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Update        download the latest published version, and install it
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Port 8444     on another port, if 8443 is in use
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Admin me@example.com   give the general administration to this account
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Rollback      go back to the previous version, and the other way round
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Backup        copy the database to the backup volume of the cluster
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Uninstall     remove Canevif from the cluster, keeping its data
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -EraseOldName  erase the volumes left by the former name of the application, after asking:
                                                                                     no more rollback to the versions that had it

Several pods, to see Canevif go on when one of them fails. Yet another separate installation, with its own data. Each command
above applies to it when -MultiplePods is added:

  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -MultiplePods         install, or update without interruption
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -MultiplePods -Demo   stop a pod, then replace them all, step by step

The former French option names (-MettreAJour, -Retour, -PlusieursPods...) still work.
First: Docker Desktop, Settings, Kubernetes, "Enable Kubernetes". The data is in the volumes of the Kubernetes namespace "canevif",
or "canevif-pods" with -MultiplePods.
No command here erases those Canevif uses; "Reset Kubernetes Cluster", in Docker Desktop, can erase them.
#>
# Les noms français des options restent : des commandes déjà copiées s'en servent. Les messages citent leur nom anglais.
[CmdletBinding(DefaultParameterSetName = 'Installer')]
param(
  [Parameter(ParameterSetName = 'Retour', Mandatory = $true)][Alias('Rollback')][switch]$Retour,
  # Recognizes an installation with several pods by itself.
  [Parameter(ParameterSetName = 'MettreAJour', Mandatory = $true)][Alias('Update')][switch]$MettreAJour,
  [Parameter(ParameterSetName = 'Desinstaller', Mandatory = $true)][Alias('Uninstall')][switch]$Desinstaller,
  [Parameter(ParameterSetName = 'Sauvegarder', Mandatory = $true)][Alias('Backup')][switch]$Sauvegarder,
  [Parameter(ParameterSetName = 'EffacerAncienNom', Mandatory = $true)][Alias('EraseOldName')][switch]$EffacerAncienNom,
  [Parameter(ParameterSetName = 'Administrateur', Mandatory = $true)][Alias('Admin')][string]$Administrateur,
  [Parameter(ParameterSetName = 'Demonstration', Mandatory = $true)][Alias('Demo')][switch]$Demonstration,
  [Parameter(ParameterSetName = 'Installer')][int]$Port = 8443,
  # Two or three pods on the same database, in their own namespace. Needs about 3 GB of free memory for Kubernetes.
  [Alias('MultiplePods')][switch]$PlusieursPods,
  # A cluster other than Docker Desktop: name it, and confirm it. Its current context is never used as is.
  [Alias('Context')][string]$Contexte = 'docker-desktop',
  [Alias('OtherCluster')][switch]$AutreCluster
)

Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'ancien-nom.ps1'))) { Write-Host 'STOPPED: ancien-nom.ps1 is missing. Unpack the whole ZIP again.'; exit 1 }
. (Join-Path $PSScriptRoot 'ancien-nom.ps1')
if ($MettreAJour) {
  if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'mise-a-jour.ps1'))) { Write-Host 'STOPPED: mise-a-jour.ps1 is missing. Unpack the whole ZIP again.'; exit 1 }
  . (Join-Path $PSScriptRoot 'mise-a-jour.ps1')
}
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }

$version = '@NUMERO@'
$commit = '@COMMIT@'
# Le nom de l'image d'une version. Avant la 1.0.0 : « recette- » et les sept premiers caractères du commit. Un retour en a encore besoin.
function Etiquette-De([string]$une) { if ($une -cmatch '^[0-9a-f]{7}$') { return "recette-$une" } else { return $une } }
$image = "canevif:$(Etiquette-De $version)"
$archive = 'canevif-linux-amd64.tar'
$espace = if ($PlusieursPods) { 'canevif-pods' } else { 'canevif' }
# Le début du nom des objets d'une installation. Avant le changement de nom : $ancienNom.
$nouveauNom = 'canevif'
$option = if ($PlusieursPods) { ' -MultiplePods' } else { '' }
# Le dossier du ZIP peut partir : ce qui sert au retour est gardé ici.
# Un dossier par cluster : celui d'un autre, ou d'avant « Reset Kubernetes Cluster », ne dit rien de celui-ci. Verifier-Cluster le choisit.
$racine = Join-Path ([Environment]::GetFolderPath('LocalApplicationData', 'Create')) 'Canevif-Kubernetes'
$tousLesClusters = $racine
$fichierEtat = ''
$portDonne = $PSBoundParameters.ContainsKey('Port')
if ($PlusieursPods -and -not $portDonne) { $Port = 8445 }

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
    if ($essais -eq 1) { Dire "Windows still refuses access to a file that was just written, most often because the antivirus holds it. Trying again, for $secondes seconds at most..." }
    Start-Sleep -Milliseconds 500
  }
}

# Lance un programme et rend sa réponse. Un échec arrête le script, sauf avec -Tolerer. Aucun guillemet double dans un argument :
# Windows PowerShell 5.1 et PowerShell 7 ne les transmettent pas de la même façon.
function Lancer([string]$programme, [string[]]$arguments, [switch]$Tolerer) {
  $avant = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $lignes = @(& $programme @arguments 2>&1) } finally { $ErrorActionPreference = $avant }
  if ($LASTEXITCODE -eq 0) { $lignes = @($lignes | Where-Object { $_ -isnot [System.Management.Automation.ErrorRecord] }) }
  $texte = (@($lignes | ForEach-Object { "$_" }) -join "`n").Trim()
  if ($LASTEXITCODE -ne 0 -and -not $Tolerer) { throw "$programme failed: $texte" }
  return $texte
}
# Toujours le contexte vérifié, jamais celui du moment : un autre terminal peut en changer pendant l'installation.
function Kube([string[]]$arguments, [switch]$Tolerer) { return Lancer 'kubectl' (@('--context', $Contexte) + $arguments) -Tolerer:$Tolerer }
# Par un fichier : sur l'entrée d'un programme, Windows PowerShell 5.1 ajoute une marque d'ordre des octets et perd les accents.
function Kube-Poser($objet) {
  $fichier = [IO.Path]::GetTempFileName()
  try {
    Ecrire-Fichier $fichier ($objet | ConvertTo-Json -Depth 40 -Compress)
    Kube @('-n', $espace, 'apply', '-f', $fichier) | Out-Null
  } finally { Remove-Item -LiteralPath $fichier -Force -ErrorAction SilentlyContinue }
}
function Kube-Objet([string[]]$arguments) {
  $texte = Kube ($arguments + @('--ignore-not-found', '-o', 'json'))
  if (-not $texte) { return $null }
  return ($texte | ConvertFrom-Json)
}

function Verifier-Cluster {
  foreach ($programme in @('docker', 'kubectl')) {
    if (-not (Get-Command $programme -ErrorAction SilentlyContinue)) { throw "$programme was not found. Install or start Docker Desktop, open PowerShell again, then try again." }
  }
  $config = (Lancer 'kubectl' @('config', 'view', '-o', 'json')) | ConvertFrom-Json
  $contextes = @($config.contexts | Where-Object { $_ -and $_.name -eq $Contexte })
  if ($contextes.Count -ne 1) { throw "kubectl does not know the cluster '$Contexte'. In Docker Desktop: Settings, Kubernetes, 'Enable Kubernetes', then try again." }
  $serveur = "$(@($config.clusters | Where-Object { $_ -and $_.name -eq $contextes[0].context.cluster }) | ForEach-Object { $_.cluster.server })"
  # Le nom d'un contexte se choisit librement : l'adresse doit aussi être celle de ce PC.
  $local = $serveur -match '^https://(127\.0\.0\.1|localhost|\[::1\]|kubernetes\.docker\.internal)(:\d+)?/?$'
  if (($Contexte -ne 'docker-desktop' -or -not $local) -and -not $AutreCluster) {
    throw "This cluster is not the one of Docker Desktop on this PC: '$Contexte', $serveur. Nothing was done. To install Canevif there on purpose, add -Context $Contexte -OtherCluster."
  }
  Kube @('get', 'nodes', '-o', 'name') -Tolerer | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Kubernetes does not answer. Wait until Docker Desktop says it is ready, then try again.' }
  # Le même Docker jusqu'au bout, même si une autre fenêtre en change.
  if (-not $env:DOCKER_HOST) { $env:DOCKER_CONTEXT = Lancer 'docker' @('context', 'show') }
  # L'image se charge par docker : lui aussi doit être celui de ce PC.
  $moteur = Lancer 'docker' @('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}')
  if ($moteur -notmatch '^(npipe|unix)://') { throw "Docker leads to another computer: $moteur. Nothing was done. Go back to the one of this PC, for example 'docker context use desktop-linux', then try again." }
  $systeme = Kube-Objet @('get', 'namespace', 'kube-system')
  if (-not $systeme -or "$($systeme.metadata.uid)" -notmatch '^[0-9a-f-]{36}$') { throw 'This cluster does not say which one it is. Nothing was done.' }
  $script:racine = Join-Path $racine $systeme.metadata.uid
  if ($PlusieursPods) { $script:racine = Join-Path $script:racine 'plusieurs-pods' }
  $script:fichierEtat = Join-Path $script:racine 'etat.json'
}

function Ecrire-Fichier([string]$chemin, [string]$texte) { [IO.File]::WriteAllText($chemin, $texte, (New-Object System.Text.UTF8Encoding $false)) }
function Lire-Etat {
  # servi : une version a déjà servi, il y a donc des données à sauvegarder.
  $etat = @{ actuelle = ''; avant = ''; servi = '' }
  if (Test-Path -LiteralPath $fichierEtat) {
    try { $lu = Get-Content -LiteralPath $fichierEtat -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $lu = $null }
    if (-not $lu) { throw "The file $fichierEtat cannot be read. Rename it, then run the same command again: your data is elsewhere, in the cluster." }
    foreach ($nom in @('actuelle', 'avant', 'servi')) {
      $valeur = if ($lu.PSObject.Properties[$nom]) { "$($lu.$nom)" } else { '' }
      if ($valeur -and $valeur -notmatch '^[0-9A-Za-z._-]+$') { throw "The file $fichierEtat is damaged." }
      $etat[$nom] = $valeur
    }
  }
  return $etat
}
# D'un seul geste : une coupure laisse l'ancien état ou le nouveau, jamais un fichier à moitié écrit.
function Ecrire-Etat($etat) {
  $neuf = "$fichierEtat.neuf"
  try {
    Insister { Ecrire-Fichier $neuf ($etat | ConvertTo-Json) }
    # À part : après un remplacement raté, ce fichier peut être le seul exemplaire.
    Insister { if (Test-Path -LiteralPath $fichierEtat) { [IO.File]::Replace($neuf, $fichierEtat, [NullString]::Value) } else { [IO.File]::Move($neuf, $fichierEtat) } }
  } catch {
    if (-not (Acces-Refuse $_)) { throw }
    throw "Windows refuses access to $fichierEtat, most often because the antivirus or a synchronization holds it. Your data is elsewhere. Wait a few minutes, then run the same command again. $($_.Exception.Message)"
  }
}
function Dossier-De([string]$nom) { return Join-Path (Join-Path $racine $nom) 'installation' }

# Sans Get-FileHash : Windows PowerShell 5.1 ne le trouve pas toujours quand il est lancé depuis PowerShell 7.
function Empreinte([string]$chemin) {
  $calcul = [System.Security.Cryptography.SHA256]::Create()
  $flux = [IO.File]::OpenRead($chemin)
  try { return [BitConverter]::ToString($calcul.ComputeHash($flux)).Replace('-', '').ToLowerInvariant() } finally { $flux.Dispose(); $calcul.Dispose() }
}
function Verifier-Fichiers {
  $liste = @(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'SHA256SUMS') | Where-Object { $_ -match "^[0-9a-f]{64}  ($([regex]::Escape($archive))|kubernetes/.+)`$" })
  if ($liste.Count -lt 2) { throw 'The ZIP folder is incomplete. Unpack it again.' }
  foreach ($ligne in $liste) {
    $nom = $ligne.Substring(66)
    if ((Empreinte (Join-Path $PSScriptRoot $nom)) -ne $ligne.Substring(0, 64)) { throw "The file $nom has changed. Download the ZIP again." }
  }
  return @($liste | ForEach-Object { $_.Substring(66) } | Where-Object { $_ -like 'kubernetes/*' })
}
function Preparer-Dossier([string]$nom, [string[]]$fichiers, [int]$port) {
  $lieu = Join-Path $racine $nom
  foreach ($fichier in $fichiers) {
    $cible = Join-Path $lieu $fichier
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $cible) | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $fichier) -Destination $cible -Force
  }
  New-Item -ItemType Directory -Force -Path (Dossier-De $nom) | Out-Null
  Ecrire-Installation $nom $port ''
}
# Le nom des objets de cette version. Celle qu'on quitte garde ses fichiers, donc le sien.
function Famille-De([string]$nom) {
  if ([IO.File]::ReadAllText((Join-Path (Dossier-De $nom) 'kustomization.yaml')) -match "kind: Service, name: $ancienNom ") { return $ancienNom } else { return $nouveauNom }
}
function Version-De([string]$nom) { return $nom -replace '-\d+$', '' }
# À plusieurs pods, l'image de $quittee donne encore ses fichiers aux pages ouvertes pendant le remplacement.
function Ecrire-Installation([string]$nom, [int]$port, [string]$quittee) {
  $surcouche = 'docker-desktop'
  $pieces = '../kubernetes/components/adresse'
  $images = "{ name: canevif, newName: canevif, newTag: $(Etiquette-De (Version-De $nom)) }"
  if ($PlusieursPods) {
    $surcouche = 'docker-desktop-plusieurs-pods'
    if ($quittee -and (Version-De $quittee) -ne (Version-De $nom) -and (Famille-De $quittee) -eq $nouveauNom) {
      $pieces = "../kubernetes/components/version-precedente, $pieces"
      $images += ", { name: canevif-precedent, newName: canevif, newTag: $(Etiquette-De (Version-De $quittee)) }"
    }
  }
  Ecrire-Fichier (Join-Path (Dossier-De $nom) 'kustomization.yaml') @"
# Written by canevif-kubernetes.ps1.
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: $espace
resources: [../kubernetes/overlays/$surcouche]
components: [$pieces]
images: [$images]
configMapGenerator:
  - { name: canevif, behavior: merge, literals: ['CANEVIF_PUBLIC_ORIGIN=https://localhost:$port'] }
patches:
  - { target: { kind: Service, name: $nouveauNom }, patch: '- { op: replace, path: /spec/ports/0/port, value: $port }' }
"@
}

# Les adresses de ce PC sur le réseau.
function Adresses-Reseau { try { return @([System.Net.Dns]::GetHostAddresses([System.Net.Dns]::GetHostName()) | Where-Object { $_.AddressFamily -eq 'InterNetwork' -and -not [System.Net.IPAddress]::IsLoopback($_) } | ForEach-Object { "$_" }) } catch { return @() } }
# Un quota de l'espace peut exiger ces limites de chaque pod.
$mesure = @{ requests = @{ cpu = '100m'; memory = '128Mi' }; limits = @{ cpu = '1'; memory = '512Mi' } }
function Port-Pris([int]$port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try { return $client.ConnectAsync('127.0.0.1', $port).Wait(2000) -and $client.Connected } catch { return $false } finally { $client.Dispose() }
}
# Canevif, et pas un autre programme, répond-il sur ce port ? Son certificat vient du cluster : le PC ne le connaît pas, et rien de secret n'est envoyé.
function Canevif-Repond([int]$port, [string]$adresse = '127.0.0.1') {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    if (-not $client.ConnectAsync($adresse, $port).Wait(3000)) { return $false }
    $client.ReceiveTimeout = 5000
    $flux = New-Object System.Net.Security.SslStream $client.GetStream(), $false, ([System.Net.Security.RemoteCertificateValidationCallback] { $true })
    $flux.AuthenticateAsClient('localhost', $null, [System.Security.Authentication.SslProtocols]::Tls12, $false)
    $demande = [Text.Encoding]::ASCII.GetBytes("GET /api/ready HTTP/1.1`r`nHost: localhost:$port`r`nConnection: close`r`n`r`n")
    $flux.Write($demande, 0, $demande.Length)
    $lecteur = New-Object System.IO.StreamReader $flux
    return $lecteur.ReadToEnd().Contains('{"ok":true}')
  } catch { return $false } finally { $client.Dispose() }
}

function Charger-Image {
  Lancer 'docker' @('load', '-i', (Join-Path $PSScriptRoot $archive)) | Out-Null
  $etiquettes = Lancer 'docker' @('image', 'inspect', '--format', '{{json .Config.Labels}}', $image)
  if (-not $etiquettes.Contains("`"org.opencontainers.image.revision`":`"$commit`"")) { throw "The loaded image is not the one of $commit." }
}
# Kubernetes de Docker Desktop en mode kind : chaque nœud est un conteneur qui a ses propres images.
function Charger-Dans-Noeuds([string]$nomImage) {
  Dire 'The cluster does not see the image of this PC: copying it to its nodes...'
  $sortie = Join-Path $racine 'image.tar'
  Lancer 'docker' @('save', '-o', $sortie, $nomImage) | Out-Null
  try {
    foreach ($noeud in (Kube @('get', 'nodes', '-o', 'name')) -split "`n") {
      $noeud = $noeud.Trim() -replace '^node/', ''
      Lancer 'docker' @('cp', $sortie, "${noeud}:/canevif-image.tar") -Tolerer | Out-Null
      $copie = $LASTEXITCODE -eq 0
      if ($copie) { Lancer 'docker' @('exec', $noeud, 'ctr', '-n', 'k8s.io', 'images', 'import', '/canevif-image.tar') -Tolerer | Out-Null; $copie = $LASTEXITCODE -eq 0 }
      Lancer 'docker' @('exec', $noeud, 'rm', '-f', '/canevif-image.tar') -Tolerer | Out-Null
      if (-not $copie) { throw "The node $noeud does not accept the image. In Docker Desktop, Settings, Kubernetes, choose 'kubeadm', then try again. This change recreates the cluster and erases what it contains." }
    }
  } finally { Remove-Item -LiteralPath $sortie -ErrorAction SilentlyContinue }
}

# L'image de la version qui sort du retour, et elle seule. Pas si une autre installation de ce PC la nomme, sur un autre cluster ou avec canevif.ps1.
function Oublier-Image($etat, [string]$sortie) {
  if (-not $sortie) { return }
  $oubliee = "canevif:$(Etiquette-De (Version-De $sortie))"
  if ($oubliee -cnotmatch '^canevif:((recette-)?[0-9a-f]{7}|\d+\.\d+\.\d+)$') { return }
  try {
    # Au moindre nom retrouvé, elle reste : un dossier de trop en garde une de trop, jamais l'inverse.
    $numero = $oubliee -creplace '^canevif:(recette-)?', ''
    foreach ($nom in @($etat.actuelle, $etat.avant | Where-Object { $_ })) { if ((Version-De $nom) -ceq $numero) { return } }
    foreach ($fichier in @(Get-ChildItem -LiteralPath $tousLesClusters -Recurse -Filter 'etat.json*')) { if ([IO.File]::ReadAllText($fichier.FullName).Contains($numero)) { return } }
    $docker = Join-Path (Split-Path -Parent $tousLesClusters) 'Canevif'
    if (Test-Path -LiteralPath $docker) { foreach ($fichier in @(Get-ChildItem -LiteralPath $docker -Recurse -Filter 'reglages.json')) { if ([IO.File]::ReadAllText($fichier.FullName).Contains($oubliee)) { return } } }
  } catch { return }
  # Sans forcer : Docker garde une image dont un conteneur se sert.
  Lancer 'docker' @('image', 'rm', $oubliee) -Tolerer | Out-Null
}

function Champ($objet, [string]$nom) { if ($objet -and $objet.PSObject.Properties[$nom]) { return $objet.$nom } else { return 0 } }
# Tous les pods voulus sont de cette version et répondent, sans un ancien de reste.
function Sert([string]$famille) {
  $service = Kube-Objet @('-n', $espace, 'get', 'deployment', $famille)
  if (-not $service) { return $false }
  $statut = Champ $service 'status'
  $prevus = if ($PlusieursPods) { Champ $service.spec 'replicas' } else { 1 }
  if ($PlusieursPods -and $prevus -lt 2) { return $false }
  return (Champ $statut 'observedGeneration') -eq $service.metadata.generation -and (Champ $statut 'updatedReplicas') -eq $prevus -and (Champ $statut 'replicas') -eq $prevus -and (Champ $statut 'availableReplicas') -eq $prevus
}
function Schema-Pret([string]$famille) {
  $statut = Champ (Kube-Objet @('-n', $espace, 'get', 'job', "$famille-schema")) 'status'
  if ((Champ $statut 'failed') -gt 4) { throw "The database schema could not be prepared: the pods did not change. $(Kube @('-n', $espace, 'logs', "job/$famille-schema", '--tail=8') -Tolerer)" }
  return (Champ $statut 'succeeded') -ge 1
}
# Tout, sauf les volumes, les mots de passe et l'espace.
function Retirer([string[]]$noms) {
  Kube @('-n', $espace, 'delete', 'deployment,statefulset,horizontalpodautoscaler,poddisruptionbudget,cronjob,job,service,networkpolicy,configmap,rolebinding,role,serviceaccount', '-l', "app.kubernetes.io/name in ($($noms -join ','))", '--wait=true') | Out-Null
}
# Effacé à la main pendant que la base tourne, son volume ne tient plus que par elle : l'arrêter perdrait tout. À appeler avant tout retrait.
# L'archive s'écrit dans le pod de la base : le volume des sauvegardes, effacé du même geste, peut ne plus être là.
function Bases-Presentes {
  foreach ($famille in @($ancienNom, $nouveauNom)) {
    $volume = Kube-Objet @('-n', $espace, 'get', 'persistentvolumeclaim', "$famille-postgres")
    if (-not $volume) { continue }
    if ($volume.metadata.PSObject.Properties['deletionTimestamp']) {
      $pod = "$famille-postgres-0"
      throw "Someone asked to erase the volume '$famille-postgres': it will disappear as soon as its database stops. Nothing was done; do not stop anything. First copy the data to this PC with these two commands: 'kubectl --context $Contexte -n $espace exec $pod -c postgres -- pg_dump --format=custom --no-owner --no-privileges --file=/var/lib/pgsql/data/canevif.dump canevif', then 'kubectl --context $Contexte -n $espace cp -c postgres ${pod}:/var/lib/pgsql/data/canevif.dump canevif.dump'."
    }
    $famille
  }
}
# Sous quel nom sont les données d'aujourd'hui : écrit sur l'espace du cluster, qui survit au dossier de ce PC. Vide : aucune donnée.
function Donnees-Chez {
  $lieu = Kube-Objet @('get', 'namespace', $espace)
  if (-not $lieu) { return '' }
  $presents = @(Bases-Presentes)
  if ($lieu.metadata.PSObject.Properties['annotations'] -and $lieu.metadata.annotations -and $lieu.metadata.annotations.PSObject.Properties['canevif/donnees']) {
    $notee = $lieu.metadata.annotations.'canevif/donnees'
    if ($presents -contains $notee) { return $notee }
    if ($presents.Count) { throw "The current data is recorded in the volume '$notee-postgres', which is no longer in the namespace '$espace'. Another one, '$($presents[0])-postgres', is there, and may be older. Nothing was done. To use it on purpose: kubectl --context $Contexte annotate namespace $espace canevif/donnees=$($presents[0]) --overwrite" }
    return ''
  }
  if ($presents.Count -eq 1) { return $presents[0] }
  if ($presents.Count) {
    # Sans note, seule la version en place dit laquelle sert.
    $posees = @($presents | Where-Object { Kube-Objet @('-n', $espace, 'get', 'deployment', $_) })
    if ($posees.Count -eq 1) { return $posees[0] }
    throw "Two databases are in the namespace '$espace', and nothing says which one is current: '$ancienNom-postgres' and '$nouveauNom-postgres'. Nothing was done. Choose: kubectl --context $Contexte annotate namespace $espace canevif/donnees=$nouveauNom"
  }
  return ''
}
function Noter-Donnees([string]$famille) { Kube @('annotate', 'namespace', $espace, "canevif/donnees=$famille", '--overwrite') | Out-Null }
# Une version est posée avec d'autres données que celles d'aujourd'hui : posé avant elle, retiré une fois l'affaire réglée. Il survit à une coupure.
function Noter-Essai([string]$famille) { Kube @('annotate', 'namespace', $espace, $(if ($famille) { "canevif/essai=$famille" } else { 'canevif/essai-' }), '--overwrite') | Out-Null }
# Un retour accepté a été coupé : la version d'avant a pu servir depuis, sur ses anciennes données. Seule la personne sait lesquelles garder.
function Trancher-Essai {
  $lieu = Kube-Objet @('get', 'namespace', $espace)
  if (-not $lieu -or -not $lieu.metadata.PSObject.Properties['annotations'] -or -not $lieu.metadata.annotations -or -not $lieu.metadata.annotations.PSObject.Properties['canevif/essai']) { return }
  $essayee = $lieu.metadata.annotations.'canevif/essai'
  $laissee = Donnees-Chez
  if ($essayee -ne $laissee) {
    Dire 'WARNING: a rollback was interrupted while the previous version was starting. It may have run since, and there are two sets of data:'
    Dire "  OLD: the one from before the update, with what was done since that rollback, in the volume '$essayee-postgres'. Access removed between the update and that rollback still works in it."
    Dire "  NEW: the one of the update, up to that rollback, in the volume '$laissee-postgres'. Access removed since that rollback still works in it."
    Dire 'If in doubt, answer nothing, and open Canevif to look. Nothing will be erased: the other set stays in its volume, or is set aside there in a ".avant-..." folder.'
    $choix = Read-Host 'Type OLD or NEW'
    if (@('OLD', 'ANCIENNE') -ccontains $choix) {
      # Muette, elle ne se sauvegarderait pas : ni mise à jour ni retour ne passerait plus. Un retrait l'a peut-être seulement arrêtée.
      $version = (Lire-Etat).avant
      if (-not (Kube-Objet @('-n', $espace, 'get', 'statefulset', "$essayee-postgres")) -and $version -and (Famille-De $version) -eq $essayee) { Relancer-Base $version }
      if (-not (Attendre-Base $essayee 4)) { throw "The database '$essayee-postgres' does not answer: its data cannot be chosen. Nothing changed: wait and run the same command again, or answer NEW to it." }
      Noter-Donnees $essayee
    } elseif (@('NEW', 'NOUVELLE') -ccontains $choix) {
      # Arrêtée avant que la note parte : plus rien ne s'y écrit après la réponse, même si la suite échoue.
      Retirer @($essayee, "$essayee-schema", "$essayee-postgres-sauvegarde", "$essayee-postgres")
      Attendre-Sans-Pod @($essayee, "$essayee-schema", "$essayee-postgres")
    } else { throw 'Nothing changed: run the same command again to choose.' }
  }
  Noter-Essai ''
}
# Chaque écriture de Canevif avance ce compteur, dans la même transaction, et la copie l'emporte. Vide : la base ne répond pas.
$ecritures = '' # Celui de la base copiée, juste avant sa copie.
function Compter-Ecritures([string]$famille) {
  $lu = Kube @('-n', $espace, 'exec', "$famille-postgres-0", '-c', 'postgres', '--', 'psql', '--no-psqlrc', '-q', '-At', '-v', 'ON_ERROR_STOP=1', 'canevif', '-c', 'SELECT sum(writes) FROM cv_meta') -Tolerer
  if ($LASTEXITCODE -eq 0 -and $lu -match '^\d+$') { return $lu } else { return '' }
}
# Un pod court : $source monté en lecture seule dans /de et, s'il est donné, $cible dans /vers. Avec le compte du pod qui se sert de ces volumes.
function Jouer-Sur-Volumes([string]$nom, $pod, [string]$outil, [string]$commande, [string]$source, [string]$cible) {
  $montes = @(@{ name = 'de'; mountPath = '/de'; readOnly = $true })
  $volumes = @(@{ name = 'de'; persistentVolumeClaim = @{ claimName = $source } })
  if ($cible) {
    $montes += @{ name = 'vers'; mountPath = '/vers' }
    $volumes += @{ name = 'vers'; persistentVolumeClaim = @{ claimName = $cible } }
  }
  Kube @('-n', $espace, 'delete', 'pod', $nom, '--ignore-not-found', '--wait=true') | Out-Null
  Kube-Poser @{ apiVersion = 'v1'; kind = 'Pod'; metadata = @{ name = $nom; labels = @{ 'app.kubernetes.io/name' = 'canevif-copie' } }
    spec = @{ restartPolicy = 'Never'; automountServiceAccountToken = $false; enableServiceLinks = $false; securityContext = $pod.securityContext
      containers = @(@{ name = 'copie'; image = $outil; command = @('bash', '-c', $commande.Replace("`r", '')); resources = $mesure
          securityContext = @{ allowPrivilegeEscalation = $false; readOnlyRootFilesystem = $true; capabilities = @{ drop = @('ALL') } }
          volumeMounts = $montes })
      volumes = $volumes } }
  $fin = (Get-Date).AddMinutes(30)
  do {
    Start-Sleep -Seconds 1
    $phase = "$(Champ (Champ (Kube-Objet @('-n', $espace, 'get', 'pod', $nom)) 'status') 'phase')"
  } while (@('Succeeded', 'Failed') -notcontains $phase -and (Get-Date) -lt $fin)
  $journal = Kube @('-n', $espace, 'logs', $nom, '--tail=5') -Tolerer
  # Un échec garde son pod, pour qui veut le lire ; l'essai suivant l'efface.
  if ($phase -eq 'Succeeded') { Kube @('-n', $espace, 'delete', 'pod', $nom, '--wait=true') | Out-Null }
  return @{ phase = $phase; journal = $journal }
}
# La nouvelle image de PostgreSQL demande un processeur x86-64-v3 : elle seule sait s'il convient. Un pod court la lance, sur le nœud de la base,
# avant tout arrêt. Son téléchargement se fait donc aussi pendant que la version en place sert.
function Verifier-Processeur([string]$nom) {
  if (-not (Kube-Objet @('get', 'namespace', $espace))) { Kube @('create', 'namespace', $espace) | Out-Null }
  $prevus = @((Kube @('apply', '-k', (Dossier-De $nom), '--dry-run=client', '-o', 'json') | ConvertFrom-Json).items)
  $pod = @($prevus | Where-Object { $_.kind -eq 'StatefulSet' })[0].spec.template.spec
  $spec = @{ restartPolicy = 'Never'; automountServiceAccountToken = $false; enableServiceLinks = $false; securityContext = $pod.securityContext
    containers = @(@{ name = 'controle'; image = $pod.containers[0].image; command = @('true'); resources = $mesure
        securityContext = @{ allowPrivilegeEscalation = $false; readOnlyRootFilesystem = $true; capabilities = @{ drop = @('ALL') } } }) }
  $base = Kube-Objet @('-n', $espace, 'get', 'pod', "$(Famille-En-Place)-postgres-0")
  $noeud = Champ (Champ $base 'spec') 'nodeName'
  if ($noeud) { $spec.nodeName = $noeud }
  $essai = 'controle-processeur'
  Kube @('-n', $espace, 'delete', 'pod', $essai, '--ignore-not-found', '--wait=true') | Out-Null
  Kube-Poser @{ apiVersion = 'v1'; kind = 'Pod'; metadata = @{ name = $essai; labels = @{ 'app.kubernetes.io/name' = 'canevif-copie' } }; spec = $spec }
  $fin = (Get-Date).AddMinutes(15)
  $bloquee = $null
  $raison = ''
  while ($true) {
    $statut = Champ (Kube-Objet @('-n', $espace, 'get', 'pod', $essai)) 'status'
    $phase = "$(Champ $statut 'phase')"
    if (@('Succeeded', 'Failed') -contains $phase) { break }
    $raison = ''
    foreach ($conteneur in @(Champ $statut 'containerStatuses')) { $raison = "$(Champ (Champ (Champ $conteneur 'state') 'waiting') 'reason')" }
    # Une image introuvable se retente seule un moment ; au-delà, attendre ne sert plus.
    if (@('ErrImagePull', 'ImagePullBackOff') -notcontains $raison) { $bloquee = $null } elseif (-not $bloquee) { $bloquee = Get-Date }
    if ((Get-Date) -gt $fin -or ($bloquee -and ((Get-Date) - $bloquee).TotalMinutes -gt 3)) { break }
    Start-Sleep -Seconds 1
  }
  $journal = if ($phase -eq 'Failed') { Kube @('-n', $espace, 'logs', $essai, '--tail=5') -Tolerer } else { '' }
  Kube @('-n', $espace, 'delete', 'pod', $essai, '--ignore-not-found', '--wait=true') | Out-Null
  if ($phase -eq 'Succeeded') { return }
  if ($journal -match 'x86-64-v3') { throw 'The processor of this cluster is too old for this version: PostgreSQL 16.16 needs AVX2 (x86-64-v3: Intel Core since 2013, AMD since 2015). The current version was not touched.' }
  throw "PostgreSQL does not start in this cluster$(if ($raison -and $raison -ne '0') { ": $raison" }). The current version was not touched. Check your Internet access, then try again. $journal"
}
# Le volume de la base de $nom est-il entier ? Une copie coupée y laisse une marque, posée avant de rien déplacer. Sans réponse sûre, une erreur.
function Base-Entiere([string]$nom) {
  $volume = "$(Famille-De $nom)-postgres"
  if (-not (Kube-Objet @('-n', $espace, 'get', 'persistentvolumeclaim', $volume))) { return $false }
  $prevus = @((Kube @('apply', '-k', (Dossier-De $nom), '--dry-run=client', '-o', 'json') | ConvertFrom-Json).items)
  $pod = @($prevus | Where-Object { $_.kind -eq 'StatefulSet' })[0].spec.template.spec
  $essai = Jouer-Sur-Volumes "controle-$volume" $pod $pod.containers[0].image 'if [ ! -e /de/.copie-en-cours ] && [ -s /de/userdata/PG_VERSION ] && [ -s /de/userdata/global/pg_control ]; then exit 0; fi; echo incomplete volume; exit 1' $volume ''
  # Le pod raté retiendrait le volume.
  Kube @('-n', $espace, 'delete', 'pod', "controle-$volume", '--ignore-not-found', '--wait=true') | Out-Null
  if ($essai.phase -eq 'Succeeded') { return $true }
  if ($essai.journal -match 'incomplete volume') { return $false }
  throw "The volume $volume could not be checked. $($essai.journal)"
}
# Arrête et retire les programmes de l'autre nom, puis en copie les volumes sous celui de cette version. Les volumes d'avant restent.
function Amener-Donnees([string]$nom, [string]$famille) {
  $autre = if ($famille -eq $ancienNom) { $nouveauNom } else { $ancienNom }
  $chez = Donnees-Chez
  if ($chez -eq $autre) { Dire 'The data changes name: Canevif stops while it is copied. Once done, everyone signs in again.'; Noter-Donnees $autre }
  elseif (-not (Kube-Objet @('-n', $espace, 'get', 'deployment', $autre))) { return }
  # L'application d'abord : aucune session ne s'ouvre après leur fermeture.
  Retirer @($autre, "$autre-schema", "$autre-postgres-sauvegarde")
  Attendre-Sans-Pod @($autre, "$autre-schema", "$autre-postgres-sauvegarde")
  if ($chez -ne $autre) {
    Retirer @("$autre-postgres")
    Dire "A change of version had been interrupted. The data used is the one of the volume '$famille-postgres'; if the other version answered for a moment, what was written in it is in '$autre-postgres'."
    return
  }
  # Le navigateur garde l'ancien témoin : après un retour, il rouvrirait une session quittée depuis.
  $script:ecritures = ''
  if (Kube-Objet @('-n', $espace, 'get', 'pod', "$autre-postgres-0")) {
    Kube @('-n', $espace, 'exec', "$autre-postgres-0", '-c', 'postgres', '--', 'psql', '--no-psqlrc', '-q', '-v', 'ON_ERROR_STOP=1', 'canevif', '-c', 'DELETE FROM sessions') | Out-Null
    $script:ecritures = Compter-Ecritures $autre
  } elseif (Kube-Objet @('-n', $espace, 'get', 'statefulset', "$autre-postgres")) { throw "PostgreSQL does not answer: the sessions could not be closed. Run the same command again in a minute." }
  # Celle d'arrivée aussi, si un essai manqué l'a laissée en marche : ses fichiers changeraient sous elle.
  Retirer @("$autre-postgres", "$famille-postgres")
  Attendre-Sans-Pod @("$autre-postgres", "$famille-postgres")
  if (-not (Kube-Objet @('-n', $espace, 'get', 'persistentvolumeclaim', "$autre-postgres"))) { throw "The volume '$autre-postgres', which the data comes from, is gone. Nothing was copied." }
  # Ce que cette version va poser dit qui lit chaque volume, et avec quel compte.
  $prevus = @((Kube @('apply', '-k', (Dossier-De $nom), '--dry-run=client', '-o', 'json') | ConvertFrom-Json).items)
  foreach ($volume in @($prevus | Where-Object { $_.kind -eq 'PersistentVolumeClaim' })) {
    $cible = $volume.metadata.name
    $source = $autre + $cible.Substring($famille.Length)
    if (-not (Kube-Objet @('-n', $espace, 'get', 'persistentvolumeclaim', $source))) { continue }
    $lecteur = @($prevus | Where-Object { @('Deployment', 'StatefulSet', 'CronJob') -contains $_.kind -and ($_ | ConvertTo-Json -Depth 40 -Compress).Contains("`"claimName`":`"$cible`"") })[0]
    $pod = if ($lecteur.kind -eq 'CronJob') { $lecteur.spec.jobTemplate.spec.template.spec } else { $lecteur.spec.template.spec }
    $outil = @($prevus | Where-Object { $_.kind -eq 'StatefulSet' })[0].spec.template.spec.containers[0].image
    if (-not (Kube-Objet @('-n', $espace, 'get', 'persistentvolumeclaim', $cible))) { Kube-Poser $volume }
    $essai = Jouer-Sur-Volumes "copie-$cible" $pod $outil $copieDeVolume $source $cible
    if ($essai.phase -ne 'Succeeded') { throw "The volume $source could not be copied. $($essai.journal)" }
  }
  Noter-Donnees $famille
  Dire "  Copied and compared. The former volumes, '$autre-...', stay in the cluster."
}
function Attendre-Sans-Pod([string[]]$noms) {
  $fin = (Get-Date).AddMinutes(4)
  while ($true) {
    $pods = Kube-Objet @('-n', $espace, 'get', 'pods', '-l', "app.kubernetes.io/name in ($($noms -join ','))")
    if (-not $pods -or -not @($pods.items | Where-Object { $_ -and @('Succeeded', 'Failed') -notcontains (Champ (Champ $_ 'status') 'phase') }).Count) { return }
    if ((Get-Date) -gt $fin) { throw "Some programs do not stop: $($noms -join ', ')." }
    Start-Sleep -Seconds 1
  }
}
# La base seule, sans l'application. Avec le Job des clés : le certificat de cette base a pu partir, une fois l'autre nom en service.
function Relancer-Base([string]$nom) {
  $famille = Famille-De $nom
  Kube @('-n', $espace, 'delete', 'job', 'canevif-cles', '--ignore-not-found') | Out-Null
  Kube @('apply', '-k', (Dossier-De $nom), '-l', "app.kubernetes.io/name in ($famille-postgres,$(if ($famille -eq $ancienNom) { 'canevif' } else { 'canevif-reglages' }),canevif-cles)") | Out-Null
}
# Attend que la base réponde, et rend son compteur ; vide si elle reste muette. Une base qui redémarre peut rejouer son journal quelques minutes.
function Attendre-Base([string]$famille, [int]$minutes) {
  $compte = Compter-Ecritures $famille
  $fin = (Get-Date).AddMinutes($minutes)
  while (-not $compte -and (Get-Date) -lt $fin) { Start-Sleep -Seconds 3; $compte = Compter-Ecritures $famille }
  return $compte
}
$arretDit = $false # Canevif est laissé arrêté, et le message dit où sont les données et quoi lancer : ne plus rien reposer ni copier derrière.
function Arreter-La([string]$texte) { $script:arretDit = $true; throw $texte }
# Remet $bonne après l'échec de $ratee. Si les données venaient de changer de nom, celles d'avant servent telles quelles, sauf si quelqu'un a écrit
# depuis : un pod a pu servir un instant puis tomber. Les pods prêts à cet instant ne disent donc rien ; seule la base le sait.
function Resservir([string]$ratee, [string]$bonne) {
  $famille = Famille-De $ratee
  $avant = Famille-De $bonne
  $relancer = if ($famille -eq $nouveauNom) { "; without options, it starts version $(Version-De $ratee) again on this data" } else { '' }
  $retrouver = "Nothing is erased: the current data is in the volume '$famille-postgres'. The same command with -Rollback tries to go back again$relancer."
  if ($famille -eq $avant -or (Donnees-Chez) -ne $famille) { Servir $bonne; return }
  # Arrêtée d'abord : plus rien ne s'écrit après le compte.
  # L'autre aussi, qu'un retour coupé a pu laisser.
  Retirer @($famille, "$famille-schema", "$famille-postgres-sauvegarde", $avant, "$avant-schema", "$avant-postgres-sauvegarde", "$avant-postgres")
  Attendre-Sans-Pod @($famille, "$famille-schema", $avant, "$avant-schema", "$avant-postgres")
  # Absente : jamais posée si la copie vient d'être faite, et personne n'a rien écrit ; sinon arrêtée proprement, ou la copie la refusera.
  $posee = [bool](Kube-Objet @('-n', $espace, 'get', 'statefulset', "$famille-postgres"))
  $compte = if ($posee) { Attendre-Base $famille 4 } else { '' }
  $sale = $false
  if (($compte -and $compte -ne $ecritures) -or (-not $posee -and -not $ecritures)) {
    if ($ecritures) { Dire 'The database changed since the copy: what was written in it is kept.' } else { Dire 'The database may have changed since the copy: its data is used.' }
    foreach ($essai in 1, 2) {
      try { Servir $bonne; return }
      catch {
        # Seul refus d'avant toute copie (ancien-nom.ps1) : les volumes d'avant sont intacts, et peuvent servir. Après un autre échec, non.
        if ("$_" -notmatch 'not shut down cleanly') { throw "$_ Nothing is erased: the current data is in the volume '$(Donnees-Chez)-postgres'. Run this again with -Rollback." }
      }
      $sale = $true
      if ($essai -eq 2) { break }
      # Relancée seule, une base coupée net se répare d'elle-même ; elle peut ensuite s'arrêter proprement.
      Dire 'The database did not stop cleanly: starting it again so that it repairs itself...'
      Relancer-Base $ratee
      # Autant que la sonde de démarrage de la base : un long journal n'est pas une base perdue.
      $compte = Attendre-Base $famille 10
      if (-not $compte) { break }
    }
  }
  if ($sale -or ($posee -and -not $compte)) {
    if (-not (Base-Entiere $bonne)) { Arreter-La "Canevif is stopped: the database of version $(Version-De $ratee) cannot be used, and the former one, in the volume '$avant-postgres', is incomplete, probably after an interrupted copy. What that volume contained is in its most recent '.avant-...' folder. $retrouver" }
    if ($sale) {
      Dire "WARNING: the database of the version that does not start did not stop cleanly, and did not repair itself in ten minutes. Its data cannot be used."
      if ($compte) { Dire 'It answered for a while: data may have been written in it, and would be missing.' }
    } else { Dire "WARNING: the database of the version that does not start no longer answers. There is no way to know whether someone wrote in it, nor to use its data." }
    Dire "Go back anyway to the data from before the copy: what was written since will be missing, and access removed since (member, link, token, password) will work again."
    Dire "Nothing will be erased: what was written is in the volume '$famille-postgres', and the next update will set it aside there, in a '.avant-...' folder."
    if (@('YES', 'OUI') -cnotcontains (Read-Host 'Type YES to go back this way')) { Arreter-La "Canevif is stopped. $retrouver" }
    Retirer @("$famille-postgres")
    Attendre-Sans-Pod @("$famille-postgres")
    # L'accord vaut pour servir l'ancienne version, pas pour remplacer les données d'aujourd'hui. Elles restent donc la référence jusqu'à ce que
    # l'ancienne serve : coupé ou raté ici, rien n'est copié par-dessus elles, et la question revient.
    $script:arretDit = $true
    Noter-Essai $avant
    try { Servir $bonne -SansCopie; Noter-Donnees $avant; Noter-Essai '' }
    catch {
      $raison = "$_"
      $reste = ''
      # Retirée, elle ne reçoit plus rien, et ce message dit où regarder. Sinon la note reste, et la commande suivante demandera.
      try { Retirer @($avant, "$avant-schema", "$avant-postgres-sauvegarde", "$avant-postgres"); Attendre-Sans-Pod @($avant); Noter-Essai '' } catch { $reste = " Programs of that version may remain: the next command will remove them. $_" }
      throw "Canevif is stopped: version $(Version-De $bonne) does not start either. $retrouver If it answered for a moment, what was written in it is in the volume '$avant-postgres'.$reste $raison"
    }
    $script:arretDit = $false
    return
  }
  Retirer @("$famille-postgres")
  Noter-Donnees (Famille-De $bonne)
  Servir $bonne
}
# Pose une version et attend qu'elle serve.
$podsTouches = $false # Un schéma en échec laisse les pods comme ils étaient : il n'y a alors rien à remettre.
function Servir([string]$nom, [switch]$SansCopie) {
  $famille = Famille-De $nom
  $script:podsTouches = -not $PlusieursPods -or (Donnees-Chez) -ne $famille
  if (-not $SansCopie) { Amener-Donnees $nom $famille }
  # Un Job ne se modifie pas. Ceux-ci sont finis ; leurs Secrets restent.
  Kube @('-n', $espace, 'delete', 'job', 'canevif-cles', "$famille-schema", '--ignore-not-found') | Out-Null
  if ($PlusieursPods) {
    # La base et son schéma d'abord : les pods en service continuent, et les neufs trouvent tout en place.
    if (-not (Kube-Objet @('get', 'namespace', $espace))) { Kube @('create', 'namespace', $espace) | Out-Null }
    Kube @('apply', '-k', (Dossier-De $nom), '-l', "app.kubernetes.io/name in ($famille-postgres,$famille-schema,$(if ($famille -eq $ancienNom) { 'canevif' } else { 'canevif-reglages' }),canevif-cles)") | Out-Null
    Attendre { Schema-Pret $famille } "job/$famille-schema"
  }
  $script:podsTouches = $true
  Kube @('apply', '-k', (Dossier-De $nom)) | Out-Null
  Attendre { Sert $famille } "deployment/$famille"
}
function Attendre([scriptblock]$fini, [string]$quoi) {
  $fin = (Get-Date).AddMinutes(12)
  $copiee = $false
  $dit = ''
  while ($true) {
    if (& $fini) { return }
    $attente = ''
    # Aucun pod encore : kubectl ne répond rien.
    $pods = Kube-Objet @('-n', $espace, 'get', 'pods')
    foreach ($pod in @(if ($pods) { $pods.items })) {
      # Un volume qui attend, un nœud trop petit : aucun conteneur ne le dit.
      foreach ($condition in @(if ($pod.PSObject.Properties['status'] -and $pod.status.PSObject.Properties['conditions']) { $pod.status.conditions })) {
        if ($condition -and $condition.type -eq 'PodScheduled' -and $condition.status -eq 'False') { $attente = "$($pod.metadata.name) has no room in the cluster: $(Champ $condition 'message')" }
      }
      foreach ($liste in @('initContainerStatuses', 'containerStatuses')) {
        if (-not $pod.PSObject.Properties['status'] -or -not $pod.status.PSObject.Properties[$liste]) { continue }
        foreach ($conteneur in @($pod.status.$liste)) {
          if (-not $conteneur.state.PSObject.Properties['waiting']) { continue }
          $raison = "$($conteneur.state.waiting.reason)"
          if ($raison -and @('PodInitializing', 'ContainerCreating') -notcontains $raison) { $attente = "$($pod.metadata.name), $($conteneur.name) : $raison" }
          if (-not $copiee -and @('ErrImagePull', 'ImagePullBackOff', 'ErrImageNeverPull') -contains $raison -and $conteneur.image -match '^(docker\.io/(library/)?)?canevif:') {
            Charger-Dans-Noeuds ($conteneur.image -replace '^docker\.io/(library/)?', '')
            $copiee = $true
            Kube @('-n', $espace, 'delete', 'pod', $pod.metadata.name, '--ignore-not-found') | Out-Null
          }
        }
      }
    }
    if ($attente -and $attente -ne $dit) { Dire "  $attente"; $dit = $attente }
    if ((Get-Date) -gt $fin) {
      $journal = Kube @('-n', $espace, 'logs', $quoi, '--all-containers', '--tail=15') -Tolerer
      throw "Canevif does not start. $attente`n$journal"
    }
    Start-Sleep -Seconds 3
  }
}

function Port-De([string]$nom) {
  if ((Get-Content -LiteralPath (Join-Path (Dossier-De $nom) 'kustomization.yaml') -Raw -Encoding UTF8) -match 'https://localhost:(\d+)') { return [int]$Matches[1] }
  throw "The folder of version $nom is damaged."
}
function Pods-Prets([string]$famille) {
  $pods = Kube-Objet @('-n', $espace, 'get', 'pods', '-l', "app.kubernetes.io/name=$famille")
  foreach ($pod in @(if ($pods) { $pods.items })) {
    if ($pod.metadata.PSObject.Properties['deletionTimestamp'] -or -not $pod.PSObject.Properties['status'] -or -not $pod.status.PSObject.Properties['conditions']) { continue }
    if (@($pod.status.conditions | Where-Object { $_.type -eq 'Ready' -and $_.status -eq 'True' }).Count) { $pod.metadata.name }
  }
}
# Chaque geste dit ce qui va se passer, attend Entrée, puis dit ce qui s'est passé.
function Demontrer {
  if (-not $PlusieursPods) { throw 'The demonstration needs several pods: add -MultiplePods.' }
  $etat = Lire-Etat
  if (-not $etat.actuelle -or -not (En-Place)) { throw 'Install first: the same command, without -Demo.' }
  $famille = Famille-De $etat.actuelle
  $noms = @(Pods-Prets $famille)
  if ($noms.Count -lt 2) { throw "Two ready pods are needed, there are $($noms.Count). Wait a minute, then try again." }
  Dire "$($noms.Count) pods serve the same database: $($noms -join ', ')."
  Dire "1. Open the same board in two windows: https://localhost:$(Port-De $etat.actuelle). Write in one, read in the other."
  Read-Host 'Press Enter to stop a pod at once, without warning it' | Out-Null
  # Le pod qui tient le tableau ouvert : son arrêt se voit de toutes les fenêtres.
  $tient = Kube @('-n', $espace, 'exec', "$famille-postgres-0", '-c', 'postgres', '--', 'psql', '-h', '/run/postgresql', '-d', 'canevif', '-tAc', 'SELECT p.name FROM cv_leases l JOIN cv_pods p ON p.number = l.pod WHERE position(chr(58) in l.subject) = 0 LIMIT 1') -Tolerer
  $noms = @(Pods-Prets $famille)
  $vise = if ($noms -contains $tient) { $tient } else { Dire '   No board is open: the interruption will not show.'; $noms[0] }
  Kube @('-n', $espace, 'delete', 'pod', $vise, '--grace-period=0', '--force') | Out-Null
  Dire "2. $vise is stopped. Keep writing: the page may say that it is reconnecting, most often for less than ten seconds, then everything is saved. Nothing needs reloading."
  Attendre { (Sert $famille) -and @(Pods-Prets $famille).Count -ge $noms.Count } "deployment/$famille"
  Dire "   Another one took its place: $(@(Pods-Prets $famille) -join ', ')."
  Read-Host 'Press Enter to replace every pod one by one, as an update does' | Out-Null
  Kube @('-n', $espace, 'rollout', 'restart', "deployment/$famille") | Out-Null
  Dire '3. Keep writing. This takes two to three minutes...'
  Attendre { Sert $famille } "deployment/$famille"
  Dire "   Done. Every pod is new: $(@(Pods-Prets $famille) -join ', ')."
  Dire 'Check that everything you wrote is there, once only. A real update is done by running the script of the next ZIP with -MultiplePods.'
}
function Montrer([string]$nom) {
  $port = Port-De $nom
  for ($i = 0; $i -lt 15; $i++) {
    if (Canevif-Repond $port) {
      Dire "Canevif is ready: https://localhost:$port"
      Dire 'The browser warns that the certificate is unknown: it was made on this PC. Choose "Advanced", then continue.'
      $ouvertes = @(Adresses-Reseau | Where-Object { Canevif-Repond $port $_ })
      if ($ouvertes.Count) { Dire "WARNING: this port also answers on $($ouvertes -join ', '). Other computers of the network can therefore open Canevif and create an account there, unless the Windows firewall stops them. On a shared network, close port $port there." }
      return
    }
    Start-Sleep -Seconds 2
  }
  Dire "Canevif is running, but Docker Desktop does not open port $port. Open it this way, and keep this window open:"
  Dire "  kubectl --context $Contexte -n $espace port-forward service/$(Famille-De $nom) ${port}:$port"
  Dire "then go to https://localhost:$port"
}
# Une copie relue de la base, dans le volume des sauvegardes du cluster. Sans elle, rien ne change.
function Sauvegarder {
  $nom = 'sauvegarde-' + (Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss')
  Dire 'Backing up the database...'
  Kube @('-n', $espace, 'create', 'job', $nom, "--from=cronjob/$(Famille-En-Place)-postgres-sauvegarde") | Out-Null
  $fin = (Get-Date).AddMinutes(10)
  $issue = ''
  while (-not $issue -and (Get-Date) -lt $fin) {
    $job = Kube-Objet @('-n', $espace, 'get', 'job', $nom)
    if ($job -and $job.PSObject.Properties['status'] -and $job.status.PSObject.Properties['conditions']) {
      $issue = "$(@($job.status.conditions | Where-Object { $_.status -eq 'True' -and @('Complete', 'Failed') -contains $_.type } | ForEach-Object { $_.type }) | Select-Object -First 1)"
    }
    if (-not $issue) { Start-Sleep -Seconds 2 }
  }
  $reussie = $issue -eq 'Complete'
  $journal = Kube @('-n', $espace, 'logs', "job/$nom", '--tail=5') -Tolerer
  Kube @('-n', $espace, 'delete', 'job', $nom, '--ignore-not-found') | Out-Null
  if (-not $reussie) { throw "The backup failed, nothing changed. $journal" }
  Dire "  $journal"
}
# Un Canevif posé autrement, par exemple avec oc, n'est jamais modifié ni retiré d'ici.
function Famille-En-Place { if (Kube-Objet @('-n', $espace, 'get', 'deployment', $ancienNom)) { return $ancienNom } else { return $nouveauNom } }
function En-Place {
  $pose = Kube-Objet @('-n', $espace, 'get', 'deployment', (Famille-En-Place))
  if (-not $pose) { return $false }
  $marques = if ($pose.metadata.PSObject.Properties['annotations']) { $pose.metadata.annotations } else { $null }
  if (-not $marques -or -not $marques.PSObject.Properties['canevif/pose-par'] -or $marques.'canevif/pose-par' -ne 'canevif-kubernetes.ps1') {
    throw "A Canevif that this script did not install is in the namespace '$espace' of this cluster. Nothing was done."
  }
  return $true
}

# La version posée dans un espace du cluster, et si elle répond ; rien s'il n'y en a pas. Le paramètre masque $espace, que lisent les fonctions appelées.
function Pose-Dans([string]$espace) {
  if (-not (En-Place)) { return }
  $famille = Famille-En-Place
  $PlusieursPods = $espace -eq 'canevif-pods'
  $images = @((Kube-Objet @('-n', $espace, 'get', 'deployment', $famille)).spec.template.spec.containers | Where-Object { $_.name -eq $famille } | ForEach-Object { $_.image })
  if ("$images" -notmatch '^(docker\.io/(library/)?)?canevif:(recette-([0-9a-f]{7})|\d+\.\d+\.\d+)$') { throw "The version installed in the namespace '$espace' is unknown: $images. Nothing was done." }
  return @{ espace = $espace; version = ($Matches[3] -creplace '^recette-', ''); sert = (Sert $famille) }
}
function Chercher-MiseAJour {
  $espaces = if ($PlusieursPods) { @('canevif-pods') } else { @('canevif', 'canevif-pods') }
  $posees = @($espaces | ForEach-Object { Pose-Dans $_ })
  if (-not $posees.Count) { $script:absent = $true; throw 'Canevif is not installed in this cluster. Install it first, without -Update.' }
  $choisie = $posees[(Choisir @($posees | ForEach-Object { if ($_.espace -eq 'canevif-pods') { "Kubernetes with several pods, $($_.version)" } else { "Kubernetes with one pod, $($_.version)" } }))]
  if ($choisie.espace -eq 'canevif-pods') { $script:optionsSuivantes += '-PlusieursPods' }
  if ($Contexte -ne 'docker-desktop') { $script:optionsSuivantes += @('-Contexte', $Contexte) }
  if ($AutreCluster) { $script:optionsSuivantes += '-AutreCluster' }
  return (Preparer-MiseAJour $choisie.version $choisie.sert)
}

function Installer {
  if ($Port -lt 1024 -or $Port -gt 65535) { throw 'The port must be between 1024 and 65535.' }
  $fichiers = Verifier-Fichiers
  $etat = Lire-Etat
  En-Place | Out-Null
  Trancher-Essai
  $enPlace = En-Place
  # Une version a servi ici, et ses données ne sont plus dans le cluster : l'espace a été effacé, ou le cluster refait.
  $lieu = Kube-Objet @('get', 'namespace', $espace)
  $notee = $lieu -and $lieu.metadata.PSObject.Properties['annotations'] -and $lieu.metadata.annotations -and $lieu.metadata.annotations.PSObject.Properties['canevif/donnees']
  if (($etat.servi -or $notee) -and -not (Donnees-Chez)) {
    Dire "WARNING: Canevif has already run in this cluster, but its data is no longer there: the namespace '$espace' or its volumes were erased, backups included. Continuing starts with an EMPTY database."
    if (@('YES', 'OUI') -cnotcontains "$(Read-Host 'Type YES to install with an empty database')".Trim()) { throw 'Nothing was changed.' }
    $etat.servi = ''
  }
  $choisi = $Port
  if (-not $portDonne -and $etat.actuelle) { $choisi = Port-De $etat.actuelle }
  $service = Kube-Objet @('-n', $espace, 'get', 'service', (Famille-En-Place))
  # Le dossier de ce PC a pu disparaître : le cluster dit encore le port.
  if (-not $portDonne -and -not $etat.actuelle -and $enPlace -and $service) { $choisi = [int]$service.spec.ports[0].port }
  if (-not ($service -and $service.spec.ports[0].port -eq $choisi) -and (Port-Pris $choisi)) {
    throw "Port $choisi is already in use, probably by the installation of canevif.ps1. Nothing was done. Choose another port: add -Port $($choisi + 1)."
  }
  New-Item -ItemType Directory -Force -Path $racine | Out-Null
  Dire 'Checking and loading Canevif...'
  Charger-Image
  # Le nom porte la version et le port : relancer la même commande ne change rien.
  $nom = "$version-$choisi"
  Preparer-Dossier $nom $fichiers $choisi
  if ($enPlace) { Ecrire-Installation $nom $choisi $(if ($etat.actuelle -eq $nom) { $etat.avant } else { $etat.actuelle }) }
  # Une fenêtre fermée pendant l'installation n'a pas pu le noter, mais Kubernetes a fini seul : la base le dit.
  if ($enPlace -and $etat.actuelle -and -not $etat.servi) {
    $compte = Attendre-Base (Famille-En-Place) 1
    if ($compte -match '[1-9]') { $etat.servi = 'oui' }
    elseif (-not $compte) {
      Dire 'WARNING: the database does not answer. Nothing says whether it was ever used, and it cannot be backed up. If this is a first installation that was interrupted, continuing finishes it.'
      if (@('YES', 'OUI') -cnotcontains "$(Read-Host 'Type YES to continue without a backup')".Trim()) { throw 'Nothing was changed.' }
    }
  }
  # Une première installation coupée n'a encore ni base ni données : la reprendre, sans attendre une sauvegarde impossible.
  if ($enPlace -and (Donnees-Chez) -eq (Famille-En-Place) -and ($etat.servi -or -not $etat.actuelle)) { Sauvegarder }
  elseif (-not $etat.actuelle) { Dire 'This Canevif has its own data and starts with an empty database. The other installations of this PC keep theirs.' }
  Dire 'Preparing PostgreSQL. The first time, its image is downloaded...'
  Verifier-Processeur $nom
  Dire 'Installing: this can take a few minutes...'
  # Avant de poser : si le script est coupé ici, la même commande reprend, et -Retour connaît déjà la version d'avant.
  $quittee = $etat.actuelle
  $plusAvant = $etat.avant
  # Changer de port n'est pas changer de version : -Retour ramène toujours à la version d'avant.
  if ($quittee -and $quittee -ne $nom -and ((Version-De $quittee) -ne $version -or -not $etat.avant)) { $etat.avant = $quittee }
  $etat.actuelle = $nom
  Ecrire-Etat $etat
  try { Servir $nom; if (-not $etat.servi) { $etat.servi = 'oui'; Ecrire-Etat $etat } }
  catch {
    if (-not $enPlace -or -not $etat.servi -or -not $quittee -or $quittee -eq $nom) { throw }
    $raison = "$_"
    if ($podsTouches) { Dire 'This version does not start: going back to the previous one...'; try { Resservir $nom $quittee } catch { throw "$_ First error: $raison" } }
    $etat.actuelle = $quittee; $etat.avant = $plusAvant
    Ecrire-Etat $etat
    throw "The previous version is running again, with its data. $raison"
  }
  Ranger-Espace
  if ($plusAvant -ne $etat.avant) { Oublier-Image $etat $plusAvant }
  Montrer $nom
  if (-not $enPlace) {
    Dire 'Create your account there, then give it the general administration:'
    Dire "  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1$option -Admin YOUR-ADDRESS"
    if ($PlusieursPods) { Dire 'Then the step-by-step demonstration: the same command, with -MultiplePods -Demo.' }
  }
}

function Revenir {
  $etat = Lire-Etat
  # Coupé pendant une copie des données, plus rien n'est en place, mais elles sont là.
  En-Place | Out-Null
  Trancher-Essai
  $enPlace = En-Place
  $chez = Donnees-Chez
  if (-not $etat.actuelle -or -not $etat.avant -or -not ($enPlace -or $chez)) { throw 'No previous version is kept on this PC.' }
  Port-De $etat.avant | Out-Null
  # Avant de rien couper : l'image d'avant doit être dans Docker, ou dans un nœud.
  $sienne = "canevif:$(Etiquette-De (Version-De $etat.avant))"
  Lancer 'docker' @('image', 'inspect', '--format', '{{.Id}}', $sienne) -Tolerer | Out-Null
  if ($LASTEXITCODE -ne 0 -and (Kube @('get', 'nodes', '-o', 'json') -Tolerer) -notmatch "[/`"]$([regex]::Escape($sienne))`"") { throw "The image $sienne is no longer in Docker, nor in the cluster. Nothing changed. To go back to that version, run the canevif-kubernetes.ps1 of its own folder." }
  $change = $chez -eq (Famille-De $etat.actuelle) -and $chez -ne (Famille-De $etat.avant)
  if ($enPlace -and $chez -eq (Famille-En-Place)) {
    # Une base muette ne se sauvegarde pas : entre deux noms, Resservir l'attend, puis demande quoi faire.
    try { Sauvegarder } catch { if (-not $change -or (Compter-Ecritures $chez)) { throw }; Dire "$_"; $enPlace = $false }
  }
  # Le fichier d'une version à l'ancien nom reste celui qu'elle a écrit.
  if ((Famille-De $etat.avant) -eq $nouveauNom) { Ecrire-Installation $etat.avant (Port-De $etat.avant) $etat.actuelle }
  # L'état ne change qu'une fois la version d'avant en service : coupé avant, -Retour reprend le même chemin.
  # Rien ne sert, ou seulement ce qu'un retour coupé a laissé, et les données sont sous l'autre nom : leur base peut être muette.
  $arretee = $change -and (-not $enPlace -or $chez -ne (Famille-En-Place))
  try {
    if ($arretee) { Resservir $etat.actuelle $etat.avant } else { Servir $etat.avant }
  }
  catch {
    $raison = "$_"
    if ($arretDit) { throw }
    if ($podsTouches) { Dire 'The previous version does not start: putting the current one back...'; try { Resservir $etat.avant $etat.actuelle } catch { throw "$_ First error: $raison" } }
    elseif ($arretee) { throw "Canevif is stopped, and nothing is erased. Run this again with -Rollback. $raison" }
    throw "Nothing changed. $raison"
  }
  $etat.actuelle, $etat.avant = $etat.avant, $etat.actuelle
  Ecrire-Etat $etat
  Dire 'Previous version started again, with the current data.'
  Ranger-Espace
  Montrer $etat.actuelle
}

function Desinstaller {
  Bases-Presentes | Out-Null
  if (-not (En-Place) -and -not (Donnees-Chez)) { Dire 'Canevif is not installed in this cluster: nothing to remove.'; return }
  Retirer @($ancienNom, "$ancienNom-postgres", "$ancienNom-postgres-sauvegarde", "$ancienNom-schema", $nouveauNom, "$nouveauNom-postgres", "$nouveauNom-postgres-sauvegarde", "$nouveauNom-schema", 'canevif-reglages', 'canevif-cles')
  Dire 'Canevif is removed from the cluster. Its data and its passwords stay there: running the script again without options uses them.'
}

$verrou = New-Object System.Threading.Mutex $false, 'Local\Canevif-Kubernetes'
$tenu = $false
$contexteAvant = $env:DOCKER_CONTEXT
$code = 0
# Pour -MettreAJour : le dossier de la version à installer, une fois téléchargée et vérifiée, et les options de l'installation en place.
$suivante = ''
$script:optionsSuivantes = @()
$script:absent = $false
try {
  try { $tenu = $verrou.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $tenu = $true }
  if (-not $tenu) { throw 'This script is already running in another window.' }
  Verifier-Cluster
  if ($Retour) { Revenir }
  elseif ($MettreAJour) { $suivante = Chercher-MiseAJour }
  elseif ($Desinstaller) { Desinstaller }
  elseif ($Sauvegarder) {
    if (-not (En-Place)) { throw 'Canevif is not installed in this cluster. Install it first.' }
    Sauvegarder
    Dire '  It stays in the cluster: "Reset Kubernetes Cluster" would erase it together with the database.'
  }
  elseif ($EffacerAncienNom) { Effacer-Espace }
  elseif ($Demonstration) { Demontrer }
  elseif ($Administrateur) {
    if ($Administrateur -notmatch '^[^\s"@]+@[^\s"@]+$') { throw 'Give the e-mail address of the account.' }
    if (-not (En-Place)) { throw 'Canevif is not installed in this cluster. Install it first, then create this account there.' }
    Dire "General administration given to: $(Kube @('-n', $espace, 'exec', "deployment/$(Famille-En-Place)", '-c', (Famille-En-Place), '--', 'node', 'server/manage-accounts.mjs', 'administrator', '--email', $Administrateur, '--add'))"
    Dire 'Reload the page: "General administration" appears in the left column of the home page.'
  } else { Installer }
} catch { [Console]::Error.WriteLine((Sans-Secret "ERROR: $($_.Exception.Message)")); $code = $(if ($script:absent) { 3 } else { 1 }) } # 3 : rien à mettre à jour, voir mise-a-jour.ps1.
finally { $env:DOCKER_CONTEXT = $contexteAvant; if ($tenu) { $verrou.ReleaseMutex() }; $verrou.Dispose() }
if ($suivante -and -not $code) {
  try { Installer-MiseAJour $suivante 'canevif-kubernetes.ps1' $script:optionsSuivantes; $code = $LASTEXITCODE }
  catch { [Console]::Error.WriteLine((Sans-Secret "ERROR: $($_.Exception.Message)")); $code = 1 }
}
exit $code
