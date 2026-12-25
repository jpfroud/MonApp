# Met Canevif à jour depuis les préversions publiées de ce dépôt (lot 77). Lu par canevif.ps1 et canevif-kubernetes.ps1 pour -MettreAJour.
# Lancé seul, par la commande à coller du guide, il reconnaît ce qui est installé sur ce PC et relance le bon script.
# Rien n'est lancé avant que la somme publiée du ZIP soit vérifiée. Aucun réglage ne change ni le dépôt, ni les hôtes.
$depot = 'jpfroud/MonApp'
$hoteApi = 'https://api.github.com'
$hoteSite = 'https://github.com'
# GitHub sert ses fichiers depuis un sous-domaine de githubusercontent.com. Aucune redirection ne mène ailleurs, ni hors de HTTPS.
$hotesPermis = '^https://(api\.github\.com|github\.com|[a-z0-9-]+\.githubusercontent\.com)/'
# Dans la page des seules versions contrôlées : scripts/agent/bouton/preparer.mjs. Sans elle, une version n'est jamais prise.
$marqueControlee = '<!-- canevif:controlee -->'

# Sans Invoke-WebRequest : celui de Windows PowerShell 5.1 suivrait une redirection hors de HTTPS.
function Telecharger([string]$adresse, [string]$fichier) {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  for ($saut = 0; $saut -lt 6; $saut++) {
    if ($adresse -cnotmatch $hotesPermis) { throw "Adresse refusée : $adresse. Rien n'a été installé." }
    $reponse = $null; $entree = $null; $sortie = $null
    try {
      $demande = [Net.WebRequest]::Create($adresse)
      $demande.AllowAutoRedirect = $false
      $demande.UserAgent = 'Canevif'
      $demande.Timeout = 30000
      $demande.ReadWriteTimeout = 60000
      if ($demande.Proxy) { $demande.Proxy.Credentials = [Net.CredentialCache]::DefaultCredentials }
      $reponse = $demande.GetResponse()
      if ([int]$reponse.StatusCode -ge 300) {
        $adresse = (New-Object System.Uri (New-Object System.Uri $adresse), "$($reponse.Headers['Location'])").AbsoluteUri
        continue
      }
      $entree = $reponse.GetResponseStream()
      $sortie = [IO.File]::Create($fichier)
      $entree.CopyTo($sortie)
      if ($reponse.ContentLength -ge 0 -and $sortie.Length -ne $reponse.ContentLength) { throw 'le fichier est arrivé incomplet' }
      return
    } catch {
      $raison = $_.Exception
      while ($raison.InnerException) { $raison = $raison.InnerException }
      throw "Téléchargement impossible depuis $adresse : $($raison.Message). Rien n'a été installé. Vérifier l'accès à Internet et la place sur le disque, puis recommencer."
    } finally { foreach ($flux in @($sortie, $entree, $reponse)) { if ($flux) { $flux.Dispose() } } }
  }
  throw "Trop de redirections depuis GitHub. Rien n'a été installé."
}
function Somme-De([string]$chemin) {
  $calcul = [System.Security.Cryptography.SHA256]::Create()
  $flux = [IO.File]::OpenRead($chemin)
  try { return [BitConverter]::ToString($calcul.ComputeHash($flux)).Replace('-', '').ToLowerInvariant() } finally { $flux.Dispose(); $calcul.Dispose() }
}

function Lire-Json([string]$adresse) {
  $fichier = [IO.Path]::GetTempFileName()
  try {
    Telecharger $adresse $fichier
    try { return ([IO.File]::ReadAllText($fichier) | ConvertFrom-Json) } catch { throw "La réponse de GitHub est illisible. Rien n'a été installé." }
  } finally { Remove-Item -LiteralPath $fichier -Force -ErrorAction SilentlyContinue }
}
# La dernière préversion contrôlée mise en ligne. GitHub ne les donne pas dans l'ordre des dates.
function Derniere-Preversion {
  $trouvees = @()
  for ($page = 1; $page -le 50; $page++) {
    $lues = @(Lire-Json "$hoteApi/repos/$depot/releases?per_page=30&page=$page" | ForEach-Object { $_ })
    foreach ($une in $lues) {
      if ($une.draft -or "$($une.tag_name)" -cnotmatch '^recette-canevif-([0-9a-f]{7})$') { continue }
      $court = $Matches[1]
      if ("$($une.body)".Contains($marqueControlee)) { $trouvees += New-Object PSObject -Property @{ version = $court; date = ([datetime]$une.published_at).ToUniversalTime() } }
    }
    if ($lues.Count -lt 30) { break }
  }
  return @($trouvees | Sort-Object -Property date -Descending | Select-Object -First 1)
}

