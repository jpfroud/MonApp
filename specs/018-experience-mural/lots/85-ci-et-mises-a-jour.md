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
| Préversion publiée `17b1daab` | Node 24.23.0 : 4 failles hautes, corrigées par 24.24.0 le 9 décembre. Trivy ne les voyait pas ; le contrôle « aucune autre faille haute » d’EXC-02 était donc incomplet. Aucun chemin trouvé à travers Canevif, voir plus bas | Corrigé sur la branche. Partira dans la 1.0.0 |
| Image PostgreSQL | PostgreSQL 16.15 : 32 failles hautes ou critiques d’après OSV, corrigées par 16.16. D’après leurs titres, presque toutes demandent d’écrire soi-même du SQL, des extensions absentes ici ou un compte de la base ; Canevif n’offre rien de cela. Lu, pas essayé | **Réglé** par le [lot 87](87-postgresql-16-16.md) : PostgreSQL 16.16, aucune alerte |
| Relais d’appels, facultatif, jamais publié | 13 failles hautes | 3 corrigées ici, plus CVE-2026-146838, sans correctif Debian. Les 9 autres sont dans LiveKit 1.13.11 ; 1.14.1, la dernière, en garde 6 |

## Exposition aux failles de Node

Lecture de l’[avis du 9 décembre](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases) et du code, sans essai d’attaque.

| Faille | Demande | Canevif |
|---|---|---|
| CVE-2026-143941 | Un serveur HTTP/2 | HTTP/1.1 seulement (`server/https.mjs`) |
| CVE-2026-143942 | Des certificats clients | Aucun n’est demandé |
| CVE-2026-143943 | Un service joint par une adresse IPv6 écrite telle quelle, et un faux certificat d’une autorité admise | Seulement si l’exploitant règle ainsi l’IA ou la connexion d’entreprise |
| CVE-2026-143948 | Une clé PEM envoyée par l’attaquant | Seul l’exploitant fournit des clés PEM ; la connexion d’entreprise lit des clés JWK |
| CVE-2026-143937, moyenne | Clés partagées, avec plusieurs règles sur un même contexte | Une seule règle entre pods, sans ticket de session |
| CVE-2026-143945, critique, `JSON.parse` | Node 26 | [Node 24 n’est pas touché](https://nodejs.org/en/blog/vulnerability/december-2026-json-parse-vulnerability) |

## CVE-2026-146838 : modules de conversion retirés

Les 256 fichiers `gconv` de la glibc sont retirés de l’image et du relais : Node a sa propre conversion. `scripts/check-container.mjs`, joué par la CI, échoue s’il en reste un ; il échoue bien sur `17b1daab`. L’image nouvelle passe ses contrôles, base PostgreSQL, sauvegarde et SSO compris. Trivy continue de signaler la version du paquet : l’accord reste nécessaire. Le propriétaire l’a donné pour la version 1.0 (EXC-06). Le bouton, lui, ne connaît encore qu’EXC-02 : à adapter avec la 1.0.0 (lot 86).

**Une autre image de base ?** Pas simple. Debian et ses dérivées ont la même glibc. Alpine s’en passe, mais Node n’y a pas de version officielle et l’image serait à requalifier entière. Retirer les modules est plus sûr.

**Ce que Trivy ne voit pas.** Dans l’image : le programme Node, maintenant suivi par OSV ; le reste est composé de paquets Debian et npm qu’il lit. Dans l’image PostgreSQL : tout le système, lu depuis par Grype (17 failles hautes ou critiques, étudiées par le lot 87, non acceptées). Dans le relais : Node aussi ; LiveKit est lu.

## Mises à jour faites ici

Node 24.24.0 (image, relais, CI), base distroless `cc` des deux images, `actions/setup-node` 7.2.0, `ws` 8.23.4, `fflate` 0.8.4, `vite` 8.4.4, `@vitejs/plugin-react` 6.3.1, `@types/react` 19.3.4.

## Mises à jour laissées, avec avis

| Mise à jour | Avis |
|---|---|
| `livekit-client` 2.26.3, LiveKit 1.14.1 | À faire ensemble : tâche T103. Le client ajoute `last_pong_timestamp` à la reconnexion ; `server/board-call-signal.mjs` le refuserait |
| `jose` 6.2.19, puis 6.3.1 | Oui, après lecture des changements : connexion d’entreprise |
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
| La surveillance suit la portée écrite des accords : EXC-02 pour les préversions de recette, EXC-06 pour les versions 1.0.x | Les étendre au relais | L’accord ne va pas plus loin | `accords` dans `accord.mjs` |
| Sept jours d’attente même pour un correctif de sécurité, sinon une personne | Fusion immédiate | Un paquet piraté se découvre d’ordinaire en quelques jours | `minimumAge` |
| Outils d’essai et de construction réservés à une personne | Les laisser fusionner | Un outil piégé rendrait verte la CI qui le juge | `reserved` |
| Bouton et surveillance partagent outil et accord (`accord.mjs`) | Deux copies | Un accord terminé finit partout le même jour | – |
| CodeQL chaque semaine, sans bloquer | Le rendre bloquant | 12 signalements sans défaut réel demanderaient une exception | – |
| Pas de signature de l’image | `actions/attest` | Demande de nouveaux droits au bouton, posé sur la branche par défaut : à faire après le passage à `main` | – |

## Contrôles

- `tests/product/dependency-merge.test.mjs` : une fusion permise, une quarantaine de refus (mineure cachée, faux robot, fichier en trop, CI rouge, annulée, manquante ou partielle, commit ajouté, version de la veille…). GitHub y est imité.
- `tests/product/daily-watch.test.mjs` : accord et sa date, ticket unique, muet et neutralisé, réglages, actions figées par SHA, droits des flux.
- Les huit contrôles joués ici pour de vrai. Le tri lu sur la vraie PR nº 6 : refusée, car la branche n’est pas protégée.
- Relecture de sécurité indépendante, en lecture seule : aucun point bloquant, sept importants, tous corrigés. Seconde relecture par un agent neuf : aucun bloquant, cinq importants. Quatre corrigés, sans troisième relecture ; reste le cinquième, déjà écrit en TM-069 : qui pousse sur `codex/canevif-suite-v3` choisit ce que le bouton de publication exécute. Une relecture humaine reste à faire.
- **Trou trouvé et fermé :** Semgrep écartait sans le dire `src/App.tsx`, trop gros (1,6 Mo). Il est lu, sans signalement, et un fichier non lu fait maintenant échouer le contrôle.

## Limites

- **Jamais joué :** une vraie fusion automatique, un vrai ticket, un réveil planifié. GitHub ne les permet que depuis la branche de référence.
- Une PR écrite par une personne peut modifier les contrôles qui la jugent : une seule personne maintient le dépôt, aucune seconde approbation n’est possible.
- Un défaut signalé par l’analyse du code rend aussi rouge le travail `security`, visible de tous.
