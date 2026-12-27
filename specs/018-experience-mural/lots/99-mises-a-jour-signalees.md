# Lot 99 · T122 — Mises à jour signalées par la surveillance

**But.** Traiter ce que signalent le ticket nº 14 et la PR nº 11 de Dependabot, sans accepter de faille ni retirer de contrôle.

## Résultat, 27 décembre 2026

| Sujet | Décision | Preuve |
|---|---|---|
| Playwright 1.65.0 → 1.66.0 | **Pris** | Même verrou que la PR nº 11. Signatures npm vérifiées |
| Trivy 0.76.1 → 0.77.0 | **Pris** | Même empreinte sur Docker Hub et GitHub ; signature de l’image vérifiée avec cosign, faite par un flux du dépôt `aquasecurity/trivy` |
| pnpm 11.25.0 → 11.29.1, `package.json`, `Dockerfile`, `container.yml` | **Pris** | Signature et provenance npm vérifiées. Verrou inchangé hors Playwright |
| Relais d’appels, LiveKit 1.14.1 | **Laissé** | Dernière parue. Trivy y trouve encore cinq des failles du ticket ; l’image de développement du jour a les mêmes |
| Image PostgreSQL | **Laissée** | L’image livrée est toujours la dernière de l’éditeur. Les dépôts de CentOS Stream 10 n’ont de version plus récente pour aucun des dix paquets d’EXC-07, `vim` compris |
| Réveil de la surveillance | **Rien à changer** | Il est parti seul le 27 décembre, à 10 h 41 UTC au lieu de 3 h 41 |

**Le ticket nº 14 restera ouvert** : le relais, et CVE-2026-155333 (`vim`), sans correctif et hors de tout accord.

## Playwright

La version n’est écrite que dans `package.json` et le verrou ; la CI et `scripts/agent/engines.sh` en tirent leurs navigateurs. Chromium passe à la révision 1259, Firefox à 1586, WebKit à 2405.

- Les notes annoncent quatre changements de comportement. Deux touchent des fonctions employées ici : `addCookies` avec une adresse, toujours donnée ici sans chemin, et `waitForFunction`, dont seule la forme portée par un élément change ; nous n’employons que celle de la page.
- `PWTEST_SHARD_WEIGHTS`, que Playwright ne documente pas, existe toujours : les six parties de WebKit font 3 003 essais, autant que la suite entière.
- La 1.66.1, du 17 décembre, change encore les trois navigateurs. Non prise : la demande et la PR nº 11 portent sur la 1.66.0.

## Réveil planifié

| Flux | Prévu, UTC | Parti |
|---|---|---|
| Surveillance quotidienne | 3 h 41 | 10 h 41 |
| CodeQL | 4 h 11 | 11 h 05 |
| Fusion des correctifs | 5 h 47 | 12 h 09 |

Les trois ont le même retard : la cause n’est pas dans le fichier de la surveillance. La documentation de GitHub prévoit ces retards en cas de charge ; que ce soit la raison ce jour-là n’est pas prouvé. Le premier réveil possible était celui-ci, les flux étant arrivés dans `main` le 26 décembre au soir.

## Contrôles

- Navigateurs aux révisions exactes de la CI, sur les parcours choisis pour les cookies, `waitForFunction`, le glisser-déposer, la frappe et les visiteurs : Firefox et WebKit, 10 fichiers, 52 essais chacun ; Chromium, 12 fichiers, 64 essais. Tous réussis, aucun ignoré.
- Trivy 0.76.1 et 0.77.0 rendent les mêmes failles sur trois images de LiveKit, avec la même base.
- Image de Canevif construite avec pnpm 11.29.1, `scripts/check-container.mjs` réussi. Surveillance : `image`, une faille, couverte par EXC-06 ; `outils` et `dependances`, rien.
- Image PostgreSQL relue avec Grype, base du jour : les 17 failles d’EXC-07, plus CVE-2026-155333.
- `pnpm check` ; essais produit de la CI, de la surveillance et des licences : 79 sur 79.

**Pas joué ici :** les suites entières sous Playwright 1.66.0, laissées à la CI ; le relais d’appels, inchangé.

## Décisions prises en autonomie

| Décision | Autre option | Raison | Pour revenir |
|---|---|---|---|
| pnpm 11, pas 12 | 12.31.0 | Une majeure se décide à part ; la surveillance suit la ligne 11 | – |
| Laisser LiveKit 1.14.1 | Le prendre pour trois failles de moins | La consigne demande une image sans les failles listées ; T103 reste ouverte | T103 |
| CVE-2026-155333 ni acceptée, ni ajoutée aux failles étudiées | L’étudier ici | Aucune image corrigée à proposer, et l’accord revient au propriétaire | – |