# Le dossier contient-il exactement ce que dit le ZIP vérifié ? Ce que la personne y a ajouté, comme cle-ia.txt, ne compte pas.
function Dossier-Conforme([string]$zip, [string]$dossier) {
  $archive = [IO.Compression.ZipFile]::OpenRead($zip)
  $calcul = [System.Security.Cryptography.SHA256]::Create()
  try {
    foreach ($piece in $archive.Entries) {
      if ($piece.FullName.EndsWith('/')) { continue }
      $chemin = Join-Path $dossier $piece.FullName
      if (-not (Test-Path -LiteralPath $chemin -PathType Leaf)) { return $false }
      $flux = $piece.Open()
      try { $attendue = [BitConverter]::ToString($calcul.ComputeHash($flux)).Replace('-', '').ToLowerInvariant() } finally { $flux.Dispose() }
      if ((Somme-De $chemin) -ne $attendue) { return $false }
    }
    return $true
  } finally { $calcul.Dispose(); $archive.Dispose() }
}

# Télécharge une version à côté du dossier d'aujourd'hui, vérifie sa somme, la décompresse. Rend son dossier.
function Recuperer-Version([string]$nouvelle) {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $lieu = Split-Path -Parent $PSScriptRoot
  if (-not $lieu) { $lieu = $PSScriptRoot }
  $nom = "canevif-essai-$nouvelle.zip"
  $zip = Join-Path $lieu $nom
  $source = "$hoteSite/$depot/releases/download/recette-canevif-$nouvelle"
  $sommes = [IO.Path]::GetTempFileName()
  try {
    Telecharger "$source/SHA256-TELECHARGEMENTS.txt" $sommes
    $lignes = @([IO.File]::ReadAllLines($sommes) | Where-Object { $_ -cmatch "^[0-9a-f]{64}  $([regex]::Escape($nom))`$" })
  } finally { Remove-Item -LiteralPath $sommes -Force -ErrorAction SilentlyContinue }
  if ($lignes.Count -ne 1) { throw "La somme de $nom n'est pas publiée. Rien n'a été installé." }
  $attendue = $lignes[0].Substring(0, 64)
  # Un ZIP déjà là sert s'il est le bon ; sinon il reste tel quel.
  $recu = ''
  try {
    if (-not (Test-Path -LiteralPath $zip -PathType Leaf) -or (Somme-De $zip) -ne $attendue) {
      Dire "Téléchargement de Canevif $nouvelle, quelques centaines de Mo…"
      $recu = Join-Path $lieu "$nom.$([Guid]::NewGuid().ToString('N')).partiel"
      $zip = $recu
      Telecharger "$source/$nom" $zip
      if ((Somme-De $zip) -ne $attendue) { throw "Le ZIP reçu n'est pas celui qui a été publié : sa somme diffère. Il est effacé, rien n'a été installé. Recommencer ; si cela se reproduit, ne pas l'installer." }
    }
    # Un dossier du même nom peut être incomplet, ou contenir des fichiers de la personne : il n'est ni complété, ni effacé.
    $base = Join-Path $lieu "canevif-$nouvelle"
    $dossier = $base
    for ($rang = 2; Test-Path -LiteralPath $dossier; $rang++) {
      if (Dossier-Conforme $zip $dossier) { return $dossier }
      $dossier = "$base-$rang"
    }
    Dire 'Décompression…'
    $essai = "$dossier.neuf-$PID"
    try {
      [IO.Compression.ZipFile]::ExtractToDirectory($zip, $essai)
      [IO.Directory]::Move($essai, $dossier)
    } finally { if (Test-Path -LiteralPath $essai) { Remove-Item -LiteralPath $essai -Recurse -Force -ErrorAction SilentlyContinue } }
    return $dossier
  } finally { if ($recu) { Remove-Item -LiteralPath $recu -Force -ErrorAction SilentlyContinue } }
}

