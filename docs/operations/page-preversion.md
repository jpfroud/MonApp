Onzième préversion. **Elle n’est pas prête pour la production.** À essayer avec des données d’essai, dans Chrome, Edge ou Firefox : sur un PC Windows, ou sur OpenShift.

> **Depuis `4b48470` ou `aa058e7`, tout est gardé** : comptes, tableaux, liens visiteurs, réglages. Cette fois seulement, Canevif s’arrête une à deux minutes et **chacun se reconnecte**. Depuis `52b40a9` ou une version plus ancienne, elle part d’une base vide ; vos anciennes données restent entières dans l’ancienne installation.

## Mettre à jour en une commande

**Sous Windows**, ouvrir PowerShell, coller cette ligne, puis Entrée :

```text
& { $ErrorActionPreference = 'Stop'; $v = '17b1daa'; $n = "canevif-essai-$v.zip"; $u = "https://github.com/jpfroud/MonApp/releases/download/recette-canevif-$v"; $c = Join-Path $HOME "Canevif/canevif-$v"; if (Test-Path $c) { $c += Get-Date -Format '-yyyyMMdd-HHmmss' }; $z = [IO.Path]::GetTempFileName(); try { $s = curl.exe -fsSL --proto '=https' "$u/SHA256-TELECHARGEMENTS.txt"; curl.exe -fL --proto '=https' -o $z "$u/$n"; if ($LASTEXITCODE) { throw 'Telechargement rate : rien n a ete lance.' }; $h = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($z))) -replace '-'; if (@($s) -notcontains "$h  $n") { throw 'Somme absente ou fausse : rien n a ete lance.' }; Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($z, $c) } finally { Remove-Item $z }; powershell -ExecutionPolicy Bypass -File (Join-Path $c 'mise-a-jour.ps1') }
```

Elle télécharge cette version dans le dossier `Canevif` de votre compte Windows, vérifie sa somme, reconnaît votre installation (Docker, Kubernetes à un ou plusieurs pods) et la met à jour. **C’est réussi** quand « Canevif est prêt » s’affiche.

- **Les fois suivantes** : dans le dossier `Canevif\canevif-17b1daa`, la commande de votre installation avec `-MettreAJour` prend la dernière préversion contrôlée.
- **Pour revenir**, dans ce même dossier : la commande de votre installation, suivie de `-Retour`. Vos données d’aujourd’hui sont gardées, et chacun se reconnecte.
- **Avec le ZIP, à la main, ou sur OpenShift** : le guide donne chaque commande.

**[Guide : installer, essayer dans l’ordre, revenir en arrière](https://github.com/jpfroud/MonApp/releases/download/recette-canevif-17b1daa/GUIDE-ESSAI-BASCULE.md)**

**[Parcours de recette, à suivre pas à pas](https://github.com/jpfroud/MonApp/blob/codex/canevif-suite-v3/docs/quality/recette-proprietaire.md)**

**Ne jamais supprimer les volumes Docker `canevif-donnees` et `canevif-app_…`, ni l’espace Kubernetes `canevif` ou `canevif-pods`.**

## Nouveau depuis `4b48470`

- **L’ancien nom a disparu** des pods, volumes, services et réglages : tout s’appelle `canevif`.
- **La mise en forme d’un collègue** se voit pendant qu’il écrit : gras, couleurs, listes.
- **`Ctrl+D` répété** ne cache plus une copie sous une autre.
- **PDF exporté** : son texte se cherche et se copie.
- **Visiteur** : il étire plusieurs objets ensemble et cherche avec `Ctrl+F`.
- **Notifications** rangées aussi sur 30 jours ; **boutons plus hauts** au téléphone.
- **Mise à jour en une ligne**, sans ZIP à récupérer, dès cette version et pour les suivantes.

## À savoir avant un atelier

- **Le texte de chacun se voit pendant qu’il l’écrit**, avec son nom, sauf en mode privé.
- **Un vote ne montre que des totaux**, mais à un ou deux votants le résultat peut révéler un choix.
- **Les liens visiteurs sont permis par défaut.** Rien ne s’ouvre avant qu’un propriétaire crée un lien ; le guide dit comment les refuser.
- **Avec une IA branchée, des textes du tableau partent vers elle** quand un membre le demande. Le dire à tous.
- **Un document déposé est lisible par tous les membres du tableau.** Canevif ne cherche pas les virus.
- **Les appels de groupe** ne marchent pas avec plusieurs pods.

Le guide donne les défauts connus et ce qui n’est pas encore comme Mural.

## Vérifications

- **Parcours automatiques** : 2 909 réussis avec Chromium, 2 871 avec Firefox, 2 873 avec WebKit, aucun échec. La [passe complète du commit](https://github.com/jpfroud/MonApp/actions/runs/51877660858) est verte.
- **Essais du serveur**, sur un vrai PostgreSQL : 3 823 réussis. Cinq écarts attendus : des essais de l’ancienne base.
- **Mise à jour depuis `4b48470`**, avec son vrai ZIP et la commande ci-dessus, puis retour : comptes, tableaux, jetons et liens visiteurs gardés avec Docker, Kubernetes à un pod et à plusieurs. Arrêt mesuré à plusieurs pods : 97 secondes.
- **Mise à jour qui échoue**, provoquée sur un Kubernetes jetable, à un pod et à plusieurs, pendant que des tableaux s’écrivent : aucun de ceux qui étaient confirmés ne manque. Si la base elle-même tombe, le script s’arrête, le dit et demande avant de rouvrir d’anciennes données.
- **`-MettreAJour`**, vers une fausse version suivante : aucune demande refusée à plusieurs pods.
- **Scripts Windows** : joués sous un vrai Windows, PowerShell 5.1 et 7, mais avec Docker et Kubernetes imités. **Docker Desktop n’a jamais été essayé.**
- **Plusieurs pods**, essai fait sur une image dont l’application est la même : 120 personnes qui écrivent, un pod tué, figé ou coupé de sa base : 37 236 écritures, aucune perdue ni doublée.
- **Trois navigateurs**, sur cette même image : une personne en français et l’autre en anglais sur le même tableau, sur grand écran et en largeur de téléphone.
- **Sécurité de l’image** : aucune alerte critique, une haute (CVE-2026-146838) sans correctif, acceptée par le propriétaire du projet pour la recette jusqu’au 21 janvier 2027. L’image de PostgreSQL, elle, n’a pas pu être analysée.
- **IA** : essayée avec une IA imitée, pas avec un vrai modèle.
- **Pas essayé** : Docker Desktop, un vrai OpenShift, plusieurs machines dans un cluster, un vrai Safari, un vrai téléphone, un vrai fournisseur d’identité.

Commit 17b1daabcc1cbc585b76d6de75e526238ef67e61
