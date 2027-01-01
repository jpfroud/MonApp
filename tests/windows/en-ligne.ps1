# Après la mise en ligne d'une version, sur un vrai Windows : la ligne à coller et les scripts d'une version déjà installée trouvent-ils
# la dernière version sur le vrai GitHub, sous le nom d'aujourd'hui du dépôt et sous l'ancien, que cherchent encore la 1.0.0, la 1.0.1 et la 1.0.2 ?
# Télécharge et décompresse, n'installe rien : à la question « Comment l'installer ? », personne ne répond. Lancé par .github/workflows/version-en-ligne.yml.
param([string]$Attendue = '')
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$noms = 'jpfroud/canevif', 'jpfroud/MonApp'
function Dire([string]$texte) { Write-Host $texte }
function Exiger([bool]$vrai, [string]$quoi) { if (-not $vrai) { throw "NON : $quoi" }; Dire "oui : $quoi" }
# Une panne passagère du réseau n'est pas un défaut de la version ; une réponse fausse en est un, et ne se redemande pas.
function Insister([scriptblock]$travail) {
  for ($essai = 1; ; $essai++) {
    try { return (& $travail) } catch { if ($essai -ge 5) { throw }; Dire "Essai $essai : $($_.Exception.Message)"; Start-Sleep -Seconds (15 * $essai) }
  }
}
Dire "PowerShell $($PSVersionTable.PSVersion)"

# Ce que répond GitHub à l'adresse même, avant toute redirection : dit, sans juger.
foreach ($nom in $noms) {
  foreach ($adresse in "https://api.github.com/repos/$nom/releases?per_page=1", "https://github.com/$nom/releases/latest/download/installer.ps1") {
    $demande = [Net.WebRequest]::Create($adresse)
    $demande.AllowAutoRedirect = $false
    $demande.UserAgent = 'Canevif'
    $reponse = $null
    try { $reponse = $demande.GetResponse() } catch { $cause = $_.Exception; while ($cause.InnerException -and -not $cause.PSObject.Properties['Response']) { $cause = $cause.InnerException }; $reponse = $cause.Response }
    if ($reponse) { Dire "$adresse : $([int]$reponse.StatusCode) $($reponse.Headers['Location'] -replace '\?.*$', '')"; $reponse.Dispose() } else { Dire "$adresse : sans réponse" }
  }
}

$lignes = @($noms | ForEach-Object { $nom = $_; Insister { [string](Invoke-RestMethod -Uri "https://github.com/$nom/releases/latest/download/installer.ps1") } })
Exiger ($lignes[0] -ceq $lignes[1]) 'installer.ps1 est le même sous les deux noms'
Exiger ($lignes[0] -cmatch "(?m)^\s*\`$numero = '(\d+\.\d+\.\d+)'") 'installer.ps1 porte un numéro de version'
$numero = $Matches[1]
if ($Attendue) { Exiger ($numero -ceq $Attendue) "la dernière version est $Attendue (lue : $numero)" }

# La ligne à coller, telle quelle, sans personne au clavier.
$dossier = Join-Path $HOME "Canevif/canevif-$numero"
Exiger (-not (Test-Path -LiteralPath (Join-Path $HOME 'Canevif'))) 'aucun Canevif sur ce poste avant l''essai'
$programme = (Get-Process -Id $PID).Path
$journal = Join-Path ([IO.Path]::GetTempPath()) 'canevif-ligne.txt'
$ligne = "irm https://github.com/$($noms[0])/releases/latest/download/installer.ps1 | iex"
Insister {
  if (Test-Path -LiteralPath $dossier) { return }
  cmd /d /c "`"$programme`" -NoProfile -ExecutionPolicy Bypass -Command `"$ligne`" < NUL > `"$journal`" 2>&1"
  Get-Content -LiteralPath $journal -Encoding UTF8 | ForEach-Object { Dire "  | $_" }
  if (-not (Test-Path -LiteralPath (Join-Path $dossier 'mise-a-jour.ps1'))) { throw 'la ligne à coller n''a pas rendu son dossier' }
}
$dit = [IO.File]::ReadAllText($journal)
Exiger ($dit.Contains('With Docker, the simplest way') -or $dit.Contains('Avec Docker, le plus simple')) 'la ligne à coller vérifie la somme, décompresse, puis demande comment installer'
Exiger (-not (Test-Path -LiteralPath (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Canevif/etat.json'))) 'sans réponse, rien n''est installé'

# Le script livré dans ce ZIP, avec chaque nom de dépôt : la liste des versions, puis un fichier de la dernière.
. (Join-Path $dossier 'mise-a-jour.ps1')
foreach ($nom in $noms) {
  $depot = $nom
  $trouvee = @(Insister { Derniere-Version })[0]
  Exiger ("$($trouvee.version)" -ceq $numero) "mise-a-jour.ps1 lit la liste des versions de $nom et y trouve $numero (lue : $($trouvee.version))"
  $sommes = [IO.Path]::GetTempFileName()
  Insister { Telecharger "$hoteSite/$depot/releases/download/v$numero/SHA256SUMS.txt" $sommes }
  Exiger ([IO.File]::ReadAllText($sommes) -cmatch "(?m)^[0-9a-f]{64}  canevif-$([regex]::Escape($numero))\.zip\r?`$") "les sommes de $numero se téléchargent depuis $nom"
}
Dire 'Tout est lu. Rien n''a été installé.'
