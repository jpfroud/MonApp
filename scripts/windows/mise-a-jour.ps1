# Met Canevif à jour depuis les versions publiées de ce dépôt. Lu par canevif.ps1 et canevif-kubernetes.ps1 pour -MettreAJour.
# Lancé seul, par installer.ps1, il reconnaît ce qui est installé sur ce PC et relance le bon script. Sans Canevif, il propose de l'installer.
# Rien n'est lancé avant que la somme publiée du ZIP soit vérifiée. Aucun réglage ne change ni le dépôt, ni les hôtes.
$depot = 'jpfroud/canevif'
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
    if ($adresse -cnotmatch $hotesPermis) { throw "Address refused: $adresse. Nothing was installed." }
    $reponse = $null; $entree = $null; $sortie = $null
    try {
      $demande = [Net.WebRequest]::Create($adresse)
      $demande.AllowAutoRedirect = $false
      $demande.UserAgent = 'Canevif'
      $demande.Timeout = 30000
      $demande.ReadWriteTimeout = 60000
      # Un proxy donné avec son propre compte le garde.
      if ($demande.Proxy -and -not $demande.Proxy.Credentials) { $demande.Proxy.Credentials = [Net.CredentialCache]::DefaultCredentials }
      $reponse = $demande.GetResponse()
      if ([int]$reponse.StatusCode -ge 300) {
        $adresse = (New-Object System.Uri (New-Object System.Uri $adresse), "$($reponse.Headers['Location'])").AbsoluteUri
        continue
      }
      $entree = $reponse.GetResponseStream()
      $sortie = [IO.File]::Create($fichier)
      $entree.CopyTo($sortie)
      if ($reponse.ContentLength -ge 0 -and $sortie.Length -ne $reponse.ContentLength) { throw 'the file arrived incomplete' }
      return
    } catch {
      $raison = $_.Exception
      while ($raison.InnerException) { $raison = $raison.InnerException }
      throw "Cannot download from ${adresse}: $($raison.Message). Nothing was installed. Check your Internet access and the disk space, then try again."
    } finally { foreach ($flux in @($sortie, $entree, $reponse)) { if ($flux) { $flux.Dispose() } } }
  }
  throw "Too many redirects from GitHub. Nothing was installed."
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
    try { return ([IO.File]::ReadAllText($fichier) | ConvertFrom-Json) } catch { throw "GitHub's answer cannot be read. Nothing was installed." }
  } finally { Remove-Item -LiteralPath $fichier -Force -ErrorAction SilentlyContinue }
}
# L'ordre des versions est celui de leurs numéros. Avant la 1.0.0, une version portait les sept premiers caractères de son commit.
function Rang-De([string]$numero) {
  if ($numero -cmatch '^\d{1,6}\.\d{1,6}\.\d{1,6}$') { return [version]$numero }
  if ($numero -cmatch '^[0-9a-f]{7}$') { return [version]'0.0.0' }
  throw "The installed version is unknown: $numero. Nothing was installed."
}
# La plus récente des versions contrôlées mises en ligne. Une préversion ou une page sans la marque n'est jamais prise.
function Derniere-Version {
  $trouvees = @()
  for ($page = 1; $page -le 50; $page++) {
    $lues = @(Lire-Json "$hoteApi/repos/$depot/releases?per_page=30&page=$page" | ForEach-Object { $_ })
    foreach ($une in $lues) {
      if ($une.draft -or $une.prerelease -or "$($une.tag_name)" -cnotmatch '^v(\d{1,6}\.\d{1,6}\.\d{1,6})$') { continue }
      $numero = $Matches[1]
      if ("$($une.body)".Contains($marqueControlee)) { $trouvees += New-Object PSObject -Property @{ version = $numero; rang = (Rang-De $numero); date = ([datetime]$une.published_at).ToUniversalTime() } }
    }
    if ($lues.Count -lt 30) { break }
  }
  return @($trouvees | Sort-Object -Property rang -Descending | Select-Object -First 1)
}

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

