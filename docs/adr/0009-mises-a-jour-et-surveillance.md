# ADR-0009 — Dependabot propose, un script fait le tri, la CI décide

Statut : accepté pour le socle, à confirmer par le propriétaire du projet
Date : 2026-12-26 ; auteur : agent de développement ; validateur : à renseigner

## Contexte et contraintes

Le propriétaire demande une CI qui cherche les failles régulièrement, un projet toujours à jour, et la fusion automatique des correctifs qui passent les essais de bout en bout. Dépôt public, aucun service payant, aucun compte ni secret nouveau.

## Options et compromis

| | Dependabot | Renovate |
|---|---|---|
| Installation | Déjà dans GitHub | Application d’un tiers à installer, ou un jeton personnel à créer et à garder |
| La CI se lance sur ses PR | Oui | Pas avec le jeton de GitHub : [une personne doit l’approuver à chaque fois](https://github.com/renovatebot/github-action) |
| npm, actions, Docker, Compose, Kubernetes, Python | Oui | Oui |
| Outils figés dans un script | Non | Oui, avec des expressions à écrire |
| Délai avant une version neuve | [Oui, sauf sécurité](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference) | Oui |
| Fusion automatique | À écrire | Fournie |

**CodeQL.** Essayé ici le 26 décembre avec les règles par défaut : 12 signalements dans le JavaScript, lus un par un, aucun défaut réel. Il suit les données d’une fonction à l’autre et lit aussi les flux GitHub, ce que Semgrep ne fait pas. Le rendre bloquant demanderait d’accepter ces 12 signalements : cette décision n’est pas à l’agent. Il est donc joué chaque semaine et à chaque entrée dans `main`, sans bloquer (`codeql.yml`). Ses résultats vont dans l’onglet Security, visible des seules personnes qui peuvent écrire dans le dépôt.

**Revue des dépendances de GitHub.** Écartée : `pnpm audit` contrôle déjà tout le verrou sur chaque PR, et `scripts/build-record.mjs` refuse déjà une licence non prévue.

## Décision

1. Dependabot, seul pilote. Gitleaks, Trivy, pnpm et le Node de la CI, qu’il ne suit pas, sont comparés chaque jour à leur dernière version par la surveillance.
2. La fusion automatique ne croit ni le titre, ni le groupe, ni les métadonnées de la PR : `scripts/ci/correctifs.mjs` compare les deux verrous, dépendances des dépendances comprises.
3. La fusion passe par l’API, avec le commit exact, et non par l’« auto-merge » de GitHub. Celui-ci [resterait armé après un commit ajouté par une personne qui a le droit d’écrire](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/automatically-merging-a-pull-request). La protection de la branche s’applique dans les deux cas.
4. Le flux qui peut écrire part de `workflow_run`, donc du code de la branche de référence, et ne récupère jamais celui de la PR.
5. Une fusion faite par le jeton d’un flux [ne lance pas la CI](https://docs.github.com/en/actions/concepts/security/github_token). Le script la relance par `workflow_dispatch`, seul cas permis.
6. Rien ne se fusionne tant que la branche de référence n’exige pas « CI Success » : poser cette règle est l’interrupteur.

## Conséquences

- Un correctif qui emporte une mineure cachée attend une personne. Les outils d’essai et de construction aussi : ils jugent ce qui se fusionne.
- Une seule fusion à la fois : la branche avance, et les autres PR attendent que Dependabot les remette à jour, au plus tard la semaine suivante.
- Une CI verte ne prouve pas tout. `livekit-client` 2.26.3, simple correctif, ajoute un paramètre que notre serveur refuse à la reconnexion d’un appel, et aucun essai ne le voyait. Il est réservé à une personne.
- Trivy ne reconnaît pas le programme Node copié dans l’image, et ne lit pas les failles de CentOS Stream. Node et PostgreSQL sont donc aussi demandés à [OSV](https://osv.dev), et le système de l’image PostgreSQL à Grype. Grype annonce à tort des paquets CentOS déjà corrigés sous un autre numéro : seuls ceux de même construction sont écartés, et comptés.

## Retour en arrière

Désactiver le flux dans l’onglet Actions, ou supprimer `.github/workflows/fusion-correctifs.yml`. Rien d’autre n’en dépend.
