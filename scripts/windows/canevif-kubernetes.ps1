<#
Canevif @NUMERO@ sur le Kubernetes de Docker Desktop. Une seconde façon de l'essayer, à côté de canevif.ps1 : ses données sont à part,
et rien de l'installation faite par canevif.ps1 n'est lu ni touché. Depuis le dossier du ZIP :

  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1               installer, ou mettre à jour depuis ce dossier
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -MettreAJour  télécharger la dernière version publiée, et l'installer
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Port 8444    sur un autre port, si 8443 est pris
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Administrateur moi@exemple.fr   confier l'administration générale à ce compte
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Retour       revenir à la version d'avant, et inversement
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Sauvegarder  copier la base dans le volume des sauvegardes du cluster
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -Desinstaller retirer Canevif du cluster en gardant ses données
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -EffacerAncienNom   effacer les volumes laissés par l'ancien nom de l'application, après accord :
                                                                                       plus de retour aux versions qui le portaient

Plusieurs pods, pour voir Canevif continuer quand l'un d'eux tombe. Encore une installation à part, avec ses propres données. Chaque commande
ci-dessus la concerne si l'on y ajoute -PlusieursPods :

  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -PlusieursPods                installer, ou mettre à jour sans coupure
  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1 -PlusieursPods -Demonstration couper un pod, puis tous les remplacer, pas à pas

