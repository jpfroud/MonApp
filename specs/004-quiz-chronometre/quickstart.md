# Recette ciblée de la manche de quiz chronométrée

Les commandes ci-dessous sont celles de la recette à lancer après ajout des tests du lot. Les tests de compatibilité utilisent des images et bases de test isolées. Les comptes, scènes et sessions d’invité sont fabriqués par les fixtures.

## Préparer le terminal de recette

Depuis la racine du worktree, utiliser Node 24, pnpm 11.25.0 et un chemin Windows ASCII pour les fichiers temporaires. Sur le poste vérifié, le premier node.exe du PATH est Node 23. Le bin du runtime Codex possède Node 24.22.3. Les commandes suivantes ajustent seulement le terminal PowerShell de recette et ses sous-processus.

~~~powershell
$canevifNode24 = Get-Command node.exe -All | Where-Object {
  $canevifNodeCandidate = $_.Source
  (& $canevifNodeCandidate --version) -match '^v24\.'
} | Select-Object -First 1
if (-not $canevifNode24) { throw 'Node 24 requis.' }
$env:Path = (Split-Path -Parent $canevifNode24.Source) + ';' + $env:Path
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm build
~~~

Utiliser le certificat HTTPS local et la même chaîne de confiance que la matrice CI. Choisir un port libre du poste. Une nouvelle exécution reçoit son propre dossier de certificat.

~~~powershell
$canevifRun = Join-Path (Get-Location).Path ('.local\quiz-chronometer-' + [guid]::NewGuid().ToString('N'))
if ($canevifRun -notmatch '^[\x20-\x7e]+$') { throw 'Utiliser un worktree et des fixtures Windows en ASCII.' }
$canevifCert = Join-Path $canevifRun 'oidc'
$null = & ./tests/support/new-oidc-test-cert.ps1 -Directory $canevifCert
$env:CANEVIF_OIDC_BROWSER_CERTS = $canevifCert
$env:NODE_EXTRA_CA_CERTS = Join-Path $canevifCert 'ca.pem'
$env:CANEVIF_ALL_BROWSERS = '1'
$env:CANEVIF_TEST_PORT = '4297'
if (Get-NetTCPConnection -State Listen -LocalPort ([int]$env:CANEVIF_TEST_PORT) -ErrorAction SilentlyContinue) {
  throw 'Choisir un port de recette libre.'
}
~~~

Le certificat et sa clé locale restent dans ce dossier. Le certificat expiré est remplacé par une nouvelle fixture. Les fixtures organisationnelles configurent elles-mêmes l’origine HTTPS, les cookies Secure, le fournisseur et les droits de leurs comptes.

## Premier essai à écrire et exécuter

Dans le test produit de la présentation existante, réutiliser fixture, view, activity et ballot. Ouvrir une question de 15 secondes avec un hôte et deux lecteurs. Utiliser une horloge serveur contrôlée pour traiter une réponse à échéance moins une milliseconde. Caler le prochain traitement sur l’échéance exacte. Rejouer le même bulletin confirmé, puis proposer une correction et le premier bulletin du second lecteur. Attendre la confirmation sans changement de révision pour le rejeu, deux refus et une seule réponse durable. Vérifier qu’aucun résultat n’apparaît avant la clôture explicite. Compléter le cas membre par le test invité HTTPS avec la même frontière. Exécuter d’abord ce scénario sur les sources avant implémentation et conserver l’échec attendu, puis le rejouer sur le changement.

~~~powershell
node --test tests/product/presentation-quiz.test.mjs tests/product/presentation-quiz-storage.test.mjs
node --test tests/product/activities-domain.test.mjs tests/product/activity-audience-runtime.test.mjs tests/product/activity-write-queue.test.mjs
~~~

Un sous-cas prépare une requête avant la limite et la libère dans la file après l’échéance. Vérifier le refus à l’exécution du savepoint. Reprendre le test de perte de droits dans la file pour conserver la priorité de l’autorisation. Le premier essai injecte l’horloge de traitement dans le processus de recette et ne dépend pas d’une attente réelle de 15 secondes. Le scénario de retour qualifie séparément l’horloge SQLite native avec des dates d’ouverture synthétiques et un délai déjà expiré.

## Parcours navigateur

~~~powershell
foreach ($canevifBrowser in @('chromium','firefox','webkit')) {
  pnpm test:e2e --project $canevifBrowser tests/browser/presentation-quiz.spec.mjs tests/browser/activity-audience-tls.spec.mjs tests/browser/organization-sso-runtime.spec.mjs
  if ($LASTEXITCODE -ne 0) { throw ("Parcours en échec pour " + $canevifBrowser) }
}
~~~

Exercer au clavier et à 360 pixels le choix de durée, l’entrée dans le classement, le maintien du focus et la clôture. Confirmer l’affichage du temps après retour en ligne. Tester la révocation de session pendant la collecte et l’absence de résultat avant clôture. Le parcours de quiz sur tableau d’organisation utilise aussi la preuve SSO de la fixture pour tester la lecture et la mutation avant et après révocation. Les tests HTTPS et OIDC sont exécutés avec leur fixture, et leurs éventuels skips sont relus.

## Retour d’image et charge

1. Sur une base synthétique qui comprend des activités anciennes, démarrer la nouvelle version. Créer une manche de 15 secondes, confirmer un bulletin et conserver le relevé des réponses.
2. Préparer deux copies de cette même base après une sauvegarde cohérente. Arrêter le processus courant sans clore la manche. Démarrer q1008b sur la première copie et le secours T273 sur la deuxième. Garder le fonctionnement mono-écrivain.
3. Après l’échéance, tenter un nouveau bulletin et une correction avec un membre et avec une invitation personnelle valide. Avec q1008b, tenter aussi l’inscription d’un membre dans un nouveau contexte de présentation. Vérifier qu’aucune ligne attendue n’a changé, que le rejeu exact ne réécrit rien et qu’une activité sans limite suit son parcours normal. Confirmer l’erreur métier sur l’image récente et le refus effectif sur les anciennes.
4. Redémarrer la version récente sur chaque copie et vérifier garde, échéance, bulletins, classement et intégrité des relations. Exercer l’archivage suivi d’un rejeu de l’ouverture. Clore puis publier ou relire le classement, selon l’état retenu dans la copie.
5. Pour la qualification du lot, comparer l’ouverture et l’expiration pendant la charge d’édition prévue par le [plan actif](../../docs/interne/plan-en-cours.md). Conserver les preuves séparées de cadence de rendu, acceptation des bulletins, droits et persistance.

[Contrat](contracts/quiz-chronometer.md) · [Modèle de données](data-model.md)
