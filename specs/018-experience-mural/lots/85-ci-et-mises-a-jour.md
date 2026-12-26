# Lot 85 · T100 — Une CI qui surveille, des mises à jour qui se font

**Demande du propriétaire, 26 décembre 2026 :** « je veux les meilleures pratiques pour un projet hyper professionnel avec la CI qui se joue régulièrement pour détecter des vulnérabilités, pour s'assurer que le projet est toujours à jour, des merges qui se font automatiquement si c'est des fixes versions de correction de code et qui passe bien sûr les tests end-to-end pour vérifier qu'il n'y a pas de régression ».

## Résultat

- **Surveillance quotidienne**, huit contrôles, un seul ticket qui s’ouvre et se ferme seul. Passe complète chaque samedi.
- **Dependabot** suit npm, les actions, Docker, Compose, Kubernetes et Semgrep ; correctifs, mineures et majeures séparés, avec un délai.
- **Fusion automatique** des seuls correctifs npm, toute la CI verte sur le commit exact.
- **Tout est sans effet** tant que le propriétaire n’a pas fait les [réglages GitHub](../../../docs/operations/reglages-github.md). Règles : [mises à jour et surveillance](../../../docs/operations/mises-a-jour.md), [ADR 0009](../../../docs/adr/0009-mises-a-jour-et-surveillance.md).

## Ce que la surveillance a trouvé dès le premier jour

| Où | Constat du 26 décembre | Suite |
|---|---|---|
| Préversion publiée `17b1daab` | Node 24.23.0 : 4 failles hautes, corrigées par 24.24.0 le 9 décembre. Trivy ne les voyait pas ; le contrôle « aucune autre faille haute » d’EXC-02 était donc incomplet. Exposition de Canevif non étudiée | Corrigé sur la branche. **Il faut une nouvelle préversion** |
| Image PostgreSQL | PostgreSQL 16.15 : 32 failles hautes ou critiques d’après OSV, corrigées par 16.16. Exposition non étudiée | **Ouvert.** L’éditeur de l’image n’a pas encore publié 16.16 |
| Relais d’appels, facultatif, jamais publié | 13 failles hautes | 4 corrigées ici. Les 9 autres sont dans LiveKit 1.13.11 ; 1.14.1, la dernière, en garde 6 |

## Mises à jour faites ici

Node 24.24.0 (image, relais, CI), base distroless `cc` des deux images, `actions/setup-node` 7.2.0, `ws` 8.23.4, `fflate` 0.8.4, `vite` 8.4.4, `@vitejs/plugin-react` 6.3.1, `@types/react` 19.3.4.

## Mises à jour laissées, avec avis

| Mise à jour | Avis |
|---|---|
| `livekit-client` 2.26.3, LiveKit 1.14.1 | À faire ensemble, dans un petit lot. Le client ajoute `last_pong_timestamp` à la reconnexion ; `server/board-call-signal.mjs` le refuserait |
| `jose` 6.2.19, puis 6.3.1 | Oui, après lecture des changements : connexion d’entreprise |
| PostgreSQL 16.16 | Dès que l’image paraît. Si elle tarde, choisir une autre image : le système de celle-ci ne se contrôle pas |
| `@playwright/test` 1.66.1 | Oui, seul : il change les trois navigateurs, et la répartition des parties est à remesurer |
| `typescript` 7.1.2, `@vitejs/plugin-react` 6.4.0 | Oui, sans urgence |
| `lucide-react` 1.96.0 | Peu utile : des icônes changent de dessin, et la licence livrée est liée à la version |
| pnpm 11.29.1, Trivy 0.77.0, Semgrep plus récent | Oui, ensemble. pnpm 12 est une majeure : attendre |

## Décisions prises en autonomie

| Décision | Autre option | Raison | Pour revenir |
|---|---|---|---|
| Dependabot | Renovate | Ni compte, ni secret nouveau | ADR 0009 |
| Fusion par l’API sur un commit exact | Auto-merge de GitHub | Un commit ajouté ne passe pas, et un réglage de moins | `fusion.mjs` |
| `livekit-client` réservé à une personne | Le laisser fusionner | Un correctif aurait cassé la reconnexion malgré une CI verte | `reserved` dans `correctifs.mjs` |
| EXC-02 vaut aussi pour l’image reconstruite et le relais | Une alerte permanente | Même bibliothèque, même version, même date ; ces images ne sont pas publiées | `trivyFlaws` |
| Bouton et surveillance partagent outil et accord (`accord.mjs`) | Deux copies | Un accord terminé finit partout le même jour | – |
| CodeQL proposé, pas imposé | Le rendre bloquant | 12 signalements sans défaut réel demanderaient une exception | – |
| Pas de signature de l’image | `actions/attest` | Demande de nouveaux droits au bouton, posé sur la branche par défaut : à faire après le passage à `main` | – |