Avant : Docker Desktop, Settings, Kubernetes, « Enable Kubernetes ». Les données sont dans les volumes de l'espace Kubernetes « canevif »,
ou « canevif-pods » avec -PlusieursPods.
Aucune commande d'ici ne supprime ceux dont Canevif se sert ; « Reset Kubernetes Cluster », dans Docker Desktop, peut les effacer.
#>
[CmdletBinding(DefaultParameterSetName = 'Installer')]
param(
  [Parameter(ParameterSetName = 'Retour', Mandatory = $true)][switch]$Retour,
  # Reconnaît seul une installation à plusieurs pods.
  [Parameter(ParameterSetName = 'MettreAJour', Mandatory = $true)][switch]$MettreAJour,
  [Parameter(ParameterSetName = 'Desinstaller', Mandatory = $true)][switch]$Desinstaller,
  [Parameter(ParameterSetName = 'Sauvegarder', Mandatory = $true)][switch]$Sauvegarder,
  [Parameter(ParameterSetName = 'EffacerAncienNom', Mandatory = $true)][switch]$EffacerAncienNom,
  [Parameter(ParameterSetName = 'Administrateur', Mandatory = $true)][string]$Administrateur,
  [Parameter(ParameterSetName = 'Demonstration', Mandatory = $true)][switch]$Demonstration,
  [Parameter(ParameterSetName = 'Installer')][int]$Port = 8443,
  # Deux ou trois pods sur une même base, dans leur propre espace. Demande environ 3 Go de mémoire libre pour Kubernetes.
  [switch]$PlusieursPods,
  # Un autre cluster que Docker Desktop : le nommer, et le confirmer. Son contexte courant n'est jamais utilisé tel quel.
  [string]$Contexte = 'docker-desktop',
  [switch]$AutreCluster
)

Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'ancien-nom.ps1'))) { Write-Host 'ARRÊT : ancien-nom.ps1 manque. Décompresser de nouveau tout le ZIP.'; exit 1 }
. (Join-Path $PSScriptRoot 'ancien-nom.ps1')
if ($MettreAJour) {
  if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'mise-a-jour.ps1'))) { Write-Host 'ARRÊT : mise-a-jour.ps1 manque. Décompresser de nouveau tout le ZIP.'; exit 1 }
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
$option = if ($PlusieursPods) { ' -PlusieursPods' } else { '' }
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
    if ($essais -eq 1) { Dire "Windows refuse encore l'accès à un fichier qui vient d'être écrit, le plus souvent tenu par l'antivirus. Nouvel essai, pendant $secondes secondes au plus…" }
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
  if ($LASTEXITCODE -ne 0 -and -not $Tolerer) { throw "$programme a échoué : $texte" }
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
    if (-not (Get-Command $programme -ErrorAction SilentlyContinue)) { throw "$programme est introuvable. Installer ou démarrer Docker Desktop, rouvrir PowerShell, puis recommencer." }
  }
  $config = (Lancer 'kubectl' @('config', 'view', '-o', 'json')) | ConvertFrom-Json
  $contextes = @($config.contexts | Where-Object { $_ -and $_.name -eq $Contexte })
  if ($contextes.Count -ne 1) { throw "kubectl ne connaît pas le cluster « $Contexte ». Dans Docker Desktop : Settings, Kubernetes, « Enable Kubernetes », puis recommencer." }
  $serveur = "$(@($config.clusters | Where-Object { $_ -and $_.name -eq $contextes[0].context.cluster }) | ForEach-Object { $_.cluster.server })"
  # Le nom d'un contexte se choisit librement : l'adresse doit aussi être celle de ce PC.
  $local = $serveur -match '^https://(127\.0\.0\.1|localhost|\[::1\]|kubernetes\.docker\.internal)(:\d+)?/?$'
  if (($Contexte -ne 'docker-desktop' -or -not $local) -and -not $AutreCluster) {
    throw "Ce cluster n'est pas celui de Docker Desktop sur ce PC : « $Contexte », $serveur. Rien n'a été fait. Pour y installer Canevif en connaissance de cause, ajouter -Contexte $Contexte -AutreCluster."
  }
  Kube @('get', 'nodes', '-o', 'name') -Tolerer | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Kubernetes ne répond pas. Attendre que Docker Desktop l''annonce prêt, puis recommencer.' }
  # Le même Docker jusqu'au bout, même si une autre fenêtre en change.
  if (-not $env:DOCKER_HOST) { $env:DOCKER_CONTEXT = Lancer 'docker' @('context', 'show') }
  # L'image se charge par docker : lui aussi doit être celui de ce PC.
  $moteur = Lancer 'docker' @('context', 'inspect', '--format', '{{.Endpoints.docker.Host}}')
  if ($moteur -notmatch '^(npipe|unix)://') { throw "Docker mène à un autre ordinateur : $moteur. Rien n'a été fait. Revenir à celui de ce PC, par exemple « docker context use desktop-linux », puis recommencer." }
  $systeme = Kube-Objet @('get', 'namespace', 'kube-system')
  if (-not $systeme -or "$($systeme.metadata.uid)" -notmatch '^[0-9a-f-]{36}$') { throw 'Ce cluster ne dit pas qui il est. Rien n''a été fait.' }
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
    if (-not $lu) { throw "Le fichier $fichierEtat est illisible. Le renommer, puis relancer la même commande : vos données sont ailleurs, dans le cluster." }
    foreach ($nom in @('actuelle', 'avant', 'servi')) {
      $valeur = if ($lu.PSObject.Properties[$nom]) { "$($lu.$nom)" } else { '' }
      if ($valeur -and $valeur -notmatch '^[0-9A-Za-z._-]+$') { throw "Le fichier $fichierEtat est abîmé." }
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
    throw "Windows refuse l'accès à $fichierEtat, le plus souvent tenu par l'antivirus ou par une synchronisation. Vos données sont ailleurs. Attendre quelques minutes, puis relancer la même commande. $($_.Exception.Message)"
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
  if ($liste.Count -lt 2) { throw 'Le dossier du ZIP est incomplet. Le décompresser de nouveau.' }
  foreach ($ligne in $liste) {
    $nom = $ligne.Substring(66)
    if ((Empreinte (Join-Path $PSScriptRoot $nom)) -ne $ligne.Substring(0, 64)) { throw "Le fichier $nom a changé. Télécharger de nouveau le ZIP." }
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
# Écrit par canevif-kubernetes.ps1.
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
  if (-not $etiquettes.Contains("`"org.opencontainers.image.revision`":`"$commit`"")) { throw "L'image chargée n'est pas celle de $commit." }
}
# Kubernetes de Docker Desktop en mode kind : chaque nœud est un conteneur qui a ses propres images.
function Charger-Dans-Noeuds([string]$nomImage) {
  Dire 'Le cluster ne voit pas l''image de ce PC : elle est copiée dans ses nœuds…'
  $sortie = Join-Path $racine 'image.tar'
  Lancer 'docker' @('save', '-o', $sortie, $nomImage) | Out-Null
  try {
    foreach ($noeud in (Kube @('get', 'nodes', '-o', 'name')) -split "`n") {
      $noeud = $noeud.Trim() -replace '^node/', ''
      Lancer 'docker' @('cp', $sortie, "${noeud}:/canevif-image.tar") -Tolerer | Out-Null
      $copie = $LASTEXITCODE -eq 0
      if ($copie) { Lancer 'docker' @('exec', $noeud, 'ctr', '-n', 'k8s.io', 'images', 'import', '/canevif-image.tar') -Tolerer | Out-Null; $copie = $LASTEXITCODE -eq 0 }
      Lancer 'docker' @('exec', $noeud, 'rm', '-f', '/canevif-image.tar') -Tolerer | Out-Null
      if (-not $copie) { throw "Le nœud $noeud n'accepte pas l'image. Dans Docker Desktop, Settings, Kubernetes, choisir « kubeadm », puis recommencer. Ce changement recrée le cluster et efface ce qu'il contient." }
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
  if ((Champ $statut 'failed') -gt 4) { throw "Le schéma de la base n'a pas pu être préparé : les pods n'ont pas changé. $(Kube @('-n', $espace, 'logs', "job/$famille-schema", '--tail=8') -Tolerer)" }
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
      throw "Quelqu'un a demandé l'effacement du volume « $famille-postgres » : il disparaîtra dès que sa base s'arrêtera. Rien n'a été fait, et ne rien arrêter. Copier d'abord les données sur ce PC, avec ces deux commandes : « kubectl --context $Contexte -n $espace exec $pod -c postgres -- pg_dump --format=custom --no-owner --no-privileges --file=/var/lib/pgsql/data/canevif.dump canevif », puis « kubectl --context $Contexte -n $espace cp -c postgres ${pod}:/var/lib/pgsql/data/canevif.dump canevif.dump »."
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
    if ($presents.Count) { throw "Les données d'aujourd'hui sont notées dans le volume « $notee-postgres », qui n'est plus dans l'espace « $espace ». Un autre, « $($presents[0])-postgres », y est, peut-être plus ancien. Rien n'a été fait. Pour l'employer en connaissance de cause : kubectl --context $Contexte annotate namespace $espace canevif/donnees=$($presents[0]) --overwrite" }
    return ''
  }
  if ($presents.Count -eq 1) { return $presents[0] }
  if ($presents.Count) {
    # Sans note, seule la version en place dit laquelle sert.
    $posees = @($presents | Where-Object { Kube-Objet @('-n', $espace, 'get', 'deployment', $_) })
    if ($posees.Count -eq 1) { return $posees[0] }
    throw "Deux bases sont dans l'espace « $espace », et rien ne dit laquelle est celle d'aujourd'hui : « $ancienNom-postgres » et « $nouveauNom-postgres ». Rien n'a été fait. Choisir : kubectl --context $Contexte annotate namespace $espace canevif/donnees=$nouveauNom"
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
    Dire 'ATTENTION : un retour a été coupé pendant que la version d''avant démarrait. Elle a pu servir depuis, et il existe deux jeux de données :'
    Dire "  ANCIENNE : celles d'avant la mise à jour, avec ce qui a été fait depuis ce retour, dans le volume « $essayee-postgres ». Un accès retiré entre la mise à jour et ce retour y marche encore."
    Dire "  NOUVELLE : celles de la mise à jour, jusqu'à ce retour, dans le volume « $laissee-postgres ». Un accès retiré depuis ce retour y marche encore."
    Dire 'Dans le doute, ne rien répondre, et ouvrir Canevif pour regarder. Rien ne sera effacé : l''autre jeu reste dans son volume, ou y est mis de côté dans un dossier « .avant-… ».'
    $choix = Read-Host 'Taper ANCIENNE ou NOUVELLE'
    if ($choix -ceq 'ANCIENNE') {
      # Muette, elle ne se sauvegarderait pas : ni mise à jour ni retour ne passerait plus. Un retrait l'a peut-être seulement arrêtée.
      $version = (Lire-Etat).avant
      if (-not (Kube-Objet @('-n', $espace, 'get', 'statefulset', "$essayee-postgres")) -and $version -and (Famille-De $version) -eq $essayee) { Relancer-Base $version }
      if (-not (Attendre-Base $essayee 4)) { throw "La base « $essayee-postgres » ne répond pas : ses données ne peuvent pas être choisies. Rien n'a changé : attendre et relancer la même commande, ou y répondre NOUVELLE." }
      Noter-Donnees $essayee
    } elseif ($choix -ceq 'NOUVELLE') {
      # Arrêtée avant que la note parte : plus rien ne s'y écrit après la réponse, même si la suite échoue.
      Retirer @($essayee, "$essayee-schema", "$essayee-postgres-sauvegarde", "$essayee-postgres")
      Attendre-Sans-Pod @($essayee, "$essayee-schema", "$essayee-postgres")
    } else { throw 'Rien n''a changé : relancer la même commande pour choisir.' }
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
  if ($journal -match 'x86-64-v3') { throw 'Le processeur de ce cluster est trop ancien pour cette version : PostgreSQL 16.16 demande AVX2 (x86-64-v3 : Intel Core depuis 2013, AMD depuis 2015). La version en place n''a pas été touchée.' }
  throw "PostgreSQL ne se lance pas dans ce cluster$(if ($raison -and $raison -ne '0') { " : $raison" }). La version en place n'a pas été touchée. Vérifier l'accès à Internet, puis recommencer. $journal"
}
# Le volume de la base de $nom est-il entier ? Une copie coupée y laisse une marque, posée avant de rien déplacer. Sans réponse sûre, une erreur.
function Base-Entiere([string]$nom) {
  $volume = "$(Famille-De $nom)-postgres"
  if (-not (Kube-Objet @('-n', $espace, 'get', 'persistentvolumeclaim', $volume))) { return $false }
  $prevus = @((Kube @('apply', '-k', (Dossier-De $nom), '--dry-run=client', '-o', 'json') | ConvertFrom-Json).items)
  $pod = @($prevus | Where-Object { $_.kind -eq 'StatefulSet' })[0].spec.template.spec
  $essai = Jouer-Sur-Volumes "controle-$volume" $pod $pod.containers[0].image 'if [ ! -e /de/.copie-en-cours ] && [ -s /de/userdata/PG_VERSION ] && [ -s /de/userdata/global/pg_control ]; then exit 0; fi; echo volume incomplet; exit 1' $volume ''
  # Le pod raté retiendrait le volume.
  Kube @('-n', $espace, 'delete', 'pod', "controle-$volume", '--ignore-not-found', '--wait=true') | Out-Null
  if ($essai.phase -eq 'Succeeded') { return $true }
  if ($essai.journal -match 'volume incomplet') { return $false }
  throw "Le volume $volume n'a pas pu être contrôlé. $($essai.journal)"
}
# Arrête et retire les programmes de l'autre nom, puis en copie les volumes sous celui de cette version. Les volumes d'avant restent.
function Amener-Donnees([string]$nom, [string]$famille) {
  $autre = if ($famille -eq $ancienNom) { $nouveauNom } else { $ancienNom }
  $chez = Donnees-Chez
  if ($chez -eq $autre) { Dire 'Les données changent de nom : Canevif s''arrête le temps de les copier. Une fois fait, chacun se reconnecte.'; Noter-Donnees $autre }
  elseif (-not (Kube-Objet @('-n', $espace, 'get', 'deployment', $autre))) { return }
  # L'application d'abord : aucune session ne s'ouvre après leur fermeture.
  Retirer @($autre, "$autre-schema", "$autre-postgres-sauvegarde")
  Attendre-Sans-Pod @($autre, "$autre-schema", "$autre-postgres-sauvegarde")
  if ($chez -ne $autre) {
    Retirer @("$autre-postgres")
    Dire "Un changement de version avait été coupé. Les données reprises sont celles du volume « $famille-postgres » ; si l'autre version a répondu un instant, ce qui y a été écrit est dans « $autre-postgres »."
    return
  }
  # Le navigateur garde l'ancien témoin : après un retour, il rouvrirait une session quittée depuis.
  $script:ecritures = ''
  if (Kube-Objet @('-n', $espace, 'get', 'pod', "$autre-postgres-0")) {
    Kube @('-n', $espace, 'exec', "$autre-postgres-0", '-c', 'postgres', '--', 'psql', '--no-psqlrc', '-q', '-v', 'ON_ERROR_STOP=1', 'canevif', '-c', 'DELETE FROM sessions') | Out-Null
    $script:ecritures = Compter-Ecritures $autre
  } elseif (Kube-Objet @('-n', $espace, 'get', 'statefulset', "$autre-postgres")) { throw "PostgreSQL ne répond pas : les sessions n'ont pas pu être fermées. Relancer la même commande dans une minute." }
  # Celle d'arrivée aussi, si un essai manqué l'a laissée en marche : ses fichiers changeraient sous elle.
  Retirer @("$autre-postgres", "$famille-postgres")
  Attendre-Sans-Pod @("$autre-postgres", "$famille-postgres")
  if (-not (Kube-Objet @('-n', $espace, 'get', 'persistentvolumeclaim', "$autre-postgres"))) { throw "Le volume « $autre-postgres », d'où viennent les données, n'est plus là. Rien n'a été copié." }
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
    if ($essai.phase -ne 'Succeeded') { throw "Le volume $source n'a pas pu être copié. $($essai.journal)" }
  }
  Noter-Donnees $famille
  Dire "  Copie faite et comparée. Les volumes d'avant, « $autre-… », restent dans le cluster."
}
function Attendre-Sans-Pod([string[]]$noms) {
  $fin = (Get-Date).AddMinutes(4)
  while ($true) {
    $pods = Kube-Objet @('-n', $espace, 'get', 'pods', '-l', "app.kubernetes.io/name in ($($noms -join ','))")
    if (-not $pods -or -not @($pods.items | Where-Object { $_ -and @('Succeeded', 'Failed') -notcontains (Champ (Champ $_ 'status') 'phase') }).Count) { return }
    if ((Get-Date) -gt $fin) { throw "Des programmes ne s'arrêtent pas : $($noms -join ', ')." }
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
  $relancer = if ($famille -eq $nouveauNom) { " ; sans option, elle relance la version $(Version-De $ratee) sur ces données" } else { '' }
  $retrouver = "Rien n'est effacé : les données d'aujourd'hui sont dans le volume « $famille-postgres ». La même commande avec -Retour essaie de nouveau de revenir$relancer."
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
    if ($ecritures) { Dire 'La base a changé depuis la copie : ce qui y a été écrit est repris.' } else { Dire 'La base a pu changer depuis la copie : ses données sont reprises.' }
    foreach ($essai in 1, 2) {
      try { Servir $bonne; return }
      catch {
        # Seul refus d'avant toute copie (ancien-nom.ps1) : les volumes d'avant sont intacts, et peuvent servir. Après un autre échec, non.
        if ("$_" -notmatch 'arretee proprement') { throw "$_ Rien n'est effacé : les données d'aujourd'hui sont dans le volume « $(Donnees-Chez)-postgres ». Relancer avec -Retour." }
      }
      $sale = $true
      if ($essai -eq 2) { break }
      # Relancée seule, une base coupée net se répare d'elle-même ; elle peut ensuite s'arrêter proprement.
      Dire 'La base s''est mal arrêtée : elle est relancée pour se réparer…'
      Relancer-Base $ratee
      # Autant que la sonde de démarrage de la base : un long journal n'est pas une base perdue.
      $compte = Attendre-Base $famille 10
      if (-not $compte) { break }
    }
  }
  if ($sale -or ($posee -and -not $compte)) {
    if (-not (Base-Entiere $bonne)) { Arreter-La "Canevif est arrêté : la base de la version $(Version-De $ratee) ne peut pas être reprise, et celle d'avant, dans le volume « $avant-postgres », est incomplète, sans doute par une copie coupée. Ce que ce volume contenait est dans son dossier « .avant-… » le plus récent. $retrouver" }
    if ($sale) {
      Dire "ATTENTION : la base de la version qui ne démarre pas s'est mal arrêtée, et ne s'est pas réparée en dix minutes. Ses données ne peuvent pas être reprises."
      if ($compte) { Dire 'Elle a répondu un moment : des données ont pu y être écrites, et manqueraient.' }
    } else { Dire "ATTENTION : la base de la version qui ne démarre pas ne répond plus. On ne peut ni savoir si quelqu'un y a écrit, ni reprendre ses données." }
    Dire "Revenir quand même aux données d'avant la copie : ce qui a été écrit depuis y manquera, et un accès retiré depuis (membre, lien, jeton, mot de passe) y marchera de nouveau."
    Dire "Rien ne sera effacé : ces écritures sont dans le volume « $famille-postgres », et la prochaine mise à jour les y mettra de côté, dans un dossier « .avant-… »."
    if ((Read-Host 'Taper OUI pour revenir ainsi') -cne 'OUI') { Arreter-La "Canevif est arrêté. $retrouver" }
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
      try { Retirer @($avant, "$avant-schema", "$avant-postgres-sauvegarde", "$avant-postgres"); Attendre-Sans-Pod @($avant); Noter-Essai '' } catch { $reste = " Des programmes de cette version peuvent rester : la commande suivante les retirera. $_" }
      throw "Canevif est arrêté : la version $(Version-De $bonne) ne démarre pas non plus. $retrouver Si elle a répondu un instant, ce qui y a été écrit est dans le volume « $avant-postgres ».$reste $raison"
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
        if ($condition -and $condition.type -eq 'PodScheduled' -and $condition.status -eq 'False') { $attente = "$($pod.metadata.name) n'a pas de place dans le cluster : $(Champ $condition 'message')" }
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
      throw "Canevif ne démarre pas. $attente`n$journal"
    }
    Start-Sleep -Seconds 3
  }
}

function Port-De([string]$nom) {
  if ((Get-Content -LiteralPath (Join-Path (Dossier-De $nom) 'kustomization.yaml') -Raw -Encoding UTF8) -match 'https://localhost:(\d+)') { return [int]$Matches[1] }
  throw "Le dossier de la version $nom est abîmé."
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
  if (-not $PlusieursPods) { throw 'La démonstration demande plusieurs pods : ajouter -PlusieursPods.' }
  $etat = Lire-Etat
  if (-not $etat.actuelle -or -not (En-Place)) { throw 'Installer d''abord : la même commande, sans -Demonstration.' }
  $famille = Famille-De $etat.actuelle
  $noms = @(Pods-Prets $famille)
  if ($noms.Count -lt 2) { throw "Il faut deux pods prêts, il y en a $($noms.Count). Attendre une minute, puis recommencer." }
  Dire "$($noms.Count) pods servent la même base : $($noms -join ', ')."
  Dire "1. Ouvrir un même tableau dans deux fenêtres : https://localhost:$(Port-De $etat.actuelle). Écrire dans l'une, lire dans l'autre."
  Read-Host 'Entrée pour arrêter net un pod, sans le prévenir' | Out-Null
  # Le pod qui tient le tableau ouvert : son arrêt se voit de toutes les fenêtres.
  $tient = Kube @('-n', $espace, 'exec', "$famille-postgres-0", '-c', 'postgres', '--', 'psql', '-h', '/run/postgresql', '-d', 'canevif', '-tAc', 'SELECT p.name FROM cv_leases l JOIN cv_pods p ON p.number = l.pod WHERE position(chr(58) in l.subject) = 0 LIMIT 1') -Tolerer
  $noms = @(Pods-Prets $famille)
  $vise = if ($noms -contains $tient) { $tient } else { Dire '   Aucun tableau n''est ouvert : la coupure ne se verra pas.'; $noms[0] }
  Kube @('-n', $espace, 'delete', 'pod', $vise, '--grace-period=0', '--force') | Out-Null
  Dire "2. $vise est arrêté. Continuer d'écrire : la page peut dire qu'elle se reconnecte, le plus souvent moins de dix secondes, puis tout s'enregistre. Rien n'est à recharger."
  Attendre { (Sert $famille) -and @(Pods-Prets $famille).Count -ge $noms.Count } "deployment/$famille"
  Dire "   Un autre a pris sa place : $(@(Pods-Prets $famille) -join ', ')."
  Read-Host 'Entrée pour remplacer tous les pods un par un, comme le fait une mise à jour' | Out-Null
  Kube @('-n', $espace, 'rollout', 'restart', "deployment/$famille") | Out-Null
  Dire '3. Continuer d''écrire. Cela prend deux à trois minutes…'
  Attendre { Sert $famille } "deployment/$famille"
  Dire "   Fini. Tous les pods sont neufs : $(@(Pods-Prets $famille) -join ', ')."
  Dire 'Vérifier que tout ce qui a été écrit est là, une seule fois. Une vraie mise à jour se fait en lançant le script du ZIP suivant avec -PlusieursPods.'
}
function Montrer([string]$nom) {
  $port = Port-De $nom
  for ($i = 0; $i -lt 15; $i++) {
    if (Canevif-Repond $port) {
      Dire "Canevif est prêt : https://localhost:$port"
      Dire 'Le navigateur avertit que le certificat est inconnu : il a été fabriqué sur ce PC. Choisir « Avancé », puis continuer.'
      $ouvertes = @(Adresses-Reseau | Where-Object { Canevif-Repond $port $_ })
      if ($ouvertes.Count) { Dire "ATTENTION : ce port répond aussi sur $($ouvertes -join ', '). D'autres postes du réseau peuvent donc ouvrir Canevif et s'y créer un compte, sauf si le pare-feu Windows les arrête. Sur un réseau partagé, y fermer le port $port." }
      return
    }
    Start-Sleep -Seconds 2
  }
  Dire "Canevif tourne, mais Docker Desktop n'ouvre pas le port $port. L'ouvrir ainsi, et garder cette fenêtre ouverte :"
  Dire "  kubectl --context $Contexte -n $espace port-forward service/$(Famille-De $nom) ${port}:$port"
  Dire "puis aller à https://localhost:$port"
}
# Une copie relue de la base, dans le volume des sauvegardes du cluster. Sans elle, rien ne change.
function Sauvegarder {
  $nom = 'sauvegarde-' + (Get-Date).ToUniversalTime().ToString('yyyyMMdd-HHmmss')
  Dire 'Sauvegarde de la base…'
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
  if (-not $reussie) { throw "La sauvegarde a échoué, rien n'a changé. $journal" }
  Dire "  $journal"
}
# Un Canevif posé autrement, par exemple avec oc, n'est jamais modifié ni retiré d'ici.
function Famille-En-Place { if (Kube-Objet @('-n', $espace, 'get', 'deployment', $ancienNom)) { return $ancienNom } else { return $nouveauNom } }
function En-Place {
  $pose = Kube-Objet @('-n', $espace, 'get', 'deployment', (Famille-En-Place))
  if (-not $pose) { return $false }
  $marques = if ($pose.metadata.PSObject.Properties['annotations']) { $pose.metadata.annotations } else { $null }
  if (-not $marques -or -not $marques.PSObject.Properties['canevif/pose-par'] -or $marques.'canevif/pose-par' -ne 'canevif-kubernetes.ps1') {
    throw "Un Canevif que ce script n'a pas installé est dans l'espace « $espace » de ce cluster. Rien n'a été fait."
  }
  return $true
}

# La version posée dans un espace du cluster, et si elle répond ; rien s'il n'y en a pas. Le paramètre masque $espace, que lisent les fonctions appelées.
function Pose-Dans([string]$espace) {
  if (-not (En-Place)) { return }
  $famille = Famille-En-Place
  $PlusieursPods = $espace -eq 'canevif-pods'
  $images = @((Kube-Objet @('-n', $espace, 'get', 'deployment', $famille)).spec.template.spec.containers | Where-Object { $_.name -eq $famille } | ForEach-Object { $_.image })
  if ("$images" -notmatch '^(docker\.io/(library/)?)?canevif:(recette-([0-9a-f]{7})|\d+\.\d+\.\d+)$') { throw "La version installée dans l'espace « $espace » est inconnue : $images. Rien n'a été fait." }
  return @{ espace = $espace; version = ($Matches[3] -creplace '^recette-', ''); sert = (Sert $famille) }
}
function Chercher-MiseAJour {
  $espaces = if ($PlusieursPods) { @('canevif-pods') } else { @('canevif', 'canevif-pods') }
  $posees = @($espaces | ForEach-Object { Pose-Dans $_ })
  if (-not $posees.Count) { $script:absent = $true; throw 'Canevif n''est pas installé dans ce cluster. L''installer d''abord, sans -MettreAJour.' }
  $choisie = $posees[(Choisir @($posees | ForEach-Object { if ($_.espace -eq 'canevif-pods') { "Kubernetes à plusieurs pods, $($_.version)" } else { "Kubernetes à un pod, $($_.version)" } }))]
  if ($choisie.espace -eq 'canevif-pods') { $script:optionsSuivantes += '-PlusieursPods' }
  if ($Contexte -ne 'docker-desktop') { $script:optionsSuivantes += @('-Contexte', $Contexte) }
  if ($AutreCluster) { $script:optionsSuivantes += '-AutreCluster' }
  return (Preparer-MiseAJour $choisie.version $choisie.sert)
}

function Installer {
  if ($Port -lt 1024 -or $Port -gt 65535) { throw 'Le port doit être compris entre 1024 et 65535.' }
  $fichiers = Verifier-Fichiers
  $etat = Lire-Etat
  En-Place | Out-Null
  Trancher-Essai
  $enPlace = En-Place
  # Une version a servi ici, et ses données ne sont plus dans le cluster : l'espace a été effacé, ou le cluster refait.
  $lieu = Kube-Objet @('get', 'namespace', $espace)
  $notee = $lieu -and $lieu.metadata.PSObject.Properties['annotations'] -and $lieu.metadata.annotations -and $lieu.metadata.annotations.PSObject.Properties['canevif/donnees']
  if (($etat.servi -or $notee) -and -not (Donnees-Chez)) {
    Dire "ATTENTION : Canevif a déjà servi dans ce cluster, mais ses données n'y sont plus : l'espace « $espace » ou ses volumes ont été effacés, sauvegardes comprises. Continuer part d'une base VIDE."
    if ("$(Read-Host 'Taper OUI pour installer sur une base vide')".Trim() -cne 'OUI') { throw 'Rien n''a été changé.' }
    $etat.servi = ''
  }
  $choisi = $Port
  if (-not $portDonne -and $etat.actuelle) { $choisi = Port-De $etat.actuelle }
  $service = Kube-Objet @('-n', $espace, 'get', 'service', (Famille-En-Place))
  # Le dossier de ce PC a pu disparaître : le cluster dit encore le port.
  if (-not $portDonne -and -not $etat.actuelle -and $enPlace -and $service) { $choisi = [int]$service.spec.ports[0].port }
  if (-not ($service -and $service.spec.ports[0].port -eq $choisi) -and (Port-Pris $choisi)) {
    throw "Le port $choisi est déjà pris, sans doute par l'installation de canevif.ps1. Rien n'a été fait. Choisir un autre port : ajouter -Port $($choisi + 1)."
  }
  New-Item -ItemType Directory -Force -Path $racine | Out-Null
  Dire 'Vérification et chargement de Canevif…'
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
      Dire 'ATTENTION : la base ne répond pas. Rien ne dit si elle a déjà servi, et elle ne peut pas être sauvegardée. Si c''est une première installation coupée, continuer la termine.'
      if ("$(Read-Host 'Taper OUI pour continuer sans sauvegarde')".Trim() -cne 'OUI') { throw 'Rien n''a été changé.' }
    }
  }
  # Une première installation coupée n'a encore ni base ni données : la reprendre, sans attendre une sauvegarde impossible.
  if ($enPlace -and (Donnees-Chez) -eq (Famille-En-Place) -and ($etat.servi -or -not $etat.actuelle)) { Sauvegarder }
  elseif (-not $etat.actuelle) { Dire 'Ce Canevif a ses propres données et part d''une base vide. Les autres installations de ce PC gardent les leurs.' }
  Dire 'Préparation de PostgreSQL. La première fois, son image se télécharge…'
  Verifier-Processeur $nom
  Dire 'Installation : cela peut prendre quelques minutes…'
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
    if ($podsTouches) { Dire 'Cette version ne démarre pas : retour à celle d''avant…'; try { Resservir $nom $quittee } catch { throw "$_ Au départ : $raison" } }
    $etat.actuelle = $quittee; $etat.avant = $plusAvant
    Ecrire-Etat $etat
    throw "La version d'avant sert de nouveau, avec ses données. $raison"
  }
  Ranger-Espace
  if ($plusAvant -ne $etat.avant) { Oublier-Image $etat $plusAvant }
  Montrer $nom
  if (-not $enPlace) {
    Dire 'Y créer votre compte, puis lui confier l''administration générale :'
    Dire "  powershell -ExecutionPolicy Bypass -File .\canevif-kubernetes.ps1$option -Administrateur VOTRE-ADRESSE"
    if ($PlusieursPods) { Dire 'Puis la démonstration pas à pas : la même commande, avec -PlusieursPods -Demonstration.' }
  }
}