# Une fenêtre fermée pendant une mise à jour laisse un ZIP ou un dossier provisoire. Celui dont un processus se sert encore reste.
function Retirer-Restes([string]$lieu) {
  foreach ($reste in @(Get-ChildItem -LiteralPath $lieu | Where-Object { $_.Name -cmatch '^canevif-\d+\.\d+\.\d+(\.zip\.[0-9a-f]{32}\.partiel|(-\d+)?\.neuf-(?<qui>\d+))$' })) {
    $null = $reste.Name -cmatch '\.neuf-(?<qui>\d+)$'
    if ($reste.PSIsContainer) { if ([int]$Matches['qui'] -ne $PID -and (Get-Process -Id ([int]$Matches['qui']) -ErrorAction SilentlyContinue)) { continue } }
    else { try { [IO.File]::Open($reste.FullName, 'Open', 'ReadWrite', 'None').Dispose() } catch { continue } }
    Remove-Item -LiteralPath $reste.FullName -Recurse -Force -ErrorAction SilentlyContinue
  }
}

# Sans ExtractToDirectory : celui de Windows PowerShell 5.1 rouvre chaque fichier pour sa date, ce qu'un antivirus peut refuser.
function Decompresser([string]$zip, [string]$vers) {
  # Le dossier d'abord : Windows peut écrire autrement un chemin court (NOM~1) selon qu'il existe ou non.
  $vers = [IO.Directory]::CreateDirectory($vers).FullName
  $vers = [IO.Path]::GetFullPath($vers)
  $racine = $vers.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
  $archive = Insister { [IO.Compression.ZipFile]::OpenRead($zip) }
  try {
    foreach ($piece in $archive.Entries) {
      $cible = [IO.Path]::GetFullPath((Join-Path $vers $piece.FullName))
      if (-not $cible.StartsWith($racine, [StringComparison]::Ordinal)) { throw "The ZIP names a file outside its own folder. Nothing was installed." }
      if ($piece.FullName.EndsWith('/')) { [IO.Directory]::CreateDirectory($cible) | Out-Null; continue }
      [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($cible)) | Out-Null
      $entree = $piece.Open()
      try { $sortie = [IO.File]::Open($cible, 'CreateNew', 'Write', 'None'); try { $entree.CopyTo($sortie) } finally { $sortie.Dispose() } } finally { $entree.Dispose() }
    }
  } finally { $archive.Dispose() }
}
# Un seul programme remplit un dossier : le second ne peut pas y créer .en-cours, et n'y efface rien. Ce fichier part avec celui qui le tient.
function Remplir-Dossier([string]$zip, [string]$dossier) {
  if (Test-Path -LiteralPath $dossier) { throw "Another window has just created the folder $dossier. Nothing was installed. Let it finish, then run the same command again." }
  [IO.Directory]::CreateDirectory($dossier) | Out-Null
  $tenu = New-Object System.IO.FileStream (Join-Path $dossier '.en-cours'), ([IO.FileMode]::CreateNew), ([IO.FileAccess]::Write), ([IO.FileShare]::None), 1, ([IO.FileOptions]::DeleteOnClose)
  $entier = $false; $mien = $false
  try {
    # Une autre fenêtre a pu poser son dossier entier juste avant : il est à elle.
    $mien = @(Get-ChildItem -LiteralPath $dossier -Force).Count -eq 1
    if (-not $mien) { throw "Another window has just created the folder $dossier. Nothing was installed. Let it finish, then run the same command again." }
    Decompresser $zip $dossier
    if (-not (Insister { Dossier-Conforme $zip $dossier })) { throw "The folder $dossier does not match the ZIP. Nothing was installed. Try again." }
    $entier = $true
  } finally {
    $tenu.Dispose()
    if ($mien -and -not $entier) { Remove-Item -LiteralPath $dossier -Recurse -Force -ErrorAction SilentlyContinue }
  }
}

