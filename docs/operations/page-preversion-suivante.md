<!-- Début de la page de la onzième, à reprendre dans page-preversion.md au gel : y écrire le numéro court à la place de @COURT@, que rien ne remplace dans la page. -->

## Mettre à jour sous Windows

Ouvrir PowerShell, coller cette ligne, puis Entrée. Données et réglages sont gardés :

```text
& { $ErrorActionPreference = 'Stop'; $v = '@COURT@'; $n = "canevif-essai-$v.zip"; $u = "https://github.com/jpfroud/MonApp/releases/download/recette-canevif-$v"; $c = Join-Path $HOME "Canevif/canevif-$v"; if (Test-Path $c) { $c += Get-Date -Format '-yyyyMMdd-HHmmss' }; $z = [IO.Path]::GetTempFileName(); try { $s = curl.exe -fsSL --proto '=https' "$u/SHA256-TELECHARGEMENTS.txt"; curl.exe -fL --proto '=https' -o $z "$u/$n"; if ($LASTEXITCODE) { throw 'Telechargement rate : rien n a ete lance.' }; $h = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($z))) -replace '-'; if (@($s) -notcontains "$h  $n") { throw 'Somme absente ou fausse : rien n a ete lance.' }; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($z, $c) } finally { Remove-Item $z }; powershell -ExecutionPolicy Bypass -File (Join-Path $c 'mise-a-jour.ps1') }
```

Elle télécharge cette version dans le dossier `Canevif` de votre compte Windows, vérifie sa somme, reconnaît votre installation (Docker, Kubernetes, plusieurs pods) et la met à jour. **Les fois suivantes** : la même commande que d’habitude, avec `-MettreAJour`.

**Avec le ZIP, à la main** : le décompresser, ouvrir PowerShell dans son dossier, puis lancer la même option qu’à l’installation. Le guide donne chaque commande, et celle d’OpenShift.
