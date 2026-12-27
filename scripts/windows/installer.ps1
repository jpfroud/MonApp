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
  # Un dossier deja la n'est ni complete, ni efface : il peut contenir des fichiers de la personne.
  $dossier = $base
  for ($rang = 2; Test-Path -LiteralPath $dossier; $rang++) { $dossier = "$base-$rang" }
  $zip = [IO.Path]::GetTempFileName()
  try {
    Write-Host "Telechargement de Canevif $numero, quelques centaines de Mo..."
    $sommes = curl.exe -q -fsSL --proto '=https' --proto-redir '=https' "$source/SHA256SUMS.txt"
    if ($LASTEXITCODE) { throw 'Telechargement rate : rien n a ete lance.' }
    curl.exe -q -fL --proto '=https' --proto-redir '=https' -o $zip "$source/$nom"
    if ($LASTEXITCODE) { throw 'Telechargement rate : rien n a ete lance.' }
    $calcul = [Security.Cryptography.SHA256]::Create()
    $flux = [IO.File]::OpenRead($zip)
    try { $somme = [BitConverter]::ToString($calcul.ComputeHash($flux)).Replace('-', '').ToLowerInvariant() } finally { $flux.Dispose(); $calcul.Dispose() }
    if (@($sommes) -cnotcontains "$somme  $nom") { throw 'Somme absente ou fausse : rien n a ete lance.' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $dossier)
  } finally { Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue }
  $programme = (Get-Process -Id $PID).Path
  if ("$programme" -notmatch '(^|[\\/])(powershell|pwsh)(\.exe)?$') { $programme = 'powershell' }
  & $programme -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dossier 'mise-a-jour.ps1')
  if ($LASTEXITCODE) { throw 'Canevif n a pas ete installe : lire le message ci-dessus.' }
}