function Revenir {
  $etat = Lire-Etat
  # Coupé pendant une copie des données, plus rien n'est en place, mais elles sont là.
  En-Place | Out-Null
  Trancher-Essai
  $enPlace = En-Place
  $chez = Donnees-Chez
  if (-not $etat.actuelle -or -not $etat.avant -or -not ($enPlace -or $chez)) { throw 'Aucune version d''avant n''est gardée sur ce PC.' }
  Port-De $etat.avant | Out-Null
  # Avant de rien couper : l'image d'avant doit être dans Docker, ou dans un nœud.
  $sienne = "canevif:$(Etiquette-De (Version-De $etat.avant))"
  Lancer 'docker' @('image', 'inspect', '--format', '{{.Id}}', $sienne) -Tolerer | Out-Null
  if ($LASTEXITCODE -ne 0 -and (Kube @('get', 'nodes', '-o', 'json') -Tolerer) -notmatch "[/`"]$([regex]::Escape($sienne))`"") { throw "L'image $sienne n'est plus ni dans Docker, ni dans le cluster. Rien n'a changé. Pour revenir à cette version, lancer le canevif-kubernetes.ps1 de son propre dossier." }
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
    if ($podsTouches) { Dire 'La version d''avant ne démarre pas : celle d''aujourd''hui est remise…'; try { Resservir $etat.avant $etat.actuelle } catch { throw "$_ Au départ : $raison" } }
    elseif ($arretee) { throw "Canevif est arrêté, et rien n'est effacé. Relancer avec -Retour. $raison" }
    throw "Rien n'a changé. $raison"
  }
  $etat.actuelle, $etat.avant = $etat.avant, $etat.actuelle
  Ecrire-Etat $etat
  Dire 'Version d''avant relancée, avec les données d''aujourd''hui.'
  Ranger-Espace
  Montrer $etat.actuelle
}

function Desinstaller {
  Bases-Presentes | Out-Null
  if (-not (En-Place) -and -not (Donnees-Chez)) { Dire 'Canevif n''est pas installé dans ce cluster : rien à retirer.'; return }
  Retirer @($ancienNom, "$ancienNom-postgres", "$ancienNom-postgres-sauvegarde", "$ancienNom-schema", $nouveauNom, "$nouveauNom-postgres", "$nouveauNom-postgres-sauvegarde", "$nouveauNom-schema", 'canevif-reglages', 'canevif-cles')
  Dire 'Canevif est retiré du cluster. Ses données et ses mots de passe y restent : relancer le script sans option les reprend.'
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
  if (-not $tenu) { throw 'Ce script tourne déjà dans une autre fenêtre.' }
  Verifier-Cluster
  if ($Retour) { Revenir }
  elseif ($MettreAJour) { $suivante = Chercher-MiseAJour }
  elseif ($Desinstaller) { Desinstaller }
  elseif ($Sauvegarder) {
    if (-not (En-Place)) { throw 'Canevif n''est pas installé dans ce cluster. L''installer d''abord.' }
    Sauvegarder
    Dire '  Elle reste dans le cluster : « Reset Kubernetes Cluster » l''effacerait avec la base.'
  }
  elseif ($EffacerAncienNom) { Effacer-Espace }
  elseif ($Demonstration) { Demontrer }
  elseif ($Administrateur) {
    if ($Administrateur -notmatch '^[^\s"@]+@[^\s"@]+$') { throw 'Donner l''adresse e-mail du compte.' }
    if (-not (En-Place)) { throw 'Canevif n''est pas installé dans ce cluster. L''installer d''abord, puis y créer ce compte.' }
    Dire "Administration générale confiée à : $(Kube @('-n', $espace, 'exec', "deployment/$(Famille-En-Place)", '-c', (Famille-En-Place), '--', 'node', 'server/manage-accounts.mjs', 'administrator', '--email', $Administrateur, '--add'))"
    Dire 'Recharger la page : « Administration générale » apparaît dans la colonne de gauche de l''accueil.'
  } else { Installer }
} catch { [Console]::Error.WriteLine((Sans-Secret "ERREUR : $($_.Exception.Message)")); $code = $(if ($script:absent) { 3 } else { 1 }) } # 3 : rien à mettre à jour, voir mise-a-jour.ps1.
finally { $env:DOCKER_CONTEXT = $contexteAvant; if ($tenu) { $verrou.ReleaseMutex() }; $verrou.Dispose() }
if ($suivante -and -not $code) {
  try { Installer-MiseAJour $suivante 'canevif-kubernetes.ps1' $script:optionsSuivantes; $code = $LASTEXITCODE }
  catch { [Console]::Error.WriteLine((Sans-Secret "ERREUR : $($_.Exception.Message)")); $code = 1 }
}
exit $code