# Télécharge une version à côté du dossier d'aujourd'hui, vérifie sa somme, la décompresse. Rend son dossier.
function Recuperer-Version([string]$nouvelle) {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $lieu = Split-Path -Parent $PSScriptRoot
  if (-not $lieu) { $lieu = $PSScriptRoot }
  Retirer-Restes $lieu
  $nom = "canevif-$nouvelle.zip"
  $zip = Join-Path $lieu $nom
  $source = "$hoteSite/$depot/releases/download/v$nouvelle"
  $sommes = [IO.Path]::GetTempFileName()
  try {
    Telecharger "$source/SHA256SUMS.txt" $sommes
    $lignes = @([IO.File]::ReadAllLines($sommes) | Where-Object { $_ -cmatch "^[0-9a-f]{64}  $([regex]::Escape($nom))`$" })
  } finally { Remove-Item -LiteralPath $sommes -Force -ErrorAction SilentlyContinue }
  if ($lignes.Count -ne 1) { throw "The checksum of $nom is not published. Nothing was installed." }
  $attendue = $lignes[0].Substring(0, 64)
  # Un ZIP déjà là sert s'il est le bon ; sinon il reste tel quel.
  $recu = ''
  try {
    if (-not (Test-Path -LiteralPath $zip -PathType Leaf) -or (Insister { Somme-De $zip }) -ne $attendue) {
      Dire "Downloading Canevif $nouvelle, a few hundred MB..."
      $recu = Join-Path $lieu "$nom.$([Guid]::NewGuid().ToString('N')).partiel"
      $zip = $recu
      Telecharger "$source/$nom" $zip
      if ((Insister { Somme-De $zip }) -ne $attendue) { throw "The ZIP received is not the one that was published: its checksum differs. It was erased, and nothing was installed. Try again; if this happens again, do not install it." }
    }
    # Un dossier du même nom peut être incomplet, ou contenir des fichiers de la personne : il n'est ni complété, ni effacé.
    $base = Join-Path $lieu "canevif-$nouvelle"
    $dossier = $base
    for ($rang = 2; Test-Path -LiteralPath $dossier; $rang++) {
      # Une autre fenêtre peut être en train de le remplir : il n'est alors pas pris.
      try { if (Dossier-Conforme $zip $dossier) { return $dossier } } catch { if (-not (Acces-Refuse $_)) { throw } }
      $dossier = "$base-$rang"
    }
    Dire 'Unpacking...'
    $essai = "$dossier.neuf-$PID"
    try {
      # Un reste de cette même fenêtre, encore tenu : ne rien y mêler.
      if (Test-Path -LiteralPath $essai) { Remplir-Dossier $zip $dossier; return $dossier }
      Decompresser $zip $essai
      try { Insister { [IO.Directory]::Move($essai, $dossier) } }
      catch {
        if (-not (Acces-Refuse $_) -and -not (Test-Path -LiteralPath $dossier)) { throw }
        # Le refus dure : décompresser droit dans le dossier final, sans rien à renommer. Coupé, il n'est pas conforme au ZIP : la fois suivante l'écarte.
        Dire 'Unpacking straight into the final folder...'
        Remove-Item -LiteralPath $essai -Recurse -Force -ErrorAction SilentlyContinue
        Remplir-Dossier $zip $dossier
      }
    } catch {
      if (Acces-Refuse $_) { throw "Windows refuses access to the folder $lieu, or to a file held by another program, often the antivirus. Nothing was installed. Wait a few minutes, then run the same command again; if it keeps failing, restart the PC first. $($_.Exception.Message)" }
      throw
    } finally { if (Test-Path -LiteralPath $essai) { Remove-Item -LiteralPath $essai -Recurse -Force -ErrorAction SilentlyContinue } }
    return $dossier
  } finally { if ($recu) { Remove-Item -LiteralPath $recu -Force -ErrorAction SilentlyContinue } }
}

# Rend le dossier de la version à installer, ou rien si Canevif est à jour. $installee : la version en place. $sert : elle est entière et répond.
function Preparer-MiseAJour([string]$installee, [bool]$sert) {
  Dire 'Looking for the latest published version...'
  $enPlace = Rang-De $installee
  try { $derniere = @(Derniere-Version)[0] }
  catch {
    # La ligne à coller vient de télécharger et de vérifier ce dossier : une liste des versions refusée par un proxy ne l'arrête pas.
    if ((Rang-De $version) -le $enPlace) { throw }
    Dire "The list of versions cannot be read; installing Canevif $version, already downloaded and checked. $($_.Exception.Message)"
    return $PSScriptRoot
  }
  if (-not $derniere) { throw 'No checked version is published. Nothing was installed.' }
  if ($installee -eq $derniere.version) {
    if ($sert) { Dire "Canevif is already up to date: $installee, published on $($derniere.date.ToString('yyyy-MM-dd'))."; return }
  } else {
    if ($enPlace -gt $derniere.rang) { Dire "Canevif $installee is newer than the latest published version, $($derniere.version). Nothing changed."; return }
    Dire "Canevif $installee is installed; $($derniere.version) is published."
  }
  if ($version -eq $derniere.version) { return $PSScriptRoot }
  return (Recuperer-Version $derniere.version)
}

