# Canevif @NUMERO@. Installe Canevif sur ce PC, ou met a jour celui qui y est. A coller dans PowerShell :
#   irm https://github.com/jpfroud/canevif/releases/latest/download/installer.ps1 | iex
# Ce fichier telecharge le ZIP de cette version, verifie sa somme publiee, le decompresse dans le dossier Canevif de votre compte,
# puis lance mise-a-jour.ps1, qui reconnait ce qui est deja installe. Sans accents : Windows PowerShell 5.1 les lirait mal ici.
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
    if (-not (Test-Path -LiteralPath $marque) -or [IO.File]::ReadAllText($marque) -cne $attendue) { return $false }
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
  $lignes = @(curl.exe @curl -sS "$source/SHA256SUMS.txt")
  if ($LASTEXITCODE) { throw 'Telechargement rate : rien n a ete lance. Verifier l acces a Internet, et le proxy s il y en a un.' }
  $attendue = "$(@($lignes | Where-Object { $_ -cmatch "^[0-9a-f]{64}  $([regex]::Escape($nom))$" }) | Select-Object -First 1)"
  if (-not $attendue) { throw 'Somme absente ou fausse : rien n a ete lance.' }
  $attendue = $attendue.Substring(0, 64)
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
      Write-Host "Telechargement de Canevif $numero, quelques centaines de Mo..."
      curl.exe @curl -o $zip "$source/$nom"
      if ($LASTEXITCODE) { throw 'Telechargement rate : rien n a ete lance. Verifier l acces a Internet, le proxy, et la place sur le disque : 1 Go libre suffit.' }
      if ((& $sommeDe $zip) -cne $attendue) { throw 'Somme absente ou fausse : rien n a ete lance.' }
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      try {
        # Sous un nom provisoire : une decompression coupee ne laisse pas un dossier incomplet sous le nom de la version.
        [IO.Compression.ZipFile]::ExtractToDirectory($zip, $essai)
        [IO.File]::WriteAllText((Join-Path $essai '.zip-verifie'), $attendue)
        [IO.Directory]::Move($essai, $dossier)
      } catch { throw "Decompression ratee : rien n a ete lance. Verifier la place sur le disque : 1 Go libre suffit. $($_.Exception.Message)" }
    } finally {
      Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue
      if (Test-Path -LiteralPath $essai) { Remove-Item -LiteralPath $essai -Recurse -Force -ErrorAction SilentlyContinue }
    }
  }
  $programme = (Get-Process -Id $PID).Path
  if ("$programme" -notmatch '(^|[\\/])(powershell|pwsh)(\.exe)?$') { $programme = 'powershell' }
  & $programme -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dossier 'mise-a-jour.ps1')
  if ($LASTEXITCODE) { throw 'Canevif n a pas ete installe : lire le message ci-dessus.' }
}
