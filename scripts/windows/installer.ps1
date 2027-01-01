# Canevif @NUMERO@. Installs Canevif on this PC, or updates the one already there. Paste in PowerShell:
#   irm https://github.com/jpfroud/canevif/releases/latest/download/installer.ps1 | iex
# This file downloads the ZIP of this version, checks its published checksum, unpacks it in the Canevif folder of your account,
# then runs mise-a-jour.ps1, which recognizes what is already installed. ASCII only: Windows PowerShell 5.1 would misread accents here.
& {
  $ErrorActionPreference = 'Stop'
  $numero = '@NUMERO@'
  $nom = "canevif-$numero.zip"
  $source = "https://github.com/jpfroud/canevif/releases/download/v$numero"
  $base = Join-Path $HOME "Canevif/canevif-$numero"
  # Un reseau fige s arrete en une minute, et reprend trois fois.
  $curl = @('-q', '-fL', '--proto', '=https', '--proto-redir', '=https', '--connect-timeout', '30', '--speed-limit', '1000', '--speed-time', '60', '--retry', '3')
  # curl ne lit pas un proxy regle dans Windows seulement : le lui donner, avec le compte Windows de la personne s il en demande un.
  if (-not ($env:HTTPS_PROXY -or $env:ALL_PROXY)) {
    try {
      $cible = [Uri]"$source/$nom"
      $proxy = [Net.WebRequest]::GetSystemWebProxy().GetProxy($cible)
      if ($proxy -and $proxy.Host -ne $cible.Host) { $curl += @('--proxy', $proxy.GetLeftPart([UriPartial]::Authority), '--proxy-anyauth', '--proxy-user', ':') }
    } catch { }
  }
  # Le dossier d une fois precedente ressert s il vient du meme ZIP et n a pas change. Un autre n est ni complete, ni efface.
  $sert = {
    param($vu)
    $marque = Join-Path $vu '.zip-verifie'
    try { return ((Test-Path -LiteralPath $marque) -and [IO.File]::ReadAllText($marque) -ceq $attendue -and (& $entier $vu)) } catch { return $false }
  }
  # Chaque fichier nomme par SHA256SUMS est la, avec sa somme.
  $entier = {
    param($vu)
    foreach ($ligne in [IO.File]::ReadAllLines((Join-Path $vu 'SHA256SUMS'))) {
      $fichier = Join-Path $vu $ligne.Substring(66)
      if (-not (Test-Path -LiteralPath $fichier -PathType Leaf) -or (& $sommeDe $fichier) -cne $ligne.Substring(0, 64)) { return $false }
    }
    return $true
  }
  $sommeDe = {
    param($fichier)
    $calcul = [Security.Cryptography.SHA256]::Create()
    $flux = [IO.File]::OpenRead($fichier)
    try { [BitConverter]::ToString($calcul.ComputeHash($flux)).Replace('-', '').ToLowerInvariant() } finally { $flux.Dispose(); $calcul.Dispose() }
  }
  # Un antivirus ou l indexation tient souvent un fichier a peine ecrit : Windows refuse alors de renommer son dossier.
  $refuse = {
    param($erreur)
    $cause = $erreur.Exception
    while ($cause.InnerException) { $cause = $cause.InnerException }
    return @(-2147024891, -2147024864, -2147024863) -contains $cause.HResult
  }
  $insister = {
    param($geste)
    $montre = [Diagnostics.Stopwatch]::StartNew()
    for ($essais = 1; ; $essais++) {
      try { return (& $geste) } catch { if (-not (& $refuse $_) -or $montre.Elapsed.TotalSeconds -ge 20) { throw } }
      if ($essais -eq 1) { Write-Host 'Windows still refuses access to a file that was just written, most often because the antivirus holds it. Trying again, for 20 seconds at most...' }
      Start-Sleep -Milliseconds 500
    }
  }
  # Sans ExtractToDirectory : celui de Windows PowerShell 5.1 rouvre chaque fichier pour sa date, ce qu un antivirus peut refuser.
  $decompresser = {
    param($vers)
    # Le dossier d abord : Windows peut ecrire autrement un chemin court (NOM~1) selon qu il existe ou non.
    $vers = [IO.Directory]::CreateDirectory($vers).FullName
    $vers = [IO.Path]::GetFullPath($vers)
    $racine = $vers.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    $archive = & $insister { [IO.Compression.ZipFile]::OpenRead($zip) }
    try {
      foreach ($piece in $archive.Entries) {
        $cible = [IO.Path]::GetFullPath((Join-Path $vers $piece.FullName))
        if (-not $cible.StartsWith($racine, [StringComparison]::Ordinal)) { throw 'The ZIP names a file outside its own folder.' }
        if ($piece.FullName.EndsWith('/')) { [IO.Directory]::CreateDirectory($cible) | Out-Null; continue }
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($cible)) | Out-Null
        $entree = $piece.Open()
        try { $sortie = [IO.File]::Open($cible, 'CreateNew', 'Write', 'None'); try { $entree.CopyTo($sortie) } finally { $sortie.Dispose() } } finally { $entree.Dispose() }
      }
    } finally { $archive.Dispose() }
  }
  $lignes = @(curl.exe @curl -sS "$source/SHA256SUMS.txt")
  if ($LASTEXITCODE) { throw 'Download failed: nothing was started. Check your Internet access, and your proxy if you have one.' }
  $attendue = "$(@($lignes | Where-Object { $_ -cmatch "^[0-9a-f]{64}  $([regex]::Escape($nom))$" }) | Select-Object -First 1)"
  if (-not $attendue) { throw 'Checksum missing or wrong: nothing was started.' }
  $attendue = $attendue.Substring(0, 64)
  # Ce qu une fois precedente n a pas pu effacer. Un dossier qu une autre fenetre remplit encore reste.
  foreach ($reste in @(Get-ChildItem -LiteralPath (Split-Path -Parent $base) -ErrorAction SilentlyContinue | Where-Object { $_.PSIsContainer -and $_.Name -cmatch '^canevif-\d+\.\d+\.\d+(-\d+)?\.neuf-\d+$' })) {
    $qui = $reste.Name -replace '^.*-', ''
    if ($qui -eq "$PID" -or -not (Get-Process -Id $qui -ErrorAction SilentlyContinue)) { Remove-Item -LiteralPath $reste.FullName -Recurse -Force -ErrorAction SilentlyContinue }
  }
  $dossier = $base
  $pret = $false
  for ($rang = 2; Test-Path -LiteralPath $dossier; $rang++) {
    if (& $sert $dossier) { $pret = $true; break }
    $dossier = "$base-$rang"
  }
  if (-not $pret) {
    $essai = "$dossier.neuf-$PID"
    $zip = [IO.Path]::GetTempFileName()
    try {
      Write-Host "Downloading Canevif $numero, a few hundred MB..."
      curl.exe @curl -o $zip "$source/$nom"
      if ($LASTEXITCODE) { throw 'Download failed: nothing was started. Check your Internet access, your proxy, and the disk space: 1 GB free is enough.' }
      if ((& $insister { & $sommeDe $zip }) -cne $attendue) { throw 'Checksum missing or wrong: nothing was started.' }
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      try {
        # Sous un nom provisoire : une decompression coupee ne laisse pas un dossier incomplet sous le nom de la version.
        # Un reste de cette meme fenetre, encore tenu : ne rien y meler.
        if (-not (Test-Path -LiteralPath $essai)) {
          & $decompresser $essai
          if (-not (& $insister { & $entier $essai })) { throw 'An unpacked file does not match its checksum.' }
          [IO.File]::WriteAllText((Join-Path $essai '.zip-verifie'), $attendue)
          try { & $insister { [IO.Directory]::Move($essai, $dossier) }; $pret = $true } catch { if (-not (& $refuse $_) -and -not (Test-Path -LiteralPath $dossier)) { throw } }
        }
        if (-not $pret) {
          # Le refus dure, ou une autre fenetre a pris ce nom : decompresser droit dans le dossier final, sans rien a renommer. Sa marque vient en dernier : coupe, il ne ressert pas.
          Write-Host 'Unpacking straight into the final folder...'
          Remove-Item -LiteralPath $essai -Recurse -Force -ErrorAction SilentlyContinue
          for (; Test-Path -LiteralPath $dossier; $rang++) { $dossier = "$base-$rang" }
          [IO.Directory]::CreateDirectory($dossier) | Out-Null
          # Un seul programme remplit ce dossier : un second ne peut pas creer ce fichier, et n efface rien. Il part avec celui qui le tient.
          $tenu = New-Object System.IO.FileStream (Join-Path $dossier '.en-cours'), ([IO.FileMode]::CreateNew), ([IO.FileAccess]::Write), ([IO.FileShare]::None), 1, ([IO.FileOptions]::DeleteOnClose)
          $mien = $false
          try {
            # Une autre fenetre a pu poser son dossier entier juste avant : il est a elle.
            $mien = @(Get-ChildItem -LiteralPath $dossier -Force).Count -eq 1
            if (-not $mien) { throw 'Another window has just created this folder.' }
            & $decompresser $dossier
            if (-not (& $insister { & $entier $dossier })) { throw 'An unpacked file does not match its checksum.' }
            [IO.File]::WriteAllText((Join-Path $dossier '.zip-verifie'), $attendue)
            $pret = $true
          } finally {
            $tenu.Dispose()
            if ($mien -and -not $pret) { Remove-Item -LiteralPath $dossier -Recurse -Force -ErrorAction SilentlyContinue }
          }
        }
      } catch {
        if (& $refuse $_) { throw "Windows refuses access to the Canevif folder of your account, or to a file held by another program, often the antivirus. Nothing was started. Wait a few minutes, then paste the same line again; if it keeps failing, restart the PC first. $($_.Exception.Message)" }
        $cause = $_.Exception
        while ($cause.InnerException) { $cause = $cause.InnerException }
        $conseil = if (@(-2147024784, -2147024857) -contains $cause.HResult) { 'Check the disk space: 1 GB free is enough.' } else { 'Paste the same line again.' }
        throw "Unpacking failed: nothing was started. $conseil $($cause.Message)"
      }
    } finally {
      Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue
      if (Test-Path -LiteralPath $essai) { Remove-Item -LiteralPath $essai -Recurse -Force -ErrorAction SilentlyContinue }
    }
  }
  $programme = (Get-Process -Id $PID).Path
  if ("$programme" -notmatch '(^|[\\/])(powershell|pwsh)(\.exe)?$') { $programme = 'powershell' }
  & $programme -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dossier 'mise-a-jour.ps1')
  if ($LASTEXITCODE) { throw 'Canevif was not installed: read the message above.' }
}