# Dans un autre PowerShell, le même que celui-ci : le script de la nouvelle version tient alors son propre verrou.
function Lancer-Script([string]$chemin, [string[]]$options) {
  if (-not (Test-Path -LiteralPath $chemin -PathType Leaf)) { throw "$chemin is missing." }
  $programme = (Get-Process -Id $PID).Path
  if ("$programme" -notmatch '(^|[\\/])(powershell|pwsh)(\.exe)?$') { $programme = 'powershell' }
  # Sans capture : ses questions et ses messages vont droit à l'écran.
  & $programme -NoProfile -ExecutionPolicy Bypass -File $chemin @options
}
# Les options passent sous leur nom d'origine, que toute version connaît, et s'affichent en anglais.
function Options-Anglaises([string[]]$options) {
  $noms = @{ '-PlusieursPods' = '-MultiplePods'; '-Contexte' = '-Context'; '-AutreCluster' = '-OtherCluster' }
  return (@($options | ForEach-Object { if ($noms.ContainsKey($_)) { $noms[$_] } else { $_ } }) -join ' ')
}
function Installer-MiseAJour([string]$dossier, [string]$nomScript, [string[]]$options) {
  Dire "Installing from $dossier"
  Lancer-Script (Join-Path $dossier $nomScript) $options
  if ($LASTEXITCODE -ne 0) { Dire "To try again without downloading: run $nomScript, in that same folder, without -Update$(if ($options) { " and with $(Options-Anglaises $options)" })." }
}
# Pose la question seulement s'il y a plusieurs réponses. Rend le rang, à partir de 0.
function Choisir([string[]]$choix, [string]$question = 'This PC has several Canevif installations. Which one should be updated?') {
  if ($choix.Count -eq 1) { return 0 }
  Dire $question
  for ($i = 0; $i -lt $choix.Count; $i++) { Dire "  $($i + 1). $($choix[$i])" }
  $reponse = "$(Read-Host 'Number')".Trim()
  if ($reponse -notmatch '^[1-9]$' -or [int]$reponse -gt $choix.Count) { throw 'No number chosen. Nothing was done.' }
  return [int]$reponse - 1
}

# Lu par un des deux scripts : la suite est à lui.
if ($MyInvocation.InvocationName -eq '.') { return }
Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
# Une adresse de proxy peut porter un mot de passe (http://nom:secret@proxy), que docker recopie dans ses erreurs : rien ne s'affiche avant @.
function Sans-Secret([string]$texte) { return ($texte -replace '(?i)([a-z][a-z0-9+.-]*:/+)[^\s"'']*@(?!sha256:)', '$1***@' -replace '(^|[\s"''=])[^\s"''/@:=]+:(?!/)[^\s"''@]+@(?!sha256:)', '$1***@') }
function Dire([string]$texte) { Write-Host (Sans-Secret $texte) }
try {
  $profil = [Environment]::GetFolderPath('LocalApplicationData', 'Create')
  $installations = @()
  if (Test-Path -LiteralPath (Join-Path (Join-Path $profil 'Canevif') 'etat.json')) { $installations += New-Object PSObject -Property @{ nom = 'With Docker'; script = 'canevif.ps1' } }
  $clusters = Join-Path $profil 'Canevif-Kubernetes'
  if ((Test-Path -LiteralPath $clusters) -and @(Get-ChildItem -LiteralPath $clusters -Recurse -Filter 'etat.json').Count) { $installations += New-Object PSObject -Property @{ nom = 'With Kubernetes'; script = 'canevif-kubernetes.ps1' } }
  if ($installations.Count) {
    $choisie = $installations[(Choisir @($installations | ForEach-Object { $_.nom }))]
    Lancer-Script (Join-Path $PSScriptRoot $choisie.script) @('-MettreAJour')
    # 3 : il ne reste que la trace d'une installation ratée ou retirée. Installer reprend les données, s'il y en a.
    if ($LASTEXITCODE -ne 3) { exit $LASTEXITCODE }
  }
  $facons = @(
    @{ nom = 'With Docker, the simplest way'; script = 'canevif.ps1'; options = @() }
    @{ nom = 'With the Kubernetes of Docker Desktop, one pod'; script = 'canevif-kubernetes.ps1'; options = @() }
    @{ nom = 'With the Kubernetes of Docker Desktop, several pods'; script = 'canevif-kubernetes.ps1'; options = @('-PlusieursPods') })
  $facon = $facons[(Choisir @($facons | ForEach-Object { $_.nom }) 'No Canevif to update on this PC. How should it be installed?')]
  Lancer-Script (Join-Path $PSScriptRoot $facon.script) $facon.options
  exit $LASTEXITCODE
} catch { Dire "STOPPED: $($_.Exception.Message)"; exit 1 }