# Rend le dossier de la version à installer, ou rien si Canevif est à jour. $installee : la version en place. $sert : elle est entière et répond.
function Preparer-MiseAJour([string]$installee, [bool]$sert) {
  Dire 'Recherche de la dernière préversion publiée…'
  $derniere = @(Derniere-Preversion)[0]
  if (-not $derniere) { throw 'Aucune préversion contrôlée n''est publiée. Rien n''a été installé.' }
  if ($installee -eq $derniere.version) {
    if ($sert) { Dire "Canevif est déjà à jour : $installee, publiée le $($derniere.date.ToString('dd/MM/yyyy'))."; return }
  } else {
    # L'ordre vient de l'histoire du dépôt : une version plus ancienne peut être mise en ligne après une plus récente.
    $lien = "$((Lire-Json "$hoteApi/repos/$depot/compare/$installee...$($derniere.version)?per_page=1&page=2").status)"
    if ($lien -ceq 'behind') { Dire "Canevif $installee est plus récente que la dernière préversion contrôlée, $($derniere.version). Rien n'a changé."; return }
    if ($lien -cne 'ahead') { throw "Impossible de savoir si $($derniere.version) est plus récente que la version installée, $installee. Rien n'a été installé." }
    Dire "Canevif $installee est installée ; $($derniere.version) est publiée."
  }
  if ($version -eq $derniere.version) { return $PSScriptRoot }
  return (Recuperer-Version $derniere.version)
}

# Dans un autre PowerShell, le même que celui-ci : le script de la nouvelle version tient alors son propre verrou.
function Lancer-Script([string]$chemin, [string[]]$options) {
  if (-not (Test-Path -LiteralPath $chemin -PathType Leaf)) { throw "$chemin manque." }
  $programme = (Get-Process -Id $PID).Path
  if ("$programme" -notmatch '(^|[\\/])(powershell|pwsh)(\.exe)?$') { $programme = 'powershell' }
  # Sans capture : ses questions et ses messages vont droit à l'écran.
  & $programme -NoProfile -ExecutionPolicy Bypass -File $chemin @options
}
function Installer-MiseAJour([string]$dossier, [string]$nomScript, [string[]]$options) {
  Dire "Installation depuis $dossier"
  Lancer-Script (Join-Path $dossier $nomScript) $options
  if ($LASTEXITCODE -ne 0) { Dire "Pour recommencer sans télécharger de nouveau : $nomScript, dans ce même dossier, sans -MettreAJour$(if ($options) { " et avec $($options -join ' ')" })." }
}
# Pose la question seulement s'il y a plusieurs réponses. Rend le rang, à partir de 0.
function Choisir([string[]]$choix) {
  if ($choix.Count -eq 1) { return 0 }
  Dire 'Plusieurs installations de Canevif sont sur ce PC. Laquelle mettre à jour ?'
  for ($i = 0; $i -lt $choix.Count; $i++) { Dire "  $($i + 1). $($choix[$i])" }
  $reponse = "$(Read-Host 'Numéro')".Trim()
  if ($reponse -notmatch '^[1-9]$' -or [int]$reponse -gt $choix.Count) { throw 'Aucune installation choisie. Rien n''a été fait.' }
  return [int]$reponse - 1
}

# Lu par un des deux scripts : la suite est à lui.
if ($MyInvocation.InvocationName -eq '.') { return }
Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
function Dire([string]$texte) { Write-Host $texte }
try {
  $profil = [Environment]::GetFolderPath('LocalApplicationData', 'Create')
  $installations = @()
  if (Test-Path -LiteralPath (Join-Path (Join-Path $profil 'Canevif') 'etat.json')) { $installations += New-Object PSObject -Property @{ nom = 'Avec Docker'; script = 'canevif.ps1' } }
  $clusters = Join-Path $profil 'Canevif-Kubernetes'
  if ((Test-Path -LiteralPath $clusters) -and @(Get-ChildItem -LiteralPath $clusters -Recurse -Filter 'etat.json').Count) { $installations += New-Object PSObject -Property @{ nom = 'Avec Kubernetes'; script = 'canevif-kubernetes.ps1' } }
  if (-not $installations.Count) { throw "Canevif n'est pas installé sur ce PC. Pour l'installer : GUIDE-ESSAI-BASCULE.md, dans $PSScriptRoot." }
  $choisie = $installations[(Choisir @($installations | ForEach-Object { $_.nom }))]
  Lancer-Script (Join-Path $PSScriptRoot $choisie.script) @('-MettreAJour')
  exit $LASTEXITCODE
} catch { Dire "ARRÊT : $($_.Exception.Message)"; exit 1 }
